//! The organizer's list of regular sellers: imported from another tool or a spreadsheet, or
//! taken from an earlier bazaar. Each person is an invitation (`event_invitations`) with a
//! name, their fee group and, where the labels show it, the seller number they keep.
//!
//! Nothing is sent by importing. The organizer plans when the mails go out, e.g. the
//! regulars a week before the registration opens for everyone. They wait until the bazaar is
//! published and approved, and each goes out once: the job marks a row and queues its mail in one
//! transaction. Also for who was taken off the list and put back on it.
//!
//! The job also sends single invitations written before the bazaar was published
//! (`event_invitations::send`): not on the list, but waiting for the same moment.

use std::collections::hash_map::Entry;
use std::collections::{HashMap, HashSet};

use axum::http::StatusCode;
use chrono::{DateTime, Duration, Utc};
use futures::FutureExt;
use futures::future::BoxFuture;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use serde_with::skip_serializing_none;
use uuid::Uuid;

use super::berlin_time::{format_date, format_range, format_time};
use super::docs::{self, Event, FULL_NAME_SQL};
use super::event_invitations::{self, Invitee};
use super::event_roles::{self, Role};
use super::event_seller::SELLS;
use super::events::{is_live, is_published, name_or_contact};
use super::features::{keeps_seller_numbers, seller_numbers_wait};
use super::guest_access::{new_token, token_hash};
use super::instance::EMAIL_PATTERN;
use super::notifications::{self, Content, T};
use super::seller_numbers::{RELEASED, keep_numbers_up_to};
use super::text_limits;
use super::walk_in_sellers::{self, WalkInDetails};
use crate::AppState;
use crate::auth::users::normalize_email;
use crate::error::{AppError, AppResult};
use crate::i18n::Locale;
use crate::mail::{Detail, NOTIFICATION_JOB, NotificationMail};
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::{Id, from_ms, ms_opt};

pub const DUE_JOB: &str = "invitationLists.sendDue";

/// People on the list of one bazaar
pub const MAX_LIST: i64 = 1000;
/// Mails one organizer causes in 24 hours, over all bazaars: sent ones and people just put on
/// a list. The mails go to addresses nobody checked
pub const MAX_PER_DAY: i64 = 2000;
/// As in the preview of the import (src/lib/sellerImport.ts)
pub const MAX_NUMBER: i32 = 99_999;
/// A reminder this long after the invitation at the earliest
pub const REMIND_AFTER_DAYS: i64 = 3;
const SEND_BATCH: i64 = 200;

pub fn register(registry: &mut Registry) {
    register!(registry, Query "invitationLists.get" => get);
    register!(registry, Query "invitationLists.getSource" => get_source);
    register!(registry, Query "invitationLists.previewSource" => preview_source);
    register!(registry, Mutation "invitationLists.reserveNumbers" => reserve_numbers);
    register!(registry, Mutation "invitationLists.importPeople" => import_people);
    register!(registry, Mutation "invitationLists.addFromEvent" => add_from_event);
    register!(registry, Mutation "invitationLists.plan" => plan);
    register!(registry, Mutation "invitationLists.remind" => remind);
    register!(registry, Mutation "invitationLists.remove" => remove);
    register!(registry, InternalMutation "invitationLists.findDue" => find_due);
    register!(registry, InternalMutation "invitationLists.sendBatch" => send_batch);
}

