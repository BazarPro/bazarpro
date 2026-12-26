//! Attachments of messages to sellers (#425) and documents on the page of a bazaar (#444).

use crate::common;
use crate::events::edit_args;

use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use bazarpro_backend::modules::documents::{
    MAX_ATTACHMENTS, MAX_DOCUMENT_BYTES, MAX_EVENT_DOCUMENTS,
};
use bazarpro_backend::{modules::retention, storage};
use common::fixtures::{self, EventSpec};
use common::{Reply, TestApp};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

const PDF: &[u8] = b"%PDF-1.7\ntest document";
const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR-test-image";

struct Setup {
    app: TestApp,
    db: PgPool,
    event: Uuid,
    organizer: String,
    helper: String,
    anna: String,
    ben: String,
    stranger: String,
    admin: String,
}

/// A public bazaar with a helper and two sellers: Anna handed an item in, Ben did not.
async fn setup(db: PgPool) -> Setup {
    let organizer = fixtures::user(&db, "Orga").await;
    let event = fixtures::event(&db, EventSpec::new("Fahrradbörse", organizer)).await;
    let mut sessions = Vec::new();
    for (name, role) in [
        ("Helfer", Some("coorganizer")),
        ("Anna", Some("seller")),
        ("Ben", Some("seller")),
        ("Fremd", None),
    ] {
        let user = fixtures::user(&db, name).await;
        if let Some(role) = role {
            fixtures::role(&db, event, user, role).await;
        }
        if name == "Anna" {
            let product = fixtures::product(&db, user, "Rad", 50.0).await;
            fixtures::event_product(&db, event, product, "available").await;
        }
        sessions.push(fixtures::session(&db, user).await);
    }
    let admin = fixtures::admin(&db, "Admin").await;
    let [helper, anna, ben, stranger] = sessions.try_into().unwrap();
    Setup {
        app: TestApp::new(db.clone()),
        event,
        organizer: fixtures::session(&db, organizer).await,
        helper,
        anna,
        ben,
        stranger,
        admin: fixtures::session(&db, admin).await,
        db,
    }
}

async fn send_file(app: &TestApp, bytes: &[u8], session: Option<&str>) -> Reply {
    // The browser may claim anything
    let mut request = Request::post("/api/documents").header(header::CONTENT_TYPE, "text/html");
    if let Some(token) = session {
        request = request.header(header::COOKIE, format!("bazarpro_session={token}"));
    }
    app.request(request.body(Body::from(bytes.to_vec())).unwrap())
        .await
}

impl Setup {
    async fn upload(&self, bytes: &[u8], session: &str) -> String {
        let reply = send_file(&self.app, bytes, Some(session)).await.ok();
        reply.body["fileId"].as_str().unwrap().to_owned()
    }

    async fn open(&self, document: &str, session: Option<&str>) -> StatusCode {
        self.app
            .get(&format!("/api/documents/{document}"), session)
            .await
            .status
    }

    async fn send(&self, audience: &str, attachments: Value) -> Reply {
        let args = json!({
            "eventId": self.event, "subject": "Lageplan", "body": "Anbei der Lageplan.",
            "audience": audience, "important": false, "attachments": attachments,
        });
        self.app
            .mutation(
                "broadcasts.sendSellerBroadcast",
                args,
                Some(&self.organizer),
            )
            .await
    }

    async fn messages(&self, session: &str) -> Value {
        let args = json!({ "eventId": self.event });
        self.app
            .query("broadcasts.listEventBroadcasts", args, Some(session))
            .await
            .body["value"]
            .clone()
    }

    async fn save(&self, documents: Value) -> Reply {
        let mut args = edit_args(&self.app, &self.organizer, self.event).await;
        args["documents"] = documents;
        self.app
            .mutation("events.editEvent", args, Some(&self.organizer))
            .await
    }

    /// What the page of the bazaar lists; none when the page is closed to the viewer
    async fn listed(&self, session: Option<&str>) -> Vec<(String, String)> {
        let args = json!({ "id": self.event });
        let page = self
            .app
            .query("events.getPublicEventForViewer", args, session)
            .await
            .body["value"]
            .clone();
        let documents = page["documents"].as_array().cloned().unwrap_or_default();
        documents
            .iter()
            .map(|d| {
                let text = |key: &str| d[key].as_str().unwrap().to_owned();
                (text("_id"), text("title"))
            })
            .collect()
    }

