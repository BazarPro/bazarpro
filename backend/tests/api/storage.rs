//! File uploads and downloads (generateUploadUrl, getUrl) and the cleanup cron.

use crate::common;

use axum::http::{StatusCode, header};
use bazarpro_backend::{previews, storage};
use common::{TestApp, disable_starter_products};
use futures::TryStreamExt;
use object_store::ObjectStore;
use serde_json::json;
use sqlx::PgPool;
use uuid::Uuid;

const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR-test-image";

async fn signed_in(db: &PgPool) -> (TestApp, String) {
    let app = TestApp::new(db.clone());
    disable_starter_products(db).await;
    let session = app.sign_up("erika@example.org").await;
    (app, session)
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn uploads_need_a_sign_in(db: PgPool) {
    let app = TestApp::new(db);
    let reply = app.upload(PNG.to_vec(), "image/png", None).await;
    assert_eq!(reply.status, StatusCode::UNAUTHORIZED);
    assert_eq!(reply.body["code"], "auth.loginToUpload");
    assert_eq!(
        reply.body["message"],
        "Bitte melde dich an, um Bilder hochzuladen."
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn uploaded_images_can_be_downloaded(db: PgPool) {
    let (app, session) = signed_in(&db).await;
    let reply = app
        .upload(PNG.to_vec(), "image/png", Some(&session))
        .await
        .ok();
    let id = reply.body["storageId"].as_str().unwrap().to_owned();

    let file = app.get(&format!("/api/files/{id}"), None).await;
    assert_eq!(file.status, StatusCode::OK);
    assert_eq!(file.bytes, PNG);
    assert_eq!(file.headers[header::CONTENT_TYPE], "image/png");
    assert_eq!(file.headers[header::X_CONTENT_TYPE_OPTIONS], "nosniff");
    assert!(
        file.headers[header::CACHE_CONTROL]
            .to_str()
            .unwrap()
            .contains("immutable")
    );

    let uploader: Option<Uuid> = scalar!(&db, "SELECT uploaded_by FROM files");
    assert_eq!(uploader, Some(app.user("erika@example.org").await.0));
    assert_eq!(
        storage::url(&app.state.config, id.parse().unwrap()),
        format!("https://bazarpro.test/api/files/{id}")
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_type_comes_from_the_content_not_the_browser(db: PgPool) {
    let (app, session) = signed_in(&db).await;
    let html = app
        .upload(
            b"<html><script>alert(1)</script>".to_vec(),
            "image/png",
            Some(&session),
        )
        .await;
    assert_eq!(html.status, StatusCode::UNSUPPORTED_MEDIA_TYPE);
    assert_eq!(html.body["code"], "UNSUPPORTED_FILE_TYPE");

    let png_as_jpeg = app.upload(PNG.to_vec(), "image/jpeg", Some(&session)).await;
    let id = png_as_jpeg.body["storageId"].as_str().unwrap();
    let file = app.get(&format!("/api/files/{id}"), None).await;
    assert_eq!(file.headers[header::CONTENT_TYPE], "image/png");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn uploads_are_limited_in_size(db: PgPool) {
    let (app, session) = signed_in(&db).await;
    let mut big = PNG.to_vec();
    big.resize(storage::MAX_UPLOAD_BYTES + 1, 0);
    let reply = app.upload(big, "image/png", Some(&session)).await;
    assert_eq!(reply.status, StatusCode::PAYLOAD_TOO_LARGE);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn unsaved_uploads_of_a_user_are_limited_in_bytes(db: PgPool) {
    let (app, session) = signed_in(&db).await;
    let other = app.sign_up("max@example.org").await;
    let (user_id, ..) = app.user("erika@example.org").await;
    let saved = upload(&app, &session, 0).await;
    let unsaved = upload(&app, &session, 0).await;
    let set_size = |id: Uuid, size: i64| {
        sqlx::query("UPDATE files SET size_bytes = $2 WHERE id = $1")
            .bind(id)
            .bind(size)
            .execute(&db)
    };
    // What a saved form references does not count, however large
    set_size(saved, 10 * storage::MAX_UNREFERENCED_BYTES)
        .await
        .unwrap();
    exec!(
        &db,
        "INSERT INTO site_settings (logo_id, updated_at, updated_by) VALUES ($1, now(), $2)",
        saved,
        user_id
    );
    set_size(unsaved, storage::MAX_UNREFERENCED_BYTES - PNG.len() as i64)
        .await
        .unwrap();
    app.upload(PNG.to_vec(), "image/png", Some(&session))
        .await
        .ok();

    let refused = app.upload(PNG.to_vec(), "image/png", Some(&session)).await;
    assert_eq!(refused.status, StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(refused.body["code"], "upload.quotaExceeded");
    assert!(
        refused.body["message"]
            .as_str()
            .unwrap()
            .starts_with("Du hast zu viele Dateien hochgeladen")
    );
    let files: i64 = scalar!(&db, "SELECT count(*) FROM files");
    assert_eq!(files, 3);

    // Other users go on, and so does this one once the files are gone
    app.upload(PNG.to_vec(), "image/png", Some(&other))
        .await
        .ok();
    let mut conn = db.acquire().await.unwrap();
    storage::delete(&app.state, &mut conn, unsaved)
        .await
        .unwrap();
    app.upload(PNG.to_vec(), "image/png", Some(&session))
        .await
        .ok();
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn parallel_uploads_do_not_get_past_the_quota(db: PgPool) {
    let (app, session) = signed_in(&db).await;
    let first = upload(&app, &session, 0).await;
    // Room for exactly two more
    exec!(
        &db,
        "UPDATE files SET size_bytes = $2 WHERE id = $1",
        first,
        storage::MAX_UNREFERENCED_BYTES - 2 * PNG.len() as i64
    );
    let uploads = (0..8).map(|_| app.upload(PNG.to_vec(), "image/png", Some(&session)));
    let replies = futures::future::join_all(uploads).await;
    let stored = replies
        .iter()
        .filter(|reply| reply.status == StatusCode::OK)
        .count();
    assert_eq!(stored, 2);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn uploads_of_a_user_are_limited_per_hour(db: PgPool) {
    let (app, session) = signed_in(&db).await;
    let other = app.sign_up("max@example.org").await;
    let (user_id, ..) = app.user("erika@example.org").await;
    assert_eq!(
        app.upload(PNG.to_vec(), "image/png", Some(&session))
            .await
            .status,
        StatusCode::OK
    );
    // 300 per hour: the first one is counted, the rest is used up
    let left: f64 = scalar!(
        &db,
        "UPDATE auth_rate_limits SET attempts_left = 0 WHERE identifier = $1
         RETURNING (SELECT attempts_left FROM auth_rate_limits WHERE identifier = $1)",
        format!("upload:{user_id}")
    );
    assert_eq!(left, 299.0);

    let refused = app.upload(PNG.to_vec(), "image/png", Some(&session)).await;
    assert_eq!(refused.status, StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(refused.body["code"], "upload.tooMany");
    app.upload(PNG.to_vec(), "image/png", Some(&other))
        .await
        .ok();
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn unknown_files_are_not_found(db: PgPool) {
    let app = TestApp::new(db);
    let missing = app
        .get(&format!("/api/files/{}", Uuid::new_v4()), None)
        .await;
    assert_eq!(missing.status, StatusCode::NOT_FOUND);
    let invalid = app.get("/api/files/kein-uuid", None).await;
    assert_eq!(invalid.status, StatusCode::NOT_FOUND);
}

async fn upload(app: &TestApp, session: &str, days_old: i32) -> Uuid {
    let reply = app.upload(PNG.to_vec(), "image/png", Some(session)).await;
    let id: Uuid = reply.body["storageId"].as_str().unwrap().parse().unwrap();
    exec!(
        &app.state.db,
        "UPDATE files SET created_at = now() - make_interval(days => $2) WHERE id = $1",
        id,
        days_old
    );
    id
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn cleanup_deletes_old_files_nothing_references(db: PgPool) {
    let (app, session) = signed_in(&db).await;
    let (user_id, ..) = app.user("erika@example.org").await;
    let orphan = upload(&app, &session, 3).await;
    let fresh = upload(&app, &session, 0).await;
    let product_image = upload(&app, &session, 3).await;
    let logo = upload(&app, &session, 3).await;

    let category: Uuid = scalar!(
        &db,
        "INSERT INTO categories (label) VALUES ('Ski') RETURNING id"
    );
    let product: Uuid = scalar!(
        &db,
        "INSERT INTO products (title, vendor_id, description, condition, category_id, price,
                               ready_for_sale, sold)
         VALUES ('Ski', $1, '', 'good', $2, 50, true, false) RETURNING id",
        user_id,
        category
    );
    exec!(
        &db,
        "INSERT INTO product_images (product_id, position, file_id) VALUES ($1, 0, $2)",
        product,
        product_image
    );
    exec!(
        &db,
        "INSERT INTO site_settings (logo_id, updated_at, updated_by) VALUES ($1, now(), $2)",
        logo,
        user_id
    );

    storage::cleanup_orphaned_uploads(app.state.clone(), json!({ "batchSize": 500 }))
        .await
        .unwrap();

    let left: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM files ORDER BY created_at")
        .fetch_all(&db)
        .await
        .unwrap();
    assert!(!left.contains(&orphan));
    for kept in [fresh, product_image, logo] {
        assert!(left.contains(&kept));
    }
    // The bytes are gone too
    let gone = app.get(&format!("/api/files/{orphan}"), None).await;
    assert_eq!(gone.status, StatusCode::NOT_FOUND);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_referenced_file_cannot_be_deleted(db: PgPool) {
    let (app, session) = signed_in(&db).await;
    let (user_id, ..) = app.user("erika@example.org").await;
    let logo = upload(&app, &session, 0).await;
    exec!(
        &db,
        "INSERT INTO site_settings (logo_id, updated_at, updated_by) VALUES ($1, now(), $2)",
        logo,
        user_id
    );
    let mut conn = db.acquire().await.unwrap();
    assert!(storage::delete(&app.state, &mut conn, logo).await.is_err());
    let file = app.get(&format!("/api/files/{logo}"), None).await;
    assert_eq!(file.status, StatusCode::OK);
}

/// A photo as Safari uploaded it: noisy, so the PNG is large
fn photo(width: u32, height: u32) -> Vec<u8> {
    let picture = image::RgbImage::from_fn(width, height, |x, y| {
        let noise = (x.wrapping_mul(7919) ^ y.wrapping_mul(104_729)) % 32;
        image::Rgb([(x % 200 + noise) as u8, (y % 200 + noise) as u8, 90])
    });
    let mut png = std::io::Cursor::new(Vec::new());
    picture.write_to(&mut png, image::ImageFormat::Png).unwrap();
    png.into_inner()
}

async fn stored_previews(app: &TestApp) -> usize {
    let folder = object_store::path::Path::from("previews");
    let files: Vec<_> = app
        .state
        .storage
        .list(Some(&folder))
        .try_collect()
        .await
        .unwrap();
    files.len()
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn pictures_come_as_small_as_they_are_shown(db: PgPool) {
    let (app, session) = signed_in(&db).await;
    let original = photo(900, 1200);
    let reply = app
        .upload(original.clone(), "image/png", Some(&session))
        .await
        .ok();
    let id: Uuid = reply.body["storageId"].as_str().unwrap().parse().unwrap();
    assert_eq!(stored_previews(&app).await, 0);

    // 300 is no width there is: the next larger one, so copies of all sizes cannot pile up
    for (asked, width, height) in [(160, 160, 213), (300, 400, 533), (9999, 900, 1200)] {
        let copy = app.get(&format!("/api/files/{id}?w={asked}"), None).await;
        assert_eq!(copy.status, StatusCode::OK);
        assert_eq!(copy.headers[header::CONTENT_TYPE], "image/webp");
        assert_eq!(copy.headers[header::X_CONTENT_TYPE_OPTIONS], "nosniff");
        assert!(
            copy.headers[header::CACHE_CONTROL]
                .to_str()
                .unwrap()
                .contains("immutable")
        );
        assert!(copy.bytes.len() < original.len() / 2);
        let picture = image::load_from_memory(&copy.bytes).unwrap();
        assert_eq!((picture.width(), picture.height()), (width, height));
    }
    assert_eq!(stored_previews(&app).await, 3);
    // Kept, not made again
    app.get(&format!("/api/files/{id}?w=400"), None).await;
    assert_eq!(stored_previews(&app).await, 3);
    let file = app.get(&format!("/api/files/{id}"), None).await;
    assert_eq!(file.bytes, original);
    let invalid = app.get(&format!("/api/files/{id}?w=breit"), None).await;
    assert_eq!(invalid.status, StatusCode::BAD_REQUEST);

    // Nothing of a deleted picture stays behind
    let mut conn = db.acquire().await.unwrap();
    storage::delete(&app.state, &mut conn, id).await.unwrap();
    assert_eq!(stored_previews(&app).await, 0);
    let gone = app.get(&format!("/api/files/{id}?w=400"), None).await;
    assert_eq!(gone.status, StatusCode::NOT_FOUND);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn pictures_that_cannot_be_made_smaller_come_as_they_are(db: PgPool) {
    let (app, session) = signed_in(&db).await;
    let broken = upload(&app, &session, 0).await;
    let mut jpeg = std::io::Cursor::new(Vec::new());
    image::RgbImage::new(300, 200)
        .write_to(&mut jpeg, image::ImageFormat::Jpeg)
        .unwrap();
    let jpeg = jpeg.into_inner();
    let reply = app.upload(jpeg.clone(), "image/jpeg", Some(&session)).await;
    let small = reply.ok().body["storageId"].as_str().unwrap().to_owned();
    // The second time from the note that the original serves
    for _ in 0..2 {
        let copy = app.get(&format!("/api/files/{broken}?w=160"), None).await;
        assert_eq!(copy.status, StatusCode::OK);
        assert_eq!(copy.bytes, PNG);
        assert_eq!(copy.headers[header::CONTENT_TYPE], "image/png");
        let copy = app.get(&format!("/api/files/{small}?w=400"), None).await;
        assert_eq!(copy.bytes, jpeg);
        assert_eq!(copy.headers[header::CONTENT_TYPE], "image/jpeg");
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn many_visitors_at_once_get_the_same_copy(db: PgPool) {
    let (app, session) = signed_in(&db).await;
    let reply = app
        .upload(photo(600, 400), "image/png", Some(&session))
        .await
        .ok();
    let path = format!(
        "/api/files/{}?w=160",
        reply.body["storageId"].as_str().unwrap()
    );
    let copies = futures::future::join_all((0..12).map(|_| app.get(&path, None))).await;
    for copy in &copies {
        assert_eq!(copy.status, StatusCode::OK);
        assert_eq!(copy.bytes, copies[0].bytes);
    }
    assert_eq!(stored_previews(&app).await, 1);
    assert_eq!(
        app.state.previews.available_permits(),
        previews::parallel_renders()
    );
}
