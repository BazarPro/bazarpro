//! Background jobs and cron jobs.
//!
//! `enqueue` writes the job in the caller's transaction, like `ctx.scheduler.runAfter`:
//! a mutation that rolls back schedules nothing. Every instance with `RUN_WORKERS` runs a
//! worker; Postgres row locks make sure each job and each cron slot runs only once.
//!
//! Each instance runs `JOB_WORKERS` jobs at the same time, at most a quarter of
//! `DATABASE_MAX_CONNECTIONS`, so batch jobs never take the mutation permits of the cash desk.
//! Urgent kinds (codes that expire) go first, and one more worker runs only them, so they
//! never wait behind a mass mailing, a slow mail server or the nightly retention run (#271).
//!
//! A running job holds a lease: its worker renews `locked_until` while the handler runs.
//! Only a job whose worker stopped renewing (crashed instance) is taken over by another
//! worker, so a long job does not run twice (#142).

use std::collections::HashMap;
use std::str::FromStr;
use std::time::Duration;

use chrono::{DateTime, Utc};
use croner::Cron;
use futures::FutureExt;
use futures::future::BoxFuture;
use serde::Serialize;
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

use crate::AppState;

const IDLE_POLL: Duration = Duration::from_secs(1);
const CRON_TICK: Duration = Duration::from_secs(20);

/// How long a running job may still take after the shutdown signal. A job that is not done
/// by then is stopped and unlocked, so another instance runs it right away instead of after
/// the lease. Shorter than the shutdown limit in main.rs, so the unlock gets through.
pub const SHUTDOWN_GRACE: Duration = Duration::from_secs(5);

/// How long a job stays locked without renewal, and how often its worker renews the lock.
#[derive(Clone, Copy, Debug)]
pub struct Lease {
    /// After this time without renewal another instance takes the job over.
    pub timeout: Duration,
    pub renew_every: Duration,
}

impl Lease {
    pub const DEFAULT: Lease = Lease {
        timeout: Duration::from_secs(300),
        renew_every: Duration::from_secs(60),
    };
}

pub type Handler = fn(AppState, serde_json::Value) -> BoxFuture<'static, anyhow::Result<()>>;

/// Job kinds this instance can run.
#[derive(Clone, Default)]
pub struct Registry {
    handlers: HashMap<&'static str, Handler>,
    /// Run before all other due jobs and by a worker of their own
    urgent: Vec<&'static str>,
}

impl Registry {
    pub fn register(mut self, kind: &'static str, handler: Handler) -> Self {
        self.handlers.insert(kind, handler);
        self
    }

    /// Registers a kind that must not wait, e.g. a mail with a code that expires.
    pub fn register_urgent(mut self, kind: &'static str, handler: Handler) -> Self {
        self.urgent.push(kind);
        self.register(kind, handler)
    }

    /// Only the urgent kinds, for the worker that keeps them from waiting.
    fn urgent_only(&self) -> Self {
        Self {
            handlers: self
                .handlers
                .iter()
                .filter(|(kind, _)| self.urgent.contains(kind))
                .map(|(kind, handler)| (*kind, *handler))
                .collect(),
            urgent: self.urgent.clone(),
        }
    }

    pub fn contains(&self, kind: &str) -> bool {
        self.handlers.contains_key(kind)
    }
}

/// Schedules a job, like `ctx.scheduler.runAfter(delay, …)`. Returns its ID for `cancel`.
pub async fn enqueue(
    conn: &mut PgConnection,
    kind: &str,
    payload: &impl Serialize,
    run_at: DateTime<Utc>,
) -> sqlx::Result<Uuid> {
    let payload = serde_json::to_value(payload).map_err(|err| sqlx::Error::Encode(err.into()))?;
    sqlx::query_scalar("INSERT INTO jobs (kind, payload, run_at) VALUES ($1, $2, $3) RETURNING id")
        .bind(kind)
        .bind(payload)
        .bind(run_at)
        .fetch_one(conn)
        .await
}

