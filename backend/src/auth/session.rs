//! Login sessions in an HttpOnly cookie, or as bearer token for the mobile app, which
//! runs on its own origin and cannot use the cookie.
//! The database stores only the SHA-256 of the token, so a database dump cannot be used
//! to sign in.

use std::time::Duration;

use axum::extract::{FromRequestParts, OptionalFromRequestParts};
use axum::http::header::AUTHORIZATION;
use axum::http::request::Parts;
use axum::http::{HeaderMap, HeaderName};
use axum_extra::extract::CookieJar;
use axum_extra::extract::cookie::{Cookie, SameSite};
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use sha2::{Digest, Sha256};
use sqlx::PgConnection;
use uuid::Uuid;

use crate::AppState;
use crate::config::Config;
use crate::error::AppError;

pub const COOKIE: &str = "bazarpro_session";
/// Sent by the mobile app: sign-ins answer with the token instead of the cookie
pub const CLIENT_HEADER: HeaderName = HeaderName::from_static("x-bazarpro-client");
/// A session ends after 30 days without use
pub const LIFETIME: Duration = Duration::from_secs(30 * 24 * 3600);
/// last_seen_at is written at most this often, not on every request
const TOUCH_AFTER: Duration = Duration::from_secs(3600);

fn token_hash(token: &str) -> Vec<u8> {
    Sha256::digest(token.as_bytes()).to_vec()
}

/// Creates a session and returns the token for the cookie.
pub async fn create(conn: &mut PgConnection, user_id: Uuid) -> sqlx::Result<String> {
    let token = URL_SAFE_NO_PAD.encode(rand::random::<[u8; 32]>());
    sql_exec!(
        &mut *conn,
        "INSERT INTO sessions (user_id, token_hash, expires_at) VALUES ($1, $2, now() + $3)",
        user_id,
        token_hash(&token),
        LIFETIME
    );
    sql_exec!(
        conn,
        "UPDATE users SET last_login_at = now() WHERE id = $1",
        user_id
    );
    Ok(token)
}

pub async fn delete(conn: &mut PgConnection, session_id: Uuid) -> sqlx::Result<()> {
    sql_exec!(conn, "DELETE FROM sessions WHERE id = $1", session_id);
    Ok(())
}

/// Signs the user out everywhere else, e.g. after a password reset.
pub async fn delete_all_of_user(conn: &mut PgConnection, user_id: Uuid) -> sqlx::Result<()> {
    sql_exec!(conn, "DELETE FROM sessions WHERE user_id = $1", user_id);
    Ok(())
}

/// Signs the user out on every other device, e.g. after changing the password.
pub async fn delete_others_of_user(
    conn: &mut PgConnection,
    user_id: Uuid,
    keep: Uuid,
) -> sqlx::Result<()> {
    sql_exec!(
        conn,
        "DELETE FROM sessions WHERE user_id = $1 AND id <> $2",
        user_id,
        keep
    );
    Ok(())
}

pub fn cookie(config: &Config, token: String) -> Cookie<'static> {
    Cookie::build((COOKIE, token))
        .path("/")
        .http_only(true)
        .secure(config.secure_cookies())
        .same_site(SameSite::Lax)
        .max_age(LIFETIME.try_into().expect("fits"))
        .build()
}

pub fn removal_cookie(config: &Config) -> Cookie<'static> {
    let mut cookie = cookie(config, String::new());
    cookie.make_removal();
    cookie
}

/// Whether the request comes from the mobile app.
pub fn is_app(headers: &HeaderMap) -> bool {
    headers
        .get(CLIENT_HEADER)
        .is_some_and(|value| value.as_bytes() == b"app")
}

/// The session token of a request: `Authorization: Bearer` (app) or the cookie (web).
fn request_token(headers: &HeaderMap) -> Option<String> {
    let bearer = headers
        .get(AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "));
    if let Some(token) = bearer {
        return Some(token.trim().to_owned());
    }
    CookieJar::from_headers(headers)
        .get(COOKIE)
        .map(|cookie| cookie.value().to_owned())
}

/// The signed-in user of a request. As extractor it rejects anonymous requests with
/// `auth.required`; use `Option<AuthUser>` where signing in is optional.
#[derive(Clone, Copy, Debug)]
pub struct AuthUser {
    pub user_id: Uuid,
    pub session_id: Uuid,
}

impl AuthUser {
    pub async fn from_token(conn: &mut PgConnection, token: &str) -> sqlx::Result<Option<Self>> {
        let row: Option<(Uuid, Uuid, bool)> = sql_as!(
            fetch_optional,
            &mut *conn, // Deleted and banned users are signed out when their status is set; the check
            // holds for every path that sets it, also one that forgets the sessions
            "SELECT s.id, s.user_id, s.last_seen_at < now() - $2
             FROM sessions s JOIN users u ON u.id = s.user_id
             WHERE s.token_hash = $1 AND s.expires_at > now()
               AND u.status NOT IN ('deleted', 'banned')",
            token_hash(token),
            TOUCH_AFTER
        );
        let Some((session_id, user_id, stale)) = row else {
            return Ok(None);
        };
        if stale {
            sql_exec!(
                conn,
                "UPDATE sessions SET last_seen_at = now(), expires_at = now() + $2 WHERE id = $1",
                session_id,
                LIFETIME
            );
        }
        Ok(Some(Self {
            user_id,
            session_id,
        }))
    }
}

impl OptionalFromRequestParts<AppState> for AuthUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Option<Self>, AppError> {
        let Some(token) = request_token(&parts.headers) else {
            return Ok(None);
        };
        // A sale wakes all subscribed tabs at once. Queue their session
        // checks before acquiring a pool connection, leaving room for checkout.
        let _visitor = if matches!(
            parts.uri.path().rsplit('/').next(),
            Some(
                "eventProducts.getProductsForEvent"
                    | "events.getPublicEventForViewer"
                    | "users.viewer"
                    | "events.get"
                    | "categories.getAllCategories"
            )
        ) {
            Some(state.visitor_queries.acquire().await.expect("never closed"))
        } else {
            None
        };
        let pool = crate::bench_timing::start(crate::bench_timing::Phase::Pool);
        let mut conn = state.db.acquire().await?;
        drop(pool);
        Ok(Self::from_token(&mut conn, &token).await?)
    }
}

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, AppError> {
        <Self as OptionalFromRequestParts<AppState>>::from_request_parts(parts, state)
            .await?
            .ok_or_else(|| AppError::unauthorized("auth.required"))
    }
}
