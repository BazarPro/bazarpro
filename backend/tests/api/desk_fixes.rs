//! The cash desk after a sale and around it: mails when a sale is undone (#467), agreed
//! prices (#474), sales that could not be booked (#488), how a price came about (#489).

use crate::common;

use common::desk::Desk;
use common::fixtures;
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

async fn allow_undo(db: &PgPool) {
    exec!(
        db,
        "INSERT INTO feature_flags (key, value) VALUES ('allow_undo_inventory_actions', true)"
    );
}

async fn undo(desk: &Desk, relation: Uuid) {
    desk.app
        .mutation(
            "purchases.undoSale",
            json!({ "eventProductId": relation }),
            Some(&desk.team),
        )
        .await
        .ok();
}

/// Subjects of all mails so far, in the order they went out
async fn subjects(desk: &Desk) -> Vec<String> {
    desk.app.run_jobs().await;
    let sent = desk.app.sent.lock().unwrap();
    sent.iter().map(|mail| mail.subject.clone()).collect()
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_seller_told_of_a_sale_hears_that_it_was_undone(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    allow_undo(&db).await;
    let (_, relation) = desk.item("Jacke", 12.5).await;
    desk.sell(json!({ "eventProductId": relation })).await.ok();
    assert_eq!(subjects(&desk).await, ["Verkauft: Jacke"]);
    undo(&desk, relation).await;
    assert_eq!(
        subjects(&desk).await,
        ["Verkauft: Jacke", "Verkauf storniert: Jacke"]
    );
    let html = desk.app.sent.lock().unwrap()[1].html.clone();
    assert!(html.contains("12,50 €") && html.contains("wieder im Verkauf"));

    // Sold again: the last mail is about the sale that counts
    desk.sell(json!({ "eventProductId": relation })).await.ok();
    assert_eq!(subjects(&desk).await.last().unwrap(), "Verkauft: Jacke");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn who_sold_directly_is_asked_to_give_the_money_back(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({ "directSale": true })).await;
    allow_undo(&db).await;
    let (_, relation) = desk.item("Rad", 50.0).await;
    desk.sell(json!({ "eventProductId": relation })).await.ok();
    subjects(&desk).await;
    undo(&desk, relation).await;
    assert_eq!(
        subjects(&desk).await.last().unwrap(),
        "Verkauf storniert: Rad"
    );
    let html = desk.app.sent.lock().unwrap()[1].html.clone();
    assert!(html.contains("gib es ihm bitte zurück") && !html.contains("nichts tun"));
}

/// An app from before `directSale` says nothing: the conflict is what the sale would have been.
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_conflict_from_an_older_app_follows_the_bazaar(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({ "directSale": true })).await;
    let (product, relation) = desk.item("Rad", 50.0).await;
    desk.sell(json!({ "eventProductId": relation })).await.ok();
    desk.sync(
        json!([{ "deskSaleId": Uuid::new_v4(), "soldAt": 1_700_000_000_000_i64,
        "items": [{ "eventProductId": relation, "productId": product, "title": "Rad",
                    "paid": 50.0, "priceSource": "list" }] }]),
    )
    .await
    .ok();
    let open = conflicts(&desk, &desk.team).await;
    assert_eq!(open[0]["directSale"], true);
    assert!(open[0].get("taken").is_none_or(Value::is_null), "{open}");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_waiting_mail_about_an_undone_sale_never_goes_out(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    allow_undo(&db).await;
    let (_, jacket) = desk.item("Jacke", 12.5).await;
    let (_, ball) = desk.item("Ball", 4.0).await;
    let (_, helmet) = desk.item("Helm", 5.0).await;
    let cart = |items: &[Uuid]| -> Value {
        items
            .iter()
            .map(|id| json!({ "eventProductId": id }))
            .collect()
    };
    desk.cart(cart(&[jacket, ball, helmet]), None).await.ok();
    // Two of three undone before the mail went out: it is only about the last one
    undo(&desk, jacket).await;
    undo(&desk, helmet).await;
    assert_eq!(subjects(&desk).await, ["Verkauft: Ball"]);
    let html = desk.app.sent.lock().unwrap()[0].html.clone();
    assert!(html.contains("4,00 €") && html.contains("3,60 €") && !html.contains("Jacke"));

    // The only item: nothing at all
    desk.cart(cart(&[jacket]), None).await.ok();
    undo(&desk, jacket).await;
    assert_eq!(subjects(&desk).await.len(), 1);

    // One item of a mail that went out: the other one still counts
    desk.cart(cart(&[jacket, helmet]), None).await.ok();
    assert_eq!(subjects(&desk).await.len(), 2);
    undo(&desk, helmet).await;
    assert_eq!(
        subjects(&desk).await[2..],
        ["Verkauf storniert: Helm".to_owned()]
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn no_mail_about_an_undone_sale_to_who_wants_none(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    allow_undo(&db).await;
    exec!(
        &db,
        "UPDATE users SET notification_prefs = '{\"sales\": false}' WHERE id = $1",
        desk.seller
    );
    let (_, relation) = desk.item("Jacke", 12.5).await;
    desk.sell(json!({ "eventProductId": relation })).await.ok();
    undo(&desk, relation).await;
    assert!(subjects(&desk).await.is_empty());
}

/// An offer of 11 € for the item, accepted
async fn agreed(desk: &Desk, product: Uuid, relation: Uuid, buyer: Uuid) -> Uuid {
    scalar!(
        &desk.db,
        "INSERT INTO product_offers (event_id, product_id, event_product_id, buyer_id, amount, status)
         VALUES ($1, $2, $3, $4, 11, 'accepted') RETURNING id",
        desk.event,
        product,
        relation,
        buyer
    )
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_agreed_price_is_not_sold_away_in_silence(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({ "minimumPrice": true })).await;
    let (product, relation) = desk.item("Jacke", 12.5).await;
    exec!(
        &db,
        "UPDATE products SET minimum_price = 5 WHERE id = $1",
        product
    );
    let buyer = fixtures::user(&db, "Nina Probst").await;
    let offer = agreed(&desk, product, relation, buyer).await;

    for request in [
        json!({ "eventProductId": relation }),
        json!({ "eventProductId": relation, "negotiatedPrice": 11 }),
        json!({ "eventProductId": relation, "releaseOfferId": Uuid::new_v4() }),
    ] {
        let refused = desk.cart(json!([request]), None).await;
        assert_eq!(refused.body["cause"]["code"], "checkout.priceAgreed");
        assert_eq!(refused.body["cause"]["params"]["amount"], "11,00 €");
    }
    assert!(desk.purchase(product).await.is_none());

    // What the desk asks with, online and in the copy for offline
    let ask = |name: &'static str, args: Value| desk.app.query(name, args, Some(&desk.team));
    let online = ask(
        "offers.getAcceptedOffersForEventProduct",
        json!({ "eventProductId": relation }),
    )
    .await
    .ok()
    .body["value"][0]
        .clone();
    assert_eq!(online["buyerName"], "Nina Probst");
    let code = format!("{:04}", offer.as_u128() % 10_000);
    assert_eq!(online["code"], code);
    let snapshot = ask(
        "purchases.getCheckoutSnapshot",
        json!({ "eventId": desk.event }),
    )
    .await
    .ok();
    assert_eq!(snapshot.body["value"]["items"][0]["offers"][0], online);
    // The buyer sees the same code
    let session = fixtures::session(&db, buyer).await;
    let mine = desk
        .app
        .query(
            "offers.getMyOfferForProduct",
            json!({ "productId": product }),
            Some(&session),
        )
        .await;
    assert_eq!(mine.body["value"]["code"], code);

    // On purpose to somebody else, at the full price
    desk.cart(
        json!([{ "eventProductId": relation, "releaseOfferId": offer }]),
        None,
    )
    .await
    .ok();
    assert_eq!(desk.purchase(product).await.unwrap().0, 12.5);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_offline_sale_counts_whatever_was_agreed(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (product, relation) = desk.item("Jacke", 12.5).await;
    let buyer = fixtures::user(&db, "Nina").await;
    agreed(&desk, product, relation, buyer).await;
    let reply = desk
        .sync(json!([{
            "deskSaleId": Uuid::new_v4(), "soldAt": 1_700_000_000_000_i64,
            "items": [{ "eventProductId": relation, "productId": product, "title": "Jacke",
                        "paid": 12.5, "priceSource": "list" }],
        }]))
        .await
        .ok();
    assert_eq!(reply.body["value"][0]["conflicts"], json!([]));
    assert_eq!(desk.purchase(product).await.unwrap().0, 12.5);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_offer_needs_a_name(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({ "priceOffers": true })).await;
    let (product, _) = desk.item("Jacke", 12.5).await;
    exec!(
        &db,
        "UPDATE products SET accepts_offers = true WHERE id = $1",
        product
    );
    let buyer = fixtures::user(&db, "Weg").await;
    exec!(&db, "UPDATE users SET name = '' WHERE id = $1", buyer);
    let session = fixtures::session(&db, buyer).await;
    let offer = |name: Value| {
        desk.app.mutation(
            "offers.makeOffer",
            json!({ "productId": product, "amount": 11, "name": name }),
            Some(&session),
        )
    };
    for none in [json!(null), json!("  ")] {
        assert_eq!(offer(none).await.body["code"], "offer.nameRequired");
    }
    offer(json!(" Nina Probst ")).await.ok();
    // Known from now on, and never overwritten
    offer(json!("Jemand anders")).await.ok();
    let name: String = scalar!(&db, "SELECT name FROM users WHERE id = $1", buyer);
    assert_eq!(name, "Nina Probst");
}

async fn conflicts(desk: &Desk, session: &str) -> Value {
    desk.app
        .query(
            "purchases.getSaleConflicts",
            json!({ "eventId": desk.event }),
            Some(session),
        )
        .await
        .ok()
        .body["value"]
        .clone()
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_conflict_names_the_sale_that_counts_and_what_to_give_back(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({ "directSale": true })).await;
    let (ball, ball_relation) = desk.item("Ball", 3.0).await;
    let (ski, ski_relation) = desk.item("Ski", 20.0).await;
    let valid = Uuid::parse_str("3b8e1600-0000-4000-8000-000000000001").unwrap();
    let item = |relation: Uuid, product: Uuid, paid: f64, more: Value| {
        let mut item = json!({ "eventProductId": relation, "productId": product, "title": "X",
                               "paid": paid, "priceSource": "list" });
        for (key, value) in more.as_object().unwrap() {
            item[key] = value.clone();
        }
        item
    };
    let sale = |id: Uuid, direct: bool, items: Value| {
        json!([{ "deskSaleId": id, "soldAt": 1_700_000_000_000_i64,
                 "directSale": direct, "items": items }])
    };
    let items = json!([
        item(ball_relation, ball, 3.0, json!({})),
        item(ski_relation, ski, 20.0, json!({})),
    ]);
    desk.sync(sale(valid, false, items)).await.ok();
    let ball_again = json!([item(ball_relation, ball, 3.0, json!({}))]);
    desk.sync(sale(Uuid::new_v4(), false, ball_again))
        .await
        .ok();
    let ski_again = json!([item(ski_relation, ski, 20.0, json!({ "taken": 1.99 }))]);
    desk.sync(sale(Uuid::new_v4(), true, ski_again)).await.ok();

    let open = conflicts(&desk, &desk.team).await;
    let of = |title: &str| {
        let all = open.as_array().unwrap();
        all.iter().find(|c| c["title"] == title).unwrap().clone()
    };
    let ball = of("Ball");
    assert_eq!(ball["validReceipt"], "3B8E-1600");
    assert_eq!(ball["validCashier"], "Orga");
    assert_eq!(ball["taken"], 3.0);
    assert_eq!(ball["mine"], true);
    // At a direct sale the desk only has the commission
    let ski = of("Ski");
    assert_eq!(
        (&ski["amount"], &ski["taken"], &ski["directSale"]),
        (&json!(20.0), &json!(1.99), &json!(true))
    );

    let helper = fixtures::user(&db, "Sofie").await;
    fixtures::role(&db, desk.event, helper, "coorganizer").await;
    let helper = fixtures::session(&db, helper).await;
    desk.app
        .mutation(
            "purchases.resolveSaleConflict",
            json!({ "conflictId": ball["_id"], "refunded": true }),
            Some(&helper),
        )
        .await
        .ok();
    // Settled ones stay, with who settled them and how
    let all = conflicts(&desk, &helper).await;
    assert_eq!(all[1]["title"], "Ball");
    assert_eq!(all[1]["refunded"], true);
    assert_eq!(all[1]["resolvedBy"], "Sofie");
    assert_eq!(all[1]["mine"], false);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_sale_that_was_not_booked_is_no_booking(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (ball, relation) = desk.item("Ball", 3.0).await;
    desk.sell(json!({ "eventProductId": relation })).await.ok();
    let late = fixtures::user(&db, "Tarek").await;
    fixtures::role(&db, desk.event, late, "coorganizer").await;
    let late = fixtures::session(&db, late).await;
    desk.app
        .mutation(
            "purchases.syncOfflineSales",
            json!({ "eventId": desk.event, "sales": [{
                "deskSaleId": Uuid::new_v4(), "soldAt": 1_700_000_000_000_i64,
                "items": [{ "eventProductId": relation, "productId": ball, "title": "Ball",
                            "paid": 3, "priceSource": "list" }],
            }] }),
            Some(&late),
        )
        .await
        .ok();
    let takings = desk
        .app
        .query(
            "insights.getCashiers",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await
        .ok();
    let cashiers = takings.body["value"]["cashiers"].as_array().unwrap();
    let last = |name: &str| {
        let row = cashiers.iter().find(|c| c["name"] == name).unwrap();
        row.get("lastBookingAt").is_some()
    };
    assert!(last("Orga"));
    assert!(!last("Tarek"));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_receipt_shows_how_the_price_came_about(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({ "minimumPrice": true })).await;
    let (trousers, reduced) = desk.item("Matschhose", 3.5).await;
    exec!(
        &db,
        "UPDATE event_products SET discount_percent = 25 WHERE id = $1",
        reduced
    );
    let (jacket, haggled) = desk.item("Regenjacke", 12.5).await;
    exec!(
        &db,
        "UPDATE products SET minimum_price = 5 WHERE id = $1",
        jacket
    );
    let (_, full) = desk.item("Schal", 2.0).await;
    let cart = json!([
        { "eventProductId": reduced },
        { "eventProductId": haggled, "negotiatedPrice": 11 },
        { "eventProductId": full },
    ]);
    desk.cart(cart, Some("kaeufer@example.com")).await.ok();
    assert_eq!(desk.purchase(trousers).await.unwrap().0, 2.63);

    let ask = |name: &'static str, args: Value| desk.app.query(name, args, Some(&desk.team));
    let receipt = ask(
        "receipts.get",
        json!({ "eventId": desk.event, "productId": trousers }),
    )
    .await
    .ok();
    let items = receipt.body["value"]["items"].clone();
    let prices = |index: usize| {
        let item = &items[index];
        (
            item["amount"].clone(),
            item["listPrice"].clone(),
            item["discountPercent"].clone(),
        )
    };
    assert_eq!(prices(0), (json!(2.63), json!(3.5), json!(25.0)));
    assert_eq!(prices(1), (json!(11.0), json!(12.5), Value::Null));
    assert_eq!(prices(2), (json!(2.0), Value::Null, Value::Null));

    let export = ask("settlement.getExport", json!({ "eventId": desk.event }))
        .await
        .ok();
    let sales = export.body["value"]["sales"].as_array().unwrap().clone();
    let percents: Vec<&Value> = sales
        .iter()
        .filter_map(|sale| sale.get("discountPercent"))
        .collect();
    assert_eq!(percents, [&json!(25.0)]);

    desk.app.run_jobs().await;
    let sent = desk.app.sent.lock().unwrap();
    let mail = &sent
        .iter()
        .find(|m| m.to == "kaeufer@example.com")
        .unwrap()
        .html;
    assert!(mail.contains("Matschhose (3,50 € − 25 %)"));
    assert!(mail.contains("Regenjacke (12,50 €)"));
}

/// The label price was paid offline before the discount: no discount on the receipt.
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_receipt_claims_no_discount_the_buyer_did_not_get(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (product, relation) = desk.item("Ski", 20.0).await;
    exec!(
        &db,
        "UPDATE event_products SET discount_percent = 50 WHERE id = $1",
        relation
    );
    desk.sync(json!([{
        "deskSaleId": Uuid::new_v4(), "soldAt": 1_700_000_000_000_i64,
        "items": [{ "eventProductId": relation, "productId": product, "title": "Ski",
                    "paid": 18, "priceSource": "list" }],
    }]))
    .await
    .ok();
    let receipt = desk
        .app
        .query(
            "receipts.get",
            json!({ "eventId": desk.event, "productId": product }),
            Some(&desk.team),
        )
        .await
        .ok();
    let item = &receipt.body["value"]["items"][0];
    assert_eq!(
        (&item["listPrice"], item.get("discountPercent")),
        (&json!(20.0), None)
    );
}
