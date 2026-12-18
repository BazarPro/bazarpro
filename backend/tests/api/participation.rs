//! Organizers control who and what takes part (#252): registration closed or within a
//! window, sellers excluded from the bazaar, items rejected.

use crate::common;

use axum::http::StatusCode;
use common::fixtures::{self, EventSpec};
use common::{Reply, TestApp};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

const HOUR_MS: i64 = 3_600_000;

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

/// An upcoming bazaar with organizer, a seller and a helper.
struct Bazaar {
    app: TestApp,
    db: PgPool,
    event: Uuid,
    organizer: Uuid,
    seller: Uuid,
    helper: Uuid,
    as_organizer: String,
    as_seller: String,
    as_helper: String,
}

impl Bazaar {
    async fn new(db: PgPool, features: Value) -> Self {
        let app = TestApp::new(db.clone());
        let organizer = fixtures::user(&db, "Orga").await;
        let seller = fixtures::user(&db, "Sina").await;
        let helper = fixtures::user(&db, "Helfer").await;
        let event = fixtures::event(
            &db,
            EventSpec {
                features,
                ..EventSpec::new("Kinderbasar", organizer)
            },
        )
        .await;
        for user in [seller, helper] {
            fixtures::role(&db, event, user, "seller").await;
            fixtures::event_seller(&db, event, user, if user == seller { 1 } else { 2 }, false)
                .await;
        }
        fixtures::role(&db, event, helper, "coorganizer").await;
        Self {
            as_organizer: fixtures::session(&db, organizer).await,
            as_seller: fixtures::session(&db, seller).await,
            as_helper: fixtures::session(&db, helper).await,
            app,
            db,
            event,
            organizer,
            seller,
            helper,
        }
    }

    async fn join(&self, user: Uuid, args: Value) -> Reply {
        let mut args = args;
        args["eventId"] = json!(self.event);
        self.app
            .mutation(
                "eventSeller.joinEvent",
                args,
                Some(&fixtures::session(&self.db, user).await),
            )
            .await
    }

    async fn set_features(&self, features: Value) {
        exec!(
            &self.db,
            "UPDATE events SET features = $2 WHERE id = $1",
            self.event,
            features
        );
    }

    async fn roles(&self, user: Uuid) -> Vec<String> {
        sqlx::query_scalar(
            "SELECT role::text FROM event_roles WHERE event_id = $1 AND user_id = $2 ORDER BY role",
        )
        .bind(self.event)
        .bind(user)
        .fetch_all(&self.db)
        .await
        .unwrap()
    }

    async fn exclude(&self, user: Uuid, reason: Option<&str>, session: &str) -> Reply {
        self.app
            .mutation(
                "eventExclusions.exclude",
                json!({ "eventId": self.event, "userId": user, "reason": reason }),
                Some(session),
            )
            .await
    }

    async fn item(&self, title: &str, status: &str) -> (Uuid, Uuid) {
        let product = fixtures::product(&self.db, self.seller, title, 10.0).await;
        let relation = fixtures::event_product(&self.db, self.event, product, status).await;
        (product, relation)
    }

    async fn status(&self, relation: Uuid) -> String {
        scalar!(
            &self.db,
            "SELECT status::text FROM event_products WHERE id = $1",
            relation
        )
    }

    /// Turns down the items as not handed in, all sellers' or one seller's
    async fn reject(&self, products: &[Uuid], vendor: Option<Uuid>, session: &str) -> Reply {
        self.app
            .mutation(
                "eventProducts.rejectNotHandedIn",
                json!({ "eventId": self.event, "vendorId": vendor, "productIds": products }),
                Some(session),
            )
            .await
    }

    async fn mails(&self) -> Vec<(String, String, String)> {
        self.app.run_jobs().await;
        self.app
            .sent
            .lock()
            .unwrap()
            .iter()
            .map(|mail| (mail.to.clone(), mail.subject.clone(), mail.html.clone()))
            .collect()
    }
}

