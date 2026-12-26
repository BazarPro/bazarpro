//! Images and PDFs of a bazaar: attached to a message to the sellers (#425) or offered on
//! its page (#444).
//!
//! An upload is a private file that belongs to nothing yet; saving the form or sending the
//! message makes it a document. What is left over goes with the other orphaned uploads
//! (`storage::cleanup_orphaned_uploads`). Every download asks who may see the document right
//! now, so nothing is cached and a deleted document is gone under its old link too.

use std::collections::HashMap;

use axum::body::Bytes;
use axum::extract::rejection::BytesRejection;
use axum::extract::{DefaultBodyLimit, Path, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::response::Response;
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::{Deserialize, Serialize};
use sqlx::PgConnection;
use uuid::Uuid;

use super::event_roles::{TEAM, has_any_role_or_admin};
use super::{broadcasts, docs, events};
use crate::AppState;
use crate::auth::AuthUser;
use crate::error::{AppError, AppResult};
use crate::register;
use crate::rpc::{Ctx, Registry, check_id_count};
use crate::shape::Id;
use crate::storage;

/// Also in src/shared/documents.ts
pub const MAX_DOCUMENT_BYTES: usize = 10 * 1024 * 1024;
pub const MAX_ATTACHMENTS: usize = 5;
pub const MAX_EVENT_DOCUMENTS: usize = 10;
const MAX_TITLE: usize = 80;

pub fn register(registry: &mut Registry) {
    register!(registry, Mutation "documents.discardUploads" => discard_uploads);
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/",
            post(upload).layer(DefaultBodyLimit::max(MAX_DOCUMENT_BYTES)),
        )
        .route("/{id}", get(download))
}

/// The type by content, whatever name and type the browser sends. No SVG: it can carry
/// scripts.
fn sniff_type(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"%PDF-") {
        Some("application/pdf")
    } else {
        storage::sniff_image_type(bytes)
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Upload {
    file_id: Uuid,
    content_type: &'static str,
    size: usize,
}

async fn upload(
    State(state): State<AppState>,
    current: Option<AuthUser>,
    body: Result<Bytes, BytesRejection>,
) -> AppResult<Json<Upload>> {
    let current = current.ok_or_else(|| AppError::unauthorized("auth.required"))?;
    let body = body.map_err(|err| {
        if err.status() == StatusCode::PAYLOAD_TOO_LARGE {
            AppError::coded(
                StatusCode::PAYLOAD_TOO_LARGE,
                "document.tooLarge",
                &[("max", &(MAX_DOCUMENT_BYTES / 1024 / 1024).to_string())],
            )
        } else {
            AppError::bad_request("document.uploadFailed")
        }
    })?;
    let content_type = sniff_type(&body).ok_or_else(|| {
        AppError::coded(
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "document.unsupportedType",
            &[],
        )
    })?;
    let size = body.len();
    let file_id = storage::store_upload(&state, current.user_id, body, content_type, true).await?;
    Ok(Json(Upload {
        file_id,
        content_type,
        size,
    }))
}

#[derive(sqlx::FromRow)]
struct StoredDocument {
    event_id: Uuid,
    broadcast_id: Option<Uuid>,
    title: String,
    storage_key: String,
    content_type: Option<String>,
    size_bytes: Option<i64>,
}

/// Whoever may not see a document learns no more than that there is none.
async fn download(
    State(state): State<AppState>,
    current: Option<AuthUser>,
    Path(id): Path<String>,
) -> AppResult<Response> {
    let gone = || AppError::not_found("document.notFound");
    let id = Uuid::parse_str(&id).map_err(|_| gone())?;
    let mut conn = state.db.acquire().await?;
    let document: StoredDocument = sql_as!(
        fetch_optional,
        &mut *conn,
        "SELECT d.event_id, d.broadcast_id, d.title, f.storage_key, f.content_type, f.size_bytes
         FROM documents d JOIN files f ON f.id = d.file_id WHERE d.id = $1",
        id
    )
    .ok_or_else(gone)?;
    let viewer = current.map(|user| user.user_id);
    if !may_open(&state, &mut conn, &document, viewer).await? {
        return Err(gone());
    }
    // Not held while the bytes go to a slow phone
    drop(conn);

    let content_type = document.content_type.as_deref().unwrap_or_default();
    let mut headers = HeaderMap::new();
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_str(content_type)
            .unwrap_or(HeaderValue::from_static("application/octet-stream")),
    );
    if let Some(size) = document.size_bytes {
        headers.insert(header::CONTENT_LENGTH, HeaderValue::from(size));
    }
    headers.insert(
        header::CONTENT_DISPOSITION,
        content_disposition(&document.title, content_type),
    );
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    storage::respond(&state, &document.storage_key, headers).await
}

