//! Event staffing and supplies. Only the organizer sees the roster. A seller or helper sees
//! aggregate availability and their own entries. Writes run in a serializable RPC.
//!
//! A shift may bring rights in the app. Who is put down by the organizer has them at once,
//! who signs up alone once the organizer releases them (`event_roles::sync_shift_rights`).
//! Fee groups with the assignment `Shifts` lower the fees by attended entries
//! (`volunteer_bonuses`).
//!
//! People without an account sign up through a link (`volunteer_guests`); every way into the
//! plan goes through `take_place`, so the limits hold for all of them together.
use super::{
    berlin_time::evening_before,
    docs, event_exclusions,
    event_roles::{self, Permission, Role},
    features::{EventFeatures, FeeGroupAssignment},
    fee_groups, sales,
};
use crate::{
    error::{AppError, AppResult},
    realtime::Topic,
    register,
    rpc::{Ctx, Registry},
    shape::Id,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::types::Json;
use std::collections::{BTreeMap, BTreeSet};
use uuid::Uuid;

pub fn register(registry: &mut Registry) {
    register!(registry, Query "volunteers.plan" => plan);
    register!(registry, Mutation "volunteers.change" => change);
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Args {
    event_id: Id,
    #[serde(default)]
    roster: bool,
}

#[derive(Serialize, Deserialize)]
struct Details {
    title: String,
    starts: i64,
    ends: i64,
    capacity: i32,
    supplies: bool,
    variants: BTreeMap<String, i32>,
    instructions: String,
    /// What who does the shift may do in the app
    #[serde(default)]
    permissions: Vec<Permission>,
    /// Sellers see it and sign up alone
    #[serde(default)]
    sellers: Option<bool>,
    /// People without an account sign up through the link
    #[serde(default)]
    external: Option<bool>,
}
#[derive(sqlx::FromRow, Serialize)]
pub struct Task {
    pub id: Uuid,
    pub title: String,
    pub starts: i64,
    pub ends: i64,
    pub capacity: i32,
    pub supplies: bool,
    pub variants: Json<BTreeMap<String, i32>>,
    pub instructions: String,
    pub permissions: Vec<String>,
    pub sellers: bool,
    pub external: bool,
}
#[derive(sqlx::FromRow, Serialize)]
#[serde(rename_all = "camelCase")]
struct Entry {
    id: Uuid,
    task_id: Uuid,
    user_id: Option<Uuid>,
    guest: Option<String>,
    /// Of who signed up through the link
    guest_email: Option<String>,
    variant: Option<String>,
    /// The team counts on it
    confirmed: bool,
    /// Was there (or brought it): counts for the lower fees
    attended: bool,
    /// The rights of the shift apply
    released: bool,
}
#[derive(Serialize)]
pub struct Slot {
    #[serde(flatten)]
    pub task: Task,
    pub taken: usize,
    pub counts: BTreeMap<String, usize>,
}
impl Slot {
    /// Places left of a variety, or in total
    pub fn left(&self, variant: Option<&str>) -> i64 {
        let total = i64::from(self.task.capacity) - self.taken as i64;
        let taken = |name: &str| self.counts.get(name).copied().unwrap_or(0) as i64;
        let left = |name: &str, limit: i32| (i64::from(limit) - taken(name)).max(0);
        let variants = &self.task.variants;
        match variant {
            Some(name) => variants
                .get(name)
                .map_or(0, |limit| total.min(left(name, *limit))),
            None if variants.is_empty() => total,
            // Less than the total when the varieties together allow less
            None => total.min(variants.iter().map(|(name, n)| left(name, *n)).sum()),
        }
        .max(0)
    }
}
#[derive(Serialize, Default)]
struct Plan {
    tasks: Vec<Slot>,
    entries: Vec<Entry>,
}

async fn access(ctx: &mut Ctx, event: Uuid) -> AppResult<(Uuid, bool)> {
    let uid = ctx.require_user()?;
    let manager = event_roles::has_role_or_admin(ctx.conn(), event, uid, Role::Organizer).await?;
    if !manager && !event_roles::takes_part(ctx.conn(), event, uid).await? {
        return Err(denied());
    }
    Ok((uid, manager))
}
fn denied() -> AppError {
    AppError::forbidden("auth.forbidden")
}
pub fn invalid() -> AppError {
    AppError::bad_request("volunteers.invalid")
}
pub fn conflict() -> AppError {
    AppError::bad_request("volunteers.conflict")
}

async fn plan(ctx: &mut Ctx, args: Args) -> AppResult<Plan> {
    let event = args.event_id.0;
    let (uid, manager) = access(ctx, event).await?;
    ctx.read(Topic::Event(event));
    ctx.read(Topic::User(uid));
    let on = docs::event(ctx.conn(), event)
        .await?
        .is_some_and(|event| event.resolved_features().volunteer_plan);
    if !on {
        return Ok(Plan::default());
    }
    let whole = manager && args.roster;
    // Even an organizer who is also selling sees just their own commitments
    // on the seller page. Never load other names for a seller's request.
    let entries: Vec<Entry> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT e.*, g.email AS guest_email FROM volunteer_entries e
         LEFT JOIN volunteer_guests g ON g.id=e.guest_id
         WHERE e.event_id=$1 AND ($2 OR e.user_id=$3) ORDER BY e.id",
        event,
        whole,
        uid
    );
    let mut tasks = slots(ctx, event).await?;
    // A task kept from the sellers shows only to who was put down for it
    tasks.retain(|slot| {
        whole || slot.task.sellers || entries.iter().any(|entry| entry.task_id == slot.task.id)
    });
    Ok(Plan { tasks, entries })
}

/// The tasks of a bazaar in order, with how many places are taken.
pub async fn slots(ctx: &mut Ctx, event: Uuid) -> sqlx::Result<Vec<Slot>> {
    let tasks: Vec<Task> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT * FROM volunteer_tasks WHERE event_id=$1 ORDER BY starts,title,id",
        event
    );
    let counts: Vec<(Uuid, Option<String>, i64)> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT task_id, variant, count(*) FROM volunteer_entries
         WHERE event_id=$1 GROUP BY task_id, variant",
        event
    );
    let mut slots: Vec<_> = tasks
        .into_iter()
        .map(|task| Slot {
            task,
            taken: 0,
            counts: BTreeMap::new(),
        })
        .collect();
    let mut by_task: BTreeMap<_, _> = slots.iter_mut().map(|s| (s.task.id, s)).collect();
    for (task, variant, n) in counts {
        if let Some(slot) = by_task.get_mut(&task) {
            slot.taken += n as usize;
            if let Some(name) = variant {
                slot.counts.insert(name, n as usize);
            }
        }
    }
    Ok(slots)
}

