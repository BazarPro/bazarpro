//! Bookable time slots for the entry, the drop-off and the pickup of a bazaar (#427).
//!
//! Sellers book the drop-off and the pickup with their account, one slot each. Visitors
//! reserve an entry with name and email through a link the organizer shares. Until the link
//! in the mail confirms the address, the places are held for `CONFIRM_MINUTES` only; code
//! and link to cancel come by mail. The answer never tells whether an address has a
//! reservation already (the free places still move while a new one is held). The organizer
//! may put others down by name.
//!
//! The dates that are only announced (`features.extraDates`, #422) are not here: nobody
//! can book them.
//!
//! Places never exceed the capacity: every booking locks its slot in a serializable
//! mutation. Whoever booked gets a mail when the slot moves or goes. The bookings are
//! deleted once the bazaar and the slot are over (`retention`).

use std::collections::HashMap;

use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use chrono::{DateTime, Duration, Utc};
use futures::FutureExt;
use futures::future::BoxFuture;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use serde_with::skip_serializing_none;
use uuid::Uuid;

use super::berlin_time::{format_range, format_time};
use super::docs::{self, Event};
use super::event_exclusions;
use super::event_invitations::{new_token, token_hash};
use super::event_roles::{self, Permission, Role};
use super::events::{admitted_by_visibility, is_live};
use super::instance::EMAIL_PATTERN;
use super::notifications::{self, Content, T};
use crate::AppState;
use crate::auth::rate_limit::{self, Client};
use crate::auth::users::normalize_email;
use crate::error::{AppError, AppResult};
use crate::i18n::Locale;
use crate::mail::{Detail, DetailStyle};
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::{Id, from_ms, ms, ms_opt};

pub const SWEEP_JOB: &str = "slots.sweep";

/// How long places are held for an address nobody confirmed yet
const CONFIRM_MINUTES: i64 = 30;
const MAX_SLOTS: usize = 200;
const MAX_CAPACITY: i32 = 999;
/// Persons in one entry reservation, e.g. a family
const MAX_PERSONS: i32 = 5;
const MAX_NAME: usize = 100;
const MAX_FOUND: i64 = 20;
/// Gap between two mails, so the SMTP server does not throttle
const SEND_GAP_MS: i64 = 1000;
/// Without characters that look alike, for reading a code out at the door
const CODE_CHARS: &[u8] = b"ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH: usize = 6;

pub fn register(registry: &mut Registry) {
    register!(registry, Query "slots.forEvent" => for_event);
    register!(registry, Query "slots.entry" => entry);
    register!(registry, Mutation "slots.book" => book);
    register!(registry, Mutation "slots.cancel" => cancel);
    register!(registry, InternalMutation "slots.reserve" => reserve);
    register!(registry, Query "slots.byToken" => by_token);
    register!(registry, Mutation "slots.confirm" => confirm);
    register!(registry, Mutation "slots.cancelByToken" => cancel_by_token);
    register!(registry, InternalMutation "slots.sweep" => sweep);
    register!(registry, Mutation "slots.newTokenForE2E" => new_token_for_e2e);
    register!(registry, Query "slots.overview" => overview);
    register!(registry, Query "slots.bookings" => bookings);
    register!(registry, Query "slots.find" => find);
    register!(registry, Mutation "slots.setArrived" => set_arrived);
    register!(registry, Mutation "slots.add" => add);
    register!(registry, Mutation "slots.edit" => edit);
    register!(registry, Mutation "slots.remove" => remove);
    register!(registry, Mutation "slots.addGuest" => add_guest);
    register!(registry, Mutation "slots.removeBooking" => remove_booking);
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
pub enum Purpose {
    Entry,
    Dropoff,
    Pickup,
}

impl Purpose {
    /// "Abgabe"; with direct sale the sellers set up and take down their stand (#299)
    fn label(self, event: &Event, t: T) -> String {
        let direct = event.resolved_features().direct_sale;
        t.t(
            match self {
                Self::Entry => "slot.entry",
                Self::Dropoff if direct => "slot.setup",
                Self::Dropoff => "slot.dropoff",
                Self::Pickup if direct => "slot.teardown",
                Self::Pickup => "slot.pickup",
            },
            &[],
        )
    }
}

/// Whose bookings a team member sees and checks: the entry the whole team, the drop-off
/// and the pickup who takes items in and gives them back.
fn visible_purposes(permissions: &[Permission]) -> Vec<Purpose> {
    let mut purposes = vec![Purpose::Entry];
    if permissions.contains(&Permission::Intake) {
        purposes.push(Purpose::Dropoff);
    }
    if permissions.contains(&Permission::Return) {
        purposes.push(Purpose::Pickup);
    }
    purposes
}

fn text(purposes: &[Purpose]) -> Vec<&'static str> {
    purposes
        .iter()
        .map(|purpose| match purpose {
            Purpose::Entry => "entry",
            Purpose::Dropoff => "dropoff",
            Purpose::Pickup => "pickup",
        })
        .collect()
}

fn gone() -> AppError {
    AppError::not_found("slots.gone")
}

fn read_slots(ctx: &mut Ctx, event: Uuid) {
    // Leaving the bazaar or an exclusion frees places, and only touches the event
    ctx.read(Topic::Event(event));
    ctx.read(Topic::Slots(event));
}

async fn load(ctx: &mut Ctx, event: Uuid) -> AppResult<Event> {
    docs::event(ctx.conn(), event)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.event"))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventArgs {
    event_id: Id,
}

/// What everybody who sees the bazaar may know: when, and how many places are left.
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct OpenSlot {
    #[serde(rename = "_id")]
    id: Uuid,
    purpose: Purpose,
    #[serde(with = "ms")]
    start: DateTime<Utc>,
    #[serde(with = "ms")]
    end: DateTime<Utc>,
    free: i64,
}