async fn may_open(
    state: &AppState,
    conn: &mut PgConnection,
    document: &StoredDocument,
    viewer: Option<Uuid>,
) -> AppResult<bool> {
    let Some(event) = docs::event(&mut *conn, document.event_id).await? else {
        return Ok(false);
    };
    Ok(match (document.broadcast_id, viewer) {
        (None, viewer) => events::shows_page(conn, &state.config, &event, viewer).await?,
        (Some(_), None) => false,
        (Some(broadcast), Some(user)) => {
            broadcasts::may_read(conn, &state.config, &event, broadcast, user).await?
        }
    })
}

/// Pictures open in the browser, everything else is saved under its title. The ending comes
/// from the checked type, so a title cannot pass a file off as something else.
fn content_disposition(title: &str, content_type: &str) -> HeaderValue {
    let (kind, ending) = match content_type {
        "image/jpeg" => ("inline", "jpg"),
        "image/png" => ("inline", "png"),
        "image/webp" => ("inline", "webp"),
        "application/pdf" => ("attachment", "pdf"),
        _ => ("attachment", "bin"),
    };
    let name: String = title
        .chars()
        .map(|c| if r#"/\:*?"<>|%;"#.contains(c) { '_' } else { c })
        .collect();
    let name = format!("{name}.{ending}");
    // For old programs: without umlauts
    let ascii: String = name
        .chars()
        .map(|c| if c.is_ascii() { c } else { '_' })
        .collect();
    HeaderValue::from_str(&format!(
        "{kind}; filename=\"{ascii}\"; filename*=UTF-8''{}",
        urlencoding::encode(&name)
    ))
    .unwrap_or(HeaderValue::from_static("attachment"))
}

/// A document as the app lists it; the address follows from the id.
#[derive(Serialize, Clone, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct DocumentView {
    #[serde(rename = "_id")]
    id: Uuid,
    pub title: String,
    pub content_type: String,
    pub size: i64,
}

/// What the page of the bazaar offers, in the order the team chose.
pub async fn of_event(conn: &mut PgConnection, event: Uuid) -> sqlx::Result<Vec<DocumentView>> {
    sqlx::query_as(
        "SELECT d.id, d.title, COALESCE(f.content_type, '') AS content_type,
                COALESCE(f.size_bytes, 0) AS size
         FROM documents d JOIN files f ON f.id = d.file_id
         WHERE d.event_id = $1 AND d.broadcast_id IS NULL ORDER BY d.position",
    )
    .bind(event)
    .fetch_all(conn)
    .await
}

/// The attachments of several messages at once.
pub async fn of_broadcasts(
    conn: &mut PgConnection,
    broadcasts: &[Uuid],
) -> sqlx::Result<HashMap<Uuid, Vec<DocumentView>>> {
    #[derive(sqlx::FromRow)]
    struct Row {
        broadcast_id: Uuid,
        #[sqlx(flatten)]
        document: DocumentView,
    }
    let rows: Vec<Row> = sqlx::query_as(
        "SELECT d.broadcast_id, d.id, d.title, COALESCE(f.content_type, '') AS content_type,
                COALESCE(f.size_bytes, 0) AS size
         FROM documents d JOIN files f ON f.id = d.file_id
         WHERE d.broadcast_id = ANY($1) ORDER BY d.position",
    )
    .bind(broadcasts)
    .fetch_all(conn)
    .await?;
    let mut all: HashMap<Uuid, Vec<DocumentView>> = HashMap::new();
    for row in rows {
        all.entry(row.broadcast_id).or_default().push(row.document);
    }
    Ok(all)
}

