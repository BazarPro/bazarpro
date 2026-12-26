//! Items of the public catalogue reserved for pickup (#430). A visitor without an account
//! collects items that are at the bazaar and names an address; the link in the mail
//! confirms the reservation and gives it a short pickup number. The team packs the items,
//! the cash desk calls the number up and sells them like any other item.
//!
//! - Until the address is confirmed the items are held for `CONFIRM_MINUTES` only, so a
//!   wrong address does not block them. After that they are held until the pickup deadline.
//! - One reservation at most holds an item: the index `reservation_items_held`.
//! - A reservation is no sale and no turnover. A sale of a held item to somebody else is
//!   refused at an online desk unless the team says so; an offline desk may not know of the
//!   reservation, the buyer has paid, so there the sale counts (`at_sale`).
//! - Whatever else happens to an item (returned, taken out, blocked) ends its hold
//!   (`item_gone`). `sweep` tells the person once a minute, one mail for all lost items.

use std::collections::{HashMap, HashSet};

use chrono::{DateTime, Days, Duration, Utc};
use chrono_tz::Europe::Berlin;
use futures::FutureExt;
use futures::future::BoxFuture;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use serde_with::skip_serializing_none;
use sqlx::PgConnection;
use uuid::Uuid;

use super::berlin_time::{format_date, format_range, format_time};
use super::docs::{self, Event, EventProduct};
use super::event_invitations::{new_token, token_hash};
use super::event_roles::{Permission, require_permission, require_seller_view, require_team};
use super::events::{admitted_by_visibility, is_live};
use super::features::discounted_price;
use super::instance::EMAIL_PATTERN;
use super::notifications::{self, Content, T, format_euro};
use super::receipts::{self, BuyerReceipt};
use crate::AppState;
use crate::auth::rate_limit;
use crate::auth::users::normalize_email;
use crate::error::{AppError, AppResult};
use crate::i18n::Locale;
use crate::mail::{Detail, DetailStyle};
use crate::money::Cents;
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::{Id, from_ms, ms, ms_opt};

pub const SWEEP_JOB: &str = "reservations.sweep";

/// How long items are held for an address nobody confirmed yet
pub const CONFIRM_MINUTES: i64 = 30;
/// Items one person (address) can hold at a bazaar
pub const MAX_ITEMS: usize = 20;
const MAX_NAME_LENGTH: usize = 100;
const MAX_EMAIL_LENGTH: usize = 254;
const PER_CLIENT_AND_HOUR: f64 = 10.0;
/// More than a bazaar can hand out; open ones come first
const MAX_LISTED: i64 = 500;
const SWEEP_BATCH_SIZE: i64 = 100;
/// Gap between two mails, so the SMTP server does not throttle
const SEND_GAP_MS: i64 = 1000;

pub fn register(registry: &mut Registry) {
    register!(registry, Query "reservations.getReservedProducts" => get_reserved_products);
    register!(registry, Mutation "reservations.create" => create);
    register!(registry, Query "reservations.getByToken" => get_by_token);
    register!(registry, Query "reservations.getMine" => get_mine);
    register!(registry, Query "reservations.getMyReservation" => get_my_reservation);
    register!(registry, Mutation "reservations.confirm" => confirm);
    register!(registry, Mutation "reservations.cancel" => cancel);
    register!(registry, Query "reservations.listForTeam" => list_for_team);
    register!(registry, Query "reservations.getForDesk" => get_for_desk);
    register!(registry, Mutation "reservations.setPacked" => set_packed);
    register!(registry, Mutation "reservations.cancelForTeam" => cancel_for_team);
    register!(registry, Mutation "reservations.releaseItem" => release_item);
    register!(registry, InternalMutation "reservations.sweep" => sweep);
}

// --- the times

/// Until when reserved items are picked up: the organizer's time, else the bazaar's end.
fn pickup_until(event: &Event) -> DateTime<Utc> {
    let until = event.resolved_features().reservations_pickup_until;
    until.unwrap_or(event.end_date).min(event.end_date)
}

/// `pickup_until` of the event `e`; LEAST skips a missing time.
const PICKUP_UNTIL_SQL: &str = "LEAST(e.end_date,
    to_timestamp((e.features->>'reservationsPickupUntil')::double precision / 1000))";

/// Whether items can be reserved now: from the organizer's time (else right away) until
/// theirs (else the start of the bazaar, when visitors hold the items in their hands).
fn is_open(event: &Event, now: DateTime<Utc>) -> bool {
    let features = event.resolved_features();
    features.reservations
        && features.reservations_start_at.is_none_or(|at| at <= now)
        && now < features.reservations_end_at.unwrap_or(event.start_date)
        && now < pickup_until(event)
        && is_live(event)
}

/// Start before end, end not after the pickup deadline, all before the bazaar's end.
pub fn check_times(
    features: &super::features::EventFeatures,
    start: DateTime<Utc>,
    end: DateTime<Utc>,
) -> AppResult<()> {
    if !features.reservations {
        return Ok(());
    }
    let ends = features.reservations_end_at.unwrap_or(start);
    let until = features.reservations_pickup_until.unwrap_or(end);
    if features.reservations_start_at.is_some_and(|at| at >= ends) || ends > until || until > end {
        return Err(AppError::bad_request("event.reservationTimes"));
    }
    Ok(())
}

/// The times follow a bazaar moved to another day, at the same times of day, like the time
/// slots; those changed in the same edit stay as typed. Otherwise the reservations would end
/// on the old day, before the bazaar.
pub fn move_times(features: &mut Value, before: &Event, to: DateTime<Utc>) {
    let days = days_between(before.start_date, to);
    let Some(features) = features.as_object_mut() else {
        return;
    };
    if days == 0 || before.start_date <= Utc::now() {
        return;
    }
    let stored = before.features.as_ref();
    for key in [
        "reservationsStartAt",
        "reservationsEndAt",
        "reservationsPickupUntil",
    ] {
        let old = stored.and_then(|f| f.get(key)).and_then(Value::as_f64);
        let new = features.get(key).and_then(Value::as_f64);
        // Fields for date and time drop seconds
        let kept = matches!((old, new), (Some(old), Some(new)) if (old - new).abs() < 60_000.0);
        if let Some(at) = new.filter(|_| kept).and_then(from_ms) {
            // Reserving has begun: it must not close again until a later start
            if key == "reservationsStartAt" && at <= Utc::now() {
                continue;
            }
            let (local, by) = (at.with_timezone(&Berlin), Days::new(days.unsigned_abs()));
            let moved = if days < 0 {
                local.checked_sub_days(by)
            } else {
                local.checked_add_days(by)
            };
            // The clocks change: this time is missing or twice that day
            let moved = moved.unwrap_or_else(|| local + Duration::days(days));
            features.insert(key.to_owned(), json!(moved.timestamp_millis()));
        }
    }
}

