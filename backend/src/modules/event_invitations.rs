//! Invitations by mail: the organizer names an address, the person gets a link with the
//! bazaar's details and joins with their own account as seller or helper.
//!
//! The answer never tells whether an address has an account. Only the account with the
//! invited address can use a link, so a forwarded mail does not make someone a helper.

use serde::{Deserialize, Serialize};
use serde_with::skip_serializing_none;
use uuid::Uuid;

use super::berlin_time::format_range;
use super::docs;
use super::event_roles::{self, Role};
use super::events::{EventDetails, details, is_published, name_or_contact};
use super::features::{FeeGroup, keeps_seller_numbers, seller_numbers_wait};
use super::guest_access::{new_token, token_hash};
use super::instance::EMAIL_PATTERN;
use super::notifications::{self, Category, Content, T};
use super::walk_in_sellers::is_walk_in_of;
use crate::auth::users::normalize_email;
use crate::error::{AppError, AppResult};
use crate::i18n::Locale;
use crate::mail::Detail;
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::{Id, ms, ms_opt};

/// Per bazaar and 24 hours, also when taken back again: the mails go to strangers
pub const MAX_INVITATIONS_PER_DAY: i64 = 30;

pub fn register(registry: &mut Registry) {
    register!(registry, Mutation "eventInvitations.send" => send);
    register!(registry, Mutation "eventInvitations.revoke" => revoke);
    register!(registry, Mutation "eventInvitations.decline" => decline);
    register!(registry, Query "eventInvitations.listOpen" => list_open);
    register!(registry, Query "eventInvitations.getByToken" => get_by_token);
    register!(registry, Mutation "eventInvitations.newTokenForE2E" => new_token_for_e2e);
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct E2eArgs {
    event_id: Id,
    email: String,
}

/// The link of a mail is stored nowhere: the tests get a new one instead.
async fn new_token_for_e2e(ctx: &mut Ctx, args: E2eArgs) -> AppResult<String> {
    super::users::require_e2e(ctx).await?;
    let token = new_token();
    sql_exec!(
        ctx.conn(),
        "UPDATE event_invitations SET token_hash = $3
         WHERE event_id = $1 AND email = $2 AND closed_at IS NULL",
        args.event_id.0,
        args.email,
        token_hash(&token)
    );
    Ok(token)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SendArgs {
    event_id: Id,
    email: String,
    helper: bool,
    /// A seller without an account who gets their own with it (`walk_in_sellers::hand_over`)
    walk_in_id: Option<Id>,
}

#[derive(Serialize)]
struct Success {
    success: bool,
}

#[derive(Serialize)]
struct Sent {
    success: bool,
    /// The mail goes out once the bazaar is published
    waits: bool,
}

async fn send(ctx: &mut Ctx, args: SendArgs) -> AppResult<Sent> {
    let event_id = args.event_id.0;
    let viewer = event_roles::require_organizer(ctx, event_id).await?;
    let event = docs::require_event(ctx, event_id).await?;
    if event.moderation.is_some() {
        return Err(AppError::forbidden("event.blocked"));
    }
    if event.end_date < chrono::Utc::now() {
        return Err(AppError::bad_request("join.past"));
    }
    let email = normalize_email(&args.email);
    if !EMAIL_PATTERN.is_match(&email) {
        return Err(AppError::bad_request("invitation.invalidEmail"));
    }
    let walk_in = args.walk_in_id.map(|id| id.0);
    if let Some(walk_in) = walk_in
        && (args.helper || !is_walk_in_of(ctx, event_id, walk_in).await?)
    {
        return Err(AppError::bad_request("invitation.walkInOnly"));
    }
    // The link would never work (`join_event`): the exclusion has to be taken back first
    let excluded: bool = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT EXISTS (SELECT 1 FROM event_exclusions x JOIN users u ON u.id = x.user_id
                        WHERE x.event_id = $1 AND lower(btrim(u.email)) = $2)",
        event_id,
        &email
    );
    if excluded {
        return Err(AppError::bad_request("invitation.excluded"));
    }
    let sent: i64 = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT count(*) FROM event_invitations
         WHERE event_id = $1 AND NOT from_list AND created_at > now() - interval '1 day'",
        event_id
    );
    if sent >= MAX_INVITATIONS_PER_DAY {
        return Err(AppError::too_many_requests("invitation.limit"));
    }

    // On the list of regulars already: that entry holds their number and gets its own mail
    let on_list: bool = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT EXISTS (SELECT 1 FROM event_invitations
                        WHERE event_id = $1 AND email = $2 AND from_list AND closed_at IS NULL)",
        event_id,
        &email
    );
    if on_list && !args.helper && walk_in.is_none() {
        return Err(AppError::bad_request("invitation.onList"));
    }
    // Sellers hear of the bazaar once it is published (#376); helpers prepare it
    let waits = !args.helper && !is_published(&event);
    if waits || walk_in.is_some() {
        let sells: bool = sql_scalar!(
            fetch_one,
            ctx.conn(),
            "SELECT EXISTS (SELECT 1 FROM users u JOIN event_roles r ON r.user_id = u.id
                            WHERE r.event_id = $1 AND r.role = 'seller'
                              AND u.id IS DISTINCT FROM $3
                              AND lower(btrim(COALESCE(u.email, u.contact_email))) = $2)",
            event_id,
            &email,
            walk_in
        );
        if sells {
            return Err(AppError::bad_request("invitation.sellsAlready"));
        }
    }

    sql_exec!(
        ctx.conn(),
        "UPDATE event_invitations SET closed_at = now()
         WHERE event_id = $1 AND (email = $2 OR walk_in_id = $3) AND NOT from_list
           AND closed_at IS NULL",
        event_id,
        &email,
        walk_in
    );
    if waits {
        // No link yet: `invitationLists.sendDue` makes it with the mail
        sql_exec!(
            ctx.conn(),
            "INSERT INTO event_invitations (event_id, email, helper, invited_by, send_at, walk_in_id)
             VALUES ($1, $2, false, $3, now(), $4)",
            event_id,
            &email,
            viewer,
            walk_in
        );
        ctx.touch(Topic::Event(event_id));
        return Ok(Sent {
            success: true,
            waits: true,
        });
    }
    let token = new_token();
    sql_exec!(
        ctx.conn(),
        "INSERT INTO event_invitations (event_id, email, helper, invited_by, token_hash, sent_at,
           walk_in_id)
         VALUES ($1, $2, $3, $4, $5, now(), $6)",
        event_id,
        &email,
        args.helper,
        viewer,
        token_hash(&token),
        walk_in
    );
    ctx.touch(Topic::Event(event_id));

    let inviter = docs::user(ctx.conn(), viewer).await?;
    let inviter_name = name_or_contact(inviter.and_then(|user| user.name), &event.contact_info);
    let locale: Locale = sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT locale FROM users WHERE id = $1",
        viewer
    )
    .flatten()
    .unwrap_or_default();
    let whom = match walk_in {
        Some(_) => Invitee::WalkIn,
        None if args.helper => Invitee::Helper,
        None => Invitee::Seller,
    };
    notifications::notify_address(ctx, email, locale, |t: T| {
        mail(&event, whom, inviter_name.as_deref(), &token, t)
    })
    .await?;
    Ok(Sent {
        success: true,
        waits: false,
    })
}