/// The task, locked: who takes a place in it waits for who came first.
pub async fn lock_task(ctx: &mut Ctx, event: Uuid, id: Uuid) -> sqlx::Result<Option<Task>> {
    Ok(sql_as!(
        fetch_optional,
        ctx.conn(),
        "SELECT * FROM volunteer_tasks WHERE event_id=$1 AND id=$2 FOR UPDATE",
        event,
        id
    ))
}

/// Who takes a place in the plan.
pub enum Helper<'a> {
    Seller(Uuid),
    /// Written down by the team, without an account
    Name(&'a str),
    /// Signed up through the link, with an address that is theirs
    Guest {
        id: Uuid,
        name: &'a str,
        email: &'a str,
    },
}

/// The one way into the plan: checks the places left, in total and of the variety, and that
/// the person is not busy at that time. False when it does not fit. The task has to be locked.
pub async fn take_place(
    ctx: &mut Ctx,
    event: Uuid,
    task: &Task,
    helper: Helper<'_>,
    variant: Option<&str>,
    alone: bool,
    released: bool,
) -> AppResult<bool> {
    let limit = match variant {
        Some(v) => *task.variants.get(v).ok_or_else(invalid)?,
        None if task.variants.is_empty() => task.capacity,
        None => return Err(invalid()),
    };
    let (user, guest, guest_id, email) = match helper {
        Helper::Seller(user) => {
            let email: Option<String> = sql_scalar!(
                fetch_one,
                ctx.conn(),
                "SELECT lower(btrim(email)) FROM users WHERE id=$1",
                user
            );
            (Some(user), None, None, email)
        }
        Helper::Name(name) => (None, Some(name), None, None),
        Helper::Guest { id, name, email } => (None, Some(name), Some(id), Some(email.to_owned())),
    };
    let (total, selected): (i64, i64) = sql_as!(
        fetch_one,
        ctx.conn(),
        "SELECT count(*),count(*) FILTER(WHERE variant IS NOT DISTINCT FROM $2) FROM volunteer_entries WHERE task_id=$1",
        task.id,
        variant
    );
    // Names written down by hand are one person each; with an address, the address counts,
    // also when the same person signed up once with and once without their account
    let busy: bool = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT EXISTS(SELECT FROM volunteer_entries e JOIN volunteer_tasks t ON t.id=e.task_id
         LEFT JOIN users u ON u.id=e.user_id LEFT JOIN volunteer_guests g ON g.id=e.guest_id
         WHERE e.event_id=$1
           AND (e.user_id=$2 OR g.email=$8 OR lower(btrim(u.email))=$8
                OR ($8 IS NULL AND e.guest_id IS NULL AND lower(e.guest)=lower($3)))
           AND (t.id=$4 OR (NOT t.supplies AND NOT $5 AND t.starts<$6 AND t.ends>$7)))",
        event,
        user,
        guest,
        task.id,
        task.supplies,
        task.ends,
        task.starts,
        &email
    );
    if busy || total >= i64::from(task.capacity) || selected >= i64::from(limit) {
        return Ok(false);
    }
    // Who signs up the evening before knows it already; who is put down by the
    // organizer still gets the mail
    let starts = DateTime::from_timestamp_millis(task.starts).ok_or_else(invalid)?;
    let reminded_for = (alone && Utc::now() >= evening_before(starts)).then_some(task.starts);
    sql_exec!(
        ctx.conn(),
        "INSERT INTO volunteer_entries(event_id,task_id,user_id,guest,guest_id,variant,reminded_for,released,confirmed)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
        event,
        task.id,
        user,
        guest,
        guest_id,
        variant,
        reminded_for,
        released,
        // Whom the team puts down needs no yes of the team
        !alone
    );
    Ok(true)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Change {
    event_id: Id,
    action: Action,
}
#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum Action {
    Add {
        tasks: Vec<Details>,
    },
    Edit {
        id: Uuid,
        task: Details,
    },
    Delete {
        id: Uuid,
    },
    Join {
        id: Uuid,
        seller: Option<Uuid>,
        guest: Option<String>,
        variant: Option<String>,
    },
    Leave {
        id: Uuid,
    },
    Confirm {
        id: Uuid,
        confirmed: bool,
    },
    /// Was there: from the start of the shift on
    Attend {
        id: Uuid,
        attended: bool,
    },
    Release {
        id: Uuid,
        released: bool,
    },
    /// Opens tasks to people without an account, or closes them
    External {
        ids: Vec<Uuid>,
        external: bool,
    },
}

