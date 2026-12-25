//! The organizer takes a seller out of the bazaar (#252), e.g. after trouble at the last
//! one. The excluded person cannot join again, neither with the access code nor with an
//! invitation, until the organizer takes the exclusion back.
//!
//! What happened at the bazaar stays: handed-in items go back in the normal return, sales
//! and the settlement remain. Sellers with items still announced are refused: the team
//! rejects those first (not handed in), so nobody loses prepared items without a word.
//! Sellers without an account (walk-in) cannot be excluded: the team manages them anyway.

use std::collections::HashMap;

use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use serde_with::skip_serializing_none;
use sqlx::PgConnection;
use uuid::Uuid;

use super::docs;
use super::event_roles::{self, Role};
use super::event_seller::seller_places_taken;
use super::events::{EventView, time_condition, view};
use super::features::registration_unavailable;
use super::notifications::{self, Area, Content, T};
use crate::error::{AppError, AppResult};
use crate::mail::Detail;
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::{Id, ms};

/// Longest reason for an exclusion told to the seller
pub const MAX_REASON_LENGTH: usize = 500;

/// The optional reason for an exclusion: trimmed, empty is none, refused with `code` when
/// longer than MAX_REASON_LENGTH.
fn normalize_reason(reason: Option<String>, code: &'static str) -> AppResult<Option<String>> {
    let reason = reason
        .map(|reason| reason.trim().to_owned())
        .filter(|reason| !reason.is_empty());
    if reason
        .as_ref()
        .is_some_and(|reason| reason.chars().count() > MAX_REASON_LENGTH)
    {
        return Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            code,
            &[("max", &MAX_REASON_LENGTH.to_string())],
        ));
    }
    Ok(reason)
}

pub fn register(registry: &mut Registry) {
    register!(registry, Mutation "eventExclusions.exclude" => exclude);
    register!(registry, Mutation "eventExclusions.readmit" => readmit);
    register!(registry, Query "eventExclusions.getMine" => get_mine);
    register!(registry, Query "eventExclusions.getMyExcludedEvents" => get_my_excluded_events);
}

#[skip_serializing_none]
#[derive(Clone, Debug, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Exclusion {
    #[serde(with = "ms")]
    pub excluded_at: DateTime<Utc>,
    pub reason: Option<String>,
}

pub async fn exclusion(
    conn: &mut PgConnection,
    event: Uuid,
    user: Uuid,
) -> sqlx::Result<Option<Exclusion>> {
    sqlx::query_as(
        "SELECT created_at AS excluded_at, reason FROM event_exclusions
         WHERE event_id = $1 AND user_id = $2",
    )
    .bind(event)
    .bind(user)
    .fetch_optional(conn)
    .await
}

/// The excluded sellers of an event by user, for the seller list of the team.
pub async fn exclusions_of_event(
    conn: &mut PgConnection,
    event: Uuid,
) -> sqlx::Result<HashMap<Uuid, Exclusion>> {
    let rows: Vec<(Uuid, DateTime<Utc>, Option<String>)> = sql_as!(
        fetch_all,
        conn,
        "SELECT user_id, created_at, reason FROM event_exclusions WHERE event_id = $1",
        event
    );
    Ok(rows
        .into_iter()
        .map(|(user, excluded_at, reason)| {
            (
                user,
                Exclusion {
                    excluded_at,
                    reason,
                },
            )
        })
        .collect())
}

/// Refuses whoever the organizer excluded from the event.
pub async fn assert_not_excluded(
    conn: &mut PgConnection,
    event: Uuid,
    user: Uuid,
) -> AppResult<()> {
    if exclusion(conn, event, user).await?.is_some() {
        return Err(AppError::forbidden("join.excluded"));
    }
    Ok(())
}

#[derive(Serialize)]
struct Success {
    success: bool,
}

/// Organizer and administrators only: helpers may reject items, not people.
async fn organizer_event(ctx: &mut Ctx, event: Uuid) -> AppResult<docs::Event> {
    let viewer = ctx.require_user()?;
    if !event_roles::has_role_or_admin(ctx.conn(), event, viewer, Role::Organizer).await? {
        return Err(AppError::forbidden("auth.forbidden"));
    }
    docs::event(ctx.conn(), event)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.event"))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ExcludeArgs {
    event_id: Id,
    user_id: Id,
    reason: Option<String>,
}