/// As what a single person is invited.
#[derive(Clone, Copy)]
pub enum Invitee {
    Seller,
    Helper,
    /// Sells here already, without an account
    WalkIn,
}

/// The mail to a single person, now or once the bazaar is published. Without a name to put in
/// front the sentence starts with the person invited (#470).
pub fn mail(
    event: &docs::Event,
    whom: Invitee,
    inviter: Option<&str>,
    token: &str,
    t: T,
) -> Content {
    let values = [
        ("event", event.title.as_str()),
        ("name", inviter.unwrap_or_default()),
    ];
    let mut details = vec![
        Detail {
            label: t.t("reminder.bazaar", &[]),
            value: event.title.clone(),
        },
        Detail {
            label: t.t("invitation.when", &[]),
            value: format_range(event.start_date, Some(event.end_date), t.0),
        },
    ];
    details.extend(notifications::place_detail(event, t));
    let role = match whom {
        Invitee::Seller => "seller",
        Invitee::Helper => "helper",
        Invitee::WalkIn => "walkIn",
    };
    Content {
        subject: t.t("invitation.subject", &values),
        heading: t.t("invitation.heading", &values),
        paragraphs: vec![
            t.t(
                &if inviter.is_some() {
                    format!("invitation.{role}")
                } else {
                    format!("invitation.nameless.{role}")
                },
                &values,
            ),
            t.t("invitation.next", &[]),
        ],
        details,
        link: t.link("invitation.link", format!("/invite/{token}")),
        footnote: Some(t.t("invitation.footnote", &[])),
        ..Content::default()
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RevokeArgs {
    event_id: Id,
    invitation_id: Id,
}

async fn revoke(ctx: &mut Ctx, args: RevokeArgs) -> AppResult<Success> {
    event_roles::require_organizer(ctx, args.event_id.0).await?;
    sql_exec!(
        ctx.conn(),
        "UPDATE event_invitations SET closed_at = now()
         WHERE id = $1 AND event_id = $2 AND closed_at IS NULL",
        args.invitation_id.0,
        args.event_id.0
    );
    ctx.touch(Topic::Event(args.event_id.0));
    Ok(Success { success: true })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventArgs {
    event_id: Id,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OpenInvitation {
    #[serde(rename = "_id")]
    id: Uuid,
    email: String,
    helper: bool,
    /// Written, but the mail goes out once the bazaar is published
    waits: bool,
    #[serde(with = "ms")]
    sent_at: chrono::DateTime<chrono::Utc>,
}

async fn list_open(ctx: &mut Ctx, args: EventArgs) -> AppResult<Vec<OpenInvitation>> {
    event_roles::require_organizer(ctx, args.event_id.0).await?;
    ctx.read(Topic::Event(args.event_id.0));
    let rows: Vec<(Uuid, String, bool, bool, chrono::DateTime<chrono::Utc>)> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT id, email, helper, sent_at IS NULL, created_at FROM event_invitations
         WHERE event_id = $1 AND closed_at IS NULL AND NOT from_list ORDER BY created_at DESC",
        args.event_id.0
    );
    Ok(rows
        .into_iter()
        .map(|(id, email, helper, waits, sent_at)| OpenInvitation {
            id,
            email,
            helper,
            waits,
            sent_at,
        })
        .collect())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct TokenArgs {
    token: String,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct InvitationView {
    /// Whoever holds the link got it at this address
    email: String,
    helper: bool,
    first_name: Option<String>,
    last_name: Option<String>,
    /// Kept for them: they had it at the bazaars before
    seller_number: Option<i32>,
    /// So long it waits; none: until the bazaar is over
    #[serde(with = "ms_opt")]
    seller_number_until: Option<chrono::DateTime<chrono::Utc>>,
    /// The fee group the organizer put them in
    fee_group: Option<String>,
    /// They said no; the link still lets them change their mind
    declined: bool,
    /// The team recorded items for them already: with an account they are theirs
    walk_in: bool,
    event: EventDetails,
}

/// What the invited person sees; the link alone opens it, without an account yet. Also for
/// bazaars that visitors cannot see otherwise. Nothing once used, taken back or over.
async fn get_by_token(ctx: &mut Ctx, args: TokenArgs) -> AppResult<Option<InvitationView>> {
    let row: Option<Invitation> = by_token(ctx, &args.token).await?;
    let Some(invitation) = row else {
        return Ok(None);
    };
    ctx.read(Topic::Event(invitation.event_id));
    let Some(event) = docs::event(ctx.conn(), invitation.event_id).await? else {
        return Ok(None);
    };
    if event.moderation.is_some() || event.end_date < chrono::Utc::now() {
        return Ok(None);
    }
    let fee_group = invitation.group_of(&event).map(|group| group.label);
    // Promised only while it waits for them; free again, they may still get it
    let seller_number = invitation
        .number_at(&event)
        .filter(|_| invitation.declined_at.is_none())
        .filter(|_| seller_numbers_wait(&event, chrono::Utc::now()));
    let seller_number_until = event
        .resolved_features()
        .seller_numbers_until
        .filter(|_| seller_number.is_some());
    Ok(Some(InvitationView {
        email: invitation.email,
        helper: invitation.helper,
        first_name: invitation.first_name,
        last_name: invitation.last_name,
        seller_number,
        seller_number_until,
        fee_group,
        declined: invitation.declined_at.is_some(),
        walk_in: invitation.walk_in_id.is_some(),
        event: details(ctx, event, false).await?,
    }))
}

/// An invitation that is still open.
#[derive(Clone, sqlx::FromRow)]
pub struct Invitation {
    pub id: Uuid,
    pub event_id: Uuid,
    pub email: String,
    pub helper: bool,
    pub first_name: Option<String>,
    pub last_name: Option<String>,
    pub seller_number: Option<i32>,
    pub fee_group_id: Option<String>,
    pub invited_by: Option<Uuid>,
    pub declined_at: Option<chrono::DateTime<chrono::Utc>>,
    pub walk_in_id: Option<Uuid>,
}

const INVITATION_COLUMNS: &str = "id, event_id, email, helper, first_name, last_name,
    seller_number, fee_group_id, invited_by, declined_at, walk_in_id";

impl Invitation {
    /// The number they had, while the labels of the bazaar show it. After declining or once
    /// the deadline has passed somebody else may have it (`seller_numbers::take_released`).
    pub fn number_at(&self, event: &docs::Event) -> Option<i32> {
        self.seller_number.filter(|_| keeps_seller_numbers(event))
    }

    /// The fee group they were put in, while the bazaar still has it.
    pub fn group_of(&self, event: &docs::Event) -> Option<FeeGroup> {
        let id = self.fee_group_id.as_ref()?;
        event
            .resolved_features()
            .fee_groups
            .into_iter()
            .find(|group| &group.id == id)
    }
}

/// The open invitation behind a link, from its first mail or the reminder.
async fn by_token(ctx: &mut Ctx, token: &str) -> sqlx::Result<Option<Invitation>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {INVITATION_COLUMNS} FROM event_invitations
         WHERE (token_hash = $1 OR reminder_token_hash = $1) AND closed_at IS NULL"
    )))
    .bind(token_hash(token))
    .fetch_optional(ctx.conn())
    .await
}

/// The entry on the list of regulars for someone who joins without their link: their number
/// and fee group wait for them all the same, also when they left and come back.
pub async fn reserved_for(
    ctx: &mut Ctx,
    event: Uuid,
    user: Uuid,
) -> sqlx::Result<Option<Invitation>> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {INVITATION_COLUMNS} FROM event_invitations
         WHERE event_id = $1 AND from_list
           AND (joined_by = $2 OR (closed_at IS NULL AND email =
                (SELECT lower(btrim(u.email)) FROM users u WHERE u.id = $2)))
         ORDER BY closed_at NULLS FIRST LIMIT 1"
    )))
    .bind(event)
    .bind(user)
    .fetch_optional(ctx.conn())
    .await
}