async fn open_slots(
    ctx: &mut Ctx,
    event: Uuid,
    purposes: &[Purpose],
) -> sqlx::Result<Vec<OpenSlot>> {
    Ok(sql_as!(
        fetch_all,
        ctx.conn(),
        r#"SELECT s.id, s.purpose, s.starts AS start, s.ends AS "end",
                GREATEST(s.capacity - COALESCE(sum(b.places), 0), 0) AS free
         FROM time_slots s LEFT JOIN slot_bookings b ON b.slot_id = s.id
         WHERE s.event_id = $1 AND s.purpose = ANY($2)
         GROUP BY s.id ORDER BY s.starts, s.id"#,
        event,
        text(purposes)
    ))
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct OwnBooking {
    #[serde(rename = "_id")]
    id: Uuid,
    slot_id: Uuid,
    purpose: Purpose,
    arrived: bool,
}

#[derive(Serialize, Default)]
struct ForEvent {
    slots: Vec<OpenSlot>,
    mine: Vec<OwnBooking>,
}

/// The slots on the page of the bazaar, with the viewer's own bookings.
async fn for_event(ctx: &mut Ctx, args: EventArgs) -> AppResult<ForEvent> {
    let id = args.event_id.0;
    read_slots(ctx, id);
    let viewer = ctx.user;
    let Some(event) = docs::event(ctx.conn(), id).await? else {
        return Ok(ForEvent::default());
    };
    if !event.resolved_features().time_slots {
        return Ok(ForEvent::default());
    }
    if let Some(viewer) = viewer {
        ctx.read(Topic::User(viewer));
    }
    // As the page itself, see `events::get_public_event_for_viewer`
    let admitted = event.visibility == "approved"
        || admitted_by_visibility(ctx.conn(), &event, viewer).await?;
    let team = match viewer {
        Some(viewer) => event_roles::team_permissions(ctx.conn(), id, viewer)
            .await?
            .is_some(),
        None => false,
    };
    if !admitted || !(is_live(&event) || team) {
        return Ok(ForEvent::default());
    }
    let slots = open_slots(
        ctx,
        id,
        &[Purpose::Entry, Purpose::Dropoff, Purpose::Pickup],
    )
    .await?;
    let mine = match viewer {
        Some(viewer) => sql_as!(
            fetch_all,
            ctx.conn(),
            "SELECT id, slot_id, purpose, arrived_at IS NOT NULL AS arrived FROM slot_bookings
             WHERE event_id = $1 AND user_id = $2",
            id,
            viewer
        ),
        None => Vec::new(),
    };
    Ok(ForEvent { slots, mine })
}

/// The bazaar as a visitor with the link sees it, also when its page needs an account.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct EventLine {
    #[serde(rename = "_id")]
    id: Uuid,
    title: String,
    place: String,
    #[serde(with = "ms")]
    start_date: DateTime<Utc>,
    #[serde(with = "ms")]
    end_date: DateTime<Utc>,
}

impl EventLine {
    fn of(event: &Event) -> Self {
        Self {
            id: event.id,
            title: event.title.clone(),
            place: event.place(),
            start_date: event.start_date,
            end_date: event.end_date,
        }
    }
}

#[derive(Serialize)]
struct EntryView {
    event: EventLine,
    slots: Vec<OpenSlot>,
}

/// What the shared link opens: nothing but the entry slots and which bazaar it is.
async fn entry(ctx: &mut Ctx, args: EventArgs) -> AppResult<Option<EntryView>> {
    let id = args.event_id.0;
    read_slots(ctx, id);
    let Some(event) = docs::event(ctx.conn(), id).await? else {
        return Ok(None);
    };
    if !is_live(&event) || !event.resolved_features().time_slots {
        return Ok(None);
    }
    let slots = open_slots(ctx, id, &[Purpose::Entry]).await?;
    Ok((!slots.is_empty()).then(|| EntryView {
        event: EventLine::of(&event),
        slots,
    }))
}

#[derive(sqlx::FromRow)]
struct Slot {
    id: Uuid,
    purpose: Purpose,
    starts: DateTime<Utc>,
    ends: DateTime<Utc>,
    capacity: i32,
}

/// The slot, locked: whoever changes its bookings waits here for the one before.
async fn lock_slot(ctx: &mut Ctx, event: Uuid, slot: Uuid) -> AppResult<Slot> {
    let slot: Option<Slot> = sql_as!(
        fetch_optional,
        ctx.conn(),
        "SELECT id, purpose, starts, ends, capacity FROM time_slots
         WHERE event_id = $1 AND id = $2 FOR UPDATE",
        event,
        slot
    );
    slot.ok_or_else(gone)
}

/// Refuses when fewer than `places` are left, not counting the booking `except`.
async fn assert_free(
    ctx: &mut Ctx,
    slot: &Slot,
    places: i32,
    except: Option<Uuid>,
) -> AppResult<()> {
    let taken: i64 = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT COALESCE(sum(places), 0) FROM slot_bookings
         WHERE slot_id = $1 AND id IS DISTINCT FROM $2",
        slot.id,
        except
    );
    let free = (i64::from(slot.capacity) - taken).max(0);
    if free == 0 {
        return Err(AppError::bad_request("slots.full"));
    }
    if free < i64::from(places) {
        return Err(AppError::coded(
            StatusCode::BAD_REQUEST,
            "slots.tooFewPlaces",
            &[("free", &free.to_string())],
        ));
    }
    Ok(())
}

/// The bazaar takes bookings: switched on, published, approved and not blocked.
fn assert_bookable(event: &Event) -> AppResult<()> {
    if !event.resolved_features().time_slots {
        return Err(AppError::bad_request("slots.off"));
    }
    if !is_live(event) {
        return Err(AppError::forbidden("slots.notOpen"));
    }
    Ok(())
}

/// A booking with its slot, for the mail to whoever made it.
#[derive(Clone, sqlx::FromRow)]
struct Booked {
    id: Uuid,
    user_id: Option<Uuid>,
    email: Option<String>,
    locale: Locale,
    code: Option<String>,
    places: i32,
    purpose: Purpose,
    starts: DateTime<Utc>,
    ends: DateTime<Utc>,
    confirm_by: Option<DateTime<Utc>>,
}

/// Bookings by a condition on the booking `b` and its slot `s`, with one parameter.
async fn booked(ctx: &mut Ctx, condition: &str, id: Uuid) -> sqlx::Result<Vec<Booked>> {
    let sql = format!(
        "SELECT b.id, b.user_id, b.email, b.locale, b.code, b.places, b.purpose, s.starts, s.ends,
                b.confirm_by
         FROM slot_bookings b JOIN time_slots s ON s.id = b.slot_id
         WHERE {condition} ORDER BY s.starts, b.created_at, b.id"
    );
    Ok(sql_as!(fetch_all, ctx.conn(), sqlx::AssertSqlSafe(sql), id))
}

/// Who still comes: later mails about a slot go only to them, not to an address somebody
/// typed and nobody confirmed.
const STILL_EXPECTED: &str = "b.arrived_at IS NULL AND b.confirm_by IS NULL AND s.ends > now()";

