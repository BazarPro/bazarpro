//! Unsold items as a donation (#423): released by the seller per item and bazaar, confirmed
//! by the team when sorting back, apart from returns and sales.

use crate::common;

use axum::http::StatusCode;
use bazarpro_backend::jobs;
use common::Reply;
use common::desk::Desk;
use common::fixtures::{self, EventSpec};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

async fn desk(db: PgPool) -> Desk {
    Desk::new(
        db,
        json!({ "donations": true, "donationPurpose": "Kleiderkammer" }),
    )
    .await
}

async fn end(desk: &Desk) {
    exec!(
        &desk.db,
        "UPDATE events SET start_date = now() - interval '7 hours',
           end_date = now() - interval '2 hours' WHERE id = $1",
        desk.event
    );
}

async fn run_cron(desk: &Desk) {
    let mut conn = desk.db.acquire().await.unwrap();
    jobs::enqueue(&mut conn, "retention.run", &json!({}), chrono::Utc::now())
        .await
        .unwrap();
    desk.app.run_jobs().await;
}

async fn status(desk: &Desk, relation: Uuid) -> String {
    scalar!(
        &desk.db,
        "SELECT status::text FROM event_products WHERE id = $1",
        relation
    )
}

async fn release(desk: &Desk, products: &[Uuid], released: bool, session: &str) -> Reply {
    desk.app
        .mutation(
            "donations.setReleased",
            json!({ "eventId": desk.event, "productIds": products, "released": released }),
            Some(session),
        )
        .await
}

async fn confirm(desk: &Desk, products: &[Uuid], session: &str) -> Reply {
    desk.app
        .mutation(
            "donations.confirm",
            json!({ "eventId": desk.event, "productIds": products }),
            Some(session),
        )
        .await
}

async fn my_items(desk: &Desk, session: &str) -> Value {
    desk.app
        .query(
            "donations.getMyItems",
            json!({ "eventId": desk.event }),
            Some(session),
        )
        .await
        .ok()
        .body["value"]
        .clone()
}

