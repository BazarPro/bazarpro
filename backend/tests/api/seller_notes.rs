//! Notes of the team on a seller (#435): the internal one never reaches a seller.

use crate::common;

use axum::http::StatusCode;
use bazarpro_backend::rpc;
use common::fixtures::{self, EventSpec};
use common::{Reply, TestApp};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

const SECRET: &str = "Kiste steht im Nebenraum";
const HINT: &str = "Bitte die blaue Box mitnehmen";

struct Bazaar {
    app: TestApp,
    event: Uuid,
    organizer: String,
    seller: Uuid,
    session: String,
}

impl Bazaar {
    async fn new(db: PgPool) -> Self {
        let app = TestApp::new(db.clone());
        let organizer = fixtures::user(&db, "Orga").await;
        let event = fixtures::event(
            &db,
            EventSpec {
                start_hours: -1,
                end_hours: 5,
                features: json!({ "photosOptional": true }),
                ..EventSpec::new("Kinderbasar", organizer)
            },
        )
        .await;
        let seller = fixtures::user(&db, "Erika").await;
        fixtures::role(&db, event, seller, "seller").await;
        fixtures::event_seller(&db, event, seller, 1, false).await;
        Self {
            organizer: fixtures::session(&db, organizer).await,
            session: fixtures::session(&db, seller).await,
            app,
            event,
            seller,
        }
    }

    async fn save(&self, audience: &str, text: &str, version: Value, session: &str) -> Reply {
        self.app
            .mutation(
                "sellerNotes.save",
                json!({ "eventId": self.event, "sellerId": self.seller, "audience": audience,
                        "text": text, "version": version }),
                Some(session),
            )
            .await
    }

    /// The notes on the seller as the team sees them
    async fn notes(&self) -> Value {
        let list = self
            .app
            .query(
                "sellerNotes.listForEvent",
                json!({ "eventId": self.event }),
                Some(&self.organizer),
            )
            .await
            .ok();
        list.body["value"]
            .as_array()
            .unwrap()
            .iter()
            .find(|notes| notes["sellerId"] == json!(self.seller))
            .cloned()
            .unwrap_or(Value::Null)
    }

