//! Applications of sellers (#419): at a bazaar with `features.applications` the team chooses
//! who gets a place, instead of whoever is first.
//!
//! An application is no participation. It takes no place, has no number, and its applicant
//! cannot announce items: all of that hangs on the seller role, which only `accepted` adds.
//! Whom the organizer invited is chosen already and joins without applying
//! (`event_seller::join_event`); the registration window, the access code and the region hold
//! for applying as they do for joining.
//!
//! The stored status is what was decided last. Who is a seller is asked of the roles
//! (`STATUS`), so leaving, unregistering and joining by invitation need no second record.

use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use serde_with::skip_serializing_none;
use uuid::Uuid;

use super::docs::{self, Event};
use super::event_exclusions::assert_not_excluded;
use super::event_invitations;
use super::event_roles::{self, Role};
use super::event_seller::{self, Enrollment};
use super::events::{self, EventView};
use super::notifications::{self, Area, Content, T};
use crate::error::{AppError, AppResult};
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::{Id, ms, ms_opt};

/// Longest message of an applicant, and of the team with its decision
pub const MAX_MESSAGE: usize = 1000;
/// Shown to the team at once
const MAX_LIST: i64 = 2000;
/// Mails one applicant gets about "waiting" and "declined": they come with free text and
/// cannot be switched off. Accepting is always possible.
const MAX_ANSWERS: i32 = 5;
/// Decided in one go
const MAX_DECISIONS: usize = 200;
/// Gap between two mails, like the messages to sellers
const MAIL_GAP_MS: i64 = 1000;

/// Where an application (`event_applications a`) stands. Accepted is who sells there, however
/// they got in; accepted and gone again counts as withdrawn, so they may apply anew.
const STATUS: &str = "CASE
     WHEN EXISTS (SELECT 1 FROM event_roles r WHERE r.event_id = a.event_id
                    AND r.user_id = a.user_id AND r.role = 'seller') THEN 'accepted'
     WHEN a.status = 'accepted' THEN 'withdrawn'
     ELSE a.status END";

/// Used by the retention job: once the bazaar is over nobody decides any more.
pub const CLEAN_UP_SQL: &str = "DELETE FROM event_applications a USING events e
     WHERE e.id = a.event_id AND e.end_date < now()";

pub fn register(registry: &mut Registry) {
    register!(registry, Mutation "eventApplications.apply" => apply);
    register!(registry, Mutation "eventApplications.withdraw" => withdraw);
    register!(registry, Query "eventApplications.getMine" => get_mine);
    register!(registry, Query "eventApplications.getMyApplications" => get_my_applications);
    register!(registry, Query "eventApplications.list" => list);
    register!(registry, Mutation "eventApplications.decide" => decide);
}

/// The text without blanks around it, none when empty; refused when too long.
fn message(text: Option<String>) -> AppResult<Option<String>> {
    let text = text
        .map(|text| text.trim().to_owned())
        .filter(|text| !text.is_empty());
    if text
        .as_ref()
        .is_some_and(|text| text.chars().count() > MAX_MESSAGE)
    {
        return Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "application.messageTooLong",
            &[("max", &MAX_MESSAGE.to_string())],
        ));
    }
    Ok(text)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ApplyArgs {
    event_id: Id,
    access_code: Option<String>,
    /// Confirmation to sell as a private person, needed where the event asks for it
    private_seller: Option<bool>,
    fee_group_id: Option<String>,
    /// What they tell the team, e.g. what they want to sell
    message: Option<String>,
}

#[derive(Serialize)]
struct Success {
    success: bool,
}