fn days_between(from: DateTime<Utc>, to: DateTime<Utc>) -> i64 {
    let day = |time: DateTime<Utc>| time.with_timezone(&Berlin).date_naive();
    (day(to) - day(from)).num_days()
}

/// Switched off, the team would no longer find what is packed for whom.
pub async fn assert_unused(ctx: &mut Ctx, event: Uuid) -> AppResult<()> {
    let used: bool = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT EXISTS (SELECT 1 FROM reservations
                        WHERE event_id = $1 AND closed_at IS NULL AND number IS NOT NULL)",
        event
    );
    if used {
        return Err(AppError::bad_request("reservation.inUse"));
    }
    Ok(())
}

/// After an edit: who has a pickup number hears of another day or another deadline.
pub async fn tell_moved(ctx: &mut Ctx, before: &Event) -> AppResult<()> {
    let Some(event) = docs::event(ctx.conn(), before.id).await? else {
        return Ok(());
    };
    let (was, until) = (pickup_until(before), pickup_until(&event));
    let moved = days_between(before.start_date, event.start_date) != 0;
    if !moved && (until - was).num_seconds().abs() < 60 {
        return Ok(());
    }
    let open: Vec<Reservation> = sql_as!(
        fetch_all,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT {COLUMNS} FROM reservations
             WHERE event_id = $1 AND closed_at IS NULL AND number IS NOT NULL ORDER BY number"
        )),
        event.id
    );
    for (index, reservation) in open.iter().enumerate() {
        let number = reservation.number.unwrap_or_default().to_string();
        notifications::notify_address_later(
            ctx,
            reservation.email.clone(),
            reservation.locale(),
            |t: T| {
                let values = [("event", event.title.as_str()), ("number", number.as_str())];
                let part = |key: &str| {
                    let kind = if moved { "moved" } else { "until" };
                    format!("reservation.moved.{kind}.{key}")
                };
                Content {
                    subject: t.t(&part("subject"), &values),
                    heading: t.t(&part("heading"), &values),
                    paragraphs: vec![
                        t.t(&part("text"), &values),
                        t.t("reservation.moved.cancel", &[]),
                    ],
                    details: vec![
                        Detail {
                            label: t.t("reservation.bazaar", &[]),
                            value: format_range(event.start_date, Some(event.end_date), t.0),
                        },
                        Detail {
                            label: t.t("reminder.location", &[]),
                            value: event.place(),
                        },
                        Detail {
                            label: t.t("reservation.until", &[]),
                            value: deadline_text(until, t),
                        },
                    ],
                    ..Content::default()
                }
            },
            Duration::milliseconds(index as i64 * SEND_GAP_MS),
        )
        .await?;
    }
    Ok(())
}

// --- who holds an item

/// The reservation that holds an item, as the cash desk sees it.
#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Hold {
    #[serde(rename = "_id")]
    pub id: Uuid,
    /// None: the address is not confirmed yet
    pub number: Option<i32>,
    pub name: String,
    /// The item is free again after this
    #[serde(with = "ms")]
    pub until: DateTime<Utc>,
}

fn holds_sql(condition: &str) -> String {
    format!(
        "SELECT i.event_product_id, r.id, r.number, r.name,
                CASE WHEN r.confirmed_at IS NULL THEN r.confirm_by ELSE {PICKUP_UNTIL_SQL} END AS until
         FROM reservation_items i JOIN reservations r ON r.id = i.reservation_id
         JOIN events e ON e.id = r.event_id
         WHERE i.released_at IS NULL AND i.event_product_id IS NOT NULL AND {condition}"
    )
}

pub async fn hold_of(ctx: &mut Ctx, event_product: Uuid) -> sqlx::Result<Option<Hold>> {
    Ok(sql_as!(
        fetch_optional,
        ctx.conn(),
        sqlx::AssertSqlSafe(holds_sql("i.event_product_id = $1")),
        event_product
    ))
}

#[derive(sqlx::FromRow)]
struct HeldItem {
    event_product_id: Uuid,
    #[sqlx(flatten)]
    hold: Hold,
}

/// All held items of an event, for the offline copy of the cash desk.
pub async fn holds_of_event(ctx: &mut Ctx, event: Uuid) -> sqlx::Result<HashMap<Uuid, Hold>> {
    let held: Vec<HeldItem> = sql_as!(
        fetch_all,
        ctx.conn(),
        sqlx::AssertSqlSafe(holds_sql("r.event_id = $1")),
        event
    );
    Ok(held
        .into_iter()
        .map(|item| (item.event_product_id, item.hold))
        .collect())
}

pub async fn is_held(ctx: &mut Ctx, event_product: Uuid) -> sqlx::Result<bool> {
    Ok(sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT EXISTS (SELECT 1 FROM reservation_items
                        WHERE event_product_id = $1 AND released_at IS NULL)",
        event_product
    ))
}

/// SQL: whether the item `ep` is taken in and spoken for. An agreed price reserves it too:
/// for the buyer who made the offer.
pub const RESERVED: &str = "(ep.status = 'available'
           AND (EXISTS (SELECT 1 FROM reservation_items i
                        WHERE i.event_product_id = ep.id AND i.released_at IS NULL)
             OR EXISTS (SELECT 1 FROM product_offers o
                        WHERE o.event_product_id = ep.id AND o.status = 'accepted')))";

/// Which of these event products are reserved, see RESERVED.
pub async fn reserved_among(
    conn: &mut PgConnection,
    event_products: &[Uuid],
) -> sqlx::Result<HashSet<Uuid>> {
    let ids: Vec<Uuid> = sql_scalar!(
        fetch_all,
        conn,
        sqlx::AssertSqlSafe(format!(
            "SELECT ep.id FROM event_products ep WHERE ep.id = ANY($1) AND {RESERVED}"
        )),
        event_products
    );
    Ok(ids.into_iter().collect())
}

/// The event products of an event that are reserved, see RESERVED.
pub async fn reserved_in(conn: &mut PgConnection, event: Uuid) -> sqlx::Result<HashSet<Uuid>> {
    let ids: Vec<Uuid> = sql_scalar!(
        fetch_all,
        conn,
        sqlx::AssertSqlSafe(format!(
            "SELECT ep.id FROM event_products ep WHERE ep.event_id = $1 AND {RESERVED}"
        )),
        event
    );
    Ok(ids.into_iter().collect())
}

/// Items of these reservations are held or free now: catalogue, item pages and desks.
async fn touch(ctx: &mut Ctx, event: Uuid, products: &[Uuid]) {
    ctx.touch(Topic::Reservations(event));
    for product in products {
        ctx.touch(Topic::Product(*product));
    }
}

