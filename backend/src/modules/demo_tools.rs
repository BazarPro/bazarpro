//! Tools for trying out a demo or review instance: change the account with one click, move
//! a bazaar through its phases, fill it with sellers, items, sales and volunteers.
//!
//! They give nobody more than the password of the demo data ("123456", in the source and on
//! the login page) already does:
//! - They exist only with `DEMO_TOOLS=true` in the server's environment and in demo mode.
//! - Accounts can be switched to only while they have that very password.
//! - Everything else needs an administrator, or an instance whose demo administrator still
//!   has it, as in the review apps. The public demo gives its administrator another one.
//!
//! Time is not simulated: a hundred places compare with the real clock, also in Postgres and
//! the browser. Instead `shiftEvent` moves all dates of one bazaar together.

use axum::Json;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum_extra::extract::CookieJar;
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use sqlx::PgConnection;
use uuid::Uuid;

use super::access::is_platform_admin;
use super::docs::{self, Event};
use super::event_dates::DateKind;
use super::event_products::{assert_category_allowed, touch_listing};
use super::event_roles::{self, Role};
use super::event_seller::seller_places_taken;
use super::events::is_event_approved;
use super::seller_numbers::next_seller_number;
use super::{events, offers, reminders};
use crate::auth::password_flows::{SignInResult, signed_in};
use crate::auth::users::ensure_login_enabled;
use crate::auth::{AuthUser, session};
use crate::config::Config;
use crate::demo::catalog::{self, BIKE_MARKET, BOOKS, GENERAL, Item, KIDS, SELLERS, SKI};
use crate::demo::{PASSWORD_HASH, core::SEED_ADMIN_EMAIL};
use crate::error::{AppError, AppResult};
use crate::flags::{self, ADMIN_FLAGS};
use crate::i18n::Locale;
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::{Id, ms, ms_opt};
use crate::{AppState, jobs};

const FLAGS_TOPIC: Topic = Topic::Table("feature_flags");
/// How far from now a bazaar can be moved. Below a year after its end, where the retention
/// job begins to delete (`Retention::event_public_days`)
const MAX_SHIFT_DAYS: i64 = 300;
const MAX_SELLERS: usize = 20;
const MAX_ITEMS: usize = 20;
/// The dates kept in `events.features`, see `features::Stored`
const FEATURE_DATES: [&str; 8] = [
    "registrationStartsAt",
    "registrationEndsAt",
    "sellerNumbersUntil",
    "itemRegistrationEndsAt",
    "discountStartsAt",
    "reservationsStartAt",
    "reservationsEndAt",
    "reservationsPickupUntil",
];

pub fn register(registry: &mut Registry) {
    register!(registry, Query "demoTools.isAvailable" => is_available);
    register!(registry, Query "demoTools.get" => get);
    register!(registry, Mutation "demoTools.shiftEvent" => shift_event);
    register!(registry, Mutation "demoTools.addSellers" => add_sellers);
    register!(registry, Mutation "demoTools.handInItems" => hand_in_items);
    register!(registry, Mutation "demoTools.sellItems" => sell_items);
    register!(registry, Mutation "demoTools.fillShifts" => fill_shifts);
    register!(registry, Mutation "demoTools.setEvent" => set_event);
    register!(registry, Mutation "demoTools.setFlag" => set_flag);
    register!(registry, Mutation "demoTools.runDueJobs" => run_due_jobs);
}

async fn available(conn: &mut PgConnection, config: &Config) -> sqlx::Result<bool> {
    Ok(config.demo_tools && flags::get(conn, flags::DEMO_MODE, false).await?)
}

fn unavailable() -> AppError {
    AppError::forbidden("demoTools.unavailable")
}

/// Whether more than switching accounts is allowed: the caller is an administrator, or could
/// be one at once with the known password.
async fn may_control(conn: &mut PgConnection, user: Option<Uuid>) -> sqlx::Result<bool> {
    if is_platform_admin(conn, user).await? {
        return Ok(true);
    }
    let open: bool = sql_scalar!(
        fetch_one,
        conn,
        "SELECT EXISTS (SELECT 1 FROM users u JOIN auth_accounts a ON a.user_id = u.id
           WHERE u.email = $1 AND u.system_role = 'admin' AND u.status = 'active'
             AND a.provider = 'password' AND a.secret = $2)",
        SEED_ADMIN_EMAIL,
        PASSWORD_HASH
    );
    Ok(open)
}