    async fn mine(&self, event: Uuid, session: &str) -> Value {
        self.app
            .query(
                "sellerNotes.getMine",
                json!({ "eventId": event }),
                Some(session),
            )
            .await
            .ok()
            .body["value"]
            .clone()
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_two_notes_are_written_and_removed_on_their_own(db: PgPool) {
    let b = Bazaar::new(db).await;
    b.save("team", SECRET, Value::Null, &b.organizer).await.ok();
    assert_eq!(b.mine(b.event, &b.session).await, Value::Null);
    b.save("seller", &format!("  {HINT} "), Value::Null, &b.organizer)
        .await
        .ok();
    let notes = b.notes().await;
    assert_eq!(notes["team"]["text"], SECRET);
    assert_eq!(notes["team"]["updatedBy"], "Orga");
    assert_eq!(notes["seller"]["text"], HINT);
    assert_eq!(b.mine(b.event, &b.session).await["text"], HINT);

    b.save(
        "seller",
        "",
        notes["seller"]["version"].clone(),
        &b.organizer,
    )
    .await
    .ok();
    assert_eq!(b.mine(b.event, &b.session).await, Value::Null);
    let left = b.notes().await;
    assert_eq!(left["team"], notes["team"]);
    assert_eq!(left.get("seller"), None);

    let long = b
        .save("seller", &"ä".repeat(501), Value::Null, &b.organizer)
        .await;
    assert_eq!(long.body["code"], "sellerNote.tooLong");
}

/// A note to the seller is news in their mailbox (one marker, however often it is written),
/// the internal one never is.
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_note_to_the_seller_is_marked_as_unread(db: PgPool) {
    let b = Bazaar::new(db.clone()).await;
    let unread = async || {
        let reply = b
            .app
            .query(
                "broadcasts.getMyUnreadMessages",
                json!({}),
                Some(&b.session),
            )
            .await
            .ok();
        reply.body["value"][b.event.to_string()]["count"].clone()
    };
    b.save("team", SECRET, Value::Null, &b.organizer).await.ok();
    assert_eq!(unread().await, Value::Null);

    b.save("seller", HINT, Value::Null, &b.organizer).await.ok();
    assert_eq!(unread().await, 1);
    let version = b.notes().await["seller"]["version"].clone();
    b.save("seller", "Doch die rote", version, &b.organizer)
        .await
        .ok();
    assert_eq!(unread().await, 1);

    // Taken back before it was read
    let version = b.notes().await["seller"]["version"].clone();
    b.save("seller", "", version, &b.organizer).await.ok();
    assert_eq!(unread().await, Value::Null);

    // Who cannot sign in gets no marker nobody would ever clear
    sqlx::query("UPDATE users SET managed_by_event_id = $1 WHERE id = $2")
        .bind(b.event)
        .bind(b.seller)
        .execute(&db)
        .await
        .unwrap();
    b.save("seller", HINT, Value::Null, &b.organizer).await.ok();
    let left: i64 = sqlx::query_scalar("SELECT count(*) FROM unread_notices WHERE user_id = $1")
        .bind(b.seller)
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(left, 0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_seller_never_receives_the_internal_note(db: PgPool) {
    let b = Bazaar::new(db.clone()).await;
    let product = fixtures::product(&db, b.seller, "Laufrad", 20.0).await;
    let relation = fixtures::event_product(&db, b.event, product, "available").await;
    b.save("team", SECRET, Value::Null, &b.organizer).await.ok();
    b.save("seller", HINT, Value::Null, &b.organizer).await.ok();
    b.app
        .sell(
            json!({ "eventProductId": relation, "buyerEmail": "kaeufer@example.com" }),
            &b.organizer,
        )
        .await
        .ok();
    b.app
        .mutation(
            "eventSeller.settleVendor",
            json!({ "eventId": b.event, "vendorUserId": b.seller }),
            Some(&b.organizer),
        )
        .await
        .ok();

    // Every query there is, asked by the seller with the ids of their own things: a new one
    // is covered without being added here
    let mut asked = 0;
    let arguments = [
        json!({}),
        json!({ "eventId": b.event }),
        json!({ "id": b.event }),
        json!({ "id": product }),
        json!({ "productId": product }),
        json!({ "userId": b.seller }),
        json!({ "eventIds": [b.event] }),
        json!({ "productIds": [product] }),
        json!({ "eventId": b.event, "productId": product }),
        json!({ "eventId": b.event, "productIds": [product] }),
        json!({ "eventId": b.event, "sellerId": b.seller }),
        json!({ "eventId": b.event, "roster": true }),
        json!({ "productId": product, "eventId": b.event, "userId": b.seller }),
    ];
    let queries = rpc::FUNCTIONS
        .names()
        .filter(|(_, kind)| matches!(kind, rpc::Kind::Query));
    for (name, _) in queries {
        for args in &arguments {
            let reply = b.app.query(name, args.clone(), Some(&b.session)).await;
            asked += usize::from(reply.status == StatusCode::OK);
            assert!(
                !reply.body.to_string().contains(SECRET),
                "{name} {args}: {}",
                reply.body
            );
        }
    }
    assert!(asked > 30, "only {asked} answers");
    for name in ["sellerNotes.listForEvent", "settlement.getExport"] {
        let refused = b
            .app
            .query(name, json!({ "eventId": b.event }), Some(&b.session))
            .await;
        assert_eq!(refused.status, StatusCode::FORBIDDEN, "{name}");
    }

    // Their data export has the hint only
    let export = b
        .app
        .query("users.getExportData", json!({}), Some(&b.session))
        .await
        .ok();
    assert_eq!(
        export.body["value"]["sellerParticipations"][0]["noteFromTeam"],
        HINT
    );

    // Receipts, settlement and every other mail or job
    let jobs: Vec<String> = sqlx::query_scalar("SELECT payload::text FROM jobs")
        .fetch_all(&db)
        .await
        .unwrap();
    assert!(!jobs.is_empty());
    assert!(jobs.iter().all(|job| !job.contains(SECRET)), "{jobs:?}");

    // The organizer's list of sellers and items goes into printouts for the seller, too
    for name in [
        "eventRoles.getVendorsForEvent",
        "eventProducts.getProductsForEventManagement",
        "settlement.getExport",
    ] {
        let answer = b
            .app
            .query(name, json!({ "eventId": b.event }), Some(&b.organizer))
            .await
            .ok();
        assert!(!answer.body.to_string().contains(SECRET), "{name}");
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn only_the_team_and_the_seller_concerned(db: PgPool) {
    let b = Bazaar::new(db.clone()).await;
    b.save("seller", HINT, Value::Null, &b.organizer).await.ok();
    let other = fixtures::user(&db, "Andere").await;
    fixtures::role(&db, b.event, other, "seller").await;
    fixtures::event_seller(&db, b.event, other, 2, false).await;
    let other_session = fixtures::session(&db, other).await;
    assert_eq!(b.mine(b.event, &other_session).await, Value::Null);
    for session in [&b.session, &other_session] {
        let refused = b.save("team", "Hallo", Value::Null, session).await;
        assert_eq!(refused.status, StatusCode::FORBIDDEN);
    }

    // A helper may read and write; the team of another bazaar may not
    let helper = fixtures::user(&db, "Helfer").await;
    fixtures::role(&db, b.event, helper, "coorganizer").await;
    let helper = fixtures::session(&db, helper).await;
    b.save("team", SECRET, Value::Null, &helper).await.ok();
    let stranger = fixtures::user(&db, "Fremd").await;
    let elsewhere = fixtures::event(&db, EventSpec::new("Anderer Basar", stranger)).await;
    let stranger = fixtures::session(&db, stranger).await;
    let refused = b.save("team", "Hallo", Value::Null, &stranger).await;
    assert_eq!(refused.status, StatusCode::FORBIDDEN);

    // The hint stays with its bazaar, also for a seller of both
    fixtures::role(&db, elsewhere, b.seller, "seller").await;
    fixtures::event_seller(&db, elsewhere, b.seller, 1, false).await;
    assert_eq!(b.mine(elsewhere, &b.session).await, Value::Null);
    // Somebody who does not sell there gets none
    let unknown = b
        .app
        .mutation(
            "sellerNotes.save",
            json!({ "eventId": elsewhere, "sellerId": other, "audience": "team",
                    "text": "Hallo", "version": null }),
            Some(&stranger),
        )
        .await;
    assert_eq!(unknown.body["code"], "seller.notSeller");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_newer_note_is_not_overwritten(db: PgPool) {
    let b = Bazaar::new(db).await;
    // Two devices start from an empty note at the same time: one of them wins
    let (first, second) = tokio::join!(
        b.save("team", "Regal 1", Value::Null, &b.organizer),
        b.save("team", "Regal 2", Value::Null, &b.organizer)
    );
    let (won, lost) = if first.status == StatusCode::OK {
        ("Regal 1", second)
    } else {
        second.ok();
        ("Regal 2", first)
    };
    assert_eq!(lost.status, StatusCode::CONFLICT, "{}", lost.body);
    assert_eq!(lost.body["code"], "sellerNote.changed");
    let seen = b.notes().await["team"].clone();
    assert_eq!(seen["text"], won);

    // Removed and written anew meanwhile: what was seen before does not count any more
    let old = seen["version"].clone();
    b.save("team", "", old.clone(), &b.organizer).await.ok();
    let gone = b.save("team", "Regal 3", old.clone(), &b.organizer).await;
    assert_eq!(gone.body["code"], "sellerNote.changed");
    b.save("team", "Regal 4", Value::Null, &b.organizer)
        .await
        .ok();
    let stale = b.save("team", "", old, &b.organizer).await;
    assert_eq!(stale.body["code"], "sellerNote.changed");
    assert_eq!(b.notes().await["team"]["text"], "Regal 4");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn notes_go_with_the_settlement_the_account_and_the_place(db: PgPool) {
    let b = Bazaar::new(db.clone()).await;
    let count = || async {
        let count: i64 = scalar!(&db, "SELECT count(*) FROM seller_notes");
        count
    };
    b.save("team", SECRET, Value::Null, &b.organizer).await.ok();
    exec!(
        &db,
        "UPDATE events SET start_date = now() - interval '92 days', end_date = now() - interval '91 days'"
    );
    let late = b.save("seller", HINT, Value::Null, &b.organizer).await;
    assert_eq!(late.body["code"], "event.settlementClosed");
    rpc::call(&b.app.state, None, "retention.purgeSoldItems", json!({}))
        .await
        .unwrap();
    assert_eq!(count().await, 0);

    // Whoever leaves the bazaar takes the notes along
    exec!(
        &db,
        "INSERT INTO seller_notes (event_id, user_id, audience, text) VALUES ($1, $2, 'team', 'x')",
        b.event,
        b.seller
    );
    exec!(
        &db,
        "DELETE FROM event_sellers WHERE user_id = $1",
        b.seller
    );
    assert_eq!(count().await, 0);
}
