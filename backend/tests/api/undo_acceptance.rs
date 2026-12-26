//! An item taken in by mistake is announced again (#469), and one nobody finds when giving
//! back what was not sold is marked (#495).

use crate::common;

use axum::http::StatusCode;
use common::desk::Desk;
use common::{Reply, fixtures};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

async fn set_status(desk: &Desk, relation: Uuid, status: &str, session: &str) -> Reply {
    desk.app
        .mutation(
            "eventProducts.updateProductStatus",
            json!({ "eventProductId": relation, "status": status }),
            Some(session),
        )
        .await
}

async fn undo(desk: &Desk, relation: Uuid) -> Reply {
    set_status(desk, relation, "announced", &desk.team).await
}

async fn status(desk: &Desk, relation: Uuid) -> String {
    scalar!(
        &desk.db,
        "SELECT status::text FROM event_products WHERE id = $1",
        relation
    )
}

/// The seller as the team's list has them.
async fn vendor(desk: &Desk) -> Value {
    let reply = desk
        .app
        .query(
            "eventRoles.getVendorsForEvent",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await
        .ok();
    reply.body["value"]
        .as_array()
        .unwrap()
        .iter()
        .find(|vendor| vendor["_id"] == json!(desk.seller))
        .unwrap()
        .clone()
}

/// The item in the team's list.
async fn managed(desk: &Desk, relation: Uuid) -> Value {
    let reply = desk
        .app
        .query(
            "eventProducts.getProductsForEventManagement",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await
        .ok();
    reply.body["value"]
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["eventProductId"] == json!(relation))
        .unwrap()
        .clone()
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_acceptance_goes_with_its_fee_and_its_record(db: PgPool) {
    let desk = Desk::new(
        db.clone(),
        json!({ "intakeFee": 0.5, "fixedSellerData": true }),
    )
    .await;
    fixtures::event_seller(&db, desk.event, desk.seller, 3, false).await;
    let mut relations = Vec::new();
    for title in ["Puzzle", "Jacke"] {
        let product = fixtures::product(&db, desk.seller, title, 4.0).await;
        let relation = fixtures::event_product(&db, desk.event, product, "announced").await;
        set_status(&desk, relation, "available", &desk.team)
            .await
            .ok();
        relations.push(relation);
    }
    let seller = vendor(&desk).await;
    assert_eq!(seller["intakeFee"]["total"], 1.0);
    assert_eq!(seller["detailsRecorded"], true);

    undo(&desk, relations[0]).await.ok();
    assert_eq!(status(&desk, relations[0]).await, "announced");
    let seller = vendor(&desk).await;
    assert_eq!(seller["intakeFee"]["total"], 0.5);
    // The other one is still there: the details stay as recorded
    assert_eq!(seller["detailsRecorded"], true);
    let records: Vec<String> = sqlx::query_scalar("SELECT title FROM offer_records")
        .fetch_all(&db)
        .await
        .unwrap();
    assert_eq!(records, ["Jacke"]);

    // A second click changes nothing; with the last item the details are open again
    undo(&desk, relations[0]).await.ok();
    undo(&desk, relations[1]).await.ok();
    let seller = vendor(&desk).await;
    assert_eq!(seller["intakeFee"]["total"], 0.0);
    assert_eq!(seller["detailsRecorded"], false);

    // Taken in for real later
    set_status(&desk, relations[0], "available", &desk.team)
        .await
        .ok();
    assert_eq!(vendor(&desk).await["intakeFee"]["total"], 0.5);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn not_once_the_item_is_sold_handed_back_or_settled(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (_, sold) = desk.item("Ski", 50.0).await;
    desk.sell(json!({ "eventProductId": sold })).await.ok();
    assert_eq!(undo(&desk, sold).await.body["code"], "product.alreadySold");

    let (_, returned) = desk.item("Helm", 5.0).await;
    set_status(&desk, returned, "returned", &desk.team)
        .await
        .ok();
    assert_eq!(
        undo(&desk, returned).await.body["code"],
        "product.undoAcceptReturned"
    );
    // The cron returned it, nobody saw it: it may never have been there. Until somebody hands
    // it back after all (#468)
    for handed_back in [true, false] {
        exec!(
            &db,
            "UPDATE event_products SET auto_returned_at = now() WHERE id = $1",
            returned
        );
        if handed_back {
            set_status(&desk, returned, "returned", &desk.team)
                .await
                .ok();
            assert_eq!(
                undo(&desk, returned).await.body["code"],
                "product.undoAcceptReturned"
            );
        } else {
            undo(&desk, returned).await.ok();
        }
    }

    // Only who may take items in
    let (_, left) = desk.item("Rad", 80.0).await;
    let helper = fixtures::user(&db, "Helfer").await;
    for role in ["seller", "coorganizer"] {
        fixtures::role(&db, desk.event, helper, role).await;
    }
    desk.app
        .mutation(
            "eventRoles.setHelperPermissions",
            json!({ "eventId": desk.event, "userId": helper, "permissions": ["return"] }),
            Some(&desk.team),
        )
        .await
        .ok();
    let helper = fixtures::session(&db, helper).await;
    let reply = set_status(&desk, left, "announced", &helper).await;
    assert_eq!(reply.status, StatusCode::FORBIDDEN, "{}", reply.body);
    let seller = fixtures::session(&db, desk.seller).await;
    let reply = set_status(&desk, left, "announced", &seller).await;
    assert_eq!(reply.status, StatusCode::FORBIDDEN, "{}", reply.body);

    exec!(
        &db,
        "INSERT INTO event_sellers (event_id, user_id, total_fee, commission_fee, payout_amount,
           payout_received) VALUES ($1, $2, 0, 0, 0, true)
         ON CONFLICT (event_id, user_id) DO UPDATE SET payout_received = true",
        desk.event,
        desk.seller
    );
    let reply = undo(&desk, left).await;
    assert_eq!(reply.body["code"], "seller.paidOutUndoFirst");
    assert_eq!(status(&desk, left).await, "available");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_sale_at_the_same_moment_wins_or_loses_completely(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    for round in 0..5 {
        let (product, relation) = desk.item(&format!("Ski {round}"), 20.0).await;
        let (sale, undone) = tokio::join!(
            desk.sell(json!({ "eventProductId": relation })),
            undo(&desk, relation)
        );
        let purchases: i64 = scalar!(
            &db,
            "SELECT count(*) FROM purchases WHERE product_id = $1",
            product
        );
        let sold = sale.status == StatusCode::OK;
        assert_ne!(sold, undone.status == StatusCode::OK, "{}", undone.body);
        assert_eq!(purchases, i64::from(sold));
        let expected = if sold { "sold" } else { "announced" };
        assert_eq!(status(&desk, relation).await, expected);
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn done_offline_it_is_replayed_unless_the_item_moved_on(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let product = fixtures::product(&db, desk.seller, "Helm", 5.0).await;
    let relation = fixtures::event_product(&db, desk.event, product, "announced").await;
    let (_, sold) = desk.item("Ski", 50.0).await;
    desk.sell(json!({ "eventProductId": sold })).await.ok();
    let action = |relation: Uuid, from: &str, to: &str| {
        json!({
            "id": Uuid::new_v4(),
            "name": "eventProducts.updateProductStatus",
            "args": { "eventProductId": relation, "status": to, "fromStatus": from },
            "label": "Artikel",
            "doneAt": 1_700_000_000_000_i64,
        })
    };
    let reply = desk
        .app
        .mutation(
            "offline.replay",
            json!({ "eventId": desk.event, "actions": [
                action(relation, "announced", "available"),
                action(relation, "available", "announced"),
                action(sold, "available", "announced"),
            ] }),
            Some(&desk.team),
        )
        .await
        .ok();
    let done = &reply.body["value"];
    assert!(done[1].get("error").is_none(), "{done}");
    assert_eq!(done[2]["error"], "product.statusChanged");
    assert_eq!(status(&desk, relation).await, "announced");
    assert_eq!(status(&desk, sold).await, "sold");
}

async fn set_missing(desk: &Desk, relation: Uuid, missing: bool, session: &str) -> Reply {
    desk.app
        .mutation(
            "eventProducts.setMissing",
            json!({ "eventProductId": relation, "missing": missing }),
            Some(session),
        )
        .await
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_item_nobody_finds_is_marked_and_costs_the_same(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({ "intakeFee": 0.5 })).await;
    let (_, relation) = desk.item("Puzzle", 4.0).await;
    let before = vendor(&desk).await;
    let seller = fixtures::session(&db, desk.seller).await;
    let reply = set_missing(&desk, relation, true, &seller).await;
    assert_eq!(reply.status, StatusCode::FORBIDDEN);
    set_missing(&desk, relation, true, &desk.team).await.ok();
    let item = managed(&desk, relation).await;
    assert_eq!(item["missing"], true);
    assert_eq!(item["status"], "available");
    let after = vendor(&desk).await;
    for figure in ["payout", "intakeFee", "settlement"] {
        assert_eq!(after[figure], before[figure], "{figure}");
    }
    // Returned with the rest it is still known as missing, handed back by hand it was found
    exec!(
        &db,
        "UPDATE event_products SET status = 'returned' WHERE id = $1",
        relation
    );
    assert_eq!(managed(&desk, relation).await["missing"], true);
    set_status(&desk, relation, "returned", &desk.team)
        .await
        .ok();
    assert!(managed(&desk, relation).await.get("missing").is_none());

    // Sold ones are not missing
    let (_, sold) = desk.item("Ski", 50.0).await;
    set_missing(&desk, sold, true, &desk.team).await.ok();
    desk.sell(json!({ "eventProductId": sold })).await.ok();
    assert!(managed(&desk, sold).await.get("missing").is_none());
    let reply = set_missing(&desk, sold, true, &desk.team).await;
    assert_eq!(reply.body["code"], "product.statusChanged");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn not_while_a_price_is_agreed_with_a_buyer(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({ "priceOffers": true })).await;
    let (product, relation) = desk.item("Ski", 50.0).await;
    let buyer = fixtures::user(&db, "Berta").await;
    let offer: Uuid = scalar!(
        &db,
        "INSERT INTO product_offers (event_id, product_id, event_product_id, buyer_id, amount, status)
         VALUES ($1, $2, $3, $4, 40, 'accepted') RETURNING id",
        desk.event,
        product,
        relation,
        buyer
    );
    let refused = undo(&desk, relation).await;
    assert_eq!(refused.body["code"], "product.undoAcceptReserved");
    assert_eq!(status(&desk, relation).await, "available");
    exec!(
        &db,
        "UPDATE product_offers SET status = 'withdrawn' WHERE id = $1",
        offer
    );
    undo(&desk, relation).await.ok();
    assert_eq!(status(&desk, relation).await, "announced");
}
