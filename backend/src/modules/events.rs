//! Bazaars: create, edit, list, approval of public ones, leaving, cash summary.
//!
//! - The access code is only readable for the event team and admins; everybody else
//!   gets a placeholder and `hasAccessCode` (the check happens on the server anyway).
//! - An event with sales cannot be deleted, the sales would lose their event.
//! - Unknown services and visibilities are refused as invalid arguments.

use axum::http::StatusCode;
use chrono::{DateTime, Duration, Utc};
use futures::FutureExt;
use futures::future::BoxFuture;
use rust_decimal::Decimal;
use rust_decimal::prelude::FromPrimitive;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use serde_with::skip_serializing_none;
use std::collections::{BTreeMap, HashMap};
use uuid::Uuid;

use super::access::{active_admins, is_platform_admin, require_admin};
use super::category_fields::{self, requirable_fields};
use super::category_limits;
use super::docs::{self, Event};
use super::documents::{self, DocumentArgs, DocumentView};
use super::event_applications;
use super::event_dates::{self, DateKind};
use super::event_exclusions::{exclusion, has_handed_in};
use super::event_roles::{
    self, Permission, Role, TEAM, has_any_role_or_admin, has_role_or_admin, is_bystander,
    load_vendors_with_calculations, require_permission,
};
use super::features::{
    self, COUNTRIES, FeeGroupAssignment, IntakeFeeMode, MAX_DISCOUNT_PERCENT, StoredRounding,
    default_item_deadline, item_registration_closes_at, keeps_seller_numbers,
};
use super::invitation_lists::Chosen;
use super::moderation::{LogEntry, log_action};
use super::notifications::{self, Area, Content, T};
use super::{fee_payments, invitation_lists, payouts, retention, sales, seller_numbers};
use crate::config::{Config, InstanceMode};
use crate::error::{AppError, AppResult};
use crate::i18n::{Locale, mail_text};
use crate::money::Cents;
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Audience, Ctx, Registry, check_id_count};
use crate::shape::{Id, from_ms};
use crate::{AppState, flags, mail, storage};

pub const PENDING_JOB: &str = "events.notifyAdminsEventPending";
pub const TIME_BOUNDARIES_JOB: &str = "events.touchTimeBoundaries";
/// How far back the minutely job looks: two cron slots, so a late or retried run still
/// covers its minute. A boundary seen twice only costs one more refetch.
const TIME_BOUNDARY_WINDOW: Duration = Duration::minutes(2);
const VISIBILITIES: [&str; 3] = ["public", "logged-in", "approved"];
const LABEL_FORMATS: [&str; 2] = ["standard", "small"];
const LABEL_MARKS: [&str; 3] = ["universal", "sellerNumber", "none"];
/// Kinds of bazaars of the creation wizard (`EVENT_TYPES` in src/lib/eventTypes.ts); the
/// conditions pick their worked example by it (#303)
const EVENT_TYPES: [&str; 4] = ["kidsBazaar", "clothingBazaar", "skiBazaar", "bikeExchange"];
/// What viewers outside the team see instead of the access code
const HIDDEN_ACCESS_CODE: &str = "••••";

pub fn register(registry: &mut Registry) {
    register!(registry, Query "events.getFeeLock" => get_fee_lock);
    register!(registry, Query "events.getMyEvents" => get_my_events);
    register!(registry, Query "events.getMyEventDraft" => get_my_event_draft);
    register!(registry, Query "events.get" => get);
    registry.share("events.get", list_audience);
    register!(registry, Query "events.getEventsForAdmin" => get_events_for_admin);
    register!(registry, Mutation "events.setPublication" => set_publication);
    register!(registry, Mutation "events.approveEventForAdmin" => approve_event_for_admin);
    register!(registry, Mutation "events.rejectEventForAdmin" => reject_event_for_admin);
    register!(registry, Mutation "events.requestEventReviewForOrganizer" => request_event_review_for_organizer);
    register!(registry, Query "events.getEvent" => get_event);
    register!(registry, Query "events.getPublicEventForViewer" => get_public_event_for_viewer);
    registry.share("events.getPublicEventForViewer", public_event_audience);
    register!(registry, Query "events.getEvents" => get_events);
    register!(registry, Mutation "events.createEvent" => create_event);
    register!(registry, Mutation "events.saveEventDraft" => save_event_draft);
    register!(registry, Mutation "events.deleteEventDraft" => delete_event_draft);
    register!(registry, Mutation "events.editEvent" => edit_event);
    register!(registry, Mutation "events.setRegistrationOpen" => set_registration_open);
    register!(registry, Mutation "events.setRegistrationStart" => set_registration_start);
    register!(registry, Mutation "events.setItemRegistrationOpen" => set_item_registration_open);
    register!(registry, Mutation "events.deleteEvent" => delete_event);
    register!(registry, Query "events.getMyRegisteredEvents" => get_my_registered_events);
    register!(registry, Mutation "events.leaveEvent" => leave_event);
    register!(registry, Query "events.getMyProductCountForEvent" => get_my_product_count_for_event);
    register!(registry, Query "events.getEventFinancialSummary" => get_event_financial_summary);
    register!(registry, Query "events.countPendingApprovals" => count_pending_approvals);
}

fn invalid(details: &str) -> AppError {
    AppError::coded(
        StatusCode::BAD_REQUEST,
        "INVALID_ARGUMENTS",
        &[("details", details)],
    )
}

pub fn is_event_approved(event: &Event) -> bool {
    match event.approval_status.as_deref() {
        Some("rejected" | "pending") => false,
        Some("approved") => true,
        _ => event.is_approved != Some(false),
    }
}

/// Whether the visibility of an event lets the viewer in; approval, moderation and retention
/// come on top. "approved" opens by joining with the access code: its sellers, its team and
/// administrators. Its page alone is open to whoever has the link (`getPublicEventForViewer`).
pub async fn admitted_by_visibility(
    conn: &mut sqlx::PgConnection,
    event: &Event,
    viewer: Option<Uuid>,
) -> sqlx::Result<bool> {
    match (event.visibility.as_str(), viewer) {
        ("public", _) => Ok(true),
        (_, None) => Ok(false),
        ("logged-in", Some(_)) => Ok(true),
        (_, Some(user)) => Ok(
            has_any_role_or_admin(&mut *conn, event.id, user, &TEAM).await?
                || event_roles::has_role(conn, event.id, user, Role::Seller).await?,
        ),
    }
}

/// Whether the organizer has published the event: at once, or its time has come (#376).
pub fn is_published(event: &Event) -> bool {
    !event.held_back || event.publish_at.is_some_and(|at| at <= Utc::now())
}

/// Published and not waiting for approval; only public events need an approval, whatever
/// status an event still carries from when it was public.
pub fn is_open(event: &Event) -> bool {
    is_published(event) && (event.visibility != "public" || is_event_approved(event))
}

/// Open and not blocked: what everybody outside the bazaar depends on.
pub fn is_live(event: &Event) -> bool {
    event.moderation.is_none() && is_open(event)
}

/// An event as sent to the app; `hasAccessCode` is added, the code hidden from others.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EventView {
    #[serde(flatten)]
    pub event: Event,
    pub has_access_code: bool,
}

pub fn view(mut event: Event, show_access_code: bool) -> EventView {
    let has_access_code = event
        .access_code
        .as_deref()
        .is_some_and(|code| !code.is_empty());
    if has_access_code && !show_access_code {
        event.access_code = Some(HIDDEN_ACCESS_CODE.to_owned());
    }
    EventView {
        event,
        has_access_code,
    }
}

/// Whether the viewer may see the access code: event team or admin.
async fn sees_access_code(ctx: &mut Ctx, event: Uuid) -> sqlx::Result<bool> {
    match ctx.user {
        Some(user) => has_any_role_or_admin(ctx.conn(), event, user, &TEAM).await,
        None => Ok(false),
    }
}

async fn load(ctx: &mut Ctx, id: Uuid) -> AppResult<Event> {
    ctx.read(Topic::Event(id));
    docs::require_event(ctx, id).await
}

fn touch_event(ctx: &mut Ctx, id: Uuid) {
    ctx.touch(Topic::Event(id));
    ctx.touch(Topic::Events);
}

/// Sellers register knowing the fees and the item limit: from the first registration
/// on, fees can only go down and the limit only up (while the bazaar runs, the fees stay).
async fn fees_locked(ctx: &mut Ctx, event: &Event) -> sqlx::Result<bool> {
    let now = Utc::now();
    if event.start_date <= now && now <= event.end_date {
        return Ok(true);
    }
    sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM event_roles WHERE event_id = $1 AND role = 'seller')",
    )
    .bind(event.id)
    .fetch_one(ctx.conn())
    .await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventArgs {
    event_id: Id,
}

#[derive(Serialize)]
struct FeeLock {
    locked: bool,
}

/// For the event form: whether fees and item limit can still be changed freely.
async fn get_fee_lock(ctx: &mut Ctx, args: EventArgs) -> AppResult<Option<FeeLock>> {
    let Some(user) = ctx.user else {
        return Ok(None);
    };
    ctx.read(Topic::Event(args.event_id.0));
    let Some(event) = docs::event(ctx.conn(), args.event_id.0).await? else {
        return Ok(None);
    };
    if !has_role_or_admin(ctx.conn(), event.id, user, Role::Organizer).await? {
        return Ok(None);
    }
    Ok(Some(FeeLock {
        locked: fees_locked(ctx, &event).await?,
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ListArgs {
    include_past: Option<bool>,
}

pub(crate) fn time_condition(include_past: Option<bool>) -> &'static str {
    if include_past == Some(true) {
        "true"
    } else {
        "e.end_date >= now()"
    }
}

/// Events the current user organizes or helps with; in a self-hosted instance admins
/// run every bazaar.
async fn get_my_events(ctx: &mut Ctx, args: ListArgs) -> AppResult<Vec<EventView>> {
    let user = ctx.require_user()?;
    ctx.read(Topic::User(user));
    ctx.read(Topic::Events);
    let time = time_condition(args.include_past);
    let events = if ctx.state.config.mode == InstanceMode::Single
        && is_platform_admin(ctx.conn(), Some(user)).await?
    {
        docs::events_where(ctx.conn(), &format!("{time} AND $1"), true).await?
    } else {
        docs::events_where(
            ctx.conn(),
            &format!(
                "{time} AND e.id IN (SELECT event_id FROM event_roles
                                     WHERE user_id = $1 AND role IN ('organizer', 'coorganizer'))"
            ),
            user,
        )
        .await?
    };
    Ok(events.into_iter().map(|event| view(event, true)).collect())
}

/// The incomplete new-bazaar form of the current organizer. Drafts deliberately live
/// outside `events`: the latter stays valid at every point and can safely be exposed to
/// the existing listing and approval queries.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct EventDraft {
    draft: Value,
    #[serde(with = "crate::shape::ms")]
    updated_at: DateTime<Utc>,
}

async fn get_my_event_draft(ctx: &mut Ctx, _: NoArgs) -> AppResult<Option<EventDraft>> {
    let user = ctx.require_user()?;
    ctx.read(Topic::User(user));
    let draft = sqlx::query_as::<_, (Value, DateTime<Utc>)>(
        "SELECT draft, updated_at FROM event_drafts WHERE organizer_id = $1",
    )
    .bind(user)
    .fetch_optional(ctx.conn())
    .await?
    .map(|(draft, updated_at)| EventDraft { draft, updated_at });
    Ok(draft)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SaveEventDraftArgs {
    draft: Value,
}

async fn save_event_draft(ctx: &mut Ctx, args: SaveEventDraftArgs) -> AppResult<()> {
    let user = ctx.require_user()?;
    // A draft is private user input. Limit it before PostgreSQL receives an unexpectedly
    // large JSON payload while still leaving plenty of room for descriptions and notes.
    if serde_json::to_vec(&args.draft).is_ok_and(|json| json.len() > 256 * 1024) {
        return Err(invalid("draftTooLarge"));
    }
    sql_exec!(
        ctx.conn(),
        "INSERT INTO event_drafts (organizer_id, draft) VALUES ($1, $2)
         ON CONFLICT (organizer_id) DO UPDATE SET draft = EXCLUDED.draft, updated_at = now()",
        user,
        args.draft
    );
    ctx.touch(Topic::User(user));
    Ok(())
}

async fn delete_event_draft(ctx: &mut Ctx, _: NoArgs) -> AppResult<()> {
    let user = ctx.require_user()?;
    sql_exec!(
        ctx.conn(),
        "DELETE FROM event_drafts WHERE organizer_id = $1",
        user
    );
    ctx.touch(Topic::User(user));
    Ok(())
}

/// All events the viewer may find: public approved ones; signed in also the logged-in ones;
/// admins everything. Events with visibility "approved" are reached by their link only.
/// Signed-in users see more events than visitors, administrators all of them.
fn list_audience<'a>(
    conn: &'a mut sqlx::PgConnection,
    user: Uuid,
    _: &'a Value,
) -> BoxFuture<'a, sqlx::Result<Audience>> {
    async move {
        Ok(if is_platform_admin(conn, Some(user)).await? {
            Audience::Personal
        } else {
            Audience::SignedIn
        })
    }
    .boxed()
}

