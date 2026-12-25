//! Messages of an organizer to the sellers and helpers of their bazaar.

use std::collections::{BTreeMap, BTreeSet, HashSet};

use chrono::{DateTime, Duration, Utc};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_with::skip_serializing_none;
use std::sync::LazyLock;
use uuid::Uuid;

use super::docs::{self, Event};
use super::documents::{self, DocumentArgs, DocumentView};
use super::donations::{NOT_HANDED_BACK, RELEASED};
use super::event_roles::{
    self, Permission, Role, TEAM, has_any_role_or_admin, has_role, has_role_or_admin,
};
use super::notifications::{self, Area, Category, Content, T};
use super::retention;
use crate::config::Config;
use crate::error::{AppError, AppResult};
use crate::i18n::Locale;
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::{Id, ms};

/// Per bazaar and 24 hours, so sellers are not flooded
pub const MAX_BROADCASTS_PER_DAY: i64 = 5;
pub const MAX_IMPORTANT_PER_DAY: i64 = 1;
const MAX_SUBJECT: usize = 120;
const MAX_BODY: usize = 5000;
/// Gap between two mails of one broadcast, so the SMTP server does not throttle
const SEND_GAP_MS: i64 = 1000;
static PARAGRAPHS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\n\s*\n").unwrap());

pub fn register(registry: &mut Registry) {
    register!(registry, Query "broadcasts.getBroadcastPreview" => get_broadcast_preview);
    register!(registry, Mutation "broadcasts.sendSellerBroadcast" => send_seller_broadcast);
    register!(registry, Query "broadcasts.getMyUnreadMessages" => get_my_unread_messages);
    register!(registry, Query "broadcasts.listEventBroadcasts" => list_event_broadcasts);
    register!(registry, Query "broadcasts.getMessage" => get_message);
}

#[derive(Deserialize, Serialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "camelCase")]
enum Audience {
    /// Every seller of the event
    All,
    /// Sellers with items taken in at the bazaar
    Accepted,
    /// Sellers with unsold items still to pick up, also those the cron marked as returned
    /// after the bazaar: nobody saw them picked up (#305)
    Pickup,
    /// Sellers who have not announced any item yet (#304), e.g. "Bitte bis Freitag anmelden"
    WithoutItems,
    /// Everybody signed up for a shift or a supply list
    Volunteers,
    /// Who is signed up for the chosen shifts and supply lists, and the cash desk team
    Helpers,
}

impl Audience {
    fn as_str(self) -> &'static str {
        match self {
            Self::All => "all",
            Self::Accepted => "accepted",
            Self::Pickup => "pickup",
            Self::WithoutItems => "withoutItems",
            Self::Volunteers => "volunteers",
            Self::Helpers => "helpers",
        }
    }
}

/// Whom a message goes to, each person once.
#[derive(Default)]
struct Recipients {
    users: Vec<Uuid>,
    /// Helpers without an account, who signed up with their address (`volunteer_guests`)
    guests: Vec<(String, Locale)>,
    /// Sign-ups in the volunteer plan of people nobody can write to
    without_address: usize,
}

impl Recipients {
    fn count(&self) -> usize {
        self.users.len() + self.guests.len()
    }
}

/// Looked up anew when the message goes out: who withdrew or lost a right gets none.
async fn recipients(
    ctx: &mut Ctx,
    event: Uuid,
    audience: Audience,
    chosen: &Chosen,
) -> sqlx::Result<Recipients> {
    match audience {
        Audience::Volunteers => helpers(ctx, event, None, false).await,
        Audience::Helpers => helpers(ctx, event, Some(&chosen.tasks), chosen.checkout_team).await,
        _ => Ok(Recipients {
            users: sellers(ctx, event, audience).await?,
            ..Recipients::default()
        }),
    }
}

#[derive(sqlx::FromRow)]
struct SignedUp {
    user_id: Option<Uuid>,
    email: Option<String>,
    locale: Option<Locale>,
}

