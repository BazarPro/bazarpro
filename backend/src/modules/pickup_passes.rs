//! Somebody else picks up a seller's unsold items (#420): the seller makes a pass, a link
//! that shows as a QR code, and hands it on instead of their ID. It works once, for a limited
//! time, for the items of one bazaar still to be handed back. It opens no account and pays
//! nothing out. The team scans it; only the confirmed handover uses it up.

use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use serde_with::skip_serializing_none;
use uuid::Uuid;

use super::docs;
use super::donations::{NOT_HANDED_BACK, RELEASED};
use super::event_dates::DateKind;
use super::event_products::{GivesBack, give_back};
use super::event_roles::{
    Permission, Role, has_role, is_handover_closed, require_permission, require_team,
};
use super::guest_access::{new_token, token_hash};
use super::notifications::{self, Content, T};
use super::sales;
use crate::auth::rate_limit;
use crate::error::{AppError, AppResult};
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::{Id, ms, ms_opt};

/// How long after the pickup (or its making, when later) a pass still works: queues, delays
const VALID_AFTER: Duration = Duration::hours(24);
const MAX_PASSES_PER_HOUR: f64 = 20.;

pub fn register(registry: &mut Registry) {
    register!(registry, Query "pickupPasses.getMine" => get_mine);
    register!(registry, Mutation "pickupPasses.create" => create);
    register!(registry, Mutation "pickupPasses.revoke" => revoke);
    register!(registry, Query "pickupPasses.getByToken" => get_by_token);
    register!(registry, Query "pickupPasses.check" => check);
    register!(registry, Mutation "pickupPasses.handOver" => hand_over);
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum State {
    Valid,
    Expired,
    Revoked,
    Used,
}

#[derive(sqlx::FromRow)]
struct Pass {
    id: Uuid,
    event_id: Uuid,
    user_id: Uuid,
    created_at: DateTime<Utc>,
    valid_until: DateTime<Utc>,
    revoked_at: Option<DateTime<Utc>>,
    used_at: Option<DateTime<Utc>>,
    returned_count: Option<i32>,
}

const COLUMNS: &str =
    "id, event_id, user_id, created_at, valid_until, revoked_at, used_at, returned_count";

impl Pass {
    fn state(&self) -> State {
        if self.used_at.is_some() {
            State::Used
        } else if self.revoked_at.is_some() {
            State::Revoked
        } else if self.valid_until <= Utc::now() {
            State::Expired
        } else {
            State::Valid
        }
    }
}

/// An item of the seller the team still has to hand back.
#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct OpenItem {
    #[serde(skip)]
    id: Uuid,
    product_id: Uuid,
    title: String,
    image: Option<Uuid>,
    location_label: Option<String>,
    /// Released as a donation: it stays with the bazaar
    #[serde(skip)]
    released: bool,
    /// The team looked for it in vain (#495): not handed over with the others
    #[serde(skip)]
    missing: bool,
}