    /// A flyer on the page of the bazaar; its id
    async fn flyer(&self) -> String {
        let file = self.upload(PDF, &self.organizer).await;
        self.save(json!([{ "fileId": file, "title": "Flyer" }]))
            .await
            .ok();
        self.listed(Some(&self.organizer)).await.remove(0).0
    }

    async fn set(&self, sql: &str) {
        sqlx::query(sqlx::AssertSqlSafe(format!(
            "UPDATE events SET {sql} WHERE id = $1"
        )))
        .bind(self.event)
        .execute(&self.db)
        .await
        .unwrap();
    }

    async fn files(&self) -> i64 {
        scalar!(&self.db, "SELECT count(*) FROM files")
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn uploads_are_checked_by_sign_in_content_and_size(db: PgPool) {
    let s = setup(db).await;
    let refused = send_file(&s.app, PDF, None).await;
    assert_eq!(refused.status, StatusCode::UNAUTHORIZED);
    for bytes in [
        &b"<html><script>alert(1)</script>"[..],
        b"<svg xmlns=\"http://www.w3.org/2000/svg\"/>",
        b"PK\x03\x04 docx",
        b"",
    ] {
        let refused = send_file(&s.app, bytes, Some(&s.organizer)).await;
        assert_eq!(refused.status, StatusCode::UNSUPPORTED_MEDIA_TYPE);
        assert_eq!(refused.body["code"], "document.unsupportedType");
    }
    let mut big = PDF.to_vec();
    big.resize(MAX_DOCUMENT_BYTES + 1, 0);
    let refused = send_file(&s.app, &big, Some(&s.organizer)).await;
    assert_eq!(refused.status, StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(refused.body["code"], "document.tooLarge");
    assert_eq!(refused.body["params"]["max"], "10");
    assert_eq!(s.files().await, 0);

    let stored = send_file(&s.app, PDF, Some(&s.organizer)).await.ok();
    assert_eq!(stored.body["contentType"], "application/pdf");
    assert_eq!(stored.body["size"], PDF.len());
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_private_file_is_no_public_picture(db: PgPool) {
    let s = setup(db).await;
    let file = s.upload(PNG, &s.organizer).await;
    for path in [
        format!("/api/files/{file}"),
        format!("/api/files/{file}?w=160"),
    ] {
        let direct = s.app.get(&path, Some(&s.organizer)).await;
        assert_eq!(direct.status, StatusCode::NOT_FOUND);
    }
    assert_eq!(
        s.open(&file, Some(&s.organizer)).await,
        StatusCode::NOT_FOUND
    );
    let urls = s
        .app
        .query(
            "products.getImageUrls",
            json!({ "storageIds": [file] }),
            None,
        )
        .await;
    assert_eq!(urls.body["value"], json!([]));
    // As a cover it would become public
    let mut args = edit_args(&s.app, &s.organizer, s.event).await;
    args["coverImage"] = json!(file);
    let refused = s
        .app
        .mutation("events.editEvent", args, Some(&s.organizer))
        .await;
    assert_eq!(refused.body["code"], "FILE_NOT_FOUND");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn attachments_open_only_for_recipients_and_the_team(db: PgPool) {
    let s = setup(db).await;
    let file = s.upload(PDF, &s.organizer).await;
    s.send("accepted", json!([{ "fileId": file, "title": "Lageplan" }]))
        .await
        .ok();
    let attachment = s.messages(&s.anna).await[0]["attachments"][0].clone();
    assert_eq!(attachment["title"], "Lageplan");
    assert_eq!(attachment["contentType"], "application/pdf");
    assert_eq!(attachment["size"], PDF.len());
    let id = attachment["_id"].as_str().unwrap();
    let message: Uuid = scalar!(&s.db, "SELECT id FROM event_broadcasts");
    // Not on the page of the bazaar, which everybody sees
    assert!(s.listed(None).await.is_empty());

    for (session, open) in [
        (Some(&s.organizer), true),
        (Some(&s.helper), true),
        (Some(&s.admin), true),
        (Some(&s.anna), true),
        // Sells here too, but did not get this message
        (Some(&s.ben), false),
        (Some(&s.stranger), false),
        (None, false),
    ] {
        let session = session.map(String::as_str);
        let expected = if open {
            StatusCode::OK
        } else {
            StatusCode::NOT_FOUND
        };
        assert_eq!(s.open(id, session).await, expected);
        let page = s
            .app
            .query("broadcasts.getMessage", json!({ "id": message }), session)
            .await;
        assert_eq!(page.body["value"].is_object(), open);
    }

    // Blocked by the moderation: only the team
    s.set("hidden_at = now(), hidden_by = organizer_id, hidden_reason = 'x'")
        .await;
    assert_eq!(s.open(id, Some(&s.anna)).await, StatusCode::NOT_FOUND);
    assert_eq!(s.open(id, Some(&s.organizer)).await, StatusCode::OK);
    s.set("hidden_at = NULL, hidden_by = NULL, hidden_reason = NULL")
        .await;
    assert_eq!(s.open(id, Some(&s.anna)).await, StatusCode::OK);
    // No longer a seller here
    exec!(&s.db, "DELETE FROM event_roles WHERE role = 'seller'");
    assert_eq!(s.open(id, Some(&s.anna)).await, StatusCode::NOT_FOUND);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn downloads_are_never_a_page_nor_cached(db: PgPool) {
    let s = setup(db).await;
    let (pdf, png) = (
        s.upload(PDF, &s.organizer).await,
        s.upload(PNG, &s.organizer).await,
    );
    s.save(json!([
        { "fileId": pdf, "title": "Größen <b>.html" },
        { "fileId": png, "title": "Plan" },
    ]))
    .await
    .ok();
    let listed = s.listed(None).await;
    let get = |index: usize| {
        let path = format!("/api/documents/{}", listed[index].0);
        let app = &s.app;
        async move { app.get(&path, None).await }
    };
    let (pdf, png) = (get(0).await, get(1).await);
    assert_eq!(pdf.bytes, PDF);
    assert_eq!(pdf.headers[header::CONTENT_TYPE], "application/pdf");
    assert_eq!(
        pdf.headers[header::CONTENT_DISPOSITION],
        "attachment; filename=\"Gr__en _b_.html.pdf\"; filename*=UTF-8''Gr%C3%B6%C3%9Fen%20_b_.html.pdf"
    );
    assert_eq!(png.headers[header::CONTENT_TYPE], "image/png");
    assert!(
        png.headers[header::CONTENT_DISPOSITION]
            .to_str()
            .unwrap()
            .starts_with("inline")
    );
    for file in [pdf, png] {
        assert_eq!(file.headers[header::X_CONTENT_TYPE_OPTIONS], "nosniff");
        assert_eq!(file.headers[header::CACHE_CONTROL], "private, no-store");
        assert_eq!(
            file.headers[header::CONTENT_SECURITY_POLICY],
            "default-src 'none'; sandbox"
        );
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn documents_follow_the_visibility_of_the_page(db: PgPool) {
    let s = setup(db).await;
    let flyer = s.flyer().await;
    let (visitor, signed_in) = (None, Some(s.stranger.as_str()));
    for (state, for_visitors, for_signed_in) in [
        ("visibility = 'public'", true, true),
        ("visibility = 'logged-in'", false, true),
        // Open to whoever has the link, like the page
        ("visibility = 'approved'", true, true),
        ("visibility = 'public', held_back = true", false, false),
        (
            "held_back = false, is_approved = false, approval_status = 'pending'",
            false,
            false,
        ),
        (
            "is_approved = true, approval_status = 'approved', hidden_at = now(), hidden_by = organizer_id, hidden_reason = 'x'",
            false,
            false,
        ),
        (
            "hidden_at = NULL, hidden_by = NULL, hidden_reason = NULL, start_date = now() - interval '3 years',
             end_date = now() - interval '3 years'",
            false,
            false,
        ),
    ] {
        s.set(state).await;
        for (session, open) in [(visitor, for_visitors), (signed_in, for_signed_in)] {
            let status = s.open(&flyer, session).await;
            assert_eq!(status == StatusCode::OK, open, "{state}: {status}");
            // The same answer as the page itself
            assert_eq!(s.listed(session).await.len() == 1, open, "{state}");
        }
        for team in [&s.organizer, &s.helper, &s.admin] {
            assert_eq!(s.open(&flyer, Some(team)).await, StatusCode::OK, "{state}");
        }
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn documents_are_sorted_renamed_replaced_and_removed(db: PgPool) {
    let s = setup(db).await;
    let mut uploads = Vec::new();
    for _ in 0..3 {
        uploads.push(s.upload(PDF, &s.organizer).await);
    }
    s.save(json!([
        { "fileId": uploads[0], "title": "Flyer" },
        { "fileId": uploads[1], "title": "Regeln" },
        { "fileId": uploads[2], "title": "Packanleitung" },
    ]))
    .await
    .ok();
    let old = s.listed(None).await;
    let (flyer, rules, packing) = (&old[0].0, &old[1].0, &old[2].0);

    // An edit that does not name them (older apps) leaves them alone
    let args = edit_args(&s.app, &s.organizer, s.event).await;
    s.app
        .mutation("events.editEvent", args, Some(&s.organizer))
        .await
        .ok();
    assert_eq!(s.listed(None).await, old);

    let new = s.upload(PNG, &s.organizer).await;
    s.save(json!([
        { "documentId": packing, "title": "So packst du richtig" },
        // Replaced: the old file goes with its link
        { "documentId": flyer, "fileId": new, "title": "Flyer" },
    ]))
    .await
    .ok();
    let now = s.listed(None).await;
    assert_eq!(
        now.iter().map(|(_, t)| t.as_str()).collect::<Vec<_>>(),
        ["So packst du richtig", "Flyer"]
    );
    assert_eq!(&now[0].0, packing);
    assert_ne!(&now[1].0, flyer);
    for gone in [flyer, rules] {
        assert_eq!(
            s.open(gone, Some(&s.organizer)).await,
            StatusCode::NOT_FOUND
        );
    }
    assert_eq!(s.open(&now[1].0, None).await, StatusCode::OK);
    s.app.run_jobs().await;
    assert_eq!(s.files().await, 2);

    s.save(json!([])).await.ok();
    assert_eq!(s.open(packing, None).await, StatusCode::NOT_FOUND);
    s.app.run_jobs().await;
    assert_eq!(s.files().await, 0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn number_and_titles_are_limited(db: PgPool) {
    let s = setup(db).await;
    let mut documents = Vec::new();
    for index in 0..=MAX_EVENT_DOCUMENTS {
        let file = s.upload(PDF, &s.organizer).await;
        documents.push(json!({ "fileId": file, "title": format!("Nr. {index}") }));
    }
    let refused = s.save(json!(documents)).await;
    assert_eq!(refused.body["code"], "document.tooMany");
    s.save(json!(documents[..MAX_EVENT_DOCUMENTS])).await.ok();

    let attachments = &documents[..=MAX_ATTACHMENTS];
    let refused = s.send("all", json!(attachments)).await;
    assert_eq!(refused.body["code"], "document.tooMany");
    for title in ["  ", &"x".repeat(81)] {
        let mut one = documents[MAX_EVENT_DOCUMENTS].clone();
        one["title"] = json!(title);
        let refused = s.send("all", json!([one])).await;
        assert_eq!(refused.body["code"], "document.titleLength");
    }
    // Nothing of the refused messages was sent
    let sent: i64 = scalar!(&s.db, "SELECT count(*) FROM event_broadcasts");
    assert_eq!(sent, 0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn parallel_saves_do_not_get_past_the_limit(db: PgPool) {
    let s = setup(db).await;
    let mut lists = Vec::new();
    for _ in 0..3 {
        let mut list = Vec::new();
        for index in 0..6 {
            let file = s.upload(PDF, &s.organizer).await;
            list.push(json!({ "fileId": file, "title": format!("Nr. {index}") }));
        }
        lists.push(list);
    }
    futures::future::join_all(lists.into_iter().map(|list| s.save(json!(list)))).await;
    // The last one wins as a whole
    assert_eq!(s.listed(None).await.len(), 6);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn files_and_documents_of_others_are_refused(db: PgPool) {
    let s = setup(db).await;
    let foreign = s.upload(PDF, &s.stranger).await;
    let flyer = s.flyer().await;
    let refused = s
        .send("all", json!([{ "fileId": foreign, "title": "Fremd" }]))
        .await;
    assert_eq!(refused.status, StatusCode::NOT_FOUND);
    assert_eq!(refused.body["code"], "document.gone");
    // A document of the page is no attachment
    let refused = s
        .send("all", json!([{ "documentId": flyer, "title": "Flyer" }]))
        .await;
    assert_eq!(refused.body["code"], "document.gone");

    // Another bazaar, also of the same organizer, cannot take over or remove documents
    let organizer: Uuid = scalar!(&s.db, "SELECT organizer_id FROM events");
    let other = fixtures::event(&s.db, EventSpec::new("Anderer", organizer)).await;
    let mut args = edit_args(&s.app, &s.organizer, other).await;
    args["documents"] = json!([{ "documentId": flyer, "title": "Flyer" }]);
    let refused = s
        .app
        .mutation("events.editEvent", args, Some(&s.organizer))
        .await;
    assert_eq!(refused.body["code"], "document.gone");
    // Only the organizer edits
    let mut args = edit_args(&s.app, &s.organizer, s.event).await;
    args["documents"] = json!([]);
    for session in [&s.helper, &s.anna, &s.stranger] {
        let refused = s
            .app
            .mutation("events.editEvent", args.clone(), Some(session))
            .await;
        assert_eq!(refused.status, StatusCode::FORBIDDEN);
    }
    assert_eq!(s.open(&flyer, None).await, StatusCode::OK);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_new_bazaar_takes_documents_along(db: PgPool) {
    let s = setup(db).await;
    let flyer = s.flyer().await;
    let mut args = edit_args(&s.app, &s.organizer, s.event).await;
    args.as_object_mut().unwrap().remove("id");
    args["title"] = json!("Der nächste");
    args["visibility"] = json!("logged-in");
    args["documents"] = json!([{ "documentId": flyer, "title": "Flyer" }]);
    let refused = s
        .app
        .mutation("events.createEvent", args.clone(), Some(&s.stranger))
        .await;
    assert_eq!(refused.body["code"], "document.gone");
    let created = s
        .app
        .mutation("events.createEvent", args, Some(&s.organizer))
        .await
        .ok();
    let next = created.body["value"].as_str().unwrap().to_owned();
    let copy: Uuid = scalar!(
        &s.db,
        "SELECT id FROM documents WHERE event_id = $1::uuid",
        &next
    );
    let copy = copy.to_string();
    assert_ne!(copy, flyer);
    // Each follows its own bazaar, and removing one leaves the other its file
    assert_eq!(s.open(&copy, None).await, StatusCode::NOT_FOUND);
    s.save(json!([])).await.ok();
    s.app.run_jobs().await;
    assert_eq!(s.open(&flyer, None).await, StatusCode::NOT_FOUND);
    assert_eq!(s.open(&copy, Some(&s.stranger)).await, StatusCode::OK);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_mail_names_the_files_and_leads_to_them(db: PgPool) {
    let s = setup(db).await;
    let walk_in: Uuid = scalar!(
        &s.db,
        "INSERT INTO users (name, contact_email, managed_by_event_id, status)
         VALUES ('Walk-in', 'walkin@example.org', $1, 'active') RETURNING id",
        s.event
    );
    fixtures::role(&s.db, s.event, walk_in, "seller").await;
    let preview = s
        .app
        .query(
            "broadcasts.getBroadcastPreview",
            json!({ "eventId": s.event, "audience": "all" }),
            Some(&s.organizer),
        )
        .await;
    assert_eq!(preview.body["value"]["recipients"], 3);
    assert_eq!(preview.body["value"]["withoutAccount"], 1);

    let file = s.upload(PDF, &s.organizer).await;
    s.send("all", json!([{ "fileId": file, "title": "Lageplan" }]))
        .await
        .ok();
    let mail = |to: &'static str| {
        let db = s.db.clone();
        async move {
            let mail: Value = scalar!(
                &db,
                "SELECT payload FROM jobs WHERE payload->>'to' = $1",
                to
            );
            mail
        }
    };
    let message: Uuid = scalar!(&s.db, "SELECT id FROM event_broadcasts");
    let with_account = mail("anna@test.example").await;
    assert_eq!(with_account["link"]["path"], format!("/messages/{message}"));
    let last = with_account["paragraphs"]
        .as_array()
        .unwrap()
        .last()
        .unwrap();
    assert!(last.as_str().unwrap().contains("Lageplan"));
    // Who cannot sign in is not sent to a login
    let without = mail("walkin@example.org").await;
    assert_eq!(
        without["link"]["path"],
        format!("/public-events/{}", s.event)
    );
    assert!(without["more"].is_null());
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn helpers_without_an_account_read_of_files_but_get_no_link(db: PgPool) {
    let s = setup(db).await;
    sqlx::query(
        "WITH task AS (
           INSERT INTO volunteer_tasks (event_id, title, starts, ends, capacity, supplies, variants, instructions, external)
           SELECT id, 'Aufbau', 4102444800000, 4102452000000, 3, false, '[]', '', true
           FROM events WHERE id = $1 RETURNING id, event_id),
         guest AS (
           INSERT INTO volunteer_guests (event_id, name, email, locale, token_hash, wishes)
           SELECT event_id, 'Gast', 'gast@example.org', 'de', 'hash', '[]' FROM task RETURNING id)
         INSERT INTO volunteer_entries (task_id, event_id, guest, guest_id)
         SELECT task.id, task.event_id, 'Gast', guest.id FROM task, guest",
    )
    .bind(s.event)
    .execute(&s.db)
    .await
    .unwrap();
    let args = json!({ "eventId": s.event, "audience": "volunteers" });
    let name = "broadcasts.getBroadcastPreview";
    let preview = s.app.query(name, args, Some(&s.organizer)).await;
    assert_eq!(preview.body["value"]["recipients"], 1);
    assert_eq!(preview.body["value"]["withoutAccount"], 1);

    let file = s.upload(PDF, &s.organizer).await;
    s.send(
        "volunteers",
        json!([{ "fileId": file, "title": "Hallenplan" }]),
    )
    .await
    .ok();
    let mail: Value = scalar!(
        &s.db,
        "SELECT payload FROM jobs WHERE payload->>'to' = 'gast@example.org'"
    );
    let last = mail["paragraphs"].as_array().unwrap().last().unwrap();
    assert!(last.as_str().unwrap().contains("Hallenplan"));
    assert!(mail["link"].is_null() && mail["more"].is_null());
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn discarded_uploads_are_cleaned_up(db: PgPool) {
    let s = setup(db).await;
    let used = s.upload(PDF, &s.organizer).await;
    s.save(json!([{ "fileId": used, "title": "Flyer" }]))
        .await
        .ok();
    let removed = s.upload(PDF, &s.organizer).await;
    let foreign = s.upload(PDF, &s.stranger).await;
    let left = s.upload(PDF, &s.organizer).await;
    let args = json!({ "fileIds": [used, removed, foreign] });
    let refused = s
        .app
        .mutation("documents.discardUploads", args.clone(), None)
        .await;
    assert_eq!(refused.status, StatusCode::UNAUTHORIZED);
    s.app
        .mutation("documents.discardUploads", args, Some(&s.organizer))
        .await
        .ok();
    s.app.run_jobs().await;
    let stored = |db: PgPool| async move {
        let ids: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM files")
            .fetch_all(&db)
            .await
            .unwrap();
        let mut ids: Vec<String> = ids.iter().map(Uuid::to_string).collect();
        ids.sort();
        ids
    };
    let mut expected = vec![used.clone(), foreign, left];
    expected.sort();
    assert_eq!(stored(s.db.clone()).await, expected);

    // The form was closed without saving: the hourly job
    exec!(
        &s.db,
        "UPDATE files SET created_at = now() - interval '1 day'"
    );
    storage::cleanup_orphaned_uploads(s.app.state.clone(), json!({}))
        .await
        .unwrap();
    assert_eq!(stored(s.db.clone()).await, [used]);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn documents_go_with_the_content_of_the_bazaar(db: PgPool) {
    let s = setup(db).await;
    let flyer = s.flyer().await;
    let file = s.upload(PNG, &s.organizer).await;
    s.send("all", json!([{ "fileId": file, "title": "Plan" }]))
        .await
        .ok();
    s.set("start_date = now() - interval '2 years', end_date = now() - interval '2 years'")
        .await;
    retention::run_job(s.app.state.clone(), json!({}))
        .await
        .unwrap();
    s.app.run_jobs().await;
    assert_eq!(s.files().await, 0);
    assert_eq!(
        s.open(&flyer, Some(&s.organizer)).await,
        StatusCode::NOT_FOUND
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn deleting_the_bazaar_closes_its_documents(db: PgPool) {
    let s = setup(db).await;
    let flyer = s.flyer().await;
    s.app
        .mutation(
            "events.deleteEvent",
            json!({ "id": s.event }),
            Some(&s.organizer),
        )
        .await
        .ok();
    assert_eq!(
        s.open(&flyer, Some(&s.organizer)).await,
        StatusCode::NOT_FOUND
    );
}
