//! Online price offers.

use crate::common;

use axum::http::StatusCode;
use bazarpro_backend::{job_registry, jobs};
use chrono::Utc;
use common::TestApp;
use common::fixtures::{self, EventSpec};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

struct Market {
    app: TestApp,
    db: PgPool,
    event: Uuid,
    product: Uuid,
    relation: Uuid,
    seller: String,
    team: String,
}

impl Market {
    /// A running event with offers, an item handed in that takes offers (50 €).
    async fn new(db: PgPool) -> Self {
        let app = TestApp::new(db.clone());
        let organizer = fixtures::user(&db, "Orga").await;
        let event = fixtures::event(
            &db,
            EventSpec {
                start_hours: -1,
                end_hours: 5,
                features: json!({ "priceOffers": true }),
                ..EventSpec::new("Basar", organizer)
            },
        )
        .await;
        let seller = fixtures::user(&db, "Seller").await;
        let product = fixtures::product(&db, seller, "Ski", 50.0).await;
        exec!(
            &db,
            "UPDATE products SET accepts_offers = true WHERE id = $1",
            product
        );
        let relation = fixtures::event_product(&db, event, product, "available").await;
        Self {
            seller: fixtures::session(&db, seller).await,
            team: fixtures::session(&db, organizer).await,
            app,
            db,
            event,
            product,
            relation,
        }
    }

    async fn buyer(&self, name: &str) -> String {
        fixtures::session(&self.db, fixtures::user(&self.db, name).await).await
    }

    async fn offer(&self, buyer: &str, amount: f64) -> common::Reply {
        self.app
            .mutation(
                "offers.makeOffer",
                json!({ "productId": self.product, "amount": amount, "message": " Ginge das? " }),
                Some(buyer),
            )
            .await
    }

    async fn respond(&self, offer: &Value, accept: bool) -> common::Reply {
        self.app
            .mutation(
                "offers.respondToOffer",
                json!({ "offerId": offer, "accept": accept }),
                Some(&self.seller),
            )
            .await
    }

