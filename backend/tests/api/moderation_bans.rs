//! What a decision of the moderation does to the content and who hears what: from the
//! click of the administrator to the mail that really goes out.

use crate::common;

use axum::http::StatusCode;
use bazarpro_backend::mail::Mail;
use chrono::{Duration, Utc};
use common::desk::Desk;
use common::fixtures;
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

struct Setup {
    desk: Desk,
    admin: String,
    seller: String,
}

/// A running bazaar with offers, questions and reservations.
async fn setup(db: PgPool) -> Setup {
    let features = json!({
        "publicCatalog": true,
        "priceOffers": true,
        "questions": true,
        "reservations": true,
        "reservationsEndAt": (Utc::now() + Duration::hours(3)).timestamp_millis(),
    });
    let desk = Desk::new(db.clone(), features).await;
    let admin = fixtures::admin(&db, "Admin").await;
    Setup {
        admin: fixtures::session(&db, admin).await,
        seller: fixtures::session(&db, desk.seller).await,
        desk,
    }
}

impl Setup {
    async fn moderate(&self, function: &str, args: Value) -> Value {
        self.desk
            .app
            .mutation(&format!("moderation.{function}"), args, Some(&self.admin))
            .await
            .ok()
            .body["value"]
            .clone()
    }

    async fn ban(&self, hide_content: bool) {
        let args = json!({ "userId": self.desk.seller, "reason": "Beleidigende Artikel",
                           "reporterMessage": "Danke fürs Hinschauen", "hideContent": hide_content });
        self.moderate("banUser", args).await;
    }

    async fn report(&self, target_type: &str, target: Value, email: &str) {
        let args = json!({ "targetType": target_type, "targetId": target, "reason": "offensive",
                           "details": "Der Text ist beleidigend.", "email": email, "locale": "en" });
        self.desk
            .app
            .mutation("moderation.reportContent", args, None)
            .await
            .ok();
    }

    /// Runs the jobs and takes the mails that really went out to an address.
    async fn sent_to(&self, to: &str) -> Vec<Mail> {
        self.desk.app.run_jobs().await;
        let mut sent = self.desk.app.sent.lock().unwrap();
        let (mine, rest) = sent.drain(..).partition(|mail| mail.to == to);
        *sent = rest;
        mine
    }

    async fn is_public(&self, product: Uuid) -> bool {
        let args = json!({ "productId": product });
        let reply = self.desk.app.query("products.getProduct", args, None).await;
        !reply.ok().body["value"].is_null()
    }

    async fn questions(&self, product: Uuid) -> usize {
        let args = json!({ "productId": product });
        let reply = self
            .desk
            .app
            .query("productQuestions.listForProduct", args, None)
            .await;
        reply.ok().body["value"].as_array().unwrap().len()
    }

    async fn open_reports(&self) -> i64 {
        scalar!(
            &self.desk.db,
            "SELECT count(*) FROM reports WHERE status = 'open'"
        )
    }
}

