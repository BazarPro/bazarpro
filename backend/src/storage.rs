//! File storage.
//!
//! The bytes live in an object store: a local directory for a single server, or an
//! S3-compatible bucket (e.g. Garage, SeaweedFS) when several instances run. The `files`
//! table holds their metadata; tables reference it with foreign keys, so a referenced
//! file cannot be deleted.
//!
//! Pictures are also there in smaller sizes, see `previews`.
//!
//! Pictures are public to whoever has their address, except those of items hidden by the
//! moderation. Private files (attachments and
//! documents, see `modules::documents`) are never served here.

use std::sync::Arc;

use axum::body::{Body, Bytes};
use axum::extract::{DefaultBodyLimit, OptionalFromRequestParts, Path, Query, State};
use axum::http::request::Parts;
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use futures::FutureExt;
use futures::future::BoxFuture;
use object_store::aws::AmazonS3Builder;
use object_store::local::LocalFileSystem;
use object_store::memory::InMemory;
use object_store::path::Path as ObjectPath;
use object_store::{ObjectStore, ObjectStoreExt, PutPayload};
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use sqlx::PgConnection;
use uuid::Uuid;

use crate::AppState;
use crate::auth::{AuthUser, rate_limit};
use crate::config::{Config, StorageConfig};
use crate::error::{AppError, AppResult};
use crate::previews;

/// Uploads are images the app already scaled down and converted to WebP
pub const MAX_UPLOAD_BYTES: usize = 10 * 1024 * 1024;
/// Uploads of one user per hour. A helper who enters walk-in items with photos at the
/// desk stays far below.
const UPLOADS_PER_HOUR: f64 = 300.0;
/// Bytes of one user that nothing references yet: images of forms not saved. Beyond
/// this, uploads are refused until the files are used or cleaned up, so an account
/// cannot fill the disk with files that belong to nothing.
pub const MAX_UNREFERENCED_BYTES: i64 = 100 * 1024 * 1024;
/// Unreferenced files are deleted after this many hours: long enough for a form that
/// stays open over a break.
const ORPHAN_AGE_HOURS: i32 = 6;

pub const CLEANUP_JOB: &str = "storage.cleanupOrphanedUploads";
pub const DELETE_JOB: &str = "storage.deleteIfUnreferenced";

pub type Store = Arc<dyn ObjectStore>;

pub fn open(config: &Config) -> anyhow::Result<Store> {
    Ok(match &config.storage {
        StorageConfig::Local { dir } => {
            std::fs::create_dir_all(dir)?;
            Arc::new(LocalFileSystem::new_with_prefix(dir)?)
        }
        StorageConfig::S3 {
            bucket,
            endpoint,
            region,
            access_key_id,
            secret_access_key,
        } => {
            let mut builder = AmazonS3Builder::new()
                .with_bucket_name(bucket)
                .with_region(region)
                .with_access_key_id(access_key_id)
                .with_secret_access_key(secret_access_key);
            if let Some(endpoint) = endpoint {
                // Self-hosted stores: path-style URLs, often plain http inside the network
                builder = builder
                    .with_endpoint(endpoint)
                    .with_allow_http(endpoint.starts_with("http://"))
                    .with_virtual_hosted_style_request(false);
            }
            Arc::new(builder.build()?)
        }
    })
}

/// Tests: files only in memory.
pub fn in_memory() -> Store {
    Arc::new(InMemory::new())
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/",
            post(upload).layer(DefaultBodyLimit::max(MAX_UPLOAD_BYTES)),
        )
        .route("/{id}", get(download))
}

/// Address of a file for the app, like `ctx.storage.getUrl`.
pub fn url(config: &Config, id: Uuid) -> String {
    format!("{}/api/files/{id}", config.site_url)
}

/// The type by content: only the formats the upload field accepts, whatever the browser
/// claims, so nobody can store HTML or scripts under our domain.
pub fn sniff_image_type(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some("image/jpeg")
    } else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("image/png")
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("image/webp")
    } else {
        None
    }
}

fn object_path(storage_key: &str) -> ObjectPath {
    ObjectPath::from(storage_key)
}