/// The item as the team's list has it.
async fn managed(desk: &Desk, product: Uuid) -> Value {
    let reply = desk
        .app
        .query(
            "eventProducts.getProductsForEventManagement",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await
        .ok();
    let items = reply.body["value"].as_array().unwrap().clone();
    items
        .into_iter()
        .find(|item| item["_id"] == json!(product))
        .unwrap()
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn only_released_items_taken_in_and_unsold_are_donated(db: PgPool) {
    let desk = desk(db.clone()).await;
    let seller = fixtures::session(&db, desk.seller).await;
    let (coat, coat_rel) = desk.item("Mantel", 20.0).await;
    let (bike, bike_rel) = desk.item("Rad", 80.0).await;
    let (ski, ski_rel) = desk.item("Ski", 50.0).await;
    let announced = fixtures::product(&db, desk.seller, "Helm", 10.0).await;
    let announced_rel = fixtures::event_product(&db, desk.event, announced, "announced").await;

    // Only the seller chooses, not another one and not the team for them
    let stranger = fixtures::user(&db, "Fremd").await;
    let stranger = fixtures::session(&db, stranger).await;
    for session in [&stranger, &desk.team] {
        let reply = release(&desk, &[coat], true, session).await;
        assert_eq!(reply.status, StatusCode::FORBIDDEN, "{}", reply.body);
    }
    // Several at once; a second time changes nothing
    let reply = release(&desk, &[coat, ski, announced], true, &seller).await;
    assert_eq!(reply.ok().body["value"]["updatedCount"], 3);
    let reply = release(&desk, &[coat], true, &seller).await;
    assert_eq!(reply.ok().body["value"]["updatedCount"], 0);
    let released: Vec<bool> = my_items(&desk, &seller)
        .await
        .as_array()
        .unwrap()
        .iter()
        .map(|item| item["released"].as_bool().unwrap())
        .collect();
    assert_eq!(released.iter().filter(|r| **r).count(), 3);
    assert_eq!(managed(&desk, coat).await["donationReleased"], true);
    assert!(managed(&desk, bike).await["donationReleased"].is_null());

    desk.sell(json!({ "eventProductId": ski_rel })).await.ok();
    // Not released, sold, never handed in: each stops the call, nothing of it stays
    for (product, code) in [
        (bike, "donation.notReleased"),
        (ski, "product.alreadySold"),
        (announced, "donation.notAccepted"),
    ] {
        let reply = confirm(&desk, &[coat, product], &desk.team).await;
        assert_eq!(reply.body["code"], code, "{}", reply.body);
    }
    assert_eq!(status(&desk, coat_rel).await, "available");
    let reply = confirm(&desk, &[coat], &seller).await;
    assert_eq!(reply.status, StatusCode::FORBIDDEN);

    // The current state counts: taken back a moment before, it goes back
    release(&desk, &[coat], false, &seller).await.ok();
    let reply = confirm(&desk, &[coat], &desk.team).await;
    assert_eq!(reply.body["code"], "donation.notReleased");
    release(&desk, &[coat], true, &seller).await.ok();
    let reply = confirm(&desk, &[coat], &desk.team).await;
    assert_eq!(reply.ok().body["value"]["donatedCount"], 1);
    assert_eq!(status(&desk, coat_rel).await, "donated");
    assert_eq!(status(&desk, bike_rel).await, "available");
    assert_eq!(status(&desk, announced_rel).await, "announced");
    // Another desk confirms the same item: nothing twice
    let reply = confirm(&desk, &[coat], &desk.team).await;
    assert_eq!(reply.ok().body["value"]["donatedCount"], 0);

    // Decided: neither the seller nor another way moves it
    let reply = release(&desk, &[coat], false, &seller).await;
    assert_eq!(reply.body["code"], "donation.decided");
    let reply = desk.sell(json!({ "eventProductId": coat_rel })).await;
    assert_ne!(reply.status, StatusCode::OK);
    for to in ["available", "returned"] {
        let reply = desk
            .app
            .mutation(
                "eventProducts.updateProductStatus",
                json!({ "eventProductId": coat_rel, "status": to }),
                Some(&desk.team),
            )
            .await;
        assert_eq!(reply.body["code"], "donation.donated", "{}", reply.body);
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn without_the_switch_nothing_is_released_or_donated(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let seller = fixtures::session(&db, desk.seller).await;
    let (coat, coat_rel) = desk.item("Mantel", 20.0).await;
    let reply = release(&desk, &[coat], true, &seller).await;
    assert_eq!(reply.body["code"], "donation.off");
    // Switched off after a release: it no longer counts
    exec!(
        &db,
        "UPDATE event_products SET donation_released_at = now() WHERE id = $1",
        coat_rel
    );
    let reply = confirm(&desk, &[coat], &desk.team).await;
    assert_eq!(reply.body["code"], "donation.off");
    assert!(managed(&desk, coat).await["donationReleased"].is_null());
    assert_eq!(my_items(&desk, &seller).await[0]["released"], false);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn returning_everything_leaves_the_donations_to_a_person(db: PgPool) {
    let desk = desk(db.clone()).await;
    let seller = fixtures::session(&db, desk.seller).await;
    let (coat, coat_rel) = desk.item("Mantel", 20.0).await;
    let (bike, bike_rel) = desk.item("Rad", 80.0).await;
    release(&desk, &[coat], true, &seller).await.ok();
    end(&desk).await;

    let reply = desk
        .app
        .mutation(
            "eventProducts.returnLeftovers",
            json!({ "eventId": desk.event, "productIds": [coat, bike] }),
            Some(&desk.team),
        )
        .await
        .ok();
    assert_eq!(reply.body["value"]["returnedCount"], 1);
    assert_eq!(status(&desk, coat_rel).await, "available");
    assert_eq!(status(&desk, bike_rel).await, "returned");
    // Nobody has to pick a donation up
    let pickup = async || {
        let reply = desk
            .app
            .query(
                "broadcasts.getBroadcastPreview",
                json!({ "eventId": desk.event, "audience": "pickup" }),
                Some(&desk.team),
            )
            .await;
        reply.ok().body["value"]["recipients"].clone()
    };
    assert_eq!(pickup().await, 0);

    // The cron closes the bazaar; what nobody decided can still be confirmed, also with the
    // seller settled: no money hangs on it
    run_cron(&desk).await;
    assert_eq!(status(&desk, coat_rel).await, "returned");
    assert_eq!(pickup().await, 0);
    let paid: bool = scalar!(
        &db,
        "SELECT payout_received FROM event_sellers WHERE event_id = $1 AND user_id = $2",
        desk.event,
        desk.seller
    );
    assert!(paid);
    let reply = confirm(&desk, &[coat], &desk.team).await;
    assert_eq!(reply.ok().body["value"]["donatedCount"], 1);
    // The bike went back by hand: whatever the seller says now, it is not here
    let reply = confirm(&desk, &[bike], &desk.team).await;
    assert_eq!(reply.body["code"], "donation.handedBack");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn donated_items_cost_the_intake_fee_and_nothing_else(db: PgPool) {
    let desk = Desk::new(
        db.clone(),
        json!({ "donations": true, "donationPurpose": "Tafel", "intakeFee": 1 }),
    )
    .await;
    let seller = fixtures::session(&db, desk.seller).await;
    let (coat, coat_rel) = desk.item("Mantel", 20.0).await;
    let (_, bike_rel) = desk.item("Rad", 80.0).await;
    let (sold, sold_rel) = desk.item("Ski", 50.0).await;
    desk.sell(json!({ "eventProductId": sold_rel })).await.ok();
    release(&desk, &[coat], true, &seller).await.ok();

    let settle = async |donated: &[Uuid]| {
        desk.app
            .mutation(
                "eventSeller.settleVendor",
                json!({ "eventId": desk.event, "vendorUserId": desk.seller,
                        "donatedProductIds": donated }),
                Some(&desk.team),
            )
            .await
    };
    // One the seller did not release: nothing is settled
    let reply = settle(&[sold]).await;
    assert_eq!(reply.body["code"], "product.alreadySold");
    let reply = settle(&[coat]).await.ok();
    assert_eq!(reply.body["value"]["returned"], 1);
    assert_eq!(status(&desk, coat_rel).await, "donated");
    assert_eq!(status(&desk, bike_rel).await, "returned");
    let (payout, items): (f64, i32) = row!(
        &db,
        "SELECT payout_amount::float8, intake_fee_items FROM event_sellers
         WHERE event_id = $1 AND user_id = $2",
        desk.event,
        desk.seller
    );
    // 50 € less 10 % and 3 × 1 €
    assert_eq!((payout, items), (42.0, 3));
    let sales: i64 = scalar!(&db, "SELECT count(*) FROM purchases");
    assert_eq!(sales, 1);

    // Taking the settlement back can put both back on sale; the release stays
    let reply = desk
        .app
        .mutation(
            "eventSeller.unmarkVendorPayoutReceived",
            json!({ "eventId": desk.event, "vendorUserId": desk.seller, "restoreItems": true }),
            Some(&desk.team),
        )
        .await
        .ok();
    assert_eq!(reply.body["value"]["restored"], 2);
    assert_eq!(status(&desk, coat_rel).await, "available");
    assert_eq!(managed(&desk, coat).await["donationReleased"], true);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_release_is_for_one_bazaar_and_a_donated_item_is_gone(db: PgPool) {
    let desk = desk(db.clone()).await;
    let seller = fixtures::session(&db, desk.seller).await;
    let organizer: Uuid = scalar!(
        &db,
        "SELECT organizer_id FROM events WHERE id = $1",
        desk.event
    );
    let next = fixtures::event(
        &db,
        EventSpec {
            start_hours: 240,
            end_hours: 245,
            features: json!({ "donations": true, "donationPurpose": "Tafel" }),
            ..EventSpec::new("Nächster", organizer)
        },
    )
    .await;
    fixtures::role(&db, next, desk.seller, "seller").await;
    let (coat, coat_rel) = desk.item("Mantel", 20.0).await;
    let (hat, _) = desk.item("Hut", 5.0).await;
    release(&desk, &[coat, hat], true, &seller).await.ok();
    exec!(
        &db,
        "INSERT INTO feature_flags (key, value) VALUES ('allow_undo_inventory_actions', true)"
    );

    let announce = async |product: Uuid| {
        desk.app
            .mutation(
                "eventProducts.addProductToEvent",
                json!({ "eventId": next, "productId": product, "status": "announced" }),
                Some(&seller),
            )
            .await
    };
    exec!(&db, "UPDATE products SET ready_for_sale = true");
    exec!(
        &db,
        "UPDATE events SET features = features || '{\"photosOptional\": true}'"
    );
    announce(coat).await.ok();
    let there: Option<bool> = scalar!(
        &db,
        "SELECT donation_released_at IS NOT NULL FROM event_products WHERE event_id = $1",
        next
    );
    assert_eq!(there, Some(false));

    confirm(&desk, &[coat], &desk.team).await.ok();
    let elsewhere: i64 = scalar!(
        &db,
        "SELECT count(*) FROM event_products WHERE event_id = $1",
        next
    );
    assert_eq!(elsewhere, 0);
    let reply = announce(coat).await;
    assert_eq!(reply.body["code"], "donation.gone", "{}", reply.body);
    let mine = desk
        .app
        .query("products.getMyProducts", json!({}), Some(&seller))
        .await
        .ok();
    let mine = mine.body["value"].as_array().unwrap().clone();
    let item = |id: Uuid| mine.iter().find(|p| p["_id"] == json!(id)).unwrap().clone();
    assert_eq!(item(coat)["donated"], true);
    assert_eq!(item(coat)["isLocked"], true);
    assert_eq!(item(coat)["donationEvents"], json!([]));
    assert_eq!(item(hat)["donationEvents"], json!([desk.event]));

    // By mistake: back at the bazaar, still released
    desk.app
        .mutation(
            "donations.undo",
            json!({ "eventProductId": coat_rel }),
            Some(&desk.team),
        )
        .await
        .ok();
    assert_eq!(status(&desk, coat_rel).await, "available");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_label_shows_the_choice_and_goes_out_of_date_with_it(db: PgPool) {
    let desk = desk(db.clone()).await;
    let seller = fixtures::session(&db, desk.seller).await;
    let coat = fixtures::product(&db, desk.seller, "Mantel", 20.0).await;
    let relation = fixtures::event_product(&db, desk.event, coat, "announced").await;
    let args = json!({ "productIds": [coat], "eventId": desk.event });
    let mark = async || {
        let reply = desk
            .app
            .query("labels.getLabelData", args.clone(), Some(&seller))
            .await
            .ok();
        reply.body["value"]["labels"][0]["donation"].clone()
    };
    let print = async || {
        desk.app
            .mutation("labels.markPrinted", args.clone(), Some(&seller))
            .await
            .ok();
    };
    let printed = async || -> bool {
        scalar!(
            &db,
            "SELECT label_printed_at IS NOT NULL FROM products WHERE id = $1",
            coat
        )
    };

    // Never printed: there is nothing to print again, whatever is chosen
    let reprint = async || my_items(&desk, &seller).await[0]["reprint"].clone();
    assert_eq!(reprint().await, false);
    release(&desk, &[coat], true, &seller).await.ok();
    assert_eq!(reprint().await, false);
    release(&desk, &[coat], false, &seller).await.ok();

    print().await;
    assert_eq!(reprint().await, false);
    assert!(mark().await.is_null());
    release(&desk, &[coat], true, &seller).await.ok();
    assert!(!printed().await);
    assert_eq!(reprint().await, true);
    assert_eq!(managed(&desk, coat).await["donationLabelOutdated"], true);
    assert_eq!(mark().await, true);
    print().await;
    assert!(managed(&desk, coat).await["donationLabelOutdated"].is_null());

    // Handed in: the label hangs on the item, the team sees that it no longer fits
    exec!(
        &db,
        "UPDATE event_products SET status = 'available' WHERE id = $1",
        relation
    );
    release(&desk, &[coat], false, &seller).await.ok();
    assert!(printed().await);
    assert_eq!(managed(&desk, coat).await["donationLabelOutdated"], true);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_switch_needs_a_purpose_and_older_apps_keep_it(db: PgPool) {
    let desk = desk(db.clone()).await;
    let args = crate::events::edit_args(&desk.app, &desk.team, desk.event).await;
    let save = async |features: Value| {
        let mut args = args.clone();
        args["features"] = features;
        desk.app
            .mutation("events.editEvent", args, Some(&desk.team))
            .await
    };
    let reply = save(json!({ "donations": true, "donationPurpose": "  " })).await;
    assert_eq!(
        reply.body["code"], "donation.purposeMissing",
        "{}",
        reply.body
    );
    save(json!({})).await.ok();
    let stored =
        async || -> Value { scalar!(&db, "SELECT features FROM events WHERE id = $1", desk.event) };
    assert_eq!(stored().await["donations"], true);
    assert_eq!(stored().await["donationPurpose"], "Kleiderkammer");
    // Switched off, the purpose waits for the next time
    save(json!({ "donations": false })).await.ok();
    assert_eq!(stored().await["donations"], false);
    assert_eq!(stored().await["donationPurpose"], "Kleiderkammer");
}

/// A seller entered on site has no account: the intake writes down what they chose.
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_intake_releases_for_a_seller_without_an_account(db: PgPool) {
    let desk = desk(db.clone()).await;
    let (coat, _) = desk.item("Mantel", 20.0).await;
    exec!(
        &db,
        "UPDATE users SET managed_by_event_id = $1, email = NULL WHERE id = $2",
        desk.event,
        desk.seller
    );
    let helper = fixtures::user(&db, "Hilfe").await;
    fixtures::role(&db, desk.event, helper, "coorganizer").await;
    exec!(
        &db,
        "UPDATE event_roles SET permissions = '{sale}' WHERE user_id = $1",
        helper
    );
    let helper = fixtures::session(&db, helper).await;
    let reply = release(&desk, &[coat], true, &helper).await;
    assert_eq!(reply.status, StatusCode::FORBIDDEN, "{}", reply.body);
    release(&desk, &[coat], true, &desk.team).await.ok();
    assert_eq!(managed(&desk, coat).await["donationReleased"], true);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn after_the_settlement_donated_items_and_passes_are_gone(db: PgPool) {
    let desk = desk(db.clone()).await;
    fixtures::event_seller(&db, desk.event, desk.seller, 17, false).await;
    let seller = fixtures::session(&db, desk.seller).await;
    let (coat, _) = desk.item("Mantel", 20.0).await;
    let (bike, _) = desk.item("Rad", 80.0).await;
    release(&desk, &[coat], true, &seller).await.ok();
    let args = json!({ "eventId": desk.event });
    desk.app
        .mutation("pickupPasses.create", args, Some(&seller))
        .await
        .ok();
    end(&desk).await;
    confirm(&desk, &[coat], &desk.team).await.ok();

    // Until then both are in the seller's own data
    let reply = desk
        .app
        .query("users.getExportData", json!({}), Some(&seller))
        .await
        .ok();
    let export = &reply.body["value"];
    assert_eq!(export["donations"][0]["product"], "Mantel", "{export}");
    assert!(export["donations"][0]["donatedAt"].is_number());
    assert_eq!(export["pickupPasses"][0]["event"], "Basar");

    exec!(
        &db,
        "UPDATE events SET start_date = now() - interval '101 days',
           end_date = now() - interval '100 days' WHERE id = $1",
        desk.event
    );
    run_cron(&desk).await;
    let left: Vec<Uuid> = sqlx::query_scalar("SELECT id FROM products")
        .fetch_all(&db)
        .await
        .unwrap();
    assert_eq!(left, [bike], "the unsold item stays with its seller");
    let passes: i64 = scalar!(&db, "SELECT count(*) FROM pickup_passes");
    assert_eq!(passes, 0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn what_the_seller_leaves_at_the_settlement_is_donated(db: PgPool) {
    let desk = desk(db.clone()).await;
    let (_, coat_rel) = desk.item("Mantel", 20.0).await;
    let (bike, bike_rel) = desk.item("Rad", 80.0).await;
    end(&desk).await;

    let vendors = async || {
        let reply = desk
            .app
            .query(
                "eventRoles.getVendorsForEvent",
                json!({ "eventId": desk.event }),
                Some(&desk.team),
            )
            .await
            .ok();
        let rows = reply.body["value"].as_array().unwrap().clone();
        rows.into_iter()
            .find(|row| row["_id"] == json!(desk.seller))
            .unwrap()
    };
    let before = vendors().await;
    assert_eq!(before["itemsAccepted"], 2);
    assert!(before["settledAt"].is_null());

    // Nobody released the bike before: said at the table
    let settle = json!({
        "eventId": desk.event,
        "vendorUserId": desk.seller,
        "leftProductIds": [bike],
    });
    let reply = desk
        .app
        .mutation("eventSeller.settleVendor", settle, Some(&desk.team))
        .await;
    assert_eq!(reply.ok().body["value"]["returned"], 1);
    assert_eq!(status(&desk, bike_rel).await, "donated");
    assert_eq!(status(&desk, coat_rel).await, "returned");
    assert!(vendors().await["settledAt"].is_number());
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn nothing_is_left_where_the_bazaar_takes_no_donations(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (bike, bike_rel) = desk.item("Rad", 80.0).await;
    end(&desk).await;
    let settle = json!({
        "eventId": desk.event,
        "vendorUserId": desk.seller,
        "leftProductIds": [bike],
    });
    let reply = desk
        .app
        .mutation("eventSeller.settleVendor", settle, Some(&desk.team))
        .await;
    assert_ne!(reply.status, StatusCode::OK, "{}", reply.body);
    // Neither half of it stays
    assert_eq!(status(&desk, bike_rel).await, "available");
}