async fn get(ctx: &mut Ctx, args: ListArgs) -> AppResult<Vec<EventView>> {
    ctx.read(Topic::Events);
    let time = time_condition(args.include_past);
    let viewer = ctx.user;
    let admin = is_platform_admin(ctx.conn(), viewer).await?;
    let events = docs::events_where(ctx.conn(), &format!("{time} AND $1"), true).await?;
    let signed_in = ctx.user.is_some();
    let config = ctx.state.config.retention.clone();
    Ok(events
        .into_iter()
        .filter(|event| {
            admin
                || (is_live(event)
                    && !retention::is_archived(&config, event)
                    && match event.visibility.as_str() {
                        "public" => true,
                        "logged-in" => signed_in,
                        // Only by link; sellers and team find it among their own events
                        _ => false,
                    })
        })
        .map(|event| view(event, admin))
        .collect())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NoArgs {}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AdminEvent {
    #[serde(flatten)]
    event: EventView,
    organizer_name: Option<String>,
    organizer_email: Option<String>,
}

/// The name of the account that organizes, else the one in the contact field of the bazaar:
/// new organizers often have none in their profile yet (#470).
pub fn name_or_contact(name: Option<String>, contact: &str) -> Option<String> {
    name.map(|name| name.trim().to_owned())
        .filter(|name| !name.is_empty())
        .or_else(|| contact_name(contact))
}

/// The field is free text, usually "name, phone, email" or one of them per line. Only a first
/// part that can be a name counts, no address, website or number.
fn contact_name(contact: &str) -> Option<String> {
    let first = contact
        .split(['\n', ',', ';', '|', '·', '('])
        .map(str::trim)
        .find(|part| !part.is_empty())?;
    let plausible = first.chars().any(char::is_alphabetic)
        && first.chars().count() <= 60
        && !first.contains(['@', ':', '/'])
        && !first.contains(|c: char| c.is_ascii_digit())
        && (first.contains(' ') || !first.contains('.'));
    plausible.then(|| first.to_owned())
}

/// Name and address of an organizer; a deleted account is shown as such.
const DELETED_AWARE_ORGANIZER: &str =
    "SELECT CASE WHEN anonymized_at IS NULL THEN name ELSE 'Gelöschtes Konto' END, email
     FROM users WHERE id = $1";

async fn with_organizers(ctx: &mut Ctx, events: Vec<Event>) -> AppResult<Vec<AdminEvent>> {
    let mut result = Vec::new();
    for mut event in events {
        let organizer: Option<(Option<String>, Option<String>)> = sql_as!(
            fetch_optional,
            ctx.conn(),
            DELETED_AWARE_ORGANIZER,
            event.organizer_id
        );
        let (organizer_name, organizer_email) = organizer.unwrap_or_default();
        // The admin list shows the effective state, also for events from before approvals
        let approved = is_event_approved(&event);
        event.is_approved = Some(approved);
        if event.approval_status.is_none() {
            event.approval_status = Some(if approved { "approved" } else { "pending" }.to_owned());
        }
        result.push(AdminEvent {
            organizer_name: name_or_contact(organizer_name, &event.contact_info),
            event: view(event, true),
            organizer_email,
        });
    }
    Ok(result)
}

async fn get_events_for_admin(ctx: &mut Ctx, _: NoArgs) -> AppResult<Vec<AdminEvent>> {
    require_admin(ctx).await?;
    ctx.read(Topic::Events);
    let events = docs::events_where(ctx.conn(), "$1", true).await?;
    with_organizers(ctx, events).await
}

async fn approve_event_for_admin(ctx: &mut Ctx, args: EventArgs) -> AppResult<()> {
    let admin = require_admin(ctx).await?;
    let event = load(ctx, args.event_id.0).await?;
    sql_exec!(
        ctx.conn(),
        "UPDATE events SET is_approved = true, approval_status = 'approved', approved_at = now(),
           approved_by = $2, rejected_at = NULL, rejected_by = NULL, rejection_reason = NULL
         WHERE id = $1",
        event.id,
        admin
    );
    log_review(ctx, admin, &event, "approveEvent", None).await?;
    // Approved again, e.g. by a second click: the organizer knows already
    if event.approval_status.as_deref() != Some("approved") {
        let title = event.title.clone();
        let id = event.id;
        let public = is_published(&event);
        notifications::notify_user(
            ctx,
            event.organizer_id,
            |t: T| {
                let values = [("title", title.as_str())];
                Content {
                    subject: t.t(
                        if public {
                            "event.approved.subject"
                        } else {
                            "event.approved.subjectHeld"
                        },
                        &values,
                    ),
                    heading: t.t("event.approved.heading", &[]),
                    paragraphs: vec![
                        t.t(
                            if public {
                                "event.approved.text"
                            } else {
                                "event.approved.textHeld"
                            },
                            &values,
                        ),
                        t.t("event.approved.promo", &[]),
                    ],
                    link: if public {
                        t.link("event.approved.link", format!("/public-events/{id}"))
                    } else {
                        t.link("event.rejected.link", format!("/events/view/{id}"))
                    },
                    more: t.link(
                        "event.approved.promoLink",
                        format!("/events/view/{id}/promo"),
                    ),
                    ..Content::default()
                }
            },
            Some(Area::Events),
            Duration::zero(),
        )
        .await?;
    }
    touch_event(ctx, event.id);
    Ok(())
}

async fn log_review(
    ctx: &mut Ctx,
    admin: Uuid,
    event: &Event,
    action: &str,
    reason: Option<&str>,
) -> sqlx::Result<()> {
    log_action(
        ctx,
        LogEntry {
            admin,
            action,
            target_type: "event",
            target_id: event.id,
            target_label: &event.title,
            reason,
            report: None,
        },
    )
    .await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RejectArgs {
    event_id: Id,
    reason: String,
}

async fn reject_event_for_admin(ctx: &mut Ctx, args: RejectArgs) -> AppResult<()> {
    let admin = require_admin(ctx).await?;
    let event = load(ctx, args.event_id.0).await?;
    let reason = args.reason.trim().to_owned();
    if reason.is_empty() {
        return Err(AppError::bad_request("event.rejectionReasonRequired"));
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE events SET is_approved = false, approval_status = 'rejected', approved_at = NULL,
           approved_by = NULL, rejected_at = now(), rejected_by = $2, rejection_reason = $3
         WHERE id = $1",
        event.id,
        admin,
        &reason
    );
    log_review(ctx, admin, &event, "rejectEvent", Some(&reason)).await?;
    let title = event.title.clone();
    let path = format!("/events/view/{}/settings", event.id);
    notifications::notify_user(
        ctx,
        event.organizer_id,
        |t: T| Content {
            subject: t.t("event.rejected.subject", &[("title", &title)]),
            heading: t.t("event.rejected.heading", &[]),
            paragraphs: vec![
                t.t("event.rejected.text", &[("title", &title)]),
                t.t("moderation.reason", &[("reason", &reason)]),
                t.t("event.rejected.resubmit", &[]),
            ],
            link: t.link("event.rejected.link", path.clone()),
            ..Content::default()
        },
        Some(Area::Events),
        Duration::zero(),
    )
    .await?;
    touch_event(ctx, event.id);
    Ok(())
}

async fn notify_admins_about_pending_event(
    ctx: &mut Ctx,
    event: Uuid,
    triggered_by: Uuid,
) -> sqlx::Result<()> {
    crate::jobs::enqueue(
        ctx.conn(),
        PENDING_JOB,
        &json!({ "eventId": event, "triggeredBy": triggered_by }),
        Utc::now(),
    )
    .await?;
    Ok(())
}

async fn request_event_review_for_organizer(ctx: &mut Ctx, args: EventArgs) -> AppResult<()> {
    let user = event_roles::require_organizer(ctx, args.event_id.0).await?;
    let event = load(ctx, args.event_id.0).await?;
    if event.visibility != "public" {
        return Err(AppError::bad_request("event.notPublic"));
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE events SET is_approved = false, approval_status = 'pending', approved_at = NULL,
           approved_by = NULL, rejected_at = NULL, rejected_by = NULL, rejection_reason = NULL
         WHERE id = $1",
        event.id
    );
    if event.approval_status.as_deref() != Some("pending") {
        notify_admins_about_pending_event(ctx, event.id, user).await?;
    }
    touch_event(ctx, event.id);
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EventDetails {
    #[serde(flatten)]
    pub event: EventView,
    pub cover_image_url: Option<String>,
    pub event_map_image_url: Option<String>,
    pub category_labels: Vec<String>,
    /// For new sellers (#447); only the team gets it here, for the form
    #[serde(skip_serializing_if = "Option::is_none")]
    pub welcome_text: Option<String>,
    /// The mails before and after the bazaar have the text as well
    #[serde(skip_serializing_if = "Option::is_none")]
    pub welcome_in_reminders: Option<bool>,
    /// Places for items left on the whole market; only with a limit (maxItemsTotal)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub item_places_left: Option<i64>,
    /// Flyer, rules and the like; only for those who see the page of the bazaar
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub documents: Vec<DocumentView>,
}

/// What the organizer tells new sellers (#447). Not in `Event`: visitors get that one.
pub async fn welcome_text(
    conn: &mut sqlx::PgConnection,
    event: Uuid,
) -> sqlx::Result<Option<String>> {
    Ok(sql_scalar!(
        fetch_optional,
        conn,
        "SELECT welcome_text FROM events WHERE id = $1",
        event
    )
    .flatten())
}

/// `welcome_text` for the mails before and after the bazaar, when it belongs there too.
pub async fn reminder_text(
    conn: &mut sqlx::PgConnection,
    event: Uuid,
) -> sqlx::Result<Option<String>> {
    Ok(sql_scalar!(
        fetch_optional,
        conn,
        "SELECT welcome_text FROM events WHERE id = $1 AND welcome_in_reminders",
        event
    )
    .flatten())
}

/// The text to the sellers as the form sends it. None: stays as stored.
struct SellerText {
    /// Trimmed, none when empty
    text: Option<Option<String>>,
    in_reminders: Option<bool>,
}

/// `note`: from apps that still have a note for the reminders instead. They show neither the
/// stored text nor a note any more, so what is typed there goes below the text.
fn sanitize_welcome(
    text: Option<String>,
    in_reminders: Option<bool>,
    note: Option<String>,
    stored: Option<&str>,
) -> AppResult<SellerText> {
    let stored_text = stored.map_or("", str::trim);
    let note = note
        .map(|note| note.trim().to_owned())
        .filter(|note| text.is_none() && !note.is_empty() && !stored_text.contains(note.as_str()))
        .map(|note| match stored_text {
            "" => note,
            before => format!("{before}\n\n{note}"),
        });
    let in_reminders = in_reminders.or(note.is_some().then_some(true));
    let text = text.or(note).map(|text| text.trim().to_owned());
    if let Some(text) = &text {
        super::text_limits::check("eventWelcome", text, stored)?;
    }
    Ok(SellerText {
        text: text.map(|text| Some(text).filter(|text| !text.is_empty())),
        in_reminders,
    })
}

pub(super) async fn details(
    ctx: &mut Ctx,
    event: Event,
    show_access_code: bool,
) -> AppResult<EventDetails> {
    ctx.read(Topic::Table("categories"));
    let config = ctx.state.config.clone();
    let labels: Vec<String> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT c.label FROM event_categories ec JOIN categories c ON c.id = ec.category_id
         WHERE ec.event_id = $1 ORDER BY ec.position",
        event.id
    );
    let item_places_left = match event.resolved_features().max_items_total {
        Some(limit) => Some(
            (i64::from(limit) - seller_numbers::items_taking_place(ctx, event.id).await?).max(0),
        ),
        None => None,
    };
    let (welcome_text, welcome_in_reminders) = if show_access_code {
        let (text, in_reminders): (Option<String>, bool) = sql_as!(
            fetch_one,
            ctx.conn(),
            "SELECT welcome_text, welcome_in_reminders FROM events WHERE id = $1",
            event.id
        );
        (text, Some(in_reminders))
    } else {
        (None, None)
    };
    Ok(EventDetails {
        item_places_left,
        welcome_text,
        welcome_in_reminders,
        cover_image_url: event.cover_image.map(|id| storage::url(&config, id)),
        event_map_image_url: event.event_map_image.map(|id| storage::url(&config, id)),
        category_labels: labels,
        event: view(event, show_access_code),
        documents: Vec::new(),
    })
}

/// `details` with the documents of the page
async fn page_details(
    ctx: &mut Ctx,
    event: Event,
    show_access_code: bool,
) -> AppResult<EventDetails> {
    let documents = documents::of_event(ctx.conn(), event.id).await?;
    Ok(EventDetails {
        documents,
        ..details(ctx, event, show_access_code).await?
    })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct IdArgs {
    id: Id,
}

/// One event with image URLs and category labels, if the viewer may see it: public
/// approved events everybody; others as their visibility says; blocked and archived ones
/// only the team; unapproved and unpublished ones the team and its sellers.
async fn get_event(ctx: &mut Ctx, args: IdArgs) -> AppResult<Option<EventDetails>> {
    ctx.read(Topic::Event(args.id.0));
    let Some(event) = docs::event(ctx.conn(), args.id.0).await? else {
        return Ok(None);
    };
    let archived = retention::is_archived(&ctx.state.config.retention, &event);
    let Some(user) = ctx.user else {
        if event.visibility != "public" || !is_live(&event) || archived {
            return Ok(None);
        }
        return Ok(Some(page_details(ctx, event, false).await?));
    };
    ctx.read(Topic::User(user));
    if !admitted_by_visibility(ctx.conn(), &event, Some(user)).await? {
        return Ok(None);
    }
    let team = has_any_role_or_admin(ctx.conn(), event.id, user, &TEAM).await?;
    if (event.moderation.is_some() || archived) && !team {
        return Ok(None);
    }
    let admin = is_platform_admin(ctx.conn(), Some(user)).await?;
    if !admin
        && !is_open(&event)
        && !team
        && !event_roles::has_role(ctx.conn(), event.id, user, Role::Seller).await?
    {
        return Ok(None);
    }
    Ok(Some(page_details(ctx, event, team).await?))
}

/// The team sees the access code, archived events and those not approved or published yet; everybody else what visitors see, on public events (`is_bystander`).
fn public_event_audience<'a>(
    conn: &'a mut sqlx::PgConnection,
    user: Uuid,
    args: &'a Value,
) -> BoxFuture<'a, sqlx::Result<Audience>> {
    async move {
        let Ok(args) = IdArgs::deserialize(args) else {
            return Ok(Audience::Personal);
        };
        Ok(if is_bystander(conn, args.id.0, user).await? {
            Audience::Visitors
        } else {
            Audience::Personal
        })
    }
    .boxed()
}

/// Whether the viewer sees the page of the event, and with it its documents. Blocked,
/// archived, unapproved and unpublished ones only the team.
pub async fn shows_page(
    conn: &mut sqlx::PgConnection,
    config: &Config,
    event: &Event,
    viewer: Option<Uuid>,
) -> sqlx::Result<bool> {
    // Whoever has the link of an "approved" event sees its page and can join with the code
    if event.visibility != "approved" && !admitted_by_visibility(&mut *conn, event, viewer).await? {
        return Ok(false);
    }
    if is_live(event) && !retention::is_archived(&config.retention, event) {
        return Ok(true);
    }
    match viewer {
        Some(user) => has_any_role_or_admin(conn, event.id, user, &TEAM).await,
        None => Ok(false),
    }
}

async fn get_public_event_for_viewer(
    ctx: &mut Ctx,
    args: IdArgs,
) -> AppResult<Option<EventDetails>> {
    ctx.read(Topic::Event(args.id.0));
    let Some(event) = docs::event(ctx.conn(), args.id.0).await? else {
        return Ok(None);
    };
    if let Some(user) = ctx.user {
        ctx.read(Topic::User(user));
    }
    let (config, viewer) = (ctx.state.config.clone(), ctx.user);
    if !shows_page(ctx.conn(), &config, &event, viewer).await? {
        return Ok(None);
    }
    let show = sees_access_code(ctx, event.id).await?;
    Ok(Some(page_details(ctx, event, show).await?))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct IdsArgs {
    ids: Vec<Id>,
}

/// The events among the ids the viewer may see; blocked, unapproved and unpublished ones only
/// their team and sellers.
async fn get_events(ctx: &mut Ctx, args: IdsArgs) -> AppResult<Vec<EventView>> {
    if let Some(user) = ctx.user {
        ctx.read(Topic::User(user));
    }
    check_id_count(args.ids.len())?;
    let ids: Vec<Uuid> = args.ids.iter().map(|id| id.0).collect();
    let mut events: HashMap<Uuid, Event> = docs::events_where(ctx.conn(), "e.id = ANY($1)", &ids)
        .await?
        .into_iter()
        .map(|event| (event.id, event))
        .collect();
    let mut result = Vec::new();
    for id in ids {
        ctx.read(Topic::Event(id));
        // Each event once, also when asked for twice
        if let Some(event) = events.remove(&id) {
            let viewer = ctx.user;
            if !admitted_by_visibility(ctx.conn(), &event, viewer).await? {
                continue;
            }
            if !is_live(&event) {
                let insider = match ctx.user {
                    Some(user) => {
                        has_any_role_or_admin(ctx.conn(), event.id, user, &TEAM).await?
                            || event_roles::has_role(ctx.conn(), event.id, user, Role::Seller)
                                .await?
                    }
                    None => false,
                };
                if !insider {
                    continue;
                }
            }
            let show = sees_access_code(ctx, event.id).await?;
            result.push(view(event, show));
        }
    }
    Ok(result)
}

/// eventFeaturesValidator
#[derive(Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PurchaseProofSettings {
    mode: String,
    minimum: Option<f64>,
    categories: Vec<Uuid>,
    contact: bool,
    address: bool,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct FeaturesArgs {
    purchase_proofs: Option<PurchaseProofSettings>,
    discounts: Option<bool>,
    discount_starts_at: Option<f64>,
    max_discount_percent: Option<f64>,
    price_offers: Option<bool>,
    minimum_price: Option<bool>,
    questions: Option<bool>,
    questions_during_event_only: Option<bool>,
    photos_optional: Option<bool>,
    /// Absent (older apps): stays as stored
    volunteer_plan: Option<bool>,
    /// Absent (older apps): stays as stored
    time_slots: Option<bool>,
    /// Absent (older apps): stays as stored
    print_help: Option<bool>,
    /// Further dates, only announced (#422); absent (older apps): the stored ones stay
    extra_dates: Option<Vec<ExtraDateArgs>>,
    /// Absent (older apps): switch and purpose stay as stored
    donations: Option<bool>,
    donation_purpose: Option<String>,
    public_catalog: Option<bool>,
    #[serde(default, with = "serde_with::rust::double_option")]
    required_fields: Option<Option<Vec<String>>>,
    max_items_per_seller: Option<f64>,
    /// Some(None) (null) clears it; left out, the stored value stays (older apps)
    #[serde(default, with = "serde_with::rust::double_option")]
    max_items_total: Option<Option<f64>>,
    /// Limits per seller for single categories (#426), by category id; empty clears them,
    /// left out (older apps) the stored ones stay
    max_items_per_category: Option<BTreeMap<Uuid, f64>>,
    label_format: Option<String>,
    price_on_label: Option<bool>,
    label_mark: Option<String>,
    /// Some(None) (null) clears it; left out, the stored value stays (older apps)
    #[serde(default, with = "serde_with::rust::double_option")]
    min_commission: Option<Option<f64>>,
    intake_fee: Option<f64>,
    /// Absent (older apps): stays as stored
    intake_fee_mode: Option<IntakeFeeMode>,
    /// Some(None) (null) clears it; left out, the stored value stays (older apps)
    #[serde(default, with = "serde_with::rust::double_option")]
    payout_rounding: Option<Option<StoredRounding>>,
    /// Some(None) (null) clears it; left out, the stored value stays (older apps)
    #[serde(default, with = "serde_with::rust::double_option")]
    max_fees_per_seller: Option<Option<f64>>,
    private_sellers_only: Option<bool>,
    fixed_seller_data: Option<bool>,
    card_payments: Option<bool>,
    bank_transfer: Option<bool>,
    direct_sale: Option<bool>,
    /// Absent (older apps): switch and times stay as stored
    reservations: Option<bool>,
    reservations_start_at: Option<f64>,
    reservations_end_at: Option<f64>,
    reservations_pickup_until: Option<f64>,
    /// Absent (older apps): switch and window stay as stored
    registration_open: Option<bool>,
    registration_starts_at: Option<f64>,
    registration_ends_at: Option<f64>,
    /// Absent (older apps): stays as stored
    applications: Option<bool>,
    /// Absent (older apps): switch and deadline stay as stored
    item_registration_open: Option<bool>,
    item_registration_ends_at: Option<f64>,
    /// Absent (older apps): the stored groups stay
    fee_groups: Option<Vec<FeeGroupArgs>>,
    /// The kind of bazaar (#303); null clears it, left out the stored one stays
    #[serde(default, with = "serde_with::rust::double_option")]
    event_type: Option<Option<String>>,
    /// Prefixes of the postal codes whose sellers may join, per country (#304), e.g.
    /// `{"DE": ["89"], "AT": ["6"]}`; null or empty: everyone, left out (older apps): the
    /// stored ones stay
    #[serde(default, with = "serde_with::rust::double_option")]
    allowed_postal_codes: Option<Option<BTreeMap<String, Vec<String>>>>,
}

/// A date besides the bazaar, the first drop-off and the first pickup. Without a kind only
/// shown on the page of the bazaar, e.g. the pickup of the cakes; more drop-offs and pickups
/// count for deadlines and mails as well (`event_dates`).
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ExtraDateArgs {
    kind: Option<DateKind>,
    /// Its name; with a kind it may be empty
    label: String,
    start: f64,
    end: f64,
    place: Option<String>,
}

const MAX_EXTRA_DATES: usize = 20;
const MAX_EXTRA_DATE_TEXT: usize = 100;

/// Checks the further dates and stores them in the order they happen; they may overlap.
fn sanitize_extra_dates(dates: Vec<ExtraDateArgs>) -> AppResult<Value> {
    if dates.len() > MAX_EXTRA_DATES {
        return Err(AppError::coded(
            StatusCode::BAD_REQUEST,
            "event.extraDatesTooMany",
            &[("max", &MAX_EXTRA_DATES.to_string())],
        ));
    }
    let too_long = |text: &str| text.chars().count() > MAX_EXTRA_DATE_TEXT;
    let mut stored = Vec::new();
    for date in dates {
        let label = date.label.trim().to_owned();
        let place = date.place.unwrap_or_default().trim().to_owned();
        if (label.is_empty() && date.kind.is_none()) || too_long(&label) || too_long(&place) {
            return Err(AppError::coded(
                StatusCode::BAD_REQUEST,
                "event.extraDateText",
                &[("max", &MAX_EXTRA_DATE_TEXT.to_string())],
            ));
        }
        if from_ms(date.start).is_none() || from_ms(date.end).is_none() {
            return Err(invalid("extraDates"));
        }
        if date.end <= date.start {
            return Err(AppError::coded(
                StatusCode::BAD_REQUEST,
                "event.extraDateEnd",
                &[("label", &label)],
            ));
        }
        let mut entry = json!({ "label": label, "start": date.start, "end": date.end });
        if !place.is_empty() {
            entry["place"] = json!(place);
        }
        if let Some(kind) = date.kind {
            entry["kind"] = json!(kind.key());
        }
        stored.push((date.start, entry));
    }
    stored.sort_by(|a, b| a.0.total_cmp(&b.0));
    Ok(if stored.is_empty() {
        Value::Null
    } else {
        stored.into_iter().map(|(_, entry)| entry).collect()
    })
}

/// Characters of what the donations are for, e.g. "Kleiderkammer der Gemeinde"
const MAX_DONATION_PURPOSE: usize = 120;
/// Most prefixes a bazaar's region may have; the map joins whole areas to shorter ones
const MAX_POSTAL_PREFIXES: usize = 500;

/// The region of the bazaar (#304) per country: known countries only, each with digits
/// only, 1 to 5 of them, without prefixes another one already covers ("89" covers
/// "890"). Countries without prefixes go; empty: no region.
fn sanitize_postal_region(
    countries: BTreeMap<String, Vec<String>>,
) -> AppResult<BTreeMap<String, Vec<String>>> {
    let mut region = BTreeMap::new();
    let mut total = 0;
    for (country, prefixes) in countries {
        let country = country.trim().to_ascii_uppercase();
        if !COUNTRIES.contains(&country.as_str()) {
            return Err(invalid("allowedPostalCodes"));
        }
        let prefixes = sanitize_postal_codes(prefixes)?;
        total += prefixes.len();
        if !prefixes.is_empty() {
            region.insert(country, prefixes);
        }
    }
    if total > MAX_POSTAL_PREFIXES {
        return Err(AppError::coded(
            StatusCode::BAD_REQUEST,
            "event.postalCodesTooMany",
            &[("max", &MAX_POSTAL_PREFIXES.to_string())],
        ));
    }
    Ok(region)
}

/// Prefixes of one country: digits only, 1 to 5 of them, without those another one
/// already covers ("89" covers "890").
fn sanitize_postal_codes(prefixes: Vec<String>) -> AppResult<Vec<String>> {
    let mut clean: Vec<String> = Vec::new();
    for prefix in prefixes {
        let trimmed = prefix.trim();
        if trimmed.is_empty() {
            continue;
        }
        if !trimmed.chars().all(|c| c.is_ascii_digit()) || trimmed.len() > 5 {
            return Err(AppError::coded(
                StatusCode::BAD_REQUEST,
                "event.postalCodeInvalid",
                &[("code", trimmed)],
            ));
        }
        clean.push(trimmed.to_owned());
    }
    clean.sort_by(|a, b| a.len().cmp(&b.len()).then_with(|| a.cmp(b)));
    let mut kept: Vec<String> = Vec::new();
    for prefix in clean {
        if !kept
            .iter()
            .any(|shorter| prefix.starts_with(shorter.as_str()))
        {
            kept.push(prefix);
        }
    }
    kept.sort();
    Ok(kept)
}

/// One fee group as the form sends it (#302)
#[derive(Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct FeeGroupArgs {
    id: String,
    label: String,
    commission: f64,
    min_commission: Option<f64>,
    intake_fee: Option<f64>,
    max_fees_per_seller: Option<f64>,
    max_items_per_seller: Option<f64>,
    assignment: FeeGroupAssignment,
    proof_hint: Option<String>,
    /// Shifts only: from so many on, of supply lists instead with `supplies`
    minimum: Option<f64>,
    supplies: Option<bool>,
}

/// At most this many fee groups per bazaar, the lower fees for helpers not counted
const MAX_FEE_GROUPS: usize = 8;
/// At most this many steps of lower fees by finished shifts
const MAX_SHIFT_STEPS: usize = 8;

/// Checks the fee groups and stores them like the bazaar's own fees: cents, trimmed text.
fn sanitize_fee_groups(groups: Vec<FeeGroupArgs>) -> AppResult<Value> {
    let count = |assignment| groups.iter().filter(|g| g.assignment == assignment).count();
    let (helper_groups, steps) = (
        count(FeeGroupAssignment::Helpers),
        count(FeeGroupAssignment::Shifts),
    );
    if groups.len() - helper_groups - steps > MAX_FEE_GROUPS || steps > MAX_SHIFT_STEPS {
        return Err(AppError::bad_request("event.feeGroupsTooMany"));
    }
    // Helpers are in their group by role: two such groups would put them in both
    if helper_groups > 1 {
        return Err(AppError::bad_request("event.feeGroupHelpersTwice"));
    }
    // Helpers pay less by role or by what they did, never by both
    if helper_groups > 0 && steps > 0 {
        return Err(AppError::bad_request("event.helperFeesTwice"));
    }
    let mut reached: Vec<(bool, f64)> = Vec::new();
    let mut ids: Vec<String> = Vec::new();
    let mut labels: Vec<String> = Vec::new();
    let mut stored = Vec::new();
    for group in groups {
        let id = group.id.trim().to_owned();
        let valid_id = !id.is_empty()
            && id.len() <= 40
            && id
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
        if !valid_id || ids.contains(&id) {
            return Err(invalid("feeGroups.id"));
        }
        let label = group.label.trim().to_owned();
        if label.is_empty() || label.chars().count() > 60 {
            return Err(AppError::bad_request("event.feeGroupLabel"));
        }
        if labels
            .iter()
            .any(|other| other.to_lowercase() == label.to_lowercase())
        {
            return Err(AppError::bad_request("event.feeGroupLabelTwice"));
        }
        if !group.commission.is_finite() || !(0.0..=100.0).contains(&group.commission) {
            return Err(AppError::bad_request("event.feeGroupCommission"));
        }
        let proof_hint = group
            .proof_hint
            .map(|hint| hint.trim().to_owned())
            .filter(|hint| !hint.is_empty());
        if proof_hint
            .as_ref()
            .is_some_and(|hint| hint.chars().count() > 200)
        {
            return Err(AppError::bad_request("event.feeGroupProofHint"));
        }
        let mut entry = Map::new();
        entry.insert("id".into(), json!(id));
        entry.insert("label".into(), json!(label));
        entry.insert(
            "commission".into(),
            json!((group.commission * 100.0).round() / 100.0),
        );
        if let Some(least) = sanitize_min_commission(group.min_commission)? {
            entry.insert("minCommission".into(), json!(least));
        }
        if let Some(fee) = sanitize_intake_fee(group.intake_fee)? {
            entry.insert("intakeFee".into(), json!(fee));
        }
        if let Some(cap) = sanitize_fee_cap(group.max_fees_per_seller)? {
            entry.insert("maxFeesPerSeller".into(), json!(cap));
        }
        if let Some(limit) = sanitize_item_limit(group.max_items_per_seller)? {
            entry.insert("maxItemsPerSeller".into(), json!(limit));
        }
        entry.insert("assignment".into(), json!(group.assignment));
        if let Some(hint) = proof_hint {
            entry.insert("proofHint".into(), json!(hint));
        }
        if group.assignment == FeeGroupAssignment::Shifts {
            let supplies = group.supplies.unwrap_or(false);
            let minimum = group
                .minimum
                .filter(|n| n.fract() == 0.0 && (1.0..=250.0).contains(n))
                .filter(|n| !reached.contains(&(supplies, *n)))
                .ok_or_else(|| AppError::bad_request("event.shiftStep"))?;
            reached.push((supplies, minimum));
            entry.insert("minimum".into(), json!(minimum as u32));
            entry.insert("supplies".into(), json!(supplies));
        }
        ids.push(id);
        labels.push(label);
        stored.push(Value::Object(entry));
    }
    Ok(if stored.is_empty() {
        Value::Null
    } else {
        Value::Array(stored)
    })
}

fn sanitize_item_limit(limit: Option<f64>) -> AppResult<Option<f64>> {
    match limit {
        None => Ok(None),
        Some(limit) if limit.is_nan() => Ok(None),
        Some(limit) if limit.fract() != 0.0 || !(1.0..=10_000.0).contains(&limit) => {
            Err(AppError::bad_request("event.itemLimitInvalid"))
        }
        Some(limit) => Ok(Some(limit)),
    }
}

/// The fee cap per seller in €; 0 is allowed and waives every fee.
fn sanitize_fee_cap(cap: Option<f64>) -> AppResult<Option<f64>> {
    match cap {
        None => Ok(None),
        Some(cap) if cap.is_nan() => Ok(None),
        Some(cap) if !cap.is_finite() || !(0.0..=10_000.0).contains(&cap) => {
            Err(AppError::bad_request("event.feeCapRange"))
        }
        Some(cap) => Ok(Some((cap * 100.0).round() / 100.0)),
    }
}

/// The least commission per sold item in €; 0 is none.
fn sanitize_min_commission(least: Option<f64>) -> AppResult<Option<f64>> {
    match least {
        None => Ok(None),
        Some(least) if least.is_nan() => Ok(None),
        Some(least) if !(0.0..=100.0).contains(&least) => {
            Err(AppError::bad_request("event.minCommissionRange"))
        }
        Some(least) => Ok(Some((least * 100.0).round() / 100.0).filter(|least| *least > 0.0)),
    }
}

fn sanitize_intake_fee(fee: Option<f64>) -> AppResult<Option<f64>> {
    match fee {
        None => Ok(None),
        Some(fee) if fee.is_nan() || fee == 0.0 => Ok(None),
        Some(fee) if !fee.is_finite() || !(0.0..=100.0).contains(&fee) => {
            Err(AppError::bad_request("event.intakeFeeRange"))
        }
        Some(fee) => Ok(Some((fee * 100.0).round() / 100.0)),
    }
}

/// Validates the organizer's choice. `previous`: the stored features; switches an older
/// client does not send keep their value.
/// The keys of the fields a bazaar can make required, e.g. "frameNumber".
async fn requirable_keys(ctx: &mut Ctx) -> sqlx::Result<Vec<String>> {
    let definitions = category_fields::load_definitions(ctx.conn()).await?;
    Ok(requirable_fields(&definitions)
        .into_iter()
        .map(|field| field.key.clone())
        .collect())
}

fn sanitize_features(
    features: FeaturesArgs,
    previous: Option<&Value>,
    known: &[String],
) -> AppResult<Value> {
    let max = features.max_discount_percent;
    if let Some(max) = max
        && (!max.is_finite() || !(1.0..=MAX_DISCOUNT_PERCENT as f64).contains(&max))
    {
        return Err(AppError::coded(
            StatusCode::BAD_REQUEST,
            "event.maxDiscountRange",
            &[("max", &MAX_DISCOUNT_PERCENT.to_string())],
        ));
    }
    if let Some(format) = &features.label_format
        && !LABEL_FORMATS.contains(&format.as_str())
    {
        return Err(invalid("labelFormat"));
    }
    if let Some(mark) = &features.label_mark
        && !LABEL_MARKS.contains(&mark.as_str())
    {
        return Err(invalid("labelMark"));
    }
    if let Some(Some(kind)) = &features.event_type
        && !EVENT_TYPES.contains(&kind.as_str())
    {
        return Err(invalid("eventType"));
    }
    let previous_bool = |key: &str| previous.and_then(|p| p.get(key)).and_then(Value::as_bool);
    let previous_number = |key: &str| previous.and_then(|p| p.get(key)).and_then(Value::as_f64);
    let required_fields: Option<Vec<String>> = match features.required_fields {
        Some(fields) => fields,
        None => previous
            .and_then(|p| p.get("requiredFields"))
            .and_then(|v| serde_json::from_value(v.clone()).ok()),
    };
    let required_fields: Vec<String> = required_fields
        .unwrap_or_default()
        .into_iter()
        .filter(|key| known.contains(key))
        .fold(Vec::new(), |mut keys, key| {
            if !keys.contains(&key) {
                keys.push(key);
            }
            keys
        });
    let discounts = features.discounts.unwrap_or(true);
    // Offers and questions happen on the item page online; without the online list there
    // is nobody to ask or bid
    let public_catalog = features
        .public_catalog
        .or(previous_bool("publicCatalog"))
        .unwrap_or(true);
    let mut stored = Map::new();
    let mut put = |key: &str, value: Value| {
        if !value.is_null() {
            stored.insert(key.to_owned(), value);
        }
    };
    if let Some(settings) = features.purchase_proofs {
        if !matches!(
            settings.mode.as_str(),
            "off" | "request" | "suggest" | "all"
        ) || settings.minimum.is_some_and(|n| !n.is_finite() || n < 0.)
            || settings.categories.len() > 500
        {
            return Err(invalid("purchaseProofs"));
        }
        if settings.mode != "off" {
            put("purchaseProofs", json!(settings));
        }
    } else if let Some(old) = previous.and_then(|v| v.get("purchaseProofs")) {
        put("purchaseProofs", old.clone());
    }
    put("discounts", json!(discounts));
    put(
        "discountStartsAt",
        json!(if discounts {
            features.discount_starts_at
        } else {
            None
        }),
    );
    put("maxDiscountPercent", json!(max.map(f64::round)));
    put(
        "priceOffers",
        json!(public_catalog && features.price_offers.unwrap_or(false)),
    );
    put(
        "minimumPrice",
        json!(features.minimum_price.unwrap_or(false)),
    );
    put(
        "questions",
        json!(public_catalog && features.questions.unwrap_or(false)),
    );
    put(
        "questionsDuringEventOnly",
        json!(
            features
                .questions_during_event_only
                .or(previous_bool("questionsDuringEventOnly"))
                .unwrap_or(false)
        ),
    );
    put(
        "photosOptional",
        json!(features.photos_optional.unwrap_or(false)),
    );
    put("publicCatalog", json!(public_catalog));
    put(
        "requiredFields",
        if required_fields.is_empty() {
            Value::Null
        } else {
            json!(required_fields)
        },
    );
    put(
        "maxItemsPerSeller",
        json!(sanitize_item_limit(features.max_items_per_seller)?),
    );
    put(
        "maxItemsTotal",
        json!(sanitize_item_limit(
            features
                .max_items_total
                .unwrap_or_else(|| previous_number("maxItemsTotal"))
        )?),
    );
    put(
        "maxItemsPerCategory",
        match features.max_items_per_category {
            Some(limits) => category_limits::sanitize(limits)?,
            None => previous
                .and_then(|p| p.get("maxItemsPerCategory"))
                .cloned()
                .unwrap_or_default(),
        },
    );
    put(
        "labelFormat",
        json!(
            features
                .label_format
                .unwrap_or_else(|| "standard".to_owned())
        ),
    );
    put(
        "priceOnLabel",
        json!(features.price_on_label.unwrap_or(false)),
    );
    put(
        "labelMark",
        json!(
            features
                .label_mark
                .or_else(|| previous
                    .and_then(|p| p.get("labelMark"))
                    .and_then(Value::as_str)
                    .map(str::to_owned))
                .unwrap_or_else(|| "universal".to_owned())
        ),
    );
    put(
        "minCommission",
        json!(sanitize_min_commission(
            features
                .min_commission
                .unwrap_or_else(|| previous_number("minCommission"))
        )?),
    );
    put(
        "intakeFee",
        json!(sanitize_intake_fee(features.intake_fee)?),
    );
    let previous_mode = || {
        let stored = previous?.get("intakeFeeMode")?;
        serde_json::from_value::<IntakeFeeMode>(stored.clone()).ok()
    };
    let intake_fee_mode = features
        .intake_fee_mode
        .or_else(previous_mode)
        .unwrap_or_default();
    if intake_fee_mode != IntakeFeeMode::Accepted {
        put("intakeFeeMode", json!(intake_fee_mode));
    }
    put(
        "payoutRounding",
        match features.payout_rounding {
            Some(Some(rounding)) if rounding.checked().is_none() => {
                return Err(invalid("payoutRounding"));
            }
            Some(rounding) => json!(rounding),
            None => previous
                .and_then(|p| p.get("payoutRounding"))
                .cloned()
                .unwrap_or(Value::Null),
        },
    );
    put(
        "maxFeesPerSeller",
        json!(sanitize_fee_cap(
            features
                .max_fees_per_seller
                .unwrap_or_else(|| previous_number("maxFeesPerSeller"))
        )?),
    );
    put(
        "privateSellersOnly",
        json!(
            features
                .private_sellers_only
                .or(previous_bool("privateSellersOnly"))
                .unwrap_or(false)
        ),
    );
    put(
        "fixedSellerData",
        json!(
            features
                .fixed_seller_data
                .or(previous_bool("fixedSellerData"))
                .unwrap_or(false)
        ),
    );
    put(
        "cardPayments",
        json!(
            features
                .card_payments
                .or(previous_bool("cardPayments"))
                .unwrap_or(false)
        ),
    );
    put(
        "bankTransfer",
        json!(
            features
                .bank_transfer
                .or(previous_bool("bankTransfer"))
                .unwrap_or(false)
        ),
    );
    let direct_sale = features
        .direct_sale
        .or(previous_bool("directSale"))
        .unwrap_or(false);
    put("directSale", json!(direct_sale));
    let previous_time = |key: &str| previous.and_then(|p| p.get(key)).and_then(Value::as_f64);
    // Reservations need the online list, and a desk that takes the money for the items (#430)
    let reservations = match features.reservations {
        Some(on) => (
            on,
            [
                ("reservationsStartAt", features.reservations_start_at),
                ("reservationsEndAt", features.reservations_end_at),
                (
                    "reservationsPickupUntil",
                    features.reservations_pickup_until,
                ),
            ],
        ),
        None => (
            previous_bool("reservations").unwrap_or(false),
            [
                "reservationsStartAt",
                "reservationsEndAt",
                "reservationsPickupUntil",
            ]
            .map(|key| (key, previous_time(key))),
        ),
    };
    let (on, times) = reservations;
    put("reservations", json!(on && public_catalog && !direct_sale));
    for (key, time) in times {
        if time.is_some_and(|ms| from_ms(ms).is_none()) {
            return Err(invalid(key));
        }
        put(key, json!(time));
    }
    let sent_window = (
        features.registration_starts_at,
        features.registration_ends_at,
    );
    let previous_window = (
        previous_time("registrationStartsAt"),
        previous_time("registrationEndsAt"),
    );
    let (registration_open, (starts, ends)) = match features.registration_open {
        Some(true) => (true, sent_window),
        // Closed: the form hides the window and sends none. The stored one stays, like with
        // the quick switch (`set_registration_open`), so opening again brings the deadline back
        Some(false) if sent_window == (None, None) => (false, previous_window),
        Some(false) => (false, sent_window),
        // An older app sends none of it
        None => (
            previous_bool("registrationOpen").unwrap_or(true),
            previous_window,
        ),
    };
    // Same rules for the items' deadline (#331): closing keeps it, an older app sends none
    let (items_open, items_end) = match features.item_registration_open {
        Some(open) => (
            open,
            features.item_registration_ends_at.or_else(|| {
                (!open)
                    .then(|| previous_time("itemRegistrationEndsAt"))
                    .flatten()
            }),
        ),
        None => (
            previous_bool("itemRegistrationOpen").unwrap_or(true),
            previous_time("itemRegistrationEndsAt"),
        ),
    };
    for (time, key) in [
        (starts, "registrationStartsAt"),
        (ends, "registrationEndsAt"),
        (items_end, "itemRegistrationEndsAt"),
    ] {
        if time.is_some_and(|ms| from_ms(ms).is_none()) {
            return Err(invalid(key));
        }
    }
    if let (Some(starts), Some(ends)) = (starts, ends)
        && ends <= starts
    {
        return Err(AppError::bad_request("event.registrationWindow"));
    }
    put("registrationOpen", json!(registration_open));
    put("registrationStartsAt", json!(starts));
    put("registrationEndsAt", json!(ends));
    put(
        "applications",
        json!(
            features
                .applications
                .or(previous_bool("applications"))
                .unwrap_or(false)
        ),
    );
    // Set on the page of the regulars (`invitationLists.reserveNumbers`), not in the form
    put(
        "sellerNumbersUntil",
        json!(previous_time("sellerNumbersUntil")),
    );
    put("itemRegistrationOpen", json!(items_open));
    put("itemRegistrationEndsAt", json!(items_end));
    let fee_groups = match features.fee_groups {
        Some(groups) => sanitize_fee_groups(groups)?,
        None => previous
            .and_then(|p| p.get("feeGroups"))
            .cloned()
            .unwrap_or(Value::Null),
    };
    let volunteer_plan = features
        .volunteer_plan
        .or(previous_bool("volunteerPlan"))
        .unwrap_or(false);
    let by_shifts = fee_groups
        .as_array()
        .is_some_and(|groups| groups.iter().any(|g| g["assignment"] == "shifts"));
    if by_shifts && !volunteer_plan {
        return Err(AppError::bad_request("event.shiftFeesNeedPlan"));
    }
    put("feeGroups", fee_groups);
    put("volunteerPlan", json!(volunteer_plan));
    put(
        "printHelp",
        json!(
            features
                .print_help
                .or(previous_bool("printHelp"))
                .unwrap_or(false)
        ),
    );
    put(
        "timeSlots",
        json!(
            features
                .time_slots
                .or(previous_bool("timeSlots"))
                .unwrap_or(false)
        ),
    );
    put(
        "extraDates",
        match features.extra_dates {
            Some(dates) => sanitize_extra_dates(dates)?,
            None => previous
                .and_then(|p| p.get("extraDates"))
                .cloned()
                .unwrap_or(Value::Null),
        },
    );
    let donations = features
        .donations
        .or(previous_bool("donations"))
        .unwrap_or(false);
    let purpose = match features.donation_purpose {
        Some(purpose) => purpose.trim().to_owned(),
        None => previous
            .and_then(|p| p.get("donationPurpose"))
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned(),
    };
    if purpose.chars().count() > MAX_DONATION_PURPOSE {
        return Err(invalid("donationPurpose"));
    }
    // Sellers decide by what becomes of their items
    if donations && purpose.is_empty() {
        return Err(AppError::bad_request("donation.purposeMissing"));
    }
    put("donations", json!(donations));
    if !purpose.is_empty() {
        put("donationPurpose", json!(purpose));
    }
    let previous_postal = |key: &str| previous.and_then(|p| p.get(key)).cloned();
    let postal_codes = match features.allowed_postal_codes {
        Some(region) => sanitize_postal_region(region.unwrap_or_default())?,
        None => previous_postal("allowedPostalCodes")
            .and_then(|value| serde_json::from_value(value).ok())
            .unwrap_or_default(),
    };
    if !postal_codes.is_empty() {
        put("allowedPostalCodes", json!(postal_codes));
    }
    put(
        "eventType",
        match features.event_type {
            Some(kind) => json!(kind),
            None => previous
                .and_then(|p| p.get("eventType"))
                .cloned()
                .unwrap_or(Value::Null),
        },
    );
    Ok(Value::Object(stored))
}

/// sellerLogisticsValidator
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct LogisticsArgs {
    dropoff_start: Option<f64>,
    dropoff_end: Option<f64>,
    pickup_start: Option<f64>,
    pickup_end: Option<f64>,
    /// Older apps: the text for the reminders, now `welcome_text`
    note: Option<String>,
}

#[derive(Debug)]
struct Logistics {
    dropoff_start: Option<DateTime<Utc>>,
    dropoff_end: Option<DateTime<Utc>>,
    pickup_start: Option<DateTime<Utc>>,
    pickup_end: Option<DateTime<Utc>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AddressArgs {
    street: Option<String>,
    postal_code: Option<String>,
    city: Option<String>,
    country: Option<String>,
}

/// Street, postal code and town of the venue; empty parts are stored as NULL.
struct Address {
    street: Option<String>,
    postal_code: Option<String>,
    city: Option<String>,
    country: Option<String>,
}

fn sanitize_address(args: Option<AddressArgs>) -> AppResult<Address> {
    let part = |value: Option<String>, max: usize| -> AppResult<Option<String>> {
        let value = value.map(|v| v.trim().to_owned()).filter(|v| !v.is_empty());
        if value.as_ref().is_some_and(|v| v.chars().count() > max) {
            return Err(AppError::bad_request("event.addressTooLong"));
        }
        Ok(value)
    };
    let args = args.unwrap_or(AddressArgs {
        street: None,
        postal_code: None,
        city: None,
        country: None,
    });
    let country = part(args.country, 2)?.map(|c| c.to_ascii_uppercase());
    if country.as_deref().is_some_and(|c| !COUNTRIES.contains(&c)) {
        return Err(AppError::bad_request("event.countryUnknown"));
    }
    Ok(Address {
        street: part(args.street, 200)?,
        postal_code: part(args.postal_code, 10)?,
        city: part(args.city, 100)?,
        country,
    })
}

/// Checks the hand-in and pickup times; empty fields are dropped.
fn sanitize_logistics(args: LogisticsArgs) -> AppResult<Logistics> {
    for (label, start, end) in [
        ("Abgabe", args.dropoff_start, args.dropoff_end),
        ("Abholung", args.pickup_start, args.pickup_end),
    ] {
        if end.is_some() && start.is_none() {
            return Err(AppError::coded(
                StatusCode::BAD_REQUEST,
                "event.startMissing",
                &[("label", label)],
            ));
        }
        if let (Some(start), Some(end)) = (start, end)
            && end <= start
        {
            return Err(AppError::coded(
                StatusCode::BAD_REQUEST,
                "event.endBeforeStart",
                &[("label", label)],
            ));
        }
    }
    let time = |ms: Option<f64>| ms.and_then(from_ms);
    Ok(Logistics {
        dropoff_start: time(args.dropoff_start),
        dropoff_end: time(args.dropoff_end),
        pickup_start: time(args.pickup_start),
        pickup_end: time(args.pickup_end),
    })
}

fn check_registration_start(
    stored: Option<&Value>,
    start: DateTime<Utc>,
    end: DateTime<Utc>,
    dropoff_end: Option<DateTime<Utc>>,
) -> AppResult<()> {
    let f = features::resolve(stored);
    let deadline = f
        .item_registration_ends_at
        .or(event_dates::last_end(
            stored,
            DateKind::Dropoff,
            dropoff_end,
        ))
        .unwrap_or(start)
        .min(end);
    if f.registration_open
        && f.item_registration_open
        && f.registration_starts_at
            .is_some_and(|from| from >= deadline)
    {
        return Err(AppError::bad_request("event.registrationAfterItems"));
    }
    Ok(())
}

fn time_arg(ms: f64, field: &str) -> AppResult<DateTime<Utc>> {
    from_ms(ms).ok_or_else(|| invalid(field))
}

/// Fee groups once sellers registered: none may go and none may get dearer, like the fees
/// of the bazaar; while it runs they stay as they are. Name and hint may change. A new
/// group for helpers, by role or by shifts, applies on its own, so it may not ask more of
/// them than the bazaar (`commission` is the bazaar's new one).
fn check_fee_groups_lock(
    old: &features::EventFeatures,
    new: &features::EventFeatures,
    commission: Decimal,
    running: bool,
) -> AppResult<()> {
    let infinite = |value: Option<Decimal>| value.unwrap_or(Decimal::MAX);
    let added_helper_groups = new.fee_groups.iter().filter(|group| {
        matches!(
            group.assignment,
            features::FeeGroupAssignment::Helpers | features::FeeGroupAssignment::Shifts
        ) && !old.fee_groups.iter().any(|old| old.id == group.id)
    });
    for group in added_helper_groups {
        if group.commission > commission
            || group.min_commission.unwrap_or_default() > new.min_commission.unwrap_or_default()
            || group.intake_fee.unwrap_or_default() > new.intake_fee.unwrap_or_default()
            || infinite(group.max_fees_per_seller.or(new.max_fees_per_seller))
                > infinite(new.max_fees_per_seller)
        {
            return Err(AppError::bad_request("event.helperGroupDearer"));
        }
        if group
            .max_items_per_seller
            .or(new.max_items_per_seller)
            .unwrap_or(u32::MAX)
            < new.max_items_per_seller.unwrap_or(u32::MAX)
        {
            return Err(AppError::bad_request("event.limitOnlyHigher"));
        }
    }
    for group in &old.fee_groups {
        let Some(next) = new.fee_groups.iter().find(|next| next.id == group.id) else {
            return Err(AppError::bad_request(if running {
                "event.runningNoFees"
            } else {
                "event.feeGroupsOnlyLower"
            }));
        };
        let fees = |g: &features::FeeGroup, f: &features::EventFeatures| {
            (
                g.commission,
                g.intake_fee.unwrap_or_default(),
                infinite(g.max_fees_per_seller.or(f.max_fees_per_seller)),
                g.min_commission.unwrap_or_default(),
            )
        };
        let (before, after) = (fees(group, old), fees(next, new));
        let items = |g: &features::FeeGroup, f: &features::EventFeatures| {
            g.max_items_per_seller
                .or(f.max_items_per_seller)
                .unwrap_or(u32::MAX)
        };
        if running {
            if before != after
                || group.assignment != next.assignment
                || (group.minimum, group.supplies) != (next.minimum, next.supplies)
            {
                return Err(AppError::bad_request("event.runningNoFees"));
            }
        } else if after.0 > before.0
            || after.1 > before.1
            || after.2 > before.2
            || after.3 > before.3
            || group.assignment != next.assignment
            || group.supplies != next.supplies
            || group.minimum < next.minimum
        {
            return Err(AppError::bad_request("event.feeGroupsOnlyLower"));
        }
        if items(next, new) < items(group, old) {
            return Err(AppError::bad_request("event.limitOnlyHigher"));
        }
    }
    if running && new.fee_groups.len() != old.fee_groups.len() {
        return Err(AppError::bad_request("event.runningNoFees"));
    }
    Ok(())
}

fn money(value: f64, field: &str) -> AppResult<Decimal> {
    Decimal::from_f64(value)
        .map(|v| v.cents())
        .ok_or_else(|| invalid(field))
}

async fn check_lists(ctx: &mut Ctx, services: &[String], visibility: &str) -> AppResult<()> {
    if let Some(service) = super::services::check(ctx.conn(), services).await? {
        return Err(invalid(&format!("services: {service}")));
    }
    if !VISIBILITIES.contains(&visibility) {
        return Err(invalid("visibility"));
    }
    Ok(())
}

/// An event reached by link and code cannot do without the code.
fn check_access_code(visibility: &str, code: Option<&str>) -> AppResult<()> {
    if visibility == "approved" && code.is_none_or(|code| code.trim().is_empty()) {
        return Err(AppError::bad_request("event.accessCodeRequired"));
    }
    Ok(())
}

async fn check_files(ctx: &mut Ctx, files: &[Option<Id>]) -> AppResult<()> {
    for id in files.iter().flatten() {
        storage::ensure_exists(ctx.conn(), id.0).await?;
    }
    Ok(())
}

async fn set_categories(ctx: &mut Ctx, event: Uuid, categories: &[Id]) -> AppResult<()> {
    sql_exec!(
        ctx.conn(),
        "DELETE FROM event_categories WHERE event_id = $1",
        event
    );
    let mut position = 0i16;
    for category in categories {
        let exists: bool = sql_scalar!(
            fetch_one,
            ctx.conn(),
            "SELECT EXISTS (SELECT 1 FROM categories WHERE id = $1)",
            category.0
        );
        if !exists {
            return Err(invalid("categories"));
        }
        let inserted = sql_exec!(
            ctx.conn(),
            "INSERT INTO event_categories (event_id, position, category_id) VALUES ($1, $2, $3)
             ON CONFLICT DO NOTHING",
            event,
            position,
            category.0
        );
        position += inserted.rows_affected() as i16;
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CreateArgs {
    title: String,
    description: String,
    cover_image: Option<Id>,
    event_map_image: Option<Id>,
    /// Picture of the region (#304), drawn by the app
    region_map_image: Option<Id>,
    location: String,
    address: Option<AddressArgs>,
    start_date: f64,
    end_date: f64,
    contact_info: String,
    categories: Vec<Id>,
    services: Vec<String>,
    visibility: String,
    access_code: Option<String>,
    vendor_limit: Option<f64>,
    commission: f64,
    features: Option<FeaturesArgs>,
    seller_logistics: Option<LogisticsArgs>,
    /// Shown to sellers once they are in (#447)
    welcome_text: Option<String>,
    /// Also in the mails before and after the bazaar
    welcome_in_reminders: Option<bool>,
    /// People of an earlier bazaar to take along
    take_over: Option<TakeOverArgs>,
    /// Published later (#376); absent: at once
    #[serde(default)]
    held_back: bool,
    publish_at: Option<f64>,
    /// Flyer, rules and the like on its page (#444)
    #[serde(default)]
    documents: Vec<DocumentArgs>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct TakeOverArgs {
    event_id: Id,
    /// The helpers with their rights
    team: bool,
    /// The sellers go on the list of invitations, which the organizer sends later
    sellers: bool,
    /// Only these of them (#418); absent: all
    seller_ids: Option<Vec<Id>>,
    /// Until when their numbers wait for them; absent: until the bazaar is over
    numbers_until: Option<f64>,
}

/// Creates an event with the creator as organizer. Public events on the platform wait for
/// approval; in a self-hosted instance only admins create events, without approval.
/// The texts of an event within their limits (text_limits); unchanged ones stay as stored.
fn check_text_lengths(
    title: &str,
    description: &str,
    location: &str,
    contact: &str,
    stored: Option<&docs::Event>,
) -> AppResult<()> {
    use super::text_limits::check;
    check("eventTitle", title, stored.map(|e| e.title.as_str()))?;
    check(
        "eventLocation",
        location,
        stored.map(|e| e.location.as_str()),
    )?;
    check(
        "eventDescription",
        description,
        stored.map(|e| e.description.as_str()),
    )?;
    check(
        "eventContact",
        contact,
        stored.map(|e| e.contact_info.as_str()),
    )
}

async fn create_event(ctx: &mut Ctx, args: CreateArgs) -> AppResult<Uuid> {
    if !flags::get(ctx.conn(), flags::EVENT_CREATION_ENABLED, true).await? {
        return Err(AppError::forbidden("feature.eventCreationDisabled"));
    }
    let user = ctx.require_user()?;
    let single = ctx.state.config.mode == InstanceMode::Single;
    if single && !is_platform_admin(ctx.conn(), Some(user)).await? {
        return Err(AppError::forbidden("auth.adminOnlyEvents"));
    }
    check_text_lengths(
        &args.title,
        &args.description,
        &args.location,
        &args.contact_info,
        None,
    )?;
    check_lists(ctx, &args.services, &args.visibility).await?;
    check_access_code(&args.visibility, args.access_code.as_deref())?;
    check_files(
        ctx,
        &[
            args.cover_image,
            args.event_map_image,
            args.region_map_image,
        ],
    )
    .await?;
    let public = args.visibility == "public" && !single;
    let known = requirable_keys(ctx).await?;
    let mut features = args
        .features
        .map(|f| sanitize_features(f, None, &known))
        .transpose()?;
    if let Some(features) = &mut features {
        let accepted: Vec<Uuid> = args.categories.iter().map(|id| id.0).collect();
        category_limits::keep_accepted(ctx.conn(), features, &accepted).await?;
    }
    let mut logistics = args.seller_logistics;
    let note = logistics.as_mut().and_then(|args| args.note.take());
    let logistics = logistics.map(sanitize_logistics).transpose()?;
    let logistics = logistics.as_ref();
    let start = time_arg(args.start_date, "startDate")?;
    let end = time_arg(args.end_date, "endDate")?;
    check_registration_start(
        features.as_ref(),
        start,
        end,
        logistics.and_then(|l| l.dropoff_end),
    )?;
    super::reservations::check_times(&features::resolve(features.as_ref()), start, end)?;
    let publish_at = publication(args.held_back, args.publish_at, start)?;
    let address = sanitize_address(args.address)?;
    let welcome = sanitize_welcome(args.welcome_text, args.welcome_in_reminders, note, None)?;
    let id: Uuid = sql_scalar!(fetch_one, ctx.conn(), "INSERT INTO events (title, description, cover_image_id, map_image_id, location, start_date,
           end_date, contact_info, services, visibility, is_approved, approval_status, access_code,
           vendor_limit, commission, features, dropoff_start, dropoff_end, pickup_start, pickup_end,
           welcome_in_reminders, organizer_id, street, postal_code, city, country, region_map_image_id,
           held_back, publish_at, welcome_text)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::text[], $10::event_visibility, $11,
           $12::approval_status, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25,
           $26, $27, $28, $29, $30)
         RETURNING id", &args.title, &args.description, args.cover_image.map(|id| id.0), args.event_map_image.map(|id| id.0), &args.location, start, end, &args.contact_info, &args.services, &args.visibility, !public, if public { "pending" } else { "approved" }, &args.access_code, args.vendor_limit.map(|limit| limit as i32), money(args.commission, "commission")?, features.unwrap_or_else(|| json!({})), logistics.and_then(|l| l.dropoff_start), logistics.and_then(|l| l.dropoff_end), logistics.and_then(|l| l.pickup_start), logistics.and_then(|l| l.pickup_end), welcome.in_reminders.unwrap_or(false), user, &address.street, &address.postal_code, &address.city, &address.country, args.region_map_image.map(|id| id.0), args.held_back, publish_at, welcome.text.flatten());
    set_categories(ctx, id, &args.categories).await?;
    event_roles::add_role(ctx, id, user, Role::Organizer).await?;
    documents::set_for_event(ctx, user, id, args.documents, true).await?;
    if let Some(from) = args.take_over {
        let event = load(ctx, id).await?;
        // The team first: who helps again is not invited as a seller as well
        if from.team {
            invitation_lists::take_team(ctx, &event, from.event_id.0, user).await?;
        }
        if from.sellers {
            let only = match from.seller_ids {
                Some(ids) => Chosen::These(ids.into_iter().map(|id| id.0).collect()),
                None => Chosen::All,
            };
            invitation_lists::take_sellers(ctx, &event, from.event_id.0, user, only).await?;
            if keeps_seller_numbers(&event) && from.numbers_until.is_some() {
                invitation_lists::store_numbers_until(ctx, &event, from.numbers_until).await?;
            }
        }
    }
    if public {
        notify_admins_about_pending_event(ctx, id, user).await?;
    }
    touch_event(ctx, id);
    Ok(id)
}

/// The time an event is published at, checked: only one held back has it, ahead of now and
/// before the bazaar begins.
fn publication(
    held_back: bool,
    at: Option<f64>,
    start: DateTime<Utc>,
) -> AppResult<Option<DateTime<Utc>>> {
    let Some(at) = at else { return Ok(None) };
    if !held_back {
        return Err(invalid("publishAt"));
    }
    let at = time_arg(at, "publishAt")?;
    if at <= Utc::now() {
        return Err(AppError::bad_request("event.publishPast"));
    }
    if at >= start {
        return Err(AppError::bad_request("event.publishAfterStart"));
    }
    Ok(Some(at))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PublicationArgs {
    event_id: Id,
    /// false: published now
    held_back: bool,
    /// None while held back: until the organizer publishes it
    publish_at: Option<f64>,
}

/// Publishes a bazaar now, at a time, or takes the time back (organizer only, #376). What
/// others have seen stays published. The approval is a matter of its own: whichever comes
/// last opens the bazaar.
async fn set_publication(ctx: &mut Ctx, args: PublicationArgs) -> AppResult<()> {
    let user = ctx.require_user()?;
    // Asked and changed in one go: its time may come right now
    docs::lock_event(ctx.conn(), args.event_id.0).await?;
    let event = load(ctx, args.event_id.0).await?;
    if !has_role_or_admin(ctx.conn(), event.id, user, Role::Organizer).await? {
        return Err(AppError::forbidden("auth.forbidden"));
    }
    if event.end_date < Utc::now() {
        return Err(AppError::bad_request("event.pastNoEdit"));
    }
    if event.moderation.is_some() {
        return Err(AppError::forbidden("event.blocked"));
    }
    if args.held_back && is_open(&event) {
        return Err(AppError::bad_request("event.alreadyPublished"));
    }
    let publish_at = publication(args.held_back, args.publish_at, event.start_date)?;
    sql_exec!(
        ctx.conn(),
        "UPDATE events SET held_back = $2, publish_at = $3 WHERE id = $1",
        event.id,
        args.held_back,
        publish_at
    );
    if !args.held_back {
        // The invitations waiting for it, at once instead of with the next minute
        invitation_lists::send_due_now(ctx).await?;
    }
    touch_event(ctx, event.id);
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EditArgs {
    id: Id,
    title: String,
    description: String,
    cover_image: Option<Id>,
    event_map_image: Option<Id>,
    /// Picture of the region (#304), drawn by the app
    region_map_image: Option<Id>,
    location: String,
    /// Absent (older apps): the stored address stays
    address: Option<AddressArgs>,
    start_date: f64,
    end_date: f64,
    categories: Vec<Id>,
    contact_info: String,
    commission: f64,
    services: Vec<String>,
    visibility: String,
    access_code: Option<String>,
    vendor_limit: Option<f64>,
    clear_vendor_limit: Option<bool>,
    clear_cover_image: Option<bool>,
    clear_event_map_image: Option<bool>,
    clear_region_map_image: Option<bool>,
    features: Option<FeaturesArgs>,
    seller_logistics: Option<LogisticsArgs>,
    /// Absent (unchanged, older apps): the documents of the page stay
    documents: Option<Vec<DocumentArgs>>,
    /// Empty removes it; absent (older apps): the stored one stays
    welcome_text: Option<String>,
    welcome_in_reminders: Option<bool>,
}

/// Edits an event (organizer only). A running event keeps its dates, commission and
/// visibility; once sellers registered, fees only go down and the item limit only up.
/// The platform admin may change everything, also of events that are over, e.g. to
/// correct a mistake.
async fn edit_event(ctx: &mut Ctx, args: EditArgs) -> AppResult<()> {
    let user = ctx.require_user()?;
    let event = load(ctx, args.id.0).await?;
    let now = Utc::now();
    let admin = is_platform_admin(ctx.conn(), Some(user)).await?;
    if event.end_date < now && !admin {
        return Err(AppError::bad_request("event.pastNoEdit"));
    }
    if !has_role_or_admin(ctx.conn(), event.id, user, Role::Organizer).await? {
        return Err(AppError::forbidden("auth.forbidden"));
    }
    let clear_vendor_limit = args.clear_vendor_limit == Some(true);
    check_text_lengths(
        &args.title,
        &args.description,
        &args.location,
        &args.contact_info,
        Some(&event),
    )?;
    check_lists(ctx, &args.services, &args.visibility).await?;
    // Without a code in the arguments the stored one stays
    let event_code = args.access_code.as_deref().or(event.access_code.as_deref());
    check_access_code(&args.visibility, event_code)?;
    check_files(
        ctx,
        &[
            args.cover_image,
            args.event_map_image,
            args.region_map_image,
        ],
    )
    .await?;
    let mut start = time_arg(args.start_date, "startDate")?;
    let mut end = time_arg(args.end_date, "endDate")?;
    let commission = money(args.commission, "commission")?;
    let running = !admin && event.start_date <= now && now <= event.end_date;
    if running {
        // datetime-local inputs drop seconds, so an unchanged date may differ slightly
        let changed =
            |a: DateTime<Utc>, b: DateTime<Utc>| (a - b).num_milliseconds().abs() >= 60_000;
        if changed(start, event.start_date) || changed(end, event.end_date) {
            return Err(AppError::bad_request("event.runningNoDate"));
        }
        if args.visibility != event.visibility {
            return Err(AppError::bad_request("event.runningNoVisibility"));
        }
        start = event.start_date;
        end = event.end_date;
    }
    if !is_published(&event) && event.publish_at.is_some_and(|at| at >= start) {
        return Err(AppError::bad_request("event.publishAfterStart"));
    }
    let known = requirable_keys(ctx).await?;
    let mut features = match args.features {
        Some(features) => sanitize_features(features, event.features.as_ref(), &known)?,
        None => event.features.clone().unwrap_or_else(|| json!({})),
    };
    let accepted: Vec<Uuid> = args.categories.iter().map(|id| id.0).collect();
    category_limits::keep_accepted(ctx.conn(), &mut features, &accepted).await?;
    super::reservations::move_times(&mut features, &event, start);
    let resolved = features::resolve(Some(&features));
    if !resolved.volunteer_plan {
        super::volunteers::assert_unused(ctx, event.id).await?;
    }
    if !resolved.time_slots {
        super::slots::assert_unused(ctx, event.id).await?;
    }
    if !resolved.reservations {
        super::reservations::assert_unused(ctx, event.id).await?;
    }
    // A sale is booked the way the event was set when it was made. Switching afterwards
    // would leave one cash summary with both kinds, and desks selling the old way
    let direct = |features: Option<&Value>| {
        features
            .and_then(|f| f.get("directSale"))
            .and_then(Value::as_bool)
            .unwrap_or(false)
    };
    if !admin && direct(Some(&features)) != direct(event.features.as_ref()) {
        let sold: bool = sql_scalar!(
            fetch_one,
            ctx.conn(),
            "SELECT EXISTS (SELECT 1 FROM purchases WHERE event_id = $1)",
            event.id
        );
        if sold {
            return Err(AppError::bad_request("event.directSaleLocked"));
        }
    }
    if !admin && fees_locked(ctx, &event).await? {
        let fee = |features: Option<&Value>, key: &str| {
            features
                .and_then(|f| f.get(key))
                .and_then(Value::as_f64)
                .unwrap_or(0.0)
        };
        let before_after =
            |key: &str| (fee(event.features.as_ref(), key), fee(Some(&features), key));
        let (old_fee, new_fee) = before_after("intakeFee");
        let (old_least, new_least) = before_after("minCommission");
        // No cap is the highest one
        let cap = |features: Option<&Value>| {
            features
                .and_then(|f| f.get("maxFeesPerSeller"))
                .and_then(Value::as_f64)
                .unwrap_or(f64::INFINITY)
        };
        let (old_cap, new_cap) = (cap(event.features.as_ref()), cap(Some(&features)));
        if running {
            if commission != event.commission
                || new_least != old_least
                || new_fee != old_fee
                || new_cap != old_cap
            {
                return Err(AppError::bad_request("event.runningNoFees"));
            }
        } else if commission > event.commission
            || new_least > old_least
            || new_fee > old_fee
            || new_cap > old_cap
        {
            return Err(AppError::bad_request("event.feesOnlyLower"));
        }
        // From when on and for which items the fee is due is part of it: never more, never
        // earlier than sellers registered for
        let has_fee = |f: &features::EventFeatures| {
            f.intake_fee.is_some() || f.fee_groups.iter().any(|group| group.intake_fee.is_some())
        };
        let before = event.resolved_features();
        if (has_fee(&before) || has_fee(&resolved))
            && before.intake_fee_mode != resolved.intake_fee_mode
        {
            if running {
                return Err(AppError::bad_request("event.runningNoFees"));
            }
            if before.intake_fee_mode == IntakeFeeMode::Sold
                || resolved.intake_fee_mode == IntakeFeeMode::Prepaid
            {
                return Err(AppError::bad_request("event.feesOnlyLower"));
            }
        }
        let limit = |features: Option<&Value>| {
            features
                .and_then(|f| f.get("maxItemsPerSeller"))
                .and_then(Value::as_f64)
                .unwrap_or(f64::INFINITY)
        };
        if limit(Some(&features)) < limit(event.features.as_ref())
            || category_limits::stricter(&event.resolved_features(), &resolved)
        {
            return Err(AppError::bad_request("event.limitOnlyHigher"));
        }
        check_fee_groups_lock(&event.resolved_features(), &resolved, commission, running)?;
    }
    // The admin approves anyway: no request to themselves
    let making_public = !admin
        && event.visibility != "public"
        && args.visibility == "public"
        && ctx.state.config.mode != InstanceMode::Single;
    let mut logistics = args.seller_logistics;
    let note = logistics.as_mut().and_then(|args| args.note.take());
    let logistics = logistics.map(sanitize_logistics).transpose()?;
    let keep_logistics = logistics.is_none();
    let logistics = logistics.as_ref();
    let dropoff_end = match logistics {
        Some(l) => l.dropoff_end,
        None => event.seller_logistics.as_ref().and_then(|l| l.dropoff_end),
    };
    check_registration_start(Some(&features), start, end, dropoff_end)?;
    let stored = welcome_text(ctx.conn(), event.id).await?;
    let welcome = sanitize_welcome(
        args.welcome_text,
        args.welcome_in_reminders,
        note,
        stored.as_deref(),
    )?;
    super::reservations::check_times(&resolved, start, end)?;
    let keep_address = args.address.is_none();
    let address = sanitize_address(args.address)?;
    sqlx::query(
        "UPDATE events SET title = $2, description = $3,
           cover_image_id = CASE WHEN $4 THEN NULL ELSE COALESCE($5, cover_image_id) END,
           map_image_id = CASE WHEN $6 THEN NULL ELSE COALESCE($7, map_image_id) END,
           location = $8, start_date = $9, end_date = $10, contact_info = $11, commission = $12,
           services = $13::text[], visibility = $14::event_visibility,
           access_code = CASE WHEN $15 THEN $16 ELSE access_code END,
           vendor_limit = CASE WHEN $17 THEN $18 ELSE vendor_limit END,
           features = $19,
           dropoff_start = CASE WHEN $20 THEN dropoff_start ELSE $21 END,
           dropoff_end = CASE WHEN $20 THEN dropoff_end ELSE $22 END,
           pickup_start = CASE WHEN $20 THEN pickup_start ELSE $23 END,
           pickup_end = CASE WHEN $20 THEN pickup_end ELSE $24 END,
           welcome_in_reminders = COALESCE($25, welcome_in_reminders),
           is_approved = CASE WHEN $26 THEN false ELSE is_approved END,
           approval_status = CASE WHEN $26 THEN 'pending' ELSE approval_status END,
           street = CASE WHEN $27 THEN street ELSE $28 END,
           postal_code = CASE WHEN $27 THEN postal_code ELSE $29 END,
           city = CASE WHEN $27 THEN city ELSE $30 END,
           country = CASE WHEN $27 THEN country ELSE $31 END,
           region_map_image_id =
             CASE WHEN $32 THEN NULL ELSE COALESCE($33, region_map_image_id) END,
           welcome_text = CASE WHEN $34 THEN $35 ELSE welcome_text END
         WHERE id = $1",
    )
    .bind(event.id)
    .bind(&args.title)
    .bind(&args.description)
    .bind(args.clear_cover_image == Some(true))
    .bind(args.cover_image.map(|id| id.0))
    .bind(args.clear_event_map_image == Some(true))
    .bind(args.event_map_image.map(|id| id.0))
    .bind(&args.location)
    .bind(start)
    .bind(end)
    .bind(&args.contact_info)
    .bind(commission)
    .bind(&args.services)
    .bind(&args.visibility)
    .bind(args.access_code.is_some())
    // A blank code removes it
    .bind(
        args.access_code
            .as_deref()
            .filter(|code| !code.trim().is_empty()),
    )
    .bind(args.vendor_limit.is_some() || clear_vendor_limit)
    .bind(
        args.vendor_limit
            .filter(|_| !clear_vendor_limit)
            .map(|limit| limit as i32),
    )
    .bind(features)
    .bind(keep_logistics)
    .bind(logistics.and_then(|l| l.dropoff_start))
    .bind(logistics.and_then(|l| l.dropoff_end))
    .bind(logistics.and_then(|l| l.pickup_start))
    .bind(logistics.and_then(|l| l.pickup_end))
    .bind(welcome.in_reminders)
    .bind(making_public)
    .bind(keep_address)
    .bind(&address.street)
    .bind(&address.postal_code)
    .bind(&address.city)
    .bind(&address.country)
    .bind(args.clear_region_map_image == Some(true))
    .bind(args.region_map_image.map(|id| id.0))
    .bind(welcome.text.is_some())
    .bind(welcome.text.flatten())
    .execute(ctx.conn())
    .await?;
    let old_mark = event.resolved_features().label_mark;
    if old_mark != resolved.label_mark
        && [&old_mark, &resolved.label_mark].contains(&&"sellerNumber".to_owned())
    {
        super::labels::outdate_labels(ctx, event.id).await?;
    }
    super::volunteers::move_with_event(ctx, event.id, event.start_date, start).await?;
    super::slots::move_with_event(ctx, &event, start).await?;
    super::reservations::tell_moved(ctx, &event).await?;
    super::volunteers::fees_changed(ctx, &event, &resolved).await?;
    set_categories(ctx, event.id, &args.categories).await?;
    if let Some(documents) = args.documents {
        documents::set_for_event(ctx, user, event.id, documents, false).await?;
    }
    if making_public {
        notify_admins_about_pending_event(ctx, event.id, user).await?;
    }
    touch_event(ctx, event.id);
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RegistrationArgs {
    event_id: Id,
    open: bool,
}

/// The quick switch on the sellers page (organizer only). Closing keeps the window, so
/// opening again brings a deadline back. Opening means now: a planned start goes, as
/// does a deadline already passed. Sellers join only while they can announce items, so
/// opening opens the items too.
async fn set_registration_open(ctx: &mut Ctx, args: RegistrationArgs) -> AppResult<()> {
    let now = Utc::now();
    let (event, mut features) = features_to_switch(ctx, args.event_id.0, now).await?;
    features.insert("registrationOpen".to_owned(), json!(args.open));
    if args.open {
        features.remove("registrationStartsAt");
        let passed = features
            .get("registrationEndsAt")
            .and_then(Value::as_f64)
            .and_then(from_ms)
            .is_some_and(|end| end <= now);
        if passed {
            features.remove("registrationEndsAt");
        }
        open_items(&mut features, &event, now);
    }
    save_features(ctx, event.id, features).await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RegistrationStartArgs {
    event_id: Id,
    /// None: open for everyone right away
    starts_at: Option<f64>,
}

/// When the registration opens for everyone, e.g. a week after the regular sellers were
/// invited (organizer only): they join before it with their invitation.
async fn set_registration_start(ctx: &mut Ctx, args: RegistrationStartArgs) -> AppResult<()> {
    let now = Utc::now();
    let (event, mut features) = features_to_switch(ctx, args.event_id.0, now).await?;
    features.insert("registrationOpen".to_owned(), json!(true));
    match args.starts_at {
        Some(at) => {
            time_arg(at, "startsAt")?;
            let ends = features.get("registrationEndsAt").and_then(Value::as_f64);
            if ends.is_some_and(|end| at >= end) {
                return Err(AppError::bad_request("event.registrationWindow"));
            }
            features.insert("registrationStartsAt".to_owned(), json!(at));
        }
        None => {
            features.remove("registrationStartsAt");
        }
    }
    let stored = Value::Object(features);
    check_registration_start(
        Some(&stored),
        event.start_date,
        event.end_date,
        event.seller_logistics.as_ref().and_then(|l| l.dropoff_end),
    )?;
    let Value::Object(features) = stored else {
        unreachable!("built as an object above");
    };
    save_features(ctx, event.id, features).await
}

/// The quick switch on the items page (organizer only, #331). Closing keeps the deadline.
/// Opening means now: a deadline already passed goes, and where the drop-off or the start
/// of the bazaar would close it again, it stays open until the bazaar ends.
async fn set_item_registration_open(ctx: &mut Ctx, args: RegistrationArgs) -> AppResult<()> {
    let now = Utc::now();
    let (event, mut features) = features_to_switch(ctx, args.event_id.0, now).await?;
    if args.open {
        open_items(&mut features, &event, now);
    } else {
        features.insert("itemRegistrationOpen".to_owned(), json!(false));
    }
    save_features(ctx, event.id, features).await
}

/// Sellers can announce items from now on; a deadline still ahead stays.
fn open_items(features: &mut Map<String, Value>, event: &Event, now: DateTime<Utc>) {
    features.insert("itemRegistrationOpen".to_owned(), json!(true));
    if item_registration_closes_at(event) > now {
        return;
    }
    if default_item_deadline(event) > now {
        features.remove("itemRegistrationEndsAt");
    } else {
        features.insert(
            "itemRegistrationEndsAt".to_owned(),
            json!(crate::shape::to_ms(&event.end_date)),
        );
    }
}

/// The stored settings of a bazaar for one of the quick switches: organizer only, and not
/// once it is over.
async fn features_to_switch(
    ctx: &mut Ctx,
    event: Uuid,
    now: DateTime<Utc>,
) -> AppResult<(Event, Map<String, Value>)> {
    let user = ctx.require_user()?;
    let event = load(ctx, event).await?;
    if event.end_date < now {
        return Err(AppError::bad_request("event.pastNoEdit"));
    }
    if !has_role_or_admin(ctx.conn(), event.id, user, Role::Organizer).await? {
        return Err(AppError::forbidden("auth.forbidden"));
    }
    let features = match &event.features {
        Some(Value::Object(features)) => features.clone(),
        _ => Map::new(),
    };
    Ok((event, features))
}

async fn save_features(ctx: &mut Ctx, event: Uuid, features: Map<String, Value>) -> AppResult<()> {
    sql_exec!(
        ctx.conn(),
        "UPDATE events SET features = $2 WHERE id = $1",
        event,
        Value::Object(features)
    );
    touch_event(ctx, event);
    Ok(())
}

/// Deletes an upcoming or running event (organizer only); not when it has sales.
async fn delete_event(ctx: &mut Ctx, args: IdArgs) -> AppResult<()> {
    let user = ctx.require_user()?;
    let event = load(ctx, args.id.0).await?;
    if event.end_date < Utc::now() {
        return Err(AppError::bad_request("event.pastNoDelete"));
    }
    if !has_role_or_admin(ctx.conn(), event.id, user, Role::Organizer).await? {
        return Err(AppError::forbidden("auth.forbidden"));
    }
    let has_sales: bool = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT EXISTS (SELECT 1 FROM purchases WHERE event_id = $1)",
        event.id
    );
    if has_sales {
        return Err(AppError::coded(
            StatusCode::CONFLICT,
            "EVENT_HAS_SALES",
            &[],
        ));
    }
    super::slots::tell_event_deleted(ctx, &event).await?;
    super::reservations::event_deleted(ctx, &event).await?;
    // Items, roles, sellers, messages and offers of the event go with it (foreign keys)
    sql_exec!(ctx.conn(), "DELETE FROM events WHERE id = $1", event.id);
    touch_event(ctx, event.id);
    Ok(())
}

/// Events the current user sells at.
async fn get_my_registered_events(ctx: &mut Ctx, args: ListArgs) -> AppResult<Vec<EventView>> {
    let Some(user) = ctx.user else {
        return Ok(Vec::new());
    };
    ctx.read(Topic::User(user));
    ctx.read(Topic::Events);
    let time = time_condition(args.include_past);
    let events = docs::events_where(
        ctx.conn(),
        &format!("{time} AND e.id IN (SELECT event_id FROM event_roles WHERE user_id = $1 AND role = 'seller')"),
        user,
    )
    .await?;
    let mut result = Vec::new();
    for event in events {
        let show = has_any_role_or_admin(ctx.conn(), event.id, user, &TEAM).await?;
        result.push(view(event, show));
    }
    Ok(result)
}

/// A seller leaves the event: not after it, not when paid out or with items already
/// handed in. Announced items are taken out.
async fn leave_event(ctx: &mut Ctx, args: EventArgs) -> AppResult<()> {
    let user = ctx.require_user()?;
    let event = load(ctx, args.event_id.0).await?;
    if event.end_date < Utc::now() {
        return Err(AppError::bad_request("leave.past"));
    }
    // Excluded: already out. The seller row stays, so the organizer still finds the person
    // in the seller list and can take the exclusion back, with the same number.
    if exclusion(ctx.conn(), event.id, user).await?.is_some() {
        return Err(AppError::bad_request("leave.excluded"));
    }
    let seller = docs::event_seller(ctx.conn(), event.id, user).await?;
    if seller.as_ref().is_some_and(|s| s.payout_received) {
        return Err(AppError::bad_request("leave.paidOut"));
    }
    if has_handed_in(ctx.conn(), event.id, user).await? {
        return Err(AppError::bad_request("leave.itemsHandledIn"));
    }
    // Rejected items stay: leaving and joining again does not announce them anew
    let products: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "DELETE FROM event_products ep USING products p
         WHERE ep.product_id = p.id AND ep.event_id = $1 AND p.vendor_id = $2
           AND ep.status <> 'rejected'
         RETURNING ep.product_id",
        event.id,
        user
    );
    for product in products {
        ctx.touch(Topic::Product(product));
    }
    if let Some(seller) = seller {
        sql_exec!(
            ctx.conn(),
            "DELETE FROM event_sellers WHERE id = $1",
            seller.id
        );
    }
    event_roles::remove_role(ctx, event.id, user, Role::Seller).await?;
    event_applications::place_freed(ctx, &event).await?;
    // Their sign-ups went with the seller row
    event_roles::sync_shift_rights(ctx, event.id, user).await?;
    Ok(())
}

async fn get_my_product_count_for_event(ctx: &mut Ctx, args: EventArgs) -> AppResult<i64> {
    let Some(user) = ctx.user else { return Ok(0) };
    ctx.read(Topic::Event(args.event_id.0));
    ctx.read(Topic::User(user));
    // Like the item limit: a rejected item takes no place
    Ok(sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT count(*) FROM event_products ep JOIN products p ON p.id = ep.product_id
         WHERE ep.event_id = $1 AND p.vendor_id = $2 AND ep.status <> 'rejected'",
        args.event_id.0,
        user
    ))
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SellerToCollect {
    seller_id: Uuid,
    name: String,
    seller_number: Option<i32>,
    amount: Decimal,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FinancialSummary {
    total_gross_revenue: Decimal,
    total_net_revenue: Decimal,
    total_discounts: Decimal,
    total_commission: Decimal,
    /// Sales paid to the seller at the item; the till holds only their commission
    total_direct_sales: Decimal,
    /// Their commission, the part of them in the till
    total_direct_commission: Decimal,
    total_payout_soll: Decimal,
    total_paid_out: Decimal,
    /// Of it by bank transfer: from the organizer's account, not out of the cash box
    total_transferred: Decimal,
    total_pending_payout: Decimal,
    /// Of it to be paid by bank transfer: not needed in the cash box
    total_pending_transfer: Decimal,
    total_intake_fees: Decimal,
    /// Fees above the cap given back to sellers
    total_fee_cap_credits: Decimal,
    /// Fees paid when handing in, and of them those paid in cash
    total_prepaid_fees: Decimal,
    total_prepaid_cash: Decimal,
    /// Added to the payouts in cash (or taken off) to avoid small coins
    total_payout_rounding: Decimal,
    total_fees_collected: Decimal,
    total_fees_to_collect: Decimal,
    sellers_to_collect: Vec<SellerToCollect>,
    cash_in_hand_soll: Decimal,
    /// Paid by card: part of the revenue, but on the organizer's account, not in the cash box
    total_card_revenue: Decimal,
    card_sales_count: i64,
    sales_count: usize,
    /// Sellers with money to settle (#330), and of them those settled; the others do not count
    vendors_paid_count: usize,
    vendors_total_count: usize,
}

/// The cash summary of an event (Kassensturz), for the event team.
async fn get_event_financial_summary(
    ctx: &mut Ctx,
    args: EventArgs,
) -> AppResult<FinancialSummary> {
    let event = args.event_id.0;
    require_permission(ctx, event, Permission::CashSummary).await?;
    ctx.read(Topic::Event(event));
    let purchases = docs::purchases_where(ctx.conn(), "event_id = $1", event).await?;
    let gross: Decimal = purchases.iter().map(sales::list_price).sum();
    let net: Decimal = purchases.iter().map(|p| p.total_amount).sum();
    let commission: Decimal = purchases.iter().map(|p| p.commission_amount).sum();
    let payout_soll: Decimal = purchases.iter().map(|p| p.payout_amount).sum();
    let (card_sales, card): (i64, Decimal) = sqlx::query_as(
        // What the desk took by card: at a direct sale only the commission
        sqlx::AssertSqlSafe(format!(
            "SELECT count(*), COALESCE(sum({}), 0)
             FROM purchases p WHERE event_id = $1 AND payment_method = 'card'",
            docs::TAKEN_SQL
        )),
    )
    .bind(event)
    .fetch_one(ctx.conn())
    .await?;
    let direct: Decimal = purchases
        .iter()
        .filter(|p| p.direct_sale)
        .map(|p| p.total_amount)
        .sum();
    let direct_commission: Decimal = purchases
        .iter()
        .filter(|p| p.direct_sale)
        .map(|p| p.commission_amount)
        .sum();
    let taken: Decimal = purchases.iter().map(docs::Purchase::taken).sum();

    let vendors = load_vendors_with_calculations(ctx, event).await?;
    // A seller whose sales do not cover the intake fee pays in instead of getting paid out
    let owes = |payout: Decimal| payout < Decimal::new(-5, 3);
    let sum = |paid: bool, owing: bool| -> Decimal {
        vendors
            .iter()
            .filter(|v| v.paid == paid && owes(v.payout) == owing)
            .map(|v| v.payout)
            .sum()
    };
    let paid_out = sum(true, false);
    let transferred: Decimal = vendors
        .iter()
        .filter(|v| v.paid_by_transfer)
        .map(|v| v.payout)
        .sum();
    let fees_collected = -sum(true, true);
    let pending = sum(false, false);
    let pending_transfer: Decimal = vendors
        .iter()
        .filter(|v| {
            !v.paid && !owes(v.payout) && v.payout_method == Some(payouts::Method::Transfer)
        })
        .map(|v| v.payout)
        .sum();
    let prepaid_cash = fee_payments::paid_in_cash(ctx.conn(), event).await?;
    let mut to_collect: Vec<SellerToCollect> = vendors
        .iter()
        .filter(|v| !v.paid && owes(v.payout))
        .map(|v| SellerToCollect {
            seller_id: v.user.id,
            name: v
                .user
                .name
                .clone()
                .unwrap_or_else(|| "Verkäufer".to_owned()),
            seller_number: v.seller_number,
            amount: -v.payout,
        })
        .collect();
    to_collect.sort_by_key(|s| s.seller_number.unwrap_or(i32::MAX));
    Ok(FinancialSummary {
        total_gross_revenue: gross,
        total_net_revenue: net,
        total_discounts: gross - net,
        total_commission: commission,
        total_direct_sales: direct,
        total_direct_commission: direct_commission,
        total_payout_soll: payout_soll,
        total_paid_out: paid_out,
        total_transferred: transferred,
        total_pending_payout: pending,
        total_pending_transfer: pending_transfer,
        total_intake_fees: vendors.iter().map(|v| v.intake_fee.total).sum(),
        total_fee_cap_credits: vendors.iter().map(|v| v.fee_cap_credit).sum(),
        total_prepaid_fees: vendors.iter().map(|v| v.prepaid_fee).sum(),
        total_prepaid_cash: prepaid_cash,
        total_payout_rounding: vendors.iter().map(|v| v.payout_rounding).sum(),
        total_fees_collected: fees_collected,
        total_fees_to_collect: to_collect.iter().map(|s| s.amount).sum(),
        sellers_to_collect: to_collect,
        // Payouts are mostly made in cash, so with many card payments this can be negative
        cash_in_hand_soll: taken - card - (paid_out - transferred) + fees_collected + prepaid_cash,
        total_card_revenue: card,
        card_sales_count: card_sales,
        sales_count: purchases.len(),
        vendors_paid_count: vendors.iter().filter(|v| v.has_money && v.paid).count(),
        vendors_total_count: vendors.iter().filter(|v| v.has_money).count(),
    })
}

/// Public events waiting for approval; 0 for everyone but administrators.
async fn count_pending_approvals(ctx: &mut Ctx, _: NoArgs) -> AppResult<i64> {
    let viewer = ctx.user;
    if !is_platform_admin(ctx.conn(), viewer).await? {
        return Ok(0);
    }
    ctx.read(Topic::Events);
    Ok(sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT count(*) FROM events WHERE visibility = 'public' AND approval_status = 'pending'"
    ))
}

/// The events whose publication, start, end, end of the drop-off (the items close then),
/// discount start or registration window of sellers and items (opening or closing) lies in `(from, to]`.
pub async fn events_crossing_time_boundaries(
    conn: &mut sqlx::PgConnection,
    from: DateTime<Utc>,
    to: DateTime<Utc>,
) -> sqlx::Result<Vec<Uuid>> {
    // Times in `features` are kept in milliseconds
    sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT id FROM events,
           LATERAL (SELECT ARRAY(
             SELECT to_timestamp((features->>key)::double precision / 1000)
             FROM unnest(ARRAY['discountStartsAt', 'registrationStartsAt', 'registrationEndsAt',
                               'itemRegistrationEndsAt', 'reservationsStartAt',
                               'reservationsEndAt', 'reservationsPickupUntil']) key
             WHERE jsonb_typeof(features->key) = 'number'
           ) AS times) f
         WHERE (start_date > $1 AND start_date <= $2)
            OR (end_date > $1 AND end_date <= $2)
            OR EXISTS (SELECT 1 FROM (SELECT {}) d(t) WHERE t > $1 AND t <= $2)
            OR (publish_at > $1 AND publish_at <= $2)
            OR EXISTS (SELECT 1 FROM unnest(f.times) t WHERE t > $1 AND t <= $2)",
        event_dates::last_end_sql("events", DateKind::Dropoff)
    )))
    .bind(from)
    .bind(to)
    .fetch_all(conn)
    .await
}

/// Minutely cron (#126): states that change with the time alone (offers and questions
/// open at the start and close at the end, discounts from their start time) reach open
/// pages like a change, through the topics of the event. Also drops cached answers.
pub fn touch_time_boundaries(state: AppState, _: Value) -> BoxFuture<'static, anyhow::Result<()>> {
    async move {
        let now = Utc::now();
        let mut tx = state.db.begin().await?;
        let events =
            events_crossing_time_boundaries(&mut tx, now - TIME_BOUNDARY_WINDOW, now).await?;
        if !events.is_empty() {
            let topics: Vec<Topic> = events
                .into_iter()
                .map(Topic::Event)
                .chain([Topic::Events])
                .collect();
            crate::realtime::touch(&mut tx, &topics).await?;
        }
        tx.commit().await?;
        Ok(())
    }
    .boxed()
}

/// Job: emails all active administrators (except who triggered it) that a public event
/// waits for approval. Nothing if it is no longer pending.
pub fn notify_admins_event_pending(
    state: AppState,
    payload: Value,
) -> BoxFuture<'static, anyhow::Result<()>> {
    async move {
        let event_id: Uuid = serde_json::from_value(payload["eventId"].clone())?;
        let triggered_by: Uuid = serde_json::from_value(payload["triggeredBy"].clone())?;
        let mut conn = state.db.acquire().await?;
        if flags::get(&mut conn, flags::E2E_AUTH_SKIP_EMAIL, false).await? {
            return Ok(());
        }
        let Some(event) = docs::event(&mut conn, event_id).await? else {
            return Ok(());
        };
        if event.visibility != "public" || event.approval_status.as_deref() != Some("pending") {
            return Ok(());
        }
        let organizer = docs::user(&mut conn, event.organizer_id).await?;
        let organizer_name = organizer
            .as_ref()
            .map(|o| {
                let full = o.full_name();
                if full.is_empty() {
                    name_or_contact(o.name.clone(), &event.contact_info)
                        .or_else(|| o.email.clone())
                        .unwrap_or_default()
                } else {
                    full
                }
            })
            .filter(|name| !name.is_empty())
            .unwrap_or_else(|| "Unbekannt".to_owned());
        let mut recipients = Vec::new();
        for admin in active_admins(&mut conn).await? {
            if admin == triggered_by {
                continue;
            }
            if let Some(user) = docs::user(&mut conn, admin).await?
                && user.status.as_deref() != Some("inactive")
                && let Some(email) = user.email
            {
                let locale = user.locale.as_deref().and_then(Locale::parse).unwrap_or_default();
                recipients.push((email, locale));
            }
        }
        drop(conn);
        let brand = mail::Brand::bazarpro(&state.config);
        for (to, locale) in recipients {
            let text = |key: &str, values: &[(&str, &str)]| mail_text(locale, key, values);
            let t = |key: &str, values: &[(&str, &str)]| mail::escape_html(&text(key, values));
            let start = super::berlin_time::format_date(event.start_date, locale);
            let end = super::berlin_time::format_date(event.end_date, locale);
            let date = if start == end { start } else { format!("{start} – {end}") };
            let row = |label: &str, value: &str, bold: bool| {
                format!(
                    r#"<tr><td style="padding: 4px 12px 4px 0; color: #6b7280;">{}</td><td style="padding: 4px 0;{} color: #111827;">{}</td></tr>"#,
                    t(label, &[]),
                    if bold { " font-weight: 600;" } else { "" },
                    mail::escape_html(value)
                )
            };
            let content = format!(
                r#"
            <h1>{}</h1>
            <p>{}</p>
            <table style="margin: 0 auto 8px; text-align: left; border-collapse: collapse;">
              {}
              {}
              {}
            </table>
            <a href="{}/admin/events" class="button">{}</a>
            <p class="expiry">{}</p>
    "#,
                t("pending.heading", &[]),
                t("pending.text", &[("name", &organizer_name)]),
                row("pending.bazaar", &event.title, true),
                row("pending.date", &date, false),
                row("pending.location", &event.location, false),
                state.config.site_url,
                t("pending.button", &[]),
                t("pending.footnote", &[]),
            );
            let mail = mail::Mail {
                to: to.clone(),
                subject: mail_text(locale, "pending.subject", &[("title", &event.title)]),
                html: mail::layout(&content, &brand, locale),
                text: mail::text_layout(
                    &[
                        text("pending.heading", &[]),
                        text("pending.text", &[("name", &organizer_name)]),
                        [
                            ("pending.bazaar", &event.title),
                            ("pending.date", &date),
                            ("pending.location", &event.location),
                        ]
                        .map(|(label, value)| format!("{}: {value}", text(label, &[])))
                        .join("\n"),
                        format!(
                            "{}: {}/admin/events",
                            text("pending.button", &[]),
                            state.config.site_url
                        ),
                        text("pending.footnote", &[]),
                    ],
                    &brand,
                    locale,
                ),
                sender_name: None,
                list_unsubscribe: None,
            };
            // One unreachable admin must not keep the others from being notified
            if let Err(err) = state.mailer.send(mail).await {
                tracing::error!(error = ?err, to, event = %event_id, "could not notify admin about pending event");
            }
        }
        Ok(())
    }
    .boxed()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn known() -> Vec<String> {
        vec!["frameNumber".into(), "size".into()]
    }

    #[test]
    fn features_are_sanitized() {
        let stored = sanitize_features(
            FeaturesArgs {
                discounts: Some(false),
                discount_starts_at: Some(1.0),
                required_fields: Some(Some(vec![
                    "frameNumber".into(),
                    "unknown".into(),
                    "frameNumber".into(),
                ])),
                intake_fee: Some(0.555),
                max_fees_per_seller: Some(Some(19.999)),
                max_items_total: Some(Some(200.0)),
                ..FeaturesArgs::default()
            },
            Some(&json!({ "fixedSellerData": true, "labelMark": "universal" })),
            &known(),
        )
        .unwrap();
        assert_eq!(stored["discounts"], false);
        assert!(stored.get("discountStartsAt").is_none());
        assert_eq!(stored["requiredFields"], json!(["frameNumber"]));
        assert_eq!(stored["intakeFee"], 0.56);
        assert_eq!(stored["maxFeesPerSeller"], 20.0);
        assert_eq!(stored["maxItemsTotal"], 200.0);
        // Not sent by an older client: kept
        assert_eq!(stored["fixedSellerData"], true);
        assert_eq!(stored["labelMark"], "universal");
        assert_eq!(stored["labelFormat"], "standard");
        assert_eq!(stored["publicCatalog"], true);
    }

    #[test]
    fn offers_and_questions_need_the_online_list() {
        let stored = sanitize_features(
            FeaturesArgs {
                public_catalog: Some(false),
                price_offers: Some(true),
                questions: Some(true),
                ..FeaturesArgs::default()
            },
            None,
            &known(),
        )
        .unwrap();
        assert_eq!(stored["publicCatalog"], false);
        assert_eq!(stored["priceOffers"], false);
        assert_eq!(stored["questions"], false);
        // Not sent by an older client: kept
        let kept = sanitize_features(
            FeaturesArgs {
                price_offers: Some(true),
                ..FeaturesArgs::default()
            },
            Some(&stored),
            &known(),
        )
        .unwrap();
        assert_eq!(kept["publicCatalog"], false);
        assert_eq!(kept["priceOffers"], false);
    }

    #[test]
    fn item_limit_and_fee_cap_stay_unless_cleared() {
        let stored = json!({ "maxItemsTotal": 200.0, "maxFeesPerSeller": 20.0,
            "minCommission": 0.5 });
        // An older app does not send them: kept
        let kept = sanitize_features(FeaturesArgs::default(), Some(&stored), &known()).unwrap();
        assert_eq!(kept["maxItemsTotal"], 200.0);
        assert_eq!(kept["maxFeesPerSeller"], 20.0);
        assert_eq!(kept["minCommission"], 0.5);
        // Sent as null: cleared
        let cleared = sanitize_features(
            FeaturesArgs {
                max_items_total: Some(None),
                max_fees_per_seller: Some(None),
                min_commission: Some(None),
                ..FeaturesArgs::default()
            },
            Some(&stored),
            &known(),
        )
        .unwrap();
        assert!(cleared.get("maxItemsTotal").is_none());
        assert!(cleared.get("maxFeesPerSeller").is_none());
        assert!(cleared.get("minCommission").is_none());
        // 0 is none
        let zero = sanitize_features(
            FeaturesArgs {
                min_commission: Some(Some(0.0)),
                ..FeaturesArgs::default()
            },
            Some(&stored),
            &known(),
        )
        .unwrap();
        assert!(zero.get("minCommission").is_none());
    }

    #[test]
    fn event_type_is_known_and_stays_unless_cleared() {
        let sanitize = |event_type, previous: Option<&Value>| {
            sanitize_features(
                FeaturesArgs {
                    event_type,
                    ..FeaturesArgs::default()
                },
                previous,
                &known(),
            )
        };
        let stored = sanitize(Some(Some("bikeExchange".into())), None).unwrap();
        assert_eq!(stored["eventType"], "bikeExchange");
        // Not sent by an older client: kept
        assert_eq!(
            sanitize(None, Some(&stored)).unwrap()["eventType"],
            "bikeExchange"
        );
        assert!(
            sanitize(Some(None), Some(&stored))
                .unwrap()
                .get("eventType")
                .is_none()
        );
        assert!(sanitize(Some(Some("flea".into())), None).is_err());
    }

    #[test]
    fn feature_ranges_are_checked() {
        let err = |features: FeaturesArgs| {
            sanitize_features(features, None, &known())
                .unwrap_err()
                .code()
        };
        assert_eq!(
            err(FeaturesArgs {
                max_discount_percent: Some(80.0),
                ..Default::default()
            }),
            Some("event.maxDiscountRange")
        );
        assert_eq!(
            err(FeaturesArgs {
                max_items_per_seller: Some(1.5),
                ..Default::default()
            }),
            Some("event.itemLimitInvalid")
        );
        assert_eq!(
            err(FeaturesArgs {
                intake_fee: Some(101.0),
                ..Default::default()
            }),
            Some("event.intakeFeeRange")
        );
        assert_eq!(
            err(FeaturesArgs {
                max_items_total: Some(Some(0.0)),
                ..Default::default()
            }),
            Some("event.itemLimitInvalid")
        );
        assert_eq!(
            err(FeaturesArgs {
                max_fees_per_seller: Some(Some(-1.0)),
                ..Default::default()
            }),
            Some("event.feeCapRange")
        );
        assert_eq!(
            err(FeaturesArgs {
                min_commission: Some(Some(101.0)),
                ..Default::default()
            }),
            Some("event.minCommissionRange")
        );
    }

    #[test]
    fn logistics_need_start_before_end() {
        let err = sanitize_logistics(LogisticsArgs {
            dropoff_end: Some(5.0),
            ..Default::default()
        })
        .unwrap_err();
        assert_eq!(err.code(), Some("event.startMissing"));
        let err = sanitize_logistics(LogisticsArgs {
            pickup_start: Some(5.0),
            pickup_end: Some(5.0),
            ..Default::default()
        })
        .unwrap_err();
        assert_eq!(err.code(), Some("event.endBeforeStart"));
    }
}