/// Stores the bytes and returns the file's ID. The object is written before the row, so
/// a row always has its bytes; a crash in between leaves an object the cleanup misses
/// but nothing points to.
pub async fn store(
    state: &AppState,
    conn: &mut PgConnection,
    bytes: Bytes,
    content_type: &str,
    uploaded_by: Option<Uuid>,
) -> anyhow::Result<Uuid> {
    store_as(state, conn, bytes, content_type, uploaded_by, false).await
}

async fn store_as(
    state: &AppState,
    conn: &mut PgConnection,
    bytes: Bytes,
    content_type: &str,
    uploaded_by: Option<Uuid>,
    private: bool,
) -> anyhow::Result<Uuid> {
    let id = Uuid::new_v4();
    let storage_key = format!("files/{id}");
    let sha256 = hex::encode(Sha256::digest(&bytes));
    let size = bytes.len() as i64;
    state
        .storage
        .put(&object_path(&storage_key), PutPayload::from_bytes(bytes))
        .await?;
    sql_exec!(
        conn,
        "INSERT INTO files (id, storage_key, content_type, size_bytes, sha256, uploaded_by, private)
         VALUES ($1, $2, $3, $4, $5, $6, $7)",
        id,
        &storage_key,
        content_type,
        size,
        sha256,
        uploaded_by,
        private
    );
    Ok(id)
}

/// Deletes a file that nothing references any more, like `ctx.storage.delete`. The row
/// goes first: if the object deletion fails, only unreachable bytes remain.
pub async fn delete(state: &AppState, conn: &mut PgConnection, id: Uuid) -> anyhow::Result<()> {
    let key: Option<String> = sql_scalar!(
        fetch_optional,
        conn,
        "DELETE FROM files WHERE id = $1 RETURNING storage_key",
        id
    );
    if let Some(key) = key {
        // The smaller copies first: they show the same picture
        for path in previews::object_paths(id).chain([object_path(&key)]) {
            match state.storage.delete(&path).await {
                Ok(()) | Err(object_store::Error::NotFound { .. }) => {}
                Err(err) => return Err(err.into()),
            }
        }
    }
    Ok(())
}

/// `generateUploadUrl` + upload in one: signed-in users only, so the storage cannot be
/// filled anonymously. Answers `{storageId}`.
async fn upload(
    State(state): State<AppState>,
    current: Option<AuthUser>,
    body: Bytes,
) -> AppResult<Json<Value>> {
    let current = current.ok_or_else(|| AppError::unauthorized("auth.loginToUpload"))?;
    let content_type = sniff_image_type(&body).ok_or_else(|| {
        AppError::coded(
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "UNSUPPORTED_FILE_TYPE",
            &[],
        )
    })?;
    let id = store_upload(&state, current.user_id, body, content_type, false).await?;
    Ok(Json(json!({ "storageId": id })))
}

/// Stores the upload of a user, limited in number and in bytes nothing references.
pub async fn store_upload(
    state: &AppState,
    user: Uuid,
    bytes: Bytes,
    content_type: &str,
    private: bool,
) -> AppResult<Uuid> {
    let limit = format!("upload:{}", user);
    if !rate_limit::try_consume(&state.db, &limit, UPLOADS_PER_HOUR).await? {
        return Err(AppError::too_many_requests("upload.tooMany"));
    }
    let mut tx = state.db.begin().await?;
    // One upload of a user at a time: parallel ones would all see the same sum
    sql_exec!(
        &mut *tx,
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        &limit
    );
    let unreferenced: i64 = sql_scalar!(
        fetch_one,
        &mut *tx,
        sqlx::AssertSqlSafe(format!(
            "SELECT coalesce(sum(size_bytes), 0)::bigint FROM files f
         WHERE uploaded_by = $1 AND {UNREFERENCED}"
        )),
        user
    );
    if unreferenced + bytes.len() as i64 > MAX_UNREFERENCED_BYTES {
        return Err(AppError::too_many_requests("upload.quotaExceeded"));
    }
    let id = store_as(state, &mut tx, bytes, content_type, Some(user), private).await?;
    tx.commit().await?;
    Ok(id)
}