async fn require_control(ctx: &mut Ctx) -> AppResult<()> {
    let config = ctx.state.config.clone();
    let user = ctx.user;
    if available(ctx.conn(), &config).await? && may_control(ctx.conn(), user).await? {
        Ok(())
    } else {
        Err(unavailable())
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SwitchRequest {
    user_id: Id,
}

/// `POST /api/auth/demo-switch`: signs in as another demo account, as its known password
/// would. The session before it ends, as with signing out.
pub async fn switch_account(
    State(state): State<AppState>,
    current: Option<AuthUser>,
    headers: HeaderMap,
    jar: CookieJar,
    Json(request): Json<SwitchRequest>,
) -> AppResult<(CookieJar, Json<SignInResult>)> {
    let mut tx = state.db.begin().await?;
    if !available(&mut tx, &state.config).await? {
        return Err(unavailable());
    }
    let account: Option<Uuid> = sql_scalar!(
        fetch_optional,
        &mut *tx,
        "SELECT u.id FROM users u JOIN auth_accounts a ON a.user_id = u.id
         WHERE u.id = $1 AND a.provider = 'password' AND a.secret = $2
           AND a.email_verified IS NOT NULL AND u.status = 'active'",
        request.user_id.0,
        PASSWORD_HASH
    );
    let account = account.ok_or_else(unavailable)?;
    ensure_login_enabled(&mut tx, Some(account)).await?;
    if let Some(current) = current {
        session::delete(&mut tx, current.session_id).await?;
    }
    let token = session::create(&mut tx, account).await?;
    tx.commit().await?;
    Ok(signed_in(&state, &headers, jar, token))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NoArgs {}

/// For the button in the header; the panel asks for the rest when it opens.
async fn is_available(ctx: &mut Ctx, _: NoArgs) -> AppResult<bool> {
    ctx.read(FLAGS_TOPIC);
    let config = ctx.state.config.clone();
    Ok(available(ctx.conn(), &config).await?)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct GetArgs {
    event_id: Option<Id>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Overview {
    /// More than switching accounts, see `may_control`
    control: bool,
    accounts: Vec<Account>,
    events: Vec<ListedEvent>,
    event: Option<EventState>,
    flags: Vec<FlagState>,
}

#[derive(sqlx::FromRow, Serialize)]
#[serde(rename_all = "camelCase")]
struct Account {
    #[serde(rename = "_id")]
    id: Uuid,
    name: String,
    email: String,
    /// The most a user is at the chosen bazaar, administrators everywhere
    role: String,
    /// Organizes any bazaar, for the choice without one
    organizes: bool,
}

#[derive(sqlx::FromRow, Serialize)]
#[serde(rename_all = "camelCase")]
struct ListedEvent {
    #[serde(rename = "_id")]
    id: Uuid,
    title: String,
    #[serde(with = "ms")]
    start_date: DateTime<Utc>,
    #[serde(with = "ms")]
    end_date: DateTime<Utc>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct EventState {
    #[serde(rename = "_id")]
    id: Uuid,
    #[serde(with = "ms")]
    start_date: DateTime<Utc>,
    #[serde(with = "ms")]
    end_date: DateTime<Utc>,
    #[serde(with = "ms_opt")]
    dropoff_start: Option<DateTime<Utc>>,
    #[serde(with = "ms_opt")]
    dropoff_end: Option<DateTime<Utc>>,
    /// Of the last drop-off, when there are several: until then items are announced
    #[serde(with = "ms_opt")]
    last_dropoff_end: Option<DateTime<Utc>>,
    #[serde(with = "ms_opt")]
    pickup_start: Option<DateTime<Utc>>,
    #[serde(with = "ms_opt")]
    pickup_end: Option<DateTime<Utc>>,
    #[serde(with = "ms_opt")]
    registration_starts_at: Option<DateTime<Utc>>,
    #[serde(with = "ms_opt")]
    registration_ends_at: Option<DateTime<Utc>>,
    #[serde(with = "ms_opt")]
    item_registration_ends_at: Option<DateTime<Utc>>,
    #[serde(with = "ms_opt")]
    discount_starts_at: Option<DateTime<Utc>>,
    /// The switches, not whether it is open right now
    registration_open: bool,
    item_registration_open: bool,
    approved: bool,
    sellers: i64,
    announced: i64,
    handed_in: i64,
    sold: i64,
    /// Places in the volunteer plan, and how many are taken
    shift_places: i64,
    shift_entries: i64,
}

#[derive(Serialize)]
struct FlagState {
    key: &'static str,
    value: bool,
}

/// What the panel shows; null where the tools are off. Without control only the accounts
/// and the bazaars their organizers could show anyone.
async fn get(ctx: &mut Ctx, args: GetArgs) -> AppResult<Option<Overview>> {
    ctx.read(FLAGS_TOPIC);
    ctx.read(Topic::Events);
    let config = ctx.state.config.clone();
    if !available(ctx.conn(), &config).await? {
        return Ok(None);
    }
    let user = ctx.user;
    let control = may_control(ctx.conn(), user).await?;
    let events: Vec<ListedEvent> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT e.id, e.title, e.start_date, e.end_date FROM events e
         WHERE $1 OR EXISTS (SELECT 1 FROM auth_accounts a WHERE a.user_id = e.organizer_id
                               AND a.provider = 'password' AND a.secret = $2)
         ORDER BY e.start_date DESC, e.id LIMIT 200",
        control,
        PASSWORD_HASH
    );
    let chosen = args
        .event_id
        .map(|id| id.0)
        .filter(|id| events.iter().any(|event| event.id == *id));
    if let Some(event) = chosen {
        ctx.read(Topic::Event(event));
    }
    let accounts: Vec<Account> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT u.id, COALESCE(NULLIF(trim(concat_ws(' ', u.first_name, u.last_name)), ''),
                               u.name, u.email) AS name, u.email,
           CASE WHEN u.system_role = 'admin' THEN 'admin'
                WHEN bool_or(r.role = 'organizer' AND r.event_id = $2) THEN 'organizer'
                WHEN bool_or(r.role = 'coorganizer' AND r.event_id = $2) THEN 'helper'
                WHEN bool_or(r.role = 'seller' AND r.event_id = $2) THEN 'seller'
                ELSE 'none' END AS role,
           COALESCE(bool_or(r.role = 'organizer'), false) AS organizes
         FROM users u JOIN auth_accounts a ON a.user_id = u.id
           LEFT JOIN event_roles r ON r.user_id = u.id
         WHERE a.provider = 'password' AND a.secret = $1 AND a.email_verified IS NOT NULL
           AND u.status = 'active' AND u.email IS NOT NULL
         GROUP BY u.id ORDER BY name, u.id LIMIT 500",
        PASSWORD_HASH,
        chosen
    );
    let event = match chosen {
        Some(id) if control => event_state(ctx, id).await?,
        _ => None,
    };
    let mut flags = Vec::new();
    if control {
        for (key, default) in switchable_flags() {
            let value = flags::get(ctx.conn(), key, default).await?;
            flags.push(FlagState { key, value });
        }
    }
    Ok(Some(Overview {
        control,
        accounts,
        events,
        event,
        flags,
    }))
}

/// Not the demo mode: switching it off would take these tools away.
fn switchable_flags() -> impl Iterator<Item = (&'static str, bool)> {
    ADMIN_FLAGS
        .into_iter()
        .filter(|(key, _)| *key != flags::DEMO_MODE)
}

async fn event_state(ctx: &mut Ctx, id: Uuid) -> AppResult<Option<EventState>> {
    let Some(event) = docs::event(ctx.conn(), id).await? else {
        return Ok(None);
    };
    let count = |status: &str| {
        format!("(SELECT count(*) FROM event_products WHERE event_id = $1 AND status = '{status}')")
    };
    let counts: (i64, i64, i64, i64, i64, i64) = sql_as!(
        fetch_one,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT (SELECT count(*) FROM event_sellers WHERE event_id = $1), {}, {}, {},
               (SELECT COALESCE(sum(capacity), 0)::bigint FROM volunteer_tasks WHERE event_id = $1),
               (SELECT count(*) FROM volunteer_entries WHERE event_id = $1)",
            count("announced"),
            count("available"),
            count("sold")
        )),
        id
    );
    let features = event.resolved_features();
    let logistics = event.seller_logistics.clone().unwrap_or_default();
    Ok(Some(EventState {
        id,
        start_date: event.start_date,
        end_date: event.end_date,
        dropoff_start: logistics.dropoff_start,
        dropoff_end: logistics.dropoff_end,
        last_dropoff_end: event.last_end(DateKind::Dropoff),
        pickup_start: logistics.pickup_start,
        pickup_end: logistics.pickup_end,
        registration_starts_at: features.registration_starts_at,
        registration_ends_at: features.registration_ends_at,
        item_registration_ends_at: features.item_registration_ends_at,
        discount_starts_at: features.discount_starts_at,
        registration_open: features.registration_open,
        item_registration_open: features.item_registration_open,
        approved: is_event_approved(&event),
        sellers: counts.0,
        announced: counts.1,
        handed_in: counts.2,
        sold: counts.3,
        shift_places: counts.4,
        shift_entries: counts.5,
    }))
}

async fn load(ctx: &mut Ctx, id: Uuid) -> AppResult<Event> {
    docs::require_event(ctx, id).await
}

fn touch_event(ctx: &mut Ctx, id: Uuid) {
    ctx.touch(Topic::Event(id));
    ctx.touch(Topic::Events);
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ShiftArgs {
    event_id: Id,
    /// Positive: the bazaar moves into the future, as if the clock went back
    minutes: i64,
}

/// Moves every date of a bazaar by the same span, also a running or past one: start and
/// end, drop-off and pickup, further dates, the registration windows, discounts, shifts and
/// time slots. Reminders
/// already sent count as sent when time goes on, and are due again when it goes back.
async fn shift_event(ctx: &mut Ctx, args: ShiftArgs) -> AppResult<()> {
    require_control(ctx).await?;
    let event = load(ctx, args.event_id.0).await?;
    let now = Utc::now();
    let limit = Duration::days(MAX_SHIFT_DAYS);
    let too_far = || {
        AppError::coded(
            StatusCode::BAD_REQUEST,
            "demoTools.tooFar",
            &[("days", &MAX_SHIFT_DAYS.to_string())],
        )
    };
    let by = Duration::try_minutes(args.minutes).ok_or_else(too_far)?;
    let moved = |time: DateTime<Utc>| time.checked_add_signed(by);
    let within = |time: DateTime<Utc>| (time - now).abs() <= limit;
    if !moved(event.start_date).is_some_and(within) || !moved(event.end_date).is_some_and(within) {
        return Err(too_far());
    }
    let shift_ms = by.num_milliseconds();
    let forgets = shift_ms > 0;
    let mut features: Map<String, Value> = event
        .features
        .as_ref()
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    for key in FEATURE_DATES {
        if let Some(time) = features.get(key).and_then(Value::as_f64) {
            features.insert(key.to_owned(), json!(time + shift_ms as f64));
        }
    }
    let extra_dates = features.get_mut("extraDates").and_then(Value::as_array_mut);
    for date in extra_dates.into_iter().flatten() {
        for key in ["start", "end"] {
            if let Some(time) = date.get(key).and_then(Value::as_f64) {
                date[key] = json!(time + shift_ms as f64);
            }
        }
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE events SET start_date = start_date + m.by, end_date = end_date + m.by,
           dropoff_start = dropoff_start + m.by, dropoff_end = dropoff_end + m.by,
           pickup_start = pickup_start + m.by, pickup_end = pickup_end + m.by,
           publish_at = publish_at + m.by,
           features = CASE WHEN features IS NULL THEN NULL ELSE $3 END,
           reminder_day_before_sent_for =
             CASE WHEN $4 THEN NULL ELSE reminder_day_before_sent_for + m.by END,
           reminder_pickup_sent_for =
             CASE WHEN $4 THEN NULL ELSE reminder_pickup_sent_for + m.by END,
           reminder_items_sent_for =
             CASE WHEN $4 THEN NULL ELSE reminder_items_sent_for + m.by END,
           export_reminder_sent_for =
             CASE WHEN $4 THEN NULL ELSE export_reminder_sent_for + m.by END
         FROM (SELECT make_interval(mins => $2) AS by) m WHERE id = $1",
        event.id,
        args.minutes as i32,
        Value::Object(features),
        forgets
    );
    sql_exec!(
        ctx.conn(),
        "UPDATE volunteer_tasks SET starts = starts + $2, ends = ends + $2 WHERE event_id = $1",
        event.id,
        shift_ms
    );
    sql_exec!(
        ctx.conn(),
        "UPDATE volunteer_entries SET reminded_for = CASE WHEN $3 THEN NULL ELSE reminded_for + $2 END
         WHERE event_id = $1 AND reminded_for IS NOT NULL",
        event.id,
        shift_ms,
        forgets
    );
    for sql in [
        "UPDATE cash_register_shifts s SET started_at = started_at + make_interval(mins => $2),
           ended_at = ended_at + make_interval(mins => $2)
         FROM cash_registers r WHERE r.id = s.register_id AND r.event_id = $1",
        "UPDATE cash_registers SET counted_at = counted_at + make_interval(mins => $2)
         WHERE event_id = $1 AND counted_at IS NOT NULL",
    ] {
        sql_exec!(ctx.conn(), sql, event.id, args.minutes as i32);
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE time_slots SET starts = starts + m.by, ends = ends + m.by
         FROM (SELECT make_interval(mins => $2) AS by) m WHERE event_id = $1",
        event.id,
        args.minutes as i32
    );
    ctx.touch(Topic::Slots(event.id));
    if forgets {
        // Mailed to who waits for bazaars nearby once it is there and opens again
        sql_exec!(
            ctx.conn(),
            "WITH shown AS (DELETE FROM bazaar_appearances WHERE event_id = $1)
             DELETE FROM bazaar_openings WHERE event_id = $1",
            event.id
        );
    }
    // Not confirmed yet: the time left for it stays the same distance from the bazaar
    sql_exec!(
        ctx.conn(),
        "UPDATE reservations SET confirm_by = confirm_by + make_interval(mins => $2)
         WHERE event_id = $1 AND confirmed_at IS NULL AND closed_at IS NULL",
        event.id,
        args.minutes as i32
    );
    sql_exec!(
        ctx.conn(),
        "UPDATE pickup_passes SET valid_until = valid_until + make_interval(mins => $2)
         WHERE event_id = $1",
        event.id,
        args.minutes as i32
    );
    // Single invitations have no plan, they only wait for the publication. Mails already sent
    // get older with the bazaar, so the reminder comes due
    sql_exec!(
        ctx.conn(),
        "UPDATE event_invitations SET sent_at = LEAST(now(), sent_at + m.by),
           reminded_at = LEAST(now(), reminded_at + m.by),
           send_at = CASE WHEN sent_at IS NULL THEN send_at + m.by ELSE send_at END
         FROM (SELECT make_interval(mins => $2) AS by) m WHERE event_id = $1 AND from_list",
        event.id,
        args.minutes as i32
    );
    touch_event(ctx, event.id);
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SellersArgs {
    event_id: Id,
    sellers: usize,
    items: usize,
    locale: Option<String>,
}

#[derive(Serialize)]
struct Done {
    count: usize,
}

/// Registers demo sellers with announced items, whatever phase the bazaar is in; only its
/// limits hold. Sellers added before are used again at other bazaars.
async fn add_sellers(ctx: &mut Ctx, args: SellersArgs) -> AppResult<Done> {
    require_control(ctx).await?;
    let locale = args
        .locale
        .as_deref()
        .and_then(Locale::parse)
        .unwrap_or_default();
    let event = load(ctx, args.event_id.0).await?;
    let features = event.resolved_features();
    let mut wanted = args.sellers.min(MAX_SELLERS);
    if let Some(limit) = event.vendor_limit.filter(|limit| *limit > 0) {
        let free = i64::from(limit) - seller_places_taken(ctx.conn(), event.id).await?;
        wanted = wanted.min(free.max(0) as usize);
    }
    let items = args
        .items
        .min(MAX_ITEMS)
        .min(features.max_items_per_seller.unwrap_or(u32::MAX) as usize);
    let pool = item_pool(ctx, &event).await?;
    let sellers = demo_sellers(ctx, event.id, wanted, locale).await?;
    for (index, seller) in sellers.iter().enumerate() {
        let number = next_seller_number(ctx, event.id).await?;
        sql_exec!(
            ctx.conn(),
            "INSERT INTO event_sellers (event_id, user_id, total_fee, commission_fee,
               payout_amount, payout_received, number, private_seller_confirmed_at)
             VALUES ($1, $2, 0, 0, 0, false, $3, CASE WHEN $4 THEN now() END)",
            event.id,
            seller,
            number,
            features.private_sellers_only
        );
        event_roles::add_role(ctx, event.id, *seller, Role::Seller).await?;
        for i in 0..items.min(pool.len()) {
            // Another part of the list for every seller
            let (item, category) = &pool[(number as usize * 7 + index + i) % pool.len()];
            announce(ctx, event.id, *seller, item, *category, locale).await?;
        }
    }
    touch_event(ctx, event.id);
    Ok(Done {
        count: sellers.len(),
    })
}

/// The demo items of the categories the bazaar takes, else all of them.
async fn item_pool(ctx: &mut Ctx, event: &Event) -> AppResult<Vec<(&'static Item, Uuid)>> {
    let categories: Vec<(String, Uuid)> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT label, id FROM categories ORDER BY created_at, id"
    );
    let mut all = Vec::new();
    for item in [KIDS, GENERAL, SKI, BOOKS, BIKE_MARKET]
        .into_iter()
        .flatten()
    {
        let german = catalog::sub_label(item.cat, item.title.de);
        let english = super::categories::default_label(german, true);
        let found = categories
            .iter()
            .find(|(label, _)| label == german || label == english);
        if let Some((_, id)) = found {
            all.push((item, *id));
        }
    }
    let mut allowed = Vec::new();
    for (item, category) in &all {
        if assert_category_allowed(ctx.conn(), *category, event)
            .await
            .is_ok()
        {
            allowed.push((*item, *category));
        }
    }
    if allowed.is_empty() {
        // Own categories: any demo item under the first one that holds items
        let fallback: Option<Uuid> = sql_scalar!(
            fetch_optional,
            ctx.conn(),
            "SELECT c.id FROM categories c
             WHERE (cardinality($1::uuid[]) = 0 OR c.id = ANY($1) OR c.parent_id = ANY($1))
               AND NOT EXISTS (SELECT 1 FROM categories sub WHERE sub.parent_id = c.id)
             ORDER BY c.created_at, c.id LIMIT 1",
            &event.categories
        );
        return Ok(match fallback {
            Some(id) => GENERAL.iter().map(|item| (item, id)).collect(),
            None => Vec::new(),
        });
    }
    Ok(allowed)
}

/// `count` sellers without a role at the bazaar, created where there are too few.
async fn demo_sellers(
    ctx: &mut Ctx,
    event: Uuid,
    count: usize,
    locale: Locale,
) -> AppResult<Vec<Uuid>> {
    let mut sellers: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT u.id FROM users u JOIN auth_accounts a ON a.user_id = u.id
         WHERE u.email ~ '^testverkauf[0-9]+@example\\.org$' AND u.status = 'active'
           AND a.provider = 'password' AND a.secret = $3
           AND NOT EXISTS (SELECT 1 FROM event_roles r WHERE r.event_id = $1 AND r.user_id = u.id)
           AND NOT EXISTS (SELECT 1 FROM event_exclusions x WHERE x.event_id = $1 AND x.user_id = u.id)
         ORDER BY u.created_at, u.id LIMIT $2",
        event,
        count as i64,
        PASSWORD_HASH
    );
    let existing: i32 = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT COALESCE(max(substring(email FROM '^testverkauf([0-9]{1,6})@example\\.org$')::integer), 0)
         FROM users"
    );
    let mut n = existing as usize;
    while sellers.len() < count {
        n += 1;
        let first = SELLERS[n % SELLERS.len()].first.get(locale);
        // Another shift after every round, so names repeat late
        let last = SELLERS[(n + n / SELLERS.len() + 7) % SELLERS.len()]
            .last
            .get(locale);
        let email = format!("testverkauf{n}@example.org");
        let city = catalog::city(locale, n);
        let id: Uuid = sql_scalar!(
            fetch_one,
            ctx.conn(),
            "INSERT INTO users (name, email, first_name, last_name, system_role, status,
               is_mail_confirmed, email_verified_at, needs_onboarding, street, zip_code, city,
               country, phone, locale)
             VALUES ($1, $2, $3, $4, 'user', 'active', true, now(), false, $5, $6, $7, $8, $9,
               $10::locale)
             RETURNING id",
            format!("{first} {last}"),
            &email,
            first,
            last,
            format!(
                "{} {n}",
                catalog::STREETS[n % catalog::STREETS.len()].get(locale)
            ),
            city.zip,
            city.name,
            city.country,
            format!("0151 {:07}", 5_000_000 + n),
            locale.as_str()
        );
        sql_exec!(
            ctx.conn(),
            "INSERT INTO auth_accounts (user_id, provider, provider_account_id, secret, email_verified)
             VALUES ($1, 'password', $2, $3, $2)",
            id,
            &email,
            PASSWORD_HASH
        );
        sellers.push(id);
    }
    Ok(sellers)
}