/// The current user applies for a place; also when all are taken, for the waiting list.
/// Applying again after withdrawing goes to the end of the queue.
async fn apply(ctx: &mut Ctx, args: ApplyArgs) -> AppResult<Success> {
    let user = ctx.require_user()?;
    let event = docs::event(ctx.conn(), args.event_id.0)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.event"))?;
    if event.moderation.is_some() {
        return Err(AppError::forbidden("event.blocked"));
    }
    if event.end_date < Utc::now() {
        return Err(AppError::bad_request("join.past"));
    }
    assert_not_excluded(ctx.conn(), event.id, user).await?;
    if !event.resolved_features().applications {
        return Err(AppError::bad_request("application.notHere"));
    }
    if event_roles::has_role(ctx.conn(), event.id, user, Role::Seller).await? {
        return Err(AppError::bad_request("application.sellsAlready"));
    }
    event_seller::check_public_way(ctx, &event, user, args.access_code.as_deref()).await?;
    let fee_group = args.fee_group_id.as_deref();
    event_seller::check_conditions(ctx, &event, user, args.private_seller, fee_group, true).await?;
    let text = message(args.message)?;
    // Open, waiting or turned down already: that one stands
    let applied = sql_exec!(
        ctx.conn(),
        "INSERT INTO event_applications AS a
           (event_id, user_id, message, fee_group_id, private_seller)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (event_id, user_id) DO UPDATE
           SET status = 'open', message = $3, fee_group_id = $4, private_seller = $5,
               answer = NULL, applied_at = now(), decided_at = NULL, decided_by = NULL
           WHERE a.status IN ('withdrawn', 'accepted')",
        event.id,
        user,
        &text,
        fee_group,
        args.private_seller == Some(true)
    );
    if applied.rows_affected() == 0 {
        return Err(AppError::bad_request("application.already"));
    }
    let content = |t: T| received(&event, t);
    notifications::notify_user(ctx, user, content, None, Duration::zero()).await?;
    touch(ctx, event.id, user);
    Ok(Success { success: true })
}

fn touch(ctx: &mut Ctx, event: Uuid, user: Uuid) {
    ctx.touch(Topic::Event(event));
    ctx.touch(Topic::User(user));
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventArgs {
    event_id: Id,
}

/// The applicant takes it back, as long as they have no place: then they leave the bazaar.
async fn withdraw(ctx: &mut Ctx, args: EventArgs) -> AppResult<Success> {
    let user = ctx.require_user()?;
    let event = args.event_id.0;
    if event_roles::has_role(ctx.conn(), event, user, Role::Seller).await? {
        return Err(AppError::bad_request("application.sellsAlready"));
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE event_applications SET status = 'withdrawn', message = NULL, answer = NULL
         WHERE event_id = $1 AND user_id = $2 AND status IN ('open', 'waiting')",
        event,
        user
    );
    touch(ctx, event, user);
    Ok(Success { success: true })
}

/// Whoever became a seller, by a decision or an invitation, has no open application left.
pub async fn settle(ctx: &mut Ctx, event: Uuid, user: Uuid) -> sqlx::Result<()> {
    sql_exec!(
        ctx.conn(),
        "UPDATE event_applications
         SET status = 'accepted', answer = NULL, decided_at = now(), decided_by = $3
         WHERE event_id = $1 AND user_id = $2",
        event,
        user,
        ctx.user
    );
    Ok(())
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Mine {
    /// None: never applied
    status: Option<String>,
    #[serde(with = "ms_opt")]
    applied_at: Option<DateTime<Utc>>,
    /// What the team wrote with "waiting" or "declined"
    answer: Option<String>,
    /// Invited by the organizer: they join without applying
    invited: bool,
}

/// Where the signed-in user stands at a bazaar.
async fn get_mine(ctx: &mut Ctx, args: EventArgs) -> AppResult<Option<Mine>> {
    let Some(user) = ctx.user else {
        return Ok(None);
    };
    let event = args.event_id.0;
    ctx.read(Topic::User(user));
    ctx.read(Topic::Event(event));
    let row: Option<(String, DateTime<Utc>, Option<String>)> =
        sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT {STATUS}, a.applied_at, a.answer FROM event_applications a
         WHERE a.event_id = $1 AND a.user_id = $2"
        )))
        .bind(event)
        .bind(user)
        .fetch_optional(ctx.conn())
        .await?;
    let (status, applied_at, answer) = match row {
        Some((status, applied_at, answer)) => (Some(status), Some(applied_at), answer),
        None => (None, None, None),
    };
    Ok(Some(Mine {
        status,
        applied_at,
        answer,
        invited: event_invitations::is_invited(ctx, event, user).await?,
    }))
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MyApplication {
    event: EventView,
    status: String,
    #[serde(with = "ms")]
    applied_at: DateTime<Utc>,
    answer: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NoArgs {}

/// The signed-in user's applications without a place so far, for "Meine Basare": open,
/// waiting or turned down, at bazaars still to come.
async fn get_my_applications(ctx: &mut Ctx, _: NoArgs) -> AppResult<Vec<MyApplication>> {
    let Some(user) = ctx.user else {
        return Ok(Vec::new());
    };
    ctx.read(Topic::User(user));
    ctx.read(Topic::Events);
    let rows: Vec<(Uuid, String, DateTime<Utc>, Option<String>)> =
        sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT a.event_id, {STATUS}, a.applied_at, a.answer FROM event_applications a
         JOIN events e ON e.id = a.event_id
         WHERE a.user_id = $1 AND a.status IN ('open', 'waiting', 'declined')
           AND e.end_date >= now() AND e.hidden_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM event_exclusions x
                           WHERE x.event_id = a.event_id AND x.user_id = a.user_id)"
        )))
        .bind(user)
        .fetch_all(ctx.conn())
        .await?;
    let ids: Vec<Uuid> = rows.iter().map(|(event, ..)| *event).collect();
    let events = docs::events_where(ctx.conn(), "e.id = ANY($1)", &ids).await?;
    Ok(events
        .into_iter()
        .filter_map(|event| {
            let (_, status, applied_at, answer) = rows.iter().find(|(id, ..)| *id == event.id)?;
            // Accepted meanwhile, e.g. by an invitation: among the bazaars they sell at
            (status != "accepted").then(|| MyApplication {
                event: events::view(event, false),
                status: status.clone(),
                applied_at: *applied_at,
                answer: answer.clone(),
            })
        })
        .collect())
}