/// The people in the volunteer plan, of the given tasks or of all, and the cash desk team.
async fn helpers(
    ctx: &mut Ctx,
    event: Uuid,
    tasks: Option<&[Uuid]>,
    checkout_team: bool,
) -> sqlx::Result<Recipients> {
    let team = if checkout_team {
        event_roles::helpers_with(ctx.conn(), event, Permission::Sale).await?
    } else {
        Vec::new()
    };
    // Those with an account first: a guest with the same address is the same person
    let people: Vec<SignedUp> = sql_as!(
        fetch_all,
        ctx.conn(),
        "WITH people AS (
           SELECT m.user_id, NULL::uuid AS guest_id, NULL::uuid AS entry, m.n
           FROM unnest($3::uuid[]) WITH ORDINALITY AS m(user_id, n)
           UNION ALL
           SELECT v.user_id, v.guest_id, v.id, NULL FROM volunteer_entries v
           WHERE v.event_id = $1 AND ($2::uuid[] IS NULL OR v.task_id = ANY($2))
             AND (v.user_id IS NULL OR EXISTS (SELECT 1 FROM event_roles r
                  WHERE r.event_id = $1 AND r.user_id = v.user_id
                    AND (r.role = 'seller' OR (r.role = 'coorganizer' AND r.appointed))))
             AND NOT EXISTS (SELECT 1 FROM event_exclusions x
                             WHERE x.event_id = $1 AND x.user_id = v.user_id))
         SELECT p.user_id, g.locale,
                COALESCE(g.email, lower(btrim(COALESCE(u.email, u.contact_email)))) AS email
         FROM people p
         LEFT JOIN volunteer_guests g ON g.id = p.guest_id
         LEFT JOIN users u ON u.id = p.user_id AND u.status IS DISTINCT FROM 'deleted'
                                               AND u.status IS DISTINCT FROM 'banned'
         ORDER BY p.user_id IS NULL, p.n, p.entry",
        event,
        tasks,
        team
    );
    let mut found = Recipients::default();
    let mut users = BTreeSet::new();
    let mut addresses = BTreeSet::new();
    for person in people {
        let Some(email) = person.email else {
            found.without_address += 1;
            continue;
        };
        let new_address = addresses.insert(email.clone());
        match person.user_id {
            Some(user) if users.insert(user) => found.users.push(user),
            None if new_address => found
                .guests
                .push((email, person.locale.unwrap_or_default())),
            _ => {}
        }
    }
    Ok(found)
}

async fn sellers(ctx: &mut Ctx, event: Uuid, audience: Audience) -> sqlx::Result<Vec<Uuid>> {
    // What a seller leaves as a donation (#423) nobody has to pick up
    let pickup = format!(
        "EXISTS (SELECT 1 FROM event_products ep JOIN products p ON p.id = ep.product_id
                 WHERE ep.event_id = r.event_id AND p.vendor_id = r.user_id
                   AND {NOT_HANDED_BACK} AND NOT {RELEASED})"
    );
    let items = match audience {
        // Helpers without items of their own are written to as helpers (#479)
        Audience::All | Audience::Volunteers | Audience::Helpers => super::event_seller::SELLS,
        Audience::Accepted => {
            "EXISTS (SELECT 1 FROM event_products ep JOIN products p ON p.id = ep.product_id
                     WHERE ep.event_id = r.event_id AND p.vendor_id = r.user_id
                       AND ep.status NOT IN ('announced', 'rejected'))"
        }
        Audience::Pickup => &pickup,
        Audience::WithoutItems => super::event_seller::WITHOUT_ITEMS,
    };
    sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT r.user_id FROM event_roles r WHERE r.event_id = $1 AND r.role = 'seller' AND {items}
         ORDER BY r.created_at"
    )))
    .bind(event)
    .fetch_all(ctx.conn())
    .await
}

/// Helpers run the cash desk; writing to all sellers stays with the organizer.
async fn require_organizer(ctx: &mut Ctx, event: Uuid) -> AppResult<(Uuid, Event)> {
    let user = ctx.require_user()?;
    if !has_role_or_admin(ctx.conn(), event, user, Role::Organizer).await? {
        return Err(AppError::forbidden("auth.forbidden"));
    }
    let event = docs::event(ctx.conn(), event)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.event"))?;
    Ok((user, event))
}

