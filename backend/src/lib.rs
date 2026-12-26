// Short forms of the sqlx calls the modules make all the time; they expand to the very same
// chain, `?` included, so errors reach the caller as before. Defined before the modules,
// which see them by their place in the file.

/// `sqlx::query(sql).bind(a)….execute(conn).await?`: `sql_exec!(conn, sql, a, …)`
macro_rules! sql_exec {
    ($conn:expr, $sql:expr $(, $arg:expr)* $(,)?) => {{
        let _timer = $crate::bench_timing::sql();
        sqlx::query($sql)$(.bind($arg))*.execute($conn).await?
    }};
}

/// `sqlx::query_scalar(sql).bind(a)….fetch(conn).await?`: `sql_scalar!(fetch_one, conn, sql, a, …)`,
/// likewise with `fetch_optional` and `fetch_all`
macro_rules! sql_scalar {
    ($fetch:ident, $conn:expr, $sql:expr $(, $arg:expr)* $(,)?) => {{
        let _timer = $crate::bench_timing::sql();
        sqlx::query_scalar($sql)$(.bind($arg))*.$fetch($conn).await?
    }};
}

/// `sqlx::query_as(sql).bind(a)….fetch(conn).await?`: `sql_as!(fetch_all, conn, sql, a, …)`,
/// likewise with `fetch_one` and `fetch_optional`
macro_rules! sql_as {
    ($fetch:ident, $conn:expr, $sql:expr $(, $arg:expr)* $(,)?) => {{
        let _timer = $crate::bench_timing::sql();
        sqlx::query_as($sql)$(.bind($arg))*.$fetch($conn).await?
    }};
}

pub mod auth;
mod bench_timing;
pub mod config;
pub mod demo;
pub mod error;
pub mod flags;
pub mod i18n;
pub mod import;
pub mod jobs;
pub mod mail;
pub mod modules;
pub mod money;
pub mod previews;
pub mod query_cache;
pub mod realtime;
mod routes;
pub mod rpc;
mod sealed;
pub mod shape;
pub mod storage;

use std::sync::Arc;

use axum::Router;
use sqlx::PgPool;
use sqlx::postgres::PgPoolOptions;
use tower_http::trace::TraceLayer;

pub use config::Config;

pub static MIGRATOR: sqlx::migrate::Migrator = sqlx::migrate!("./migrations");

/// Shared by all requests and jobs of one instance.
#[derive(Clone)]
pub struct AppState {
    pub db: PgPool,
    pub hub: realtime::Hub,
    /// Bound concurrent visitor-page database work during refetch bursts.
    pub visitor_queries: Arc<tokio::sync::Semaphore>,
    /// Mutations may wait for locks and retry; they get at most half of the database
    /// connections, so queries of visitors never queue behind them
    pub mutations: Arc<tokio::sync::Semaphore>,
    /// Queries of all batches together (offline copies of the team's devices): a quarter
    /// of the connections, so preparing several devices at once does not hold up the desk
    pub batch_queries: Arc<tokio::sync::Semaphore>,
    pub config: Arc<Config>,
    pub mailer: mail::Mailer,
    pub storage: storage::Store,
    /// Making smaller copies of pictures takes a core each
    pub previews: Arc<tokio::sync::Semaphore>,
    /// For OAuth providers
    pub http: reqwest::Client,
}

impl AppState {
    pub fn new(db: PgPool, config: Config, mailer: mail::Mailer, storage: storage::Store) -> Self {
        Self {
            db,
            hub: realtime::Hub::new(),
            visitor_queries: Arc::new(tokio::sync::Semaphore::new(
                (config.database_max_connections as usize / 2).max(1),
            )),
            mutations: Arc::new(tokio::sync::Semaphore::new(
                (config.database_max_connections as usize / 2).max(1),
            )),
            batch_queries: Arc::new(tokio::sync::Semaphore::new(
                (config.database_max_connections as usize / 4).max(1),
            )),
            config: Arc::new(config),
            mailer,
            storage,
            previews: Arc::new(tokio::sync::Semaphore::new(previews::parallel_renders())),
            http: reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(15))
                .build()
                .expect("HTTP client"),
        }
    }
}

pub fn app(state: AppState) -> Router {
    routes::router(&state.config)
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}

/// The job kinds and their handlers.
pub fn job_registry() -> jobs::Registry {
    jobs::Registry::default()
        .register_urgent(mail::VERIFICATION_JOB, mail::send_verification)
        .register(mail::NOTIFICATION_JOB, mail::send_notification)
        .register(storage::CLEANUP_JOB, storage::cleanup_orphaned_uploads)
        .register(storage::DELETE_JOB, storage::delete_if_unreferenced)
        .register(
            modules::events::PENDING_JOB,
            modules::events::notify_admins_event_pending,
        )
        .register(
            modules::events::TIME_BOUNDARIES_JOB,
            modules::events::touch_time_boundaries,
        )
        .register(modules::offers::EXPIRE_JOB, modules::offers::expire_job)
        .register(
            modules::reservations::SWEEP_JOB,
            modules::reservations::sweep_job,
        )
        .register(modules::slots::SWEEP_JOB, modules::slots::sweep_job)
        .register(modules::retention::RUN_JOB, modules::retention::run_job)
        .register(modules::reminders::DUE_JOB, modules::reminders::due_job)
        .register(
            modules::bazaar_alerts::OPENED_JOB,
            modules::bazaar_alerts::opened_job,
        )
        .register(
            modules::invitation_lists::DUE_JOB,
            modules::invitation_lists::due_job,
        )
        .register(
            modules::moderation::STATS_JOB,
            modules::moderation::stats_job,
        )
        .register(
            modules::seed::STARTER_JOB,
            modules::seed::starter_products_job,
        )
}

pub async fn connect(config: &Config) -> anyhow::Result<PgPool> {
    let pool = PgPoolOptions::new()
        .max_connections(config.database_max_connections)
        .connect(&config.database_url)
        .await?;
    // Concurrent instances wait for each other: sqlx takes an advisory lock
    MIGRATOR.run(&pool).await?;
    Ok(pool)
}