/// Whom the bazaar has as sellers is the organizer's decision, not the helpers', like the
/// invitations and exclusions.
async fn require_organizer(ctx: &mut Ctx, event: Uuid) -> AppResult<Event> {
    let viewer = ctx.require_user()?;
    if !event_roles::has_role_or_admin(ctx.conn(), event, viewer, Role::Organizer).await? {
        return Err(AppError::forbidden("auth.forbidden"));
    }
    docs::event(ctx.conn(), event)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.event"))
}

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct Application {
    #[serde(rename = "_id")]
    id: Uuid,
    user_id: Uuid,
    name: Option<String>,
    email: Option<String>,
    zip_code: Option<String>,
    city: Option<String>,
    status: String,
    message: Option<String>,
    /// Id of the fee group they say they belong to
    fee_group_id: Option<String>,
    #[serde(with = "ms")]
    applied_at: DateTime<Utc>,
    #[serde(with = "ms_opt")]
    decided_at: Option<DateTime<Utc>>,
    /// Earlier bazaars of this organizer they sold at
    earlier: i64,
}

/// All applications of the bazaar in the order they came in, without those taken back.
async fn list(ctx: &mut Ctx, args: EventArgs) -> AppResult<Vec<Application>> {
    let event = require_organizer(ctx, args.event_id.0).await?;
    ctx.read(Topic::Event(event.id));
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT * FROM (
           SELECT a.id, a.user_id,
             COALESCE(NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), ''), u.name) AS name,
             u.email, u.zip_code, u.city, {STATUS} AS status, a.message, a.fee_group_id,
             a.applied_at, a.decided_at,
             (SELECT count(*) FROM event_sellers s JOIN events e ON e.id = s.event_id
              WHERE s.user_id = a.user_id AND e.organizer_id = $2 AND e.end_date < now()) AS earlier
           FROM event_applications a JOIN users u ON u.id = a.user_id
           WHERE a.event_id = $1
             AND COALESCE(u.status, 'active') NOT IN ('deleted', 'banned')
             AND NOT EXISTS (SELECT 1 FROM event_exclusions x
                             WHERE x.event_id = a.event_id AND x.user_id = a.user_id)
         ) t WHERE status <> 'withdrawn' ORDER BY applied_at, id LIMIT $3"
    )))
    .bind(event.id)
    .bind(event.organizer_id)
    .bind(MAX_LIST)
    .fetch_all(ctx.conn())
    .await?)
}