    async fn status(&self, offer: &Value) -> String {
        let id: Uuid = serde_json::from_value(offer.clone()).unwrap();
        scalar!(
            &self.db,
            "SELECT status::text FROM product_offers WHERE id = $1",
            id
        )
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn offers_need_the_feature_the_seller_opt_in_and_a_lower_price(db: PgPool) {
    let market = Market::new(db.clone()).await;
    let buyer = market.buyer("Buyer").await;
    assert_eq!(
        market
            .app
            .mutation(
                "offers.makeOffer",
                json!({ "productId": market.product, "amount": 30 }),
                None
            )
            .await
            .body["code"],
        "auth.loginToOffer"
    );
    assert_eq!(
        market.offer(&market.seller, 30.0).await.body["code"],
        "offer.ownItem"
    );
    assert_eq!(
        market.offer(&buyer, 50.0).await.body["code"],
        "offer.belowPrice"
    );
    assert_eq!(
        market.offer(&buyer, 0.0).await.body["code"],
        "offer.invalidAmount"
    );

    exec!(
        &db,
        "UPDATE products SET accepts_offers = false WHERE id = $1",
        market.product
    );
    assert_eq!(
        market.offer(&buyer, 30.0).await.body["code"],
        "offer.notAllowed"
    );
    exec!(
        &db,
        "UPDATE products SET accepts_offers = true WHERE id = $1",
        market.product
    );
    // Announced only, not yet handed in
    exec!(
        &db,
        "UPDATE event_products SET status = 'announced' WHERE id = $1",
        market.relation
    );
    assert_eq!(
        market.offer(&buyer, 30.0).await.body["code"],
        "offer.notOpenYet"
    );
    exec!(
        &db,
        "UPDATE event_products SET status = 'available' WHERE id = $1",
        market.relation
    );

    let first = market.offer(&buyer, 30.0).await.ok();
    // A second offer changes the open one
    let second = market.offer(&buyer, 35.0).await;
    assert_eq!(second.body["value"], first.body["value"]);
    let mine = market
        .app
        .query(
            "offers.getMyOfferForProduct",
            json!({ "productId": market.product }),
            Some(&buyer),
        )
        .await;
    assert_eq!(
        (
            mine.body["value"]["amount"].clone(),
            mine.body["value"]["message"].clone()
        ),
        (json!(35.0), json!("Ginge das?"))
    );

    market.app.run_jobs().await;
    let sent = market.app.sent.lock().unwrap();
    assert_eq!(sent.len(), 2);
    assert!(sent[1].subject.contains("Neuer Preisvorschlag"));
    assert!(sent[1].html.contains("35,00 €") && sent[1].html.contains("Buyer"));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn accepting_one_offer_rejects_the_others(db: PgPool) {
    let market = Market::new(db.clone()).await;
    let (a, b) = (market.buyer("Anna").await, market.buyer("Bernd").await);
    let offer_a = market.offer(&a, 40.0).await.body["value"].clone();
    let offer_b = market.offer(&b, 30.0).await.body["value"].clone();

    let listed = market
        .app
        .query(
            "offers.getOffersForProduct",
            json!({ "productId": market.product }),
            Some(&market.seller),
        )
        .await;
    let amounts: Vec<Value> = listed.body["value"]
        .as_array()
        .unwrap()
        .iter()
        .map(|o| o["amount"].clone())
        .collect();
    assert_eq!(amounts, vec![json!(40.0), json!(30.0)]);
    assert_eq!(listed.body["value"][0]["buyerName"], "Anna");
    assert_eq!(
        market
            .app
            .query(
                "offers.getOffersForProduct",
                json!({ "productId": market.product }),
                Some(&a)
            )
            .await
            .body["value"],
        json!([])
    );
    let staff = market
        .app
        .query(
            "offers.getOffersForStaff",
            json!({ "productId": market.product }),
            Some(&market.team),
        )
        .await;
    assert_eq!(
        (
            staff.body["value"]["canRespond"].clone(),
            staff.body["value"]["offers"].as_array().unwrap().len()
        ),
        (json!(false), 2)
    );

    assert_eq!(
        market
            .app
            .mutation(
                "offers.respondToOffer",
                json!({ "offerId": offer_a, "accept": true }),
                Some(&b)
            )
            .await
            .body["code"],
        "auth.forbidden"
    );
    assert_eq!(market.respond(&offer_a, true).await.status, StatusCode::OK);
    assert_eq!(market.status(&offer_a).await, "accepted");
    assert_eq!(market.status(&offer_b).await, "rejected");
    assert_eq!(
        market.respond(&offer_b, true).await.body["code"],
        "offer.notOpen"
    );
    // The others learn that a price is agreed, the buyer and guests are not told so
    let agreed = async |session: Option<&str>| {
        market
            .app
            .query(
                "offers.isAgreedWithOther",
                json!({ "productId": market.product }),
                session,
            )
            .await
            .body["value"]
            .clone()
    };
    assert_eq!(agreed(Some(&b)).await, json!(true));
    assert_eq!(agreed(Some(&a)).await, json!(false));
    assert_eq!(agreed(None).await, json!(false));
    // After an accepted offer nobody sends another one
    assert_eq!(
        market.offer(&a, 41.0).await.body["code"],
        "offer.alreadyAcceptedYours"
    );
    assert_eq!(
        market.offer(&b, 42.0).await.body["code"],
        "offer.alreadyAcceptedOther"
    );

    let accepted = market
        .app
        .query(
            "offers.getAcceptedOffersForEventProduct",
            json!({ "eventProductId": market.relation }),
            Some(&market.team),
        )
        .await;
    assert_eq!(accepted.body["value"][0]["buyerName"], "Anna");

    market.app.run_jobs().await;
    let sent = market.app.sent.lock().unwrap();
    let to_bernd = sent.iter().rfind(|m| m.to == "bernd@test.example").unwrap();
    assert!(to_bernd.html.contains("einen anderen Vorschlag angenommen"));
    let to_anna = sent.iter().rfind(|m| m.to == "anna@test.example").unwrap();
    assert!(to_anna.subject.contains("angenommen") && to_anna.html.contains("Basar"));
}

/// #494: the seller accepts at another price, between the offer and what the item costs.
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn accepting_at_another_price(db: PgPool) {
    let market = Market::new(db.clone()).await;
    let (anna, bernd) = (market.buyer("Anna").await, market.buyer("Bernd").await);
    let offer = market.offer(&anna, 30.0).await.body["value"].clone();
    let other = market.offer(&bernd, 25.0).await.body["value"].clone();
    let counter = async |amount: f64, session: &str| {
        market
            .app
            .mutation(
                "offers.respondToOffer",
                json!({ "offerId": offer, "accept": true, "amount": amount }),
                Some(session),
            )
            .await
    };
    // Neither the buyer nor the team decides, and no price outside of the two
    for session in [&anna, &market.team] {
        assert_eq!(counter(35.0, session).await.body["code"], "auth.forbidden");
    }
    for amount in [29.99, 50.0, 60.0, -1.0] {
        assert_eq!(
            counter(amount, &market.seller).await.body["code"],
            "offer.counterRange",
            "{amount}"
        );
    }
    assert_eq!(market.status(&offer).await, "pending");

    counter(35.0, &market.seller).await.ok();
    assert_eq!(market.status(&offer).await, "accepted");
    assert_eq!(market.status(&other).await, "rejected");
    // The desk and the buyer read the price agreed
    let at_desk = market
        .app
        .query(
            "offers.getAcceptedOffersForEventProduct",
            json!({ "eventProductId": market.relation }),
            Some(&market.team),
        )
        .await;
    assert_eq!(at_desk.body["value"][0]["amount"], 35.0);
    let mine = market
        .app
        .query(
            "offers.getMyOfferForProduct",
            json!({ "productId": market.product }),
            Some(&anna),
        )
        .await;
    assert_eq!(
        (
            mine.body["value"]["amount"].clone(),
            mine.body["value"]["proposedAmount"].clone()
        ),
        (json!(35.0), json!(30.0))
    );
    market.app.run_jobs().await;
    {
        let sent = market.app.sent.lock().unwrap();
        let mail = sent.iter().rfind(|m| m.to == "anna@test.example").unwrap();
        for text in ["35,00", "30,00", "Du musst nichts kaufen"] {
            assert!(mail.text.contains(text), "{text}: {}", mail.text);
        }
    }

    // The buyer is free to go: withdrawn like any agreed price
    market
        .app
        .mutation(
            "offers.withdrawOffer",
            json!({ "offerId": offer }),
            Some(&anna),
        )
        .await
        .ok();

    // Accepting at the price proposed is a plain acceptance
    let plain = market.offer(&bernd, 40.0).await.body["value"].clone();
    market
        .app
        .mutation(
            "offers.respondToOffer",
            json!({ "offerId": plain, "accept": true, "amount": 40 }),
            Some(&market.seller),
        )
        .await
        .ok();
    let id: Uuid = serde_json::from_value(plain).unwrap();
    let proposed: Option<f64> = scalar!(
        &db,
        "SELECT proposed_amount::float8 FROM product_offers WHERE id = $1",
        id
    );
    assert_eq!(proposed, None);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_withdrawn_offer_disappears_and_cannot_be_redeemed(db: PgPool) {
    let market = Market::new(db.clone()).await;
    let buyer = market.buyer("Buyer").await;
    let offer = market.offer(&buyer, 40.0).await.body["value"].clone();
    let stranger = market.buyer("Other").await;
    assert_eq!(
        market
            .app
            .mutation(
                "offers.withdrawOffer",
                json!({ "offerId": offer }),
                Some(&stranger)
            )
            .await
            .body["code"],
        "notFound.offer"
    );
    market
        .app
        .mutation(
            "offers.withdrawOffer",
            json!({ "offerId": offer }),
            Some(&buyer),
        )
        .await;
    assert_eq!(market.status(&offer).await, "withdrawn");
    assert_eq!(
        market
            .app
            .mutation(
                "offers.withdrawOffer",
                json!({ "offerId": offer }),
                Some(&buyer)
            )
            .await
            .body["code"],
        "offer.closed"
    );
    let listed = market
        .app
        .query(
            "offers.getOffersForProduct",
            json!({ "productId": market.product }),
            Some(&market.seller),
        )
        .await;
    assert_eq!(listed.body["value"], json!([]));
    let sale = market
        .app
        .mutation(
            "purchases.sellProduct",
            json!({ "eventProductId": market.relation, "offerId": offer }),
            Some(&market.team),
        )
        .await;
    assert_eq!(sale.body["code"], "checkout.offerNotAccepted");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn offers_of_ended_events_expire_hourly(db: PgPool) {
    let market = Market::new(db.clone()).await;
    let (a, b) = (market.buyer("Anna").await, market.buyer("Bernd").await);
    let pending = market.offer(&a, 30.0).await.body["value"].clone();
    let accepted = market.offer(&b, 40.0).await.body["value"].clone();
    market.respond(&accepted, true).await;
    // The pending one was rejected by the acceptance; put it back to test both kinds
    exec!(
        &db,
        "UPDATE product_offers SET status = 'pending' WHERE id = $1",
        serde_json::from_value::<Uuid>(pending.clone()).unwrap()
    );
    market.app.run_jobs().await;
    market.app.sent.lock().unwrap().clear();

    exec!(
        &db,
        "UPDATE events SET end_date = now() - interval '1 minute' WHERE id = $1",
        market.event
    );
    let mut conn = db.acquire().await.unwrap();
    jobs::enqueue(
        &mut conn,
        "offers.expireOffersOfEndedEvents",
        &json!({}),
        Utc::now(),
    )
    .await
    .unwrap();
    market.app.run_jobs().await;
    for offer in [&pending, &accepted] {
        assert_eq!(market.status(offer).await, "rejected");
    }
    let closed: Vec<(Option<String>, Option<String>)> = sqlx::query_as(
        "SELECT closed_by::text, closed_from_status::text FROM product_offers ORDER BY amount",
    )
    .fetch_all(&db)
    .await
    .unwrap();
    assert_eq!(
        closed,
        vec![
            (Some("expired".into()), Some("pending".into())),
            (Some("expired".into()), Some("accepted".into()))
        ]
    );
    assert_eq!(market.app.sent.lock().unwrap().len(), 2);
    assert!(job_registry().contains("offers.expireOffersOfEndedEvents"));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn hidden_and_sold_items_take_no_offers(db: PgPool) {
    let market = Market::new(db.clone()).await;
    let buyer = market.buyer("Buyer").await;
    exec!(
        &db,
        "UPDATE products SET sold = true WHERE id = $1",
        market.product
    );
    assert_eq!(
        market.offer(&buyer, 30.0).await.body["code"],
        "product.alreadySold"
    );
    exec!(
        &db,
        "UPDATE products SET sold = false, hidden_at = now(), hidden_by = vendor_id, hidden_reason = 'x' WHERE id = $1",
        market.product
    );
    assert_eq!(
        market.offer(&buyer, 30.0).await.body["code"],
        "notFound.product"
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn visibility_of_the_event_decides_who_offers(db: PgPool) {
    let market = Market::new(db.clone()).await;
    let buyer = market.buyer("Bob").await;
    let offer = json!({ "productId": market.product, "amount": 30.0 });
    exec!(
        &db,
        "UPDATE events SET visibility = 'approved', access_code = 'geheim',
           features = features || jsonb_build_object('itemRegistrationEndsAt', 4102444800000) WHERE id = $1",
        market.event
    );
    assert_eq!(
        market
            .app
            .mutation("offers.makeOffer", offer.clone(), Some(&buyer))
            .await
            .body["code"],
        "offer.notAllowed"
    );
    let joined = market
        .app
        .mutation(
            "eventSeller.joinEvent",
            json!({ "eventId": market.event, "accessCode": "geheim" }),
            Some(&buyer),
        )
        .await;
    assert_eq!(joined.status, 200);
    assert_eq!(
        market
            .app
            .mutation("offers.makeOffer", offer, Some(&buyer))
            .await
            .status,
        200
    );
}
