//! The cash desk.

use crate::common;

use axum::http::StatusCode;
use common::desk::Desk;
use common::fixtures::{self, EventSpec};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn half_cents_round_up_like_in_the_app(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (product, relation) = desk.item("Mütze", 1.25).await;
    desk.sell(json!({ "eventProductId": relation })).await.ok();
    // 10 % of 1.25 is 0.125: 0.13 commission, not 0.12 as rounding to even would give
    assert_eq!(
        desk.purchase(product).await,
        Some((1.25, 0.13, 1.12, Some("list".into()), None))
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_sale_records_the_price_and_mails_seller_and_buyer(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (product, relation) = desk.item("Ski", 19.99).await;
    let bad = desk
        .sell(json!({ "eventProductId": relation, "buyerEmail": "kein-mail" }))
        .await;
    assert!(
        bad.body["message"]
            .as_str()
            .unwrap()
            .contains("gültige E-Mail")
    );
    desk.sell(json!({ "eventProductId": relation, "buyerEmail": "kaeufer@example.com" }))
        .await
        .ok();

    // 10 % of 19.99 is 2.00 after rounding; commission and payout add up to the price
    assert_eq!(
        desk.purchase(product).await,
        Some((19.99, 2.0, 17.99, Some("list".into()), None))
    );
    let sold: (bool, String) = row!(
        &db,
        "SELECT p.sold, ep.status::text FROM products p JOIN event_products ep ON ep.product_id = p.id WHERE p.id = $1",
        product
    );
    assert_eq!(sold, (true, "sold".to_owned()));
    let mails = desk.mails().await;
    assert_eq!(
        mails,
        vec![
            ("kaeufer@example.com".into(), "Dein Kaufbeleg: Ski".into()),
            ("seller@test.example".into(), "Verkauft: Ski".into()),
        ]
    );
    let receipt = desk
        .app
        .sent
        .lock()
        .unwrap()
        .iter()
        .find(|m| m.to == "kaeufer@example.com")
        .unwrap()
        .html
        .clone();
    assert!(receipt.contains("19,99 €"));

    // Not twice
    assert_eq!(
        desk.sell(json!({ "eventProductId": relation })).await.body["code"],
        "product.notForSale"
    );
    let marker = desk
        .app
        .query(
            "notifications.getUnreadNoticeCounts",
            json!({}),
            Some(&fixtures::session(&db, desk.seller).await),
        )
        .await;
    assert_eq!(marker.body["value"]["sales"], 1);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn discounts_offers_and_negotiated_prices(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({ "minimumPrice": true })).await;
    let (discounted, relation) = desk.item("Rabatt", 50.0).await;
    exec!(
        &db,
        "UPDATE event_products SET discount_percent = 20 WHERE id = $1",
        relation
    );
    desk.sell(json!({ "eventProductId": relation })).await;
    assert_eq!(
        desk.purchase(discounted).await,
        Some((40.0, 4.0, 36.0, Some("list".into()), Some(20.0)))
    );

    let (negotiable, relation) = desk.item("VB", 50.0).await;
    exec!(
        &db,
        "UPDATE products SET minimum_price = 30 WHERE id = $1",
        negotiable
    );
    let below = desk
        .sell(json!({ "eventProductId": relation, "negotiatedPrice": 25 }))
        .await;
    assert_eq!(below.body["code"], "checkout.priceRange");
    assert_eq!(
        below.body["params"],
        json!({ "min": "30,00 €", "max": "50,00 €" })
    );
    desk.sell(json!({ "eventProductId": relation, "negotiatedPrice": 35.004 }))
        .await;
    assert_eq!(
        desk.purchase(negotiable).await,
        Some((35.0, 3.5, 31.5, Some("negotiated".into()), None))
    );

    let (fixed, relation) = desk.item("Fest", 50.0).await;
    assert_eq!(
        desk.sell(json!({ "eventProductId": relation, "negotiatedPrice": 40 }))
            .await
            .body["code"],
        "checkout.noNegotiation"
    );
    let buyer = fixtures::user(&db, "Buyer").await;
    let offer: Uuid = scalar!(&db, "INSERT INTO product_offers (event_id, product_id, event_product_id, buyer_id, amount, status)
         VALUES ($1, $2, $3, $4, 42, 'pending') RETURNING id", desk.event, fixed, relation, buyer);
    assert_eq!(
        desk.sell(json!({ "eventProductId": relation, "offerId": offer }))
            .await
            .body["code"],
        "checkout.offerNotAccepted"
    );
    assert_eq!(
        desk.sell(json!({ "eventProductId": relation, "offerId": offer, "negotiatedPrice": 40 }))
            .await
            .body["code"],
        "checkout.offerOrNegotiated"
    );
    exec!(
        &db,
        "UPDATE product_offers SET status = 'accepted' WHERE id = $1",
        offer
    );
    desk.sell(json!({ "eventProductId": relation, "offerId": offer }))
        .await;
    assert_eq!(
        desk.purchase(fixed).await,
        Some((42.0, 4.2, 37.8, Some("offer".into()), None))
    );
    let status: String = scalar!(
        &db,
        "SELECT status::text FROM product_offers WHERE id = $1",
        offer
    );
    assert_eq!(status, "redeemed");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_cart_sells_everything_or_nothing(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let other = fixtures::user(&db, "Other").await;
    fixtures::role(&db, desk.event, other, "seller").await;
    let (a, ra) = desk.item("A", 10.0).await;
    let (b, rb) = desk.item("B", 20.0).await;
    let (c, rc) = desk.item_of(other, "C", 5.0).await;

    let reply = desk
        .cart(
            json!([{ "eventProductId": ra }, { "eventProductId": rb }, { "eventProductId": rc }]),
            Some("k@example.com"),
        )
        .await
        .ok();
    assert_eq!(reply.body["value"]["total"], 35.0);
    assert_eq!(
        reply.body["value"]["purchaseIds"].as_array().unwrap().len(),
        3
    );
    for product in [a, b, c] {
        assert!(desk.purchase(product).await.is_some());
    }
    // One mail per seller and one receipt
    let mails = desk.mails().await;
    assert_eq!(
        mails,
        vec![
            (
                "k@example.com".into(),
                "Dein Kaufbeleg: 3 Artikel bei Basar".into()
            ),
            ("other@test.example".into(), "Verkauft: C".into()),
            (
                "seller@test.example".into(),
                "Verkauft: 2 Artikel bei Basar".into()
            ),
        ]
    );

    // One item already sold: nothing is sold, the error names it
    let (d, rd) = desk.item("D", 1.0).await;
    let failed = desk
        .cart(
            json!([{ "eventProductId": rd }, { "eventProductId": ra }]),
            None,
        )
        .await;
    assert_eq!(failed.body["code"], "checkout.itemFailed");
    assert_eq!(failed.body["cause"]["code"], "product.notForSale");
    assert_eq!(
        failed.body["message"],
        "„A“: Der Artikel ist nicht verkäuflich."
    );
    assert!(desk.purchase(d).await.is_none());

    assert_eq!(
        desk.cart(json!([]), None).await.body["code"],
        "checkout.empty"
    );
    assert_eq!(
        desk.cart(
            json!([{ "eventProductId": rd }, { "eventProductId": rd }]),
            None
        )
        .await
        .body["code"],
        "checkout.duplicate"
    );
    let stranger = fixtures::session(&db, fixtures::user(&db, "Fremd").await).await;
    let foreign = desk
        .app
        .mutation(
            "purchases.sellProducts",
            json!({ "items": [{ "eventProductId": rd }] }),
            Some(&stranger),
        )
        .await;
    // Checked once for the cart, before any item: not one item's failure
    assert_eq!(foreign.body["code"], "auth.forbidden");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn items_of_two_events_cannot_be_sold_together(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (_, here) = desk.item("Hier", 10.0).await;
    let organizer: Uuid = scalar!(
        &db,
        "SELECT organizer_id FROM events WHERE id = $1",
        desk.event
    );
    let second = fixtures::event(
        &db,
        EventSpec {
            start_hours: -1,
            end_hours: 5,
            ..EventSpec::new("Zweiter", organizer)
        },
    )
    .await;
    let product = fixtures::product(&db, desk.seller, "Dort", 5.0).await;
    let there = fixtures::event_product(&db, second, product, "available").await;
    let reply = desk
        .cart(
            json!([{ "eventProductId": here }, { "eventProductId": there }]),
            None,
        )
        .await;
    assert_eq!(reply.body["cause"]["code"], "checkout.mixedEvents");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_paid_out_seller_sells_nothing_more(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (_, relation) = desk.item("Ski", 10.0).await;
    fixtures::event_seller(&db, desk.event, desk.seller, 1, true).await;
    assert_eq!(
        desk.sell(json!({ "eventProductId": relation })).await.body["code"],
        "seller.paidOutNoSales"
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_sold_item_leaves_its_other_events_and_offers(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (product, relation) = desk.item("Ski", 10.0).await;
    let organizer: Uuid = scalar!(
        &db,
        "SELECT organizer_id FROM events WHERE id = $1",
        desk.event
    );
    let later = fixtures::event(&db, EventSpec::new("Später", organizer)).await;
    fixtures::event_product(&db, later, product, "announced").await;
    let buyer = fixtures::user(&db, "Buyer").await;
    exec!(
        &db,
        "INSERT INTO product_offers (event_id, product_id, event_product_id, buyer_id, amount, status) VALUES ($1, $2, $3, $4, 8, 'pending')",
        desk.event,
        product,
        relation,
        buyer
    );
    desk.sell(json!({ "eventProductId": relation })).await;
    let events: Vec<Uuid> =
        sqlx::query_scalar("SELECT event_id FROM event_products WHERE product_id = $1")
            .bind(product)
            .fetch_all(&db)
            .await
            .unwrap();
    assert_eq!(events, vec![desk.event]);
    let offer: (String, Option<String>) = row!(
        &db,
        "SELECT status::text, closed_by::text FROM product_offers"
    );
    assert_eq!(offer, ("rejected".into(), Some("sale".into())));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn undoing_a_sale_restores_item_and_offers(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (product, relation) = desk.item("Ski", 50.0).await;
    let buyer = fixtures::user(&db, "Buyer").await;
    let other_buyer = fixtures::user(&db, "Other Buyer").await;
    let offer: Uuid = scalar!(&db, "INSERT INTO product_offers (event_id, product_id, event_product_id, buyer_id, amount, status)
         VALUES ($1, $2, $3, $4, 40, 'accepted') RETURNING id", desk.event, product, relation, buyer);
    exec!(
        &db,
        "INSERT INTO product_offers (event_id, product_id, event_product_id, buyer_id, amount, status) VALUES ($1, $2, $3, $4, 30, 'pending')",
        desk.event,
        product,
        relation,
        other_buyer
    );
    desk.sell(json!({ "eventProductId": relation, "offerId": offer }))
        .await;

    let undo = || {
        desk.app.mutation(
            "purchases.undoSale",
            json!({ "eventProductId": relation }),
            Some(&desk.team),
        )
    };
    assert_eq!(undo().await.body["code"], "feature.disabled");
    exec!(
        &db,
        "INSERT INTO feature_flags (key, value) VALUES ('allow_undo_inventory_actions', true)",
    );
    assert_eq!(undo().await.body["value"], json!({ "success": true }));
    assert!(desk.purchase(product).await.is_none());
    let statuses: Vec<String> =
        sqlx::query_scalar("SELECT status::text FROM product_offers ORDER BY amount DESC")
            .fetch_all(&db)
            .await
            .unwrap();
    assert_eq!(statuses, vec!["accepted", "pending"]);
    let (sold, status): (bool, String) = row!(
        &db,
        "SELECT p.sold, ep.status::text FROM products p JOIN event_products ep ON ep.product_id = p.id WHERE p.id = $1",
        product
    );
    assert_eq!((sold, status.as_str()), (false, "available"));
    assert_eq!(undo().await.body["code"], "product.notSold");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_checkout_item_for_the_scanner(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({ "minimumPrice": true })).await;
    let (product, relation) = desk.item("Ski", 50.0).await;
    exec!(
        &db,
        "UPDATE products SET minimum_price = 30 WHERE id = $1",
        product
    );
    exec!(
        &db,
        "UPDATE event_products SET discount_percent = 10, internal_note = 'Haken 12' WHERE id = $1",
        relation
    );
    let item = |id: String| {
        let (app, args, team) = (
            &desk.app,
            json!({ "eventId": desk.event, "productId": id }),
            desk.team.clone(),
        );
        async move {
            app.query("purchases.getCheckoutItem", args, Some(&team))
                .await
        }
    };
    let reply = item(product.to_string()).await.body["value"].clone();
    assert_eq!(
        (
            reply["listPrice"].clone(),
            reply["minimumPrice"].clone(),
            reply["sellerPaidOut"].clone()
        ),
        (json!(45.0), json!(30.0), json!(false))
    );
    assert_eq!(reply["eventProductId"], json!(relation));
    assert_eq!(reply["image"], Value::Null);
    assert_eq!(reply["internalNote"], "Haken 12");
    // Whatever the scanner reads: no error, just nothing
    assert_eq!(item("kaputt-123".into()).await.body["value"], Value::Null);
    assert_eq!(
        item(Uuid::new_v4().to_string()).await.body["value"],
        Value::Null
    );
    let seller = fixtures::session(&db, desk.seller).await;
    let forbidden = desk
        .app
        .query(
            "purchases.getCheckoutItem",
            json!({ "eventId": desk.event, "productId": product }),
            Some(&seller),
        )
        .await;
    assert_eq!(forbidden.body["code"], "auth.forbidden");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn my_sales_per_event_with_the_intake_fee(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({ "intakeFee": 0.5 })).await;
    let (product, relation) = desk.item("Ski", 30.0).await;
    desk.item("Helm", 5.0).await;
    desk.sell(json!({ "eventProductId": relation })).await;
    let seller = fixtures::session(&db, desk.seller).await;
    let sales = desk
        .app
        .query("purchases.getMySales", json!({}), Some(&seller))
        .await
        .body["value"]
        .clone();
    assert_eq!(sales.as_array().unwrap().len(), 1);
    let group = &sales[0];
    assert_eq!(group["event"]["title"], "Basar");
    assert_eq!(group["event"]["commissionPercent"], 10.0);
    assert_eq!(group["items"][0]["productId"], json!(product));
    assert_eq!(group["items"][0]["sale"]["totalAmount"], 30.0);
    assert_eq!(
        group["totals"],
        json!({ "revenue": 30.0, "commission": 3.0, "intakeFee": { "perItem": 0.5, "items": 2, "total": 1.0 }, "feeCapCredit": 0.0, "payout": 26.0 })
    );
    assert_eq!(group["paid"], false);
    // What came back is named, also at a bazaar without any sale (#472)
    assert_eq!(group["unsold"], json!([]));
    let organizer = fixtures::user(&db, "Andere Orga").await;
    let elsewhere = fixtures::event(
        &db,
        EventSpec {
            start_hours: -90,
            end_hours: -80,
            ..EventSpec::new("Früher", organizer)
        },
    )
    .await;
    fixtures::role(&db, elsewhere, desk.seller, "seller").await;
    let kept = fixtures::product(&db, desk.seller, "Puzzle", 3.0).await;
    fixtures::event_product(&db, elsewhere, kept, "returned").await;
    let fresh = common::TestApp::new(db.clone())
        .query("purchases.getMySales", json!({}), Some(&seller))
        .await;
    assert_eq!(
        fresh.body["value"][1]["unsold"],
        json!([{ "productId": kept, "title": "Puzzle", "status": "returned" }])
    );
    assert_eq!(
        desk.app
            .query("purchases.getMySales", json!({}), None)
            .await
            .body["value"],
        json!([])
    );

    let purchases = desk
        .app
        .query(
            "purchases.getPurchasesForEvent",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await;
    assert_eq!(purchases.body["value"][0]["comissionAmount"], 3.0);
    assert_eq!(
        desk.app
            .query(
                "purchases.getPurchasesForEvent",
                json!({ "eventId": desk.event }),
                Some(&seller)
            )
            .await
            .body["code"],
        "auth.forbidden"
    );
}

/// How each sale of the desk was paid, by product title.
async fn payment_methods(desk: &Desk) -> Vec<(String, String)> {
    sqlx::query_as(
        "SELECT product_title, payment_method::text FROM purchases WHERE event_id = $1
         ORDER BY product_title",
    )
    .bind(desk.event)
    .fetch_all(&desk.db)
    .await
    .unwrap()
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_cart_paid_by_card_stays_out_of_the_cash_box(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({ "cardPayments": true })).await;
    let (_, bike) = desk.item("Rad", 200.0).await;
    let (_, helmet) = desk.item("Helm", 20.0).await;
    let (_, bell) = desk.item("Klingel", 5.0).await;
    let (lock_product, lock) = desk.item("Schloss", 10.0).await;

    let card = json!({
        "items": [{ "eventProductId": bike }, { "eventProductId": helmet }],
        "deskSaleId": Uuid::new_v4(),
        "paymentMethod": "card",
    });
    let first = desk
        .app
        .mutation("purchases.sellProducts", card.clone(), Some(&desk.team))
        .await;
    assert_eq!(first.body["value"]["total"], 220.0, "{:?}", first.body);
    // The reply got lost and the app sends the cart again: still one card sale
    let again = desk
        .app
        .mutation("purchases.sellProducts", card, Some(&desk.team))
        .await;
    assert_eq!(again.body["value"]["total"], 220.0);

    // Without a method the sale is cash, as for an app from before card payments
    let cash = json!({ "items": [{ "eventProductId": bell }], "deskSaleId": Uuid::new_v4() });
    desk.app
        .mutation("purchases.sellProducts", cash, Some(&desk.team))
        .await;
    // An offline sale says how it was paid as well
    let mut offline = offline_sale(Uuid::new_v4(), &[(lock, lock_product, 10.0)]);
    offline["paymentMethod"] = json!("card");
    let synced = desk.sync(json!([offline])).await;
    assert_eq!(
        synced.body["value"][0]["bookedNow"], true,
        "{:?}",
        synced.body
    );

    assert_eq!(
        payment_methods(&desk).await,
        [
            ("Helm", "card"),
            ("Klingel", "cash"),
            ("Rad", "card"),
            ("Schloss", "card")
        ]
        .map(|(title, method)| (title.to_owned(), method.to_owned()))
    );

    let summary = desk
        .app
        .query(
            "events.getEventFinancialSummary",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await
        .body["value"]
        .clone();
    assert_eq!(summary["totalNetRevenue"], 235.0);
    assert_eq!(summary["totalCardRevenue"], 230.0);
    assert_eq!(summary["cardSalesCount"], 3);
    assert_eq!(summary["salesCount"], 4);
    // Only the bell was paid in cash
    assert_eq!(summary["cashInHandSoll"], 5.0);

    let unknown = json!({
        "items": [{ "eventProductId": bell }],
        "deskSaleId": Uuid::new_v4(),
        "paymentMethod": "cheque",
    });
    let refused = desk
        .app
        .mutation("purchases.sellProducts", unknown, Some(&desk.team))
        .await;
    assert!(refused.body["value"].is_null(), "{:?}", refused.body);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_direct_sale_paid_by_card_keeps_only_the_commission_out_of_the_till(db: PgPool) {
    // The seller pays the desk's commission by card
    let desk = Desk::new(
        db.clone(),
        json!({ "directSale": true, "cardPayments": true }),
    )
    .await;
    let (_, bike) = desk.item("Rad", 200.0).await;
    let (_, helmet) = desk.item("Helm", 50.0).await;
    let card = desk
        .app
        .mutation(
            "purchases.sellProducts",
            json!({
                "items": [{ "eventProductId": bike }],
                "deskSaleId": Uuid::new_v4(),
                "paymentMethod": "card",
            }),
            Some(&desk.team),
        )
        .await;
    assert_eq!(card.body["value"]["taken"], 20.0, "{:?}", card.body);
    desk.app
        .mutation(
            "purchases.sellProducts",
            json!({ "items": [{ "eventProductId": helmet }], "deskSaleId": Uuid::new_v4() }),
            Some(&desk.team),
        )
        .await;

    let summary = desk
        .app
        .query(
            "events.getEventFinancialSummary",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await
        .body["value"]
        .clone();
    // The card took the bike's commission, not its price
    assert_eq!(summary["totalCardRevenue"], 20.0, "{summary}");
    assert_eq!(summary["cardSalesCount"], 1);
    // In the till: the helmet's commission in cash
    assert_eq!(summary["cashInHandSoll"], 5.0);
}

/// SumUp's transaction code of each desk sale, by its ID.
async fn card_code(db: &PgPool, desk_sale: Uuid) -> (String, Option<String>) {
    sqlx::query_as(
        "SELECT payment_method::text, card_transaction_code FROM desk_sales WHERE id = $1",
    )
    .bind(desk_sale)
    .fetch_one(db)
    .await
    .unwrap()
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_sumup_payment_keeps_its_code_also_when_an_item_cannot_be_booked(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({ "cardPayments": true })).await;
    let (_, bike) = desk.item("Rad", 200.0).await;
    let (_, bell) = desk.item("Klingel", 5.0).await;
    let (ski, ski_relation) = desk.item("Ski", 20.0).await;
    let (helm, helm_relation) = desk.item("Helm", 5.0).await;

    let online = Uuid::new_v4();
    let sold = desk
        .app
        .mutation(
            "purchases.sellProducts",
            json!({
                "items": [{ "eventProductId": bike }],
                "deskSaleId": online,
                "paymentMethod": "card",
                "cardTransactionCode": "TEENSK4W2K",
            }),
            Some(&desk.team),
        )
        .await;
    assert_eq!(sold.status, StatusCode::OK, "{}", sold.body);
    assert_eq!(
        card_code(&db, online).await,
        ("card".to_owned(), Some("TEENSK4W2K".to_owned()))
    );

    // A code with a cash sale, or one that is no code, is dropped; the sale goes through
    let cash = Uuid::new_v4();
    let sold = desk
        .app
        .mutation(
            "purchases.sellProducts",
            json!({
                "items": [{ "eventProductId": bell }],
                "deskSaleId": cash,
                "cardTransactionCode": "TEENSK4W2L",
            }),
            Some(&desk.team),
        )
        .await;
    assert_eq!(sold.status, StatusCode::OK, "{}", sold.body);
    assert_eq!(card_code(&db, cash).await, ("cash".to_owned(), None));

    // Another desk sold the skis meanwhile; the card was charged for skis and helmet. The
    // desk hands the sale to the queue, the skis become a conflict with the card payment
    desk.sync(json!([offline_sale(
        Uuid::new_v4(),
        &[(ski_relation, ski, 20.0)]
    )]))
    .await;
    let paid = Uuid::new_v4();
    let mut sale = offline_sale(
        paid,
        &[(ski_relation, ski, 20.0), (helm_relation, helm, 5.0)],
    );
    sale["paymentMethod"] = json!("card");
    sale["cardTransactionCode"] = json!("TEENSK4W2M");
    let synced = desk.sync(json!([sale])).await;
    assert_eq!(
        synced.body["value"][0]["conflicts"],
        json!([ski]),
        "{}",
        synced.body
    );
    assert!(desk.purchase(helm).await.is_some());

    let conflicts = desk
        .app
        .query(
            "purchases.getSaleConflicts",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await
        .body["value"]
        .clone();
    let card = conflicts
        .as_array()
        .unwrap()
        .iter()
        .find(|conflict| conflict["paymentMethod"] == "card")
        .expect("the conflict of the card payment");
    assert_eq!(card["title"], "Ski");
    assert_eq!(card["cardTransactionCode"], "TEENSK4W2M");

    let mut odd = offline_sale(Uuid::new_v4(), &[]);
    odd["paymentMethod"] = json!("card");
    odd["cardTransactionCode"] = json!("no code; DROP TABLE");
    let odd_id: Uuid = serde_json::from_value(odd["deskSaleId"].clone()).unwrap();
    desk.sync(json!([odd])).await;
    assert_eq!(card_code(&db, odd_id).await, ("card".to_owned(), None));
}

/// One offline sale as the app queues it; `items` are (event product, product, paid).
fn offline_sale(id: Uuid, items: &[(Uuid, Uuid, f64)]) -> Value {
    json!({
        "deskSaleId": id,
        "soldAt": 1_700_000_000_000_i64,
        "items": items
            .iter()
            .map(|(relation, product, paid)| json!({
                "eventProductId": relation,
                "productId": product,
                "title": "Aus dem Snapshot",
                "paid": paid,
                "priceSource": "list",
            }))
            .collect::<Vec<_>>(),
    })
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_offline_sale_is_booked_once_at_the_price_taken(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (product, relation) = desk.item("Ski", 20.0).await;
    // The seller gave a discount after the desk loaded its copy: the buyer paid 20 €
    exec!(
        &db,
        "UPDATE event_products SET discount_percent = 50 WHERE id = $1",
        relation
    );
    let sale = Uuid::new_v4();
    let reply = desk
        .sync(json!([offline_sale(sale, &[(relation, product, 20.0)])]))
        .await
        .ok();
    let first = &reply.body["value"][0];
    assert_eq!(first["bookedNow"], true);
    assert_eq!(first["conflicts"], json!([]));
    assert_eq!(
        desk.purchase(product).await,
        Some((20.0, 2.0, 18.0, Some("list".into()), Some(50.0)))
    );
    // Counted from when the buyer paid
    let created: f64 = scalar!(
        &db,
        "SELECT extract(epoch FROM created_at)::float8 FROM purchases WHERE product_id = $1",
        product
    );
    assert_eq!(created, 1_700_000_000.0);

    // The reply got lost and the app sends the sale again: nothing is booked twice
    let again = desk
        .sync(json!([offline_sale(sale, &[(relation, product, 20.0)])]))
        .await;
    assert_eq!(again.body["value"][0]["bookedNow"], false);
    assert_eq!(again.body["value"][0]["purchaseIds"], first["purchaseIds"]);
    let count: i64 = scalar!(&db, "SELECT count(*) FROM purchases");
    assert_eq!(count, 1);
    let conflicts: i64 = scalar!(&db, "SELECT count(*) FROM sale_conflicts");
    assert_eq!(conflicts, 0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_item_sold_at_two_offline_desks_becomes_a_conflict(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (ski, ski_relation) = desk.item("Ski", 20.0).await;
    let (helm, helm_relation) = desk.item("Helm", 5.0).await;
    let first = desk
        .sync(json!([offline_sale(
            Uuid::new_v4(),
            &[(ski_relation, ski, 20.0)]
        )]))
        .await;
    assert_eq!(first.body["value"][0]["conflicts"], json!([]));

    // The second desk sold the same skis and a helmet: the helmet is booked, the skis not
    let second = desk
        .sync(json!([offline_sale(
            Uuid::new_v4(),
            &[(ski_relation, ski, 18.0), (helm_relation, helm, 5.0)]
        )]))
        .await
        .ok();
    assert_eq!(second.body["value"][0]["conflicts"], json!([ski]));
    assert_eq!(
        second.body["value"][0]["purchaseIds"]
            .as_array()
            .unwrap()
            .len(),
        1
    );
    assert!(desk.purchase(helm).await.is_some());

    let conflicts = desk
        .app
        .query(
            "purchases.getSaleConflicts",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await
        .body["value"]
        .clone();
    assert_eq!(conflicts.as_array().unwrap().len(), 1);
    let conflict = &conflicts[0];
    assert_eq!(conflict["productId"], json!(ski));
    assert_eq!(conflict["title"], "Ski");
    assert_eq!(conflict["amount"], 18.0);
    assert_eq!(conflict["reason"], "product.notForSale");
    assert_eq!(conflict["cashier"], "Orga");
    assert!(conflict.get("resolvedAt").is_none());

    desk.app
        .mutation(
            "purchases.resolveSaleConflict",
            json!({ "conflictId": conflict["_id"] }),
            Some(&desk.team),
        )
        .await
        .ok();
    let after = desk
        .app
        .query(
            "purchases.getSaleConflicts",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await;
    assert!(after.body["value"][0]["resolvedAt"].is_number());

    let seller = fixtures::session(&db, desk.seller).await;
    let foreign = desk
        .app
        .mutation(
            "purchases.resolveSaleConflict",
            json!({ "conflictId": conflict["_id"] }),
            Some(&seller),
        )
        .await;
    assert_eq!(foreign.body["code"], "auth.forbidden");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_impossible_offline_amount_is_a_conflict_and_the_batch_is_booked(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (ski, ski_relation) = desk.item("Ski", 20.0).await;
    let (helm, helm_relation) = desk.item("Helm", 5.0).await;
    let (jacke, jacke_relation) = desk.item("Jacke", 9.0).await;
    let damaged = Uuid::new_v4();
    let reply = desk
        .sync(json!([
            offline_sale(Uuid::new_v4(), &[(ski_relation, ski, 20.0)]),
            // A damaged queue entry, and one just over the highest price
            offline_sale(
                damaged,
                &[
                    (helm_relation, helm, 1e27),
                    (jacke_relation, jacke, 10_000.0)
                ]
            ),
        ]))
        .await
        .ok();
    assert_eq!(reply.body["value"][0]["conflicts"], json!([]));
    assert_eq!(reply.body["value"][1]["conflicts"], json!([helm, jacke]));
    assert!(desk.purchase(ski).await.is_some());
    assert!(desk.purchase(helm).await.is_none());
    let reasons: Vec<(String, f64)> = sqlx::query_as(
        "SELECT reason, amount::float8 FROM sale_conflicts WHERE desk_sale_id = $1 ORDER BY amount",
    )
    .bind(damaged)
    .fetch_all(&db)
    .await
    .unwrap();
    assert_eq!(
        reasons,
        vec![
            ("checkout.invalidPrice".into(), 0.0),
            ("checkout.invalidPrice".into(), 10_000.0)
        ]
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn offline_sales_after_the_payout_and_of_vanished_items_are_conflicts(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (paid, paid_relation) = desk.item("Ausgezahlt", 10.0).await;
    fixtures::event_seller(&db, desk.event, desk.seller, 1, true).await;
    let gone = Uuid::new_v4();
    let reply = desk
        .sync(json!([offline_sale(
            Uuid::new_v4(),
            &[(paid_relation, paid, 10.0), (Uuid::new_v4(), gone, 3.0)]
        )]))
        .await
        .ok();
    assert_eq!(reply.body["value"][0]["conflicts"], json!([paid, gone]));
    let reasons: Vec<(Option<Uuid>, String, String)> =
        sqlx::query_as("SELECT product_id, title, reason FROM sale_conflicts ORDER BY amount DESC")
            .fetch_all(&db)
            .await
            .unwrap();
    assert_eq!(
        reasons,
        vec![
            (
                Some(paid),
                "Ausgezahlt".into(),
                "seller.paidOutNoSales".into()
            ),
            (None, "Aus dem Snapshot".into(), "notFound.product".into()),
        ]
    );
    assert!(desk.purchase(paid).await.is_none());
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn no_desk_books_a_direct_sale_at_a_bazaar_without_them(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (product, relation) = desk.item("Ski", 50.0).await;
    let mut sale = offline_sale(Uuid::new_v4(), &[(relation, product, 50.0)]);
    sale["directSale"] = json!(true);
    let reply = desk.sync(json!([sale])).await.ok();
    assert_eq!(reply.body["value"][0]["conflicts"], json!([product]));
    let reason: String = scalar!(&db, "SELECT reason FROM sale_conflicts");
    assert_eq!(reason, "checkout.directSaleMismatch");
    // The seller is not booked with nothing to get
    assert!(desk.purchase(product).await.is_none());
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_cart_sent_twice_is_sold_once(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (product, relation) = desk.item("Ski", 20.0).await;
    let args = json!({ "items": [{ "eventProductId": relation }], "deskSaleId": Uuid::new_v4() });
    let first = desk
        .app
        .mutation("purchases.sellProducts", args.clone(), Some(&desk.team))
        .await
        .ok();
    let second = desk
        .app
        .mutation("purchases.sellProducts", args, Some(&desk.team))
        .await
        .ok();
    assert_eq!(second.body["value"], first.body["value"]);
    assert_eq!(second.body["value"]["total"], 20.0);
    assert!(desk.purchase(product).await.is_some());
    // One mail to the seller, not two
    assert_eq!(desk.mails().await.len(), 1);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_snapshot_for_an_offline_desk(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({ "minimumPrice": true })).await;
    let (product, relation) = desk.item("Ski", 50.0).await;
    exec!(
        &db,
        "UPDATE products SET minimum_price = 30 WHERE id = $1",
        product
    );
    exec!(
        &db,
        "UPDATE event_products SET discount_percent = 10 WHERE id = $1",
        relation
    );
    let (sold, sold_relation) = desk.item("Helm", 5.0).await;
    desk.sell(json!({ "eventProductId": sold_relation })).await;
    let buyer = fixtures::user(&db, "Buyer").await;
    let offer: Uuid = scalar!(&db, "INSERT INTO product_offers (event_id, product_id, event_product_id, buyer_id, amount, status)
         VALUES ($1, $2, $3, $4, 40, 'accepted') RETURNING id", desk.event, product, relation, buyer);

    let reply = desk
        .app
        .query(
            "purchases.getCheckoutSnapshot",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await
        .ok();
    let snapshot = &reply.body["value"];
    assert!(snapshot["takenAt"].is_number());
    let items = snapshot["items"].as_array().unwrap();
    let ski = items
        .iter()
        .find(|i| i["productId"] == json!(product))
        .unwrap();
    assert_eq!(ski["eventProductId"], json!(relation));
    assert_eq!(ski["listPrice"], 45.0);
    assert_eq!(ski["minimumPrice"], 30.0);
    assert_eq!(ski["status"], "available");
    assert_eq!(ski["offers"][0]["_id"], json!(offer));
    assert_eq!(ski["offers"][0]["amount"], 40.0);
    let helm = items
        .iter()
        .find(|i| i["productId"] == json!(sold))
        .unwrap();
    assert_eq!(helm["status"], "sold");
    assert_eq!(helm["offers"], json!([]));

    let seller = fixtures::session(&db, desk.seller).await;
    let forbidden = desk
        .app
        .query(
            "purchases.getCheckoutSnapshot",
            json!({ "eventId": desk.event }),
            Some(&seller),
        )
        .await;
    assert_eq!(forbidden.body["code"], "auth.forbidden");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_direct_sale_takes_only_the_commission(db: PgPool) {
    // The buyer paid the seller at the bike; the desk books it at the agreed price
    let desk = Desk::new(db.clone(), json!({ "directSale": true })).await;
    let (agreed, agreed_relation) = desk.item("Trekkingrad", 280.0).await;
    let (listed, listed_relation) = desk.item("Hollandrad", 190.0).await;
    // Without a minimum price any agreed price up to the label counts
    let above = desk
        .cart(
            json!([{ "eventProductId": agreed_relation, "negotiatedPrice": 300 }]),
            None,
        )
        .await;
    assert_eq!(above.body["code"], "checkout.itemFailed", "{}", above.body);
    let reply = desk
        .cart(
            json!([
                { "eventProductId": agreed_relation, "negotiatedPrice": 250 },
                { "eventProductId": listed_relation },
            ]),
            None,
        )
        .await
        .ok();
    // The desk took 10 % of 440 €, nothing is paid out
    assert_eq!(reply.body["value"]["total"], json!(440.0));
    assert_eq!(reply.body["value"]["taken"], json!(44.0));
    assert_eq!(
        desk.purchase(agreed).await,
        Some((250.0, 25.0, 0.0, Some("negotiated".into()), None))
    );
    assert_eq!(
        desk.purchase(listed).await,
        Some((190.0, 19.0, 0.0, Some("list".into()), None))
    );
    let direct: i64 = scalar!(&db, "SELECT count(*) FROM purchases WHERE direct_sale");
    assert_eq!(direct, 2);

    // The till holds the commission only; the seller is owed nothing
    let summary = desk
        .app
        .query(
            "events.getEventFinancialSummary",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await
        .ok();
    let summary = &summary.body["value"];
    assert_eq!(summary["cashInHandSoll"], json!(44.0), "{summary}");
    assert_eq!(summary["totalDirectSales"], json!(440.0));
    assert_eq!(summary["totalDirectCommission"], json!(44.0));
    assert_eq!(summary["totalPendingPayout"], json!(0.0));

    // The seller's mail names the commission paid at the desk and no payout
    let mail = desk
        .mails()
        .await
        .into_iter()
        .find(|(to, _)| to == "seller@test.example");
    assert!(mail.is_some());
    let html = desk
        .app
        .sent
        .lock()
        .unwrap()
        .iter()
        .find(|m| m.to == "seller@test.example")
        .unwrap()
        .html
        .clone();
    assert!(html.contains("an der Kasse bezahlt"), "{html}");
    assert!(!html.contains("Auszahlung</"), "{html}");
}

/// editEvent with `directSale` set, everything else as the event is.
async fn switch_direct_sale(desk: &Desk, on: bool) -> common::Reply {
    let event = desk
        .app
        .query(
            "events.getEvent",
            json!({ "id": desk.event }),
            Some(&desk.team),
        )
        .await
        .body["value"]
        .clone();
    let mut args = json!({ "id": desk.event, "features": { "directSale": on } });
    for key in [
        "title",
        "description",
        "location",
        "startDate",
        "endDate",
        "categories",
        "contactInfo",
        "commission",
        "services",
        "visibility",
    ] {
        args[key] = event[key].clone();
    }
    desk.app
        .mutation("events.editEvent", args, Some(&desk.team))
        .await
}

async fn is_direct(db: &PgPool, product: Uuid) -> bool {
    scalar!(
        db,
        "SELECT direct_sale FROM purchases WHERE product_id = $1",
        product
    )
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_offline_sale_is_booked_the_way_the_desk_sold_it(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (normal, normal_relation) = desk.item("Ski", 50.0).await;
    let (direct, direct_relation) = desk.item("Rad", 200.0).await;
    let (older, older_relation) = desk.item("Roller", 30.0).await;
    // The desk took 50 € into the till offline; before the queue is booked the organizer
    // switches to direct sale, which is possible while nothing is sold
    switch_direct_sale(&desk, true).await.ok();

    let mut as_normal = offline_sale(Uuid::new_v4(), &[(normal_relation, normal, 50.0)]);
    as_normal["directSale"] = json!(false);
    let mut as_direct = offline_sale(Uuid::new_v4(), &[(direct_relation, direct, 180.0)]);
    as_direct["directSale"] = json!(true);
    // An older app does not say how it sold: as the event says
    let unsaid = offline_sale(Uuid::new_v4(), &[(older_relation, older, 30.0)]);
    desk.sync(json!([as_normal, as_direct, unsaid])).await.ok();

    // The seller is still owed the 45 € that are in the till
    assert_eq!(
        desk.purchase(normal).await,
        Some((50.0, 5.0, 45.0, Some("list".into()), None))
    );
    assert!(!is_direct(&db, normal).await);
    assert_eq!(
        desk.purchase(direct).await,
        Some((180.0, 18.0, 0.0, Some("list".into()), None))
    );
    assert!(is_direct(&db, direct).await);
    assert!(is_direct(&db, older).await);

    let summary = desk
        .app
        .query(
            "events.getEventFinancialSummary",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await
        .body["value"]
        .clone();
    // 50 € + the commissions of the direct sales (18 € + 3 €)
    assert_eq!(summary["cashInHandSoll"], json!(71.0), "{summary}");
    assert_eq!(summary["totalPendingPayout"], json!(45.0));
    // One seller with money to settle
    assert_eq!(summary["vendorsTotalCount"], json!(1));

    // With sales booked the way of selling stays
    let back = switch_direct_sale(&desk, false).await;
    assert_eq!(back.body["code"], "event.directSaleLocked", "{}", back.body);
    switch_direct_sale(&desk, true).await.ok();
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn direct_sellers_have_nothing_to_settle(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({ "directSale": true })).await;
    // A label of one cent can be booked at one cent: no minimum price is involved
    let (cheap, cheap_relation) = desk.item("Klingel", 0.01).await;
    let (_, bike_relation) = desk.item("Rad", 250.0).await;
    desk.cart(
        json!([
            { "eventProductId": cheap_relation, "negotiatedPrice": 0.01 },
            { "eventProductId": bike_relation, "negotiatedPrice": 200 },
        ]),
        None,
    )
    .await
    .ok();
    assert_eq!(
        desk.purchase(cheap).await,
        Some((0.01, 0.0, 0.0, Some("negotiated".into()), None))
    );

    let summary = desk
        .app
        .query(
            "events.getEventFinancialSummary",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await
        .body["value"]
        .clone();
    // Nobody waits for a payout, so nobody counts as open
    assert_eq!(summary["vendorsTotalCount"], json!(0), "{summary}");
    assert_eq!(summary["vendorsPaidCount"], json!(0));

    let vendors = desk
        .app
        .query(
            "eventRoles.getVendorsForEvent",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await
        .ok();
    let seller = &vendors.body["value"][0];
    assert_eq!(seller["payout"], json!(0.0), "{seller}");
    // 200.01 € from the buyers, less 20 € commission
    assert_eq!(seller["receivedDirectly"], json!(180.01));
}

async fn vendor_of(desk: &Desk) -> Value {
    let vendors = desk
        .app
        .query(
            "eventRoles.getVendorsForEvent",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await
        .ok();
    vendors.body["value"][0].clone()
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_fee_cap_gives_back_what_is_above_it_at_the_payout(db: PgPool) {
    // 10 % commission, 3 € per bike handed in, at most 20 € of fees per seller
    let desk = Desk::new(
        db.clone(),
        json!({ "intakeFee": 3, "maxFeesPerSeller": 20 }),
    )
    .await;
    let (_, ebike) = desk.item("E-Bike", 140.0).await;
    let (_, trekking) = desk.item("Trekkingrad", 90.0).await;
    desk.sell(json!({ "eventProductId": ebike })).await;
    // Each sale keeps its full commission; the cap works on the sum
    let vendor = vendor_of(&desk).await;
    assert_eq!(vendor["commission"], json!(14.0));
    // 14 € + 2 × 3 € is just above the cap
    assert_eq!(vendor["feeCapCredit"], json!(0.0));
    assert_eq!(vendor["payout"], json!(126.0 - 6.0));

    desk.sell(json!({ "eventProductId": trekking })).await;
    // 23 € commission + 6 € intake fee = 29 €: 9 € come back
    let vendor = vendor_of(&desk).await;
    assert_eq!(vendor["feeCapCredit"], json!(9.0), "{vendor}");
    assert_eq!(vendor["payout"], json!(230.0 - 20.0));
    let seller = fixtures::session(&db, desk.seller).await;
    let sales = desk
        .app
        .query("purchases.getMySales", json!({}), Some(&seller))
        .await;
    let totals = &sales.body["value"][0]["totals"];
    assert_eq!(totals["feeCapCredit"], json!(9.0), "{totals}");
    assert_eq!(totals["payout"], json!(210.0));

    // The payout stores the credit; a later change of the cap does not alter it
    let args = json!({ "eventId": desk.event, "vendorUserId": desk.seller });
    desk.app
        .mutation("eventSeller.settleVendor", args.clone(), Some(&desk.team))
        .await
        .ok();
    let stored: (f64, Option<f64>) = row!(
        &db,
        "SELECT payout_amount::float8, fee_cap_credit::float8 FROM event_sellers
         WHERE event_id = $1 AND user_id = $2",
        desk.event,
        desk.seller
    );
    assert_eq!(stored, (210.0, Some(9.0)));
    exec!(
        &db,
        "UPDATE events SET features = '{\"intakeFee\": 3, \"maxFeesPerSeller\": 10}' WHERE id = $1",
        desk.event
    );
    assert_eq!(vendor_of(&desk).await["payout"], json!(210.0));
    let summary = desk
        .app
        .query(
            "events.getEventFinancialSummary",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await
        .body["value"]
        .clone();
    assert_eq!(summary["totalFeeCapCredits"], json!(9.0), "{summary}");
    assert_eq!(summary["totalPaidOut"], json!(210.0));
    // 230 € taken, 210 € paid out: the bazaar keeps exactly the cap
    assert_eq!(summary["cashInHandSoll"], json!(20.0));

    // Taking the payout back clears it; the new cap counts from then on
    desk.app
        .mutation(
            "eventSeller.unmarkVendorPayoutReceived",
            args,
            Some(&desk.team),
        )
        .await
        .ok();
    let vendor = vendor_of(&desk).await;
    assert_eq!(vendor["feeCapCredit"], json!(19.0), "{vendor}");
    assert_eq!(vendor["payout"], json!(220.0));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_direct_sale_takes_commission_only_up_to_the_cap(db: PgPool) {
    let desk = Desk::new(
        db.clone(),
        json!({ "directSale": true, "maxFeesPerSeller": 20, "intakeFee": 2 }),
    )
    .await;
    let (ebike, ebike_relation) = desk.item("E-Bike", 140.0).await;
    let (trekking, trekking_relation) = desk.item("Trekkingrad", 90.0).await;
    let (city, city_relation) = desk.item("Stadtrad", 50.0).await;
    let left = |product: Uuid| {
        let app = &desk.app;
        let team = desk.team.clone();
        async move {
            app.query(
                "purchases.getCheckoutItem",
                json!({ "eventId": desk.event, "productId": product }),
                Some(&team),
            )
            .await
            .body["value"]["feeCapLeft"]
                .clone()
        }
    };
    assert_eq!(left(ebike).await, json!(20.0));

    let reply = desk
        .cart(
            json!([{ "eventProductId": ebike_relation }, { "eventProductId": trekking_relation }]),
            None,
        )
        .await
        .ok();
    // 14 € for the first bike, the rest of the cap (6 € instead of 9 €) for the second
    assert_eq!(reply.body["value"]["taken"], json!(20.0));
    assert_eq!(desk.purchase(ebike).await.unwrap().1, 14.0);
    assert_eq!(desk.purchase(trekking).await.unwrap().1, 6.0);
    assert_eq!(left(city).await, json!(0.0));
    // The cap is reached: no more commission
    desk.sell(json!({ "eventProductId": city_relation })).await;
    assert_eq!(desk.purchase(city).await.unwrap().1, 0.0);

    // The intake fee is above the cap as well: the seller owes nothing at the end
    let vendor = vendor_of(&desk).await;
    assert_eq!(vendor["commission"], json!(20.0));
    assert_eq!(vendor["feeCapCredit"], json!(6.0), "{vendor}");
    assert_eq!(vendor["payout"], json!(0.0));

    // Undone, its commission goes back; the room under the cap goes to the other sales,
    // which owe their full commission again
    exec!(
        &db,
        "INSERT INTO feature_flags (key, value) VALUES ('allow_undo_inventory_actions', true)",
    );
    desk.app
        .mutation(
            "purchases.undoSale",
            json!({ "eventProductId": ebike_relation }),
            Some(&desk.team),
        )
        .await
        .ok();
    // 9 € for the trekking bike, 5 € for the city bike: 6 € of the cap are left
    assert_eq!(desk.purchase(trekking).await.unwrap().1, 9.0);
    assert_eq!(desk.purchase(city).await.unwrap().1, 5.0);
    assert_eq!(left(ebike).await, json!(6.0));
    let vendor = vendor_of(&desk).await;
    assert_eq!(vendor["commission"], json!(14.0));
    // 14 € commission + 6 € intake fee are the cap; the desk took 6 €, the seller pays
    // the other 8 € of commission and the intake fee at the settlement
    assert_eq!(vendor["feeCapCredit"], json!(0.0));
    assert_eq!(vendor["payout"], json!(-14.0), "{vendor}");
    assert_eq!(vendor["receivedDirectly"], json!(140.0 - 6.0));
    let summary = desk
        .app
        .query(
            "events.getEventFinancialSummary",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await
        .body["value"]
        .clone();
    // Only what the desk really took is in the till
    assert_eq!(summary["cashInHandSoll"], json!(6.0), "{summary}");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_sale_costs_at_least_the_least_commission(db: PgPool) {
    // 10 %, at least 0.50 € per sold item (#362)
    let desk = Desk::new(db.clone(), json!({ "minCommission": 0.5 })).await;
    for (title, price, commission) in [
        ("Würfel", 0.3, 0.3),
        ("Kartenspiel", 1.0, 0.5),
        ("Brettspiel", 5.0, 0.5),
        ("Spielesammlung", 20.0, 2.0),
    ] {
        let (product, relation) = desk.item(title, price).await;
        desk.sell(json!({ "eventProductId": relation })).await;
        assert_eq!(
            desk.purchase(product).await.unwrap().1,
            commission,
            "{title}"
        );
    }
    let vendor = vendor_of(&desk).await;
    assert_eq!(vendor["commission"], json!(3.3), "{vendor}");
    assert_eq!(vendor["minCommission"], json!(0.5));
    assert_eq!(vendor["payout"], json!(23.0));

    // Receipts name the least commission instead of a percentage worked out from it
    let seller = fixtures::session(&db, desk.seller).await;
    let sales = || async {
        desk.app
            .query("purchases.getMySales", json!({}), Some(&seller))
            .await
            .body["value"][0]
            .clone()
    };
    let group = sales().await;
    let applied = |title: &str| {
        let items = group["items"].as_array().unwrap();
        let item = items.iter().find(|item| item["title"] == title).unwrap();
        item["sale"]["minCommissionApplied"].clone()
    };
    assert_eq!(applied("Kartenspiel"), json!(true), "{group}");
    assert_eq!(applied("Brettspiel"), json!(false));
    assert_eq!(group["event"]["minCommission"], json!(0.5));

    // Paid out: what it was settled with stays
    desk.app
        .mutation(
            "eventSeller.settleVendor",
            json!({ "eventId": desk.event, "vendorUserId": desk.seller }),
            Some(&desk.team),
        )
        .await
        .ok();
    exec!(
        &db,
        "UPDATE events SET features = '{}' WHERE id = $1",
        desk.event
    );
    assert_eq!(vendor_of(&desk).await["minCommission"], json!(0.5));
    assert_eq!(sales().await["event"]["minCommission"], json!(0.5));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_direct_sale_takes_the_least_commission_up_to_the_cap(db: PgPool) {
    let desk = Desk::new(
        db.clone(),
        json!({ "directSale": true, "minCommission": 5, "maxFeesPerSeller": 8 }),
    )
    .await;
    let (first, first_relation) = desk.item("Laufrad", 20.0).await;
    let (second, second_relation) = desk.item("Roller", 30.0).await;
    let item = desk
        .app
        .query(
            "purchases.getCheckoutItem",
            json!({ "eventId": desk.event, "productId": first }),
            Some(&desk.team),
        )
        .await;
    assert_eq!(item.body["value"]["minCommission"], json!(5.0));
    let reply = desk
        .cart(
            json!([{ "eventProductId": first_relation }, { "eventProductId": second_relation }]),
            None,
        )
        .await
        .ok();
    // 5 € instead of 2 €, then the rest of the cap
    assert_eq!(reply.body["value"]["taken"], json!(8.0));
    assert_eq!(desk.purchase(first).await.unwrap().1, 5.0);
    assert_eq!(desk.purchase(second).await.unwrap().1, 3.0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn proofs_are_scoped_to_the_purchase_and_consent(db: PgPool) {
    let desk = Desk::new(
        db.clone(),
        json!({"directSale":true,"purchaseProofs":{"mode":"suggest","contact":true}}),
    )
    .await;
    let (bike, ep) = desk.item("Rad", 800.).await;
    let (_, bell) = desk.item("Klingel", 3.).await;
    let args = json!({"deskSaleId":Uuid::new_v4(),"buyerEmail":"receipt@example.com","items":[{"eventProductId":ep},{"eventProductId":bell}],"proofs":[{"productId":bike,"coding":"EIN-123"}]});
    let result = desk
        .app
        .mutation("purchases.sellProducts", args.clone(), Some(&desk.team))
        .await;
    let result = result.ok();
    let token = &result.body["value"]["proofToken"];
    assert!(token.is_string(), "{:?}", result.body);
    let recover = json!({"eventId":desk.event,"deskSaleId":args["deskSaleId"]});
    let recovered = desk
        .app
        .mutation("purchases.deskProofToken", recover, Some(&desk.team))
        .await
        .ok();
    assert_eq!(&recovered.body["value"], token);
    let again = desk
        .app
        .mutation("purchases.sellProducts", args, Some(&desk.team))
        .await;
    assert_eq!(&again.body["value"]["proofToken"], token);
    desk.mails().await;
    assert!(desk.app.sent.lock().unwrap().iter().any(|m| {
        m.to == "receipt@example.com"
            && m.html
                .contains(&format!("/proof#{}", token.as_str().unwrap()))
    }));
    let open = json!({"token":token});
    let view = desk
        .app
        .mutation("purchases.openProofs", open.clone(), None)
        .await;
    let view = view.ok();
    assert_eq!(view.body["value"].as_array().unwrap().len(), 1);
    let proof = &view.body["value"][0];
    assert_eq!(proof["seller"], "Seller");
    assert_eq!(proof["price"], 800.);
    assert_eq!(proof["coding"], "EIN-123");
    assert!(!proof.to_string().contains("@"));
    let own = json!({"purchaseId":proof["id"]});
    let seller = fixtures::session(&db, desk.seller).await;
    let other = desk
        .app
        .mutation("purchases.openProofs", own.clone(), Some(&desk.team))
        .await;
    assert_eq!(other.body["value"], json!([]));
    let mut share = json!({"token":token,"purchaseId":proof["id"],"consent":true,"name":"Ada","email":"ada@example.com"});
    for expected in [true, false] {
        let result = desk
            .app
            .mutation("purchases.shareContact", share.clone(), None)
            .await;
        assert_eq!(result.body["value"], expected, "{:?}", result.body);
    }
    let seller_view = desk
        .app
        .mutation("purchases.openProofs", own.clone(), Some(&seller))
        .await;
    assert_eq!(
        seller_view.body["value"][0]["buyer"]["email"],
        "ada@example.com"
    );
    let buyer = desk
        .app
        .mutation("purchases.openProofs", open.clone(), None)
        .await;
    assert!(!buyer.body.to_string().contains("ada@"));
    share["consent"] = json!(false);
    desk.app
        .mutation("purchases.shareContact", share, None)
        .await
        .ok();
    let after = desk
        .app
        .mutation("purchases.openProofs", own, Some(&seller))
        .await;
    assert!(after.body["value"][0]["buyer"].is_null());
    exec!(&db, "DELETE FROM purchases WHERE product_id=$1", bike);
    assert_eq!(
        desk.app
            .mutation("purchases.openProofs", open, None)
            .await
            .body["value"],
        json!([])
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn offline_proof_uses_payment_time_and_expires(db: PgPool) {
    let desk = Desk::new(
        db.clone(),
        json!({"purchaseProofs":{"mode":"all","contact":false,"address":true}}),
    )
    .await;
    let (product, ep) = desk.item("Rad", 75.).await;
    fixtures::event_seller(&db, desk.event, desk.seller, 1, false).await;
    exec!(
        &db,
        "UPDATE users SET street='Weg 1' WHERE id=$1",
        desk.seller
    );
    let sale_id = Uuid::new_v4();
    let recover = json!({"eventId":desk.event,"deskSaleId":sale_id});
    let mut sale = offline_sale(sale_id, &[(ep, product, 75.)]);
    sale["buyerEmail"] = json!("buyer@example.com");
    desk.sync(json!([sale])).await.ok();
    let (id, token, doc): (Uuid, Uuid, Value) = row!(
        &db,
        "SELECT purchase_id,access_token,document FROM purchase_proofs"
    );
    assert_eq!(doc["soldAt"], 1_700_000_000_000_i64);
    assert_eq!(doc["address"], "Weg 1");
    let recovered = desk
        .app
        .mutation(
            "purchases.deskProofToken",
            recover.clone(),
            Some(&desk.team),
        )
        .await
        .ok();
    assert_eq!(recovered.body["value"], json!(token));
    let other = fixtures::user(&db, "Other").await;
    fixtures::role(&db, desk.event, other, "organizer").await;
    let session = fixtures::session(&db, other).await;
    let hidden = desk
        .app
        .mutation("purchases.deskProofToken", recover.clone(), Some(&session))
        .await
        .ok();
    assert!(hidden.body["value"].is_null());
    let refused=desk.app.mutation("purchases.shareContact",json!({"token":token,"purchaseId":id,"consent":true,"email":"buyer@example.com","name":"Buyer"}),None).await.ok();
    assert_eq!(refused.body["value"], false);
    exec!(&db, "UPDATE purchase_proofs SET expires_at=now()");
    let expired = desk
        .app
        .mutation("purchases.deskProofToken", recover, Some(&desk.team))
        .await
        .ok();
    assert!(expired.body["value"].is_null());
    let view = desk
        .app
        .mutation("purchases.openProofs", json!({"token":token}), None)
        .await
        .ok();
    assert_eq!(view.body["value"], json!([]));
}