/// Whether the organizer invited the account to sell, by the list or alone, and it has not
/// joined since. Without the link their address has to be confirmed: anybody can type one in.
pub async fn is_invited(ctx: &mut Ctx, event: Uuid, user: Uuid) -> sqlx::Result<bool> {
    Ok(sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT EXISTS (SELECT 1 FROM event_invitations i
                        JOIN users u ON lower(btrim(u.email)) = i.email
                        WHERE i.event_id = $1 AND u.id = $2 AND u.email_verified_at IS NOT NULL
                          AND i.closed_at IS NULL AND i.sent_at IS NOT NULL
                          AND NOT i.helper)",
        event,
        user
    ))
}

/// The person says no: their number is free for others, no reminder, and the organizer sees
/// it. The link stays valid, so they can still change their mind.
async fn decline(ctx: &mut Ctx, args: TokenArgs) -> AppResult<Success> {
    let invitation = by_token(ctx, &args.token)
        .await?
        .ok_or_else(|| AppError::bad_request("invitation.invalid"))?;
    sql_exec!(
        ctx.conn(),
        "UPDATE event_invitations SET declined_at = COALESCE(declined_at, now()) WHERE id = $1",
        invitation.id
    );
    ctx.touch(Topic::Event(invitation.event_id));
    Ok(Success { success: true })
}