/// Broadcasts of the event in the last 24 hours: (all, important).
async fn sent_today(ctx: &mut Ctx, event: Uuid) -> sqlx::Result<(i64, i64)> {
    sqlx::query_as(
        "SELECT count(*), count(*) FILTER (WHERE important) FROM event_broadcasts
         WHERE event_id = $1 AND created_at > now() - interval '1 day'",
    )
    .bind(event)
    .fetch_one(ctx.conn())
    .await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PreviewArgs {
    event_id: Id,
    audience: Audience,
    #[serde(default)]
    chosen: Chosen,
}

/// For `Audience::Helpers`: whom the organizer picked
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Chosen {
    #[serde(default)]
    tasks: Vec<Uuid>,
    /// The helpers who may use the cash desk
    #[serde(default)]
    checkout_team: bool,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Preview {
    recipients: usize,
    /// Sign-ups without an address, for messages to helpers
    without_address: Option<usize>,
    /// Of these, sellers and helpers without an account: they get the mail, but cannot open files
    without_account: usize,
    left: i64,
    important_left: i64,
}

/// For the send dialog: how many people get it and what is left of today's limit.
async fn get_broadcast_preview(ctx: &mut Ctx, args: PreviewArgs) -> AppResult<Preview> {
    require_organizer(ctx, args.event_id.0).await?;
    ctx.read(Topic::Event(args.event_id.0));
    let (all, important) = sent_today(ctx, args.event_id.0).await?;
    let found = recipients(ctx, args.event_id.0, args.audience, &args.chosen).await?;
    let to_helpers = matches!(args.audience, Audience::Volunteers | Audience::Helpers);
    let walk_ins = without_account(ctx, &found.users).await?.len();
    Ok(Preview {
        recipients: found.count(),
        without_address: to_helpers.then_some(found.without_address),
        without_account: walk_ins + found.guests.len(),
        left: (MAX_BROADCASTS_PER_DAY - all).max(0),
        important_left: (MAX_IMPORTANT_PER_DAY - important).max(0),
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SendArgs {
    event_id: Id,
    subject: String,
    body: String,
    audience: Audience,
    #[serde(default)]
    chosen: Chosen,
    important: bool,
    /// Uploads; the mail only names them, they open after signing in (#425)
    #[serde(default)]
    attachments: Vec<DocumentArgs>,
}

/// The walk-in sellers among the users, who cannot sign in.
async fn without_account(ctx: &mut Ctx, users: &[Uuid]) -> sqlx::Result<HashSet<Uuid>> {
    let walk_ins: Vec<Uuid> = sqlx::query_scalar(
        "SELECT id FROM users WHERE id = ANY($1) AND managed_by_event_id IS NOT NULL",
    )
    .bind(users)
    .fetch_all(ctx.conn())
    .await?;
    Ok(walk_ins.into_iter().collect())
}

/// The titles of the chosen tasks for the log, each once; refuses those of other bazaars.
async fn chosen_titles(ctx: &mut Ctx, event: Uuid, chosen: &Chosen) -> AppResult<Vec<String>> {
    let rows: Vec<(Uuid, String)> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT id, title FROM volunteer_tasks WHERE event_id = $1 AND id = ANY($2)
         ORDER BY starts, title, id",
        event,
        &chosen.tasks
    );
    let ids: BTreeSet<Uuid> = chosen.tasks.iter().copied().collect();
    if rows.len() != ids.len() {
        return Err(AppError::bad_request("broadcast.taskGone"));
    }
    let mut titles: Vec<String> = Vec::new();
    for (_, title) in rows {
        if !titles.contains(&title) {
            titles.push(title);
        }
    }
    Ok(titles)
}

/// The mail and the list of messages say "Important" themselves; a subject that starts with
/// it would say so twice.
fn without_important(subject: &str) -> &str {
    static MARK: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?i)^((wichtig|important)\s*[:!–-]+\s*)+").unwrap());
    match MARK.find(subject) {
        Some(mark) => &subject[mark.end()..],
        None => subject,
    }
}

/// Emails the organizer's message to the sellers, text only. "Important" messages ignore
/// the sellers' email settings.
async fn send_seller_broadcast(ctx: &mut Ctx, args: SendArgs) -> AppResult<usize> {
    let (user, event) = require_organizer(ctx, args.event_id.0).await?;
    let subject = match args.important {
        true => without_important(args.subject.trim()).to_owned(),
        false => args.subject.trim().to_owned(),
    };
    let body = args.body.trim().to_owned();
    if !(3..=MAX_SUBJECT).contains(&subject.chars().count()) {
        return Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "broadcast.subjectLength",
            &[("max", &MAX_SUBJECT.to_string())],
        ));
    }
    if !(10..=MAX_BODY).contains(&body.chars().count()) {
        return Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "broadcast.bodyLength",
            &[("max", &MAX_BODY.to_string())],
        ));
    }
    let (all, important) = sent_today(ctx, event.id).await?;
    if all >= MAX_BROADCASTS_PER_DAY {
        return Err(AppError::coded(
            axum::http::StatusCode::TOO_MANY_REQUESTS,
            "broadcast.perDay",
            &[("max", &MAX_BROADCASTS_PER_DAY.to_string())],
        ));
    }
    if args.important && important >= MAX_IMPORTANT_PER_DAY {
        return Err(AppError::too_many_requests("broadcast.importantSent"));
    }
    let (titles, checkout_team) = if args.audience == Audience::Helpers {
        let titles = chosen_titles(ctx, event.id, &args.chosen).await?;
        (titles, args.chosen.checkout_team)
    } else {
        (Vec::new(), false)
    };
    let recipients = recipients(ctx, event.id, args.audience, &args.chosen).await?;
    if recipients.count() == 0 {
        return Err(AppError::bad_request("broadcast.noRecipients"));
    }
    let broadcast: Uuid = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "INSERT INTO event_broadcasts
           (event_id, sender_id, subject, body, audience, important, tasks, checkout_team, guest_count)
         VALUES ($1, $2, $3, $4, $5::broadcast_audience, $6, $7, $8, $9) RETURNING id",
        event.id,
        user,
        &subject,
        &body,
        args.audience.as_str(),
        args.important,
        titles,
        checkout_team,
        recipients.guests.len() as i32
    );
    sql_exec!(
        ctx.conn(),
        "INSERT INTO event_broadcast_recipients (broadcast_id, user_id) SELECT $1, unnest($2::uuid[])",
        broadcast,
        &recipients.users
    );
    let files = documents::attach(ctx, user, event.id, broadcast, args.attachments)
        .await?
        .join(", ");
    let no_account = if files.is_empty() {
        HashSet::new()
    } else {
        without_account(ctx, &recipients.users).await?
    };
    ctx.touch(Topic::Event(event.id));

    let paragraphs: Vec<String> = PARAGRAPHS
        .split(&body)
        .map(|p| p.trim().to_owned())
        .collect();
    let (title, path, important) = (
        event.title.clone(),
        format!("/public-events/{}", event.id),
        args.important,
    );
    let mail = |t: T, can_open: bool| {
        let mut all = vec![t.t("broadcast.intro", &[("event", &title)])];
        all.extend(paragraphs.iter().cloned());
        let to_event = t.link("broadcast.link", path.clone());
        let (link, more) = match (files.is_empty(), can_open) {
            (true, _) => (to_event, None),
            (false, true) => {
                all.push(t.t("broadcast.files", &[("files", &files)]));
                let message = format!("/messages/{broadcast}");
                (t.link("broadcast.openFiles", message), to_event)
            }
            (false, false) => {
                all.push(t.t("broadcast.filesNoAccount", &[("files", &files)]));
                (to_event, None)
            }
        };
        Content {
            subject: if important {
                t.t(
                    "broadcast.subjectImportant",
                    &[("subject", &subject), ("event", &title)],
                )
            } else {
                t.t(
                    "broadcast.subject",
                    &[("subject", &subject), ("event", &title)],
                )
            },
            heading: if important {
                t.t("broadcast.headingImportant", &[("subject", &subject)])
            } else {
                subject.clone()
            },
            paragraphs: all,
            link,
            more,
            category: (!important).then_some(Category::Organizer),
            ..Content::default()
        }
    };
    let gap = |index: usize| Duration::milliseconds(index as i64 * SEND_GAP_MS);
    for (index, recipient) in recipients.users.iter().enumerate() {
        add_message_notice(ctx, *recipient, event.id).await?;
        let can_open = !no_account.contains(recipient);
        let content = |t: T| mail(t, can_open);
        notifications::notify_user(ctx, *recipient, content, None, gap(index)).await?;
    }
    // Without an account there is no page to open and no setting to switch off
    let guest_mail = |t: T| Content {
        link: None,
        more: None,
        category: None,
        footnote: Some(t.t("broadcast.guest", &[("event", &title)])),
        ..mail(t, false)
    };
    for (index, (email, locale)) in recipients.guests.iter().enumerate() {
        let delay = gap(recipients.users.len() + index);
        notifications::notify_address_later(ctx, email.clone(), *locale, guest_mail, delay).await?;
    }
    Ok(recipients.count())
}

