//! Items left over at the end of a bazaar (#305): the team returns them at once, or the
//! nightly cron does the night after the bazaar and settles sellers without money.

use crate::common;

use axum::http::StatusCode;
use bazarpro_backend::jobs;
use common::Reply;
use common::desk::Desk;
use common::fixtures;
use serde_json::json;
use sqlx::PgPool;
use uuid::Uuid;

/// Ends the bazaar `ago` (an interval) before now.
async fn end(desk: &Desk, ago: &str) {
    exec!(
        &desk.db,
        sqlx::AssertSqlSafe(format!(
            "UPDATE events SET start_date = now() - interval '{ago}' - interval '5 hours',
           end_date = now() - interval '{ago}' WHERE id = $1"
        )),
        desk.event
    );
}

/// Runs the nightly cron and what it schedules.
async fn run_cron(desk: &Desk) {
    let mut conn = desk.db.acquire().await.unwrap();
    jobs::enqueue(&mut conn, "retention.run", &json!({}), chrono::Utc::now())
        .await
        .unwrap();
    desk.app.run_jobs().await;
}

async fn status(desk: &Desk, relation: Uuid) -> (String, bool) {
    row!(
        &desk.db,
        "SELECT status::text, auto_returned_at IS NOT NULL FROM event_products WHERE id = $1",
        relation
    )
}

async fn settled(desk: &Desk, seller: Uuid) -> Option<(bool, f64)> {
    sqlx::query_as(
        "SELECT payout_received, payout_amount::float8 FROM event_sellers
         WHERE event_id = $1 AND user_id = $2",
    )
    .bind(desk.event)
    .bind(seller)
    .fetch_optional(&desk.db)
    .await
    .unwrap()
}

async fn return_leftovers(desk: &Desk, products: &[Uuid], session: &str) -> Reply {
    desk.app
        .mutation(
            "eventProducts.returnLeftovers",
            json!({ "eventId": desk.event, "productIds": products }),
            Some(session),
        )
        .await
}

/// A second seller of the bazaar.
async fn seller(desk: &Desk, name: &str) -> Uuid {
    let seller = fixtures::user(&desk.db, name).await;
    fixtures::role(&desk.db, desk.event, seller, "seller").await;
    seller
}

// The team, at once ---------------------------------------------------------------------

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_team_returns_what_is_left_after_the_bazaar(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (left, left_rel) = desk.item("Jacke", 20.0).await;
    let (sold, sold_rel) = desk.item("Ski", 50.0).await;
    desk.sell(json!({ "eventProductId": sold_rel })).await.ok();
    let announced = fixtures::product(&db, desk.seller, "Helm", 10.0).await;
    let announced_rel = fixtures::event_product(&db, desk.event, announced, "announced").await;
    // A seller paid out already: their settlement is done
    let paid = seller(&desk, "Paula").await;
    fixtures::event_seller(&db, desk.event, paid, 2, true).await;
    let (paid_item, paid_rel) = desk.item_of(paid, "Rad", 80.0).await;
    let all = [left, sold, announced, paid_item];

    // Not while the bazaar runs
    let reply = return_leftovers(&desk, &all, &desk.team).await;
    assert_eq!(reply.body["code"], "leftovers.notOver", "{}", reply.body);

    end(&desk, "1 hour").await;
    // Taken in after the team looked: not part of what they confirmed
    let (_, late_rel) = desk.item("Mütze", 5.0).await;
    // Only the team with the return right
    let as_seller = fixtures::session(&db, desk.seller).await;
    let reply = return_leftovers(&desk, &all, &as_seller).await;
    assert_eq!(reply.status, StatusCode::FORBIDDEN, "{}", reply.body);

    let reply = return_leftovers(&desk, &all, &desk.team).await.ok();
    assert_eq!(
        reply.body["value"],
        json!({ "returnedCount": 1, "sellerCount": 1 })
    );
    assert_eq!(status(&desk, left_rel).await, ("returned".into(), false));
    assert_eq!(status(&desk, sold_rel).await, ("sold".into(), false));
    assert_eq!(
        status(&desk, announced_rel).await,
        ("announced".into(), false)
    );
    assert_eq!(status(&desk, paid_rel).await, ("available".into(), false));
    assert_eq!(status(&desk, late_rel).await, ("available".into(), false));

    // A second click changes nothing
    let reply = return_leftovers(&desk, &all, &desk.team).await;
    assert_eq!(reply.body["value"]["returnedCount"], 0);
}