#[derive(Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Decision {
    Accept,
    /// On the waiting list
    Wait,
    Decline,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct DecideArgs {
    event_id: Id,
    application_ids: Vec<Id>,
    decision: Decision,
    /// For who is turned down or put on the waiting list: in the mail and in the app
    message: Option<String>,
}

#[derive(Serialize)]
struct Count {
    count: usize,
}

#[derive(sqlx::FromRow)]
struct ToDecide {
    id: Uuid,
    user_id: Uuid,
    fee_group_id: Option<String>,
    status: String,
    answers: i32,
    private_seller: bool,
}

/// The team decides about one or several applications, all or none, and each applicant is
/// told. The event is locked meanwhile: two people accepting at the same time never give away
/// more places than there are, and nobody is accepted twice.
async fn decide(ctx: &mut Ctx, args: DecideArgs) -> AppResult<Count> {
    let event = require_organizer(ctx, args.event_id.0).await?;
    if event.moderation.is_some() {
        return Err(AppError::forbidden("event.blocked"));
    }
    if event.end_date < Utc::now() {
        return Err(AppError::bad_request("join.past"));
    }
    let mut ids: Vec<Uuid> = args.application_ids.iter().map(|id| id.0).collect();
    ids.sort_unstable();
    ids.dedup();
    if ids.is_empty() || ids.len() > MAX_DECISIONS {
        return Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "application.count",
            &[("max", &MAX_DECISIONS.to_string())],
        ));
    }
    let text = message(args.message)?;
    // First of all: what is read below holds until the end
    let left = event_seller::places_left(ctx, &event).await?;
    let applications: Vec<ToDecide> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT a.id, a.user_id, a.fee_group_id, {STATUS} AS status, a.answers,
                a.private_seller
         FROM event_applications a JOIN users u ON u.id = a.user_id
         WHERE a.event_id = $1 AND a.id = ANY($2) AND COALESCE(u.status, 'active') NOT IN ('deleted', 'banned')
         ORDER BY a.applied_at, a.id FOR UPDATE OF a"
    )))
    .bind(event.id)
    .bind(&ids)
    .fetch_all(ctx.conn())
    .await?;
    // Withdrawn, decided by somebody else, their account gone, or of another bazaar
    let decided = match args.decision {
        Decision::Accept => "accepted",
        Decision::Wait => "waiting",
        Decision::Decline => "declined",
    };
    let stale = |status: &str| ["accepted", "withdrawn", decided].contains(&status);
    if applications.len() != ids.len() || applications.iter().any(|a| stale(&a.status)) {
        return Err(AppError::bad_request("application.changed"));
    }
    if args.decision == Decision::Accept {
        if let Some(left) = left.filter(|left| *left < applications.len() as i64) {
            return Err(AppError::coded(
                axum::http::StatusCode::BAD_REQUEST,
                if left == 0 {
                    "application.full"
                } else {
                    "application.tooMany"
                },
                &[("left", &left.to_string())],
            ));
        }
        for (index, application) in applications.iter().enumerate() {
            let delay = Duration::milliseconds(index as i64 * MAIL_GAP_MS);
            accept(ctx, &event, application, delay).await?;
        }
    } else {
        if applications.iter().any(|a| a.answers >= MAX_ANSWERS) {
            return Err(AppError::coded(
                axum::http::StatusCode::BAD_REQUEST,
                "application.answeredOften",
                &[("max", &MAX_ANSWERS.to_string())],
            ));
        }
        let ids: Vec<Uuid> = applications.iter().map(|a| a.id).collect();
        sql_exec!(
            ctx.conn(),
            "UPDATE event_applications SET status = $2, decided_at = now(), decided_by = $3,
               answers = answers + 1, answer = $4
             WHERE id = ANY($1)",
            ids,
            decided,
            ctx.user,
            &text
        );
        for (index, application) in applications.iter().enumerate() {
            let delay = Duration::milliseconds(index as i64 * MAIL_GAP_MS);
            let content = |t: T| answer(&event, decided, text.as_deref(), t);
            notifications::notify_user_at_event(
                ctx,
                application.user_id,
                content,
                Some(Area::Participation),
                Some(event.id),
                None,
                delay,
            )
            .await?;
            ctx.touch(Topic::User(application.user_id));
        }
    }
    ctx.touch(Topic::Event(event.id));
    Ok(Count {
        count: applications.len(),
    })
}