#[derive(Clone, Copy)]
enum News {
    /// Held for an address: the link in the mail confirms it
    Confirm,
    Booked,
    /// The seller chose another time; the one before
    Changed(DateTime<Utc>, DateTime<Utc>),
    /// Whoever booked gave the place back
    Cancelled,
    /// The address had a reservation already: the mail repeats it
    AlreadyReserved,
    /// The organizer changed the time; the one before
    Moved(DateTime<Utc>, DateTime<Utc>),
    /// The organizer took the slot or the booking away
    Removed,
    EventDeleted,
}

/// Where the seller sees and changes the own bookings, and where visitors reserve.
fn booking_path(event: Uuid, purpose: Purpose) -> String {
    match purpose {
        Purpose::Entry => format!("/public-events/{event}/entry"),
        _ => format!("/public-events/{event}#zeitfenster"),
    }
}

fn mail(event: &Event, booking: &Booked, news: News, token: Option<&str>, t: T) -> Content {
    let purpose = booking.purpose.label(event, t);
    let values = [
        ("event", event.title.as_str()),
        ("purpose", purpose.as_str()),
    ];
    let detail = |key: &str, value: String| Detail {
        label: t.t(key, &[]),
        value,
    };
    if let News::Confirm = news {
        return confirm_mail(booking, &values, token.unwrap_or_default(), t);
    }
    let mut details = vec![Detail {
        label: purpose.clone(),
        value: format_range(booking.starts, Some(booking.ends), t.0),
    }];
    if let News::Moved(starts, ends) | News::Changed(starts, ends) = news {
        details.push(detail("slot.before", format_range(starts, Some(ends), t.0)));
    }
    details.push(detail("reminder.bazaar", event.title.clone()));
    let stays = !matches!(news, News::Cancelled | News::Removed | News::EventDeleted);
    let seller = booking.user_id.is_some();
    if stays {
        details.push(detail("reminder.location", event.place()));
        if booking.places > 1 {
            details.push(detail("slot.persons", booking.places.to_string()));
        }
        if let Some(code) = &booking.code {
            details.push(detail("slot.code", code.clone()));
        }
    }
    let key = match news {
        News::Confirm | News::Booked if seller => "bookedSeller",
        News::Confirm | News::Booked => "booked",
        News::Changed(..) => "changed",
        News::Cancelled => "cancelled",
        News::AlreadyReserved => "already",
        News::Moved(..) => "moved",
        News::Removed => "removed",
        News::EventDeleted => "eventDeleted",
    };
    let mut paragraphs = vec![t.t(&format!("slot.{key}.text"), &values)];
    if stays {
        paragraphs.push(t.t(
            if booking.code.is_some() {
                "slot.showCode"
            } else {
                "slot.showId"
            },
            &[],
        ));
        paragraphs.push(t.t(
            if seller {
                "slot.cannotSeller"
            } else {
                "slot.cannot"
            },
            &[],
        ));
    } else if seller && !matches!(news, News::EventDeleted) {
        // Only the time is gone, not the place as a seller
        paragraphs.push(t.t("slot.stillSeller", &[]));
    }
    let link = match (news, token) {
        (News::EventDeleted, _) => None,
        (News::Removed | News::Cancelled, _) => {
            t.link("slot.again", booking_path(event.id, booking.purpose))
        }
        (_, Some(token)) => t.link("slot.manage", format!("/slot/{token}")),
        _ => t.link("slot.manage", booking_path(event.id, booking.purpose)),
    };
    Content {
        subject: t.t(&format!("slot.{key}.subject"), &values),
        heading: t.t(&format!("slot.{key}.heading"), &values),
        paragraphs,
        details,
        detail_style: DetailStyle::First,
        link,
        // Their own booking and what became of it: always sent
        category: None,
        ..Content::default()
    }
}

/// Asks whoever reads the inbox whether they reserved. Without the name that was typed and
/// without the code: the address may be somebody else's.
fn confirm_mail(booking: &Booked, values: &[(&str, &str)], token: &str, t: T) -> Content {
    let until = booking.confirm_by.map(format_time);
    Content {
        subject: t.t("slot.confirm.subject", values),
        heading: t.t("slot.confirm.heading", &[]),
        paragraphs: vec![
            t.t("slot.confirm.text", values),
            t.t(
                "slot.confirm.until",
                &[("time", until.as_deref().unwrap_or_default())],
            ),
        ],
        details: vec![Detail {
            label: t.t("slot.entry", &[]),
            value: format_range(booking.starts, Some(booking.ends), t.0),
        }],
        detail_style: DetailStyle::First,
        link: t.link("slot.confirm.link", format!("/slot/{token}")),
        footnote: Some(t.t("slot.confirm.footnote", &[])),
        category: None,
        ..Content::default()
    }
}

/// Tells who booked, with an account or by the address of the reservation. People put down
/// by name have no address: the organizer sees how many those are.
async fn tell(ctx: &mut Ctx, event: &Event, bookings: &[Booked], news: News) -> AppResult<()> {
    for (index, booking) in bookings.iter().enumerate() {
        tell_one(ctx, event, booking, news, index).await?;
    }
    Ok(())
}