/// Red marker on "Events" and the bazaar card, also for sellers who switched the emails
/// off. Walk-in sellers cannot log in and get none.
async fn add_message_notice(ctx: &mut Ctx, user: Uuid, event: Uuid) -> AppResult<()> {
    let can_see: Option<bool> = sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT managed_by_event_id IS NULL AND status IS DISTINCT FROM 'deleted'
                AND status IS DISTINCT FROM 'banned'
         FROM users WHERE id = $1",
        user
    );
    if can_see == Some(true) {
        notifications::add_notice(ctx, user, Area::Messages, Some(event)).await?;
    }
    Ok(())
}

#[derive(Serialize)]
struct Unread {
    count: i64,
    /// Time of the oldest unread message; everything from then on is new
    #[serde(with = "ms")]
    since: DateTime<Utc>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NoArgs {}

/// Unread organizer messages of the current user per bazaar, for the bazaar cards.
async fn get_my_unread_messages(ctx: &mut Ctx, _: NoArgs) -> AppResult<BTreeMap<Uuid, Unread>> {
    let Some(user) = ctx.user else {
        return Ok(BTreeMap::new());
    };
    ctx.read(Topic::User(user));
    let rows: Vec<(Uuid, i64, DateTime<Utc>)> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT event_id, count(*), min(created_at) FROM unread_notices
         WHERE user_id = $1 AND area = 'messages' AND event_id IS NOT NULL GROUP BY event_id",
        user
    );
    Ok(rows
        .into_iter()
        .map(|(event, count, since)| (event, Unread { count, since }))
        .collect())
}

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct BroadcastView {
    #[serde(rename = "_id")]
    id: Uuid,
    subject: String,
    body: String,
    important: bool,
    #[serde(with = "ms")]
    created_at: DateTime<Utc>,
    /// Only for the organizer team
    audience: Option<String>,
    /// Only for the organizer team: the chosen shifts and supply lists
    tasks: Option<Vec<String>>,
    checkout_team: Option<bool>,
    recipient_count: Option<i64>,
    #[sqlx(skip)]
    #[serde(skip_serializing_if = "Vec::is_empty")]
    attachments: Vec<DocumentView>,
}