/// Ends these reservations (closed ones stay as they are) and frees what they still hold.
async fn close(ctx: &mut Ctx, reservations: &[Uuid], closed_as: &str) -> AppResult<()> {
    let closed: Vec<(Uuid, Uuid)> = sql_as!(
        fetch_all,
        ctx.conn(),
        "UPDATE reservations SET closed_at = now(), closed_as = $2
         WHERE id = ANY($1) AND closed_at IS NULL RETURNING id, event_id",
        reservations,
        closed_as
    );
    let ids: Vec<Uuid> = closed.iter().map(|(id, _)| *id).collect();
    let products: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "WITH freed AS (
           UPDATE reservation_items SET released_at = now(), released_as = 'closed'
           WHERE reservation_id = ANY($1) AND released_at IS NULL RETURNING event_product_id)
         SELECT ep.product_id FROM freed JOIN event_products ep ON ep.id = freed.event_product_id",
        &ids
    );
    for (_, event) in &closed {
        touch(ctx, *event, &[]).await;
    }
    for product in products {
        ctx.touch(Topic::Product(product));
    }
    Ok(())
}

/// The item was sold to somebody else ("sale"), went back to the seller ("return") or left
/// the bazaar: its reservation loses it. With the last item the reservation ends. The
/// person hears of it from `sweep`, unless they never confirmed or came too late anyway.
pub async fn item_gone(ctx: &mut Ctx, event_product: Uuid, reason: &str) -> AppResult<()> {
    let released_as = match reason {
        "sale" => "sold",
        "return" => "returned",
        "team" => "team",
        _ => "removed",
    };
    let lost: Option<(Uuid, Uuid)> = sql_as!(
        fetch_optional,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "UPDATE reservation_items i SET released_at = now(), released_as = $2,
               tell = r.confirmed_at IS NOT NULL AND {PICKUP_UNTIL_SQL} > now()
             FROM reservations r JOIN events e ON e.id = r.event_id
             WHERE r.id = i.reservation_id AND i.event_product_id = $1 AND i.released_at IS NULL
             RETURNING r.id, r.event_id"
        )),
        event_product,
        released_as
    );
    let Some((reservation, event)) = lost else {
        return Ok(());
    };
    sql_exec!(
        ctx.conn(),
        "UPDATE reservations SET closed_at = now(), closed_as = 'lost'
         WHERE id = $1 AND closed_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM reservation_items
                           WHERE reservation_id = $1 AND released_at IS NULL)",
        reservation
    );
    touch(ctx, event, &[]).await;
    Ok(())
}

/// `item_gone` for items that leave all their bazaars: blocked or about to be deleted.
pub async fn products_gone(ctx: &mut Ctx, products: &[Uuid]) -> AppResult<()> {
    let held: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT ep.id FROM event_products ep JOIN reservation_items i ON i.event_product_id = ep.id
         WHERE ep.product_id = ANY($1) AND i.released_at IS NULL",
        products
    );
    for relation in held {
        item_gone(ctx, relation, "removed").await?;
    }
    Ok(())
}

// --- the cash desk

/// What the desk says about a reservation when it sells an item.
#[derive(Clone, Copy, Default)]
pub struct AtSale {
    /// The item is picked up with this reservation
    pub pickup: Option<Uuid>,
    /// The team sells it to somebody else although this reservation holds it
    pub release: Option<Uuid>,
    /// The sale already happened without connection: it counts whoever holds the item
    pub offline: bool,
}

/// Before an item is sold: refuses one held for somebody else. Its hold ends as picked up
/// here; the hold of somebody else ends with the sale (`item_gone`).
pub async fn at_sale(ctx: &mut Ctx, relation: &EventProduct, desk: AtSale) -> AppResult<()> {
    let Some(hold) = hold_of(ctx, relation.id).await? else {
        return Ok(());
    };
    if desk.pickup == Some(hold.id) {
        sql_exec!(
            ctx.conn(),
            "UPDATE reservation_items SET released_at = now(), released_as = 'pickedUp'
             WHERE event_product_id = $1 AND released_at IS NULL",
            relation.id
        );
        return Ok(());
    }
    // Out of time: `sweep` just has not come by yet
    if desk.offline || desk.release == Some(hold.id) || hold.until <= Utc::now() {
        return Ok(());
    }
    Err(match hold.number {
        Some(number) => AppError::coded(
            axum::http::StatusCode::CONFLICT,
            "checkout.reserved",
            &[("number", &number.to_string())],
        ),
        None => AppError::coded(
            axum::http::StatusCode::CONFLICT,
            "checkout.beingReserved",
            &[("time", &format_time(hold.until))],
        ),
    })
}

/// After a sale with items of these reservations: they are picked up. What the person did
/// not take is free again. `desk_sale` is their receipt.
pub async fn picked_up(ctx: &mut Ctx, reservations: &[Uuid], desk_sale: Uuid) -> AppResult<()> {
    if reservations.is_empty() {
        return Ok(());
    }
    let done: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT DISTINCT reservation_id FROM reservation_items
         WHERE reservation_id = ANY($1) AND released_as = 'pickedUp'",
        reservations
    );
    sql_exec!(
        ctx.conn(),
        "UPDATE reservations SET desk_sale_id = $2 WHERE id = ANY($1) AND closed_at IS NULL",
        &done,
        desk_sale
    );
    close(ctx, &done, "pickedUp").await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventArgs {
    event_id: Id,
}

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct DeskReservation {
    #[serde(rename = "_id")]
    id: Uuid,
    number: i32,
    name: String,
    #[serde(with = "ms")]
    until: DateTime<Utc>,
    packed: bool,
    product_ids: Vec<Uuid>,
}

/// The reservations the cash desk can call up, by pickup number. Event team only.
async fn get_for_desk(ctx: &mut Ctx, args: EventArgs) -> AppResult<Vec<DeskReservation>> {
    let event = args.event_id.0;
    require_team(ctx, event).await?;
    ctx.read(Topic::Event(event));
    ctx.read(Topic::Reservations(event));
    Ok(sql_as!(
        fetch_all,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT r.id, r.number, r.name, {PICKUP_UNTIL_SQL} AS until,
                    r.packed_at IS NOT NULL AS packed,
                    array_agg(ep.product_id ORDER BY i.position) AS product_ids
             FROM reservations r JOIN events e ON e.id = r.event_id
             JOIN reservation_items i ON i.reservation_id = r.id AND i.released_at IS NULL
             JOIN event_products ep ON ep.id = i.event_product_id
             WHERE r.event_id = $1 AND r.confirmed_at IS NOT NULL AND r.closed_at IS NULL
             GROUP BY r.id, e.id ORDER BY r.number LIMIT $2"
        )),
        event,
        MAX_LISTED
    ))
}

// --- the visitor