/// A document of a form: one already there keeps its id, a new or replaced one names its
/// upload.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DocumentArgs {
    document_id: Option<Id>,
    file_id: Option<Id>,
    title: String,
}

/// The title as stored: one line, without characters that turn the text around.
fn clean_title(title: &str) -> AppResult<String> {
    let title: String = title
        .chars()
        .filter(|c| !matches!(c, '\u{200e}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}'))
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect();
    let title = title.trim().to_owned();
    if title.is_empty() || title.chars().count() > MAX_TITLE {
        return Err(AppError::coded(
            StatusCode::BAD_REQUEST,
            "document.titleLength",
            &[("max", &MAX_TITLE.to_string())],
        ));
    }
    Ok(title)
}

fn check_count(count: usize, max: usize) -> AppResult<()> {
    if count > max {
        return Err(AppError::coded(
            StatusCode::BAD_REQUEST,
            "document.tooMany",
            &[("max", &max.to_string())],
        ));
    }
    Ok(())
}

/// Cleaned up meanwhile, removed by somebody else, or never the caller's.
fn missing(title: &str) -> AppError {
    AppError::coded(StatusCode::NOT_FOUND, "document.gone", &[("title", title)])
}

/// Only own uploads: the id of a private file of somebody else opens nothing.
async fn check_upload(ctx: &mut Ctx, user: Uuid, file: Uuid, title: &str) -> AppResult<Uuid> {
    let own: bool = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT EXISTS (SELECT 1 FROM files WHERE id = $1 AND private AND uploaded_by = $2)",
        file,
        user
    );
    if own { Ok(file) } else { Err(missing(title)) }
}

async fn insert(
    ctx: &mut Ctx,
    event: Uuid,
    broadcast: Option<Uuid>,
    file: Uuid,
    title: &str,
    position: usize,
) -> sqlx::Result<()> {
    sql_exec!(
        ctx.conn(),
        "INSERT INTO documents (event_id, broadcast_id, file_id, title, position)
         VALUES ($1, $2, $3, $4, $5)",
        event,
        broadcast,
        file,
        title,
        position as i16
    );
    Ok(())
}

/// Attaches uploads to a message just written and returns their titles.
pub async fn attach(
    ctx: &mut Ctx,
    user: Uuid,
    event: Uuid,
    broadcast: Uuid,
    attachments: Vec<DocumentArgs>,
) -> AppResult<Vec<String>> {
    check_count(attachments.len(), MAX_ATTACHMENTS)?;
    let mut titles = Vec::new();
    for (position, args) in attachments.into_iter().enumerate() {
        let title = clean_title(&args.title)?;
        let file = args.file_id.ok_or_else(|| missing(&title))?.0;
        let file = check_upload(ctx, user, file, &title).await?;
        insert(ctx, event, Some(broadcast), file, &title, position).await?;
        titles.push(title);
    }
    Ok(titles)
}

/// The documents of the page as the form has them now, in this order; what is missing in the
/// list goes. The caller has checked that `user` may edit the bazaar. A new bazaar
/// (`copies`) may take documents along from the page of another one `user` runs.
pub async fn set_for_event(
    ctx: &mut Ctx,
    user: Uuid,
    event: Uuid,
    documents: Vec<DocumentArgs>,
    copies: bool,
) -> AppResult<()> {
    check_count(documents.len(), MAX_EVENT_DOCUMENTS)?;
    docs::lock_event(ctx.conn(), event).await?;
    let mut old: HashMap<Uuid, Uuid> = sqlx::query_as(
        "SELECT id, file_id FROM documents WHERE event_id = $1 AND broadcast_id IS NULL",
    )
    .bind(event)
    .fetch_all(ctx.conn())
    .await?
    .into_iter()
    .collect();
    for (position, args) in documents.into_iter().enumerate() {
        let title = clean_title(&args.title)?;
        let file = match (args.file_id, args.document_id) {
            // New, or in place of an old one, which then goes with its link
            (Some(file), _) => check_upload(ctx, user, file.0, &title).await?,
            (None, Some(document)) if old.remove(&document.0).is_some() => {
                sql_exec!(
                    ctx.conn(),
                    "UPDATE documents SET title = $2, position = $3 WHERE id = $1",
                    document.0,
                    &title,
                    position as i16
                );
                continue;
            }
            (None, Some(document)) if copies => copied_file(ctx, user, document.0, &title).await?,
            _ => return Err(missing(&title)),
        };
        insert(ctx, event, None, file, &title, position).await?;
    }
    let (gone, files): (Vec<Uuid>, Vec<Uuid>) = old.into_iter().unzip();
    sql_exec!(
        ctx.conn(),
        "DELETE FROM documents WHERE id = ANY($1)",
        &gone
    );
    for file in files {
        storage::delete_later(ctx.conn(), file).await?;
    }
    Ok(())
}

