//! Helpers who do not sell (#471, #479): they accept the invitation without a seller number,
//! show up in the team, count as helpers only, and may start to sell later.

use crate::common;

use axum::http::StatusCode;
use common::fixtures::{self, EventSpec};
use common::{Reply, TestApp};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

const HOUR: i64 = 3_600_000;

struct Bazaar {
    app: TestApp,
    db: PgPool,
    event: Uuid,
    organizer: Uuid,
    session: String,
}

impl Bazaar {
    /// A bazaar that asks its sellers for everything and has no place left for them
    async fn strict(db: PgPool) -> Self {
        let app = TestApp::new(db.clone());
        let organizer = fixtures::user(&db, "Orga").await;
        let event = fixtures::event(
            &db,
            EventSpec {
                features: json!({ "volunteerPlan": true, "privateSellersOnly": true,
                                  "fixedSellerData": true, "applications": true }),
                ..EventSpec::new("Herbstbasar", organizer)
            },
        )
        .await;
        let seller = fixtures::user(&db, "Sella").await;
        fixtures::role(&db, event, seller, "seller").await;
        fixtures::event_seller(&db, event, seller, 1, false).await;
        exec!(
            &db,
            "UPDATE events SET vendor_limit = 1 WHERE id = $1",
            event
        );
        Self {
            session: fixtures::session(&db, organizer).await,
            app,
            db,
            event,
            organizer,
        }
    }

    async fn invite(&self, email: &str) -> String {
        self.mutate(
            "eventInvitations.send",
            json!({ "eventId": self.event, "email": email, "helper": true }),
            &self.session,
        )
        .await
        .ok();
        let path: String = scalar!(
            &self.db,
            "SELECT payload->'link'->>'path' FROM jobs WHERE kind = 'mail.notification'
               AND payload->>'to' = $1 ORDER BY created_at DESC, id DESC LIMIT 1",
            email
        );
        path.strip_prefix("/invite/").unwrap().to_owned()
    }

    async fn mutate(&self, name: &str, args: Value, session: &str) -> Reply {
        self.app.mutation(name, args, Some(session)).await
    }

    async fn query(&self, name: &str, args: Value) -> Value {
        let reply = self.app.query(name, args, Some(&self.session)).await;
        reply.ok().body["value"].clone()
    }

    /// Invited as helper and accepted
    async fn helper(&self, name: &str) -> (Uuid, String) {
        let token = self
            .invite(&format!("{}@test.example", name.to_lowercase()))
            .await;
        let user = fixtures::user(&self.db, name).await;
        let session = fixtures::session(&self.db, user).await;
        self.join(&session, json!({ "invitation": token }))
            .await
            .ok();
        (user, session)
    }

    async fn join(&self, session: &str, args: Value) -> Reply {
        let mut args = args;
        args["eventId"] = json!(self.event);
        self.mutate("eventSeller.joinEvent", args, session).await
    }

    async fn vendor(&self, user: Uuid) -> Option<Value> {
        let vendors = self
            .query(
                "eventRoles.getVendorsForEvent",
                json!({ "eventId": self.event }),
            )
            .await;
        let vendors = vendors.as_array().unwrap();
        vendors.iter().find(|v| v["_id"] == json!(user)).cloned()
    }

    /// Sellers and helpers by the overview, the seller list and the messages
    async fn counts(&self) -> [i64; 5] {
        let event = json!({ "eventId": self.event });
        let overview = self.query("insights.getOverview", event.clone()).await;
        let vendors = self.query("eventRoles.getVendorsForEvent", event).await;
        let of = |key: &str| {
            let vendors = vendors.as_array().unwrap();
            vendors.iter().filter(|v| v[key] == json!(true)).count() as i64
        };
        let preview = self
            .query(
                "broadcasts.getBroadcastPreview",
                json!({ "eventId": self.event, "audience": "all" }),
            )
            .await;
        [
            overview["sellers"].as_i64().unwrap(),
            of("sells"),
            preview["recipients"].as_i64().unwrap(),
            overview["helpers"].as_i64().unwrap(),
            of("isHelper"),
        ]
    }

    async fn seller_rows(&self, user: Uuid) -> i64 {
        scalar!(
            &self.db,
            "SELECT count(*) FROM event_sellers WHERE event_id = $1 AND user_id = $2",
            self.event,
            user
        )
    }