async fn require_upcoming(ctx: &mut Ctx, event: Uuid) -> AppResult<(Uuid, Event)> {
    let (viewer, event) = event_roles::organizer_event(ctx, event).await?;
    if event.moderation.is_some() {
        return Err(AppError::forbidden("event.blocked"));
    }
    if event.end_date < Utc::now() {
        return Err(AppError::bad_request("join.past"));
    }
    Ok((viewer, event))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventArgs {
    event_id: Id,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Status {
    /// Not sent yet
    Waiting,
    Invited,
    Joined,
    /// Joined, but no seller any more
    Left,
    Declined,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Regular {
    #[serde(rename = "_id")]
    id: Uuid,
    email: String,
    first_name: Option<String>,
    last_name: Option<String>,
    seller_number: Option<i32>,
    /// Declined or past the deadline: the number is for others again
    number_released: bool,
    fee_group: Option<String>,
    status: Status,
    #[serde(with = "ms_opt")]
    send_at: Option<DateTime<Utc>>,
    #[serde(with = "ms_opt")]
    sent_at: Option<DateTime<Utc>>,
    #[serde(with = "ms_opt")]
    reminded_at: Option<DateTime<Utc>>,
    /// The seller once joined, to open their items
    user_id: Option<Uuid>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct List {
    entries: Vec<Regular>,
    /// Mails go out now; not while the bazaar waits for its approval or publication
    can_send: bool,
    /// Invited long enough ago without an answer, and not reminded yet
    remindable: usize,
}

#[derive(sqlx::FromRow)]
struct EntryRow {
    id: Uuid,
    email: String,
    first_name: Option<String>,
    last_name: Option<String>,
    seller_number: Option<i32>,
    fee_group_id: Option<String>,
    send_at: Option<DateTime<Utc>>,
    sent_at: Option<DateTime<Utc>>,
    reminded_at: Option<DateTime<Utc>>,
    declined_at: Option<DateTime<Utc>>,
    joined_by: Option<Uuid>,
    joined: bool,
    sells: bool,
    current_number: Option<i32>,
}

/// The list with where everyone stands, by seller number.
async fn get(ctx: &mut Ctx, args: EventArgs) -> AppResult<List> {
    let (_, event) = event_roles::organizer_event(ctx, args.event_id.0).await?;
    ctx.read(Topic::Event(event.id));
    let rows: Vec<EntryRow> = sqlx::query_as(
        "SELECT i.id, i.email, i.first_name, i.last_name, i.seller_number, i.fee_group_id,
                i.send_at, i.sent_at, i.reminded_at, i.declined_at, i.joined_by,
                i.closed_at IS NOT NULL AS joined, s.number AS current_number,
                EXISTS (SELECT 1 FROM event_roles r WHERE r.event_id = i.event_id
                          AND r.user_id = i.joined_by AND r.role = 'seller') AS sells
         FROM event_invitations i
         LEFT JOIN event_sellers s ON s.event_id = i.event_id AND s.user_id = i.joined_by
         WHERE i.event_id = $1 AND i.from_list AND i.removed_at IS NULL
         ORDER BY i.seller_number NULLS LAST, i.last_name, i.first_name, i.email",
    )
    .bind(event.id)
    .fetch_all(ctx.conn())
    .await?;
    let groups: HashMap<String, String> = event
        .resolved_features()
        .fee_groups
        .into_iter()
        .map(|group| (group.id, group.label))
        .collect();
    let long_ago = Utc::now() - Duration::days(REMIND_AFTER_DAYS);
    let numbered = keeps_seller_numbers(&event);
    let waits = seller_numbers_wait(&event, Utc::now());
    let entries: Vec<Regular> = rows
        .into_iter()
        .map(|row| Regular {
            number_released: !row.joined && (row.declined_at.is_some() || !waits),
            status: match () {
                () if row.joined && row.sells => Status::Joined,
                () if row.joined => Status::Left,
                () if row.declined_at.is_some() => Status::Declined,
                () if row.sent_at.is_some() => Status::Invited,
                () => Status::Waiting,
            },
            id: row.id,
            email: row.email,
            first_name: row.first_name,
            last_name: row.last_name,
            seller_number: row
                .current_number
                .or(row.seller_number)
                .filter(|_| numbered),
            fee_group: row.fee_group_id.and_then(|id| groups.get(&id).cloned()),
            send_at: row.send_at,
            sent_at: row.sent_at,
            reminded_at: row.reminded_at,
            user_id: row.joined_by.filter(|_| row.sells),
        })
        .collect();
    Ok(List {
        remindable: entries
            .iter()
            .filter(|entry| {
                entry.status == Status::Invited
                    && entry.reminded_at.is_none()
                    && entry.sent_at.is_some_and(|at| at < long_ago)
            })
            .count(),
        can_send: is_live(&event),
        entries,
    })
}

/// Someone to put on the list.
#[derive(Debug, Clone)]
struct Person {
    first_name: Option<String>,
    last_name: Option<String>,
    email: Option<String>,
    phone: Option<String>,
    number: Option<i32>,
    fee_group: Option<String>,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Added {
    /// Now on the list
    invited: usize,
    /// Created as sellers without an account
    without_account: usize,
    /// Sell here already, are on the list or came twice
    known: usize,
    /// Excluded by the organizer
    excluded: usize,
    /// Neither a usable address nor created without an account
    without_email: usize,
    /// Their number was taken: they get a new one
    renumbered: usize,
}

/// A seller without an account at the bazaar, to recognize them in the next import.
#[derive(sqlx::FromRow)]
struct WalkIn {
    first_name: Option<String>,
    last_name: Option<String>,
    phone: Option<String>,
    number: Option<i32>,
}

fn same_name(person: &Person, walk_in: &WalkIn) -> bool {
    let words = |first: &Option<String>, last: &Option<String>| -> Vec<String> {
        [first, last]
            .into_iter()
            .flatten()
            .flat_map(|name| name.split_whitespace())
            .map(str::to_lowercase)
            .collect()
    };
    words(&person.first_name, &person.last_name) == words(&walk_in.first_name, &walk_in.last_name)
}

/// The digits of a phone number, however it is written: "+49 731 555" is "0731/555".
fn digits(phone: Option<&str>) -> Option<String> {
    let mut digits: String = phone?
        .chars()
        .filter(|c| c.is_ascii_digit() || *c == '+')
        .collect();
    for prefix in ["+49", "0049"] {
        if let Some(rest) = digits.strip_prefix(prefix) {
            digits = format!("0{}", rest.trim_start_matches('0'));
            break;
        }
    }
    Some(digits).filter(|digits| !digits.is_empty())
}

/// Which people without an address the bazaar has already, created by an import before. They
/// are known by name with their phone or number; by the name alone if one side has no phone.
/// Each seller stands for one person: two of the same name in the file stay two.
fn known_walk_ins(people: &[Person], mut walk_ins: Vec<WalkIn>) -> HashSet<usize> {
    let mut known = HashSet::new();
    let same: [fn(&Person, &WalkIn) -> bool; 3] = [
        |person, walk_in| {
            person.phone.is_some()
                && digits(person.phone.as_deref()) == digits(walk_in.phone.as_deref())
        },
        |person, walk_in| person.number.is_some() && person.number == walk_in.number,
        |person, walk_in| person.phone.is_none() || walk_in.phone.is_none(),
    ];
    // The surest first, so nobody takes the place of someone who fits better
    for same in same {
        for (index, person) in people.iter().enumerate() {
            if person.email.is_some() || known.contains(&index) {
                continue;
            }
            let found = walk_ins
                .iter()
                .position(|walk_in| same_name(person, walk_in) && same(person, walk_in));
            if let Some(found) = found {
                walk_ins.swap_remove(found);
                known.insert(index);
            }
        }
    }
    known
}

async fn walk_ins_of(ctx: &mut Ctx, event: Uuid) -> sqlx::Result<Vec<WalkIn>> {
    sqlx::query_as(
        "SELECT u.first_name, u.last_name, u.phone, s.number
         FROM event_sellers s JOIN users u ON u.id = s.user_id
         WHERE s.event_id = $1 AND u.managed_by_event_id = $1 ORDER BY s.number",
    )
    .bind(event)
    .fetch_all(ctx.conn())
    .await
}

/// Addresses on the list and of those who sell there already.
async fn known_addresses(ctx: &mut Ctx, event: Uuid) -> sqlx::Result<HashSet<String>> {
    Ok(sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT email FROM event_invitations
           WHERE event_id = $1 AND from_list AND removed_at IS NULL
         UNION SELECT lower(btrim(COALESCE(u.email, u.contact_email))) FROM users u
           JOIN event_roles r ON r.user_id = u.id
           WHERE r.event_id = $1 AND COALESCE(u.email, u.contact_email) IS NOT NULL",
        event
    )
    .into_iter()
    .collect())
}

async fn excluded_addresses(ctx: &mut Ctx, event: Uuid) -> sqlx::Result<HashSet<String>> {
    Ok(sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT lower(btrim(u.email)) FROM event_exclusions x JOIN users u ON u.id = x.user_id
         WHERE x.event_id = $1 AND u.email IS NOT NULL",
        event
    )
    .into_iter()
    .collect())
}

/// Numbers of sellers and those that wait for somebody on the list.
async fn numbers_in_use(ctx: &mut Ctx, event: Uuid) -> sqlx::Result<HashSet<i32>> {
    let numbers: Vec<i32> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT number FROM event_sellers WHERE event_id = $1 AND number IS NOT NULL
         UNION SELECT i.seller_number FROM event_invitations i JOIN events e ON e.id = i.event_id
           WHERE i.event_id = $1 AND i.from_list AND i.seller_number IS NOT NULL
             AND NOT ({RELEASED})"
    )))
    .bind(event)
    .fetch_all(ctx.conn())
    .await?;
    Ok(numbers.into_iter().collect())
}