async fn announce(
    ctx: &mut Ctx,
    event: Uuid,
    seller: Uuid,
    item: &Item,
    category: Uuid,
    locale: Locale,
) -> AppResult<()> {
    let title = item.title.get(locale);
    // The photo of the demo data, shared with it
    let image: Option<Uuid> = sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT i.file_id FROM product_images i JOIN products p ON p.id = i.product_id
         WHERE p.title = $1 ORDER BY p.created_at, i.position LIMIT 1",
        title
    );
    let attributes: Map<String, Value> = item
        .attrs
        .iter()
        .map(|(key, de, en)| {
            let value = match locale {
                Locale::De => de,
                Locale::En => en,
            };
            ((*key).to_owned(), json!(value))
        })
        .collect();
    let product = ctx
        .call(
            Some(seller),
            "products.addProduct",
            json!({
                "title": title,
                "vendorId": seller,
                "description": item.description.get(locale),
                "condition": item.condition,
                "images": image.into_iter().collect::<Vec<_>>(),
                "productCategory": category,
                "price": item.price,
                "readyForSale": true,
                "sold": false,
                "attributes": attributes,
            }),
        )
        .await?;
    let product: Id = serde_json::from_value(product).map_err(anyhow::Error::from)?;
    // Not `addProductToEvent`: it refuses once the time for announcing is over
    sql_exec!(
        ctx.conn(),
        "INSERT INTO event_products (event_id, product_id, status) VALUES ($1, $2, 'announced')",
        event,
        product.0
    );
    touch_listing(ctx, event, product.0, seller);
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventArgs {
    event_id: Id,
}