/// Whether the viewer sees the bazaar's items online.
async fn sees_catalog(ctx: &mut Ctx, event: &Event) -> sqlx::Result<bool> {
    let viewer = ctx.user;
    Ok(event.resolved_features().public_catalog
        && is_live(event)
        && admitted_by_visibility(ctx.conn(), event, viewer).await?)
}

/// The items of the bazaar nobody else can reserve right now. Not who holds them.
async fn get_reserved_products(ctx: &mut Ctx, args: EventArgs) -> AppResult<Vec<Uuid>> {
    let id = args.event_id.0;
    ctx.read(Topic::Event(id));
    ctx.read(Topic::Reservations(id));
    if let Some(user) = ctx.user {
        ctx.read(Topic::User(user));
    }
    let Some(event) = docs::event(ctx.conn(), id).await? else {
        return Ok(Vec::new());
    };
    if !sees_catalog(ctx, &event).await? {
        return Ok(Vec::new());
    }
    Ok(sql_scalar!(
        fetch_all,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT ep.product_id FROM event_products ep WHERE ep.event_id = $1 AND {RESERVED}"
        )),
        id
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CreateArgs {
    event_id: Id,
    product_ids: Vec<Id>,
    name: String,
    email: String,
    locale: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Created {
    #[serde(with = "ms")]
    confirm_by: DateTime<Utc>,
}

#[derive(sqlx::FromRow)]
struct Wanted {
    event_product_id: Uuid,
    title: String,
    price: Decimal,
    discount_percent: Option<Decimal>,
    free: bool,
}

/// Holds the items until the address is confirmed and mails the link. All or nothing: the
/// error names the items somebody else was faster with.
async fn create(ctx: &mut Ctx, args: CreateArgs) -> AppResult<Created> {
    let event = docs::event(ctx.conn(), args.event_id.0)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.event"))?;
    if !sees_catalog(ctx, &event).await? || !is_open(&event, Utc::now()) {
        return Err(AppError::bad_request("reservation.closed"));
    }
    let name = args.name.trim();
    if name.is_empty()
        || name.chars().count() > MAX_NAME_LENGTH
        || name.chars().any(char::is_control)
    {
        return Err(AppError::bad_request("reservation.name"));
    }
    let email = normalize_email(&args.email);
    if email.len() > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.is_match(&email) {
        return Err(AppError::bad_request("reservation.email"));
    }
    let mut products: Vec<Uuid> = args.product_ids.iter().map(|id| id.0).collect();
    let mut seen = std::collections::HashSet::new();
    products.retain(|id| seen.insert(*id));
    if products.is_empty() {
        return Err(AppError::bad_request("reservation.empty"));
    }
    let limit = || {
        AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "reservation.limit",
            &[("max", &MAX_ITEMS.to_string())],
        )
    };
    if products.len() > MAX_ITEMS {
        return Err(limit());
    }
    // In this transaction: only a reservation that sends a mail counts
    let client = ctx
        .client
        .as_ref()
        .and_then(|client| client.key("reservation"));
    let within = match client {
        Some(key) => rate_limit::try_consume(ctx.conn(), &key, PER_CLIENT_AND_HOUR).await?,
        None => true,
    };
    if !within || !rate_limit::may_mail(ctx.conn(), "reservationMail", &email).await? {
        return Err(AppError::too_many_requests("reservation.tooMany"));
    }

    let wanted: Vec<Wanted> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT ep.id AS event_product_id, p.title, p.price, ep.discount_percent,
                ep.status = 'available' AND NOT p.sold AND p.ready_for_sale AND p.hidden_at IS NULL
                AND NOT EXISTS (SELECT 1 FROM event_sellers s WHERE s.event_id = ep.event_id
                                  AND s.user_id = p.vendor_id AND s.payout_received)
                AND NOT EXISTS (SELECT 1 FROM product_offers o
                                WHERE o.event_product_id = ep.id AND o.status = 'accepted')
                AND NOT EXISTS (SELECT 1 FROM reservation_items i
                                WHERE i.event_product_id = ep.id AND i.released_at IS NULL) AS free
         FROM event_products ep JOIN products p ON p.id = ep.product_id
         WHERE ep.event_id = $1 AND p.id = ANY($2) ORDER BY array_position($2, p.id)",
        event.id,
        &products
    );
    let gone: Vec<&str> = wanted
        .iter()
        .filter(|item| !item.free)
        .map(|item| item.title.as_str())
        .collect();
    if !gone.is_empty() {
        return Err(AppError::coded(
            axum::http::StatusCode::CONFLICT,
            "reservation.itemsGone",
            &[("titles", &gone.join(", "))],
        ));
    }
    if wanted.len() != products.len() {
        return Err(AppError::not_found("notFound.product"));
    }
    let held: i64 = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT count(*) FROM reservation_items i JOIN reservations r ON r.id = i.reservation_id
         WHERE r.email = $1 AND r.event_id = $2 AND i.released_at IS NULL",
        &email,
        event.id
    );
    if held as usize + wanted.len() > MAX_ITEMS {
        return Err(limit());
    }

    let token = new_token();
    let locale = args
        .locale
        .as_deref()
        .and_then(Locale::parse)
        .unwrap_or_default();
    let confirm_by = (Utc::now() + Duration::minutes(CONFIRM_MINUTES)).min(pickup_until(&event));
    let id: Uuid = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "INSERT INTO reservations (event_id, name, email, locale, token_hash, confirm_by)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id",
        event.id,
        name,
        &email,
        locale.as_str(),
        token_hash(&token),
        confirm_by
    );
    for (position, item) in wanted.iter().enumerate() {
        // Taken by a parallel request: Postgres refuses this transaction, and its retry sees
        // the item as gone
        let held = sql_exec!(
            ctx.conn(),
            "INSERT INTO reservation_items (reservation_id, position, event_product_id, title)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (event_product_id) WHERE released_at IS NULL DO NOTHING",
            id,
            position as i32,
            item.event_product_id,
            &item.title
        );
        if held.rows_affected() == 0 {
            return Err(AppError::coded(
                axum::http::StatusCode::CONFLICT,
                "reservation.itemsGone",
                &[("titles", &item.title)],
            ));
        }
    }
    touch(ctx, event.id, &products).await;
    // "My reservations" of the account with this address
    let account: Option<Uuid> = sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT id FROM users WHERE lower(email) = $1 LIMIT 1",
        &email
    );
    if let Some(account) = account {
        ctx.touch(Topic::User(account));
    }
    notifications::notify_address(ctx, email, locale, |t: T| {
        let count = wanted.len() as i64;
        let values = [
            ("event", event.title.as_str()),
            ("time", &format_time(confirm_by)),
        ];
        // Not the name: anyone can send this mail to anyone
        Content {
            subject: t.t("reservation.confirm.subject", &values),
            heading: t.t("reservation.confirm.heading", &[]),
            paragraphs: vec![
                t.count("reservation.confirm.text", count, &values),
                t.t("reservation.confirm.until", &values),
            ],
            details: wanted
                .iter()
                .map(|item| Detail {
                    label: item.title.clone(),
                    value: format_euro(price_of(item.price, item.discount_percent)),
                })
                .collect(),
            link: t.link("reservation.confirm.link", link_path(&token)),
            footnote: Some(t.t("reservation.confirm.footnote", &[])),
            ..Content::default()
        }
    })
    .await?;
    Ok(Created { confirm_by })
}

