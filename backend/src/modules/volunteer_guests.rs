//! Signing up for the volunteer plan without an account. The organizer passes on one link per
//! bazaar; it shows the tasks they released, their times and the places left, nobody's name.
//! Who signs up gets a mail and has a place once they confirm it through the link in there;
//! the same link withdraws it.
//!
//! A guest is a name in the plan and nothing else: no role, no seller, no rights of the shift
//! and no lower fees, as all of these hang on `volunteer_entries.user_id`.
use super::{
    berlin_time::format_range,
    docs::{self, Event},
    event_invitations::{new_token, token_hash},
    event_roles::{self, Role},
    events::is_live,
    instance::EMAIL_PATTERN,
    notifications::{self, Content, T},
    volunteers::{self, Helper, Slot, Task},
};
use crate::{
    auth::{rate_limit, users::normalize_email},
    error::{AppError, AppResult},
    i18n::Locale,
    mail::Detail,
    realtime::Topic,
    register,
    rpc::{Ctx, Registry},
    shape::{Id, ms},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::types::Json;
use std::collections::{BTreeMap, BTreeSet};
use uuid::Uuid;

/// Mails to addresses nobody proved, per bazaar and 24 hours: far more than a bazaar has
/// places, and few enough to be useless for sending spam
pub const MAX_PER_DAY: i64 = 200;
/// The same address at all bazaars together
pub const MAX_PER_ADDRESS: i64 = 5;
/// From one client: a family or a school behind one address gets all of theirs, and nobody
/// alone uses up what a bazaar has per day
const PER_CLIENT_AND_HOUR: f64 = 10.0;
const PER_CLIENT_AND_DAY: f64 = 30.0;
/// Tasks in one sign-up
const MAX_WISHES: usize = 20;
/// The longest address SMTP allows
const MAX_EMAIL_LENGTH: usize = 254;

pub fn register(registry: &mut Registry) {
    register!(registry, Query "volunteerGuests.getLink" => get_link);
    register!(registry, Mutation "volunteerGuests.setLink" => set_link);
    register!(registry, Query "volunteerGuests.getByLink" => get_by_link);
    register!(registry, Mutation "volunteerGuests.signUp" => sign_up);
    register!(registry, Query "volunteerGuests.getMine" => get_mine);
    register!(registry, Mutation "volunteerGuests.confirm" => confirm);
    register!(registry, Mutation "volunteerGuests.withdraw" => withdraw);
    register!(registry, Mutation "volunteerGuests.newTokenForE2E" => new_token_for_e2e);
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventArgs {
    event_id: Id,
}

#[derive(Serialize)]
struct PlanLink {
    token: String,
    open: bool,
    /// Strangers reach it only while the bazaar is published and approved
    live: bool,
}

async fn require_organizer(ctx: &mut Ctx, event: Uuid) -> AppResult<()> {
    let user = ctx.require_user()?;
    if !event_roles::has_role_or_admin(ctx.conn(), event, user, Role::Organizer).await? {
        return Err(AppError::forbidden("auth.forbidden"));
    }
    Ok(())
}

/// The link of the plan for its organizer; none before it was opened for the first time.
async fn get_link(ctx: &mut Ctx, args: EventArgs) -> AppResult<Option<PlanLink>> {
    let event = args.event_id.0;
    require_organizer(ctx, event).await?;
    ctx.read(Topic::Event(event));
    let link: Option<(String, bool)> = sql_as!(
        fetch_optional,
        ctx.conn(),
        "SELECT token, open FROM volunteer_links WHERE event_id = $1",
        event
    );
    let live = docs::event(ctx.conn(), event)
        .await?
        .is_some_and(|event| is_live(&event));
    Ok(link.map(|(token, open)| PlanLink { token, open, live }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SetLinkArgs {
    event_id: Id,
    open: bool,
}

/// Opens or closes the sign-up without an account. Who signed up stays, and the link stays
/// the same, so one passed on already works again once it is opened.
async fn set_link(ctx: &mut Ctx, args: SetLinkArgs) -> AppResult<()> {
    let event_id = args.event_id.0;
    require_organizer(ctx, event_id).await?;
    let event = docs::event(ctx.conn(), event_id)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.event"))?;
    if args.open {
        if event.moderation.is_some() {
            return Err(AppError::forbidden("event.blocked"));
        }
        if !event.resolved_features().volunteer_plan {
            return Err(AppError::bad_request("volunteers.off"));
        }
    }
    sql_exec!(
        ctx.conn(),
        "INSERT INTO volunteer_links (event_id, token, open) VALUES ($1, $2, $3)
         ON CONFLICT (event_id) DO UPDATE SET open = EXCLUDED.open",
        event_id,
        new_token(),
        args.open
    );
    ctx.touch(Topic::Event(event_id));
    Ok(())
}

/// Whether the links of a bazaar still lead anywhere: not once it is over or blocked.
fn is_usable(event: &Event) -> bool {
    event.moderation.is_none()
        && event.end_date > Utc::now()
        && event.resolved_features().volunteer_plan
}

/// The bazaar behind the link of a plan, and whether its sign-up is open. Only of a published
/// and approved one: its title goes into mails to addresses nobody confirmed.
async fn by_link(ctx: &mut Ctx, token: &str) -> AppResult<Option<(Event, bool)>> {
    let row: Option<(Uuid, bool)> = sql_as!(
        fetch_optional,
        ctx.conn(),
        "SELECT event_id, open FROM volunteer_links WHERE token = $1",
        token.trim()
    );
    let Some((event, open)) = row else {
        return Ok(None);
    };
    ctx.read(Topic::Event(event));
    let event = docs::event(ctx.conn(), event).await?;
    Ok(event
        .filter(|event| is_usable(event) && is_live(event))
        .map(|event| (event, open)))
}

fn is_open_to_guests(task: &Task) -> bool {
    task.external && task.starts > Utc::now().timestamp_millis()
}

/// What a stranger with a link learns about the bazaar
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct EventBrief {
    title: String,
    place: String,
    #[serde(with = "ms")]
    start_date: DateTime<Utc>,
    #[serde(with = "ms")]
    end_date: DateTime<Utc>,
}

impl EventBrief {
    fn of(event: &Event) -> Self {
        Self {
            title: event.title.clone(),
            place: event.place(),
            start_date: event.start_date,
            end_date: event.end_date,
        }
    }
}

/// A released task: without the notes and rights, which are for who helps
#[derive(Serialize)]
struct OpenTask {
    id: Uuid,
    title: String,
    starts: i64,
    ends: i64,
    supplies: bool,
    free: i64,
    /// Left of each variety
    variants: BTreeMap<String, i64>,
}

impl OpenTask {
    fn of(slot: &Slot) -> Self {
        let task = &slot.task;
        let left = |name: &String| (name.clone(), slot.left(Some(name)));
        Self {
            id: task.id,
            title: task.title.clone(),
            starts: task.starts,
            ends: task.ends,
            supplies: task.supplies,
            free: slot.left(None),
            variants: task.variants.keys().map(left).collect(),
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct TokenArgs {
    token: String,
}

#[derive(Serialize)]
struct PublicPlan {
    event: EventBrief,
    open: bool,
    tasks: Vec<OpenTask>,
}

/// What the link shows to anyone who has it.
async fn get_by_link(ctx: &mut Ctx, args: TokenArgs) -> AppResult<Option<PublicPlan>> {
    let Some((event, open)) = by_link(ctx, &args.token).await? else {
        return Ok(None);
    };
    let tasks = if open {
        let slots = volunteers::slots(ctx, event.id).await?;
        let released = slots.iter().filter(|slot| is_open_to_guests(&slot.task));
        released.map(OpenTask::of).collect()
    } else {
        Vec::new()
    };
    Ok(Some(PublicPlan {
        event: EventBrief::of(&event),
        open,
        tasks,
    }))
}

/// A task somebody wants to do, kept until they confirm it.
#[derive(Serialize, Deserialize, Clone)]
struct Wish {
    task: Uuid,
    variant: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SignUpArgs {
    token: String,
    name: String,
    email: String,
    wishes: Vec<Wish>,
    /// The mails come in the language of the page
    #[serde(default)]
    locale: Locale,
}

/// Notes who wants to help where and mails them the link to confirm it. The answer never
/// tells whether somebody with this address helps already.
async fn sign_up(ctx: &mut Ctx, args: SignUpArgs) -> AppResult<()> {
    let (event, open) = by_link(ctx, &args.token)
        .await?
        .ok_or_else(|| AppError::bad_request("volunteers.linkGone"))?;
    if !open {
        return Err(AppError::bad_request("volunteers.linkClosed"));
    }
    let name = args.name.trim().to_owned();
    if !volunteers::valid_name(&name) || name.chars().any(char::is_control) {
        return Err(AppError::bad_request("volunteers.guestName"));
    }
    let email = normalize_email(&args.email);
    if email.len() > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.is_match(&email) {
        return Err(AppError::bad_request("contact.invalidEmail"));
    }
    let tasks: BTreeSet<Uuid> = args.wishes.iter().map(|wish| wish.task).collect();
    if tasks.is_empty() || tasks.len() != args.wishes.len() || tasks.len() > MAX_WISHES {
        return Err(volunteers::invalid());
    }
    let slots = volunteers::slots(ctx, event.id).await?;
    let mut wanted = Vec::new();
    for wish in &args.wishes {
        // Taken, closed or changed while they filled in the form
        let slot = slots
            .iter()
            .find(|slot| slot.task.id == wish.task && is_open_to_guests(&slot.task))
            .filter(|slot| slot.task.variants.is_empty() == wish.variant.is_none())
            .filter(|slot| slot.left(wish.variant.as_deref()) > 0)
            .ok_or_else(|| AppError::bad_request("volunteers.guestTaken"))?;
        wanted.push((&slot.task, wish.variant.as_deref()));
    }
    wanted.sort_by_key(|(task, _)| task.starts);

    let (at_event, to_address): (i64, i64) = sql_as!(
        fetch_one,
        ctx.conn(),
        "SELECT (SELECT count(*) FROM volunteer_guests
                 WHERE event_id = $1 AND created_at > now() - interval '1 day'),
                (SELECT count(*) FROM volunteer_guests
                 WHERE email = $2 AND created_at > now() - interval '1 day')",
        event.id,
        &email
    );
    if at_event >= MAX_PER_DAY || to_address >= MAX_PER_ADDRESS || !client_may(ctx).await? {
        return Err(AppError::too_many_requests("volunteers.guestLimit"));
    }
    let token = new_token();
    sql_exec!(
        ctx.conn(),
        "INSERT INTO volunteer_guests (event_id, name, email, locale, token_hash, wishes)
         VALUES ($1, $2, $3, $4, $5, $6)",
        event.id,
        &name,
        &email,
        args.locale,
        token_hash(&token),
        Json(&args.wishes)
    );
    notifications::notify_address(ctx, email, args.locale, |t: T| {
        confirmation_mail(&event, &wanted, &token, t)
    })
    .await
}

/// In the transaction: only a sign-up that sends a mail counts.
async fn client_may(ctx: &mut Ctx) -> sqlx::Result<bool> {
    let Some(client) = ctx.client.clone() else {
        return Ok(true);
    };
    let (Some(hour), Some(day)) = (
        client.key("volunteerGuest"),
        client.key("volunteerGuestDay"),
    ) else {
        return Ok(true);
    };
    Ok(
        rate_limit::try_consume(ctx.conn(), &hour, PER_CLIENT_AND_HOUR).await?
            && rate_limit::try_consume_daily(ctx.conn(), &day, PER_CLIENT_AND_DAY).await?,
    )
}

/// Without the name they typed: the address may be somebody else's, and a stranger must not
/// write to them through us.
fn confirmation_mail(event: &Event, tasks: &[(&Task, Option<&str>)], token: &str, t: T) -> Content {
    let values = [("event", event.title.as_str())];
    let mut details: Vec<Detail> = tasks
        .iter()
        .filter_map(|(task, variant)| {
            let starts = DateTime::from_timestamp_millis(task.starts)?;
            let ends = DateTime::from_timestamp_millis(task.ends)?;
            Some(Detail {
                label: match variant {
                    Some(variant) => format!("{} ({variant})", task.title),
                    None => task.title.clone(),
                },
                value: format_range(starts, Some(ends), t.0),
            })
        })
        .collect();
    let place = event.place();
    if !place.is_empty() {
        details.push(Detail {
            label: t.t("reminder.location", &[]),
            value: place,
        });
    }
    Content {
        subject: t.t("volunteerGuest.subject", &values),
        heading: t.t("volunteerGuest.heading", &[]),
        paragraphs: vec![
            t.t("volunteerGuest.text", &values),
            t.t("volunteerGuest.keep", &[]),
        ],
        details,
        link: t.link("volunteerGuest.link", format!("/volunteer/confirm/{token}")),
        footnote: Some(t.t("volunteerGuest.footnote", &[])),
        ..Content::default()
    }
}

#[derive(sqlx::FromRow)]
struct Guest {
    id: Uuid,
    event_id: Uuid,
    name: String,
    email: String,
    wishes: Json<Vec<Wish>>,
}

/// The sign-up behind the link in a mail with its bazaar, while that is not over.
async fn by_token(ctx: &mut Ctx, token: &str) -> AppResult<Option<(Guest, Event)>> {
    let guest: Option<Guest> = sql_as!(
        fetch_optional,
        ctx.conn(),
        "SELECT id, event_id, name, email, wishes FROM volunteer_guests WHERE token_hash = $1",
        token_hash(token)
    );
    let Some(guest) = guest else {
        return Ok(None);
    };
    ctx.read(Topic::Event(guest.event_id));
    let event = docs::event(ctx.conn(), guest.event_id).await?;
    Ok(event.filter(is_usable).map(|event| (guest, event)))
}

/// The token of the plan while strangers can sign up
async fn open_link(ctx: &mut Ctx, event: Uuid) -> sqlx::Result<Option<String>> {
    Ok(sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT token FROM volunteer_links WHERE event_id = $1 AND open",
        event
    ))
}

#[derive(Serialize)]
struct WishedTask {
    #[serde(flatten)]
    task: OpenTask,
    variant: Option<String>,
    /// Still possible: released, and a place left
    possible: bool,
}

#[derive(Serialize, sqlx::FromRow)]
struct OwnEntry {
    id: Uuid,
    title: String,
    starts: i64,
    ends: i64,
    supplies: bool,
    instructions: String,
    variant: Option<String>,
    /// The team confirmed it: no more changes
    confirmed: bool,
}

#[derive(Serialize)]
struct Mine {
    event: EventBrief,
    /// Whom to ask
    contact: String,
    name: String,
    email: String,
    /// To confirm yet
    wishes: Vec<WishedTask>,
    /// Everything promised with this address
    entries: Vec<OwnEntry>,
    /// The link of the plan, for signing up for more
    link: Option<String>,
}

/// What the link in the mail shows: only what this address signed up for.
async fn get_mine(ctx: &mut Ctx, args: TokenArgs) -> AppResult<Option<Mine>> {
    let Some((guest, event)) = by_token(ctx, &args.token).await? else {
        return Ok(None);
    };
    let entries: Vec<OwnEntry> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT e.id, t.title, t.starts, t.ends, t.supplies, t.instructions, e.variant, e.confirmed
         FROM volunteer_entries e
         JOIN volunteer_guests g ON g.id = e.guest_id
         JOIN volunteer_tasks t ON t.id = e.task_id
         WHERE e.event_id = $1 AND g.email = $2 ORDER BY t.starts, t.title, e.id",
        event.id,
        &guest.email
    );
    let link = open_link(ctx, event.id).await?;
    let wishes = if guest.wishes.is_empty() {
        Vec::new()
    } else {
        let slots = volunteers::slots(ctx, event.id).await?;
        let wished = slots.iter().filter_map(|slot| {
            let wish = guest.wishes.iter().find(|wish| wish.task == slot.task.id)?;
            Some(WishedTask {
                task: OpenTask::of(slot),
                variant: wish.variant.clone(),
                possible: link.is_some()
                    && is_open_to_guests(&slot.task)
                    && slot.left(wish.variant.as_deref()) > 0,
            })
        });
        wished.collect()
    };
    Ok(Some(Mine {
        event: EventBrief::of(&event),
        contact: event.contact_info.trim().to_owned(),
        name: guest.name,
        email: guest.email,
        wishes,
        entries,
        link,
    }))
}

#[derive(Serialize)]
struct Confirmed {
    joined: usize,
    /// Titles of the tasks that are full, closed or overlap by now
    missed: Vec<String>,
}

/// The person has the address: what they wished for becomes their entries, as far as there
/// are places left. Once confirmed, the wishes are gone, so a second click changes nothing.
async fn confirm(ctx: &mut Ctx, args: TokenArgs) -> AppResult<Confirmed> {
    let (guest, event) = by_token(ctx, &args.token)
        .await?
        .ok_or_else(|| AppError::bad_request("volunteers.linkGone"))?;
    let open = open_link(ctx, event.id).await?.is_some();
    let mut joined = 0;
    let mut missed = Vec::new();
    let mut wishes = guest.wishes.0;
    // Everybody locks the tasks in the same order
    wishes.sort_by_key(|wish| wish.task);
    for wish in wishes {
        let Some(task) = volunteers::lock_task(ctx, event.id, wish.task).await? else {
            continue;
        };
        let variant = wish.variant.as_deref();
        // The team may have changed the varieties meanwhile
        let fits = match variant {
            Some(name) => task.variants.contains_key(name),
            None => task.variants.is_empty(),
        };
        let helper = Helper::Guest {
            id: guest.id,
            name: &guest.name,
            email: &guest.email,
        };
        // Never released: the rights of a shift need an account
        let taken = open
            && fits
            && is_open_to_guests(&task)
            && volunteers::take_place(ctx, event.id, &task, helper, variant, true, false).await?;
        if taken {
            joined += 1;
        } else {
            missed.push(task.title);
        }
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE volunteer_guests SET wishes = '[]' WHERE id = $1",
        guest.id
    );
    ctx.touch(Topic::Event(event.id));
    Ok(Confirmed { joined, missed })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct WithdrawArgs {
    token: String,
    entry_id: Uuid,
}

/// Until it starts, also while the sign-up is closed: the team has to know who comes.
async fn withdraw(ctx: &mut Ctx, args: WithdrawArgs) -> AppResult<()> {
    let (guest, event) = by_token(ctx, &args.token)
        .await?
        .ok_or_else(|| AppError::bad_request("volunteers.linkGone"))?;
    let removed = sql_exec!(
        ctx.conn(),
        "DELETE FROM volunteer_entries e USING volunteer_tasks t, volunteer_guests g
         WHERE e.id = $1 AND e.event_id = $2 AND t.id = e.task_id AND g.id = e.guest_id
           AND g.email = $3 AND NOT e.confirmed AND t.starts > $4",
        args.entry_id,
        event.id,
        &guest.email,
        Utc::now().timestamp_millis()
    );
    if removed.rows_affected() == 0 {
        return Err(volunteers::conflict());
    }
    ctx.touch(Topic::Event(event.id));
    Ok(())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct EmailArgs {
    email: String,
}

/// The browser tests cannot read the mail: a new link for the last sign-up of an address.
async fn new_token_for_e2e(ctx: &mut Ctx, args: EmailArgs) -> AppResult<String> {
    super::users::require_e2e(ctx).await?;
    let token = new_token();
    sql_exec!(
        ctx.conn(),
        "UPDATE volunteer_guests SET token_hash = $2
         WHERE id = (SELECT id FROM volunteer_guests WHERE email = $1
                     ORDER BY created_at DESC LIMIT 1)",
        normalize_email(&args.email),
        token_hash(&token)
    );
    Ok(token)
}

/// Used by the retention job: `$1` days after the bazaar the address goes, as with sellers
/// without an account. The name stays in the plan like those written down by hand. What was
/// never confirmed, or withdrawn, goes after two days; the limits only count the last one.
pub const CLEAN_UP_SQL: &str = "DELETE FROM volunteer_guests g USING events e
     WHERE e.id = g.event_id
       AND (e.end_date < now() - make_interval(days => $1)
            OR (g.created_at < now() - interval '2 days'
                AND NOT EXISTS (SELECT 1 FROM volunteer_entries n WHERE n.guest_id = g.id)))";