async fn with_attachments(
    ctx: &mut Ctx,
    mut messages: Vec<BroadcastView>,
) -> AppResult<Vec<BroadcastView>> {
    let ids: Vec<Uuid> = messages.iter().map(|message| message.id).collect();
    let mut attachments = documents::of_broadcasts(ctx.conn(), &ids).await?;
    for message in &mut messages {
        message.attachments = attachments.remove(&message.id).unwrap_or_default();
    }
    Ok(messages)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventArgs {
    event_id: Id,
}

/// The bazaar's messages, newest first: the team sees all with audience and recipient
/// count, a seller only the ones sent to them.
async fn list_event_broadcasts(ctx: &mut Ctx, args: EventArgs) -> AppResult<Vec<BroadcastView>> {
    let Some(user) = ctx.user else {
        return Ok(Vec::new());
    };
    let event = args.event_id.0;
    ctx.read(Topic::Event(event));
    if has_any_role_or_admin(ctx.conn(), event, user, &TEAM).await? {
        let all = sql_as!(fetch_all, ctx.conn(), "SELECT b.id, b.subject, b.body, b.important, b.created_at, b.audience::text AS audience,
                    b.tasks, b.checkout_team,
                    b.guest_count + (SELECT count(*) FROM event_broadcast_recipients r WHERE r.broadcast_id = b.id) AS recipient_count
             FROM event_broadcasts b WHERE b.event_id = $1 ORDER BY b.created_at DESC LIMIT 50", event);
        return with_attachments(ctx, all).await;
    }
    if !has_role(ctx.conn(), event, user, Role::Seller).await? {
        return Ok(Vec::new());
    }
    let own = sql_as!(fetch_all, ctx.conn(), "SELECT * FROM (
           SELECT b.id, b.subject, b.body, b.important, b.created_at, NULL::text AS audience,
                  NULL::text[] AS tasks, NULL::boolean AS checkout_team,
                  NULL::bigint AS recipient_count
           FROM event_broadcasts b WHERE b.event_id = $1 ORDER BY b.created_at DESC LIMIT 50
         ) latest
         WHERE EXISTS (SELECT 1 FROM event_broadcast_recipients r WHERE r.broadcast_id = latest.id AND r.user_id = $2)
         ORDER BY created_at DESC", event, user);
    with_attachments(ctx, own).await
}

/// Whether the user may read a message of the event and open its files: the team, and the
/// sellers it was sent to while they take part and the page is open to them.
pub async fn may_read(
    conn: &mut sqlx::PgConnection,
    config: &Config,
    event: &Event,
    broadcast: Uuid,
    user: Uuid,
) -> sqlx::Result<bool> {
    if has_any_role_or_admin(&mut *conn, event.id, user, &TEAM).await? {
        return Ok(true);
    }
    if event.moderation.is_some() || retention::is_archived(&config.retention, event) {
        return Ok(false);
    }
    Ok(has_role(&mut *conn, event.id, user, Role::Seller).await?
        && sqlx::query_scalar(
            "SELECT EXISTS (SELECT 1 FROM event_broadcast_recipients
                            WHERE broadcast_id = $1 AND user_id = $2)",
        )
        .bind(broadcast)
        .bind(user)
        .fetch_one(conn)
        .await?)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct MessageArgs {
    id: Id,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Message {
    #[serde(flatten)]
    message: BroadcastView,
    event_id: Uuid,
    event_title: String,
}

/// One message with its files, where the mail leads. None for everybody who may not read it.
async fn get_message(ctx: &mut Ctx, args: MessageArgs) -> AppResult<Option<Message>> {
    let Some(user) = ctx.user else {
        return Ok(None);
    };
    ctx.read(Topic::User(user));
    let event: Option<Uuid> = sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT event_id FROM event_broadcasts WHERE id = $1",
        args.id.0
    );
    let Some(event) = event else {
        return Ok(None);
    };
    ctx.read(Topic::Event(event));
    let Some(event) = docs::event(ctx.conn(), event).await? else {
        return Ok(None);
    };
    let config = ctx.state.config.clone();
    if !may_read(ctx.conn(), &config, &event, args.id.0, user).await? {
        return Ok(None);
    }
    let messages = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT id, subject, body, important, created_at, NULL::text AS audience,
                NULL::text[] AS tasks, NULL::boolean AS checkout_team, NULL::bigint AS recipient_count
         FROM event_broadcasts WHERE id = $1",
        args.id.0
    );
    let message = with_attachments(ctx, messages).await?.pop();
    Ok(message.map(|message| Message {
        message,
        event_id: event.id,
        event_title: event.title,
    }))
}
