use axum::extract::{DefaultBodyLimit, Request, State};
use axum::http::{HeaderValue, Method, StatusCode, header};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde_json::{Value, json};
use tower_http::CompressionLevel;
use tower_http::compression::CompressionLayer;
use tower_http::cors::{AllowOrigin, CorsLayer};

use crate::config::Config;
use crate::error::AppResult;
use crate::{AppState, auth, realtime, rpc, storage};

/// The app's web server and Traefik send everything below /api here, so cookies stay on
/// the app's own domain. The mobile app calls from its own origin with a bearer token.
pub fn router(config: &Config) -> Router<AppState> {
    let api = Router::new()
        .route("/ws", get(realtime::ws_handler))
        .nest("/auth", auth::router())
        .nest("/files", storage::router())
        .nest("/documents", crate::modules::documents::router())
        .nest("/sumup", crate::modules::sumup::router())
        .merge(rpc_routes())
        .route(
            "/unsubscribe",
            post(crate::modules::notifications::one_click_handler),
        )
        .route(
            "/slots/reserve",
            post(crate::modules::slots::reserve_handler),
        )
        .layer(axum::middleware::from_fn(run_to_completion))
        .layer(app_cors(config));
    Router::new()
        .route("/healthz", get(healthz))
        .nest("/api", api)
}

/// Lets the mobile app call the API. Without credentials: the browser never sends the
/// session cookie cross-origin, so other sites gain nothing from the allowed origins.
fn app_cors(config: &Config) -> CorsLayer {
    let origins: Vec<HeaderValue> = config
        .app_origins
        .iter()
        .filter_map(|origin| HeaderValue::from_str(origin).ok())
        .collect();
    CorsLayer::new()
        .allow_origin(AllowOrigin::list(origins))
        .allow_methods([Method::GET, Method::POST])
        .allow_headers([
            header::AUTHORIZATION,
            header::CONTENT_TYPE,
            header::HeaderName::from_static("x-catalog-version"),
            auth::session::CLIENT_HEADER,
        ])
        .max_age(std::time::Duration::from_secs(3600))
}

/// Arguments of a query are a few ids; the longest list is 500 labels (~20 KB).
const MAX_QUERY_BYTES: usize = 64 * 1024;

/// Answers can be large (all items of an event, ~70 KB) and are refetched on every
/// change: gzip makes them about a third. The fastest level, so the cache stays cheap.
fn rpc_routes() -> Router<AppState> {
    Router::new()
        .route(
            "/query/{name}",
            post(rpc::query_handler).layer(DefaultBodyLimit::max(MAX_QUERY_BYTES)),
        )
        .route("/mutation/{name}", post(rpc::mutation_handler))
        .route("/batch-query", post(rpc::batch_query_handler))
        .layer(CompressionLayer::new().quality(CompressionLevel::Fastest))
}

/// Finishes a request even when the client goes away (a reload, a closed tab). Dropping
/// a handler in the middle of a database call can hand its connection back to the pool
/// with the transaction still open, and a mutation would stop halfway.
async fn run_to_completion(request: Request, next: Next) -> Response {
    match tokio::spawn(crate::bench_timing::run(request, next)).await {
        Ok(response) => response,
        Err(err) => {
            tracing::error!(error = %err, "request task failed");
            StatusCode::INTERNAL_SERVER_ERROR.into_response()
        }
    }
}

/// For the Docker healthcheck and Traefik: also fails when the database is unreachable.
async fn healthz(State(state): State<AppState>) -> AppResult<Json<Value>> {
    sql_exec!(&state.db, "SELECT 1");
    Ok(Json(json!({ "ok": true })))
}
