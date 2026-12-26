//! Items per size and category to plan the set-up (#424).

use crate::common;

use common::TestApp;
use common::fixtures::{self, EventSpec};
use serde_json::{Value, json};
use sqlx::PgPool;

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn counts_items_per_category_and_size(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let seller = fixtures::user(&db, "Erika").await;
    let clothes = fixtures::category(&db, "Kleidung").await;
    let event = fixtures::event(&db, EventSpec::new("Basar", organizer)).await;
    let other = fixtures::event(&db, EventSpec::new("Anderer", organizer)).await;
    for (size, status, at) in [
        (Some(" 104 "), "announced", event),
        (Some("104"), "available", event),
        (Some("104"), "sold", event),
        (Some("104"), "returned", event),
        (Some("104"), "rejected", event),
        (Some("92"), "announced", event),
        (Some(" "), "announced", event),
        (None, "available", event),
        (Some("92"), "available", other),
    ] {
        let item = fixtures::product(&db, seller, "Hose", 5.0).await;
        let attributes = size.map_or(json!({}), |size| json!({ "size": size }));
        exec!(
            &db,
            "UPDATE products SET category_id = $2, attributes = $3 WHERE id = $1",
            item,
            clothes,
            attributes
        );
        fixtures::event_product(&db, at, item, status).await;
    }
    let team = fixtures::session(&db, organizer).await;
    let counts = |session: Option<String>| {
        let app = &app;
        async move {
            app.query(
                "eventProducts.getSetupCounts",
                json!({ "eventId": event }),
                session.as_deref(),
            )
            .await
            .body
        }
    };
    assert_eq!(
        counts(Some(team)).await["value"],
        json!([
            { "categoryId": clothes, "size": "104", "registered": 4, "accepted": 3 },
            { "categoryId": clothes, "size": "92", "registered": 1, "accepted": 0 },
            { "categoryId": clothes, "registered": 2, "accepted": 1 },
        ])
    );
    let stranger = fixtures::session(&db, seller).await;
    for session in [None, Some(stranger)] {
        let reply: Value = counts(session).await;
        assert!(reply["code"].is_string(), "{reply}");
    }
}