/// Puts people on the list. Whoever is there already stays as they are, so the same file can
/// be imported again after a correction. Their numbers count only where the labels show them.
async fn add_people(
    ctx: &mut Ctx,
    event: &Event,
    viewer: Uuid,
    people: Vec<Person>,
    create_without_email: bool,
) -> AppResult<Added> {
    let mut added = Added::default();
    // Two imports at once must not give one number twice
    docs::lock_event(ctx.conn(), event.id).await?;
    let mut known = known_addresses(ctx, event.id).await?;
    let excluded = excluded_addresses(ctx, event.id).await?;
    let mut numbers = numbers_in_use(ctx, event.id).await?;
    let groups: HashSet<String> = event
        .resolved_features()
        .fee_groups
        .into_iter()
        .map(|group| group.id)
        .collect();

    let known_walk_ins = known_walk_ins(&people, walk_ins_of(ctx, event.id).await?);

    let mut listed: Vec<Person> = Vec::new();
    let mut walk_ins: Vec<Person> = Vec::new();
    let mut highest = 0;
    let numbered = keeps_seller_numbers(event);
    for (index, mut person) in people.into_iter().enumerate() {
        person.number = person.number.filter(|_| numbered);
        for name in [&person.first_name, &person.last_name]
            .into_iter()
            .flatten()
        {
            text_limits::check("personName", name, None)?;
        }
        if let Some(email) = &person.email {
            if excluded.contains(email) {
                added.excluded += 1;
                continue;
            }
            if !known.insert(email.clone()) {
                added.known += 1;
                continue;
            }
        } else if !create_without_email || person.first_name.is_none() || person.last_name.is_none()
        {
            added.without_email += 1;
            continue;
        } else if known_walk_ins.contains(&index) {
            added.known += 1;
            continue;
        }
        if let Some(number) = person.number {
            if !(1..=MAX_NUMBER).contains(&number) {
                return Err(AppError::bad_request("invitation.number"));
            }
            if numbers.insert(number) {
                highest = highest.max(number);
            } else {
                person.number = None;
                added.renumbered += 1;
            }
        }
        person.fee_group = person.fee_group.filter(|group| groups.contains(group));
        if person.email.is_some() {
            listed.push(person);
        } else {
            walk_ins.push(person);
        }
    }

    let (on_list, today): (i64, i64) = sql_as!(
        fetch_one,
        ctx.conn(),
        "SELECT count(*) FILTER (WHERE event_id = $1),
                count(*) FILTER (WHERE invited_by = $2 AND sent_at IS NULL AND closed_at IS NULL
                                   AND created_at > now() - interval '1 day')
                + (SELECT COALESCE(sum(mails), 0) FROM invitation_mails
                   WHERE user_id = $2 AND sent_at > now() - interval '1 day')
         FROM event_invitations
         WHERE from_list AND removed_at IS NULL AND (event_id = $1 OR invited_by = $2)",
        event.id,
        viewer
    );
    if on_list + (listed.len() + walk_ins.len()) as i64 > MAX_LIST {
        return Err(AppError::coded(
            StatusCode::BAD_REQUEST,
            "invitation.listTooLong",
            &[("max", &MAX_LIST.to_string())],
        ));
    }
    if today + listed.len() as i64 > MAX_PER_DAY {
        return Err(AppError::too_many_requests("invitation.limit"));
    }

    added.invited = listed.len();
    added.without_account = walk_ins.len();
    let mut columns = (Vec::new(), Vec::new(), Vec::new(), Vec::new(), Vec::new());
    for person in listed {
        columns.0.push(person.email.unwrap_or_default());
        columns.1.push(person.first_name);
        columns.2.push(person.last_name);
        columns.3.push(person.number);
        columns.4.push(person.fee_group);
    }
    // A number that waited for somebody else in vain is theirs now
    sqlx::query(sqlx::AssertSqlSafe(format!(
        "UPDATE event_invitations i SET seller_number = NULL FROM events e
         WHERE e.id = i.event_id AND i.event_id = $1 AND {RELEASED} AND i.seller_number = ANY($2)"
    )))
    .bind(event.id)
    .bind(
        columns
            .3
            .iter()
            .flatten()
            .copied()
            .chain(walk_ins.iter().filter_map(|person| person.number))
            .collect::<Vec<i32>>(),
    )
    .execute(ctx.conn())
    .await?;
    // Back on the list after the mail went out: the link in it works again, no second mail
    sql_exec!(
        ctx.conn(),
        "UPDATE event_invitations i SET removed_at = NULL, closed_at = NULL,
           first_name = t.first_name, last_name = t.last_name, seller_number = t.number,
           fee_group_id = t.fee_group
         FROM UNNEST($2::text[], $3::text[], $4::text[], $5::int4[], $6::text[])
           AS t(email, first_name, last_name, number, fee_group)
         WHERE i.event_id = $1 AND i.from_list AND i.removed_at IS NOT NULL AND i.email = t.email",
        event.id,
        &columns.0,
        &columns.1,
        &columns.2,
        &columns.3,
        &columns.4
    );
    sql_exec!(
        ctx.conn(),
        "INSERT INTO event_invitations (event_id, email, helper, invited_by, from_list,
           first_name, last_name, seller_number, fee_group_id, send_at)
         SELECT $1, email, false, $2, true, first_name, last_name, number, fee_group,
                -- Added while the others are planned: they go out together
                (SELECT min(send_at) FROM event_invitations WHERE event_id = $1 AND from_list
                   AND closed_at IS NULL AND sent_at IS NULL AND send_at > now())
         FROM UNNEST($3::text[], $4::text[], $5::text[], $6::int4[], $7::text[])
           AS t(email, first_name, last_name, number, fee_group)
         WHERE NOT EXISTS (SELECT 1 FROM event_invitations i WHERE i.event_id = $1
                             AND i.from_list AND i.closed_at IS NULL AND i.email = t.email)",
        event.id,
        viewer,
        columns.0,
        columns.1,
        columns.2,
        columns.3,
        columns.4
    );
    keep_numbers_up_to(ctx, event.id, highest).await?;
    for person in walk_ins {
        let seller = walk_in_sellers::insert_seller(
            ctx,
            event,
            &WalkInDetails {
                first_name: person.first_name.unwrap_or_default(),
                last_name: person.last_name.unwrap_or_default(),
                phone: person.phone,
                ..WalkInDetails::default()
            },
            person.number,
        )
        .await?;
        if person.fee_group.is_some() {
            sql_exec!(
                ctx.conn(),
                "UPDATE event_sellers SET fee_group_id = $3, fee_group_decided_at = now(),
                   fee_group_decided_by = $4
                 WHERE event_id = $1 AND user_id = $2",
                event.id,
                seller,
                person.fee_group,
                viewer
            );
        }
    }
    ctx.touch(Topic::Event(event.id));
    Ok(added)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PersonArgs {
    first_name: Option<String>,
    last_name: Option<String>,
    email: Option<String>,
    phone: Option<String>,
    number: Option<i32>,
    fee_group_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ImportArgs {
    event_id: Id,
    people: Vec<PersonArgs>,
    /// People without an address become sellers without an account; else they are left out
    create_without_email: bool,
}

fn text(value: Option<String>) -> Option<String> {
    value
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
}

async fn import_people(ctx: &mut Ctx, args: ImportArgs) -> AppResult<Added> {
    let (viewer, event) = require_upcoming(ctx, args.event_id.0).await?;
    if args.people.is_empty() {
        return Err(AppError::bad_request("invitation.listEmpty"));
    }
    if args.people.len() as i64 > MAX_LIST {
        return Err(AppError::coded(
            StatusCode::BAD_REQUEST,
            "invitation.listTooLong",
            &[("max", &MAX_LIST.to_string())],
        ));
    }
    let people = args
        .people
        .into_iter()
        .map(|person| {
            let email = text(person.email).map(|email| normalize_email(&email));
            if email
                .as_ref()
                .is_some_and(|email| !EMAIL_PATTERN.is_match(email))
            {
                return Err(AppError::bad_request("invitation.invalidEmail"));
            }
            Ok(Person {
                first_name: text(person.first_name),
                last_name: text(person.last_name),
                email,
                phone: text(person.phone),
                number: person.number,
                fee_group: person.fee_group_id,
            })
        })
        .collect::<AppResult<Vec<_>>>()?;
    add_people(ctx, &event, viewer, people, args.create_without_email).await
}

/// Sellers of an earlier bazaar (`$1`) who can be asked again: not excluded there, and not the
/// organizer `$2` themselves. Whoever has no address comes along without an account (`COMES`).
const SOURCE_SQL: &str = "FROM event_sellers s JOIN users u ON u.id = s.user_id
     WHERE s.event_id = $1 AND s.user_id <> $2
       AND u.status IS DISTINCT FROM 'deleted' AND u.status IS DISTINCT FROM 'banned'
       AND NOT EXISTS (SELECT 1 FROM event_exclusions x
                       WHERE x.event_id = s.event_id AND x.user_id = s.user_id)";
/// The seller of `SOURCE_SQL` handed something in there.
const HANDED_IN: &str = "EXISTS (SELECT 1 FROM event_products ep JOIN products p ON p.id = ep.product_id
         WHERE ep.event_id = s.event_id AND p.vendor_id = s.user_id
           AND ep.status NOT IN ('announced', 'rejected'))
     OR EXISTS (SELECT 1 FROM purchases pu WHERE pu.event_id = s.event_id AND pu.seller_id = s.user_id)";