async fn exclude(ctx: &mut Ctx, args: ExcludeArgs) -> AppResult<Success> {
    let (event_id, user) = (args.event_id.0, args.user_id.0);
    let event = organizer_event(ctx, event_id).await?;
    if event.end_date < Utc::now() {
        return Err(AppError::bad_request("exclusion.past"));
    }
    if user == event.organizer_id {
        return Err(AppError::bad_request("exclusion.organizer"));
    }
    let seller = docs::user(ctx.conn(), user)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.user"))?;
    if seller.managed_by_event_id.is_some() {
        return Err(AppError::bad_request("exclusion.walkIn"));
    }
    let participates = event_roles::has_role(ctx.conn(), event.id, user, Role::Seller).await?
        || docs::event_seller(ctx.conn(), event.id, user)
            .await?
            .is_some();
    if !participates {
        return Err(AppError::bad_request("seller.notParticipant"));
    }
    let reason = normalize_reason(args.reason, "exclusion.reasonTooLong")?;
    if has_announced(ctx.conn(), event.id, user).await? {
        return Err(AppError::bad_request("exclusion.hasItems"));
    }
    let inserted = sql_exec!(
        ctx.conn(),
        "INSERT INTO event_exclusions (event_id, user_id, excluded_by, reason)
         VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING",
        event.id,
        user,
        ctx.user,
        &reason
    );
    if inserted.rows_affected() == 0 {
        // Excluded before: nothing more to take away, no second mail
        return Ok(Success { success: true });
    }

    event_roles::withdraw_shift_rights(ctx, event.id, user).await?;
    super::slots::free_dropoff(ctx, event.id, user).await?;
    let was_helper = event_roles::has_role(ctx.conn(), event.id, user, Role::Coorganizer).await?;
    if was_helper {
        event_roles::remove_role(ctx, event.id, user, Role::Coorganizer).await?;
        // A helper group no longer applies: their sales are booked anew (#302)
        super::fee_groups::after_role_change(ctx, event.id, user).await?;
        // Their devices may keep the keys of the sellers' ID codes
        super::offline::renew_check_in_keys(ctx, event.id).await?;
    }
    let handed_in = has_handed_in(ctx.conn(), event.id, user).await?;
    // The seller row stays with number and settlement, so the team still finds them. With
    // items handed in the role stays too: the ID code, the bazaar in the seller's list and
    // the return depend on it, and the exclusion alone keeps new items out. It no longer
    // takes a place toward the seller limit (`seller_places_taken`).
    if !handed_in {
        event_roles::remove_role(ctx, event.id, user, Role::Seller).await?;
    }
    // Also with the role kept: the place is free, as the bazaar lists show
    event_roles::touch_seller_places(ctx, event.id).await?;
    let (title, contact, path) = (
        event.title.clone(),
        event.contact_info.clone(),
        format!("/public-events/{}", event.id),
    );
    // "Basare" shows the marker and the bazaar among the seller's own
    notifications::notify_user_at_event(
        ctx,
        user,
        |t: T| {
            let values = [("event", title.as_str())];
            let mut paragraphs = vec![t.t("participation.excluded.text", &values)];
            if let Some(reason) = &reason {
                paragraphs.push(t.t("moderation.reason", &[("reason", reason)]));
            }
            if handed_in {
                paragraphs.push(t.t("participation.excluded.handedIn", &[]));
            }
            Content {
                subject: t.t("participation.excluded.subject", &values),
                heading: t.t("participation.excluded.heading", &[]),
                paragraphs,
                details: contact_detail(t, &contact),
                link: t.link("participation.openEvent", path.clone()),
                ..Content::default()
            }
        },
        Some(Area::Participation),
        Some(event.id),
        None,
        Duration::zero(),
    )
    .await?;
    // A helper also loses the bazaar in "Organisieren"
    if was_helper {
        notifications::add_notice(ctx, user, Area::Events, None).await?;
    }
    ctx.touch(Topic::Event(event.id));
    ctx.touch(Topic::User(user));
    Ok(Success { success: true })
}

/// Whether the seller has items announced at the bazaar, not handed in yet.
pub async fn has_announced(conn: &mut PgConnection, event: Uuid, user: Uuid) -> sqlx::Result<bool> {
    sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM event_products ep JOIN products p ON p.id = ep.product_id
                        WHERE ep.event_id = $1 AND p.vendor_id = $2 AND ep.status = 'announced')",
    )
    .bind(event)
    .bind(user)
    .fetch_one(conn)
    .await
}

/// Whether the seller has items at the bazaar: handed in, sold or returned.
pub async fn has_handed_in(conn: &mut PgConnection, event: Uuid, user: Uuid) -> sqlx::Result<bool> {
    sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT EXISTS (SELECT 1 FROM event_products ep JOIN products p ON p.id = ep.product_id
                        WHERE ep.event_id = $1 AND p.vendor_id = $2 AND ep.status IN {})",
        super::sales::ACCEPTED_STATUSES
    )))
    .bind(event)
    .bind(user)
    .fetch_one(conn)
    .await
}