async fn copied_file(ctx: &mut Ctx, user: Uuid, document: Uuid, title: &str) -> AppResult<Uuid> {
    let source: Option<(Uuid, Uuid)> = sql_as!(
        fetch_optional,
        ctx.conn(),
        "SELECT event_id, file_id FROM documents WHERE id = $1 AND broadcast_id IS NULL",
        document
    );
    let Some((event, file)) = source else {
        return Err(missing(title));
    };
    if !has_any_role_or_admin(ctx.conn(), event, user, &TEAM).await? {
        return Err(missing(title));
    }
    Ok(file)
}

/// Retention: all documents of these bazaars, attachments too. Returns their files.
pub async fn delete_of_events(ctx: &mut Ctx, events: &[Uuid]) -> sqlx::Result<Vec<Uuid>> {
    sqlx::query_scalar("DELETE FROM documents WHERE event_id = ANY($1) RETURNING file_id")
        .bind(events)
        .fetch_all(ctx.conn())
        .await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct DiscardArgs {
    file_ids: Vec<Id>,
}

/// Uploads taken out of the form again go at once, not only with the hourly cleanup. The job
/// keeps what is used after all.
async fn discard_uploads(ctx: &mut Ctx, args: DiscardArgs) -> AppResult<()> {
    let user = ctx.require_user()?;
    check_id_count(args.file_ids.len())?;
    let ids: Vec<Uuid> = args.file_ids.iter().map(|id| id.0).collect();
    let own: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT id FROM files WHERE id = ANY($1) AND private AND uploaded_by = $2",
        &ids,
        user
    );
    for file in own {
        storage::delete_later(ctx.conn(), file).await?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_pdfs_and_pictures_are_accepted() {
        assert_eq!(sniff_type(b"%PDF-1.7\n"), Some("application/pdf"));
        assert_eq!(sniff_type(&[0xFF, 0xD8, 0xFF, 0xE0]), Some("image/jpeg"));
        for other in [
            &b"<svg xmlns=\"http://www.w3.org/2000/svg\">"[..],
            b"<!doctype html>%PDF-1.7",
            b"PK\x03\x04",
            b"",
        ] {
            assert_eq!(sniff_type(other), None);
        }
    }

    #[test]
    fn a_title_cannot_change_the_header_or_the_ending() {
        let header = content_disposition("Größe \"A4\"; x=../flyer.html", "application/pdf");
        assert_eq!(
            header.to_str().unwrap(),
            "attachment; filename=\"Gr__e _A4__ x=.._flyer.html.pdf\"; \
             filename*=UTF-8''Gr%C3%B6%C3%9Fe%20_A4__%20x%3D.._flyer.html.pdf"
        );
        assert!(
            content_disposition("Lageplan", "image/webp")
                .to_str()
                .unwrap()
                .starts_with("inline; filename=\"Lageplan.webp\"")
        );
        assert!(
            content_disposition("Seite", "text/html")
                .to_str()
                .unwrap()
                .starts_with("attachment")
        );
    }

    #[test]
    fn titles_are_one_line_of_text() {
        assert_eq!(clean_title("  Flyer\n2027 ").unwrap(), "Flyer 2027");
        assert_eq!(clean_title("Flyer\u{202e}fdp").unwrap(), "Flyerfdp");
        assert!(clean_title(" \u{202e} ").is_err());
        assert!(clean_title(&"x".repeat(MAX_TITLE + 1)).is_err());
    }
}
