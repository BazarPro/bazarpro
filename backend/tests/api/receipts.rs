//! Finding a purchase again by an item or its number (#433).

use crate::common;

use axum::http::StatusCode;
use common::Reply;
use common::desk::Desk;
use common::fixtures::{self, EventSpec};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

async fn get(desk: &Desk, args: Value) -> Reply {
    get_at(desk, desk.event, args, &desk.team).await
}

async fn get_at(desk: &Desk, event: Uuid, mut args: Value, session: &str) -> Reply {
    args["eventId"] = json!(event);
    desk.app.query("receipts.get", args, Some(session)).await
}

async fn list(desk: &Desk, mut args: Value) -> Value {
    args["eventId"] = json!(desk.event);
    desk.app
        .query("receipts.list", args, Some(&desk.team))
        .await
        .ok()
        .body["value"]
        .clone()
}

fn titles(receipt: &Value) -> Vec<&str> {
    receipt["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|item| item["title"].as_str().unwrap())
        .collect()
}

async fn allow_undo(db: &PgPool) {
    exec!(
        db,
        "INSERT INTO feature_flags (key, value) VALUES ('allow_undo_inventory_actions', true)
         ON CONFLICT (key) DO UPDATE SET value = true"
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_item_leads_to_the_whole_purchase(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    allow_undo(&db).await;
    let mut cart = Vec::new();
    let mut first = None;
    for (index, title) in ["Ball", "Helm", "Rad", "Ski"].iter().enumerate() {
        let seller = fixtures::user(&db, &format!("Verkäufer {index}")).await;
        fixtures::role(&db, desk.event, seller, "seller").await;
        fixtures::event_seller(&db, desk.event, seller, index as i32 + 10, false).await;
        let (product, relation) = desk.item_of(seller, title, 10.0).await;
        exec!(
            &db,
            "UPDATE event_products SET internal_note = 'Haken 7' WHERE id = $1",
            relation
        );
        first.get_or_insert((product, relation));
        cart.push(json!({ "eventProductId": relation }));
    }
    let (ball, ball_relation) = first.unwrap();
    desk.cart(Value::Array(cart), None).await.ok();
    // Many sales afterwards, also at the same minute
    for index in 0..3 {
        let (_, relation) = desk.item(&format!("Später {index}"), 1.0).await;
        desk.sell(json!({ "eventProductId": relation })).await.ok();
    }

    let receipt = get(&desk, json!({ "productId": ball })).await.ok();
    let receipt = &receipt.body["value"];
    assert_eq!(titles(receipt), ["Ball", "Helm", "Rad", "Ski"]);
    assert_eq!(receipt["total"], 40.0);
    assert_eq!(receipt["paymentMethod"], "cash");
    assert_eq!(receipt["cashier"], "Orga");
    assert_eq!(receipt["eventTitle"], "Basar");
    assert_eq!(receipt["single"], false);
    assert_eq!(receipt["items"][0]["sellerNumber"], 10);
    // Nothing of the team's notes, no contact data
    let text = receipt.to_string();
    assert!(!text.contains("Haken") && !text.contains('@') && !text.contains("Verkäufer"));

    // Undone and sold again: cancelled on the first receipt, booked on the second
    desk.app
        .mutation(
            "purchases.undoSale",
            json!({ "eventProductId": ball_relation }),
            Some(&desk.team),
        )
        .await
        .ok();
    let id = receipt["_id"].clone();
    let old = get(&desk, json!({ "receiptId": id })).await.ok().body["value"].clone();
    assert_eq!(titles(&old), ["Helm", "Rad", "Ski", "Ball"]);
    assert!(old["items"][3]["cancelledAt"].is_number());
    assert_eq!(old["total"], 30.0);
    assert!(
        get(&desk, json!({ "productId": ball })).await.ok().body["value"].is_null(),
        "no longer sold"
    );
    desk.sell(json!({ "eventProductId": ball_relation }))
        .await
        .ok();
    let new = get(&desk, json!({ "productId": ball })).await.ok().body["value"].clone();
    assert_ne!(new["_id"], id);
    assert_eq!(titles(&new), ["Ball"]);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn old_sales_are_not_put_together_by_their_time(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let mut products = Vec::new();
    for title in ["Alt A", "Alt B"] {
        let product = fixtures::product(&db, desk.seller, title, 5.0).await;
        fixtures::event_product(&db, desk.event, product, "sold").await;
        fixtures::purchase(&db, desk.event, product, desk.seller, (5.0, 0.5, 4.5)).await;
        products.push(product);
    }
    exec!(
        &db,
        "UPDATE purchases SET product_title = p.title, created_at = now()
         FROM products p WHERE p.id = product_id"
    );
    let receipt = get(&desk, json!({ "productId": products[0] })).await.ok();
    assert_eq!(titles(&receipt.body["value"]), ["Alt A"]);
    assert_eq!(receipt.body["value"]["single"], true);
    let all = list(&desk, json!({})).await;
    // Two rows, but no purchase that could be counted
    assert_eq!((&all["total"], &all["purchases"]), (&json!(2), &json!(0)));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_list_finds_numbers_titles_and_cashiers(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let sale = Uuid::parse_str("7f3a92c1-0000-4000-8000-000000000001").unwrap();
    let (_, ski) = desk.item("Ski 100 %", 20.0).await;
    let (_, helmet) = desk.item("Helm", 10.0).await;
    let (_, sled) = desk.item("Schlitten", 15.0).await;
    let reply = desk
        .app
        .mutation(
            "purchases.sellProducts",
            json!({ "items": [{ "eventProductId": ski }, { "eventProductId": helmet }],
                    "deskSaleId": sale, "paymentMethod": "card", "buyerEmail": "k@example.com" }),
            Some(&desk.team),
        )
        .await;
    reply.ok();
    let helper = fixtures::user(&db, "Helferin").await;
    fixtures::role(&db, desk.event, helper, "coorganizer").await;
    desk.app
        .mutation(
            "purchases.sellProducts",
            json!({ "items": [{ "eventProductId": sled }] }),
            Some(&fixtures::session(&db, helper).await),
        )
        .await
        .ok();

    let all = list(&desk, json!({})).await;
    assert_eq!((&all["total"], &all["purchases"]), (&json!(2), &json!(2)));
    for search in ["7F3A-92C1", "nr. 7f3a", "7f3a92c1", "helm", "100 %"] {
        let found = list(&desk, json!({ "search": search })).await;
        assert_eq!(found["total"], 1, "{search}");
        let row = &found["receipts"][0];
        assert_eq!(row["number"], "7F3A-92C1");
        assert_eq!(row["titles"], json!(["Helm", "Ski 100 %"]));
        assert_eq!((&row["items"], &row["total"]), (&json!(2), &json!(30.0)));
    }
    // A wildcard is no wildcard
    assert_eq!(list(&desk, json!({ "search": "%l%" })).await["total"], 0);
    let hers = list(&desk, json!({ "cashierId": helper })).await;
    assert_eq!(hers["total"], 1);
    assert_eq!(hers["receipts"][0]["titles"], json!(["Schlitten"]));
    assert_eq!(list(&desk, json!({ "unassigned": true })).await["total"], 0);
    assert_eq!(
        list(&desk, json!({ "page": 2 })).await["receipts"],
        json!([])
    );

    // The buyer's mail names the number
    desk.app.run_jobs().await;
    let sent = desk.app.sent.lock().unwrap();
    let mail = sent.iter().find(|m| m.to == "k@example.com").unwrap();
    assert!(mail.html.contains("7F3A-92C1"));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn receipts_stay_within_the_bazaar_and_the_team(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (product, relation) = desk.item("Ski", 20.0).await;
    desk.sell(json!({ "eventProductId": relation })).await.ok();
    let id: Uuid = scalar!(&db, "SELECT desk_sale_id FROM purchases");

    // The organizer of another bazaar finds nothing there, and may not look here
    let other = fixtures::user(&db, "Andere").await;
    let their_event = fixtures::event(&db, EventSpec::new("Anderer", other)).await;
    let theirs = fixtures::session(&db, other).await;
    for args in [json!({ "receiptId": id }), json!({ "productId": product })] {
        let reply = get_at(&desk, their_event, args.clone(), &theirs).await.ok();
        assert!(reply.body["value"].is_null());
        let refused = get_at(&desk, desk.event, args, &theirs).await;
        assert_eq!(refused.status, StatusCode::FORBIDDEN);
    }
    let theirs_list = desk
        .app
        .query(
            "receipts.list",
            json!({ "eventId": desk.event }),
            Some(&theirs),
        )
        .await;
    assert_eq!(theirs_list.status, StatusCode::FORBIDDEN);

    // A helper needs the cash desk or the books
    let helper = fixtures::user(&db, "Helfer").await;
    fixtures::role(&db, desk.event, helper, "coorganizer").await;
    let session = fixtures::session(&db, helper).await;
    for (right, allowed) in [("intake", false), ("sale", true), ("cashSummary", true)] {
        exec!(
            &db,
            "UPDATE event_roles SET permissions = ARRAY[$2] WHERE user_id = $1 AND role = 'coorganizer'",
            helper,
            right
        );
        let reply = get_at(&desk, desk.event, json!({ "receiptId": id }), &session).await;
        assert_eq!(reply.status == StatusCode::OK, allowed, "{right}");
    }
    // Looking at it books nothing
    let sales: i64 = scalar!(&db, "SELECT count(*) FROM purchases");
    assert_eq!(sales, 1);
}

/// Offline the desk sold with the discount it knew; the seller has raised it since. Nothing
/// was agreed, so the receipt must not say so.
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_older_discount_is_no_agreed_price(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (product, relation) = desk.item("Ski", 50.0).await;
    exec!(
        &db,
        "UPDATE event_products SET discount_percent = 50 WHERE id = $1",
        relation
    );
    let sale = Uuid::new_v4();
    desk.sync(
        json!([{ "deskSaleId": sale, "soldAt": 1_700_000_000_000_i64, "directSale": false,
        "items": [{ "eventProductId": relation, "productId": product, "title": "Ski",
                    "paid": 37.5, "priceSource": "list" }] }]),
    )
    .await
    .ok();
    let receipt = get(&desk, json!({ "receiptId": sale })).await.ok();
    let item = &receipt.body["value"]["items"][0];
    assert_eq!(
        (&item["amount"], &item["listPrice"]),
        (&json!(37.5), &json!(50.0))
    );
    assert!(item.get("agreed").is_none() && item.get("discountPercent").is_none());
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn purchases_are_found_by_seller_and_link_to_the_item(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    fixtures::event_seller(&db, desk.event, desk.seller, 1, false).await;
    let other = fixtures::user(&db, "Andere").await;
    fixtures::role(&db, desk.event, other, "seller").await;
    fixtures::event_seller(&db, desk.event, other, 2, false).await;
    let (ball, ball_relation) = desk.item("Ball", 5.0).await;
    let (rad, rad_relation) = desk.item_of(other, "Rad", 50.0).await;
    let (_, helm) = desk.item("Helm", 7.0).await;
    let both = json!([{ "eventProductId": ball_relation }, { "eventProductId": rad_relation }]);
    desk.cart(both, None).await.ok();
    desk.sell(json!({ "eventProductId": helm })).await.ok();

    let people = desk
        .app
        .query(
            "receipts.getPeople",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await
        .ok()
        .body["value"]
        .clone();
    assert_eq!(people["cashiers"][0]["name"], "Orga");
    assert_eq!(people["cashiers"].as_array().unwrap().len(), 1);
    assert_eq!(people["sellers"][1]["name"], "Andere");
    assert_eq!(people["sellers"][1]["number"], 2);

    assert_eq!(
        list(&desk, json!({ "sellerId": desk.seller })).await["total"],
        2
    );
    let found = list(&desk, json!({ "sellerId": other })).await;
    assert_eq!(found["total"], 1);
    assert_eq!(
        found["receipts"][0]["cashierId"],
        people["cashiers"][0]["_id"]
    );

    let receipt = get(&desk, json!({ "productId": rad })).await.ok().body["value"].clone();
    assert_eq!(receipt["cashierId"], people["cashiers"][0]["_id"]);
    assert_eq!(receipt["items"][0]["productId"], json!(ball));
    assert_eq!(receipt["items"][1]["sellerId"], json!(other));
    // A deleted item leaves its line, without a link
    exec!(
        &db,
        "UPDATE purchases SET product_id = NULL WHERE product_id = $1",
        ball
    );
    exec!(
        &db,
        "DELETE FROM event_products WHERE product_id = $1",
        ball
    );
    exec!(&db, "DELETE FROM products WHERE id = $1", ball);
    let receipt = get(&desk, json!({ "productId": rad })).await.ok().body["value"].clone();
    assert_eq!(receipt["items"][0]["title"], "Ball");
    assert_eq!(receipt["items"][0].get("productId"), None);
}