// The cron, the night after -------------------------------------------------------------

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_night_after_the_bazaar_the_rest_goes_back_and_sellers_without_money_are_settled(
    db: PgPool,
) {
    let desk = Desk::new(db.clone(), json!({})).await;
    // The seller sold one item, one is left
    let (_, sold_rel) = desk.item("Ski", 50.0).await;
    desk.sell(json!({ "eventProductId": sold_rel })).await.ok();
    let (_, left_rel) = desk.item("Jacke", 20.0).await;
    // Another sold nothing: settled with 0 €; their announced item stays as it is
    let nothing = seller(&desk, "Nora").await;
    let (_, nothing_rel) = desk.item_of(nothing, "Rad", 80.0).await;
    let announced = fixtures::product(&db, nothing, "Helm", 10.0).await;
    let announced_rel = fixtures::event_product(&db, desk.event, announced, "announced").await;
    // One who never handed anything in has nothing to settle
    let absent = seller(&desk, "Abwesend").await;
    let never = fixtures::product(&db, absent, "Schlitten", 10.0).await;
    fixtures::event_product(&db, desk.event, never, "announced").await;

    // Not while the bazaar runs
    run_cron(&desk).await;
    assert_eq!(status(&desk, left_rel).await, ("available".into(), false));

    end(&desk, "2 hours").await;
    run_cron(&desk).await;
    assert_eq!(status(&desk, left_rel).await, ("returned".into(), true));
    assert_eq!(status(&desk, nothing_rel).await, ("returned".into(), true));
    assert_eq!(status(&desk, sold_rel).await, ("sold".into(), false));
    assert_eq!(
        status(&desk, announced_rel).await,
        ("announced".into(), false)
    );
    // Money changed hands: the team settles
    assert_eq!(settled(&desk, desk.seller).await, None);
    assert_eq!(settled(&desk, nothing).await, Some((true, 0.0)));
    assert_eq!(settled(&desk, absent).await, None);

    // The team sees which ones the cron returned
    let reply = desk
        .app
        .query(
            "eventProducts.getProductsForEventManagement",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await;
    let products = reply.body["value"].as_array().unwrap();
    let auto: Vec<&str> = products
        .iter()
        .filter(|p| p["autoReturnedAt"].is_number())
        .map(|p| p["title"].as_str().unwrap())
        .collect();
    assert_eq!(auto.len(), 2, "{auto:?}");
    // Nobody saw them picked up: "noch abzuholen" still reaches their sellers
    let reply = desk
        .app
        .query(
            "broadcasts.getBroadcastPreview",
            json!({ "eventId": desk.event, "audience": "pickup" }),
            Some(&desk.team),
        )
        .await;
    assert_eq!(reply.body["value"]["recipients"], 2, "{}", reply.body);

    // Once per bazaar: what the team takes back in stays, a second run changes nothing
    desk.app
        .mutation(
            "eventProducts.updateProductStatus",
            json!({ "eventProductId": left_rel, "status": "available" }),
            Some(&desk.team),
        )
        .await
        .ok();
    assert_eq!(status(&desk, left_rel).await, ("available".into(), false));
    run_cron(&desk).await;
    assert_eq!(status(&desk, left_rel).await, ("available".into(), false));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn only_sellers_with_money_wait_for_the_settlement(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (_, sold) = desk.item("Ski", 50.0).await;
    desk.sell(json!({ "eventProductId": sold })).await.ok();
    let left = seller(&desk, "Lena").await;
    desk.item_of(left, "Rad", 80.0).await;
    let back = seller(&desk, "Nora").await;
    let (_, back_rel) = desk.item_of(back, "Helm", 10.0).await;
    exec!(
        &db,
        "UPDATE event_products SET status = 'returned' WHERE id = $1",
        back_rel
    );
    let absent = seller(&desk, "Abwesend").await;
    let never = fixtures::product(&db, absent, "Schlitten", 10.0).await;
    fixtures::event_product(&db, desk.event, never, "announced").await;
    let empty = seller(&desk, "Ohne").await;

    let args = json!({ "eventId": desk.event });
    let states = async || {
        let reply = desk
            .app
            .query(
                "eventRoles.getVendorsForEvent",
                args.clone(),
                Some(&desk.team),
            )
            .await
            .ok();
        let vendors = reply.body["value"].as_array().unwrap().clone();
        [desk.seller, left, back, absent, empty].map(|id| {
            let vendor = vendors.iter().find(|v| v["_id"] == json!(id)).unwrap();
            (
                vendor["settlement"].as_str().unwrap().to_owned(),
                vendor["hasMoney"].as_bool().unwrap(),
            )
        })
    };
    let state = |settlement: &str, money: bool| (settlement.to_owned(), money);
    assert_eq!(
        states().await,
        [
            state("due", true),
            state("itemsLeft", false),
            state("clear", false),
            state("nothingHandedIn", false),
            state("nothingHandedIn", false),
        ]
    );

    // Who never handed anything in cannot be settled
    for vendor in [absent, empty] {
        let reply = desk
            .app
            .mutation(
                "eventSeller.settleVendor",
                json!({ "eventId": desk.event, "vendorUserId": vendor }),
                Some(&desk.team),
            )
            .await;
        assert_eq!(reply.status, StatusCode::BAD_REQUEST, "{}", reply.body);
        assert_eq!(reply.body["code"], "seller.nothingHandedIn");
        assert_eq!(settled(&desk, vendor).await, None);
    }

    // The others can; a settlement of 0 € does not count in the progress
    for vendor in [desk.seller, left] {
        desk.app
            .mutation(
                "eventSeller.settleVendor",
                json!({ "eventId": desk.event, "vendorUserId": vendor }),
                Some(&desk.team),
            )
            .await
            .ok();
    }
    assert_eq!(
        states().await[..2],
        [state("settled", true), state("settled", false)]
    );
    let summary = desk
        .app
        .query(
            "events.getEventFinancialSummary",
            args.clone(),
            Some(&desk.team),
        )
        .await
        .ok();
    assert_eq!(summary.body["value"]["vendorsPaidCount"], 1);
    assert_eq!(summary.body["value"]["vendorsTotalCount"], 1);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_intake_fee_keeps_the_seller_open(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({ "intakeFee": 1 })).await;
    let (_, rel) = desk.item("Jacke", 20.0).await;
    end(&desk, "2 hours").await;
    run_cron(&desk).await;
    assert_eq!(status(&desk, rel).await, ("returned".into(), true));
    // The fee is still to be collected
    assert_eq!(settled(&desk, desk.seller).await, None);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_cron_waits_for_the_pickup(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (_, rel) = desk.item("Jacke", 20.0).await;
    end(&desk, "2 hours").await;
    exec!(
        &db,
        "UPDATE events SET pickup_end = now() + interval '1 hour' WHERE id = $1",
        desk.event
    );
    run_cron(&desk).await;
    assert_eq!(status(&desk, rel).await, ("available".into(), false));
    assert_eq!(settled(&desk, desk.seller).await, None);

    exec!(
        &db,
        "UPDATE events SET pickup_end = now() - interval '1 minute' WHERE id = $1",
        desk.event
    );
    run_cron(&desk).await;
    assert_eq!(status(&desk, rel).await, ("returned".into(), true));
    assert_eq!(settled(&desk, desk.seller).await, Some((true, 0.0)));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn bazaars_long_over_are_left_alone(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (_, rel) = desk.item("Jacke", 20.0).await;
    // The settlement is over: nothing may change any more
    end(&desk, "4 months").await;
    run_cron(&desk).await;
    assert_eq!(status(&desk, rel).await, ("available".into(), false));
}

/// The nightly settlement at 0 € is no payout: a pickup pass still gets the items, once.
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_pickup_pass_works_after_the_night_for_sellers_without_money(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let session = fixtures::session(&db, desk.seller).await;
    let (coat, coat_rel) = desk.item("Mantel", 20.0).await;
    end(&desk, "2 hours").await;
    run_cron(&desk).await;
    assert_eq!(settled(&desk, desk.seller).await, Some((true, 0.0)));
    assert_eq!(status(&desk, coat_rel).await, ("returned".to_owned(), true));

    let event = json!({ "eventId": desk.event });
    let mine = async || {
        let reply = desk
            .app
            .query("pickupPasses.getMine", event.clone(), Some(&session))
            .await
            .ok();
        reply.body["value"]["possible"].clone()
    };
    assert_eq!(mine().await, true);
    let made = desk
        .app
        .mutation("pickupPasses.create", event.clone(), Some(&session))
        .await
        .ok();
    let token = made.body["value"]["token"].as_str().unwrap().to_owned();
    let args = json!({ "eventId": desk.event, "token": token });
    let checked = desk
        .app
        .query("pickupPasses.check", args, Some(&desk.team))
        .await
        .ok();
    assert_eq!(checked.body["value"]["paidOut"], false);
    assert_eq!(checked.body["value"]["items"].as_array().unwrap().len(), 1);
    let args = json!({ "eventId": desk.event, "token": token, "productIds": [coat] });
    let done = desk
        .app
        .mutation("pickupPasses.handOver", args, Some(&desk.team))
        .await
        .ok();
    assert_eq!(done.body["value"]["returnedCount"], 1);
    // Handed over now; the settlement stays as it was
    assert_eq!(
        status(&desk, coat_rel).await,
        ("returned".to_owned(), false)
    );
    assert_eq!(settled(&desk, desk.seller).await, Some((true, 0.0)));
    assert_eq!(mine().await, false);
}

/// With money paid out the settlement stays final, also for what the cron returned before.
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_pickup_pass_is_refused_after_a_payout_with_money(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let session = fixtures::session(&db, desk.seller).await;
    desk.item("Mantel", 20.0).await;
    let (_, sold_rel) = desk.item("Ski", 50.0).await;
    desk.sell(json!({ "eventProductId": sold_rel })).await.ok();
    end(&desk, "2 hours").await;
    run_cron(&desk).await;
    let args = json!({ "eventId": desk.event, "vendorUserId": desk.seller });
    desk.app
        .mutation("eventSeller.settleVendor", args, Some(&desk.team))
        .await
        .ok();
    let reply = desk
        .app
        .mutation(
            "pickupPasses.create",
            json!({ "eventId": desk.event }),
            Some(&session),
        )
        .await;
    assert_eq!(reply.body["code"], "pickup.nothingThere");
}