/// The token stays behind the `#`: it never reaches a server log or another site.
fn link_path(token: &str) -> String {
    format!("/reservation#{token}")
}

/// What the item costs at the cash desk now; the seller may lower it until the pickup.
fn price_of(price: Decimal, discount_percent: Option<Decimal>) -> Decimal {
    discounted_price(price, discount_percent).cents()
}

#[derive(sqlx::FromRow)]
struct Reservation {
    id: Uuid,
    event_id: Uuid,
    name: String,
    email: String,
    locale: String,
    confirm_by: DateTime<Utc>,
    number: Option<i32>,
    packed_at: Option<DateTime<Utc>>,
    closed_as: Option<String>,
    desk_sale_id: Option<Uuid>,
}

const COLUMNS: &str =
    "id, event_id, name, email, locale, confirm_by, number, packed_at, closed_as, desk_sale_id";

impl Reservation {
    fn locale(&self) -> Locale {
        Locale::parse(&self.locale).unwrap_or_default()
    }

    /// `closed_as`, or that its time is over and `sweep` has not come by yet.
    fn ended(&self, event: &Event) -> Option<&str> {
        let pickup = pickup_until(event);
        let until = match self.number {
            Some(_) => pickup,
            None => self.confirm_by.min(pickup),
        };
        self.closed_as
            .as_deref()
            .or((until <= Utc::now()).then_some("expired"))
    }

    /// `pending` (not confirmed), `confirmed`, `packed` or how it ended (`closed_as`)
    fn status(&self, event: &Event) -> String {
        let status = match self.ended(event) {
            Some(ended) => ended,
            None if self.number.is_none() => "pending",
            None if self.packed_at.is_some() => "packed",
            None => "confirmed",
        };
        status.to_owned()
    }
}

async fn by_token(ctx: &mut Ctx, token: &str) -> sqlx::Result<Option<Reservation>> {
    Ok(sql_as!(
        fetch_optional,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT {COLUMNS} FROM reservations WHERE token_hash = $1"
        )),
        token_hash(token)
    ))
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OwnItem {
    /// None once the item was deleted
    product_id: Option<Uuid>,
    title: String,
    /// The price now; only of items still held
    price: Option<Decimal>,
    /// Why the item is not held any more
    released_as: Option<String>,
}

async fn own_items(ctx: &mut Ctx, reservation: Uuid) -> AppResult<Vec<OwnItem>> {
    type Row = (
        Option<Uuid>,
        String,
        Option<Decimal>,
        Option<Decimal>,
        Option<String>,
    );
    let rows: Vec<Row> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT ep.product_id, i.title, p.price, ep.discount_percent,
                CASE WHEN i.released_as IS NULL AND ep.id IS NULL THEN 'removed'
                     ELSE i.released_as END
         FROM reservation_items i LEFT JOIN event_products ep ON ep.id = i.event_product_id
         LEFT JOIN products p ON p.id = ep.product_id
         WHERE i.reservation_id = $1 ORDER BY i.position",
        reservation
    );
    Ok(rows
        .into_iter()
        .map(
            |(product_id, title, price, discount, released_as)| OwnItem {
                product_id,
                title,
                price: price
                    .filter(|_| released_as.is_none())
                    .map(|price| price_of(price, discount)),
                released_as,
            },
        )
        .collect())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OwnEvent {
    #[serde(rename = "_id")]
    id: Uuid,
    title: String,
    place: String,
    #[serde(with = "ms")]
    start_date: DateTime<Utc>,
    #[serde(with = "ms")]
    end_date: DateTime<Utc>,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OwnReservation {
    status: String,
    number: Option<i32>,
    name: String,
    #[serde(with = "ms")]
    confirm_by: DateTime<Utc>,
    #[serde(with = "ms")]
    pickup_until: DateTime<Utc>,
    event: OwnEvent,
    items: Vec<OwnItem>,
    total: Decimal,
    /// Picked up: what was paid
    receipt: Option<BuyerReceipt>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct TokenArgs {
    token: String,
}

/// The reservation behind the link of the mails; the link alone opens it.
async fn get_by_token(ctx: &mut Ctx, args: TokenArgs) -> AppResult<Option<OwnReservation>> {
    match by_token(ctx, &args.token).await? {
        Some(reservation) => own_view(ctx, reservation).await,
        None => Ok(None),
    }
}

async fn own_view(ctx: &mut Ctx, reservation: Reservation) -> AppResult<Option<OwnReservation>> {
    ctx.read(Topic::Reservations(reservation.event_id));
    ctx.read(Topic::Event(reservation.event_id));
    let Some(event) = docs::event(ctx.conn(), reservation.event_id).await? else {
        return Ok(None);
    };
    let items = own_items(ctx, reservation.id).await?;
    let receipt = match reservation.desk_sale_id {
        Some(sale) => {
            // An item of it can be undone later
            ctx.read(Topic::Sale(event.id));
            receipts::for_buyer(ctx, event.id, sale).await?
        }
        None => None,
    };
    Ok(Some(OwnReservation {
        status: reservation.status(&event),
        receipt,
        number: reservation.number,
        confirm_by: reservation.confirm_by,
        pickup_until: pickup_until(&event),
        total: items.iter().filter_map(|item| item.price).sum(),
        items,
        event: OwnEvent {
            id: event.id,
            place: event.place(),
            title: event.title,
            start_date: event.start_date,
            end_date: event.end_date,
        },
        name: reservation.name,
    }))
}

/// The reservations made with the confirmed address of the account `$1`: whoever can read its
/// mails has their links as well.
const OWN_SQL: &str = "email = (SELECT lower(btrim(u.email)) FROM users u
     WHERE u.id = $1 AND u.email_verified_at IS NOT NULL)";
const MAX_OWN: i64 = 50;

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MyReservation {
    #[serde(rename = "_id")]
    id: Uuid,
    status: String,
    number: Option<i32>,
    item_count: i64,
    #[serde(with = "ms")]
    pickup_until: DateTime<Utc>,
    event_title: String,
    #[serde(with = "ms")]
    start_date: DateTime<Utc>,
    #[serde(with = "ms")]
    end_date: DateTime<Utc>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NoArgs {}

/// What the current user reserved, without the links in the mails (#493): open ones first.
async fn get_mine(ctx: &mut Ctx, _: NoArgs) -> AppResult<Vec<MyReservation>> {
    let Some(user) = ctx.user else {
        return Ok(Vec::new());
    };
    ctx.read(Topic::User(user));
    let found: Vec<Reservation> = sql_as!(
        fetch_all,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT {COLUMNS} FROM reservations WHERE {OWN_SQL}
             ORDER BY closed_at IS NOT NULL, created_at DESC LIMIT {MAX_OWN}"
        )),
        user
    );
    let ids: Vec<Uuid> = found.iter().map(|reservation| reservation.id).collect();
    let counts: HashMap<Uuid, i64> = sql_as!(
        fetch_all,
        ctx.conn(),
        // What there is to pick up or was; of one that came to nothing all it once was
        "SELECT reservation_id, COALESCE(
                  NULLIF(count(*) FILTER (WHERE released_as IS NULL OR released_as = 'pickedUp'), 0),
                  count(*))
         FROM reservation_items WHERE reservation_id = ANY($1) GROUP BY reservation_id",
        ids
    )
    .into_iter()
    .collect();
    let ids: Vec<Uuid> = found
        .iter()
        .map(|reservation| reservation.event_id)
        .collect();
    let events: HashMap<Uuid, Event> = docs::events_where(ctx.conn(), "e.id = ANY($1)", &ids)
        .await?
        .into_iter()
        .map(|event| (event.id, event))
        .collect();
    for event in events.keys() {
        ctx.read(Topic::Reservations(*event));
        ctx.read(Topic::Event(*event));
    }
    Ok(found
        .into_iter()
        .filter_map(|reservation| {
            let event = events.get(&reservation.event_id)?;
            Some(MyReservation {
                status: reservation.status(event),
                number: reservation.number,
                item_count: counts.get(&reservation.id).copied().unwrap_or(0),
                pickup_until: pickup_until(event),
                event_title: event.title.clone(),
                start_date: event.start_date,
                end_date: event.end_date,
                id: reservation.id,
            })
        })
        .collect())
}

