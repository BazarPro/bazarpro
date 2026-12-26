//! Passes for somebody else to pick up a seller's unsold items (#420).

use crate::common;

use axum::http::StatusCode;
use common::Reply;
use common::desk::Desk;
use common::fixtures::{self, EventSpec};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

async fn create(desk: &Desk, session: &str) -> Reply {
    desk.app
        .mutation(
            "pickupPasses.create",
            json!({ "eventId": desk.event }),
            Some(session),
        )
        .await
}

async fn new_pass(desk: &Desk, session: &str) -> String {
    let reply = create(desk, session).await.ok();
    reply.body["value"]["token"].as_str().unwrap().to_owned()
}

async fn check(desk: &Desk, event: Uuid, token: &str, session: &str) -> Reply {
    desk.app
        .query(
            "pickupPasses.check",
            json!({ "eventId": event, "token": token }),
            Some(session),
        )
        .await
}

async fn hand_over(desk: &Desk, token: &str, products: &[Uuid], session: &str) -> Reply {
    desk.app
        .mutation(
            "pickupPasses.handOver",
            json!({ "eventId": desk.event, "token": token, "productIds": products }),
            Some(session),
        )
        .await
}

/// What the link shows without an account.
async fn public(desk: &Desk, token: &str) -> Value {
    let reply = desk
        .app
        .query("pickupPasses.getByToken", json!({ "token": token }), None)
        .await
        .ok();
    // Nor does the topic for updates name the seller
    let text = reply.body.to_string();
    assert!(!text.contains(&desk.seller.to_string()), "{text}");
    reply.body["value"].clone()
}