/// The organizer takes in what the sellers announced, through the real function. Sellers it
/// refuses, e.g. already paid out ones, are left out.
async fn hand_in_items(ctx: &mut Ctx, args: EventArgs) -> AppResult<Done> {
    require_control(ctx).await?;
    let event = load(ctx, args.event_id.0).await?;
    let sellers: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT DISTINCT p.vendor_id FROM event_products ep JOIN products p ON p.id = ep.product_id
         WHERE ep.event_id = $1 AND ep.status = 'announced' ORDER BY p.vendor_id",
        event.id
    );
    let mut count = 0;
    for seller in sellers {
        let result = ctx
            .call(
                Some(event.organizer_id),
                "eventProducts.markAllVendorProductsAvailable",
                json!({ "eventId": event.id, "vendorId": seller }),
            )
            .await;
        if let Some(result) = unless_refused(result)? {
            count += result["updatedCount"].as_u64().unwrap_or(0) as usize;
        }
    }
    touch_event(ctx, event.id);
    Ok(Done { count })
}

/// None when the rules of the app refused the call; failures of the database go on, they
/// end the transaction or have it repeated.
fn unless_refused(result: AppResult<Value>) -> AppResult<Option<Value>> {
    match result {
        Ok(value) => Ok(Some(value)),
        Err(err) if err.code().is_some() => Ok(None),
        Err(err) => Err(err),
    }
}