/// `index`: how many mails go out before this one.
async fn tell_one(
    ctx: &mut Ctx,
    event: &Event,
    booking: &Booked,
    news: News,
    index: usize,
) -> AppResult<()> {
    let delay = Duration::milliseconds(index as i64 * SEND_GAP_MS);
    if let Some(user) = booking.user_id {
        let content = |t: T| mail(event, booking, news, None, t);
        return notifications::notify_user(ctx, user, content, None, delay).await;
    }
    let Some(email) = booking.email.clone() else {
        return Ok(());
    };
    let token = new_token();
    sql_exec!(
        ctx.conn(),
        "UPDATE slot_bookings SET token_hashes = token_hashes || $2 WHERE id = $1",
        booking.id,
        token_hash(&token)
    );
    let content = |t: T| mail(event, booking, news, Some(&token), t);
    notifications::notify_address_later(ctx, email, booking.locale, content, delay).await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SlotArgs {
    event_id: Id,
    slot_id: Id,
}

/// A seller books a slot for the drop-off or the pickup. Choosing another one moves the
/// booking: the old place is given up only when the new one is free.
async fn book(ctx: &mut Ctx, args: SlotArgs) -> AppResult<()> {
    let user = ctx.require_user()?;
    let event = load(ctx, args.event_id.0).await?;
    if !event_roles::has_role(ctx.conn(), event.id, user, Role::Seller).await? {
        return Err(AppError::forbidden("slots.sellersOnly"));
    }
    event_exclusions::assert_not_excluded(ctx.conn(), event.id, user).await?;
    assert_bookable(&event)?;
    let slot = lock_slot(ctx, event.id, args.slot_id.0).await?;
    if slot.purpose == Purpose::Entry {
        return Err(gone());
    }
    if slot.ends <= Utc::now() {
        return Err(AppError::bad_request("slots.over"));
    }
    let before: Option<(Uuid, bool, DateTime<Utc>, DateTime<Utc>)> = sql_as!(
        fetch_optional,
        ctx.conn(),
        "SELECT b.slot_id, b.arrived_at IS NOT NULL, s.starts, s.ends
         FROM slot_bookings b JOIN time_slots s ON s.id = b.slot_id
         WHERE b.user_id = $1 AND b.event_id = $2 AND b.purpose = $3 FOR UPDATE OF b",
        user,
        event.id,
        slot.purpose
    );
    match before {
        Some((slot_id, ..)) if slot_id == slot.id => return Ok(()),
        Some((_, true, ..)) => return Err(AppError::bad_request("slots.arrived")),
        _ => {}
    }
    let news = before.map_or(News::Booked, |(_, _, starts, ends)| {
        News::Changed(starts, ends)
    });
    assert_free(ctx, &slot, 1, None).await?;
    let id: Uuid = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "INSERT INTO slot_bookings (event_id, slot_id, purpose, user_id) VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id, event_id, purpose)
         DO UPDATE SET slot_id = EXCLUDED.slot_id, created_at = now() RETURNING id",
        event.id,
        slot.id,
        slot.purpose,
        user
    );
    let made = booked(ctx, "b.id = $1", id).await?;
    tell(ctx, &event, &made, news).await?;
    ctx.touch(Topic::Slots(event.id));
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BookingArgs {
    event_id: Id,
    booking_id: Id,
}

/// A seller gives the own place back.
async fn cancel(ctx: &mut Ctx, args: BookingArgs) -> AppResult<()> {
    let user = ctx.require_user()?;
    let own: Option<Uuid> = sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT id FROM slot_bookings WHERE id = $1 AND user_id = $2 AND event_id = $3",
        args.booking_id.0,
        user,
        args.event_id.0
    );
    give_back(ctx, args.event_id.0, own).await
}

/// Deletes a booking for whoever made it and confirms that by mail.
async fn give_back(ctx: &mut Ctx, event: Uuid, booking: Option<Uuid>) -> AppResult<()> {
    let refused = || AppError::bad_request("slots.notCancellable");
    let booking = booking.ok_or_else(refused)?;
    let before = booked(ctx, "b.id = $1 AND b.confirm_by IS NULL", booking).await?;
    let deleted = sql_exec!(ctx.conn(), CANCEL_SQL, booking);
    if deleted.rows_affected() == 0 {
        return Err(refused());
    }
    let event = load(ctx, event).await?;
    // Not confirmed: the address may be somebody else's, who never heard of a place
    tell(ctx, &event, &before, News::Cancelled).await?;
    ctx.touch(Topic::Slots(event.id));
    Ok(())
}

/// Not once the slot is over or the person was there: that is part of the attendance.
const CANCEL_SQL: &str = "DELETE FROM slot_bookings b USING time_slots s
    WHERE b.id = $1 AND s.id = b.slot_id AND s.ends > now() AND b.arrived_at IS NULL";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ReserveArgs {
    event_id: Id,
    slot_id: Id,
    name: String,
    email: String,
    places: i32,
    locale: Locale,
}

fn valid_name(name: &str) -> AppResult<String> {
    let name = name.trim();
    if name.is_empty() || name.chars().count() > MAX_NAME {
        return Err(AppError::bad_request("slots.name"));
    }
    Ok(name.to_owned())
}

/// `POST /api/slots/reserve`: a visitor without an account reserves an entry. An own route,
/// because functions do not see where a request comes from.
pub async fn reserve_handler(
    State(state): State<AppState>,
    client: Client,
    Json(args): Json<Value>,
) -> AppResult<Json<Value>> {
    let email = normalize_email(args["email"].as_str().unwrap_or_default());
    if !EMAIL_PATTERN.is_match(&email) {
        return Err(AppError::bad_request("slots.email"));
    }
    if !rate_limit::may_reserve(&state.db, &client, &email).await? {
        return Err(AppError::too_many_requests("slots.tooMany"));
    }
    crate::rpc::call(&state, None, "slots.reserve", args)
        .await
        .map(Json)
}

/// Gives back the places of a bazaar held for addresses nobody confirmed in time.
async fn free_unconfirmed(ctx: &mut Ctx, event: Uuid) -> sqlx::Result<()> {
    sql_exec!(
        ctx.conn(),
        "DELETE FROM slot_bookings WHERE event_id = $1 AND confirm_by <= now()",
        event
    );
    Ok(())
}