/// They can come along: invited to their address, else created anew by their name. What a seller
/// without an account gave for that bazaar, phone and address, stays there.
const COMES: &str = "COALESCE(u.email, u.contact_email) IS NOT NULL
     OR (btrim(u.first_name) <> '' AND btrim(u.last_name) <> '')";
const HELPS: &str = "EXISTS (SELECT 1 FROM event_roles r WHERE r.event_id = s.event_id
         AND r.user_id = s.user_id AND r.role = 'coorganizer')";

/// The helpers of an earlier bazaar (`$1`) who come along, without the organizer `$2`
/// themselves.
const TEAM_SQL: &str = "FROM event_roles r JOIN users u ON u.id = r.user_id
     WHERE r.event_id = $1 AND r.role = 'coorganizer' AND r.user_id <> $2
       AND u.status IS DISTINCT FROM 'deleted' AND u.status IS DISTINCT FROM 'banned'
       AND NOT EXISTS (SELECT 1 FROM event_exclusions x
                       WHERE x.event_id = r.event_id AND x.user_id = r.user_id)";

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct Source {
    /// Sellers who can come along, without the helpers
    sellers: i64,
    /// Of them those who handed something in
    active: i64,
    /// Neither an address nor a full name
    without_email: i64,
    helpers: i64,
}