/// Schedules several jobs of one kind in a single insert, each at its own time.
pub async fn enqueue_many<P: Serialize>(
    conn: &mut PgConnection,
    kind: &str,
    jobs: &[(P, DateTime<Utc>)],
) -> sqlx::Result<()> {
    if jobs.is_empty() {
        return Ok(());
    }
    let mut payloads = Vec::with_capacity(jobs.len());
    let mut run_ats = Vec::with_capacity(jobs.len());
    for (payload, run_at) in jobs {
        payloads
            .push(serde_json::to_value(payload).map_err(|err| sqlx::Error::Encode(err.into()))?);
        run_ats.push(*run_at);
    }
    sql_exec!(conn, "INSERT INTO jobs (kind, payload, run_at)
         SELECT $1, payload, run_at FROM UNNEST($2::jsonb[], $3::timestamptz[]) AS t(payload, run_at)", kind, payloads, run_ats);
    Ok(())
}

/// Removes a job that has not started yet, like `ctx.scheduler.cancel`.
pub async fn cancel(conn: &mut PgConnection, id: Uuid) -> sqlx::Result<bool> {
    let result = sql_exec!(
        conn,
        "DELETE FROM jobs WHERE id = $1 AND locked_until IS NULL",
        id
    );
    Ok(result.rows_affected() > 0)
}

/// Takes back a job that should not happen any more. True when it had not begun; one that is
/// running may still get through, but is not tried again.
pub async fn take_back(conn: &mut PgConnection, id: Uuid) -> sqlx::Result<bool> {
    let running: Option<bool> = sql_scalar!(
        fetch_optional,
        conn,
        "DELETE FROM jobs WHERE id = $1 RETURNING locked_until IS NOT NULL",
        id
    );
    Ok(running == Some(false))
}

struct ClaimedJob {
    id: Uuid,
    /// This worker's claim; a worker that took the job over has another one
    owner: Uuid,
    kind: String,
    payload: serde_json::Value,
    attempts: i32,
    max_attempts: i32,
}

/// Takes the next due job of a kind this instance can run, urgent kinds first. Other kinds
/// wait, e.g. for the newer instances during a rolling update.
async fn claim(
    pool: &PgPool,
    kinds: &[&str],
    urgent: &[&str],
    lease: Lease,
) -> sqlx::Result<Option<ClaimedJob>> {
    let owner = Uuid::new_v4();
    let row: Option<(Uuid, String, serde_json::Value, i32, i32)> = sql_as!(
        fetch_optional,
        pool,
        "UPDATE jobs SET locked_until = now() + $1, locked_by = $3, attempts = attempts + 1
         WHERE id = (
           SELECT id FROM jobs
           WHERE run_at <= now() AND (locked_until IS NULL OR locked_until < now())
             AND kind = ANY($2) AND attempts < max_attempts
           ORDER BY kind = ANY($4) DESC, run_at
           FOR UPDATE SKIP LOCKED
           LIMIT 1
         )
         RETURNING id, kind, payload, attempts, max_attempts",
        lease.timeout,
        kinds,
        owner,
        urgent
    );
    Ok(
        row.map(|(id, kind, payload, attempts, max_attempts)| ClaimedJob {
            id,
            owner,
            kind,
            payload,
            attempts,
            max_attempts,
        }),
    )
}

/// Extends the lock of a running job. False when another worker has taken it over.
async fn renew(pool: &PgPool, job: &ClaimedJob, lease: Lease) -> sqlx::Result<bool> {
    let result = sql_exec!(
        pool,
        "UPDATE jobs SET locked_until = now() + $3 WHERE id = $1 AND locked_by = $2",
        job.id,
        job.owner,
        lease.timeout
    );
    Ok(result.rows_affected() > 0)
}

enum Outcome {
    Done(anyhow::Result<()>),
    /// Another worker took the job over; it finishes the job
    Lost,
    /// Stopped at shutdown before it was done; it is unlocked for another instance
    Interrupted,
}

/// Runs the handler and renews the lock until it is done. Stops the handler when the lock
/// was lost, so the job does not run twice at the same time, or when it is still running
/// `SHUTDOWN_GRACE` after `stop` turned true.
async fn run_leased(
    state: &AppState,
    registry: &Registry,
    job: &ClaimedJob,
    lease: Lease,
    mut stop: tokio::sync::watch::Receiver<bool>,
) -> Outcome {
    let Some(handler) = registry.handlers.get(job.kind.as_str()) else {
        return Outcome::Done(Err(anyhow::anyhow!("no handler for job kind {}", job.kind)));
    };
    // In its own task, so a panicking handler fails this job and not the worker (#270)
    let mut running = AbortOnDrop(tokio::spawn(handler(state.clone(), job.payload.clone())));
    let mut renewal = tokio::time::interval_at(
        tokio::time::Instant::now() + lease.renew_every,
        lease.renew_every,
    );
    renewal.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    let mut deadline = stop
        .borrow()
        .then(|| tokio::time::Instant::now() + SHUTDOWN_GRACE);
    loop {
        let shutdown = async {
            match deadline {
                Some(deadline) => tokio::time::sleep_until(deadline).await,
                None => std::future::pending().await,
            }
        };
        tokio::select! {
            result = &mut running.0 => return Outcome::Done(match result {
                Ok(result) => result,
                Err(err) if err.is_panic() => Err(anyhow::anyhow!("handler panicked: {}", panic_message(err.into_panic()))),
                Err(err) => Err(anyhow::anyhow!("handler stopped: {err}")),
            }),
            _ = renewal.tick() => match renew(&state.db, job, lease).await {
                Ok(true) => {}
                Ok(false) => return Outcome::Lost,
                // Try again on the next tick; the lock lasts several renewals
                Err(err) => tracing::warn!(job = %job.id, kind = job.kind, error = ?err, "renewing job lock"),
            },
            // A dropped sender means stop as well
            changed = stop.changed(), if deadline.is_none() => {
                if changed.is_err() || *stop.borrow() {
                    deadline = Some(tokio::time::Instant::now() + SHUTDOWN_GRACE);
                }
            }
            () = shutdown => return Outcome::Interrupted,
        }
    }
}

/// Stops the handler task when the job is left, e.g. after its lock was lost.
struct AbortOnDrop(tokio::task::JoinHandle<anyhow::Result<()>>);

impl Drop for AbortOnDrop {
    fn drop(&mut self) {
        self.0.abort();
    }
}

fn panic_message(payload: Box<dyn std::any::Any + Send>) -> String {
    payload
        .downcast_ref::<&str>()
        .map(|message| message.to_string())
        .or_else(|| payload.downcast_ref::<String>().cloned())
        .unwrap_or_else(|| "unknown panic".into())
}

/// Runs one due job. Returns false when there was none.
pub async fn run_next(state: &AppState, registry: &Registry) -> anyhow::Result<bool> {
    run_next_with(state, registry, Lease::DEFAULT).await
}

/// `run_next` with another lease, for tests.
pub async fn run_next_with(
    state: &AppState,
    registry: &Registry,
    lease: Lease,
) -> anyhow::Result<bool> {
    let (_never, stop) = tokio::sync::watch::channel(false);
    run_next_until(state, registry, lease, stop).await
}

async fn run_next_until(
    state: &AppState,
    registry: &Registry,
    lease: Lease,
    stop: tokio::sync::watch::Receiver<bool>,
) -> anyhow::Result<bool> {
    let kinds: Vec<&str> = registry.handlers.keys().copied().collect();
    let Some(job) = claim(&state.db, &kinds, &registry.urgent, lease).await? else {
        return Ok(false);
    };
    match run_leased(state, registry, &job, lease, stop).await {
        Outcome::Lost => {
            tracing::error!(job = %job.id, kind = job.kind, "job lock lost, stopped; another worker runs it");
        }
        Outcome::Interrupted => {
            tracing::warn!(job = %job.id, kind = job.kind, "job not done at shutdown, unlocked for another instance");
            // Not counted as an attempt: the job did not fail
            sql_exec!(
                &state.db,
                "UPDATE jobs SET locked_until = NULL, locked_by = NULL, attempts = attempts - 1
                 WHERE id = $1 AND locked_by = $2",
                job.id,
                job.owner
            );
        }
        Outcome::Done(Ok(())) => {
            sql_exec!(
                &state.db,
                "DELETE FROM jobs WHERE id = $1 AND locked_by = $2",
                job.id,
                job.owner
            );
        }
        Outcome::Done(Err(err)) => {
            tracing::error!(job = %job.id, kind = job.kind, attempt = job.attempts, error = ?err, "job failed");
            // Failed jobs stay in the table for inspection; 'infinity' means given up
            let retry_in = Duration::from_secs(30 * 2u64.pow(job.attempts.clamp(0, 10) as u32));
            sql_exec!(
                &state.db,
                "UPDATE jobs SET locked_until = NULL, locked_by = NULL, last_error = $3,
                   run_at = CASE WHEN attempts >= max_attempts THEN 'infinity' ELSE now() + $4 END
                 WHERE id = $1 AND locked_by = $2",
                job.id,
                job.owner,
                format!("{err:#}"),
                retry_in
            );
            if job.attempts >= job.max_attempts {
                tracing::error!(job = %job.id, kind = job.kind, "job gave up");
            }
        }
    }
    Ok(true)
}

/// How many workers run jobs of all kinds. Batch jobs (retention, reminders, …) each hold a
/// mutation permit and a connection while they run; at most a quarter of the connections,
/// so at least half of the mutation permits stay free for the cash desk and the website.
pub fn general_workers(config: &crate::Config) -> usize {
    let limit = (config.database_max_connections as usize / 4).max(1);
    config.job_workers.clamp(1, limit)
}

/// Runs jobs until `stop` turns true: `general_workers` workers for all kinds and one for
/// the urgent kinds. Running jobs get `SHUTDOWN_GRACE` to finish; the others are unlocked,
/// so a shutdown does not leave them locked until their lease runs out (#269).
pub async fn run_worker(
    state: AppState,
    registry: Registry,
    stop: tokio::sync::watch::Receiver<bool>,
) {
    let count = general_workers(&state.config);
    if count < state.config.job_workers {
        tracing::warn!(
            job_workers = state.config.job_workers,
            running = count,
            "JOB_WORKERS limited to a quarter of DATABASE_MAX_CONNECTIONS"
        );
    }
    let mut workers = Vec::new();
    if !registry.urgent.is_empty() {
        workers.push(work(state.clone(), registry.urgent_only(), stop.clone()).boxed());
    }
    for _ in 0..count {
        workers.push(work(state.clone(), registry.clone(), stop.clone()).boxed());
    }
    // In this task, so a panic outside a handler ends the worker and `supervise` sees it
    futures::future::join_all(workers).await;
}

async fn work(state: AppState, registry: Registry, mut stop: tokio::sync::watch::Receiver<bool>) {
    while !*stop.borrow() {
        let idle = match run_next_until(&state, &registry, Lease::DEFAULT, stop.clone()).await {
            Ok(ran) => !ran,
            Err(err) => {
                tracing::error!(error = ?err, "job worker");
                true
            }
        };
        if idle {
            tokio::select! {
                () = tokio::time::sleep(IDLE_POLL) => {}
                _ = stop.changed() => {}
            }
        }
    }
}

/// A recurring job; `schedule` is a cron pattern in UTC.
pub struct CronJob {
    pub name: &'static str,
    pub schedule: &'static str,
    pub kind: &'static str,
    pub payload: fn() -> serde_json::Value,
}

/// The recurring jobs. `run_crons` skips one whose handler is not registered.
pub const CRONS: &[CronJob] = &[
    CronJob {
        name: "cleanup orphaned uploads",
        schedule: "30 * * * *",
        kind: "storage.cleanupOrphanedUploads",
        payload: || serde_json::json!({ "batchSize": 500 }),
    },
    // Offers of ended events can no longer be answered or redeemed
    CronJob {
        name: "expire offers of ended events",
        schedule: "5 * * * *",
        kind: "offers.expireOffersOfEndedEvents",
        payload: || serde_json::json!({}),
    },
    // Event start/end and discount start reach open pages without a change (#126)
    CronJob {
        name: "time-based live updates",
        schedule: "* * * * *",
        kind: "events.touchTimeBoundaries",
        payload: || serde_json::json!({}),
    },
    // Planned invitations to regular sellers (#376)
    CronJob {
        name: "planned invitations",
        schedule: "* * * * *",
        kind: "invitationLists.sendDue",
        payload: || serde_json::json!({}),
    },
    // Newly opened registrations near a saved place (#445): soon, places can be few
    CronJob {
        name: "opened registrations",
        schedule: "*/5 * * * *",
        kind: "bazaarAlerts.sendOpened",
        payload: || serde_json::json!({}),
    },
    // Reservations nobody confirmed or picked up in time free their items (#430)
    CronJob {
        name: "reservations",
        schedule: "* * * * *",
        kind: "reservations.sweep",
        payload: || serde_json::json!({}),
    },
    // Entry slots held for an address nobody confirmed in time (#427)
    CronJob {
        name: "time slots",
        schedule: "* * * * *",
        kind: "slots.sweep",
        payload: || serde_json::json!({}),
    },
    // Totals of users and items for the admin overview
    CronJob {
        name: "platform stats",
        schedule: "40 * * * *",
        kind: "moderation.refreshPlatformStats",
        payload: || serde_json::json!({}),
    },
    // Deadlines of bazaars, items and old data; anonymizes deleted accounts (#169)
    CronJob {
        name: "retention",
        schedule: "15 3 * * *",
        kind: "retention.run",
        payload: || serde_json::json!({}),
    },
    // Info mail the evening before a bazaar and pickup reminder after it
    CronJob {
        name: "seller reminders",
        schedule: "0 * * * *",
        kind: "reminders.sendDueReminders",
        payload: || serde_json::json!({}),
    },
];

/// Enqueues the cron job if its latest slot up to `now` has not been enqueued yet, by
/// this or another instance. A slot missed while no instance ran is caught up.
pub async fn schedule_cron(
    pool: &PgPool,
    cron: &CronJob,
    now: DateTime<Utc>,
) -> anyhow::Result<bool> {
    let pattern = Cron::from_str(cron.schedule)?;
    let slot = pattern.find_previous_occurrence(&now, true)?;
    let mut tx = pool.begin().await?;
    let advanced: Option<String> = sql_scalar!(
        fetch_optional,
        &mut *tx,
        "INSERT INTO cron_runs (name, last_slot) VALUES ($1, $2)
         ON CONFLICT (name) DO UPDATE SET last_slot = EXCLUDED.last_slot
           WHERE cron_runs.last_slot < EXCLUDED.last_slot
         RETURNING name",
        cron.name,
        slot
    );
    if advanced.is_some() {
        enqueue(&mut tx, cron.kind, &(cron.payload)(), now).await?;
    }
    tx.commit().await?;
    Ok(advanced.is_some())
}

pub async fn run_crons(pool: PgPool, registry: Registry) {
    let crons: Vec<&CronJob> = CRONS
        .iter()
        .filter(|cron| {
            let known = registry.contains(cron.kind);
            if !known {
                tracing::warn!(cron = cron.name, "cron job without handler, skipped");
            }
            known
        })
        .collect();
    loop {
        for cron in &crons {
            if let Err(err) = schedule_cron(&pool, cron, Utc::now()).await {
                tracing::error!(cron = cron.name, error = ?err, "scheduling cron job");
            }
        }
        tokio::time::sleep(CRON_TICK).await;
    }
}