/// One's own reservation, by its id. Nothing about whose it is otherwise.
async fn mine(ctx: &mut Ctx, id: Uuid) -> AppResult<Option<Reservation>> {
    let Some(user) = ctx.user else {
        return Ok(None);
    };
    ctx.read(Topic::User(user));
    Ok(sql_as!(
        fetch_optional,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT {COLUMNS} FROM reservations WHERE {OWN_SQL} AND id = $2"
        )),
        user,
        id
    ))
}

async fn get_my_reservation(
    ctx: &mut Ctx,
    args: ReservationArgs,
) -> AppResult<Option<OwnReservation>> {
    match mine(ctx, args.reservation_id.0).await? {
        Some(reservation) => own_view(ctx, reservation).await,
        None => Ok(None),
    }
}

/// The person comes with the link of the mail or signed in with its address.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct OwnArgs {
    token: Option<String>,
    reservation_id: Option<Id>,
}

async fn own(ctx: &mut Ctx, args: OwnArgs) -> AppResult<Reservation> {
    let found = match (args.token, args.reservation_id) {
        (Some(token), None) => by_token(ctx, &token).await?,
        (None, Some(id)) => mine(ctx, id.0).await?,
        _ => None,
    };
    found.ok_or_else(|| AppError::not_found("reservation.unknown"))
}

#[derive(Serialize)]
struct Confirmed {
    number: i32,
}

/// The person confirmed their address: the reservation gets its pickup number and holds
/// until the pickup deadline. Clicking twice gives the same number.
async fn confirm(ctx: &mut Ctx, args: OwnArgs) -> AppResult<Confirmed> {
    // Only the hash of the token is stored: whoever comes signed in gets the way there
    let link = args.token.as_deref().map(link_path);
    let reservation = own(ctx, args).await?;
    let link = link.unwrap_or_else(|| format!("/my-reservations/{}", reservation.id));
    let event = docs::event(ctx.conn(), reservation.event_id)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.event"))?;
    if reservation.ended(&event).is_some() {
        return Err(AppError::bad_request("reservation.over"));
    }
    if let Some(number) = reservation.number {
        return Ok(Confirmed { number });
    }
    // Switched off meanwhile: the team would not see who comes (see `assert_unused`)
    if !event.resolved_features().reservations {
        return Err(AppError::bad_request("reservation.closed"));
    }
    // The update makes parallel confirmations wait for each other: no number twice
    let number: i32 = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "UPDATE events SET last_pickup_number = last_pickup_number + 1
         WHERE id = $1 RETURNING last_pickup_number",
        event.id
    );
    sql_exec!(
        ctx.conn(),
        "UPDATE reservations SET confirmed_at = now(), number = $2 WHERE id = $1",
        reservation.id,
        number
    );
    let items = own_items(ctx, reservation.id).await?;
    let until = pickup_until(&event);
    notifications::notify_address(
        ctx,
        reservation.email.clone(),
        reservation.locale(),
        |t: T| {
            let shown = number.to_string();
            let values = [("event", event.title.as_str()), ("number", shown.as_str())];
            let held = items.iter().filter(|item| item.price.is_some());
            let mut details = vec![Detail {
                label: t.t("reservation.number", &[]),
                value: shown.clone(),
            }];
            details.push(Detail {
                label: t.t("reservation.bazaar", &[]),
                value: format_range(event.start_date, Some(event.end_date), t.0),
            });
            details.push(Detail {
                label: t.t("reservation.until", &[]),
                value: deadline_text(until, t),
            });
            let place = event.place();
            if !place.is_empty() {
                details.push(Detail {
                    label: t.t("reminder.location", &[]),
                    value: place,
                });
            }
            details.extend(held.clone().map(|item| Detail {
                label: item.title.clone(),
                value: format_euro(item.price.unwrap_or_default()),
            }));
            details.push(Detail {
                label: t.t("reservation.total", &[]),
                value: format_euro(held.filter_map(|item| item.price).sum()),
            });
            Content {
                subject: t.t("reservation.confirmed.subject", &values),
                heading: t.t("reservation.confirmed.heading", &values),
                paragraphs: vec![t.t("reservation.confirmed.text", &values)],
                details,
                detail_style: DetailStyle::Sum,
                link: t.link("reservation.confirmed.link", link.as_str()),
                footnote: Some(t.t("reservation.confirmed.footnote", &[])),
                ..Content::default()
            }
        },
    )
    .await?;
    touch(ctx, event.id, &[]).await;
    Ok(Confirmed { number })
}

fn deadline_text(until: DateTime<Utc>, t: T) -> String {
    t.t(
        "reservation.deadline",
        &[
            ("date", &format_date(until, t.0)),
            ("time", &format_time(until)),
        ],
    )
}

#[derive(Serialize)]
struct Success {
    success: bool,
}

const DONE: Success = Success { success: true };

