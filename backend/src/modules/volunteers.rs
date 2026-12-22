//! Event staffing and supplies. Only the organizer sees the roster. A seller sees
//! aggregate availability and their own entries. Writes run in a serializable RPC.
use super::{
    berlin_time::evening_before,
    docs, event_exclusions,
    event_roles::{self, Role},
    features::FeeGroupAssignment,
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
}
#[derive(sqlx::FromRow, Serialize)]
struct Task {
    id: Uuid,
    title: String,
    starts: i64,
    ends: i64,
    capacity: i32,
    supplies: bool,
    variants: Json<BTreeMap<String, i32>>,
    instructions: String,
}
#[derive(sqlx::FromRow, Serialize)]
#[serde(rename_all = "camelCase")]
struct Entry {
    id: Uuid,
    task_id: Uuid,
    user_id: Option<Uuid>,
    guest: Option<String>,
    variant: Option<String>,
    confirmed: bool,
}
#[derive(sqlx::FromRow, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Reward {
    supplies: bool,
    minimum: i32,
    group_id: String,
}
#[derive(Serialize)]
struct Slot {
    #[serde(flatten)]
    task: Task,
    taken: usize,
    counts: BTreeMap<String, usize>,
}
#[derive(Serialize)]
struct Plan {
    tasks: Vec<Slot>,
    entries: Vec<Entry>,
    rewards: Vec<Reward>,
}

async fn access(ctx: &mut Ctx, event: Uuid) -> AppResult<(Uuid, bool)> {
    let uid = ctx.require_user()?;
    let manager = event_roles::has_role_or_admin(ctx.conn(), event, uid, Role::Organizer).await?;
    if !manager && !event_roles::has_role(ctx.conn(), event, uid, Role::Seller).await? {
        return Err(denied());
    }
    Ok((uid, manager))
}
fn denied() -> AppError {
    AppError::forbidden("auth.forbidden")
}
fn invalid() -> AppError {
    AppError::bad_request("volunteers.invalid")
}
fn conflict() -> AppError {
    AppError::bad_request("volunteers.conflict")
}

async fn plan(ctx: &mut Ctx, args: Args) -> AppResult<Plan> {
    let event = args.event_id.0;
    let (uid, manager) = access(ctx, event).await?;
    ctx.read(Topic::Event(event));
    ctx.read(Topic::User(uid));
    let tasks: Vec<Task> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT * FROM volunteer_tasks WHERE event_id=$1 ORDER BY starts,title,id",
        event
    );
    // Even an organizer who is also selling sees just their own commitments
    // on the seller page. Never load other names for a seller's request.
    let entries: Vec<Entry> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT * FROM volunteer_entries WHERE event_id=$1 AND ($2 OR user_id=$3) ORDER BY id",
        event,
        manager && args.roster,
        uid
    );
    let counts: Vec<(Uuid, Option<String>, i64)> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT task_id, variant, count(*) FROM volunteer_entries
         WHERE event_id=$1 GROUP BY task_id, variant",
        event
    );
    let rewards = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT * FROM volunteer_rewards WHERE event_id=$1 ORDER BY supplies,minimum",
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
    Ok(Plan {
        tasks: slots,
        entries,
        rewards,
    })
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
        rules: Option<Vec<Reward>>,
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
    Rewards {
        rules: Vec<Reward>,
    },
}