/// Whether a user still sees the picture of a hidden item: the seller, the team of its
/// bazaars and the administrators.
async fn sees_hidden_image(conn: &mut PgConnection, file: Uuid, user: Uuid) -> sqlx::Result<bool> {
    Ok(sql_scalar!(
        fetch_one,
        conn,
        "SELECT EXISTS (SELECT 1 FROM users WHERE id = $2 AND system_role = 'admin')
             OR EXISTS (SELECT 1 FROM product_images i JOIN products p ON p.id = i.product_id
                        WHERE i.file_id = $1 AND p.vendor_id = $2)
             OR EXISTS (SELECT 1 FROM product_images i
                        JOIN event_products ep ON ep.product_id = i.product_id
                        JOIN event_roles r ON r.event_id = ep.event_id
                        WHERE i.file_id = $1 AND r.user_id = $2 AND r.role <> 'seller')",
        file,
        user
    ))
}

#[derive(Deserialize)]
struct DownloadArgs {
    /// Pixels in width the picture is needed in; the original without it
    w: Option<u32>,
}

async fn download(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Query(args): Query<DownloadArgs>,
    mut parts: Parts,
) -> AppResult<Response> {
    let not_found = || AppError::not_found("notFound.page");
    let id = Uuid::parse_str(&id).map_err(|_| not_found())?;
    // A copied item shares its pictures; one visible copy keeps them public
    let row: Option<(String, Option<String>, Option<i64>, bool)> = sql_as!(
        fetch_optional,
        &state.db,
        "SELECT storage_key, content_type, size_bytes,
                COALESCE((SELECT bool_and(p.hidden_at IS NOT NULL) FROM product_images i
                          JOIN products p ON p.id = i.product_id WHERE i.file_id = f.id), false)
         FROM files f WHERE id = $1 AND NOT private",
        id
    );
    let (key, content_type, size, hidden) = row.ok_or_else(not_found)?;
    if hidden {
        let user = <AuthUser as OptionalFromRequestParts<AppState>>::from_request_parts(
            &mut parts, &state,
        )
        .await?
        .ok_or_else(not_found)?;
        if !sees_hidden_image(&mut *state.db.acquire().await?, id, user.user_id).await? {
            return Err(not_found());
        }
    }
    let mut headers = HeaderMap::new();
    // A file never changes under its ID
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static(if hidden {
            "private, no-store"
        } else {
            "public, max-age=31536000, immutable"
        }),
    );
    if let Some(width) = args.w {
        let copy = previews::load(&state, id, &key, previews::width_for(width))
            .await
            .map_err(|err| match err.downcast_ref() {
                Some(object_store::Error::NotFound { .. }) => not_found(),
                _ => err.into(),
            })?;
        if let Some(copy) = copy {
            headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("image/webp"));
            return Ok(harmless(headers, Body::from(copy)));
        }
    }
    let content_type = content_type.unwrap_or_else(|| "application/octet-stream".to_owned());
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_str(&content_type)
            .unwrap_or(HeaderValue::from_static("application/octet-stream")),
    );
    if let Some(size) = size {
        headers.insert(header::CONTENT_LENGTH, HeaderValue::from(size));
    }
    // Imported files may be of any type
    respond(&state, &key, headers).await
}

/// The bytes of a file with these headers.
pub async fn respond(state: &AppState, key: &str, headers: HeaderMap) -> AppResult<Response> {
    let object = match state.storage.get(&object_path(key)).await {
        Ok(object) => object,
        Err(object_store::Error::NotFound { .. }) => {
            return Err(AppError::not_found("notFound.page"));
        }
        Err(err) => return Err(anyhow::Error::from(err).into()),
    };
    Ok(harmless(headers, Body::from_stream(object.into_stream())))
}

/// Never run as a page of our domain.
fn harmless(mut headers: HeaderMap, body: Body) -> Response {
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static("default-src 'none'; sandbox"),
    );
    (StatusCode::OK, headers, body).into_response()
}

