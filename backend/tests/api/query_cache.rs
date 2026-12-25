//! Shared answers for visitors, and for signed-in users who see the same: kept until a
//! mutation touches what they read, compressed.

use crate::common;

use std::io::Read;
use std::time::Duration;

use axum::body::Body;
use axum::http::{Request, header};
use common::fixtures::{self, EventSpec};
use common::{TestApp, disable_starter_products};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

/// The app with the hub listening to Postgres, as in production.
async fn live_app(db: &PgPool) -> TestApp {
    disable_starter_products(db).await;
    let app = TestApp::new(db.clone());
    tokio::spawn(app.state.hub.clone().listen(db.clone()));
    for _ in 0..100 {
        if app.state.hub.cache.is_live() {
            return app;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("hub does not listen");
}

fn labels(body: &Value) -> Vec<String> {
    let mut labels: Vec<String> = body["value"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["label"].as_str().unwrap().to_owned())
        .collect();
    labels.sort();
    labels
}

async fn insert_category_unnoticed(db: &PgPool, label: &str) {
    exec!(db, "INSERT INTO categories (label) VALUES ($1)", label);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn visitors_share_answers_until_a_mutation_touches_them(db: PgPool) {
    let app = live_app(&db).await;
    let admin = app.user_session("admin@example.org", true).await;
    let before = app
        .query("categories.getAllCategories", json!({}), None)
        .await;
    assert_eq!(before.body["topics"], json!(["table:categories"]));

    // A change nobody announces: everybody keeps the cached answer, the categories are the
    // same for all
    insert_category_unnoticed(&db, "Unbemerkt").await;
    let cached = app
        .query("categories.getAllCategories", json!({}), None)
        .await;
    assert_eq!(labels(&cached.body), labels(&before.body));
    let signed_in = app
        .query("categories.getAllCategories", json!({}), Some(&admin))
        .await;
    assert_eq!(labels(&signed_in.body), labels(&before.body));

    app.mutation(
        "categories.createCategory",
        json!({ "label": "Ski" }),
        Some(&admin),
    )
    .await;
    // The notification arrives a moment after the commit
    for _ in 0..100 {
        let after = app
            .query("categories.getAllCategories", json!({}), None)
            .await;
        let after = labels(&after.body);
        if after.contains(&"Ski".to_owned()) {
            assert!(after.contains(&"Unbemerkt".to_owned()));
            return;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("visitors still see the old categories");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_refetch_right_after_a_mutation_sees_the_change(db: PgPool) {
    disable_starter_products(&db).await;
    let app = TestApp::new(db.clone());
    // Caching, but the notification has not arrived yet: the listener is slow
    app.state.hub.cache.start();
    let admin = app.user_session("admin@example.org", true).await;
    app.query("categories.getAllCategories", json!({}), None)
        .await;

    let reply = app
        .mutation(
            "categories.createCategory",
            json!({ "label": "Ski" }),
            Some(&admin),
        )
        .await;
    assert!(
        reply.body["topics"]
            .as_array()
            .unwrap()
            .contains(&json!("table:categories"))
    );
    let after = app
        .query("categories.getAllCategories", json!({}), None)
        .await;
    assert!(labels(&after.body).contains(&"Ski".to_owned()));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn without_live_updates_nothing_is_cached(db: PgPool) {
    disable_starter_products(&db).await;
    let app = TestApp::new(db.clone());
    app.query("categories.getAllCategories", json!({}), None)
        .await;
    insert_category_unnoticed(&db, "Sofort").await;
    let reply = app
        .query("categories.getAllCategories", json!({}), None)
        .await;
    assert!(labels(&reply.body).contains(&"Sofort".to_owned()));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn answers_are_gzipped_when_the_client_accepts_it(db: PgPool) {
    let app = live_app(&db).await;
    for label in ["Ski", "Fahrrad", "Kinderkleidung", "Bücher", "Spielzeug"] {
        insert_category_unnoticed(&db, label).await;
    }
    let reply = app
        .request(
            Request::post("/api/query/categories.getAllCategories")
                .header(header::CONTENT_TYPE, "application/json")
                .header(header::ACCEPT_ENCODING, "gzip")
                .body(Body::from("{}"))
                .unwrap(),
        )
        .await;
    assert_eq!(reply.headers[header::CONTENT_ENCODING], "gzip");
    assert_eq!(reply.headers[header::CONTENT_TYPE], "application/json");

    // Visitors get the gzip made once with the cached answer: the same JSON
    let mut unpacked = String::new();
    flate2::read::GzDecoder::new(&reply.bytes[..])
        .read_to_string(&mut unpacked)
        .unwrap();
    let plain = app
        .query("categories.getAllCategories", json!({}), None)
        .await;
    assert_eq!(
        serde_json::from_str::<Value>(&unpacked).unwrap(),
        plain.body
    );
    assert_eq!(labels(&plain.body).len(), 5);
}

fn titles(body: &Value) -> Vec<String> {
    let mut titles: Vec<String> = body["value"]
        .as_array()
        .unwrap()
        .iter()
        .map(|item| item["title"].as_str().unwrap().to_owned())
        .collect();
    titles.sort();
    titles
}

async fn rename_event_unnoticed(db: &PgPool, event: Uuid, title: &str) {
    exec!(
        db,
        "UPDATE events SET title = $2 WHERE id = $1",
        event,
        title
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn signed_in_users_without_a_part_in_the_event_share_what_visitors_see(db: PgPool) {
    let app = live_app(&db).await;
    let organizer = fixtures::user(&db, "Orga").await;
    let event = fixtures::event(&db, EventSpec::new("Basar", organizer)).await;
    let erika = fixtures::user(&db, "Erika").await;
    let skates = fixtures::product(&db, erika, "Inliner", 20.0).await;
    fixtures::event_product(&db, event, skates, "available").await;
    let buyer = fixtures::user(&db, "Bob").await;
    let sessions = [
        fixtures::session(&db, organizer).await,
        fixtures::session(&db, erika).await,
        fixtures::session(&db, fixtures::admin(&db, "Admin").await).await,
    ];
    let buyer = fixtures::session(&db, buyer).await;
    let items = json!({ "eventId": event });
    let page = json!({ "id": event });
    let visitor = app
        .query("eventProducts.getProductsForEvent", items.clone(), None)
        .await;
    assert_eq!(titles(&visitor.body), ["Inliner"]);
    app.query("events.getPublicEventForViewer", page.clone(), None)
        .await;

    // Changes nobody announces: the buyer gets the cached answers of the visitors, the
    // team, the seller and administrators see more than visitors and ask the database
    let carl = fixtures::user(&db, "Carl").await;
    let bike = fixtures::product(&db, carl, "Fahrrad", 80.0).await;
    fixtures::event_product(&db, event, bike, "available").await;
    rename_event_unnoticed(&db, event, "Neuer Name").await;
    let shared = app
        .query(
            "eventProducts.getProductsForEvent",
            items.clone(),
            Some(&buyer),
        )
        .await;
    assert_eq!(shared.body, visitor.body);
    let shared = app
        .query("events.getPublicEventForViewer", page.clone(), Some(&buyer))
        .await;
    assert_eq!(shared.body["value"]["title"], "Basar");
    for session in &sessions {
        let own = app
            .query(
                "eventProducts.getProductsForEvent",
                items.clone(),
                Some(session),
            )
            .await;
        assert_eq!(titles(&own.body), ["Fahrrad", "Inliner"]);
        let own = app
            .query(
                "events.getPublicEventForViewer",
                page.clone(),
                Some(session),
            )
            .await;
        assert_eq!(own.body["value"]["title"], "Neuer Name");
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn signed_in_users_share_the_event_list_administrators_not(db: PgPool) {
    let app = live_app(&db).await;
    let organizer = fixtures::user(&db, "Orga").await;
    let event = fixtures::event(&db, EventSpec::new("Basar", organizer)).await;
    let anna = fixtures::session(&db, fixtures::user(&db, "Anna").await).await;
    let bob = fixtures::session(&db, fixtures::user(&db, "Bob").await).await;
    let admin = fixtures::session(&db, fixtures::admin(&db, "Admin").await).await;
    let list = json!({ "includePast": false });
    let title = |reply: common::Reply| reply.body["value"][0]["title"].clone();

    let visitors = title(app.query("events.get", list.clone(), None).await);
    rename_event_unnoticed(&db, event, "Zweiter Name").await;
    // Signed-in users see other events than visitors: an answer of their own, shared
    let anna_sees = title(app.query("events.get", list.clone(), Some(&anna)).await);
    rename_event_unnoticed(&db, event, "Dritter Name").await;
    let bob_sees = title(app.query("events.get", list.clone(), Some(&bob)).await);
    let admin_sees = title(app.query("events.get", list.clone(), Some(&admin)).await);
    assert_eq!(
        [visitors, anna_sees, bob_sees, admin_sees],
        ["Basar", "Zweiter Name", "Zweiter Name", "Dritter Name"].map(Value::from)
    );
}

/// What a visitor is refused must not become the answer for signed-in users.
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn signed_in_users_do_not_get_the_visitors_answer_for_events_that_are_not_public(db: PgPool) {
    let app = live_app(&db).await;
    let organizer = fixtures::user(&db, "Orga").await;
    let event = fixtures::event(&db, EventSpec::new("Mitglieder", organizer)).await;
    exec!(
        &db,
        "UPDATE events SET visibility = 'logged-in' WHERE id = $1",
        event
    );
    let erika = fixtures::user(&db, "Erika").await;
    let skates = fixtures::product(&db, erika, "Inliner", 20.0).await;
    fixtures::event_product(&db, event, skates, "available").await;
    let buyer = fixtures::session(&db, fixtures::user(&db, "Bob").await).await;
    let page = json!({ "id": event });
    let items = json!({ "eventId": event });

    let refused = app
        .query("events.getPublicEventForViewer", page.clone(), None)
        .await;
    assert_eq!(refused.body["value"], Value::Null);
    let no_items = app
        .query("eventProducts.getProductsForEvent", items.clone(), None)
        .await;
    assert_eq!(no_items.body["value"], json!([]));

    let seen = app
        .query("events.getPublicEventForViewer", page, Some(&buyer))
        .await;
    assert_eq!(seen.body["value"]["title"], "Mitglieder");
    let listed = app
        .query("eventProducts.getProductsForEvent", items, Some(&buyer))
        .await;
    assert_eq!(titles(&listed.body), ["Inliner"]);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn catalog_updates_follow_sales_and_fall_back_on_content_changes(db: PgPool) {
    disable_starter_products(&db).await;
    let app = TestApp::new(db.clone());
    let owner = fixtures::user(&db, "Orga").await;
    let event = fixtures::event(&db, EventSpec::new("Basar", owner)).await;
    let seller = fixtures::user(&db, "Erika").await;
    let item = fixtures::product(&db, seller, "Inliner", 20.0).await;
    fixtures::event_product(&db, event, item, "available").await;
    let args = json!({"eventId": event});
    let first = app
        .query("eventProducts.getProductsForEvent", args.clone(), None)
        .await;
    let version = first.body["catalogVersion"].as_str().unwrap();
    let request = || {
        Request::post("/api/query/eventProducts.getProductsForEvent")
            .header(header::CONTENT_TYPE, "application/json")
            .header("x-catalog-version", version)
            .body(Body::from(args.to_string()))
            .unwrap()
    };
    exec!(&db, "UPDATE products SET sold = true WHERE id = $1", item);
    exec!(
        &db,
        "UPDATE event_products SET status = 'sold' WHERE product_id = $1",
        item
    );
    let update = app.request(request()).await;
    assert_eq!(update.body["soldIndices"], json!([0]));
    assert_eq!(update.body["topics"], first.body["topics"]);
    assert!(update.body.get("value").is_none());
    exec!(&db, "UPDATE products SET sold = false WHERE id = $1", item);
    exec!(
        &db,
        "UPDATE event_products SET status = 'available' WHERE product_id = $1",
        item
    );
    assert_eq!(app.request(request()).await.body["soldIndices"], json!([]));
    exec!(
        &db,
        "UPDATE products SET title = 'Skates' WHERE id = $1",
        item
    );
    let replacement = app.request(request()).await;
    assert_eq!(titles(&replacement.body), ["Skates"]);
    assert_ne!(replacement.body["catalogVersion"], version);
}

#[tokio::test]
async fn unrelated_changes_keep_a_running_query_shared() {
    use bazarpro_backend::query_cache::QueryCache;
    use tokio::sync::oneshot;
    for (changed, expected) in [("event:2", "original"), ("event:1", "fresh")] {
        let cache = QueryCache::default();
        cache.start();
        let other = cache.clone();
        let (ready, started) = oneshot::channel();
        let (finish, wait) = oneshot::channel();
        let task = tokio::spawn(async move {
            other
                .get_or_compute("catalog".into(), || async {
                    ready.send(()).unwrap();
                    wait.await.unwrap();
                    Ok(("original", vec!["event:1".to_string()]))
                })
                .await
                .unwrap()
        });
        started.await.unwrap();
        cache.invalidate(changed);
        cache.invalidate("user:1");
        // Poll the second request while the first still holds its database snapshot.
        let joined = cache.get_or_compute("catalog".into(), || async {
            Ok(("fresh", vec!["event:1".to_string()]))
        });
        tokio::pin!(joined);
        assert!(futures::poll!(&mut joined).is_pending());
        finish.send(()).unwrap();
        assert_eq!(task.await.unwrap(), "original");
        assert_eq!(joined.await.unwrap(), expected);
        let hit = cache
            .get_or_compute("catalog".into(), || async {
                panic!("the valid result should still be cached")
            })
            .await
            .unwrap();
        assert_eq!(hit, expected);
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn catalog_recovers_missed_parallel_sales_and_role_change(db: PgPool) {
    disable_starter_products(&db).await;
    let desk = common::desk::Desk::new(db.clone(), json!({})).await;
    let (product, a) = desk.item("A", 10.).await;
    let (_, b) = desk.item("B", 12.).await;
    let app = live_app(&db).await;
    let name = "eventProducts.getProductsForEvent";
    let args = json!({"eventId":desk.event});
    let first = app.query(name, args.clone(), None).await;
    let version = first.body["catalogVersion"].as_str().unwrap();
    let request = || {
        Request::post(format!("/api/query/{name}"))
            .header(header::CONTENT_TYPE, "application/json")
            .header("x-catalog-version", version)
            .body(Body::from(args.to_string()))
            .unwrap()
    };
    let mut changes = app.state.hub.subscribe();
    let event_key = format!("event:{}", desk.event);
    async fn wait(rx: &mut tokio::sync::broadcast::Receiver<String>, key: &str) {
        tokio::time::timeout(Duration::from_secs(3), async {
            while rx.recv().await.unwrap() != key {}
        })
        .await
        .unwrap();
    }
    // This unannounced edit is a sentinel: rebuilding the base on a
    // permission read during sale or undo would change the version.
    exec!(
        &db,
        "UPDATE products SET title='Unannounced' WHERE id=$1",
        product
    );
    let (one, two) = tokio::join!(
        desk.sell(json!({"eventProductId":a})),
        desk.sell(json!({"eventProductId":b}))
    );
    one.ok();
    two.ok();
    wait(&mut changes, &event_key).await;
    wait(&mut changes, &event_key).await;
    assert_eq!(
        app.request(request()).await.body["soldIndices"],
        json!([0, 1])
    );
    exec!(
        &db,
        "INSERT INTO feature_flags (key,value) VALUES ('allow_undo_inventory_actions', true)"
    );
    desk.app
        .mutation(
            "purchases.undoSale",
            json!({"eventProductId":a}),
            Some(&desk.team),
        )
        .await
        .ok();
    wait(&mut changes, &event_key).await;
    let update = app.request(request()).await;
    let mut rebuilt = first.body["value"].clone();
    for index in update.body["soldIndices"].as_array().unwrap() {
        let row = &mut rebuilt[index.as_u64().unwrap() as usize];
        row["sold"] = json!(true);
        row["status"] = json!("sold");
    }
    exec!(&db, "UPDATE products SET title='A' WHERE id=$1", product);
    let fresh = desk.app.query(name, args.clone(), None).await;
    assert_eq!(rebuilt, fresh.body["value"]);
    assert_eq!(app.query(name, args.clone(), None).await.body, fresh.body);
    let user = fixtures::user(&db, "Visitor").await;
    let token = fixtures::session(&db, user).await;
    assert_eq!(
        app.query(name, args.clone(), Some(&token)).await.body["catalogVersion"],
        version
    );
    fixtures::role(&db, desk.event, user, "seller").await;
    let _ = desk.item_of(user, "C", 11.).await;
    let personal = app.query(name, args.clone(), Some(&token)).await;
    assert!(personal.body.get("catalogVersion").is_none());
    assert!(titles(&personal.body).contains(&"C".to_string()));

    // An ordinary event invalidation must discard both layers, including
    // when it comes from an older backend that knows nothing of sales.
    exec!(
        &db,
        "UPDATE events SET visibility='logged-in' WHERE id=$1",
        desk.event
    );
    exec!(
        &db,
        "SELECT pg_notify('bazarpro_invalidate', $1)",
        &event_key
    );
    wait(&mut changes, &event_key).await;
    assert_eq!(app.request(request()).await.body["value"], json!([]));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_first_name_of_a_deleted_account_leaves_the_questions_at_once(db: PgPool) {
    let app = live_app(&db).await;
    let organizer = fixtures::user(&db, "Orga").await;
    let event = fixtures::event(
        &db,
        EventSpec {
            start_hours: -1,
            features: json!({ "questions": true }),
            ..EventSpec::new("Basar", organizer)
        },
    )
    .await;
    let seller = fixtures::user(&db, "Seller").await;
    let ski = fixtures::product(&db, seller, "Ski", 50.0).await;
    fixtures::event_product(&db, event, ski, "available").await;
    let asker = fixtures::session(&db, fixtures::user(&db, "Erika").await).await;
    app.mutation(
        "productQuestions.ask",
        json!({ "productId": ski, "question": "Wie lang?" }),
        Some(&asker),
    )
    .await
    .ok();
    let name = || async {
        let args = json!({ "productId": ski });
        let reply = app.query("productQuestions.listForProduct", args, None);
        reply.await.body["value"][0]["askerName"].clone()
    };
    // The change of the question itself arrives a moment after its commit
    for _ in 0..100 {
        if name().await == "Erika" {
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert_eq!(name().await, "Erika");

    app.mutation(
        "users.setDeleted",
        json!({ "immediately": true }),
        Some(&asker),
    )
    .await
    .ok();
    let deleted = std::time::Instant::now();
    while name().await != "Jemand" {
        // Far below the 10 seconds an answer lives without a change
        assert!(deleted.elapsed() < Duration::from_secs(5), "still named");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}