/// Whether the link fits this event and account; the answer is the invitation.
pub async fn check(ctx: &mut Ctx, event: Uuid, token: &str, user: Uuid) -> AppResult<Invitation> {
    let invitation = by_token(ctx, token)
        .await?
        .filter(|invitation| invitation.event_id == event)
        .ok_or_else(|| AppError::bad_request("invitation.invalid"))?;
    let account = docs::user(ctx.conn(), user)
        .await?
        .and_then(|user| user.email);
    if account.as_deref().map(normalize_email).as_ref() != Some(&invitation.email) {
        return Err(AppError::forbidden("invitation.otherAccount"));
    }
    Ok(invitation)
}

/// Accepting an invitation as helper: on the team with all rights, and nothing of selling.
/// Whoever was on the team already gets no second mail.
pub async fn join_as_helper(
    ctx: &mut Ctx,
    event: &docs::Event,
    invitation: &Invitation,
    user: Uuid,
) -> AppResult<()> {
    let team = event_roles::has_role(ctx.conn(), event.id, user, Role::Organizer).await?
        || event_roles::is_appointed(ctx.conn(), event.id, user).await?;
    redeem(ctx, invitation, user).await?;
    if team {
        return Ok(());
    }
    let content = |t: T| welcome_helper(event, t);
    notifications::notify_user_at_event(
        ctx,
        user,
        content,
        None,
        Some(event.id),
        None,
        chrono::Duration::zero(),
    )
    .await
}