/// The cash desk sells about half of what was handed in. Here the rules hold: outside the
/// bazaar's hours the first sale says why not.
async fn sell_items(ctx: &mut Ctx, args: EventArgs) -> AppResult<Done> {
    require_control(ctx).await?;
    let event = load(ctx, args.event_id.0).await?;
    let relations: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT id FROM (
           SELECT ep.id, row_number() OVER (ORDER BY ep.id) AS n
           FROM event_products ep JOIN products p ON p.id = ep.product_id
             LEFT JOIN event_sellers s ON s.event_id = ep.event_id AND s.user_id = p.vendor_id
           WHERE ep.event_id = $1 AND ep.status = 'available' AND s.payout_received IS NOT TRUE
         ) items WHERE n % 2 = 1 ORDER BY n LIMIT 60",
        event.id
    );
    for cart in relations.chunks(3) {
        let items: Vec<Value> = cart
            .iter()
            .map(|id| json!({ "eventProductId": id }))
            .collect();
        ctx.call(
            Some(event.organizer_id),
            "purchases.sellProducts",
            json!({ "items": items }),
        )
        .await?;
    }
    touch_event(ctx, event.id);
    Ok(Done {
        count: relations.len(),
    })
}

/// Puts the sellers of the bazaar down for free places in its volunteer plan, each for the
/// first one that fits.
async fn fill_shifts(ctx: &mut Ctx, args: EventArgs) -> AppResult<Done> {
    require_control(ctx).await?;
    let event = load(ctx, args.event_id.0).await?;
    let sellers: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT r.user_id FROM event_roles r WHERE r.event_id = $1 AND r.role = 'seller'
           AND NOT EXISTS (SELECT 1 FROM volunteer_entries v
                           WHERE v.event_id = $1 AND v.user_id = r.user_id)
         ORDER BY r.created_at, r.user_id",
        event.id
    );
    let tasks: Vec<(Uuid, i32, Value)> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT id, capacity, variants FROM volunteer_tasks WHERE event_id = $1
         ORDER BY starts, title, id",
        event.id
    );
    let mut sellers = sellers.into_iter();
    let mut count = 0;
    'tasks: for (task, capacity, variants) in tasks {
        // What to bring is a choice, e.g. "Kuchen"; a shift has none
        let mut variants: Vec<Option<String>> = variants
            .as_object()
            .map(|variants| variants.keys().cloned().map(Some).collect())
            .unwrap_or_default();
        if variants.is_empty() {
            variants.push(None);
        }
        let taken: i64 = sql_scalar!(
            fetch_one,
            ctx.conn(),
            "SELECT count(*) FROM volunteer_entries WHERE task_id = $1",
            task
        );
        for _ in taken..i64::from(capacity) {
            let Some(seller) = sellers.next() else {
                break 'tasks;
            };
            for variant in &variants {
                let joined = ctx
                    .call(
                        Some(event.organizer_id),
                        "volunteers.change",
                        json!({ "eventId": event.id, "action": {
                            "type": "join", "id": task, "seller": seller, "variant": variant,
                        } }),
                    )
                    .await;
                if unless_refused(joined)?.is_some() {
                    count += 1;
                    break;
                }
            }
        }
    }
    touch_event(ctx, event.id);
    Ok(Done { count })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SetEventArgs {
    event_id: Id,
    registration_open: Option<bool>,
    item_registration_open: Option<bool>,
    approved: Option<bool>,
}