/// What an earlier bazaar has to take over; nothing for helpers, who may copy its settings
/// but not its people.
async fn get_source(ctx: &mut Ctx, args: EventArgs) -> AppResult<Option<Source>> {
    let viewer = ctx.require_user()?;
    let event = args.event_id.0;
    ctx.read(Topic::Event(event));
    if !event_roles::has_role_or_admin(ctx.conn(), event, viewer, Role::Organizer).await? {
        return Ok(None);
    }
    Ok(Some(
        sqlx::query_as(sqlx::AssertSqlSafe(format!(
            "SELECT count(*) FILTER (WHERE NOT helps AND comes) AS sellers,
                count(*) FILTER (WHERE NOT helps AND comes AND active) AS active,
                count(*) FILTER (WHERE NOT helps AND NOT comes) AS without_email,
                (SELECT count(*) {TEAM_SQL}) AS helpers
         FROM (SELECT ({HELPS}) AS helps, ({HANDED_IN}) AS active,
                      COALESCE({COMES}, false) AS comes {SOURCE_SQL}) t"
        )))
        .bind(event)
        .bind(viewer)
        .fetch_one(ctx.conn())
        .await?,
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct FromEventArgs {
    event_id: Id,
    from_event_id: Id,
    /// Only who handed something in at the earlier bazaar
    #[serde(default)]
    only_active: bool,
    /// Only these of its sellers, as chosen in the preview (#418)
    seller_ids: Option<Vec<Id>>,
}

/// Which sellers of an earlier bazaar are taken over.
pub enum Chosen {
    All,
    /// Who handed something in
    Active,
    These(Vec<Uuid>),
}

async fn add_from_event(ctx: &mut Ctx, args: FromEventArgs) -> AppResult<Added> {
    let (viewer, event) = require_upcoming(ctx, args.event_id.0).await?;
    let chosen = match args.seller_ids {
        Some(ids) if ids.len() as i64 > MAX_LIST => {
            return Err(AppError::coded(
                StatusCode::BAD_REQUEST,
                "invitation.listTooLong",
                &[("max", &MAX_LIST.to_string())],
            ));
        }
        Some(ids) => Chosen::These(ids.into_iter().map(|id| id.0).collect()),
        None if args.only_active => Chosen::Active,
        None => Chosen::All,
    };
    take_sellers(ctx, &event, args.from_event_id.0, viewer, chosen).await
}

/// The sellers of an earlier bazaar of the same organizer go on the list, with the number and
/// fee group they had there. The number only where the labels show it.
pub async fn take_sellers(
    ctx: &mut Ctx,
    event: &Event,
    from: Uuid,
    viewer: Uuid,
    chosen: Chosen,
) -> AppResult<Added> {
    event_roles::organizer_event(ctx, from).await?;
    let condition = match chosen {
        Chosen::Active => HANDED_IN,
        Chosen::All | Chosen::These(_) => "true",
    };
    let ids = match chosen {
        Chosen::These(ids) => Some(ids),
        Chosen::All | Chosen::Active => None,
    };
    #[derive(sqlx::FromRow)]
    struct Row {
        first_name: Option<String>,
        last_name: Option<String>,
        name: Option<String>,
        email: Option<String>,
        number: Option<i32>,
        fee_group_id: Option<String>,
    }
    let rows: Vec<Row> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT u.first_name, u.last_name, u.name, COALESCE(u.email, u.contact_email) AS email,
                s.number, s.fee_group_id
         {SOURCE_SQL} AND NOT ({HELPS}) AND ({condition})
           AND ($3::uuid[] IS NULL OR s.user_id = ANY($3))
         ORDER BY s.number NULLS LAST, s.created_at"
    )))
    .bind(from)
    .bind(viewer)
    .bind(ids)
    .fetch_all(ctx.conn())
    .await?;
    // Also of those who are not asked: their number stays theirs
    let last: Option<i32> = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT GREATEST(last_seller_number,
                (SELECT max(number) FROM event_sellers WHERE event_id = $1))
         FROM events WHERE id = $1",
        from
    );
    let people = rows
        .into_iter()
        .map(|row| {
            let first = text(row.first_name);
            let last = text(row.last_name);
            // Accounts from before first and last name were asked apart
            let first = if first.is_none() && last.is_none() {
                text(row.name).map(|name| name.chars().take(50).collect())
            } else {
                first
            };
            Person {
                first_name: first,
                last_name: last,
                email: text(row.email).map(|email| normalize_email(&email)),
                phone: None,
                number: row.number,
                fee_group: row.fee_group_id,
            }
        })
        .collect();
    let added = add_people(ctx, event, viewer, people, true).await?;
    if keeps_seller_numbers(event) {
        keep_numbers_up_to(ctx, event.id, last.unwrap_or(0)).await?;
    }
    Ok(added)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PreviewArgs {
    from_event_id: Id,
    /// The bazaar they go to; none while it is still being set up
    event_id: Option<Id>,
}

/// What stands in the way of taking a seller over.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Conflict {
    /// On the list or a seller already
    Known,
    Excluded,
    /// They come along, but with a new number
    NumberTaken,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SourceSeller {
    user_id: Uuid,
    name: String,
    /// The number they had
    number: Option<i32>,
    /// Handed something in there
    active: bool,
    /// No address: created without an account instead of invited
    without_account: bool,
    conflict: Option<Conflict>,
}