/// The person does not want the items any more, before or after confirming.
async fn cancel(ctx: &mut Ctx, args: OwnArgs) -> AppResult<Success> {
    let reservation = own(ctx, args).await?;
    close(ctx, &[reservation.id], "cancelled").await?;
    Ok(DONE)
}

// --- the team

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct TeamItem {
    #[serde(skip)]
    reservation_id: Uuid,
    product_id: Option<Uuid>,
    title: String,
    price: Option<Decimal>,
    image: Option<Uuid>,
    /// What the label shows of the seller: their number or their sorting mark
    seller_number: Option<i32>,
    sort_code: Option<i32>,
    location_label: Option<String>,
    internal_note: Option<String>,
    released_as: Option<String>,
    #[serde(skip)]
    discount_percent: Option<Decimal>,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TeamReservation {
    #[serde(rename = "_id")]
    id: Uuid,
    number: i32,
    name: String,
    /// Only for who may see the sellers' contact data
    email: Option<String>,
    #[serde(with = "ms")]
    confirmed_at: DateTime<Utc>,
    #[serde(with = "ms_opt")]
    packed_at: Option<DateTime<Utc>>,
    #[serde(with = "ms_opt")]
    closed_at: Option<DateTime<Utc>>,
    closed_as: Option<String>,
    items: Vec<TeamItem>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TeamReservations {
    #[serde(with = "ms")]
    pickup_until: DateTime<Utc>,
    /// Reservations whose address is not confirmed yet
    pending: i64,
    reservations: Vec<TeamReservation>,
}

#[derive(sqlx::FromRow)]
struct TeamRow {
    id: Uuid,
    number: i32,
    name: String,
    email: String,
    confirmed_at: DateTime<Utc>,
    packed_at: Option<DateTime<Utc>>,
    closed_at: Option<DateTime<Utc>>,
    closed_as: Option<String>,
}

/// The confirmed reservations with everything needed to pack them, open ones first, by
/// pickup number. Event team only.
async fn list_for_team(ctx: &mut Ctx, args: EventArgs) -> AppResult<TeamReservations> {
    let event_id = args.event_id.0;
    let view = require_seller_view(ctx, event_id).await?;
    ctx.read(Topic::Event(event_id));
    ctx.read(Topic::Reservations(event_id));
    let event = docs::event(ctx.conn(), event_id)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.event"))?;
    let rows: Vec<TeamRow> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT id, number, name, email, confirmed_at, packed_at, closed_at, closed_as
         FROM reservations WHERE event_id = $1 AND confirmed_at IS NOT NULL
         ORDER BY closed_at IS NOT NULL, number LIMIT $2",
        event_id,
        MAX_LISTED
    );
    let ids: Vec<Uuid> = rows.iter().map(|row| row.id).collect();
    let items: Vec<TeamItem> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT i.reservation_id, ep.product_id, i.title, p.price, ep.discount_percent,
                (SELECT file_id FROM product_images m WHERE m.product_id = p.id
                 ORDER BY position LIMIT 1) AS image,
                s.number AS seller_number, u.sort_code, l.label AS location_label,
                ep.internal_note,
                CASE WHEN i.released_as IS NULL AND ep.id IS NULL THEN 'removed'
                     ELSE i.released_as END AS released_as
         FROM reservation_items i
         LEFT JOIN event_products ep ON ep.id = i.event_product_id
         LEFT JOIN products p ON p.id = ep.product_id
         LEFT JOIN users u ON u.id = p.vendor_id
         LEFT JOIN event_sellers s ON s.event_id = ep.event_id AND s.user_id = p.vendor_id
         LEFT JOIN event_location_categories l ON l.id = ep.location_category_id
         WHERE i.reservation_id = ANY($1) ORDER BY i.position",
        &ids
    );
    let mut by_reservation: HashMap<Uuid, Vec<TeamItem>> = HashMap::new();
    let marks = event.resolved_features().label_mark == "universal";
    for mut item in items {
        item.sort_code = item.sort_code.filter(|_| marks);
        item.price = item
            .price
            .map(|price| price_of(price, item.discount_percent));
        by_reservation
            .entry(item.reservation_id)
            .or_default()
            .push(item);
    }
    let pending: i64 = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT count(*) FROM reservations
         WHERE event_id = $1 AND confirmed_at IS NULL AND closed_at IS NULL",
        event_id
    );
    let contact = view.shows_contact();
    Ok(TeamReservations {
        pickup_until: pickup_until(&event),
        pending,
        reservations: rows
            .into_iter()
            .map(|row| TeamReservation {
                items: by_reservation.remove(&row.id).unwrap_or_default(),
                id: row.id,
                number: row.number,
                name: row.name,
                email: contact.then_some(row.email),
                confirmed_at: row.confirmed_at,
                packed_at: row.packed_at,
                closed_at: row.closed_at,
                closed_as: row.closed_as,
            })
            .collect(),
    })
}

async fn by_id(ctx: &mut Ctx, id: Uuid) -> AppResult<Reservation> {
    let reservation: Option<Reservation> = sql_as!(
        fetch_optional,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!("SELECT {COLUMNS} FROM reservations WHERE id = $1")),
        id
    );
    reservation.ok_or_else(|| AppError::not_found("reservation.unknown"))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PackedArgs {
    reservation_id: Id,
    packed: bool,
}