pub fn valid_name(s: &str) -> bool {
    !s.trim().is_empty() && s.trim() == s && s.chars().count() <= 100
}
fn validate(t: &Details) -> AppResult<()> {
    if !valid_name(&t.title)
        || t.instructions.len() > 2000
        || !(1..=999).contains(&t.capacity)
        || t.starts >= t.ends
        || t.starts < 0
        || t.ends > 253402300799999
        || (!t.supplies && !t.variants.is_empty())
        || (t.supplies && !t.permissions.is_empty())
        || t.variants.len() > 50
        || t.variants
            .iter()
            .any(|(s, n)| !valid_name(s) || !(1..=999).contains(n))
    {
        return Err(invalid());
    }
    Ok(())
}

async fn change(ctx: &mut Ctx, args: Change) -> AppResult<()> {
    let event = args.event_id.0;
    let (uid, manager) = access(ctx, event).await?;
    let bazaar = docs::require_event(ctx, event).await?;
    if !manager
        && !matches!(
            args.action,
            Action::Join {
                seller: None,
                guest: None,
                ..
            } | Action::Leave { .. }
        )
    {
        return Err(denied());
    }
    if !bazaar.resolved_features().volunteer_plan {
        return Err(AppError::bad_request("volunteers.off"));
    }
    // Whose fees and whose rights in the app may be others now
    let mut affected = BTreeSet::new();
    let mut rights = BTreeSet::new();
    match args.action {
        Action::Add { tasks } => {
            let n: i64 = sql_scalar!(
                fetch_one,
                ctx.conn(),
                "SELECT count(*) FROM volunteer_tasks WHERE event_id=$1",
                event
            );
            if tasks.is_empty() || tasks.len() + n as usize > 250 {
                return Err(invalid());
            }
            for t in tasks {
                validate(&t)?;
                sql_exec!(
                    ctx.conn(),
                    "INSERT INTO volunteer_tasks(event_id,title,starts,ends,capacity,supplies,variants,instructions,permissions,sellers,external) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)",
                    event,
                    t.title,
                    t.starts,
                    t.ends,
                    t.capacity,
                    t.supplies,
                    Json(t.variants),
                    t.instructions,
                    event_roles::permission_names(&t.permissions),
                    t.sellers.unwrap_or(true),
                    t.external.unwrap_or(false)
                );
            }
        }
        Action::Edit { id, task: t } => {
            validate(&t)?;
            // Occupied tasks retain their time, kind and variants so existing promises stay valid.
            let updated: Option<Uuid> = sql_scalar!(
                fetch_optional, ctx.conn(),
                "UPDATE volunteer_tasks
                 SET title=$3, starts=$4, ends=$5, capacity=$6, supplies=$7, variants=$8, instructions=$9,
                   permissions=$10, sellers=COALESCE($11,sellers),
                   external=COALESCE($12,external)
                 WHERE event_id=$1 AND id=$2
                   AND $6::integer >= (SELECT count(*) FROM volunteer_entries WHERE task_id=$2)
                   AND ((starts=$4 AND ends=$5 AND supplies=$7 AND variants=$8)
                        OR NOT EXISTS(SELECT FROM volunteer_entries WHERE task_id=$2))
                 RETURNING id",
                event,id,t.title,t.starts,t.ends,t.capacity,t.supplies,Json(t.variants),t.instructions,
                event_roles::permission_names(&t.permissions),t.sellers,t.external
            );
            updated.ok_or_else(conflict)?;
            // Who is released for the shift has its new rights at once
            let released: Vec<Uuid> = sql_scalar!(
                fetch_all,
                ctx.conn(),
                "SELECT user_id FROM volunteer_entries
                 WHERE task_id=$1 AND released AND user_id IS NOT NULL",
                id
            );
            rights.extend(released);
        }
        Action::Delete { id } => {
            let removed: Option<Uuid> = sql_scalar!(
                fetch_optional,
                ctx.conn(),
                "DELETE FROM volunteer_tasks WHERE event_id=$1 AND id=$2 AND NOT EXISTS(SELECT FROM volunteer_entries WHERE task_id=$2) RETURNING id",
                event,
                id
            );
            removed.ok_or_else(conflict)?;
        }
        Action::Join {
            id,
            seller,
            guest,
            variant,
        } => {
            let task = lock_task(ctx, event, id).await?.ok_or_else(invalid)?;
            if !manager && (!task.sellers || task.starts <= Utc::now().timestamp_millis()) {
                return Err(conflict());
            }
            let user = seller.unwrap_or(uid);
            let helper = match &guest {
                Some(name) if seller.is_none() && valid_name(name) => Helper::Name(name),
                Some(_) => return Err(invalid()),
                None => {
                    if !event_roles::takes_part(ctx.conn(), event, user).await? {
                        return Err(invalid());
                    }
                    event_exclusions::assert_not_excluded(ctx.conn(), event, user).await?;
                    rights.insert(user);
                    Helper::Seller(user)
                }
            };
            let alone = guest.is_none() && user == uid;
            let variant = variant.as_deref();
            if !take_place(ctx, event, &task, helper, variant, alone, manager).await? {
                return Err(conflict());
            }
        }
        Action::Leave { id } => {
            let removed: Option<Option<Uuid>> = sql_scalar!(
                fetch_optional,
                ctx.conn(),
                "DELETE FROM volunteer_entries e USING volunteer_tasks t WHERE e.event_id=$1 AND e.id=$2 AND t.id=e.task_id AND NOT e.attended AND ($3 OR (e.user_id=$4 AND t.starts>$5)) RETURNING e.user_id",
                event,
                id,
                manager,
                uid,
                Utc::now().timestamp_millis()
            );
            rights.extend(removed.ok_or_else(conflict)?);
        }
        Action::Confirm { id, confirmed } => {
            // Taking the promise back also takes back that they were there, and the lower fees
            let row: Option<(Option<Uuid>, bool)> = sql_as!(
                fetch_optional,
                ctx.conn(),
                "UPDATE volunteer_entries e SET confirmed=$3, attended=$3 AND old.attended
                 FROM volunteer_entries old
                 WHERE e.event_id=$1 AND e.id=$2 AND old.id=e.id
                 RETURNING e.user_id, old.attended AND NOT $3",
                event,
                id,
                confirmed
            );
            if let (Some(user), true) = row.ok_or_else(invalid)? {
                affected.insert(user);
            }
        }
        Action::Attend { id, attended } => {
            let row: Option<(Option<Uuid>, i64)> = sql_as!(
                fetch_optional,
                ctx.conn(),
                "UPDATE volunteer_entries e SET attended=$3, confirmed=e.confirmed OR $3
                 FROM volunteer_tasks t
                 WHERE e.event_id=$1 AND e.id=$2 AND t.id=e.task_id
                 RETURNING e.user_id, t.starts",
                event,
                id,
                attended
            );
            let (user, starts) = row.ok_or_else(invalid)?;
            if attended && starts > Utc::now().timestamp_millis() {
                return Err(AppError::bad_request("volunteers.notStarted"));
            }
            affected.extend(user);
        }
        Action::Release { id, released } => {
            let user: Option<Uuid> = sql_scalar!(
                fetch_optional,
                ctx.conn(),
                "UPDATE volunteer_entries SET released=$3
                 WHERE event_id=$1 AND id=$2 AND user_id IS NOT NULL RETURNING user_id",
                event,
                id,
                released
            );
            let user = user.ok_or_else(invalid)?;
            event_exclusions::assert_not_excluded(ctx.conn(), event, user).await?;
            rights.insert(user);
        }
        Action::External { ids, external } => {
            let ids: BTreeSet<Uuid> = ids.into_iter().collect();
            let changed = sql_exec!(
                ctx.conn(),
                "UPDATE volunteer_tasks SET external=$3 WHERE event_id=$1 AND id=ANY($2)",
                event,
                ids.iter().copied().collect::<Vec<_>>(),
                external
            );
            if changed.rows_affected() != ids.len() as u64 {
                return Err(invalid());
            }
        }
    }
    for user in rights {
        event_roles::sync_shift_rights(ctx, event, user).await?;
    }
    for seller in affected {
        sales::lock_seller_fees(ctx.conn(), event, seller).await?;
        event_roles::assert_vendor_not_paid_out(ctx.conn(), event, seller).await?;
        fee_groups::reprice_seller_sales(ctx.conn(), &bazaar, seller).await?;
        ctx.touch(Topic::User(seller));
    }
    ctx.touch(Topic::Event(event));
    Ok(())
}