/// The organizer's contact, for questions about the decision.
fn contact_detail(t: T, contact: &str) -> Vec<Detail> {
    let contact = contact.trim();
    if contact.is_empty() {
        return Vec::new();
    }
    vec![Detail {
        label: t.t("participation.contact", &[]),
        value: contact.to_owned(),
    }]
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ReadmitArgs {
    event_id: Id,
    user_id: Id,
}

/// Takes the exclusion back: before the end the person is a seller again, with the same
/// number, if the bazaar still has a place for them. Items that left the bazaar have to be
/// announced anew. Without a seller row they may join again, if the registration is open.
async fn readmit(ctx: &mut Ctx, args: ReadmitArgs) -> AppResult<Success> {
    let (event_id, user) = (args.event_id.0, args.user_id.0);
    let event = organizer_event(ctx, event_id).await?;
    // Not excluded (any more): nothing to take back, whatever the limit says
    if exclusion(ctx.conn(), event.id, user).await?.is_none() {
        return Ok(Success { success: true });
    }
    let now = Utc::now();
    let running = event.end_date >= now;
    let seller_row = docs::event_seller(ctx.conn(), event.id, user).await?;
    let has_role = event_roles::has_role(ctx.conn(), event.id, user, Role::Seller).await?;
    let returns = running && seller_row.is_some() && !has_role;
    // The exclusion freed the place, also of a seller who kept the role for the return:
    // someone else may have taken it meanwhile
    if running
        && (returns || has_role)
        && let Some(limit) = event.vendor_limit.filter(|limit| *limit > 0)
        && seller_places_taken(ctx.conn(), event.id).await? >= i64::from(limit)
    {
        return Err(AppError::bad_request("exclusion.vendorLimit"));
    }
    let removed = sql_exec!(
        ctx.conn(),
        "DELETE FROM event_exclusions WHERE event_id = $1 AND user_id = $2",
        event.id,
        user
    );
    if removed.rows_affected() == 0 {
        return Ok(Success { success: true });
    }
    // Not seen yet: nothing to point at any more
    sql_exec!(
        ctx.conn(),
        "DELETE FROM unread_notices
         WHERE user_id = $1 AND area = 'participation' AND event_id = $2",
        user,
        event.id
    );
    if returns {
        event_roles::add_role(ctx, event.id, user, Role::Seller).await?;
    }
    if running {
        let text = if seller_row.is_some() {
            "participation.readmitted.text"
        } else if registration_unavailable(&event, now).is_some() {
            // Closed: only an invitation of the organizer lets them in
            "participation.readmitted.joinClosed"
        } else if event.resolved_features().applications {
            "participation.readmitted.apply"
        } else {
            "participation.readmitted.join"
        };
        let (title, path) = (event.title.clone(), format!("/public-events/{}", event.id));
        notifications::notify_user(
            ctx,
            user,
            |t: T| {
                let values = [("event", title.as_str())];
                Content {
                    subject: t.t("participation.readmitted.subject", &values),
                    heading: t.t("participation.readmitted.heading", &[]),
                    paragraphs: vec![t.t(text, &values)],
                    link: t.link("participation.openEvent", path.clone()),
                    ..Content::default()
                }
            },
            // No helper role comes back, so nothing for "Organisieren"
            None,
            Duration::zero(),
        )
        .await?;
    }
    // Also with the role kept all along: the place is taken again
    event_roles::touch_seller_places(ctx, event.id).await?;
    ctx.touch(Topic::Event(event.id));
    ctx.touch(Topic::User(user));
    Ok(Success { success: true })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventArgs {
    event_id: Id,
}

/// Whether the organizer excluded the signed-in user, and why; for the bazaar's page.
async fn get_mine(ctx: &mut Ctx, args: EventArgs) -> AppResult<Option<Exclusion>> {
    let Some(user) = ctx.user else {
        return Ok(None);
    };
    ctx.read(Topic::User(user));
    Ok(exclusion(ctx.conn(), args.event_id.0, user).await?)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ListArgs {
    include_past: Option<bool>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ExcludedEvent {
    event: EventView,
    exclusion: Exclusion,
}

/// The bazaars the organizer excluded the signed-in user from, for "Meine Basare".
async fn get_my_excluded_events(ctx: &mut Ctx, args: ListArgs) -> AppResult<Vec<ExcludedEvent>> {
    let Some(user) = ctx.user else {
        return Ok(Vec::new());
    };
    ctx.read(Topic::User(user));
    ctx.read(Topic::Events);
    let time = time_condition(args.include_past);
    let events = docs::events_where(
        ctx.conn(),
        &format!("{time} AND e.id IN (SELECT event_id FROM event_exclusions WHERE user_id = $1)"),
        user,
    )
    .await?;
    let mut exclusions: HashMap<Uuid, Exclusion> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT event_id, created_at AS excluded_at, reason FROM event_exclusions
         WHERE user_id = $1",
        user
    )
    .into_iter()
    .map(
        |(event, excluded_at, reason): (Uuid, DateTime<Utc>, Option<String>)| {
            (
                event,
                Exclusion {
                    excluded_at,
                    reason,
                },
            )
        },
    )
    .collect();
    Ok(events
        .into_iter()
        .filter_map(|event| {
            let exclusion = exclusions.remove(&event.id)?;
            // No longer on the team: the access code stays hidden
            Some(ExcludedEvent {
                event: view(event, false),
                exclusion,
            })
        })
        .collect())
}