fn valid_name(s: &str) -> bool {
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
    let bazaar = docs::event(ctx.conn(), event)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.event"))?;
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
    let mut affected = BTreeSet::new();
    let mut rewards = None;
    match args.action {
        Action::Add { tasks, rules } => {
            rewards = rules;
            let n: i64 = sql_scalar!(
                fetch_one,
                ctx.conn(),
                "SELECT count(*) FROM volunteer_tasks WHERE event_id=$1",
                event
            );
            if (rewards.is_some() && n != 0) || tasks.is_empty() || tasks.len() + n as usize > 250 {
                return Err(invalid());
            }
            for t in tasks {
                validate(&t)?;
                sql_exec!(
                    ctx.conn(),
                    "INSERT INTO volunteer_tasks(event_id,title,starts,ends,capacity,supplies,variants,instructions) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
                    event,
                    t.title,
                    t.starts,
                    t.ends,
                    t.capacity,
                    t.supplies,
                    Json(t.variants),
                    t.instructions
                );
            }
        }
        Action::Edit { id, task: t } => {
            validate(&t)?;
            // Occupied tasks retain their time, kind and variants so existing promises stay valid.
            let updated: Option<Uuid> = sql_scalar!(
                fetch_optional, ctx.conn(),
                "UPDATE volunteer_tasks
                 SET title=$3, starts=$4, ends=$5, capacity=$6, supplies=$7, variants=$8, instructions=$9
                 WHERE event_id=$1 AND id=$2
                   AND $6::integer >= (SELECT count(*) FROM volunteer_entries WHERE task_id=$2)
                   AND ((starts=$4 AND ends=$5 AND supplies=$7 AND variants=$8)
                        OR NOT EXISTS(SELECT FROM volunteer_entries WHERE task_id=$2))
                 RETURNING id",
                event,id,t.title,t.starts,t.ends,t.capacity,t.supplies,Json(t.variants),t.instructions
            );
            updated.ok_or_else(conflict)?;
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
            let task: Task = sql_as!(
                fetch_optional,
                ctx.conn(),
                "SELECT * FROM volunteer_tasks WHERE event_id=$1 AND id=$2 FOR UPDATE",
                event,
                id
            )
            .ok_or_else(invalid)?;
            if !manager && task.starts <= Utc::now().timestamp_millis() {
                return Err(conflict());
            }
            let user = if let Some(name) = &guest {
                if seller.is_some() || !valid_name(name) {
                    return Err(invalid());
                }
                None
            } else {
                let user = seller.unwrap_or(uid);
                if !event_roles::has_role(ctx.conn(), event, user, Role::Seller).await? {
                    return Err(invalid());
                }
                event_exclusions::assert_not_excluded(ctx.conn(), event, user).await?;
                Some(user)
            };
            let limit = match &variant {
                Some(v) => *task.variants.get(v).ok_or_else(invalid)?,
                None if task.variants.is_empty() => task.capacity,
                _ => return Err(invalid()),
            };
            let (total, selected): (i64, i64) = sql_as!(
                fetch_one,
                ctx.conn(),
                "SELECT count(*),count(*) FILTER(WHERE variant IS NOT DISTINCT FROM $2) FROM volunteer_entries WHERE task_id=$1",
                id,
                &variant
            );
            let busy: bool = sql_scalar!(
                fetch_one,ctx.conn(),
                "SELECT EXISTS(SELECT FROM volunteer_entries e JOIN volunteer_tasks t ON t.id=e.task_id
                 WHERE e.event_id=$1 AND (e.user_id=$2 OR lower(e.guest)=lower($3))
                   AND (t.id=$4 OR (NOT t.supplies AND NOT $5 AND t.starts<$6 AND t.ends>$7)))",
                event,user,&guest,id,task.supplies,task.ends,task.starts
            );
            if busy || total >= i64::from(task.capacity) || selected >= i64::from(limit) {
                return Err(conflict());
            }
            // Who signs up the evening before knows it already; who is put down by the
            // organizer still gets the mail
            let starts = DateTime::from_timestamp_millis(task.starts).ok_or_else(invalid)?;
            let reminded_for =
                (user == Some(uid) && Utc::now() >= evening_before(starts)).then_some(task.starts);
            sql_exec!(
                ctx.conn(),
                "INSERT INTO volunteer_entries(event_id,task_id,user_id,guest,variant,reminded_for) VALUES ($1,$2,$3,$4,$5,$6)",
                event,
                id,
                user,
                guest,
                variant,
                reminded_for
            );
        }
        Action::Leave { id } => {
            let removed: Option<Uuid> = sql_scalar!(
                fetch_optional,
                ctx.conn(),
                "DELETE FROM volunteer_entries e USING volunteer_tasks t WHERE e.event_id=$1 AND e.id=$2 AND t.id=e.task_id AND NOT e.confirmed AND ($3 OR (e.user_id=$4 AND t.starts>$5)) RETURNING e.id",
                event,
                id,
                manager,
                uid,
                Utc::now().timestamp_millis()
            );
            removed.ok_or_else(conflict)?;
        }
        Action::Confirm { id, confirmed } => {
            let row: Option<(Option<Uuid>,)> = sql_as!(
                fetch_optional,
                ctx.conn(),
                "UPDATE volunteer_entries SET confirmed=$3 WHERE event_id=$1 AND id=$2 RETURNING user_id",
                event,
                id,
                confirmed
            );
            if let Some(user) = row.ok_or_else(invalid)?.0 {
                affected.insert(user);
            }
        }
        Action::Rewards { rules } => rewards = Some(rules),
    }
    if let Some(rules) = rewards {
        let groups = bazaar.resolved_features().fee_groups;
        let mut seen = BTreeSet::new();
        if rules.len() > 16 {
            return Err(invalid());
        }
        sql_exec!(
            ctx.conn(),
            "DELETE FROM volunteer_rewards WHERE event_id=$1",
            event
        );
        for rule in rules {
            if !(1..=250).contains(&rule.minimum)
                || !seen.insert((rule.supplies, rule.minimum))
                || !groups.iter().any(|g| {
                    g.id == rule.group_id && g.assignment != FeeGroupAssignment::SelfDeclared
                })
            {
                return Err(invalid());
            }
            sql_exec!(
                ctx.conn(),
                "INSERT INTO volunteer_rewards(event_id,supplies,minimum,group_id) VALUES($1,$2,$3,$4)",
                event,
                rule.supplies,
                rule.minimum,
                rule.group_id
            );
        }
        let users: Vec<Uuid> = sql_scalar!(
            fetch_all,
            ctx.conn(),
            "SELECT DISTINCT user_id FROM volunteer_entries WHERE event_id=$1 AND confirmed AND user_id IS NOT NULL",
            event
        );
        affected.extend(users);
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