/// The sellers of an earlier bazaar who can be taken over, by number, with what would go
/// differently for each (#418). The same rules as `add_people`, which asks again.
async fn preview_source(ctx: &mut Ctx, args: PreviewArgs) -> AppResult<Vec<SourceSeller>> {
    let (viewer, from) = event_roles::organizer_event(ctx, args.from_event_id.0).await?;
    ctx.read(Topic::Event(from.id));
    let target = match args.event_id {
        Some(id) => {
            ctx.read(Topic::Event(id.0));
            Some(event_roles::organizer_event(ctx, id.0).await?.1)
        }
        None => None,
    };
    #[derive(sqlx::FromRow)]
    struct Row {
        user_id: Uuid,
        name: Option<String>,
        first_name: Option<String>,
        last_name: Option<String>,
        email: Option<String>,
        number: Option<i32>,
        active: bool,
    }
    let rows: Vec<Row> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT s.user_id,
                COALESCE({FULL_NAME_SQL}, u.name) AS name, u.first_name, u.last_name,
                lower(btrim(COALESCE(u.email, u.contact_email))) AS email, s.number,
                ({HANDED_IN}) AS active
         {SOURCE_SQL} AND NOT ({HELPS}) AND ({COMES})
         ORDER BY s.number NULLS LAST, s.created_at LIMIT $3"
    )))
    .bind(from.id)
    .bind(viewer)
    .bind(MAX_LIST)
    .fetch_all(ctx.conn())
    .await?;
    let people: Vec<Person> = rows
        .iter()
        .map(|row| Person {
            first_name: text(row.first_name.clone()),
            last_name: text(row.last_name.clone()),
            email: row.email.clone(),
            phone: None,
            number: row.number,
            fee_group: None,
        })
        .collect();
    let known_walk_ins = match &target {
        Some(event) => known_walk_ins(&people, walk_ins_of(ctx, event.id).await?),
        None => HashSet::new(),
    };
    let (known, excluded, numbers) = match &target {
        Some(event) => (
            known_addresses(ctx, event.id).await?,
            excluded_addresses(ctx, event.id).await?,
            if keeps_seller_numbers(event) {
                numbers_in_use(ctx, event.id).await?
            } else {
                HashSet::new()
            },
        ),
        None => Default::default(),
    };
    Ok(rows
        .into_iter()
        .enumerate()
        .map(|(index, row)| SourceSeller {
            without_account: row.email.is_none(),
            conflict: match &row.email {
                Some(email) if excluded.contains(email) => Some(Conflict::Excluded),
                Some(email) if known.contains(email) => Some(Conflict::Known),
                None if known_walk_ins.contains(&index) => Some(Conflict::Known),
                _ if row.number.is_some_and(|n| numbers.contains(&n)) => {
                    Some(Conflict::NumberTaken)
                }
                _ => None,
            },
            user_id: row.user_id,
            name: row
                .name
                .filter(|name| !name.trim().is_empty())
                .or(row.email)
                .unwrap_or_default(),
            number: row.number,
            active: row.active,
        })
        .collect())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ReserveArgs {
    event_id: Id,
    /// None: until the bazaar is over
    until: Option<f64>,
}

/// Until when the numbers wait for the invited regulars (#418). After it they go to whoever
/// joins next; a regular who comes later keeps theirs if it is still free.
async fn reserve_numbers(ctx: &mut Ctx, args: ReserveArgs) -> AppResult<()> {
    let (_, event) = require_upcoming(ctx, args.event_id.0).await?;
    // Without the number on the labels there is nothing to promise
    if !keeps_seller_numbers(&event) {
        return Err(AppError::bad_request("invitation.noNumbers"));
    }
    store_numbers_until(ctx, &event, args.until).await
}

/// Stores the deadline, checked: ahead of now and before the bazaar is over.
pub async fn store_numbers_until(
    ctx: &mut Ctx,
    event: &Event,
    until: Option<f64>,
) -> AppResult<()> {
    if let Some(until) = until
        && !from_ms(until).is_some_and(|at| at > Utc::now() && at < event.end_date)
    {
        return Err(AppError::bad_request("invitation.numbersUntil"));
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE events SET features = CASE WHEN $2::float8 IS NULL
           THEN features - 'sellerNumbersUntil'
           ELSE jsonb_set(features, '{sellerNumbersUntil}', to_jsonb($2::float8)) END
         WHERE id = $1",
        event.id,
        until
    );
    ctx.touch(Topic::Event(event.id));
    Ok(())
}

/// The helpers of an earlier bazaar of the same organizer help here too, with the same
/// rights. Who also had items there sells here again, with the same number where the labels
/// show it; the others only help and get no number (#471).
pub async fn take_team(ctx: &mut Ctx, event: &Event, from: Uuid, viewer: Uuid) -> AppResult<()> {
    event_roles::organizer_event(ctx, from).await?;
    type Helper = (Uuid, Option<Vec<String>>, bool, Option<i32>);
    let helpers: Vec<Helper> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT user_id, permissions, sells, number FROM (
               SELECT h.user_id, h.permissions,
                 EXISTS (SELECT 1 FROM event_roles r WHERE r.event_id = $1
                           AND r.user_id = h.user_id AND {SELLS}) AS sells,
                 (SELECT number FROM event_sellers s
                  WHERE s.event_id = $1 AND s.user_id = h.user_id) AS number, h.created_at
               FROM (SELECT r.* {TEAM_SQL}) h) helpers
             ORDER BY number NULLS LAST, created_at"
    )))
    .bind(from)
    .bind(viewer)
    .fetch_all(ctx.conn())
    .await?;
    let numbered = keeps_seller_numbers(event);
    let highest = helpers
        .iter()
        .filter(|(_, _, sells, _)| *sells)
        .filter_map(|(_, _, _, number)| number.filter(|_| numbered))
        .max();
    keep_numbers_up_to(ctx, event.id, highest.unwrap_or(0)).await?;
    for (user, permissions, sells, number) in helpers {
        if sells {
            let number = match number.filter(|_| numbered) {
                Some(number) => number,
                None => super::seller_numbers::next_seller_number(ctx, event.id).await?,
            };
            sql_exec!(
                ctx.conn(),
                "INSERT INTO event_sellers (event_id, user_id, total_fee, commission_fee,
                   payout_amount, payout_received, number)
                 VALUES ($1, $2, 0, 0, 0, false, $3)",
                event.id,
                user,
                number
            );
            event_roles::add_role(ctx, event.id, user, Role::Seller).await?;
        }
        event_roles::add_role(ctx, event.id, user, Role::Coorganizer).await?;
        sql_exec!(
            ctx.conn(),
            "UPDATE event_roles SET permissions = $3
             WHERE event_id = $1 AND user_id = $2 AND role = 'coorganizer'",
            event.id,
            user,
            permissions
        );
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PlanArgs {
    event_id: Id,
    /// When the invitations not sent yet go out; a time gone by means now, none takes the
    /// plan back
    send_at: Option<f64>,
}

#[derive(Serialize)]
struct Count {
    count: u64,
}