/// When and where they help, and that selling is something of its own.
fn welcome_helper(event: &docs::Event, t: T) -> Content {
    let values = [("event", event.title.as_str())];
    let mut details = vec![Detail {
        label: t.t("invitation.when", &[]),
        value: format_range(event.start_date, Some(event.end_date), t.0),
    }];
    details.extend(notifications::place_detail(event, t));
    let mut paragraphs = vec![
        t.t("invitation.helping.text", &values),
        t.t("invitation.helping.sell", &[]),
    ];
    let contact = event.contact_info.trim();
    if !contact.is_empty() {
        paragraphs.push(t.t("reminder.contact", &[("contact", contact)]));
    }
    Content {
        subject: t.t("invitation.helping.subject", &values),
        heading: t.t("invitation.helping.heading", &[]),
        paragraphs,
        details,
        link: t.link(
            "invitation.helping.link",
            format!("/events/view/{}", event.id),
        ),
        category: Some(Category::Reminders),
        ..Content::default()
    }
}

/// After joining: the link is used up, and a helper invitation takes effect.
pub async fn redeem(ctx: &mut Ctx, invitation: &Invitation, user: Uuid) -> AppResult<()> {
    let event = invitation.event_id;
    sql_exec!(
        ctx.conn(),
        "UPDATE event_invitations SET closed_at = COALESCE(closed_at, now()), joined_by = $2,
           declined_at = NULL
         WHERE id = $1",
        invitation.id,
        user
    );
    if invitation.helper && !event_roles::has_role(ctx.conn(), event, user, Role::Organizer).await?
    {
        event_roles::add_role(ctx, event, user, Role::Coorganizer).await?;
        // Helpers may pay the fees of a helper group (#302)
        super::fee_groups::after_role_change(ctx, event, user).await?;
    }
    ctx.touch(Topic::Event(event));
    Ok(())
}

/// Used by the retention job: addresses of people who may never have answered.
pub const CLEAN_UP_SQL: &str = "DELETE FROM event_invitations i USING events e
     WHERE e.id = i.event_id AND (e.end_date < now() OR NOT i.from_list AND i.closed_at < now() - make_interval(days => $1))";
/// Closed single invitations only count for the daily limit. The list of regulars stays until
/// the bazaar is over: it shows who joined and keeps the numbers.
pub const CLOSED_DAYS: i32 = 2;