/// The plan cannot be switched off while somebody is signed up: their rights and fees
/// depend on it, and they would no longer see where they help.
pub async fn assert_unused(ctx: &mut Ctx, event: Uuid) -> AppResult<()> {
    let used: bool = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT EXISTS(SELECT FROM volunteer_entries WHERE event_id=$1)",
        event
    );
    if used {
        return Err(AppError::bad_request("volunteers.inUse"));
    }
    Ok(())
}

/// Books the sales of the volunteers anew when the steps by finished shifts changed after
/// some were there, e.g. a bonus decided after the bazaar.
pub async fn fees_changed(ctx: &mut Ctx, old: &docs::Event, new: &EventFeatures) -> AppResult<()> {
    let steps = |features: &EventFeatures| -> Vec<_> {
        let groups = features.fee_groups.iter().cloned();
        groups
            .filter(|group| group.assignment == FeeGroupAssignment::Shifts)
            .collect()
    };
    if steps(&old.resolved_features()) == steps(new) {
        return Ok(());
    }
    let Some(event) = docs::event(ctx.conn(), old.id).await? else {
        return Ok(());
    };
    let sellers: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT DISTINCT n.user_id FROM volunteer_entries n
         JOIN event_sellers s ON s.event_id=n.event_id AND s.user_id=n.user_id
         WHERE n.event_id=$1 AND n.attended AND NOT s.payout_received",
        event.id
    );
    for seller in sellers {
        sales::lock_seller_fees(ctx.conn(), event.id, seller).await?;
        fee_groups::reprice_seller_sales(ctx.conn(), &event, seller).await?;
        ctx.touch(Topic::User(seller));
    }
    Ok(())
}

/// The plan follows a bazaar moved to another day, at the same times of day: sign-ups lock
/// a shift's time, and nobody may be reminded of the old date.
pub async fn move_with_event(
    ctx: &mut Ctx,
    event: Uuid,
    from: DateTime<Utc>,
    to: DateTime<Utc>,
) -> sqlx::Result<()> {
    let day = |time: DateTime<Utc>| time.with_timezone(&chrono_tz::Europe::Berlin).date_naive();
    let days = (day(to) - day(from)).num_days() as i32;
    // A bazaar that has begun keeps its plan: it tells who helped when
    if days == 0 || from <= Utc::now() {
        return Ok(());
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE volunteer_tasks SET
           starts = (extract(epoch FROM (to_timestamp(starts / 1000.0) AT TIME ZONE 'Europe/Berlin'
                     + make_interval(days => $2)) AT TIME ZONE 'Europe/Berlin') * 1000)::bigint,
           ends = (extract(epoch FROM (to_timestamp(ends / 1000.0) AT TIME ZONE 'Europe/Berlin'
                   + make_interval(days => $2)) AT TIME ZONE 'Europe/Berlin') * 1000)::bigint
         WHERE event_id = $1",
        event,
        days
    );
    Ok(())
}
