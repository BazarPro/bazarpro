//! Opt-in timings for the isolated load-test stack. Only durations and counts
//! leave the backend. k6 aggregates them without logging individual requests.
use std::{cell::RefCell, sync::LazyLock, time::Instant};

use axum::{extract::Request, middleware::Next, response::Response};
use sqlx::{PgPool, Postgres, SqlSafeStr, Transaction};

static ENABLED: LazyLock<bool> =
    LazyLock::new(|| std::env::var("BENCH_TIMING").as_deref() == Ok("1"));

#[derive(Clone, Copy)]
pub enum Phase {
    Pool,
    Permit,
    Sql,
    Fingerprint,
    Json,
    Gzip,
    Backoff,
}
#[derive(Default)]
struct Sample {
    micros: [u64; 7],
    retries: u32,
}
tokio::task_local! { static SAMPLE: RefCell<Sample>; }

pub struct Timer(Phase, Instant);
pub fn start(phase: Phase) -> Option<Timer> {
    if !*ENABLED {
        return None;
    }
    SAMPLE.try_with(|_| Timer(phase, Instant::now())).ok()
}
impl Drop for Timer {
    fn drop(&mut self) {
        let _ = SAMPLE.try_with(|sample| {
            sample.borrow_mut().micros[self.0 as usize] += self.1.elapsed().as_micros() as u64
        });
    }
}
/// Direct SQLx helpers outside the shared query macros.
pub fn sql() -> Option<Timer> {
    start(Phase::Sql)
}

pub fn retry() {
    let _ = SAMPLE.try_with(|sample| sample.borrow_mut().retries += 1);
}

pub async fn begin(
    db: &PgPool,
    statement: &'static str,
) -> sqlx::Result<Transaction<'static, Postgres>> {
    let timer = start(Phase::Pool);
    let conn = db.acquire().await?;
    drop(timer);
    let _sql = start(Phase::Sql);
    Transaction::begin(conn, Some(statement.into_sql_str())).await
}

pub async fn run(request: Request, next: Next) -> Response {
    if !*ENABLED
        || !matches!(
            request.uri().path().rsplit('/').next(),
            Some(
                "purchases.sellProducts"
                    | "purchases.getCheckoutItem"
                    | "eventProducts.getProductsForEvent"
            )
        )
    {
        return next.run(request).await;
    }
    SAMPLE
        .scope(RefCell::default(), async {
            let started = Instant::now();
            let mut response = next.run(request).await;
            let value = SAMPLE.with(|cell| cell.borrow().header(started.elapsed()));
            response.headers_mut().insert("server-timing", value);
            response
        })
        .await
}

impl Sample {
    fn header(&self, elapsed: std::time::Duration) -> axum::http::HeaderValue {
        let [pool, permit, sql, fingerprint, json, gzip, backoff] =
            self.micros.map(|t| t as f64 / 1000.);
        let total = elapsed.as_secs_f64() * 1000.;
        let retries = self.retries;
        format!(
            "total;dur={total:.3},pool;dur={pool},permit;dur={permit},sql;dur={sql},\
             fingerprint;dur={fingerprint},json;dur={json},gzip;dur={gzip},\
             backoff;dur={backoff},retries;desc={retries}"
        )
        .parse()
        .expect("numeric timing")
    }
}