async fn open_items(ctx: &mut Ctx, event: Uuid, seller: Uuid) -> sqlx::Result<Vec<OpenItem>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT ep.id, p.id AS product_id, p.title,
           (SELECT file_id FROM product_images i WHERE i.product_id = p.id
            ORDER BY position LIMIT 1) AS image,
           l.label AS location_label, {RELEASED} AS released,
           ep.missing_at IS NOT NULL AS missing
         FROM event_products ep JOIN products p ON p.id = ep.product_id
         LEFT JOIN event_location_categories l ON l.id = ep.location_category_id
         WHERE ep.event_id = $1 AND p.vendor_id = $2 AND {NOT_HANDED_BACK}
         ORDER BY l.label NULLS LAST, p.title, p.id"
    )))
    .bind(event)
    .bind(seller)
    .fetch_all(ctx.conn())
    .await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventArgs {
    event_id: Id,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PassView {
    state: State,
    #[serde(with = "ms")]
    created_at: DateTime<Utc>,
    #[serde(with = "ms")]
    valid_until: DateTime<Utc>,
    #[serde(with = "ms_opt")]
    used_at: Option<DateTime<Utc>>,
    returned_count: Option<i32>,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MyPass {
    /// Items the bearer would get now
    open_count: usize,
    /// The settlement of the bazaar still runs and the seller is not paid out yet
    possible: bool,
    /// The latest one, whatever became of it
    pass: Option<PassView>,
}

/// The signed-in seller's pass at the bazaar. The link itself shows only when it is made.
async fn get_mine(ctx: &mut Ctx, args: EventArgs) -> AppResult<MyPass> {
    let user = ctx.require_user()?;
    let event = docs::require_event(ctx, args.event_id.0).await?;
    ctx.read(Topic::Event(event.id));
    ctx.read(Topic::User(user));
    let open = open_items(ctx, event.id, user).await?;
    let paid_out = is_handover_closed(ctx.conn(), event.id, user).await?;
    let pass: Option<Pass> = sql_as!(
        fetch_optional,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT {COLUMNS} FROM pickup_passes WHERE event_id = $1 AND user_id = $2
             ORDER BY created_at DESC LIMIT 1"
        )),
        event.id,
        user
    );
    Ok(MyPass {
        open_count: open.iter().filter(|item| !item.released).count(),
        possible: !paid_out && sales::assert_settlement_open(&event).is_ok(),
        pass: pass.map(|pass| PassView {
            state: pass.state(),
            created_at: pass.created_at,
            valid_until: pass.valid_until,
            used_at: pass.used_at,
            returned_count: pass.returned_count,
        }),
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Created {
    /// Only now: the hash is all that is stored
    token: String,
    #[serde(with = "ms")]
    valid_until: DateTime<Utc>,
}

/// Makes the seller's pass, once the bazaar has something of theirs. A new one takes the
/// place of the one before.
async fn create(ctx: &mut Ctx, args: EventArgs) -> AppResult<Created> {
    let user = ctx.require_user()?;
    let event = docs::require_event(ctx, args.event_id.0).await?;
    if !has_role(ctx.conn(), event.id, user, Role::Seller).await? {
        return Err(AppError::forbidden("auth.forbidden"));
    }
    sales::assert_settlement_open(&event)?;
    let open = open_items(ctx, event.id, user).await?;
    // Paid out: their settlement is final and counts the items as back with them
    if is_handover_closed(ctx.conn(), event.id, user).await?
        || open.iter().all(|item| item.released)
    {
        return Err(AppError::bad_request("pickup.nothingThere"));
    }
    let identifier = format!("pickupPass:{user}");
    if !rate_limit::try_consume(&ctx.state.db, &identifier, MAX_PASSES_PER_HOUR).await? {
        return Err(AppError::too_many_requests("pickup.tooMany"));
    }
    let now = Utc::now();
    let pickup_end = event.last_end(DateKind::Pickup);
    let valid_until = event.end_date.max(now).max(pickup_end.unwrap_or(now)) + VALID_AFTER;
    revoke_open(ctx, event.id, user).await?;
    let token = new_token();
    sql_exec!(
        ctx.conn(),
        "INSERT INTO pickup_passes (event_id, user_id, token_hash, valid_until)
         VALUES ($1, $2, $3, $4)",
        event.id,
        user,
        token_hash(&token),
        valid_until
    );
    Ok(Created { token, valid_until })
}

/// The seller's pass that still worked at the bazaar no longer does.
async fn revoke_open(ctx: &mut Ctx, event: Uuid, seller: Uuid) -> AppResult<()> {
    let revoked: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "UPDATE pickup_passes SET revoked_at = now()
         WHERE event_id = $1 AND user_id = $2 AND revoked_at IS NULL AND used_at IS NULL
         RETURNING id",
        event,
        seller
    );
    for pass in revoked {
        ctx.touch(Topic::PickupPass(pass));
    }
    ctx.touch(Topic::User(seller));
    Ok(())
}

#[derive(Serialize)]
struct Success {
    success: bool,
}

/// The seller takes the pass back; whoever holds the link gets nothing any more.
async fn revoke(ctx: &mut Ctx, args: EventArgs) -> AppResult<Success> {
    let user = ctx.require_user()?;
    revoke_open(ctx, args.event_id.0, user).await?;
    Ok(Success { success: true })
}

/// The seller's number at the bazaar.
async fn seller_number(ctx: &mut Ctx, event: Uuid, seller: Uuid) -> sqlx::Result<Option<i32>> {
    let number: Option<Option<i32>> = sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT number FROM event_sellers WHERE event_id = $1 AND user_id = $2",
        event,
        seller
    );
    Ok(number.flatten())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct TokenArgs {
    token: String,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PublicPass {
    state: State,
    event_title: String,
    #[serde(with = "ms")]
    valid_until: DateTime<Utc>,
    /// The rest only while the pass works
    place: Option<String>,
    #[serde(with = "ms_opt")]
    pickup_start: Option<DateTime<Utc>>,
    #[serde(with = "ms_opt")]
    pickup_end: Option<DateTime<Utc>>,
    seller_number: Option<i32>,
}

/// What whoever holds the link sees, without an account: where and when to go and the number
/// to name. Neither the seller nor the items.
async fn get_by_token(ctx: &mut Ctx, args: TokenArgs) -> AppResult<Option<PublicPass>> {
    let pass: Option<Pass> = sql_as!(
        fetch_optional,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT {COLUMNS} FROM pickup_passes WHERE token_hash = $1"
        )),
        token_hash(&args.token)
    );
    let Some(pass) = pass else {
        return Ok(None);
    };
    ctx.read(Topic::Event(pass.event_id));
    ctx.read(Topic::PickupPass(pass.id));
    let Some(event) = docs::event(ctx.conn(), pass.event_id).await? else {
        return Ok(None);
    };
    let state = pass.state();
    let valid = state == State::Valid;
    // The next pickup, after all of them the last one
    let now = Utc::now();
    let mut pickups = event.dates(DateKind::Pickup);
    let next = pickups
        .iter()
        .position(|date| date.end.unwrap_or(date.start) > now)
        .unwrap_or(pickups.len().saturating_sub(1));
    let pickup = (valid && next < pickups.len()).then(|| pickups.swap_remove(next));
    let own_place = pickup.as_ref().and_then(|date| date.place.clone());
    let place = Some(own_place.unwrap_or_else(|| event.place()));
    let place = place.filter(|place| valid && !place.is_empty());
    let seller_number = if valid {
        seller_number(ctx, event.id, pass.user_id).await?
    } else {
        None
    };
    Ok(Some(PublicPass {
        state,
        valid_until: pass.valid_until,
        place,
        pickup_start: pickup.as_ref().map(|date| date.start),
        pickup_end: pickup.and_then(|date| date.end),
        seller_number,
        event_title: event.title,
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CheckArgs {
    event_id: Id,
    token: String,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Checked {
    state: State,
    event_title: String,
    seller_id: Uuid,
    seller_number: Option<i32>,
    seller_name: Option<String>,
    #[serde(with = "ms")]
    valid_until: DateTime<Utc>,
    #[serde(with = "ms_opt")]
    used_at: Option<DateTime<Utc>>,
    returned_count: Option<i32>,
    /// The seller is settled: nothing is handed over until the payout is taken back
    paid_out: bool,
    /// To hand over; empty unless the pass works
    items: Vec<OpenItem>,
    /// Released as a donation: these stay
    donation_count: usize,
    /// Not found by the team: these are open
    missing_titles: Vec<String>,
}

/// The team scanned a pass: whose it is and what is still to hand back. Nothing for a pass
/// of another bazaar. Asking uses nothing up.
async fn check(ctx: &mut Ctx, args: CheckArgs) -> AppResult<Option<Checked>> {
    let event_id = args.event_id.0;
    require_team(ctx, event_id).await?;
    ctx.read(Topic::Event(event_id));
    let event = docs::require_event(ctx, event_id).await?;
    let pass: Option<Pass> = sql_as!(
        fetch_optional,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT {COLUMNS} FROM pickup_passes WHERE token_hash = $1 AND event_id = $2"
        )),
        token_hash(&args.token),
        event_id
    );
    let Some(pass) = pass else {
        return Ok(None);
    };
    ctx.read(Topic::User(pass.user_id));
    let state = pass.state();
    let mut items = if state == State::Valid {
        open_items(ctx, event_id, pass.user_id).await?
    } else {
        Vec::new()
    };
    let donation_count = items.iter().filter(|item| item.released).count();
    items.retain(|item| !item.released);
    let missing_titles = items
        .iter()
        .filter(|item| item.missing)
        .map(|item| item.title.clone())
        .collect();
    items.retain(|item| !item.missing);
    let seller_name = docs::user(ctx.conn(), pass.user_id)
        .await?
        .and_then(|user| user.name);
    Ok(Some(Checked {
        state,
        event_title: event.title,
        seller_id: pass.user_id,
        paid_out: is_handover_closed(ctx.conn(), event_id, pass.user_id).await?,
        seller_number: seller_number(ctx, event_id, pass.user_id).await?,
        valid_until: pass.valid_until,
        used_at: pass.used_at,
        returned_count: pass.returned_count,
        donation_count,
        missing_titles,
        seller_name,
        items,
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct HandOverArgs {
    event_id: Id,
    token: String,
    /// The items the team saw and hands over
    product_ids: Vec<Id>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HandedOver {
    returned_count: usize,
}

/// The team handed the items to whoever showed the pass: they are returned and the pass is
/// used up. The pass is locked first, so two desks at once hand over once. When the items
/// are others than the team saw, nothing happens and they look again.
async fn hand_over(ctx: &mut Ctx, args: HandOverArgs) -> AppResult<HandedOver> {
    let event_id = args.event_id.0;
    let staff = require_permission(ctx, event_id, Permission::Return).await?;
    let event = docs::require_event(ctx, event_id).await?;
    let pass: Option<Pass> = sql_as!(
        fetch_optional,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT {COLUMNS} FROM pickup_passes
             WHERE token_hash = $1 AND event_id = $2 FOR UPDATE"
        )),
        token_hash(&args.token),
        event_id
    );
    let pass = pass.ok_or_else(|| AppError::bad_request("pickup.unknown"))?;
    match pass.state() {
        State::Valid => {}
        State::Used => return Err(AppError::bad_request("pickup.used")),
        State::Revoked => return Err(AppError::bad_request("pickup.revoked")),
        State::Expired => return Err(AppError::bad_request("pickup.expired")),
    }
    sales::assert_settlement_open(&event)?;
    if is_handover_closed(ctx.conn(), event_id, pass.user_id).await? {
        return Err(AppError::bad_request("seller.paidOutUndoFirst"));
    }
    let mut items = open_items(ctx, event_id, pass.user_id).await?;
    items.retain(|item| !item.released && !item.missing);
    let mut seen: Vec<Uuid> = args.product_ids.iter().map(|id| id.0).collect();
    seen.sort_unstable();
    seen.dedup();
    let mut open: Vec<Uuid> = items.iter().map(|item| item.product_id).collect();
    open.sort_unstable();
    if seen != open {
        return Err(AppError::bad_request("pickup.changed"));
    }
    if items.is_empty() {
        return Err(AppError::bad_request("pickup.nothingLeft"));
    }
    let ids: Vec<Uuid> = items.iter().map(|item| item.id).collect();
    let by = GivesBack::Team {
        seller: pass.user_id,
        items: &ids,
    };
    give_back(ctx, event_id, by).await?;
    sql_exec!(
        ctx.conn(),
        "UPDATE pickup_passes SET used_at = now(), used_by = $2, returned_count = $3
         WHERE id = $1",
        pass.id,
        staff,
        items.len() as i32
    );
    ctx.touch(Topic::PickupPass(pass.id));
    let count = items.len() as i64;
    let title = event.title;
    notifications::notify_user(
        ctx,
        pass.user_id,
        |t: T| {
            let values = [("event", title.as_str())];
            Content {
                subject: t.t("pickedUp.subject", &values),
                heading: t.t("pickedUp.heading", &[]),
                paragraphs: vec![
                    t.count("pickedUp.text", count, &values),
                    t.t("pickedUp.payout", &[]),
                ],
                footnote: Some(t.t("settled.footnote", &[])),
                ..Content::default()
            }
        },
        None,
        Duration::zero(),
    )
    .await?;
    Ok(HandedOver {
        returned_count: items.len(),
    })
}
