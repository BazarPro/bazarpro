//! Labels for sellers without a printer: they say so, the team prints and hands them out.

use crate::common;

use common::desk::Desk;
use common::fixtures;
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

async fn ask(desk: &Desk, session: &str, wanted: bool) -> common::Reply {
    desk.app
        .mutation(
            "labels.askForPrint",
            json!({ "eventId": desk.event, "wanted": wanted }),
            Some(session),
        )
        .await
}

async fn value(desk: &Desk, name: &str, args: Value, session: &str) -> Value {
    desk.app.query(name, args, Some(session)).await.ok().body["value"].clone()
}

async fn announced(desk: &Desk, seller: Uuid, title: &str) -> Uuid {
    let product = fixtures::product(&desk.db, seller, title, 5.0).await;
    fixtures::event_product(&desk.db, desk.event, product, "announced").await;
    product
}

/// For how many sellers the team still has to print
async fn to_print(desk: &Desk) -> Value {
    let args = json!({ "eventId": desk.event });
    value(desk, "insights.getOverview", args, &desk.team).await["labelsToPrint"].clone()
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_team_prints_for_sellers_without_a_printer(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({ "printHelp": true })).await;
    fixtures::event_seller(&db, desk.event, desk.seller, 7, false).await;
    let seller = fixtures::session(&db, desk.seller).await;
    let jacket = announced(&desk, desk.seller, "Jacke").await;
    let other = fixtures::user(&db, "Mit Drucker").await;
    fixtures::role(&db, desk.event, other, "seller").await;
    fixtures::event_seller(&db, desk.event, other, 8, false).await;
    let bike = announced(&desk, other, "Rad").await;

    assert_eq!(to_print(&desk).await, 0);
    assert_eq!(
        value(&desk, "labels.getMyPrintHelp", json!({}), &seller).await,
        json!([])
    );
    ask(&desk, &seller, true).await.ok();
    assert_eq!(
        value(&desk, "labels.getMyPrintHelp", json!({}), &seller).await,
        json!([desk.event])
    );
    assert_eq!(to_print(&desk).await, 1);
    // Their items no longer ask the seller for a label
    let items = value(&desk, "products.getMyProducts", json!({}), &seller).await;
    assert_eq!(items[0]["teamPrints"], true);

    // The team sees who it is, and prints for these alone
    let event = json!({ "eventId": desk.event });
    let vendors = value(
        &desk,
        "eventRoles.getVendorsForEvent",
        event.clone(),
        &desk.team,
    )
    .await;
    for vendor in vendors.as_array().unwrap() {
        let without = vendor["_id"] == json!(desk.seller);
        assert_eq!(vendor.get("withoutPrinter").is_some(), without);
    }
    let ids = value(&desk, "labels.getEventLabelIds", event, &desk.team).await;
    assert_eq!(ids, json!([jacket, bike]));
    let theirs = json!({ "eventId": desk.event, "printHelp": true });
    let ids = value(&desk, "labels.getEventLabelIds", theirs, &desk.team).await;
    assert_eq!(ids, json!([jacket]));

    // Printed once, it is done; another item needs a label again
    desk.app
        .mutation(
            "labels.markPrinted",
            json!({ "eventId": desk.event, "productIds": [jacket] }),
            Some(&desk.team),
        )
        .await
        .ok();
    assert_eq!(to_print(&desk).await, 0);
    announced(&desk, desk.seller, "Hose").await;
    assert_eq!(to_print(&desk).await, 1);

    // They found a printer after all
    ask(&desk, &seller, false).await.ok();
    assert_eq!(to_print(&desk).await, 0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn only_sellers_of_a_bazaar_that_offers_it_can_ask(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({ "printHelp": true })).await;
    let seller = fixtures::session(&db, desk.seller).await;
    let stranger = fixtures::session(&db, fixtures::user(&db, "Fremd").await).await;
    assert_eq!(
        ask(&desk, &stranger, true).await.body["code"],
        "auth.forbidden"
    );

    fixtures::event_seller(&db, desk.event, desk.seller, 7, false).await;
    ask(&desk, &seller, true).await.ok();
    announced(&desk, desk.seller, "Jacke").await;
    // Switched off later: nobody promises anything any more, but taking it back still works
    exec!(
        &db,
        "UPDATE events SET features = features || '{\"printHelp\": false}' WHERE id = $1",
        desk.event
    );
    assert_eq!(
        ask(&desk, &seller, true).await.body["code"],
        "labels.noPrintHelp"
    );
    assert_eq!(
        value(&desk, "labels.getMyPrintHelp", json!({}), &seller).await,
        json!([])
    );
    assert_eq!(to_print(&desk).await, 0);
    ask(&desk, &seller, false).await.ok();
}