// Registration --------------------------------------------------------------------------

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn closed_registration_lets_only_invited_people_in(db: PgPool) {
    let b = Bazaar::new(db, json!({ "registrationOpen": false })).await;
    let newcomer = fixtures::user(&b.db, "Neu").await;
    assert_eq!(
        b.join(newcomer, json!({})).await.body["code"],
        "join.closed"
    );
    // Who sells there already may call it again
    assert_eq!(b.join(b.seller, json!({})).await.status, StatusCode::OK);

    // An invitation still works, so the organizer can take latecomers in
    b.app
        .mutation(
            "eventInvitations.send",
            json!({ "eventId": b.event, "email": "neu@test.example", "helper": false }),
            Some(&b.as_organizer),
        )
        .await
        .ok();
    let mails = b.mails().await;
    let html = &mails.last().unwrap().2;
    let start = html.find("/invite/").unwrap() + 8;
    let token = &html[start..start + html[start..].find('"').unwrap()];
    b.join(newcomer, json!({ "invitation": token })).await.ok();
    assert_eq!(b.roles(newcomer).await, ["seller"]);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn registration_opens_and_closes_with_its_window(db: PgPool) {
    let b = Bazaar::new(db, json!({ "registrationStartsAt": now_ms() + HOUR_MS })).await;
    let newcomer = fixtures::user(&b.db, "Neu").await;
    assert_eq!(
        b.join(newcomer, json!({})).await.body["code"],
        "join.notYet"
    );

    b.set_features(json!({ "registrationEndsAt": now_ms() - HOUR_MS }))
        .await;
    assert_eq!(
        b.join(newcomer, json!({})).await.body["code"],
        "join.closed"
    );

    b.set_features(json!({
        "registrationStartsAt": now_ms() - HOUR_MS,
        "registrationEndsAt": now_ms() + HOUR_MS
    }))
    .await;
    b.join(newcomer, json!({})).await.ok();
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_organizer_sets_the_registration_in_the_settings(db: PgPool) {
    let b = Bazaar::new(db, json!({})).await;
    let event = b
        .app
        .query(
            "events.getEvent",
            json!({ "id": b.event }),
            Some(&b.as_organizer),
        )
        .await
        .body["value"]
        .clone();
    let edit = |features: Value| {
        json!({
            "id": b.event,
            "title": event["title"],
            "description": event["description"],
            "location": event["location"],
            "startDate": event["startDate"],
            "endDate": event["endDate"],
            "categories": [],
            "contactInfo": event["contactInfo"],
            "commission": event["commission"],
            "services": [],
            "visibility": event["visibility"],
            "features": features,
        })
    };
    let features = || async {
        sqlx::query_scalar::<_, Value>("SELECT features FROM events WHERE id = $1")
            .bind(b.event)
            .fetch_one(&b.db)
            .await
            .unwrap()
    };
    let (start, end) = (now_ms() + HOUR_MS, now_ms() + 2 * HOUR_MS);
    for deadline in [start, start - 1] {
        let reply = b
            .app
            .mutation(
                "events.editEvent",
                edit(
                    json!({ "registrationOpen": true, "registrationStartsAt": start,
                "itemRegistrationOpen": true, "itemRegistrationEndsAt": deadline }),
                ),
                Some(&b.as_organizer),
            )
            .await;
        assert_eq!(reply.body["code"], "event.registrationAfterItems");
    }

    let reply = b
        .app
        .mutation(
            "events.editEvent",
            edit(json!({ "registrationOpen": true, "registrationStartsAt": end, "registrationEndsAt": start })),
            Some(&b.as_organizer),
        )
        .await;
    assert_eq!(reply.body["code"], "event.registrationWindow");

    b
        .app
        .mutation(
            "events.editEvent",
            edit(json!({ "registrationOpen": true, "registrationStartsAt": start, "registrationEndsAt": end })),
            Some(&b.as_organizer),
        )
        .await.ok();
    let stored = features().await;
    assert_eq!(stored["registrationOpen"], json!(true));
    // Times in `features` are kept as numbers of milliseconds, like the discount start
    assert_eq!(stored["registrationStartsAt"].as_f64(), Some(start as f64));

    // An older app does not send the window: it stays
    b.app
        .mutation("events.editEvent", edit(json!({})), Some(&b.as_organizer))
        .await;
    assert_eq!(
        features().await["registrationEndsAt"].as_f64(),
        Some(end as f64)
    );

    // A new app sends the whole choice: without times the window is gone
    b.app
        .mutation(
            "events.editEvent",
            edit(json!({ "registrationOpen": true })),
            Some(&b.as_organizer),
        )
        .await;
    assert_eq!(features().await.get("registrationEndsAt"), None);
    b.app
        .mutation(
            "events.editEvent",
            edit(json!({ "registrationOpen": true, "registrationStartsAt": start })),
            Some(&b.as_organizer),
        )
        .await;

    // Closed: the form sends no window, the stored one stays for opening again
    b.app
        .mutation(
            "events.editEvent",
            edit(json!({ "registrationOpen": false })),
            Some(&b.as_organizer),
        )
        .await;
    let stored = features().await;
    assert_eq!(stored["registrationOpen"], json!(false));
    assert_eq!(stored["registrationStartsAt"].as_f64(), Some(start as f64));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn items_are_announced_until_the_deadline(db: PgPool) {
    let b = Bazaar::new(db, json!({})).await;
    let move_to = |start: i64, dropoff_end: Option<i64>| {
        let at = |hours: i64| chrono::Utc::now() + chrono::Duration::hours(hours);
        sqlx::query(
            "UPDATE events SET start_date = $2, end_date = $3, dropoff_end = $4 WHERE id = $1",
        )
        .bind(b.event)
        .bind(at(start))
        .bind(at(start + 8))
        .bind(dropoff_end.map(at))
        .execute(&b.db)
    };
    let announce = |product: Uuid| {
        b.app.mutation(
            "eventProducts.addProductToEvent",
            json!({ "eventId": b.event, "productId": product }),
            Some(&b.as_seller),
        )
    };
    let switch = |open: bool, session: &str| {
        let session = session.to_owned();
        let (app, event) = (&b.app, b.event);
        async move {
            app.mutation(
                "events.setItemRegistrationOpen",
                json!({ "eventId": event, "open": open }),
                Some(&session),
            )
            .await
        }
    };
    b.set_features(json!({ "photosOptional": true })).await;
    let first = fixtures::product(&b.db, b.seller, "Jacke", 10.0).await;
    let second = fixtures::product(&b.db, b.seller, "Hose", 10.0).await;
    let third = fixtures::product(&b.db, b.seller, "Schal", 10.0).await;

    // Before the bazaar, then after the drop-off although it has not started
    move_to(2, None).await.unwrap();
    announce(first).await.ok();
    move_to(2, Some(-1)).await.unwrap();
    assert_eq!(
        announce(second).await.body["code"],
        "product.registrationClosed"
    );
    // The item form goes another way; what is announced already stays
    let set_events = |product: Uuid| {
        b.app.mutation(
            "eventProducts.setProductEvents",
            json!({ "productId": product, "eventIds": [b.event] }),
            Some(&b.as_seller),
        )
    };
    assert_eq!(
        set_events(second).await.body["code"],
        "product.registrationClosed"
    );
    set_events(first).await.ok();

    // Only the organizer opens it again, then until the bazaar ends
    for session in [&b.as_helper, &b.as_seller] {
        assert_eq!(switch(true, session).await.status, StatusCode::FORBIDDEN);
    }
    move_to(-1, Some(-2)).await.unwrap();
    switch(true, &b.as_organizer).await.ok();
    let stored: Value = scalar!(&b.db, "SELECT features FROM events WHERE id = $1", b.event);
    assert_eq!(stored["itemRegistrationOpen"], json!(true));
    assert!(stored["itemRegistrationEndsAt"].as_f64().unwrap() > now_ms() as f64);
    assert_eq!(stored["photosOptional"], json!(true));
    announce(second).await.ok();

    // Closed by hand: nothing new, withdrawing still works
    switch(false, &b.as_organizer).await.ok();
    assert_eq!(
        announce(third).await.body["code"],
        "product.registrationClosed"
    );
    b.app
        .mutation(
            "eventProducts.removeProductFromEvent",
            json!({ "eventId": b.event, "productId": second }),
            Some(&b.as_seller),
        )
        .await
        .ok();

    // Opened before the default deadline: a passed time of the organizer's own goes
    move_to(2, Some(1)).await.unwrap();
    b.set_features(json!({ "photosOptional": true, "itemRegistrationEndsAt": now_ms() - HOUR_MS }))
        .await;
    switch(true, &b.as_organizer).await.ok();
    let stored: Value = scalar!(&b.db, "SELECT features FROM events WHERE id = $1", b.event);
    assert_eq!(stored.get("itemRegistrationEndsAt"), None);
    announce(third).await.ok();
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn saving_settings_keeps_the_items_deadline_of_older_apps(db: PgPool) {
    let end = now_ms() + HOUR_MS;
    let b = Bazaar::new(db, json!({ "itemRegistrationEndsAt": end })).await;
    let event = b
        .app
        .query(
            "events.getEvent",
            json!({ "id": b.event }),
            Some(&b.as_organizer),
        )
        .await
        .body["value"]
        .clone();
    let save = async |features: Value| {
        b.app
            .mutation(
                "events.editEvent",
                json!({
                    "id": b.event,
                    "title": event["title"],
                    "description": event["description"],
                    "location": event["location"],
                    "startDate": event["startDate"],
                    "endDate": event["endDate"],
                    "categories": [],
                    "contactInfo": event["contactInfo"],
                    "commission": event["commission"],
                    "services": [],
                    "visibility": event["visibility"],
                    "features": features,
                }),
                Some(&b.as_organizer),
            )
            .await
            .ok();
        scalar!(&b.db, "SELECT features FROM events WHERE id = $1", b.event)
    };
    // An older app knows nothing of it; closed, the form sends no time
    let stored: Value = save(json!({})).await;
    assert_eq!(stored["itemRegistrationEndsAt"].as_f64(), Some(end as f64));
    let stored: Value = save(json!({ "itemRegistrationOpen": false })).await;
    assert_eq!(stored["itemRegistrationOpen"], json!(false));
    assert_eq!(stored["itemRegistrationEndsAt"].as_f64(), Some(end as f64));
    // Open without a time: the default deadline
    let stored: Value = save(json!({ "itemRegistrationOpen": true })).await;
    assert_eq!(stored.get("itemRegistrationEndsAt"), None);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn saving_settings_keeps_the_deadline_of_a_closed_registration(db: PgPool) {
    let end = now_ms() + HOUR_MS;
    let b = Bazaar::new(db, json!({ "registrationEndsAt": end })).await;
    b.app
        .mutation(
            "events.setRegistrationOpen",
            json!({ "eventId": b.event, "open": false }),
            Some(&b.as_organizer),
        )
        .await
        .ok();
    let event = b
        .app
        .query(
            "events.getEvent",
            json!({ "id": b.event }),
            Some(&b.as_organizer),
        )
        .await
        .body["value"]
        .clone();
    // The form of a closed registration, and an older app that knows nothing of it
    for features in [json!({ "registrationOpen": false }), json!({})] {
        b.app
            .mutation(
                "events.editEvent",
                json!({
                    "id": b.event,
                    "title": event["title"],
                    "description": event["description"],
                    "location": event["location"],
                    "startDate": event["startDate"],
                    "endDate": event["endDate"],
                    "categories": [],
                    "contactInfo": event["contactInfo"],
                    "commission": event["commission"],
                    "services": [],
                    "visibility": event["visibility"],
                    "features": features,
                }),
                Some(&b.as_organizer),
            )
            .await
            .ok();
    }
    b.app
        .mutation(
            "events.setRegistrationOpen",
            json!({ "eventId": b.event, "open": true }),
            Some(&b.as_organizer),
        )
        .await;
    let stored: Value = scalar!(&b.db, "SELECT features FROM events WHERE id = $1", b.event);
    assert_eq!(stored["registrationOpen"], json!(true));
    assert_eq!(stored["registrationEndsAt"].as_f64(), Some(end as f64));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_organizer_switches_the_registration_on_the_sellers_page(db: PgPool) {
    let end = now_ms() + HOUR_MS;
    let b = Bazaar::new(
        db,
        json!({ "registrationStartsAt": now_ms() + HOUR_MS / 2, "registrationEndsAt": end }),
    )
    .await;
    let switch = |open: bool, session: &str| {
        let session = session.to_owned();
        let app = &b.app;
        let event = b.event;
        async move {
            app.mutation(
                "events.setRegistrationOpen",
                json!({ "eventId": event, "open": open }),
                Some(&session),
            )
            .await
        }
    };
    let features = || async {
        sqlx::query_scalar::<_, Value>("SELECT features FROM events WHERE id = $1")
            .bind(b.event)
            .fetch_one(&b.db)
            .await
            .unwrap()
    };

    // Helpers and sellers cannot
    assert_eq!(
        switch(false, &b.as_helper).await.status,
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        switch(false, &b.as_seller).await.status,
        StatusCode::FORBIDDEN
    );

    // Closing keeps the window for later
    switch(false, &b.as_organizer).await.ok();
    let stored = features().await;
    assert_eq!(stored["registrationOpen"], json!(false));
    assert_eq!(stored["registrationEndsAt"].as_f64(), Some(end as f64));
    let newcomer = fixtures::user(&b.db, "Neu").await;
    assert_eq!(
        b.join(newcomer, json!({})).await.body["code"],
        "join.closed"
    );

    // Opening is now: the planned start goes, the deadline stays
    switch(true, &b.as_organizer).await;
    let stored = features().await;
    assert_eq!(stored["registrationOpen"], json!(true));
    assert_eq!(stored.get("registrationStartsAt"), None);
    assert_eq!(stored["registrationEndsAt"].as_f64(), Some(end as f64));
    b.join(newcomer, json!({})).await.ok();

    // A deadline already passed would keep it closed: it goes
    b.set_features(json!({ "registrationEndsAt": now_ms() - HOUR_MS }))
        .await;
    switch(true, &b.as_organizer).await;
    assert_eq!(features().await.get("registrationEndsAt"), None);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn sellers_join_only_while_they_can_announce_items(db: PgPool) {
    // Runs already: the deadline for items has passed
    let b = Bazaar::new(db, json!({})).await;
    exec!(
        &b.db,
        "UPDATE events SET start_date = now() - interval '1 hour' WHERE id = $1",
        b.event
    );
    let newcomer = fixtures::user(&b.db, "Neu").await;
    assert_eq!(
        b.join(newcomer, json!({})).await.body["code"],
        "join.closed"
    );

    // Opening the registration opens the items with it
    b.app
        .mutation(
            "events.setRegistrationOpen",
            json!({ "eventId": b.event, "open": true }),
            Some(&b.as_organizer),
        )
        .await;
    let stored: Value = scalar!(&b.db, "SELECT features FROM events WHERE id = $1", b.event);
    assert_eq!(stored["itemRegistrationOpen"], json!(true));
    assert!(stored["itemRegistrationEndsAt"].as_f64().unwrap() > now_ms() as f64);
    b.join(newcomer, json!({})).await.ok();

    // Closing the items closes it for new sellers
    b.app
        .mutation(
            "events.setItemRegistrationOpen",
            json!({ "eventId": b.event, "open": false }),
            Some(&b.as_organizer),
        )
        .await;
    let late = fixtures::user(&b.db, "Spät").await;
    assert_eq!(b.join(late, json!({})).await.body["code"], "join.closed");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn opening_and_closing_registration_reaches_open_pages(db: PgPool) {
    let b = Bazaar::new(db, json!({ "registrationEndsAt": now_ms() - 30_000 })).await;
    let mut conn = b.db.acquire().await.unwrap();
    let now = chrono::Utc::now();
    let crossing = bazarpro_backend::modules::events::events_crossing_time_boundaries(
        &mut conn,
        now - chrono::Duration::minutes(2),
        now,
    )
    .await
    .unwrap();
    assert_eq!(crossing, [b.event]);
}

// Exclusion -----------------------------------------------------------------------------

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_excluded_seller_keeps_handed_in_items_only_announced_ones_refuse(db: PgPool) {
    let b = Bazaar::new(db, json!({})).await;
    let (_, announced) = b.item("Jacke", "announced").await;
    let (_, handed_in) = b.item("Stiefel", "available").await;

    // Items still announced: the team rejects them first
    let reply = b.exclude(b.seller, None, &b.as_organizer).await;
    assert_eq!(reply.status, StatusCode::BAD_REQUEST, "{}", reply.body);
    assert_eq!(reply.body["code"], "exclusion.hasItems");
    assert!(b.mails().await.is_empty());
    exec!(
        &b.db,
        "UPDATE event_products SET status = 'rejected' WHERE id = $1",
        announced
    );

    b.exclude(
        b.seller,
        Some("  Beim letzten Mal nichts abgeholt  "),
        &b.as_organizer,
    )
    .await
    .ok();
    // Items handed in: still a seller, for the ID code and the return
    assert_eq!(b.roles(b.seller).await, ["seller"]);
    // Handed in: goes back in the normal return; rejected stays as it was
    assert_eq!(b.status(handed_in).await, "available");
    assert_eq!(b.status(announced).await, "rejected");

    // The team still finds them, with number and reason
    let vendors = b
        .app
        .query(
            "eventRoles.getVendorsForEvent",
            json!({ "eventId": b.event }),
            Some(&b.as_helper),
        )
        .await
        .body["value"]
        .clone();
    let vendor = vendors
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["_id"] == json!(b.seller))
        .unwrap();
    assert_eq!(vendor["sellerNumber"], 1);
    assert_eq!(
        vendor["excluded"]["reason"],
        "Beim letzten Mal nichts abgeholt"
    );

    // The seller sees it on the bazaar's page and got a mail
    let mine = b
        .app
        .query(
            "eventExclusions.getMine",
            json!({ "eventId": b.event }),
            Some(&b.as_seller),
        )
        .await;
    assert_eq!(
        mine.body["value"]["reason"],
        "Beim letzten Mal nichts abgeholt"
    );
    let mails = b.mails().await;
    let (to, subject, html) = mails.last().unwrap();
    assert_eq!(to, "sina@test.example");
    assert!(subject.contains("Kinderbasar"), "{subject}");
    assert!(html.contains("Beim letzten Mal nichts abgeholt"), "{html}");
    assert!(
        html.contains("Rückgabe"),
        "handed-in items are mentioned: {html}"
    );
    // The organizer's contact under a label, not a template with a gap
    assert!(html.contains("Fragen an den Veranstalter"), "{html}");
    assert!(!html.contains("{{contact}}"), "{html}");

    // "Meine Basare" lists the bazaar as excluded
    let excluded = b
        .app
        .query(
            "eventExclusions.getMyExcludedEvents",
            json!({}),
            Some(&b.as_seller),
        )
        .await
        .body["value"]
        .clone();
    assert_eq!(excluded[0]["event"]["_id"], json!(b.event));
    assert_eq!(
        excluded[0]["exclusion"]["reason"],
        "Beim letzten Mal nichts abgeholt"
    );

    // Excluding twice changes nothing and sends no second mail
    b.exclude(b.seller, None, &b.as_organizer).await;
    assert_eq!(b.mails().await.len(), mails.len());

    // The ID code still works at the return: the team's device has the key
    let keys = b
        .app
        .mutation(
            "offline.getCheckInSecretsForEvent",
            json!({ "eventId": b.event }),
            Some(&b.as_organizer),
        )
        .await;
    assert!(
        keys.body["value"]
            .as_array()
            .unwrap()
            .iter()
            .any(|key| key["userId"] == json!(b.seller)),
        "{}",
        keys.body
    );
    // New items stay out all the same
    let product = fixtures::product(&b.db, b.seller, "Mütze", 4.0).await;
    let reply = b
        .app
        .mutation(
            "eventProducts.addProductToEvent",
            json!({ "eventId": b.event, "productId": product }),
            Some(&b.as_seller),
        )
        .await;
    assert_eq!(reply.body["code"], "join.excluded");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_excluded_seller_gets_a_marker_and_a_helper_one_for_organizing(db: PgPool) {
    let b = Bazaar::new(db, json!({})).await;
    b.exclude(b.seller, None, &b.as_organizer).await;
    b.exclude(b.helper, None, &b.as_organizer).await;
    // Nothing handed in: no longer a seller
    assert!(b.roles(b.seller).await.is_empty());
    assert!(b.roles(b.helper).await.is_empty());
    let markers = |user: Uuid| {
        let db = b.db.clone();
        async move {
            sqlx::query_scalar::<_, String>(
                "SELECT area::text FROM unread_notices WHERE user_id = $1 ORDER BY area::text",
            )
            .bind(user)
            .fetch_all(&db)
            .await
            .unwrap()
        }
    };
    assert_eq!(markers(b.seller).await, ["participation"]);
    assert_eq!(markers(b.helper).await, ["events", "participation"]);
    let counts = b
        .app
        .query(
            "notifications.getUnreadNoticeCounts",
            json!({}),
            Some(&b.as_seller),
        )
        .await;
    assert_eq!(counts.body["value"]["participation"], 1);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn excluded_sellers_cannot_join_again_nor_announce(db: PgPool) {
    let b = Bazaar::new(db, json!({})).await;
    exec!(
        &b.db,
        "UPDATE events SET access_code = 'GEHEIM' WHERE id = $1",
        b.event
    );
    let invite = || {
        b.app.mutation(
            "eventInvitations.send",
            json!({ "eventId": b.event, "email": "Sina@test.example", "helper": false }),
            Some(&b.as_organizer),
        )
    };
    // Invited before the exclusion
    assert_eq!(invite().await.status, StatusCode::OK);
    b.exclude(b.seller, None, &b.as_organizer).await;

    let reply = b.join(b.seller, json!({ "accessCode": "GEHEIM" })).await;
    assert_eq!(reply.body["code"], "join.excluded");
    let product = fixtures::product(&b.db, b.seller, "Hose", 5.0).await;
    let reply = b
        .app
        .mutation(
            "eventProducts.addProductToEvent",
            json!({ "eventId": b.event, "productId": product }),
            Some(&b.as_seller),
        )
        .await;
    assert_eq!(reply.body["code"], "join.excluded");

    // Not with the invitation either
    let mails = b.mails().await;
    let html = &mails
        .iter()
        .find(|(_, _, html)| html.contains("/invite/"))
        .unwrap()
        .2;
    let start = html.find("/invite/").unwrap() + 8;
    let token = &html[start..start + html[start..].find('"').unwrap()];
    let reply = b.join(b.seller, json!({ "invitation": token })).await;
    assert_eq!(reply.body["code"], "join.excluded");
    // And the organizer learns that a new one would lead nowhere
    assert_eq!(invite().await.body["code"], "invitation.excluded");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_excluded_seller_cannot_leave_and_stays_in_the_seller_list(db: PgPool) {
    let b = Bazaar::new(db, json!({})).await;
    b.exclude(b.seller, None, &b.as_organizer).await;
    let reply = b
        .app
        .mutation(
            "events.leaveEvent",
            json!({ "eventId": b.event }),
            Some(&b.as_seller),
        )
        .await;
    assert_eq!(reply.body["code"], "leave.excluded", "{}", reply.body);
    // The seller row stays: the organizer takes the exclusion back, with the same number
    let number: Option<i32> =
        sqlx::query_scalar("SELECT number FROM event_sellers WHERE event_id = $1 AND user_id = $2")
            .bind(b.event)
            .bind(b.seller)
            .fetch_optional(&b.db)
            .await
            .unwrap();
    assert_eq!(number, Some(1));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_organizer_takes_an_exclusion_back(db: PgPool) {
    let b = Bazaar::new(db, json!({})).await;
    b.exclude(b.seller, None, &b.as_organizer).await;
    b.app
        .mutation(
            "eventExclusions.readmit",
            json!({ "eventId": b.event, "userId": b.seller }),
            Some(&b.as_organizer),
        )
        .await
        .ok();
    // A seller again, with the same number
    assert_eq!(b.roles(b.seller).await, ["seller"]);
    assert_eq!(
        b.app
            .query(
                "sellerNumbers.getMySellerNumber",
                json!({ "eventId": b.event }),
                Some(&b.as_seller)
            )
            .await
            .body["value"],
        1
    );
    let mine = b
        .app
        .query(
            "eventExclusions.getMine",
            json!({ "eventId": b.event }),
            Some(&b.as_seller),
        )
        .await;
    assert_eq!(mine.body["value"], Value::Null);
    let (_, subject, _) = b.mails().await.pop().unwrap();
    assert!(subject.contains("wieder"), "{subject}");
    // The marker of the exclusion goes, and the bazaar is no longer listed as excluded
    let unread: i64 = scalar!(
        &b.db,
        "SELECT count(*) FROM unread_notices WHERE user_id = $1 AND area = 'participation'",
        b.seller
    );
    assert_eq!(unread, 0);
    let excluded = b
        .app
        .query(
            "eventExclusions.getMyExcludedEvents",
            json!({}),
            Some(&b.as_seller),
        )
        .await;
    assert_eq!(excluded.body["value"], json!([]));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn taking_an_exclusion_back_respects_the_seller_limit(db: PgPool) {
    let b = Bazaar::new(db, json!({})).await;
    b.exclude(b.seller, None, &b.as_organizer).await;
    // The freed place went to someone else (the helper is on the team and takes none)
    exec!(
        &b.db,
        "UPDATE events SET vendor_limit = 1 WHERE id = $1",
        b.event
    );
    let other = fixtures::user(&b.db, "Olga").await;
    b.join(other, json!({})).await.ok();
    let readmit = || {
        b.app.mutation(
            "eventExclusions.readmit",
            json!({ "eventId": b.event, "userId": b.seller }),
            Some(&b.as_organizer),
        )
    };
    assert_eq!(readmit().await.body["code"], "exclusion.vendorLimit");
    // Still excluded
    assert!(b.roles(b.seller).await.is_empty());
    // Not excluded: nothing to take back, so the full bazaar does not matter
    b.app
        .mutation(
            "eventExclusions.readmit",
            json!({ "eventId": b.event, "userId": other }),
            Some(&b.as_organizer),
        )
        .await
        .ok();
    exec!(
        &b.db,
        "UPDATE events SET vendor_limit = 2 WHERE id = $1",
        b.event
    );
    assert_eq!(readmit().await.status, StatusCode::OK);
    assert_eq!(b.roles(b.seller).await, ["seller"]);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn without_a_seller_row_the_mail_tells_whether_joining_is_open(db: PgPool) {
    let b = Bazaar::new(db, json!({ "registrationOpen": false })).await;
    let user = fixtures::user(&b.db, "Paul").await;
    // Excluded before joining, e.g. right after leaving
    exec!(
        &b.db,
        "INSERT INTO event_exclusions (event_id, user_id) VALUES ($1, $2)",
        b.event,
        user
    );
    b.app
        .mutation(
            "eventExclusions.readmit",
            json!({ "eventId": b.event, "userId": user }),
            Some(&b.as_organizer),
        )
        .await
        .ok();
    assert!(b.roles(user).await.is_empty());
    let (_, _, html) = b.mails().await.pop().unwrap();
    assert!(html.contains("Einladung"), "{html}");
    assert!(!html.contains("kannst dich wieder"), "{html}");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn only_the_organizer_excludes_and_only_sellers_with_an_account(db: PgPool) {
    let b = Bazaar::new(db, json!({})).await;
    let stranger = fixtures::user(&b.db, "Fremd").await;
    let as_stranger = fixtures::session(&b.db, stranger).await;
    // Helpers reject items, but do not exclude people
    assert_eq!(
        b.exclude(b.seller, None, &b.as_helper).await.body["code"],
        "auth.forbidden"
    );
    assert_eq!(
        b.exclude(b.seller, None, &as_stranger).await.body["code"],
        "auth.forbidden"
    );
    let readmit = b
        .app
        .mutation(
            "eventExclusions.readmit",
            json!({ "eventId": b.event, "userId": b.seller }),
            Some(&b.as_helper),
        )
        .await;
    assert_eq!(readmit.body["code"], "auth.forbidden");
    assert_eq!(
        b.exclude(b.organizer, None, &b.as_organizer).await.body["code"],
        "exclusion.organizer"
    );
    assert_eq!(
        b.exclude(stranger, None, &b.as_organizer).await.body["code"],
        "seller.notParticipant"
    );
    let walk_in = fixtures::user(&b.db, "Vor Ort").await;
    exec!(
        &b.db,
        "UPDATE users SET managed_by_event_id = $2 WHERE id = $1",
        walk_in,
        b.event
    );
    fixtures::role(&b.db, b.event, walk_in, "seller").await;
    assert_eq!(
        b.exclude(walk_in, None, &b.as_organizer).await.body["code"],
        "exclusion.walkIn"
    );
    assert_eq!(
        b.exclude(b.seller, Some(&"x".repeat(501)), &b.as_organizer)
            .await
            .body["code"],
        "exclusion.reasonTooLong"
    );
    assert_eq!(b.roles(b.seller).await, ["seller"]);

    // Excluding a helper takes the helper role too
    b.exclude(b.helper, None, &b.as_organizer).await.ok();
    assert!(b.roles(b.helper).await.is_empty());
}

// Rejection -----------------------------------------------------------------------------

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_rejected_item_is_neither_listed_nor_sold(db: PgPool) {
    let b = Bazaar::new(db, json!({})).await;
    let (product, relation) = b.item("Kaputter Roller", "announced").await;
    let (_, other) = b.item("Puppe", "announced").await;

    let reply = b.reject(&[product], None, &b.as_helper).await.ok();
    assert_eq!(reply.body["value"]["rejectedCount"], 1);
    assert_eq!(b.status(relation).await, "rejected");

    // Visitors do not see it, nor its page
    let listed = b
        .app
        .query(
            "eventProducts.getProductsForEvent",
            json!({ "eventId": b.event }),
            None,
        )
        .await
        .body["value"]
        .clone();
    let ids: Vec<&Value> = listed
        .as_array()
        .unwrap()
        .iter()
        .map(|item| &item["eventProductId"])
        .collect();
    assert_eq!(ids, [&json!(other)]);
    // Nor the seller in their own view of the listing
    let own = b
        .app
        .query(
            "eventProducts.getProductsForEvent",
            json!({ "eventId": b.event }),
            Some(&b.as_seller),
        )
        .await
        .body["value"]
        .clone();
    let own: Vec<&Value> = own
        .as_array()
        .unwrap()
        .iter()
        .map(|item| &item["eventProductId"])
        .collect();
    assert_eq!(own, [&json!(other)]);
    let page = b
        .app
        .query("products.getProduct", json!({ "productId": product }), None)
        .await;
    assert_eq!(page.body["value"], Value::Null);

    // The intake cannot take it in, so the cash desk never sells it
    let intake = b
        .app
        .mutation(
            "eventProducts.updateProductStatus",
            json!({ "eventProductId": relation, "status": "available" }),
            Some(&b.as_organizer),
        )
        .await;
    assert_eq!(intake.body["code"], "product.rejected");
    let accepted = b
        .app
        .mutation(
            "eventProducts.markAllVendorProductsAvailable",
            json!({ "eventId": b.event, "vendorId": b.seller }),
            Some(&b.as_organizer),
        )
        .await;
    assert_eq!(accepted.body["value"]["updatedCount"], 1);
    assert_eq!(b.status(relation).await, "rejected");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_seller_sees_the_rejection_and_cannot_announce_it_again(db: PgPool) {
    let b = Bazaar::new(db, json!({})).await;
    let (product, relation) = b.item("Roller", "announced").await;
    b.reject(&[product], Some(b.seller), &b.as_organizer).await;

    let statuses = b
        .app
        .query(
            "eventProducts.getMyEventProductStatuses",
            json!({ "eventId": b.event }),
            Some(&b.as_seller),
        )
        .await
        .body["value"]
        .clone();
    assert_eq!(statuses[0]["status"], "rejected");
    // On the bazaar's page, with title
    let mine = b
        .app
        .query(
            "eventProducts.getMyRejections",
            json!({ "eventId": b.event }),
            Some(&b.as_seller),
        )
        .await
        .body["value"]
        .clone();
    assert_eq!(mine[0]["productId"], json!(product));
    assert_eq!(mine[0]["title"], "Roller");

    // Announcing again says why; removing it is refused
    let again = b
        .app
        .mutation(
            "eventProducts.addProductToEvent",
            json!({ "eventId": b.event, "productId": product }),
            Some(&b.as_seller),
        )
        .await;
    assert_eq!(again.body["code"], "product.rejectedHere");
    let again = b
        .app
        .mutation(
            "eventProducts.setProductEvents",
            json!({ "productId": product, "eventIds": [b.event] }),
            Some(&b.as_seller),
        )
        .await;
    assert_eq!(again.body["code"], "product.rejectedHere");
    assert_eq!(b.status(relation).await, "rejected");
    // The item form does not show the bazaar as chosen
    let ids = b
        .app
        .query(
            "eventProducts.getEventIdsForProduct",
            json!({ "productId": product }),
            Some(&b.as_seller),
        )
        .await;
    assert_eq!(ids.body["value"], json!([]));
    let removed = b
        .app
        .mutation(
            "eventProducts.removeProductFromEvent",
            json!({ "eventId": b.event, "productId": product }),
            Some(&b.as_seller),
        )
        .await;
    assert_eq!(removed.body["code"], "product.rejectedNoRemove");
    b.app
        .mutation(
            "eventProducts.setProductEvents",
            json!({ "productId": product, "eventIds": [] }),
            Some(&b.as_seller),
        )
        .await;
    assert_eq!(b.status(relation).await, "rejected");

    let (to, subject, html) = b.mails().await.pop().unwrap();
    assert_eq!(to, "sina@test.example");
    assert!(subject.contains("Kinderbasar"), "{subject}");
    assert!(html.contains("Roller"), "{html}");
    assert!(
        html.contains(&format!("/public-events/{}", b.event)),
        "{html}"
    );
    // The marker belongs to the bazaar's page, not to "My items"
    let marker: (String, Option<Uuid>) = row!(
        &b.db,
        "SELECT area::text, event_id FROM unread_notices WHERE user_id = $1",
        b.seller
    );
    assert_eq!(marker, ("messages".to_owned(), Some(b.event)));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn rejecting_needs_the_intake_right_and_an_announced_item(db: PgPool) {
    let b = Bazaar::new(db, json!({})).await;
    let (ball, relation) = b.item("Ball", "announced").await;
    let (rad, handed_in) = b.item("Rad", "available").await;
    let stranger = fixtures::session(&b.db, fixtures::user(&b.db, "Fremd").await).await;

    assert_eq!(
        b.reject(&[ball], None, &stranger).await.body["code"],
        "auth.forbidden"
    );
    assert_eq!(
        b.reject(&[ball], None, &b.as_seller).await.body["code"],
        "auth.forbidden"
    );
    b.app
        .mutation(
            "eventRoles.setHelperPermissions",
            json!({ "eventId": b.event, "userId": b.helper, "permissions": ["sale"] }),
            Some(&b.as_organizer),
        )
        .await;
    assert_eq!(
        b.reject(&[ball], None, &b.as_helper).await.body["code"],
        "helper.intake"
    );
    assert_eq!(b.status(relation).await, "announced");
    // Handed in: not touched, it goes back through the return
    let reply = b.reject(&[rad], None, &b.as_organizer).await;
    assert_eq!(reply.body["value"]["rejectedCount"], 0);
    assert_eq!(b.status(handed_in).await, "available");

    // Taken back: announced again, as before, if still ready for the bazaar
    b.reject(&[ball], None, &b.as_organizer).await;
    let undo = || {
        b.app.mutation(
            "eventProducts.undoRejection",
            json!({ "eventProductId": relation }),
            Some(&b.as_organizer),
        )
    };
    // The bazaar asks for photos and the item has none
    assert_eq!(undo().await.body["code"], "product.incomplete");
    assert_eq!(b.status(relation).await, "rejected");
    b.set_features(json!({ "photosOptional": true })).await;
    undo().await.ok();
    assert_eq!(b.status(relation).await, "announced");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn items_not_handed_in_are_rejected_with_one_mail_per_seller(db: PgPool) {
    let b = Bazaar::new(db, json!({})).await;
    let (ball, ball_relation) = b.item("Ball", "announced").await;
    let (roller, roller_relation) = b.item("Roller", "announced").await;
    // Announced after the team looked: stays
    let (_, late_relation) = b.item("Puzzle", "announced").await;
    let (rad, rad_relation) = b.item("Rad", "available").await;
    // The helper sells too; already paid out, so the settlement is done
    let paid = fixtures::product(&b.db, b.helper, "Kreisel", 3.0).await;
    let paid_relation = fixtures::event_product(&b.db, b.event, paid, "announced").await;
    exec!(
        &b.db,
        "UPDATE event_sellers SET payout_received = true WHERE event_id = $1 AND user_id = $2",
        b.event,
        b.helper
    );

    let reply = b
        .reject(&[ball, roller, rad, paid], None, &b.as_organizer)
        .await
        .ok();
    assert_eq!(
        reply.body["value"],
        json!({ "rejectedCount": 2, "sellerCount": 1 })
    );
    assert_eq!(b.status(ball_relation).await, "rejected");
    assert_eq!(b.status(roller_relation).await, "rejected");
    assert_eq!(b.status(late_relation).await, "announced");
    assert_eq!(b.status(rad_relation).await, "available");
    assert_eq!(b.status(paid_relation).await, "announced");

    // One mail naming both items
    let mails = b.mails().await;
    assert_eq!(mails.len(), 1, "{mails:?}");
    let (to, subject, html) = &mails[0];
    assert_eq!(to, "sina@test.example");
    assert!(subject.contains("2 Artikel"), "{subject}");
    assert!(html.contains("Ball") && html.contains("Roller"), "{html}");

    // One seller only: a paid-out seller is refused
    let reply = b.reject(&[paid], Some(b.helper), &b.as_organizer).await;
    assert_eq!(reply.status, StatusCode::BAD_REQUEST, "{}", reply.body);
    assert_eq!(b.status(paid_relation).await, "announced");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_rejection_is_not_taken_back_for_a_seller_who_left(db: PgPool) {
    let b = Bazaar::new(db, json!({})).await;
    let (ball, relation) = b.item("Ball", "announced").await;
    b.reject(&[ball], None, &b.as_organizer).await;
    b.app
        .mutation(
            "events.leaveEvent",
            json!({ "eventId": b.event }),
            Some(&b.as_seller),
        )
        .await
        .ok();
    let undo = b
        .app
        .mutation(
            "eventProducts.undoRejection",
            json!({ "eventProductId": relation }),
            Some(&b.as_organizer),
        )
        .await;
    assert_eq!(undo.body["code"], "rejection.sellerLeft");
    assert_eq!(b.status(relation).await, "rejected");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn only_sellers_announce_so_a_closed_registration_holds(db: PgPool) {
    let b = Bazaar::new(
        db,
        json!({ "registrationOpen": false, "photosOptional": true }),
    )
    .await;
    let outsider = fixtures::user(&b.db, "Olaf").await;
    let session = fixtures::session(&b.db, outsider).await;
    let product = fixtures::product(&b.db, outsider, "Puzzle", 2.0).await;
    let reply = b
        .app
        .mutation(
            "eventProducts.addProductToEvent",
            json!({ "eventId": b.event, "productId": product }),
            Some(&session),
        )
        .await;
    assert_eq!(reply.body["code"], "product.notRegistered");
    let reply = b
        .app
        .mutation(
            "eventProducts.setProductEvents",
            json!({ "productId": product, "eventIds": [b.event] }),
            Some(&session),
        )
        .await;
    assert_eq!(reply.body["code"], "product.notRegistered");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_rejected_item_takes_no_place_in_the_item_limit(db: PgPool) {
    let b = Bazaar::new(
        db,
        json!({ "maxItemsPerSeller": 1, "photosOptional": true }),
    )
    .await;
    let (ball, relation) = b.item("Ball", "announced").await;
    b.reject(&[ball], None, &b.as_organizer).await;
    let product = fixtures::product(&b.db, b.seller, "Kreisel", 3.0).await;
    b.app
        .mutation(
            "eventProducts.addProductToEvent",
            json!({ "eventId": b.event, "productId": product }),
            Some(&b.as_seller),
        )
        .await
        .ok();
    // Taking the rejection back would go beyond the limit
    let undo = b
        .app
        .mutation(
            "eventProducts.undoRejection",
            json!({ "eventProductId": relation }),
            Some(&b.as_organizer),
        )
        .await;
    assert_eq!(undo.body["code"], "seller.itemLimit");
    // The count the seller sees leaves it out as well
    let count = b
        .app
        .query(
            "events.getMyProductCountForEvent",
            json!({ "eventId": b.event }),
            Some(&b.as_seller),
        )
        .await;
    assert_eq!(count.body["value"], 1);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_team_joins_as_sellers_while_the_registration_is_closed(db: PgPool) {
    let b = Bazaar::new(
        db,
        json!({ "registrationOpen": false, "photosOptional": true }),
    )
    .await;
    exec!(
        &b.db,
        "UPDATE events SET access_code = 'GEHEIM', vendor_limit = 1 WHERE id = $1",
        b.event
    );
    let places = || async {
        b.app
            .query(
                "events.getEvent",
                json!({ "id": b.event }),
                Some(&b.as_organizer),
            )
            .await
            .body["value"]["sellerCount"]
            .clone()
    };
    // The helper of the team sells too and takes no place
    assert_eq!(places().await, 1);
    // Closed, with a code and all places taken: the organizer still gets in
    b.join(b.organizer, json!({})).await.ok();
    assert!(b.roles(b.organizer).await.contains(&"seller".to_owned()));
    assert_eq!(places().await, 1);
    // An administrator of the platform is not on the team of the bazaar
    let admin = fixtures::admin(&b.db, "Admin").await;
    assert_eq!(b.join(admin, json!({})).await.body["code"], "join.closed");
    b.set_features(json!({ "photosOptional": true })).await;
    assert_eq!(
        b.join(admin, json!({})).await.body["code"],
        "join.invalidCode"
    );
    assert_eq!(
        b.join(admin, json!({ "accessCode": "GEHEIM" })).await.body["code"],
        "join.vendorLimit"
    );
    let product = fixtures::product(&b.db, b.organizer, "Wippe", 5.0).await;
    b.app
        .mutation(
            "eventProducts.addProductToEvent",
            json!({ "eventId": b.event, "productId": product }),
            Some(&b.as_organizer),
        )
        .await
        .ok();
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_excluded_seller_who_handed_in_frees_the_place(db: PgPool) {
    let b = Bazaar::new(db, json!({})).await;
    b.item("Rad", "available").await;
    exec!(
        &b.db,
        "UPDATE events SET vendor_limit = 1 WHERE id = $1",
        b.event
    );
    let newcomer = fixtures::user(&b.db, "Neu").await;
    assert_eq!(
        b.join(newcomer, json!({})).await.body["code"],
        "join.vendorLimit"
    );
    b.exclude(b.seller, None, &b.as_organizer).await.ok();
    // The role stays for the return, the place does not
    assert_eq!(b.roles(b.seller).await, ["seller"]);
    let event = b
        .app
        .query(
            "events.getEvent",
            json!({ "id": b.event }),
            Some(&b.as_organizer),
        )
        .await;
    assert_eq!(event.body["value"]["sellerCount"], 0, "{}", event.body);
    b.join(newcomer, json!({})).await.ok();
    // The place is gone: taking the exclusion back would make it one seller too many
    let readmit = || {
        b.app.mutation(
            "eventExclusions.readmit",
            json!({ "eventId": b.event, "userId": b.seller }),
            Some(&b.as_organizer),
        )
    };
    assert_eq!(readmit().await.body["code"], "exclusion.vendorLimit");
    exec!(
        &b.db,
        "UPDATE events SET vendor_limit = 2 WHERE id = $1",
        b.event
    );
    assert_eq!(readmit().await.status, StatusCode::OK);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_excluded_seller_does_not_become_a_helper(db: PgPool) {
    let b = Bazaar::new(db, json!({})).await;
    b.item("Rad", "available").await;
    b.exclude(b.seller, None, &b.as_organizer).await;
    let reply = b
        .app
        .mutation(
            "eventRoles.addCoOrganizerForEvent",
            json!({ "eventId": b.event, "userId": b.seller }),
            Some(&b.as_organizer),
        )
        .await;
    assert_eq!(reply.body["code"], "join.excluded");
    assert_eq!(b.roles(b.seller).await, ["seller"]);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_rejection_taken_back_is_told_and_not_after_the_payout(db: PgPool) {
    let b = Bazaar::new(db, json!({ "photosOptional": true })).await;
    let (ball, relation) = b.item("Ball", "announced").await;
    let (roller, other) = b.item("Roller", "announced").await;
    b.reject(&[ball, roller], None, &b.as_organizer).await;
    let undo = |relation: Uuid| {
        b.app.mutation(
            "eventProducts.undoRejection",
            json!({ "eventProductId": relation }),
            Some(&b.as_organizer),
        )
    };
    let notices = || async {
        sqlx::query_scalar::<_, i64>(
            "SELECT count(*) FROM unread_notices
             WHERE user_id = $1 AND area = 'messages' AND event_id = $2",
        )
        .bind(b.seller)
        .bind(b.event)
        .fetch_one(&b.db)
        .await
        .unwrap()
    };
    assert_eq!(notices().await, 1);

    undo(relation).await.ok();
    let mails = b.mails().await;
    let (to, subject, _) = mails.last().unwrap();
    assert_eq!(to, "sina@test.example");
    assert!(subject.contains("Ball"), "{subject}");
    // The roller is still rejected: the marker stays
    assert_eq!(notices().await, 1);

    exec!(
        &b.db,
        "UPDATE event_sellers SET payout_received = true WHERE event_id = $1 AND user_id = $2",
        b.event,
        b.seller
    );
    assert_eq!(undo(other).await.body["code"], "seller.paidOutUndoFirst");
    assert_eq!(b.status(other).await, "rejected");

    exec!(
        &b.db,
        "UPDATE event_sellers SET payout_received = false WHERE event_id = $1 AND user_id = $2",
        b.event,
        b.seller
    );
    // An organizer message at the same bazaar, not read yet
    exec!(
        &b.db,
        "INSERT INTO unread_notices (user_id, area, event_id) VALUES ($1, 'messages', $2)",
        b.seller,
        b.event
    );
    undo(other).await.ok();
    // Nothing rejected any more: the marker of the rejection goes, the message's stays
    assert_eq!(notices().await, 1);
}