/// The applicant gets a place: from here on they are a seller like any other.
async fn accept(
    ctx: &mut Ctx,
    event: &Event,
    application: &ToDecide,
    delay: Duration,
) -> AppResult<()> {
    let user = application.user_id;
    assert_not_excluded(ctx.conn(), event.id, user).await?;
    // Their postal code let them apply: it is fixed as for who joins directly. Changed
    // meanwhile to one outside, the team has let them in all the same
    let by_region = match event.resolved_features().postal_codes {
        Some(region) => docs::user(ctx.conn(), user).await?.is_some_and(|user| {
            user.zip_code
                .is_some_and(|zip| region.admits(&zip, user.country.as_deref()))
        }),
        None => false,
    };
    // The group may be gone since
    let fee_group = application
        .fee_group_id
        .as_deref()
        .filter(|id| super::fee_groups::check_choice(event, Some(id)).is_ok());
    // On the list of regulars as well: number and fee group wait for them there
    let reserved = event_invitations::reserved_for(ctx, event.id, user).await?;
    let (_, number) = event_seller::enroll(
        ctx,
        event,
        user,
        Enrollment {
            fee_group,
            by_region,
            private_seller: application.private_seller,
            reserved: reserved.as_ref(),
        },
    )
    .await?;
    if let Some(entry) = reserved {
        event_invitations::redeem(ctx, &entry, user).await?;
    }
    event_seller::confirm(ctx, event, user, number, true, delay).await
}

/// Confirms the application, so nobody wonders whether it arrived. No place yet either.
fn received(event: &Event, t: T) -> Content {
    let values = [("event", event.title.as_str())];
    Content {
        subject: t.t("application.received.subject", &values),
        heading: t.t("application.received.heading", &[]),
        paragraphs: vec![
            t.t("application.received.text", &values),
            t.t("application.received.withdraw", &[]),
        ],
        link: t.link(
            "participation.openEvent",
            format!("/public-events/{}", event.id),
        ),
        ..Content::default()
    }
}

/// The mail when nobody gets a place (yet). It never sounds like a promise.
fn answer(event: &Event, status: &str, message: Option<&str>, t: T) -> Content {
    let values = [("event", event.title.as_str())];
    let key = |part: &str| format!("application.{status}.{part}");
    let mut paragraphs = vec![t.t(&key("text"), &values)];
    if let Some(message) = message {
        paragraphs.push(t.t(
            "participation.unregistered.message",
            &[("message", message)],
        ));
    }
    if status == "waiting" {
        paragraphs.push(t.t("application.waiting.withdraw", &[]));
    }
    Content {
        subject: t.t(&key("subject"), &values),
        heading: t.t(&key("heading"), &[]),
        paragraphs,
        link: t.link(
            "participation.openEvent",
            format!("/public-events/{}", event.id),
        ),
        ..Content::default()
    }
}

/// A seller left: with people on the waiting list the organizer hears of the free place.
pub async fn place_freed(ctx: &mut Ctx, event: &Event) -> AppResult<()> {
    if !event.resolved_features().applications || !event.vendor_limit.is_some_and(|limit| limit > 0)
    {
        return Ok(());
    }
    let waiting: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT count(*) FROM event_applications a WHERE a.event_id = $1 AND {STATUS} = 'waiting'"
    )))
    .bind(event.id)
    .fetch_one(ctx.conn())
    .await?;
    if waiting == 0 {
        return Ok(());
    }
    notifications::notify_user(
        ctx,
        event.organizer_id,
        |t: T| {
            let values = [("event", event.title.as_str())];
            Content {
                subject: t.t("application.freed.subject", &values),
                heading: t.t("application.freed.heading", &[]),
                paragraphs: vec![t.count("application.freed.text", waiting, &values)],
                link: t.link(
                    "application.freed.link",
                    format!("/events/view/{}/applications", event.id),
                ),
                ..Content::default()
            }
        },
        None,
        Duration::zero(),
    )
    .await
}
