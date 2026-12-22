//! Lists load their rows at once: the number of SQL statements does not grow with them (#386).

use crate::common;

use common::fixtures::{self, EventSpec};
use common::{TestApp, count_statements};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

/// The answer of the query and how many statements it took.
async fn measure(app: &TestApp, name: &str, args: Value, session: &str) -> (Value, usize) {
    let (reply, statements) = count_statements(app.query(name, args, Some(session))).await;
    let value = reply.ok().body["value"].clone();
    assert!(statements > 0, "no statements counted");
    (value, statements)
}

/// An item in two bazaars and a sold one, each with an open offer and question.
async fn add_items(db: &PgPool, seller: Uuid, buyer: Uuid, organizer: Uuid, round: usize) {
    let running = fixtures::event(
        db,
        EventSpec {
            start_hours: -1,
            ..EventSpec::new("Läuft", organizer)
        },
    )
    .await;
    let next = fixtures::event(db, EventSpec::new("Bald", organizer)).await;
    let open = fixtures::product(db, seller, &format!("Offen {round}"), 20.0).await;
    let open_listing = fixtures::event_product(db, running, open, "available").await;
    fixtures::event_product(db, next, open, "announced").await;
    let sold = fixtures::product(db, seller, &format!("Verkauft {round}"), 10.0).await;
    let sold_listing = fixtures::event_product(db, running, sold, "sold").await;
    exec!(db, "UPDATE products SET sold = true WHERE id = $1", sold);
    fixtures::purchase(db, running, sold, seller, (10.0, 1.0, 9.0)).await;
    for (product, listing) in [(open, open_listing), (sold, sold_listing)] {
        exec!(
            db,
            "INSERT INTO product_offers (product_id, event_id, event_product_id, buyer_id, amount, status)
             VALUES ($1, $2, $3, $4, 5, 'pending')",
            product,
            running,
            listing,
            buyer
        );
        exec!(
            db,
            "INSERT INTO product_questions (product_id, event_id, asker_id, question)
             VALUES ($1, $2, $3, 'Größe?')",
            product,
            running,
            buyer
        );
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn my_products_take_the_same_number_of_statements(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let seller = fixtures::user(&db, "Erika").await;
    let buyer = fixtures::user(&db, "Max").await;
    let session = fixtures::session(&db, seller).await;
    add_items(&db, seller, buyer, organizer, 0).await;
    let (few, before) = measure(&app, "products.getMyProducts", json!({}), &session).await;
    assert_eq!(few.as_array().unwrap().len(), 2);
    for round in 1..8 {
        add_items(&db, seller, buyer, organizer, round).await;
    }
    let bare = fixtures::product(&db, seller, "Ohne Basar", 3.0).await;
    let (many, after) = measure(&app, "products.getMyProducts", json!({}), &session).await;
    assert_eq!(after, before);

    // Each item keeps its own counts, bazaars and sale
    let many = many.as_array().unwrap();
    assert_eq!(many.len(), 17);
    for item in many {
        let title = item["title"].as_str().unwrap();
        let counts = (
            item["eventIds"].as_array().unwrap().len(),
            item["pendingOfferCount"].as_i64().unwrap(),
            item["unansweredQuestionCount"].as_i64().unwrap(),
            item["isLocked"].as_bool().unwrap(),
            item.get("sale").is_some(),
        );
        let expected = if item["_id"] == json!(bare) {
            (0, 0, 0, false, false)
        } else if title.starts_with("Offen") {
            assert_eq!(item["eventStatus"], "available");
            (2, 1, 1, true, false)
        } else {
            (1, 0, 0, true, true)
        };
        assert_eq!(counts, expected, "{title}");
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_seller_list_takes_the_same_number_of_statements(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let event = fixtures::event(
        &db,
        EventSpec {
            features: json!({ "labelMark": "universal" }),
            ..EventSpec::new("Basar", organizer)
        },
    )
    .await;
    let session = fixtures::session(&db, organizer).await;
    let add = |number: i32| {
        let db = &db;
        async move {
            let seller = fixtures::user(db, &format!("Seller {number}")).await;
            fixtures::role(db, event, seller, "seller").await;
            fixtures::event_seller(db, event, seller, number, false).await;
            let product = fixtures::product(db, seller, "Ski", 10.0).await;
            fixtures::event_product(db, event, product, "sold").await;
            fixtures::purchase(db, event, product, seller, (10.0, 1.0, 9.0)).await;
        }
    };
    add(1).await;
    let name = "eventRoles.getVendorsForEvent";
    let args = json!({ "eventId": event });
    let (few, before) = measure(&app, name, args.clone(), &session).await;
    assert_eq!(few.as_array().unwrap().len(), 1);
    for number in 2..=12 {
        add(number).await;
    }
    let (many, after) = measure(&app, name, args, &session).await;
    assert_eq!(after, before);

    // Each seller keeps their own number and sort code
    let many = many.as_array().unwrap();
    assert_eq!(many.len(), 12);
    for vendor in many {
        let id: Uuid = vendor["_id"].as_str().unwrap().parse().unwrap();
        let (number, code): (i32, i32) = row!(
            &db,
            "SELECT s.number, u.sort_code FROM event_sellers s JOIN users u ON u.id = s.user_id
             WHERE u.id = $1",
            id
        );
        assert_eq!(vendor["sellerNumber"], number);
        assert_eq!(vendor["sortCode"], code);
    }
}