async fn status(desk: &Desk, relation: Uuid) -> String {
    scalar!(
        &desk.db,
        "SELECT status::text FROM event_products WHERE id = $1",
        relation
    )
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_pass_hands_the_unsold_items_over_once(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    fixtures::event_seller(&db, desk.event, desk.seller, 17, false).await;
    let seller = fixtures::session(&db, desk.seller).await;

    // Nothing handed in yet
    let announced = fixtures::product(&db, desk.seller, "Helm", 10.0).await;
    fixtures::event_product(&db, desk.event, announced, "announced").await;
    let reply = create(&desk, &seller).await;
    assert_eq!(reply.body["code"], "pickup.nothingThere", "{}", reply.body);
    let stranger = fixtures::user(&db, "Fremd").await;
    let stranger = fixtures::session(&db, stranger).await;
    let reply = create(&desk, &stranger).await;
    assert_eq!(reply.status, StatusCode::FORBIDDEN);

    let (coat, coat_rel) = desk.item("Mantel", 20.0).await;
    let (bike, bike_rel) = desk.item("Rad", 80.0).await;
    let (_, sold_rel) = desk.item("Ski", 50.0).await;
    desk.sell(json!({ "eventProductId": sold_rel })).await.ok();
    let token = new_pass(&desk, &seller).await;
    // Only the hash is stored
    let known: i64 = scalar!(
        &db,
        "SELECT count(*) FROM pickup_passes WHERE encode(token_hash, 'escape') LIKE '%' || $1 || '%'",
        &token
    );
    assert_eq!(known, 0);

    // The link says where to go and which number to name, nothing about the person
    let seen = public(&desk, &token).await;
    assert_eq!(seen["state"], "valid");
    assert_eq!(seen["eventTitle"], "Basar");
    assert_eq!(seen["sellerNumber"], 17);
    let text = seen.to_string();
    assert!(
        !text.contains("Seller\"") && !text.contains("Mantel"),
        "{text}"
    );

    // Only the team checks and hands over; checking uses nothing up
    let reply = check(&desk, desk.event, &token, &seller).await;
    assert_eq!(reply.status, StatusCode::FORBIDDEN);
    let reply = hand_over(&desk, &token, &[coat, bike], &seller).await;
    assert_eq!(reply.status, StatusCode::FORBIDDEN);
    let reply = check(&desk, desk.event, &token, &desk.team).await.ok();
    let checked = &reply.body["value"];
    assert_eq!(checked["state"], "valid");
    assert_eq!(checked["eventTitle"], "Basar");
    assert_eq!(checked["sellerNumber"], 17);
    assert_eq!(checked["items"].as_array().unwrap().len(), 2);

    // Another item came in meanwhile: they look again
    let reply = hand_over(&desk, &token, &[coat], &desk.team).await;
    assert_eq!(reply.body["code"], "pickup.changed");
    assert_eq!(status(&desk, coat_rel).await, "available");

    let reply = hand_over(&desk, &token, &[coat, bike], &desk.team).await;
    assert_eq!(reply.ok().body["value"]["returnedCount"], 2);
    assert_eq!(status(&desk, coat_rel).await, "returned");
    assert_eq!(status(&desk, bike_rel).await, "returned");
    // Who and when is kept; no money moved
    let (by_team, count): (bool, i32) = row!(
        &db,
        "SELECT p.used_at IS NOT NULL AND p.used_by = e.organizer_id, p.returned_count
         FROM pickup_passes p JOIN events e ON e.id = p.event_id"
    );
    assert!(by_team);
    assert_eq!(count, 2);
    let paid: bool = scalar!(
        &db,
        "SELECT payout_received FROM event_sellers WHERE user_id = $1",
        desk.seller
    );
    assert!(!paid);
    let subjects: Vec<String> = desk.mails().await.into_iter().map(|m| m.1).collect();
    assert!(
        subjects.contains(&"Deine Restware wurde abgeholt: Basar".to_owned()),
        "{subjects:?}"
    );

    let reply = hand_over(&desk, &token, &[coat, bike], &desk.team).await;
    assert_eq!(reply.body["code"], "pickup.used");
    let seen = public(&desk, &token).await;
    assert_eq!(seen["state"], "used");
    assert!(seen["sellerNumber"].is_null());
    let mine = desk
        .app
        .query(
            "pickupPasses.getMine",
            json!({ "eventId": desk.event }),
            Some(&seller),
        )
        .await
        .ok();
    assert_eq!(mine.body["value"]["pass"]["state"], "used");
    assert_eq!(mine.body["value"]["pass"]["returnedCount"], 2);
    assert_eq!(mine.body["value"]["openCount"], 0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn parallel_confirmations_hand_over_once(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let seller = fixtures::session(&db, desk.seller).await;
    let (coat, _) = desk.item("Mantel", 20.0).await;
    let token = new_pass(&desk, &seller).await;
    let products = [coat];
    let replies =
        futures::future::join_all((0..6).map(|_| hand_over(&desk, &token, &products, &desk.team)))
            .await;
    let done = replies
        .iter()
        .filter(|r| r.status == StatusCode::OK)
        .count();
    assert_eq!(done, 1);
    assert!(
        replies
            .iter()
            .filter(|r| r.status != StatusCode::OK)
            .all(|r| r.body["code"] == "pickup.used")
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn expired_revoked_and_foreign_passes_are_refused(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let seller = fixtures::session(&db, desk.seller).await;
    let (coat, coat_rel) = desk.item("Mantel", 20.0).await;

    // A new one takes the place of the one before
    let first = new_pass(&desk, &seller).await;
    let second = new_pass(&desk, &seller).await;
    let reply = hand_over(&desk, &first, &[coat], &desk.team).await;
    assert_eq!(reply.body["code"], "pickup.revoked");
    let reply = check(&desk, desk.event, &first, &desk.team).await.ok();
    assert_eq!(reply.body["value"]["state"], "revoked");
    assert_eq!(reply.body["value"]["items"], json!([]));

    // Only the seller's own pass is taken back
    let stranger = fixtures::user(&db, "Fremd").await;
    let stranger = fixtures::session(&db, stranger).await;
    let revoke = async |session: &str| {
        desk.app
            .mutation(
                "pickupPasses.revoke",
                json!({ "eventId": desk.event }),
                Some(session),
            )
            .await
            .ok();
    };
    revoke(&stranger).await;
    assert_eq!(public(&desk, &second).await["state"], "valid");
    revoke(&seller).await;
    let reply = hand_over(&desk, &second, &[coat], &desk.team).await;
    assert_eq!(reply.body["code"], "pickup.revoked");

    let third = new_pass(&desk, &seller).await;
    exec!(
        &db,
        "UPDATE pickup_passes SET valid_until = now() - interval '1 minute'"
    );
    let reply = hand_over(&desk, &third, &[coat], &desk.team).await;
    assert_eq!(reply.body["code"], "pickup.expired");
    assert_eq!(public(&desk, &third).await["state"], "expired");

    // At another bazaar it means nothing, and guesses neither
    let fourth = new_pass(&desk, &seller).await;
    let organizer = fixtures::user(&db, "Andere").await;
    let other = fixtures::event(&db, EventSpec::new("Anderer", organizer)).await;
    let other_team = fixtures::session(&db, organizer).await;
    let reply = check(&desk, other, &fourth, &other_team).await.ok();
    assert!(reply.body["value"].is_null());
    let reply = check(&desk, desk.event, &fourth, &other_team).await;
    assert_eq!(reply.status, StatusCode::FORBIDDEN);
    assert!(public(&desk, "geraten").await.is_null());
    let reply = hand_over(&desk, "geraten", &[coat], &desk.team).await;
    assert_eq!(reply.body["code"], "pickup.unknown");
    assert_eq!(status(&desk, coat_rel).await, "available");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn donations_stay_and_helpers_need_the_return_right(db: PgPool) {
    let desk = Desk::new(
        db.clone(),
        json!({ "donations": true, "donationPurpose": "Tafel" }),
    )
    .await;
    let seller = fixtures::session(&db, desk.seller).await;
    let (coat, coat_rel) = desk.item("Mantel", 20.0).await;
    let (hat, hat_rel) = desk.item("Hut", 5.0).await;
    exec!(
        &db,
        "UPDATE event_products SET donation_released_at = now() WHERE id = $1",
        hat_rel
    );
    // Returned by the cron only: still to be picked up
    exec!(
        &db,
        "UPDATE event_products SET status = 'returned', auto_returned_at = now() WHERE id = $1",
        coat_rel
    );
    let token = new_pass(&desk, &seller).await;
    let reply = check(&desk, desk.event, &token, &desk.team).await.ok();
    assert_eq!(reply.body["value"]["items"][0]["productId"], json!(coat));
    assert_eq!(reply.body["value"]["donationCount"], 1);

    let helper = fixtures::user(&db, "Hilfe").await;
    fixtures::role(&db, desk.event, helper, "coorganizer").await;
    exec!(
        &db,
        "UPDATE event_roles SET permissions = '{sale}' WHERE user_id = $1",
        helper
    );
    let helper = fixtures::session(&db, helper).await;
    let reply = hand_over(&desk, &token, &[coat], &helper).await;
    assert_eq!(reply.status, StatusCode::FORBIDDEN, "{}", reply.body);

    let reply = hand_over(&desk, &token, &[coat, hat], &desk.team).await;
    assert_eq!(reply.body["code"], "pickup.changed");
    hand_over(&desk, &token, &[coat], &desk.team).await.ok();
    assert_eq!(status(&desk, hat_rel).await, "available");
    let auto: bool = scalar!(
        &db,
        "SELECT auto_returned_at IS NOT NULL FROM event_products WHERE id = $1",
        coat_rel
    );
    assert!(!auto);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn what_the_team_cannot_find_is_not_handed_over(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let seller = fixtures::session(&db, desk.seller).await;
    let (coat, coat_rel) = desk.item("Mantel", 20.0).await;
    let (puzzle, puzzle_rel) = desk.item("Puzzle", 4.0).await;
    let token = new_pass(&desk, &seller).await;
    exec!(
        &db,
        "UPDATE event_products SET missing_at = now() WHERE id = $1",
        puzzle_rel
    );
    let reply = check(&desk, desk.event, &token, &desk.team).await.ok();
    let checked = &reply.body["value"];
    assert_eq!(checked["sellerName"], "Seller");
    assert_eq!(checked["items"].as_array().unwrap().len(), 1);
    assert_eq!(checked["missingTitles"], json!(["Puzzle"]));
    let reply = hand_over(&desk, &token, &[coat, puzzle], &desk.team).await;
    assert_eq!(reply.body["code"], "pickup.changed");
    let reply = hand_over(&desk, &token, &[coat], &desk.team).await.ok();
    assert_eq!(reply.body["value"]["returnedCount"], 1);
    assert_eq!(status(&desk, coat_rel).await, "returned");
    assert_eq!(status(&desk, puzzle_rel).await, "available");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn once_paid_out_nothing_is_handed_over(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    fixtures::event_seller(&db, desk.event, desk.seller, 17, false).await;
    let seller = fixtures::session(&db, desk.seller).await;
    let (coat, coat_rel) = desk.item("Mantel", 20.0).await;
    let token = new_pass(&desk, &seller).await;
    let paid_out = async |paid: bool| {
        exec!(&db, "UPDATE event_sellers SET payout_received = $1", paid);
    };
    let mine = async || {
        let args = json!({ "eventId": desk.event });
        let reply = desk
            .app
            .query("pickupPasses.getMine", args, Some(&seller))
            .await
            .ok();
        reply.body["value"]["possible"].clone()
    };
    let hand_back = async || {
        desk.app
            .mutation(
                "eventProducts.updateProductStatus",
                json!({ "eventProductId": coat_rel, "status": "returned" }),
                Some(&desk.team),
            )
            .await
    };

    // The settlement is final: neither with the pass nor by hand, until it is taken back
    paid_out(true).await;
    let reply = check(&desk, desk.event, &token, &desk.team).await.ok();
    assert_eq!(reply.body["value"]["paidOut"], true);
    let reply = hand_over(&desk, &token, &[coat], &desk.team).await;
    assert_eq!(reply.body["code"], "seller.paidOutUndoFirst");
    assert_eq!(hand_back().await.body["code"], "seller.paidOutUndoFirst");
    assert_eq!(status(&desk, coat_rel).await, "available");
    assert_eq!(mine().await, false);
    let reply = create(&desk, &seller).await;
    assert_eq!(reply.body["code"], "pickup.nothingThere");

    paid_out(false).await;
    assert_eq!(mine().await, true);
    let reply = check(&desk, desk.event, &token, &desk.team).await.ok();
    assert_eq!(reply.body["value"]["paidOut"], false);
    hand_over(&desk, &token, &[coat], &desk.team).await.ok();
    assert_eq!(status(&desk, coat_rel).await, "returned");
}