/// The bag is packed, or opened again. A reservation that ended without a pickup can only
/// be unpacked: its items went back to their places.
async fn set_packed(ctx: &mut Ctx, args: PackedArgs) -> AppResult<Success> {
    ctx.require_user()?;
    let reservation = by_id(ctx, args.reservation_id.0).await?;
    require_team(ctx, reservation.event_id).await?;
    if args.packed && (reservation.closed_as.is_some() || reservation.number.is_none()) {
        return Err(AppError::bad_request("reservation.over"));
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE reservations SET packed_at = CASE WHEN $2 THEN COALESCE(packed_at, now()) END
         WHERE id = $1",
        reservation.id,
        args.packed
    );
    touch(ctx, reservation.event_id, &[]).await;
    Ok(DONE)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ReservationArgs {
    reservation_id: Id,
}

/// The team calls a reservation off, e.g. when asked by phone; the person gets a mail.
/// Needs the right to sell, like selling a reserved item at the desk.
async fn cancel_for_team(ctx: &mut Ctx, args: ReservationArgs) -> AppResult<Success> {
    ctx.require_user()?;
    let reservation = by_id(ctx, args.reservation_id.0).await?;
    require_permission(ctx, reservation.event_id, Permission::Sale).await?;
    if reservation.closed_as.is_some() {
        return Ok(DONE);
    }
    close(ctx, &[reservation.id], "team").await?;
    if let (Some(number), Some(event)) = (
        reservation.number,
        docs::event(ctx.conn(), reservation.event_id).await?,
    ) {
        notify_over(ctx, &reservation, number, &event, "team").await?;
    }
    Ok(DONE)
}

/// `why`: `team` or `deleted` (the whole bazaar is gone)
async fn notify_over(
    ctx: &mut Ctx,
    reservation: &Reservation,
    number: i32,
    event: &Event,
    why: &str,
) -> AppResult<()> {
    notifications::notify_address(
        ctx,
        reservation.email.clone(),
        reservation.locale(),
        |t: T| {
            let number = number.to_string();
            let values = [("event", event.title.as_str()), ("number", number.as_str())];
            Content {
                subject: t.t("reservation.over.subject", &values),
                heading: t.t("reservation.over.heading", &[]),
                paragraphs: vec![t.t(&format!("reservation.over.{why}"), &values)],
                ..Content::default()
            }
        },
    )
    .await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ReleaseArgs {
    reservation_id: Id,
    product_id: Id,
}

/// The team takes one item out of a reservation, e.g. a damaged one; it is on sale again.
async fn release_item(ctx: &mut Ctx, args: ReleaseArgs) -> AppResult<Success> {
    ctx.require_user()?;
    let reservation = by_id(ctx, args.reservation_id.0).await?;
    require_permission(ctx, reservation.event_id, Permission::Sale).await?;
    let relation: Option<Uuid> = sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT ep.id FROM reservation_items i JOIN event_products ep ON ep.id = i.event_product_id
         WHERE i.reservation_id = $1 AND ep.product_id = $2 AND i.released_at IS NULL",
        reservation.id,
        args.product_id.0
    );
    if let Some(relation) = relation {
        item_gone(ctx, relation, "team").await?;
        ctx.touch(Topic::Product(args.product_id.0));
    }
    Ok(DONE)
}

// --- what ends on its own

/// Before a bazaar is deleted, its reservations go with it: whoever confirmed gets a mail.
pub async fn event_deleted(ctx: &mut Ctx, event: &Event) -> AppResult<()> {
    let open: Vec<Reservation> = sql_as!(
        fetch_all,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT {COLUMNS} FROM reservations
             WHERE event_id = $1 AND confirmed_at IS NOT NULL AND closed_at IS NULL"
        )),
        event.id
    );
    for reservation in &open {
        let number = reservation.number.unwrap_or_default();
        notify_over(ctx, reservation, number, event, "deleted").await?;
    }
    Ok(())
}

/// The account with this address is anonymized: its reservations end and go.
pub async fn forget_address(ctx: &mut Ctx, email: &str) -> AppResult<()> {
    let ids: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT id FROM reservations WHERE email = $1",
        email
    );
    close(ctx, &ids, "cancelled").await?;
    sql_exec!(
        ctx.conn(),
        "DELETE FROM reservations WHERE id = ANY($1)",
        &ids
    );
    Ok(())
}

/// Used by the retention job: names and addresses of who never confirmed go after a day
/// (`$1`), the others some time after the bazaar (`$2`, days), when questions are settled.
pub const CLEAN_UP_SQL: &str = "DELETE FROM reservations r USING events e
     WHERE e.id = r.event_id
       AND ((r.confirmed_at IS NULL AND r.confirm_by < now() - interval '1 day')
            OR e.end_date < now() - make_interval(days => $1))";
pub const KEPT_DAYS: i32 = 14;

#[derive(Deserialize, Default)]
#[serde(deny_unknown_fields)]
struct SweepArgs {}

#[derive(Serialize)]
struct Swept {
    expired: usize,
    told: usize,
    more: bool,
}

/// Frees the items of reservations nobody confirmed or picked up in time, and tells people
/// which of their items they do not get: one mail for all that were lost meanwhile.
async fn sweep(ctx: &mut Ctx, _: SweepArgs) -> AppResult<Swept> {
    let expired: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT r.id FROM reservations r JOIN events e ON e.id = r.event_id
             WHERE r.closed_at IS NULL
               AND CASE WHEN r.confirmed_at IS NULL THEN r.confirm_by ELSE {PICKUP_UNTIL_SQL} END <= now()
             LIMIT $1"
        )),
        SWEEP_BATCH_SIZE
    );
    close(ctx, &expired, "expired").await?;
    let lost: Vec<(Uuid, Vec<String>)> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT reservation_id, array_agg(title ORDER BY position) FROM reservation_items
         WHERE tell GROUP BY reservation_id LIMIT $1",
        SWEEP_BATCH_SIZE
    );
    for (id, titles) in &lost {
        let reservation = by_id(ctx, *id).await?;
        sql_exec!(
            ctx.conn(),
            "UPDATE reservation_items SET tell = false WHERE reservation_id = $1 AND tell",
            id
        );
        // Cancelled or picked up meanwhile: nothing to tell any more
        if !matches!(reservation.closed_as.as_deref(), None | Some("lost")) {
            continue;
        }
        let Some(event) = docs::event(ctx.conn(), reservation.event_id).await? else {
            continue;
        };
        notify_lost(ctx, &reservation, &event, titles).await?;
    }
    Ok(Swept {
        expired: expired.len(),
        told: lost.len(),
        more: expired.len() as i64 == SWEEP_BATCH_SIZE || lost.len() as i64 == SWEEP_BATCH_SIZE,
    })
}

async fn notify_lost(
    ctx: &mut Ctx,
    reservation: &Reservation,
    event: &Event,
    titles: &[String],
) -> AppResult<()> {
    let left = own_items(ctx, reservation.id)
        .await?
        .iter()
        .filter(|item| item.released_as.is_none())
        .count() as i64;
    let number = reservation.number.unwrap_or_default().to_string();
    notifications::notify_address(
        ctx,
        reservation.email.clone(),
        reservation.locale(),
        |t: T| {
            let count = titles.len() as i64;
            let named = titles.join(", ");
            let values = [
                ("event", event.title.as_str()),
                ("number", number.as_str()),
                ("titles", named.as_str()),
            ];
            Content {
                subject: t.t("reservation.lost.subject", &values),
                heading: t.count("reservation.lost.heading", count, &values),
                paragraphs: vec![
                    t.count("reservation.lost.text", count, &values),
                    if left > 0 {
                        t.count("reservation.lost.left", left, &values)
                    } else {
                        t.t("reservation.lost.none", &values)
                    },
                ],
                ..Content::default()
            }
        },
    )
    .await
}

/// Minutely cron: `sweep` until nothing is left, each batch in its own transaction.
pub fn sweep_job(state: AppState, _: Value) -> BoxFuture<'static, anyhow::Result<()>> {
    async move {
        loop {
            let result = crate::rpc::call(&state, None, SWEEP_JOB, json!({}))
                .await
                .map_err(|err| anyhow::anyhow!("{err}"))?;
            if result["more"] != Value::Bool(true) {
                return Ok(());
            }
        }
    }
    .boxed()
}