/// The quick switches of a bazaar without changing the account.
async fn set_event(ctx: &mut Ctx, args: SetEventArgs) -> AppResult<()> {
    require_control(ctx).await?;
    let event = load(ctx, args.event_id.0).await?;
    let organizer = Some(event.organizer_id);
    for (name, open) in [
        ("events.setRegistrationOpen", args.registration_open),
        (
            "events.setItemRegistrationOpen",
            args.item_registration_open,
        ),
    ] {
        if let Some(open) = open {
            let switch = json!({ "eventId": event.id, "open": open });
            ctx.call(organizer, name, switch).await?;
        }
    }
    if let Some(approved) = args.approved {
        sql_exec!(
            ctx.conn(),
            "UPDATE events SET is_approved = $2,
               approval_status = (CASE WHEN $2 THEN 'approved' ELSE 'pending' END)::approval_status,
               rejected_at = NULL, rejected_by = NULL, rejection_reason = NULL
             WHERE id = $1",
            event.id,
            approved
        );
        ctx.touch(Topic::Admin);
    }
    touch_event(ctx, event.id);
    Ok(())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct FlagArgs {
    key: String,
    value: bool,
}

async fn set_flag(ctx: &mut Ctx, args: FlagArgs) -> AppResult<()> {
    require_control(ctx).await?;
    if !switchable_flags().any(|(key, _)| key == args.key) {
        return Err(AppError::bad_request("featureFlags.unknown"));
    }
    flags::set(ctx.conn(), &args.key, args.value).await?;
    ctx.touch(FLAGS_TOPIC);
    Ok(())
}

/// What the clock triggers, now instead of within the hour: reminders and expired offers.
async fn run_due_jobs(ctx: &mut Ctx, _: NoArgs) -> AppResult<()> {
    require_control(ctx).await?;
    for kind in [
        events::TIME_BOUNDARIES_JOB,
        offers::EXPIRE_JOB,
        reminders::DUE_JOB,
    ] {
        jobs::enqueue(ctx.conn(), kind, &json!({}), Utc::now()).await?;
    }
    Ok(())
}