/// One reservation per address and bazaar, held until the link in the mail confirms it. The
/// answer is the same for a new and for an existing one, so nobody finds out who comes.
async fn reserve(ctx: &mut Ctx, args: ReserveArgs) -> AppResult<()> {
    let event = load(ctx, args.event_id.0).await?;
    assert_bookable(&event)?;
    let email = normalize_email(&args.email);
    if !EMAIL_PATTERN.is_match(&email) {
        return Err(AppError::bad_request("slots.email"));
    }
    let name = valid_name(&args.name)?;
    if !(1..=MAX_PERSONS).contains(&args.places) {
        return Err(AppError::coded(
            StatusCode::BAD_REQUEST,
            "slots.persons",
            &[("max", &MAX_PERSONS.to_string())],
        ));
    }
    let slot = lock_slot(ctx, event.id, args.slot_id.0).await?;
    if slot.purpose != Purpose::Entry {
        return Err(gone());
    }
    if slot.ends <= Utc::now() {
        return Err(AppError::bad_request("slots.over"));
    }
    free_unconfirmed(ctx, event.id).await?;
    let before: Option<(Uuid, bool)> = sql_as!(
        fetch_optional,
        ctx.conn(),
        "SELECT id, confirm_by IS NULL FROM slot_bookings
         WHERE email = $1 AND event_id = $2 AND purpose = $3",
        &email,
        event.id,
        slot.purpose
    );
    // Not confirmed yet: this one takes its place
    let held = before.filter(|(_, confirmed)| !confirmed).map(|(id, _)| id);
    assert_free(ctx, &slot, args.places, held).await?;
    let (id, news) = match before {
        Some((id, true)) => (id, News::AlreadyReserved),
        _ => {
            let code = new_code(ctx, event.id).await?;
            let id = sql_scalar!(
                fetch_one,
                ctx.conn(),
                "INSERT INTO slot_bookings (event_id, slot_id, purpose, name, email, locale, code,
                   places, confirm_by)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now() + make_interval(mins => $9))
                 ON CONFLICT (email, event_id, purpose) DO UPDATE SET
                   slot_id = EXCLUDED.slot_id, name = EXCLUDED.name, locale = EXCLUDED.locale,
                   places = EXCLUDED.places, confirm_by = EXCLUDED.confirm_by
                 RETURNING id",
                event.id,
                slot.id,
                slot.purpose,
                name,
                &email,
                args.locale,
                code,
                args.places,
                CONFIRM_MINUTES as i32
            );
            ctx.touch(Topic::Slots(event.id));
            (id, News::Confirm)
        }
    };
    let made = booked(ctx, "b.id = $1", id).await?;
    tell(ctx, &event, &made, news).await
}