/// For arguments that name a picture: a clean error instead of a foreign key violation.
/// Private files count as missing, a cover or product image would make them public.
pub async fn ensure_exists(conn: &mut PgConnection, id: Uuid) -> AppResult<()> {
    let exists: bool = sql_scalar!(
        fetch_one,
        conn,
        "SELECT EXISTS (SELECT 1 FROM files WHERE id = $1 AND NOT private)",
        id
    );
    if exists {
        Ok(())
    } else {
        Err(AppError::not_found("FILE_NOT_FOUND"))
    }
}

/// Schedules the deletion of a file a mutation stopped referencing, like
/// `ctx.storage.delete`. The job runs after the commit; deleting right away could lose
/// the bytes of a mutation that is retried or rolls back.
pub async fn delete_later(conn: &mut PgConnection, id: Uuid) -> sqlx::Result<()> {
    crate::jobs::enqueue(conn, DELETE_JOB, &json!({ "id": id }), chrono::Utc::now()).await?;
    Ok(())
}

const UNREFERENCED: &str = "NOT EXISTS (SELECT 1 FROM product_images WHERE file_id = f.id)
   AND NOT EXISTS (SELECT 1 FROM events
                   WHERE cover_image_id = f.id OR map_image_id = f.id OR region_map_image_id = f.id)
   AND NOT EXISTS (SELECT 1 FROM site_settings WHERE logo_id = f.id)
   AND NOT EXISTS (SELECT 1 FROM documents WHERE file_id = f.id)";

pub fn delete_if_unreferenced(
    state: AppState,
    payload: serde_json::Value,
) -> BoxFuture<'static, anyhow::Result<()>> {
    async move {
        let id: Uuid = serde_json::from_value(payload["id"].clone())?;
        let mut conn = state.db.acquire().await?;
        let unreferenced: Option<Uuid> = sql_scalar!(
            fetch_optional,
            &mut *conn,
            sqlx::AssertSqlSafe(format!(
                "SELECT id FROM files f WHERE id = $1 AND {UNREFERENCED}"
            )),
            id
        );
        if unreferenced.is_some() {
            delete(&state, &mut conn, id).await?;
        }
        Ok(())
    }
    .boxed()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CleanupArgs {
    batch_size: Option<i64>,
}

/// Hourly cron: deletes files no product, event, document or the instance logo references, batch by
/// batch. Files of the last `ORPHAN_AGE_HOURS` are kept: they may have been uploaded for a
/// form not saved yet.
pub fn cleanup_orphaned_uploads(
    state: AppState,
    payload: serde_json::Value,
) -> BoxFuture<'static, anyhow::Result<()>> {
    async move {
        let args: CleanupArgs = serde_json::from_value(payload)?;
        let batch_size = args.batch_size.unwrap_or(500).clamp(1, 5000);
        let mut conn = state.db.acquire().await?;
        let orphans: Vec<Uuid> = sql_scalar!(
            fetch_all,
            &mut *conn,
            sqlx::AssertSqlSafe(format!(
                "SELECT id FROM files f
             WHERE f.created_at < now() - make_interval(hours => $2) AND {UNREFERENCED}
             ORDER BY created_at
             LIMIT $1"
            )),
            batch_size,
            ORPHAN_AGE_HOURS
        );
        for id in &orphans {
            delete(&state, &mut conn, *id).await?;
        }
        tracing::info!(deleted = orphans.len(), "cleaned up orphaned uploads");
        // The retention cron can leave many at once: go on right away
        if orphans.len() as i64 == batch_size {
            crate::jobs::enqueue(
                &mut conn,
                CLEANUP_JOB,
                &json!({ "batchSize": batch_size }),
                chrono::Utc::now(),
            )
            .await?;
        }
        Ok(())
    }
    .boxed()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_images_of_the_upload_formats_are_accepted() {
        assert_eq!(
            sniff_image_type(&[0xFF, 0xD8, 0xFF, 0xE0]),
            Some("image/jpeg")
        );
        assert_eq!(
            sniff_image_type(b"\x89PNG\r\n\x1a\n...."),
            Some("image/png")
        );
        assert_eq!(
            sniff_image_type(b"RIFF\x10\0\0\0WEBPVP8 "),
            Some("image/webp")
        );
        assert_eq!(sniff_image_type(b"<html><script>"), None);
        assert_eq!(sniff_image_type(b"<svg xmlns="), None);
    }
}