    async fn add_shift(&self) -> Value {
        let starts = chrono::Utc::now().timestamp_millis() + HOUR;
        let task = json!({ "title": "Kasse", "starts": starts, "ends": starts + HOUR,
            "capacity": 4, "supplies": false, "variants": {}, "instructions": "",
            "permissions": [] });
        self.shift(&self.session, json!({ "type": "add", "tasks": [task] }))
            .await
            .ok();
        self.query("volunteers.plan", json!({ "eventId": self.event }))
            .await["tasks"][0]["id"]
            .clone()
    }

    async fn shift(&self, session: &str, action: Value) -> Reply {
        let args = json!({ "eventId": self.event, "action": action });
        self.mutate("volunteers.change", args, session).await
    }

    async fn entries(&self) -> i64 {
        scalar!(
            &self.db,
            "SELECT count(*) FROM volunteer_entries WHERE event_id = $1",
            self.event
        )
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn accepting_as_helper_asks_nothing_and_gives_no_number(db: PgPool) {
    let b = Bazaar::strict(db).await;
    // No statement as private seller, no profile, no place left, applications only
    let (hanna, session) = b.helper("Hanna").await;
    assert_eq!(b.seller_rows(hanna).await, 0);
    let vendor = b.vendor(hanna).await.expect("not in the team list");
    assert!(vendor.get("sellerNumber").is_none());
    assert_eq!(vendor["sells"], false);
    assert_eq!(vendor["isHelper"], true);
    assert_eq!(vendor["settlement"], "nothingHandedIn");
    assert_eq!(vendor["helperPermissions"].as_array().unwrap().len(), 6);

    // The way to the team, not to the seller's page
    let (subject, path): (String, String) = sqlx::query_as(
        "SELECT payload->>'subject', payload->'link'->>'path' FROM jobs
         WHERE kind = 'mail.notification' AND payload->>'to' = 'hanna@test.example'
         ORDER BY created_at DESC, id DESC LIMIT 1",
    )
    .fetch_one(&b.db)
    .await
    .unwrap();
    assert_eq!(subject, "Du hilfst mit: Herbstbasar");
    assert_eq!(path, format!("/events/view/{}", b.event));

    // Everything the team loads for the desk, the settlement and the exports copes with them
    let event = json!({ "eventId": b.event });
    for name in [
        "settlement.getExport",
        "labels.getEventLabelIds",
        "offline.getPreparationStamp",
        "eventRoles.getCoOrganizerIdsForEvent",
    ] {
        let reply = b.app.query(name, event.clone(), Some(&session)).await;
        assert_eq!(reply.status, StatusCode::OK, "{name}: {}", reply.body);
    }
    // Numbers for sellers without one are no business of the helpers
    b.mutate(
        "sellerNumbers.assignMissingSellerNumbers",
        event.clone(),
        &session,
    )
    .await
    .ok();
    assert_eq!(b.seller_rows(hanna).await, 0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_helper_starts_to_sell_later_and_gets_the_number_then(db: PgPool) {
    let b = Bazaar::strict(db).await;
    let (hanna, session) = b.helper("Hanna").await;
    // Now the conditions of the sellers hold
    let refused = b.join(&session, json!({})).await;
    assert_eq!(refused.body["code"], "join.privateRequired");
    exec!(
        &b.db,
        "UPDATE users SET first_name = 'Hanna', last_name = 'H', phone = '0731 1', street = 'Weg 1',
           city = 'Ulm', zip_code = '89073', country = 'DE' WHERE id = $1",
        hanna
    );
    b.join(&session, json!({ "privateSeller": true }))
        .await
        .ok();
    let vendor = b.vendor(hanna).await.unwrap();
    assert_eq!(vendor["sellerNumber"], 2);
    assert_eq!(vendor["isHelper"], true);
    // Still only a helper in the counts, until there is something to sell
    assert_eq!(b.counts().await, [1, 1, 1, 1, 1]);
    let item = fixtures::product(&b.db, hanna, "Rad", 20.0).await;
    fixtures::event_product(&b.db, b.event, item, "announced").await;
    assert_eq!(b.counts().await, [2, 2, 2, 1, 1]);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn sellers_and_helpers_are_counted_apart_everywhere(db: PgPool) {
    let b = Bazaar::strict(db).await;
    b.helper("Hanna").await;
    b.helper("Heiko").await;
    // A helper from before, with a number but nothing to sell
    let old = fixtures::user(&b.db, "Olga").await;
    fixtures::role(&b.db, b.event, old, "seller").await;
    fixtures::event_seller(&b.db, b.event, old, 7, false).await;
    fixtures::role(&b.db, b.event, old, "coorganizer").await;
    // One seller, three helpers
    assert_eq!(b.counts().await, [1, 1, 1, 3, 3]);
    assert_eq!(b.vendor(old).await.unwrap()["sellerNumber"], 7);
    let overview = b
        .query("insights.getOverview", json!({ "eventId": b.event }))
        .await;
    assert_eq!(overview["placesTaken"], 1);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn helpers_without_selling_take_shifts_and_lose_them_with_the_role(db: PgPool) {
    let b = Bazaar::strict(db).await;
    let (hanna, session) = b.helper("Hanna").await;
    let task = b.add_shift().await;
    b.shift(&session, json!({ "type": "join", "id": task }))
        .await
        .ok();
    assert_eq!(b.entries().await, 1);
    let recipients = b
        .query(
            "broadcasts.getBroadcastPreview",
            json!({ "eventId": b.event, "audience": "volunteers" }),
        )
        .await;
    assert_eq!(recipients["recipients"], 1);

    // The organizer hands the bazaar over and gets it back: the shift stays
    let hand_over = |to: Uuid| json!({ "eventId": b.event, "userId": to });
    b.mutate("eventRoles.transferOrganizer", hand_over(hanna), &b.session)
        .await
        .ok();
    b.mutate(
        "eventRoles.transferOrganizer",
        hand_over(b.organizer),
        &session,
    )
    .await
    .ok();
    assert_eq!(b.entries().await, 1);

    // Neither seller nor helper any more
    b.mutate(
        "eventRoles.removeCoOrganizerForEvent",
        hand_over(hanna),
        &b.session,
    )
    .await
    .ok();
    assert_eq!(b.entries().await, 0);
    assert!(b.vendor(hanna).await.is_none());
    let denied = b
        .shift(&session, json!({ "type": "join", "id": task }))
        .await;
    assert_eq!(denied.body["code"], "auth.forbidden");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_seller_who_leaves_loses_the_shifts_a_helper_keeps_them(db: PgPool) {
    let b = Bazaar::strict(db).await;
    let task = b.add_shift().await;
    let mut sessions = Vec::new();
    for (number, name) in [(2, "Anna"), (3, "Bea")] {
        let user = fixtures::user(&b.db, name).await;
        fixtures::role(&b.db, b.event, user, "seller").await;
        fixtures::event_seller(&b.db, b.event, user, number, false).await;
        if name == "Bea" {
            fixtures::role(&b.db, b.event, user, "coorganizer").await;
        }
        let session = fixtures::session(&b.db, user).await;
        b.shift(&session, json!({ "type": "join", "id": task }))
            .await
            .ok();
        sessions.push(session);
    }
    for (session, left) in sessions.iter().zip([1, 1]) {
        b.mutate("events.leaveEvent", json!({ "eventId": b.event }), session)
            .await
            .ok();
        assert_eq!(b.entries().await, left);
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_invitation_never_starts_with_a_gap(db: PgPool) {
    let b = Bazaar::strict(db).await;
    let first_words = |paragraph: &str| -> String {
        paragraph
            .split_whitespace()
            .take(3)
            .collect::<Vec<_>>()
            .join(" ")
    };
    for (name, contact, locale, start) in [
        (Some("Orga"), "Vera Vogel, 0731 1", "de", "Orga lädt dich"),
        (None, "Vera Vogel, 0731 1", "de", "Vera Vogel lädt"),
        (
            Some("  "),
            "Vera Vogel\nvera@test.example",
            "de",
            "Vera Vogel lädt",
        ),
        (None, "vera@test.example", "de", "Du bist eingeladen,"),
        (None, "0731 1234", "en", "You are invited"),
        (None, "www.basar.de", "de", "Du bist eingeladen,"),
    ] {
        exec!(
            &b.db,
            "UPDATE users SET name = $2, locale = $3::locale WHERE id = $1",
            b.organizer,
            name,
            locale
        );
        exec!(
            &b.db,
            "UPDATE events SET contact_info = $2 WHERE id = $1",
            b.event,
            contact
        );
        for helper in [true, false] {
            let args = json!({ "eventId": b.event, "email": "neu@test.example", "helper": helper });
            b.mutate("eventInvitations.send", args, &b.session)
                .await
                .ok();
            let text: String = scalar!(
                &b.db,
                "SELECT payload->'paragraphs'->>0 FROM jobs WHERE kind = 'mail.notification'
                 ORDER BY created_at DESC, id DESC LIMIT 1"
            );
            assert_eq!(first_words(&text), start, "{contact}: {text}");
        }
    }
}