async fn new_code(ctx: &mut Ctx, event: Uuid) -> AppResult<String> {
    loop {
        let code: String = rand::random::<[u8; CODE_LENGTH]>()
            .iter()
            .map(|byte| char::from(CODE_CHARS[usize::from(*byte) % CODE_CHARS.len()]))
            .collect();
        let taken: bool = sql_scalar!(
            fetch_one,
            ctx.conn(),
            "SELECT EXISTS (SELECT 1 FROM slot_bookings WHERE event_id = $1 AND code = $2)",
            event,
            &code
        );
        if !taken {
            return Ok(code);
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct TokenArgs {
    token: String,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Reservation {
    #[serde(with = "ms")]
    start: DateTime<Utc>,
    #[serde(with = "ms")]
    end: DateTime<Utc>,
    name: String,
    places: i32,
    /// Only once it is confirmed
    code: Option<String>,
    /// Until when the place is held for who has not confirmed yet
    #[serde(with = "ms_opt")]
    confirm_by: Option<DateTime<Utc>>,
    arrived: bool,
    event: EventLine,
}

/// The reservation behind the link of a mail; nothing once cancelled or deleted.
async fn by_token(ctx: &mut Ctx, args: TokenArgs) -> AppResult<Option<Reservation>> {
    type Row = (
        Uuid,
        DateTime<Utc>,
        DateTime<Utc>,
        String,
        i32,
        Option<String>,
        Option<DateTime<Utc>>,
        bool,
    );
    let row: Option<Row> = sql_as!(
        fetch_optional,
        ctx.conn(),
        "SELECT b.event_id, s.starts, s.ends, b.name, b.places,
                CASE WHEN b.confirm_by IS NULL THEN b.code END, b.confirm_by,
                b.arrived_at IS NOT NULL
         FROM slot_bookings b JOIN time_slots s ON s.id = b.slot_id
         WHERE b.token_hashes @> ARRAY[$1] AND b.code IS NOT NULL
           AND (b.confirm_by IS NULL OR b.confirm_by > now())",
        token_hash(&args.token)
    );
    let Some((id, start, end, name, places, code, confirm_by, arrived)) = row else {
        return Ok(None);
    };
    read_slots(ctx, id);
    let event = load(ctx, id).await?;
    Ok(Some(Reservation {
        start,
        end,
        name,
        places,
        code,
        confirm_by,
        arrived,
        event: EventLine::of(&event),
    }))
}

/// The button behind the link in the mail: now the place is theirs, and the code comes by
/// mail. Pressing it again changes nothing.
async fn confirm(ctx: &mut Ctx, args: TokenArgs) -> AppResult<()> {
    let row: Option<(Uuid, Uuid, bool)> = sql_as!(
        fetch_optional,
        ctx.conn(),
        "SELECT b.id, b.event_id, b.confirm_by IS NULL
         FROM slot_bookings b JOIN time_slots s ON s.id = b.slot_id
         WHERE b.token_hashes @> ARRAY[$1] AND (b.confirm_by IS NULL OR b.confirm_by > now())
           AND s.ends > now() FOR UPDATE OF b",
        token_hash(&args.token)
    );
    let (id, event, confirmed) = row.ok_or_else(|| AppError::bad_request("slots.confirmLate"))?;
    if confirmed {
        return Ok(());
    }
    let event = load(ctx, event).await?;
    if !event.resolved_features().time_slots {
        return Err(AppError::bad_request("slots.off"));
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE slot_bookings SET confirm_by = NULL WHERE id = $1",
        id
    );
    let made = booked(ctx, "b.id = $1", id).await?;
    tell(ctx, &event, &made, News::Booked).await?;
    ctx.touch(Topic::Slots(event.id));
    Ok(())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SweepArgs {}

/// Places nobody confirmed in time are free again, also on the pages open right now.
async fn sweep(ctx: &mut Ctx, _: SweepArgs) -> AppResult<()> {
    let mut events: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "DELETE FROM slot_bookings WHERE confirm_by <= now() RETURNING event_id"
    );
    events.sort_unstable();
    events.dedup();
    for event in events {
        ctx.touch(Topic::Slots(event));
    }
    Ok(())
}

/// Minutely cron
pub fn sweep_job(state: AppState, _: Value) -> BoxFuture<'static, anyhow::Result<()>> {
    async move {
        crate::rpc::call(&state, None, SWEEP_JOB, json!({}))
            .await
            .map(drop)
            .map_err(|err| anyhow::anyhow!("{err}"))
    }
    .boxed()
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct EmailArgs {
    email: String,
}

/// The browser tests cannot read the mail: a new link for the last reservation of an address.
async fn new_token_for_e2e(ctx: &mut Ctx, args: EmailArgs) -> AppResult<String> {
    super::users::require_e2e(ctx).await?;
    let token = new_token();
    sql_exec!(
        ctx.conn(),
        "UPDATE slot_bookings SET token_hashes = token_hashes || $2
         WHERE id = (SELECT id FROM slot_bookings WHERE email = $1
                     ORDER BY created_at DESC LIMIT 1)",
        normalize_email(&args.email),
        token_hash(&token)
    );
    Ok(token)
}

async fn cancel_by_token(ctx: &mut Ctx, args: TokenArgs) -> AppResult<()> {
    let found: Option<(Uuid, Uuid)> = sql_as!(
        fetch_optional,
        ctx.conn(),
        "SELECT id, event_id FROM slot_bookings WHERE token_hashes @> ARRAY[$1]",
        token_hash(&args.token)
    );
    let (booking, event) = found.ok_or_else(|| AppError::bad_request("slots.notCancellable"))?;
    give_back(ctx, event, Some(booking)).await
}

/// A slot as the team sees it.
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct TeamSlot {
    #[serde(rename = "_id")]
    id: Uuid,
    purpose: Purpose,
    #[serde(with = "ms")]
    start: DateTime<Utc>,
    #[serde(with = "ms")]
    end: DateTime<Utc>,
    capacity: i32,
    /// Places, not bookings: a family has one booking for several persons. With those held
    /// for an address nobody confirmed yet
    taken: i64,
    arrived: i64,
    bookings: i64,
    /// Bookings nobody can be told about by mail
    unreachable: i64,
}

/// How full the slots are; everybody in the team.
async fn overview(ctx: &mut Ctx, args: EventArgs) -> AppResult<Vec<TeamSlot>> {
    let event = args.event_id.0;
    read_slots(ctx, event);
    event_roles::require_team(ctx, event).await?;
    Ok(sql_as!(
        fetch_all,
        ctx.conn(),
        r#"SELECT s.id, s.purpose, s.starts AS start, s.ends AS "end", s.capacity,
                COALESCE(sum(b.places), 0) AS taken,
                COALESCE(sum(b.places) FILTER (WHERE b.arrived_at IS NOT NULL), 0) AS arrived,
                count(b.id) FILTER (WHERE b.confirm_by IS NULL) AS bookings,
                count(b.id) FILTER (WHERE COALESCE(b.email, u.email, u.contact_email) IS NULL)
                  AS unreachable
         FROM time_slots s LEFT JOIN slot_bookings b ON b.slot_id = s.id
           LEFT JOIN users u ON u.id = b.user_id
         WHERE s.event_id = $1 GROUP BY s.id ORDER BY s.starts, s.id"#,
        event
    ))
}

/// A booking for the door: who, when and with how many. The email stays out.
#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct Attendee {
    #[serde(rename = "_id")]
    id: Uuid,
    slot_id: Uuid,
    purpose: Purpose,
    #[serde(with = "ms")]
    start: DateTime<Utc>,
    #[serde(with = "ms")]
    end: DateTime<Utc>,
    name: String,
    seller_number: Option<i32>,
    places: i32,
    #[serde(with = "ms_opt")]
    arrived_at: Option<DateTime<Utc>>,
    /// Until when the place is held for an address nobody confirmed yet
    #[serde(with = "ms_opt")]
    confirm_by: Option<DateTime<Utc>>,
}

const ATTENDEES_SQL: &str = r#"
    SELECT * FROM (
      SELECT b.id, b.slot_id, b.purpose, s.starts AS start, s.ends AS "end", b.code, b.user_id,
        COALESCE(b.name, NULLIF(trim(concat_ws(' ', u.first_name, u.last_name)), ''), u.name, '')
          AS name,
        es.number AS seller_number, b.places, b.arrived_at, b.confirm_by
      FROM slot_bookings b JOIN time_slots s ON s.id = b.slot_id
        LEFT JOIN users u ON u.id = b.user_id
        LEFT JOIN event_sellers es ON es.event_id = b.event_id AND es.user_id = b.user_id
      WHERE b.event_id = $1 AND b.purpose = ANY($2)) found"#;

/// The purposes whose bookings the viewer may see; refuses everybody outside the team.
async fn require_door(ctx: &mut Ctx, event: Uuid) -> AppResult<Vec<Purpose>> {
    let user = ctx.require_user()?;
    let permissions = event_roles::team_permissions(ctx.conn(), event, user)
        .await?
        .ok_or_else(|| AppError::forbidden("auth.forbidden"))?;
    Ok(visible_purposes(&permissions))
}

/// Who booked a slot, also those not confirmed yet: they take a place as well.
async fn bookings(ctx: &mut Ctx, args: SlotArgs) -> AppResult<Vec<Attendee>> {
    let event = args.event_id.0;
    read_slots(ctx, event);
    let purposes = require_door(ctx, event).await?;
    Ok(sql_as!(
        fetch_all,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "{ATTENDEES_SQL} WHERE slot_id = $3 ORDER BY lower(name), id"
        )),
        event,
        text(&purposes),
        args.slot_id.0
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct FindArgs {
    event_id: Id,
    /// A code, part of a name or a seller number as typed or scanned
    text: Option<String>,
    /// The seller whose ID was scanned
    seller_id: Option<Id>,
}

/// Looks up the bookings of whoever stands at the door.
async fn find(ctx: &mut Ctx, args: FindArgs) -> AppResult<Vec<Attendee>> {
    let event = args.event_id.0;
    read_slots(ctx, event);
    let purposes = require_door(ctx, event).await?;
    let text_searched = args.text.unwrap_or_default().trim().to_owned();
    let number: Option<i32> = text_searched.parse().ok();
    // A single letter would list half the bazaar
    let name = (text_searched.chars().count() > 1 && number.is_none())
        .then(|| text_searched.to_lowercase());
    let code = text_searched.replace(' ', "").to_uppercase();
    Ok(sql_as!(
        fetch_all,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "{ATTENDEES_SQL} WHERE confirm_by IS NULL AND (code = $3 OR seller_number = $4
               OR user_id = $5 OR position($6 IN lower(name)) > 0)
             ORDER BY start, lower(name), id LIMIT $7"
        )),
        event,
        text(&purposes),
        code,
        number,
        args.seller_id.map(|id| id.0),
        name,
        MAX_FOUND
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ArrivedArgs {
    event_id: Id,
    booking_id: Id,
    arrived: bool,
}

/// The person is here, or it was a mistake. The first time stays when two helpers check
/// the same person.
async fn set_arrived(ctx: &mut Ctx, args: ArrivedArgs) -> AppResult<()> {
    let event = args.event_id.0;
    let purposes = require_door(ctx, event).await?;
    let changed = sql_exec!(
        ctx.conn(),
        "UPDATE slot_bookings
         SET arrived_at = CASE WHEN $4 THEN COALESCE(arrived_at, now()) END
         WHERE event_id = $1 AND id = $2 AND purpose = ANY($3) AND confirm_by IS NULL",
        event,
        args.booking_id.0,
        text(&purposes),
        args.arrived
    );
    if changed.rows_affected() == 0 {
        return Err(AppError::not_found("slots.bookingGone"));
    }
    ctx.touch(Topic::Slots(event));
    Ok(())
}

/// Only the organizer changes slots and other people's bookings.
async fn require_organizer(ctx: &mut Ctx, event: Uuid) -> AppResult<Event> {
    let user = ctx.require_user()?;
    if !event_roles::has_role_or_admin(ctx.conn(), event, user, Role::Organizer).await? {
        return Err(AppError::forbidden("auth.forbidden"));
    }
    let event = load(ctx, event).await?;
    if !event.resolved_features().time_slots {
        return Err(AppError::bad_request("slots.off"));
    }
    Ok(event)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Times {
    start: f64,
    end: f64,
}

impl Times {
    fn checked(&self) -> AppResult<(DateTime<Utc>, DateTime<Utc>)> {
        match (from_ms(self.start), from_ms(self.end)) {
            (Some(start), Some(end)) if start < end => {
                if end <= Utc::now() {
                    return Err(AppError::bad_request("slots.inPast"));
                }
                if end - start > Duration::days(1) {
                    return Err(AppError::bad_request("slots.tooLong"));
                }
                Ok((start, end))
            }
            _ => Err(AppError::bad_request("slots.endBeforeStart")),
        }
    }
}

fn check_capacity(capacity: i32) -> AppResult<()> {
    if (1..=MAX_CAPACITY).contains(&capacity) {
        return Ok(());
    }
    Err(AppError::coded(
        StatusCode::BAD_REQUEST,
        "slots.capacity",
        &[("max", &MAX_CAPACITY.to_string())],
    ))
}

/// Two slots for the same purpose at the same time would be one with more places, and
/// come from generating them twice. For different purposes they may overlap.
fn assert_apart(mut times: Vec<(DateTime<Utc>, DateTime<Utc>)>) -> AppResult<()> {
    times.sort();
    if times.windows(2).any(|pair| pair[1].0 < pair[0].1) {
        return Err(AppError::bad_request("slots.overlap"));
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AddArgs {
    event_id: Id,
    purpose: Purpose,
    slots: Vec<Times>,
    capacity: i32,
}

async fn add(ctx: &mut Ctx, args: AddArgs) -> AppResult<()> {
    let event = require_organizer(ctx, args.event_id.0).await?;
    check_capacity(args.capacity)?;
    let new = args
        .slots
        .iter()
        .map(Times::checked)
        .collect::<AppResult<Vec<_>>>()?;
    let existing: Vec<(Purpose, DateTime<Utc>, DateTime<Utc>)> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT purpose, starts, ends FROM time_slots WHERE event_id = $1",
        event.id
    );
    if new.is_empty() || new.len() + existing.len() > MAX_SLOTS {
        return Err(AppError::coded(
            StatusCode::BAD_REQUEST,
            "slots.count",
            &[("max", &MAX_SLOTS.to_string())],
        ));
    }
    let same_purpose = existing
        .iter()
        .filter(|(purpose, ..)| *purpose == args.purpose)
        .map(|(_, start, end)| (*start, *end));
    assert_apart(new.iter().copied().chain(same_purpose).collect())?;
    let (starts, ends): (Vec<_>, Vec<_>) = new.into_iter().unzip();
    sql_exec!(
        ctx.conn(),
        "INSERT INTO time_slots (event_id, purpose, capacity, starts, ends)
         SELECT $1, $2, $3, * FROM UNNEST($4::timestamptz[], $5::timestamptz[])",
        event.id,
        args.purpose,
        args.capacity,
        starts,
        ends
    );
    ctx.touch(Topic::Slots(event.id));
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EditArgs {
    event_id: Id,
    slot_id: Id,
    start: f64,
    end: f64,
    capacity: i32,
}

/// Changes time and places. The bookings stay, and whoever still comes gets a mail with
/// the new time; places already booked cannot go.
async fn edit(ctx: &mut Ctx, args: EditArgs) -> AppResult<()> {
    let event = require_organizer(ctx, args.event_id.0).await?;
    check_capacity(args.capacity)?;
    let slot = lock_slot(ctx, event.id, args.slot_id.0).await?;
    let taken: i64 = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT COALESCE(sum(places), 0) FROM slot_bookings WHERE slot_id = $1",
        slot.id
    );
    if i64::from(args.capacity) < taken {
        return Err(AppError::coded(
            StatusCode::BAD_REQUEST,
            "slots.capacityTaken",
            &[("taken", &taken.to_string())],
        ));
    }
    let times = Times {
        start: args.start,
        end: args.end,
    };
    let same_time =
        from_ms(times.start) == Some(slot.starts) && from_ms(times.end) == Some(slot.ends);
    let (start, end) = if same_time {
        (slot.starts, slot.ends)
    } else {
        times.checked()?
    };
    if !same_time {
        let mut others: Vec<(DateTime<Utc>, DateTime<Utc>)> = sql_as!(
            fetch_all,
            ctx.conn(),
            "SELECT starts, ends FROM time_slots WHERE event_id = $1 AND purpose = $2 AND id <> $3",
            event.id,
            slot.purpose,
            slot.id
        );
        others.push((start, end));
        assert_apart(others)?;
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE time_slots SET starts = $2, ends = $3, capacity = $4 WHERE id = $1",
        slot.id,
        start,
        end,
        args.capacity
    );
    if !same_time {
        let condition = format!("b.slot_id = $1 AND {STILL_EXPECTED}");
        let affected = booked(ctx, &condition, slot.id).await?;
        tell(ctx, &event, &affected, News::Moved(slot.starts, slot.ends)).await?;
    }
    ctx.touch(Topic::Slots(event.id));
    Ok(())
}

/// Deletes a slot with its bookings; whoever would still have come gets a mail.
async fn remove(ctx: &mut Ctx, args: SlotArgs) -> AppResult<()> {
    let event = require_organizer(ctx, args.event_id.0).await?;
    let slot = lock_slot(ctx, event.id, args.slot_id.0).await?;
    let condition = format!("b.slot_id = $1 AND {STILL_EXPECTED}");
    let affected = booked(ctx, &condition, slot.id).await?;
    tell(ctx, &event, &affected, News::Removed).await?;
    sql_exec!(ctx.conn(), "DELETE FROM time_slots WHERE id = $1", slot.id);
    ctx.touch(Topic::Slots(event.id));
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct GuestArgs {
    event_id: Id,
    slot_id: Id,
    name: String,
}

/// Puts somebody down by name who asked by phone or has no account.
async fn add_guest(ctx: &mut Ctx, args: GuestArgs) -> AppResult<()> {
    let event = require_organizer(ctx, args.event_id.0).await?;
    let name = valid_name(&args.name)?;
    let slot = lock_slot(ctx, event.id, args.slot_id.0).await?;
    assert_free(ctx, &slot, 1, None).await?;
    sql_exec!(
        ctx.conn(),
        "INSERT INTO slot_bookings (event_id, slot_id, purpose, name) VALUES ($1, $2, $3, $4)",
        event.id,
        slot.id,
        slot.purpose,
        name
    );
    ctx.touch(Topic::Slots(event.id));
    Ok(())
}

async fn remove_booking(ctx: &mut Ctx, args: BookingArgs) -> AppResult<()> {
    let event = require_organizer(ctx, args.event_id.0).await?;
    let condition = format!("b.id = $1 AND {STILL_EXPECTED}");
    let affected = booked(ctx, &condition, args.booking_id.0).await?;
    let deleted = sql_exec!(
        ctx.conn(),
        "DELETE FROM slot_bookings WHERE id = $1 AND event_id = $2",
        args.booking_id.0,
        event.id
    );
    if deleted.rows_affected() == 0 {
        return Err(AppError::not_found("slots.bookingGone"));
    }
    tell(ctx, &event, &affected, News::Removed).await?;
    ctx.touch(Topic::Slots(event.id));
    Ok(())
}

/// The slots cannot be switched off while somebody is expected: they would no longer see
/// their booking, and the team not that they come. Places nobody confirmed do not count:
/// `confirm` refuses them then.
pub async fn assert_unused(ctx: &mut Ctx, event: Uuid) -> AppResult<()> {
    let used: bool = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT EXISTS (SELECT 1 FROM slot_bookings b JOIN time_slots s ON s.id = b.slot_id
                        WHERE b.event_id = $1 AND s.ends > now() AND b.confirm_by IS NULL)",
        event
    );
    if used {
        return Err(AppError::bad_request("slots.inUse"));
    }
    Ok(())
}

/// The slots follow a bazaar moved to another day, at the same times of day, like the
/// volunteer plan. Who booked gets a mail with the new time.
pub async fn move_with_event(ctx: &mut Ctx, before: &Event, to: DateTime<Utc>) -> AppResult<()> {
    let day = |time: DateTime<Utc>| time.with_timezone(&chrono_tz::Europe::Berlin).date_naive();
    let days = (day(to) - day(before.start_date)).num_days() as i32;
    // A bazaar that has begun keeps its slots: they tell who came when
    if days == 0 || before.start_date <= Utc::now() {
        return Ok(());
    }
    let condition = format!("b.event_id = $1 AND {STILL_EXPECTED}");
    let affected = booked(ctx, &condition, before.id).await?;
    let moved = sql_exec!(
        ctx.conn(),
        "UPDATE time_slots SET
           starts = (starts AT TIME ZONE 'Europe/Berlin' + make_interval(days => $2))
             AT TIME ZONE 'Europe/Berlin',
           ends = (ends AT TIME ZONE 'Europe/Berlin' + make_interval(days => $2))
             AT TIME ZONE 'Europe/Berlin'
         WHERE event_id = $1",
        before.id,
        days
    );
    if moved.rows_affected() == 0 {
        return Ok(());
    }
    ctx.touch(Topic::Slots(before.id));
    // The bazaar as saved: title and place may have changed with the date
    let event = load(ctx, before.id).await?;
    let now_at: HashMap<Uuid, Booked> = booked(ctx, "b.event_id = $1", event.id)
        .await?
        .into_iter()
        .map(|booking| (booking.id, booking))
        .collect();
    for (index, old) in affected.iter().enumerate() {
        if let Some(booking) = now_at.get(&old.id) {
            let news = News::Moved(old.starts, old.ends);
            tell_one(ctx, &event, booking, news, index).await?;
        }
    }
    Ok(())
}

/// Before a bazaar is deleted with its bookings: whoever was coming hears of it.
pub async fn tell_event_deleted(ctx: &mut Ctx, event: &Event) -> AppResult<()> {
    let condition = format!("b.event_id = $1 AND {STILL_EXPECTED}");
    let affected = booked(ctx, &condition, event.id).await?;
    tell(ctx, event, &affected, News::EventDeleted).await
}

/// An excluded seller brings nothing in any more: the place for the drop-off is free
/// again. The pickup stays, for what was handed in before.
pub async fn free_dropoff(ctx: &mut Ctx, event: Uuid, user: Uuid) -> sqlx::Result<()> {
    sql_exec!(
        ctx.conn(),
        "DELETE FROM slot_bookings
         WHERE user_id = $1 AND event_id = $2 AND purpose = 'dropoff' AND arrived_at IS NULL",
        user,
        event
    );
    ctx.touch(Topic::Slots(event));
    Ok(())
}

/// When the sellers booked the drop-off or the pickup, for the reminders.
pub async fn booked_times(
    ctx: &mut Ctx,
    event: &Event,
    purpose: Purpose,
) -> sqlx::Result<HashMap<Uuid, (DateTime<Utc>, DateTime<Utc>)>> {
    if !event.resolved_features().time_slots {
        return Ok(HashMap::new());
    }
    let rows: Vec<(Uuid, DateTime<Utc>, DateTime<Utc>)> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT b.user_id, s.starts, s.ends FROM slot_bookings b
         JOIN time_slots s ON s.id = b.slot_id
         WHERE b.event_id = $1 AND b.purpose = $2 AND b.user_id IS NOT NULL",
        event.id,
        purpose
    );
    Ok(rows
        .into_iter()
        .map(|(user, starts, ends)| (user, (starts, ends)))
        .collect())
}

/// The line about the own slot in a reminder.
pub fn reminder_detail(time: (DateTime<Utc>, DateTime<Utc>), t: T) -> Detail {
    Detail {
        label: t.t("slot.yours", &[]),
        value: format_range(time.0, Some(time.1), t.0),
    }
}