const SELLER: &str = "seller@test.example";

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_banned_account_really_gets_the_reason_and_nothing_else(db: PgPool) {
    let s = setup(db.clone()).await;
    let (ski, relation) = s.desk.item("Ski", 50.0).await;
    s.ban(false).await;
    let mails = s.sent_to(SELLER).await;
    assert_eq!(mails.len(), 1);
    assert_eq!(mails[0].subject, "Dein BazarPro-Konto wurde gesperrt");
    assert!(mails[0].text.contains("Begründung: Beleidigende Artikel"));
    assert!(mails[0].text.contains("für falsch hältst"));
    assert!(mails[0].text.contains("/contact"));
    // What the reporter reads is not for the seller
    assert!(!mails[0].text.contains("Danke fürs Hinschauen"));

    // An item hidden after the ban, as its dialog promises
    let args = json!({ "productId": ski, "reason": "Auch der hier" });
    s.moderate("hideProduct", args).await;
    let mails = s.sent_to(SELLER).await;
    assert_eq!(mails.len(), 1);
    assert!(mails[0].text.contains("Auch der hier"));

    // Everything else stays blocked, also mails queued before the ban
    s.desk
        .sell(json!({ "eventProductId": relation }))
        .await
        .ok();
    exec!(
        &db,
        "INSERT INTO jobs (kind, payload) VALUES ('mail.notification', $1)",
        json!({ "userId": s.desk.seller, "to": SELLER, "subject": "Verkauft", "heading": "H",
                "paragraphs": [], "link": null, "footnote": null, "locale": "de", "unsubscribe": null })
    );
    assert!(s.sent_to(SELLER).await.is_empty());
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_ban_takes_the_content_away_and_lifting_it_brings_it_back(db: PgPool) {
    let s = setup(db.clone()).await;
    let (ski, _) = s.desk.item("Ski", 50.0).await;
    let (boots, boots_here) = s.desk.item("Boots", 20.0).await;
    let (insult, _) = s.desk.item("Trottel", 5.0).await;
    let (earlier, _) = s.desk.item("Earlier", 5.0).await;
    exec!(&db, "UPDATE products SET accepts_offers = true");
    let args = json!({ "productId": earlier, "reason": "Schon vorher" });
    s.moderate("hideProduct", args).await;

    // A question of the seller about somebody else's item
    let other = fixtures::user(&db, "Other").await;
    let (lamp, _) = s.desk.item_of(other, "Lamp", 9.0).await;
    let args = json!({ "productId": lamp, "question": "Funktioniert sie?" });
    s.desk
        .app
        .mutation("productQuestions.ask", args, Some(&s.seller))
        .await
        .ok();
    // Somebody agreed on a price for the skis and somebody reserved the boots
    let buyer = fixtures::session(&db, fixtures::user(&db, "Buyer").await).await;
    let args = json!({ "productId": ski, "amount": 40.0 });
    let offer = s
        .desk
        .app
        .mutation("offers.makeOffer", args, Some(&buyer))
        .await
        .ok()
        .body["value"]
        .clone();
    let args = json!({ "offerId": offer, "accept": true });
    s.desk
        .app
        .mutation("offers.respondToOffer", args, Some(&s.seller))
        .await
        .ok();
    let args = json!({ "eventId": s.desk.event, "productIds": [boots], "name": "Erika",
                       "email": "erika@example.org" });
    s.desk
        .app
        .mutation("reservations.create", args, None)
        .await
        .ok();
    s.report("product", json!(insult), "melder@example.org")
        .await;
    s.desk.app.run_jobs().await;
    s.desk.app.sent.lock().unwrap().clear();

    let summary = || async {
        let args = json!({ "userId": s.desk.seller });
        s.desk
            .app
            .query("moderation.getUserSummary", args, Some(&s.admin))
            .await
            .ok()
            .body["value"]
            .clone()
    };
    let before = summary().await;
    assert_eq!(before["visibleQuestionCount"], 1);
    assert_eq!(before["openContentReportCount"], 1);

    s.ban(true).await;
    for product in [ski, boots, insult, earlier] {
        assert!(!s.is_public(product).await);
    }
    assert!(s.is_public(lamp).await);
    assert_eq!(s.questions(lamp).await, 0);
    assert_eq!(s.open_reports().await, 0);
    let held: i64 = scalar!(
        &db,
        "SELECT count(*) FROM reservation_items WHERE released_at IS NULL"
    );
    assert_eq!(held, 0);
    // The buyer hears that the agreement is off, the seller what happens at the bazaar
    let mails = s.sent_to("buyer@test.example").await;
    assert_eq!(mails[0].subject, "„Ski“ ist nicht mehr verfügbar");
    let mails = s.sent_to(SELLER).await;
    assert!(
        mails[0]
            .text
            .contains("kann das Team dort weiter verkaufen")
    );
    // The answer to the report is in the language of the form, without the reason
    let mails = s.sent_to("melder@example.org").await;
    assert_eq!(mails.len(), 1);
    assert!(mails[0].text.contains("restricted the content"));
    assert!(mails[0].text.contains("Danke fürs Hinschauen"));
    assert!(!mails[0].text.contains("Beleidigende Artikel"));
    let after = summary().await;
    assert_eq!(
        (&after["banHidProducts"], &after["banHidQuestions"]),
        (&json!(2), &json!(1))
    );

    // Already taken in: the desk sells it as before
    s.desk
        .sell(json!({ "eventProductId": boots_here }))
        .await
        .ok();
    assert_eq!(s.desk.purchase(boots).await.unwrap().0, 20.0);

    s.moderate("unbanUser", json!({ "userId": s.desk.seller }))
        .await;
    assert!(s.is_public(ski).await);
    assert_eq!(s.questions(lamp).await, 1);
    // Reported or hidden on their own: decided one by one
    assert!(!s.is_public(insult).await);
    assert!(!s.is_public(earlier).await);
    let offer: Uuid = serde_json::from_value(offer).unwrap();
    let status: String = scalar!(
        &db,
        "SELECT status::text FROM product_offers WHERE id = $1",
        offer
    );
    assert_eq!(status, "accepted");
    let mails = s.sent_to(SELLER).await;
    assert_eq!(mails[0].subject, "Dein BazarPro-Konto ist wieder frei");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_ban_alone_leaves_the_content_and_its_reports_open(db: PgPool) {
    let s = setup(db.clone()).await;
    let (ski, _) = s.desk.item("Ski", 50.0).await;
    s.report("product", json!(ski), "melder@example.org").await;
    s.ban(false).await;
    assert!(s.is_public(ski).await);
    assert_eq!(s.open_reports().await, 1);

    // "Against the rules, dealt with otherwise": no false "no violation"
    let args = json!({ "status": "open" });
    let reports = s
        .desk
        .app
        .query("moderation.listReports", args, Some(&s.admin))
        .await;
    s.sent_to("melder@example.org").await;
    let args = json!({ "reportId": reports.body["value"][0]["_id"], "status": "resolved",
                       "note": "Konto gesperrt" });
    s.moderate("resolveReport", args).await;
    let mails = s.sent_to("melder@example.org").await;
    assert!(mails[0].text.contains("We have taken action"));
    assert!(!mails[0].text.contains("Konto gesperrt"));
    assert!(mails[0].text.contains("/contact"));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_report_is_confirmed_and_names_the_item_of_a_question(db: PgPool) {
    let s = setup(db.clone()).await;
    let (ski, _) = s.desk.item("Ski", 50.0).await;
    let buyer = fixtures::session(&db, fixtures::user(&db, "Buyer").await).await;
    let args = json!({ "productId": ski, "question": "Du Trottel?" });
    let question = s
        .desk
        .app
        .mutation("productQuestions.ask", args, Some(&buyer))
        .await
        .ok()
        .body["value"]
        .clone();
    s.report("question", question, "melder@example.org").await;

    let mails = s.sent_to("melder@example.org").await;
    assert_eq!(mails.len(), 1);
    assert_eq!(mails[0].subject, "We received your report");
    for part in ["Du Trottel?", "Item: Ski", "Reported on: "] {
        assert!(mails[0].text.contains(part), "{part}");
    }
    // Anybody can type in any address: no words of the reporter in the mail
    assert!(!mails[0].text.contains("Der Text ist beleidigend"));
    let to_admin = s.sent_to("admin@test.example").await;
    assert!(to_admin[0].text.contains("Artikel: Ski"));

    let args = json!({ "status": "open" });
    let reports = s
        .desk
        .app
        .query("moderation.listReports", args, Some(&s.admin))
        .await;
    assert_eq!(
        reports.body["value"][0]["target"]["productTitle"],
        json!("Ski")
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_address_gets_only_so_many_confirmations(db: PgPool) {
    let s = setup(db.clone()).await;
    for index in 0..15 {
        let (item, _) = s.desk.item(&format!("Ski {index}"), 50.0).await;
        s.report("product", json!(item), "Opfer@example.org").await;
    }
    let count = s.sent_to("Opfer@example.org").await.len();
    assert!((1..15).contains(&count), "{count}");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_picture_of_a_hidden_item_is_no_longer_public(db: PgPool) {
    let s = setup(db.clone()).await;
    let (ski, _) = s.desk.item("Ski", 50.0).await;
    let png = [b"\x89PNG\r\n\x1a\n".as_slice(), &[0; 32]].concat();
    let reply = s.desk.app.upload(png, "image/png", Some(&s.seller)).await;
    let file = reply.ok().body["storageId"].as_str().unwrap().to_owned();
    let id: Uuid = file.parse().unwrap();
    exec!(
        &db,
        "INSERT INTO product_images (product_id, file_id, position) VALUES ($1, $2, 0)",
        ski,
        id
    );
    let stranger = fixtures::session(&db, fixtures::user(&db, "Stranger").await).await;
    let path = format!("/api/files/{file}");
    // The smaller copies are no way around it, also those made before
    let small = format!("{path}?w=160");
    let app = &s.desk.app;
    assert_eq!(app.get(&path, None).await.status, StatusCode::OK);
    assert_eq!(app.get(&small, None).await.status, StatusCode::OK);

    let args = json!({ "productId": ski, "reason": "Verbotenes Bild" });
    s.moderate("hideProduct", args).await;
    for session in [None, Some(stranger.as_str())] {
        assert_eq!(app.get(&path, session).await.status, StatusCode::NOT_FOUND);
        assert_eq!(app.get(&small, session).await.status, StatusCode::NOT_FOUND);
    }
    for session in [&s.seller, &s.desk.team, &s.admin] {
        assert_eq!(app.get(&path, Some(session)).await.status, StatusCode::OK);
        let copy = app.get(&small, Some(session)).await;
        assert_eq!(copy.status, StatusCode::OK);
        assert_eq!(copy.headers["cache-control"], "private, no-store");
    }

    s.moderate("restoreProduct", json!({ "productId": ski }))
        .await;
    assert_eq!(app.get(&path, None).await.status, StatusCode::OK);
}