async fn plan(ctx: &mut Ctx, args: PlanArgs) -> AppResult<Count> {
    let (_, event) = require_upcoming(ctx, args.event_id.0).await?;
    let now = Utc::now();
    let send_at = args
        .send_at
        .map(|ms| from_ms(ms).ok_or_else(|| AppError::bad_request("invitation.sendAt")))
        .transpose()?
        .map(|at| at.max(now));
    if send_at.is_some_and(|at| at >= event.end_date) {
        return Err(AppError::bad_request("invitation.sendAt"));
    }
    let result = sql_exec!(
        ctx.conn(),
        "UPDATE event_invitations SET send_at = $2
         WHERE event_id = $1 AND from_list AND closed_at IS NULL AND sent_at IS NULL
           AND declined_at IS NULL",
        event.id,
        send_at
    );
    if send_at.is_some_and(|at| at <= now) {
        send_due_now(ctx).await?;
    }
    ctx.touch(Topic::Event(event.id));
    Ok(Count {
        count: result.rows_affected(),
    })
}

/// Runs the job at once instead of with the next minute.
pub async fn send_due_now(ctx: &mut Ctx) -> sqlx::Result<()> {
    crate::jobs::enqueue(ctx.conn(), DUE_JOB, &json!({}), Utc::now()).await?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RemoveArgs {
    event_id: Id,
    invitation_ids: Vec<Id>,
}

/// Takes people off the list; the link of a mail already sent is void then, and their address
/// stays so that no second one goes out. Who joined stays a seller, so they stay on the list
/// too.
async fn remove(ctx: &mut Ctx, args: RemoveArgs) -> AppResult<Count> {
    let (_, event) = event_roles::organizer_event(ctx, args.event_id.0).await?;
    let ids: Vec<Uuid> = args.invitation_ids.iter().map(|id| id.0).collect();
    let sent = sql_exec!(
        ctx.conn(),
        "UPDATE event_invitations SET removed_at = now(), closed_at = now(), first_name = NULL,
           last_name = NULL, seller_number = NULL, fee_group_id = NULL
         WHERE event_id = $1 AND id = ANY($2) AND from_list AND closed_at IS NULL
           AND sent_at IS NOT NULL",
        event.id,
        &ids
    );
    let waiting = sql_exec!(
        ctx.conn(),
        "DELETE FROM event_invitations
         WHERE event_id = $1 AND id = ANY($2) AND from_list AND closed_at IS NULL",
        event.id,
        ids
    );
    ctx.touch(Topic::Event(event.id));
    Ok(Count {
        count: sent.rows_affected() + waiting.rows_affected(),
    })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NoArgs {}

/// The bazaars with invitations to send now. One waiting for its approval or publication is
/// looked at again every minute, so its invitations go out once it is open to others.
async fn find_due(ctx: &mut Ctx, _: NoArgs) -> AppResult<Vec<Uuid>> {
    let events = docs::events_where(
        ctx.conn(),
        "e.end_date > now() AND EXISTS (SELECT 1 FROM event_invitations i
           WHERE i.event_id = e.id AND i.closed_at IS NULL AND i.sent_at IS NULL
             AND i.declined_at IS NULL AND i.send_at <= $1)",
        Utc::now(),
    )
    .await?;
    Ok(events.iter().filter(|e| is_live(e)).map(|e| e.id).collect())
}

/// One mail to someone on the list, or to a single person who had to wait.
#[derive(sqlx::FromRow)]
struct Recipient {
    id: Uuid,
    email: String,
    from_list: bool,
    first_name: Option<String>,
    seller_number: Option<i32>,
    invited_by: Option<Uuid>,
    walk_in_id: Option<Uuid>,
}

/// Sends the next invitations of one bazaar. The rows are marked and the mails queued in this
/// one transaction, so each goes out once, however often the job runs.
async fn send_batch(ctx: &mut Ctx, args: EventArgs) -> AppResult<Count> {
    let Some(event) = docs::event(ctx.conn(), args.event_id.0).await? else {
        return Ok(Count { count: 0 });
    };
    if !is_live(&event) || event.end_date < Utc::now() {
        return Ok(Count { count: 0 });
    }
    let recipients: Vec<Recipient> = sqlx::query_as(
        "SELECT id, email, from_list, first_name, seller_number, invited_by, walk_in_id
         FROM event_invitations
         WHERE event_id = $1 AND closed_at IS NULL AND sent_at IS NULL
           AND declined_at IS NULL AND send_at <= now()
         ORDER BY seller_number NULLS LAST, id LIMIT $2 FOR UPDATE",
    )
    .bind(event.id)
    .bind(SEND_BATCH)
    .fetch_all(ctx.conn())
    .await?;
    let count = recipients.len() as u64;
    send(ctx, &event, recipients, false).await?;
    Ok(Count { count })
}

/// Asks once more who has not answered. The link of the first mail stays valid.
async fn remind(ctx: &mut Ctx, args: EventArgs) -> AppResult<Count> {
    let (_, event) = require_upcoming(ctx, args.event_id.0).await?;
    if !is_live(&event) {
        return Err(AppError::bad_request(if is_published(&event) {
            "invitation.notApproved"
        } else {
            "invitation.notPublished"
        }));
    }
    let recipients: Vec<Recipient> = sqlx::query_as(
        "SELECT id, email, from_list, first_name, seller_number, invited_by, walk_in_id
         FROM event_invitations
         WHERE event_id = $1 AND from_list AND closed_at IS NULL AND declined_at IS NULL
           AND reminded_at IS NULL AND sent_at < now() - make_interval(days => $2)
         ORDER BY seller_number NULLS LAST, id FOR UPDATE",
    )
    .bind(event.id)
    .bind(REMIND_AFTER_DAYS as i32)
    .fetch_all(ctx.conn())
    .await?;
    if recipients.is_empty() {
        return Err(AppError::bad_request("invitation.nobodyToRemind"));
    }
    let count = recipients.len() as u64;
    send(ctx, &event, recipients, true).await?;
    Ok(Count { count })
}

async fn send(
    ctx: &mut Ctx,
    event: &Event,
    recipients: Vec<Recipient>,
    reminder: bool,
) -> AppResult<()> {
    if recipients.is_empty() {
        return Ok(());
    }
    let now = Utc::now();
    let mut inviters: HashMap<Option<Uuid>, (Option<String>, Locale)> = HashMap::new();
    let mut ids = Vec::with_capacity(recipients.len());
    let mut hashes = Vec::with_capacity(recipients.len());
    let mut mails = Vec::with_capacity(recipients.len());
    let mut causes: HashMap<Uuid, i32> = HashMap::new();
    for (index, recipient) in recipients.into_iter().enumerate() {
        if let Entry::Vacant(entry) = inviters.entry(recipient.invited_by) {
            let inviter: Option<(Option<String>, Option<Locale>)> = sql_as!(
                fetch_optional,
                ctx.conn(),
                "SELECT name, locale FROM users WHERE id = $1",
                recipient.invited_by
            );
            let (name, locale) = inviter.unwrap_or_default();
            entry.insert((
                name_or_contact(name, &event.contact_info),
                locale.unwrap_or_default(),
            ));
        }
        let (inviter, locale) = &inviters[&recipient.invited_by];
        let token = new_token();
        let content = if recipient.from_list {
            let inviter = inviter.as_deref().unwrap_or(&event.title);
            invitation_mail(event, &recipient, inviter, &token, reminder, T(*locale))
        } else {
            let whom = match recipient.walk_in_id {
                Some(_) => Invitee::WalkIn,
                None => Invitee::Seller,
            };
            event_invitations::mail(event, whom, inviter.as_deref(), &token, T(*locale))
        };
        if let Some(inviter) = recipient.invited_by.filter(|_| recipient.from_list) {
            *causes.entry(inviter).or_default() += 1;
        }
        ids.push(recipient.id);
        hashes.push(token_hash(&token));
        mails.push((
            NotificationMail {
                user_id: None,
                to: recipient.email,
                subject: content.subject,
                heading: content.heading,
                paragraphs: content.paragraphs,
                details: content.details,
                detail_style: content.detail_style,
                entries: content.entries,
                link: content.link,
                more: content.more,
                footnote: content.footnote,
                moderation: content.moderation,
                locale: *locale,
                unsubscribe: None,
            },
            now + notifications::mail_gap(index as i64),
        ));
    }
    let sql = if reminder {
        "UPDATE event_invitations i SET reminded_at = now(), reminder_token_hash = t.hash
         FROM UNNEST($1::uuid[], $2::bytea[]) AS t(id, hash) WHERE i.id = t.id"
    } else {
        "UPDATE event_invitations i SET sent_at = now(), token_hash = t.hash
         FROM UNNEST($1::uuid[], $2::bytea[]) AS t(id, hash) WHERE i.id = t.id"
    };
    sqlx::query(sql)
        .bind(ids)
        .bind(hashes)
        .execute(ctx.conn())
        .await?;
    // A reminder does not count: one at most, to people counted before
    if !reminder {
        let (users, counts): (Vec<Uuid>, Vec<i32>) = causes.into_iter().unzip();
        sql_exec!(
            ctx.conn(),
            "INSERT INTO invitation_mails (user_id, mails)
             SELECT * FROM UNNEST($1::uuid[], $2::int4[])",
            users,
            counts
        );
    }
    crate::jobs::enqueue_many(ctx.conn(), NOTIFICATION_JOB, &mails).await?;
    ctx.touch(Topic::Event(event.id));
    Ok(())
}

fn invitation_mail(
    event: &Event,
    recipient: &Recipient,
    inviter: &str,
    token: &str,
    reminder: bool,
    t: T,
) -> Content {
    let until = event.resolved_features().seller_numbers_until;
    let number = recipient
        .seller_number
        .filter(|_| seller_numbers_wait(event, Utc::now()))
        .map(|number| number.to_string());
    let name = recipient.first_name.clone().unwrap_or_default();
    let values = [
        ("event", event.title.as_str()),
        ("name", inviter),
        ("firstName", name.as_str()),
    ];
    let key = |key: &str| {
        let kind = if reminder { "reminder" } else { "first" };
        format!("invitationList.{kind}.{key}")
    };
    let mut paragraphs = vec![t.t(&key("text"), &values)];
    if let Some(number) = &number {
        paragraphs.push(match until {
            Some(until) => {
                let date = format!("{}, {}", format_date(until, t.0), format_time(until));
                t.t(
                    "invitationList.numberUntil",
                    &[("number", number), ("date", &date)],
                )
            }
            None => t.t("invitationList.number", &[("number", number)]),
        });
    }
    // What the invitation is worth: a place before everyone else
    if let Some(opens) = event
        .resolved_features()
        .registration_starts_at
        .filter(|opens| *opens > Utc::now())
    {
        let date = format!("{}, {}", format_date(opens, t.0), format_time(opens));
        paragraphs.push(t.t("invitationList.early", &[("date", &date)]));
    }
    paragraphs.push(t.t("invitationList.next", &[]));
    let mut details = vec![
        Detail {
            label: t.t("reminder.bazaar", &[]),
            value: event.title.clone(),
        },
        Detail {
            label: t.t("invitation.when", &[]),
            value: format_range(event.start_date, Some(event.end_date), t.0),
        },
        Detail {
            label: t.t("reminder.location", &[]),
            value: event.place(),
        },
    ];
    if let Some(number) = number {
        details.push(Detail {
            label: t.t("reminder.yourNumber", &[]),
            value: number,
        });
    }
    Content {
        subject: t.t(&key("subject"), &values),
        heading: if name.is_empty() {
            t.t("invitationList.heading", &[])
        } else {
            t.t("invitationList.headingName", &values)
        },
        paragraphs,
        details,
        link: t.link("invitationList.link", format!("/invite/{token}")),
        footnote: Some(t.t("invitationList.footnote", &values)),
        ..Content::default()
    }
}

/// Minutely, and at once when the organizer sends now: each bazaar's mails in batches, each
/// in its own transaction.
pub fn due_job(state: AppState, _: Value) -> BoxFuture<'static, anyhow::Result<()>> {
    async move {
        let call = |name: &'static str, args: Value| {
            let state = state.clone();
            async move {
                crate::rpc::call(&state, None, name, args)
                    .await
                    .map_err(|err| anyhow::anyhow!("{err}"))
            }
        };
        let events: Vec<Uuid> =
            serde_json::from_value(call("invitationLists.findDue", json!({})).await?)?;
        for event in events {
            loop {
                let sent = call("invitationLists.sendBatch", json!({ "eventId": event })).await?;
                if sent["count"].as_i64().unwrap_or(0) < SEND_BATCH {
                    break;
                }
            }
        }
        Ok(())
    }
    .boxed()
}
