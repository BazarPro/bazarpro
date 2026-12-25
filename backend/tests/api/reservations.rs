//! Items of the public catalogue reserved for pickup (#430).

use crate::common;
use crate::events::edit_args;

use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use chrono::{Duration, TimeZone, Utc};
use chrono_tz::Europe::Berlin;
use common::desk::Desk;
use common::{Reply, TestApp, fixtures};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

/// Open until the end of the bazaar, which runs already.
fn features() -> Value {
    json!({
        "publicCatalog": true,
        "priceOffers": true,
        "reservations": true,
        "reservationsEndAt": (Utc::now() + Duration::hours(3)).timestamp_millis(),
    })
}

async fn desk(db: PgPool) -> Desk {
    Desk::new(db, features()).await
}

async fn reserve(desk: &Desk, items: &[Uuid], email: &str) -> Reply {
    desk.app
        .mutation(
            "reservations.create",
            json!({ "eventId": desk.event, "productIds": items, "name": " Erika ", "email": email }),
            None,
        )
        .await
}

/// The token of the last mail to this address.
async fn token(app: &TestApp, email: &str) -> String {
    app.run_jobs().await;
    let sent = app.sent.lock().unwrap();
    let mail = sent.iter().rev().find(|mail| mail.to == email).unwrap();
    let start = mail.text.find("/reservation#").expect("no link") + "/reservation#".len();
    mail.text[start..]
        .split(|c: char| !c.is_ascii_alphanumeric() && c != '-' && c != '_')
        .next()
        .unwrap()
        .to_owned()
}

async fn with_token(app: &TestApp, function: &str, token: &str) -> Reply {
    app.mutation(function, json!({ "token": token }), None)
        .await
}

/// Reserved and confirmed; returns the token and the id.
async fn confirmed(desk: &Desk, items: &[Uuid], email: &str) -> (String, Uuid) {
    reserve(desk, items, email).await.ok();
    let token = token(&desk.app, email).await;
    let number = with_token(&desk.app, "reservations.confirm", &token)
        .await
        .ok()
        .body["value"]["number"]
        .as_i64()
        .unwrap();
    let id = scalar!(
        &desk.db,
        "SELECT id FROM reservations WHERE event_id = $1 AND number = $2",
        desk.event,
        number as i32
    );
    (token, id)
}

async fn view(app: &TestApp, token: &str) -> Value {
    app.query("reservations.getByToken", json!({ "token": token }), None)
        .await
        .ok()
        .body["value"]
        .clone()
}

async fn reserved(desk: &Desk) -> usize {
    desk.app
        .query(
            "reservations.getReservedProducts",
            json!({ "eventId": desk.event }),
            None,
        )
        .await
        .ok()
        .body["value"]
        .as_array()
        .unwrap()
        .len()
}

async fn sweep(desk: &Desk) {
    bazarpro_backend::rpc::call(&desk.app.state, None, "reservations.sweep", json!({}))
        .await
        .unwrap();
}

fn subjects(mails: &[(String, String)], to: &str) -> Vec<String> {
    let to_them = mails.iter().filter(|(address, _)| address == to);
    to_them.map(|(_, subject)| subject.clone()).collect()
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn reserved_confirmed_packed_and_picked_up(db: PgPool) {
    let desk = desk(db).await;
    let (ski, relation) = desk.item("Ski", 50.0).await;
    let (boots, _) = desk.item("Boots", 20.0).await;
    let created = reserve(&desk, &[ski, boots], "Erika@Example.org")
        .await
        .ok();
    assert!(created.body["value"]["confirmBy"].is_number());
    // Held at once, but without a number, and the mail does not repeat the name
    assert_eq!(reserved(&desk).await, 2);
    let token = token(&desk.app, "erika@example.org").await;
    assert!(!desk.app.sent.lock().unwrap()[0].text.contains("Erika"));
    let pending = view(&desk.app, &token).await;
    assert_eq!(pending["status"], "pending");
    assert_eq!(pending["number"], Value::Null);
    assert_eq!(pending["total"], 70.0);

    for _ in 0..2 {
        let reply = with_token(&desk.app, "reservations.confirm", &token).await;
        assert_eq!(reply.ok().body["value"]["number"], 1);
    }
    let mails = desk.mails().await;
    assert_eq!(
        subjects(&mails, "erika@example.org"),
        [
            "Abholnummer 1 bei „Basar“",
            "Bestätige deine Reservierung bei „Basar“"
        ]
    );

    // The team packs
    let list = |session: String| {
        let args = json!({ "eventId": desk.event });
        let app = &desk.app;
        async move {
            app.query("reservations.listForTeam", args, Some(&session))
                .await
        }
    };
    let listed = list(desk.team.clone()).await.ok().body["value"].clone();
    let reservation = &listed["reservations"][0];
    assert_eq!(reservation["number"], 1);
    assert_eq!(reservation["email"], "erika@example.org");
    assert_eq!(reservation["items"].as_array().unwrap().len(), 2);
    let id = reservation["_id"].clone();
    desk.app
        .mutation(
            "reservations.setPacked",
            json!({ "reservationId": id, "packed": true }),
            Some(&desk.team),
        )
        .await
        .ok();
    assert_eq!(view(&desk.app, &token).await["status"], "packed");
    let stranger = fixtures::session(&desk.db, fixtures::user(&desk.db, "Fremd").await).await;
    assert_eq!(list(stranger).await.status, StatusCode::FORBIDDEN);

    // No turnover before the cash desk
    let purchases: i64 = scalar!(&desk.db, "SELECT count(*) FROM purchases");
    assert_eq!(purchases, 0);
    let at_desk = desk
        .app
        .query(
            "reservations.getForDesk",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await
        .ok();
    assert_eq!(at_desk.body["value"][0]["_id"], id);
    assert_eq!(at_desk.body["value"][0]["packed"], true);

    // Only the skis are taken: the boots are free again
    desk.cart(
        json!([{ "eventProductId": relation, "reservationId": id }]),
        None,
    )
    .await
    .ok();
    assert!(desk.purchase(ski).await.is_some());
    // Sold with half the price off: the receipt says so (#489)
    exec!(
        &desk.db,
        "UPDATE purchases SET list_price = 100, discount_percent = 50, price_source = 'list'"
    );
    let done = view(&desk.app, &token).await;
    assert_eq!(done["status"], "pickedUp");
    // The receipt: what was paid, not what stayed behind (#493)
    let receipt = &done["receipt"];
    assert_eq!(receipt["total"], 50.0);
    assert_eq!(receipt["items"].as_array().unwrap().len(), 1);
    assert_eq!(receipt["items"][0]["title"], "Ski");
    assert_eq!(receipt["items"][0]["listPrice"], 100.0);
    assert_eq!(receipt["items"][0]["discountPercent"], 50.0);
    assert_eq!(receipt["paymentMethod"], "cash");
    assert!(receipt["soldAt"].is_number() && receipt["number"].is_string());
    assert!(receipt.get("cashier").is_none(), "{receipt}");
    assert_eq!(reserved(&desk).await, 0);
    sweep(&desk).await;
    assert_eq!(
        subjects(&desk.mails().await, "erika@example.org").len(),
        2,
        "leaving something behind is no news"
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn parallel_requests_hold_each_item_once(db: PgPool) {
    let desk = desk(db).await;
    let (ski, _) = desk.item("Ski", 50.0).await;
    let mut own = Vec::new();
    for index in 0..8 {
        own.push(desk.item(&format!("Item {index}"), 5.0).await.0);
    }
    let requests = own.iter().enumerate().map(|(index, item)| {
        let desk = &desk;
        async move { reserve(desk, &[*item, ski], &format!("p{index}@example.org")).await }
    });
    let replies = futures::future::join_all(requests).await;
    let won = replies
        .iter()
        .filter(|r| r.status == StatusCode::OK)
        .count();
    assert_eq!(won, 1);
    for reply in replies.iter().filter(|r| r.status != StatusCode::OK) {
        assert_eq!(reply.body["code"], "reservation.itemsGone");
        assert_eq!(reply.body["params"]["titles"], "Ski");
    }
    // All or nothing: who lost the skis holds nothing else either
    assert_eq!(reserved(&desk).await, 2);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn parallel_confirmations_get_different_numbers(db: PgPool) {
    let desk = desk(db).await;
    let mut tokens = Vec::new();
    for index in 0..6 {
        let (item, _) = desk.item(&format!("Item {index}"), 5.0).await;
        let email = format!("p{index}@example.org");
        reserve(&desk, &[item], &email).await.ok();
        tokens.push(token(&desk.app, &email).await);
    }
    let replies = futures::future::join_all(
        tokens
            .iter()
            .map(|token| with_token(&desk.app, "reservations.confirm", token)),
    )
    .await;
    let mut numbers: Vec<i64> = replies
        .into_iter()
        .map(|reply| reply.ok().body["value"]["number"].as_i64().unwrap())
        .collect();
    numbers.sort_unstable();
    assert_eq!(numbers, [1, 2, 3, 4, 5, 6]);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn limits_per_person_and_client(db: PgPool) {
    let desk = desk(db).await;
    let mut items = Vec::new();
    for index in 0..26 {
        items.push(desk.item(&format!("Item {index}"), 5.0).await.0);
    }
    let code = |reply: Reply| reply.body["code"].clone();
    let too_many = reserve(&desk, &items[..21], "a@example.org").await;
    assert_eq!(code(too_many), "reservation.limit");
    reserve(&desk, &items[..15], "a@example.org").await.ok();
    // Counted over all reservations of the address
    let over = reserve(&desk, &items[15..21], "A@example.org ").await;
    assert_eq!(code(over), "reservation.limit");
    for item in &items[15..19] {
        reserve(&desk, &[*item], "a@example.org").await.ok();
    }
    let hourly = reserve(&desk, &[items[19]], "a@example.org").await;
    assert_eq!(hourly.status, StatusCode::TOO_MANY_REQUESTS);

    // One client with many addresses
    let mut refused = 0;
    for index in 0..11 {
        let body = json!({ "eventId": desk.event, "productIds": [items[19]],
            "name": "Bot", "email": format!("bot{index}@example.org") });
        let request = Request::post("/api/mutation/reservations.create")
            .header(header::CONTENT_TYPE, "application/json")
            .header("x-forwarded-for", "203.0.113.7")
            .body(Body::from(body.to_string()))
            .unwrap();
        let reply = desk.app.request(request).await;
        if reply.status == StatusCode::TOO_MANY_REQUESTS {
            refused += 1;
        }
        exec!(&desk.db, "DELETE FROM reservations WHERE name = 'Bot'");
    }
    assert_eq!(refused, 1);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn only_what_the_catalogue_offers(db: PgPool) {
    let desk = desk(db).await;
    let (ski, relation) = desk.item("Ski", 50.0).await;
    let foreign = fixtures::product(&desk.db, desk.seller, "Foreign", 5.0).await;
    let code = |reply: Reply| reply.body["code"].clone();
    let refused = |items: Vec<Uuid>| {
        let desk = &desk;
        async move { code(reserve(desk, &items, "a@example.org").await) }
    };
    assert_eq!(refused(vec![ski, foreign]).await, "notFound.product");
    assert_eq!(refused(vec![]).await, "reservation.empty");
    let bad_mail = reserve(&desk, &[ski], "nope").await;
    assert_eq!(code(bad_mail), "reservation.email");
    exec!(
        &desk.db,
        "UPDATE event_products SET status = 'announced' WHERE id = $1",
        relation
    );
    assert_eq!(refused(vec![ski]).await, "reservation.itemsGone");
    exec!(
        &desk.db,
        "UPDATE event_products SET status = 'available' WHERE id = $1",
        relation
    );

    let set = |change: Value| {
        let mut features = features();
        let new = change.as_object().unwrap().clone();
        features.as_object_mut().unwrap().extend(new);
        let desk = &desk;
        async move {
            exec!(
                &desk.db,
                "UPDATE events SET features = $2 WHERE id = $1",
                desk.event,
                features
            );
        }
    };
    let later = (Utc::now() + Duration::hours(1)).timestamp_millis();
    let earlier = (Utc::now() - Duration::hours(1)).timestamp_millis();
    for off in [
        json!({ "reservations": false }),
        json!({ "reservationsStartAt": later }),
        json!({ "reservationsEndAt": earlier }),
        // Empty: until the bazaar starts
        json!({ "reservationsEndAt": null }),
    ] {
        set(off.clone()).await;
        assert_eq!(
            refused(vec![ski]).await,
            "reservation.closed",
            "allowed with {off}"
        );
    }
    set(json!({})).await;
    exec!(
        &desk.db,
        "UPDATE events SET visibility = 'approved' WHERE id = $1",
        desk.event
    );
    assert_ne!(
        reserve(&desk, &[ski], "a@example.org").await.status,
        StatusCode::OK
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn unconfirmed_and_not_picked_up_items_are_free_again(db: PgPool) {
    let desk = desk(db).await;
    let (ski, _) = desk.item("Ski", 50.0).await;
    let (boots, _) = desk.item("Boots", 20.0).await;
    reserve(&desk, &[ski], "a@example.org").await.ok();
    let late = token(&desk.app, "a@example.org").await;
    let (kept, _) = confirmed(&desk, &[boots], "b@example.org").await;
    sweep(&desk).await;
    assert_eq!(reserved(&desk).await, 2, "nothing is over yet");

    exec!(
        &desk.db,
        "UPDATE reservations SET confirm_by = now() - interval '1 minute' WHERE email = 'a@example.org'"
    );
    // Also before the job ran
    let reply = with_token(&desk.app, "reservations.confirm", &late).await;
    assert_eq!(reply.body["code"], "reservation.over");
    sweep(&desk).await;
    assert_eq!(view(&desk.app, &late).await["status"], "expired");
    assert_eq!(reserved(&desk).await, 1);
    reserve(&desk, &[ski], "c@example.org").await.ok();

    let mut features = features();
    features["reservationsPickupUntil"] =
        json!((Utc::now() - Duration::minutes(1)).timestamp_millis());
    exec!(
        &desk.db,
        "UPDATE events SET features = $2 WHERE id = $1",
        desk.event,
        features
    );
    sweep(&desk).await;
    assert_eq!(view(&desk.app, &kept).await["status"], "expired");
    let open: i64 = scalar!(
        &desk.db,
        "SELECT count(*) FROM reservation_items i JOIN reservations r ON r.id = i.reservation_id
         WHERE r.email = 'b@example.org' AND i.released_at IS NULL"
    );
    assert_eq!(open, 0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_person_or_the_team_cancels(db: PgPool) {
    let desk = desk(db).await;
    let (ski, _) = desk.item("Ski", 50.0).await;
    let (boots, _) = desk.item("Boots", 20.0).await;
    let (token, _) = confirmed(&desk, &[ski], "a@example.org").await;
    for _ in 0..2 {
        with_token(&desk.app, "reservations.cancel", &token).await;
    }
    assert_eq!(view(&desk.app, &token).await["status"], "cancelled");
    assert_eq!(view(&desk.app, "wrong").await, Value::Null);

    // Free for the next one, who loses one item and then everything to the team
    let (token, id) = confirmed(&desk, &[ski, boots], "b@example.org").await;
    let args = json!({ "reservationId": id, "productId": boots });
    let stranger = fixtures::session(&desk.db, fixtures::user(&desk.db, "Fremd").await).await;
    let refused = desk
        .app
        .mutation("reservations.releaseItem", args.clone(), Some(&stranger))
        .await;
    assert_eq!(refused.status, StatusCode::FORBIDDEN);
    desk.app
        .mutation("reservations.releaseItem", args, Some(&desk.team))
        .await
        .ok();
    assert_eq!(reserved(&desk).await, 1);
    sweep(&desk).await;
    desk.app
        .mutation(
            "reservations.cancelForTeam",
            json!({ "reservationId": id }),
            Some(&desk.team),
        )
        .await
        .ok();
    assert_eq!(view(&desk.app, &token).await["status"], "team");
    let mails = subjects(&desk.mails().await, "b@example.org");
    assert!(mails.contains(&"Änderung an deiner Reservierung bei „Basar“".to_owned()));
    assert!(mails.contains(&"Deine Reservierung bei „Basar“ ist aufgehoben".to_owned()));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_desk_sells_a_held_item_only_on_purpose(db: PgPool) {
    let desk = desk(db).await;
    let (ski, relation) = desk.item("Ski", 50.0).await;
    let (boots, _) = desk.item("Boots", 20.0).await;
    let (_, id) = confirmed(&desk, &[ski, boots], "a@example.org").await;
    let shown = desk
        .app
        .query(
            "purchases.getCheckoutItem",
            json!({ "productId": ski, "eventId": desk.event }),
            Some(&desk.team),
        )
        .await
        .ok();
    assert_eq!(shown.body["value"]["reservation"]["number"], 1);

    let refused = desk
        .cart(json!([{ "eventProductId": relation }]), None)
        .await;
    assert_eq!(refused.status, StatusCode::CONFLICT);
    assert_eq!(refused.body["cause"]["code"], "checkout.reserved");
    assert_eq!(refused.body["cause"]["params"]["number"], "1");
    // Another reservation is no way around
    let wrong = desk
        .cart(
            json!([{ "eventProductId": relation, "releaseReservationId": Uuid::new_v4() }]),
            None,
        )
        .await;
    assert_eq!(wrong.body["cause"]["code"], "checkout.reserved");

    desk.cart(
        json!([{ "eventProductId": relation, "releaseReservationId": id }]),
        None,
    )
    .await
    .ok();
    assert!(desk.purchase(ski).await.is_some());
    assert_eq!(reserved(&desk).await, 1, "the boots stay reserved");
    sweep(&desk).await;
    sweep(&desk).await;
    let told = subjects(&desk.mails().await, "a@example.org");
    let changes = told.iter().filter(|s| s.starts_with("Änderung")).count();
    assert_eq!(changes, 1, "told once");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_unconfirmed_hold_is_named_without_a_number(db: PgPool) {
    let desk = desk(db).await;
    let (ski, relation) = desk.item("Ski", 50.0).await;
    reserve(&desk, &[ski], "a@example.org").await.ok();
    let refused = desk
        .cart(json!([{ "eventProductId": relation }]), None)
        .await;
    assert_eq!(refused.body["cause"]["code"], "checkout.beingReserved");
    // Out of time: the desk does not wait for the job
    exec!(
        &desk.db,
        "UPDATE reservations SET confirm_by = now() - interval '1 minute'"
    );
    desk.cart(json!([{ "eventProductId": relation }]), None)
        .await
        .ok();
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_sale_without_connection_beats_a_later_reservation(db: PgPool) {
    let desk = desk(db).await;
    let (ski, relation) = desk.item("Ski", 50.0).await;
    let (boots, boots_relation) = desk.item("Boots", 20.0).await;
    let (hat, hat_relation) = desk.item("Hat", 5.0).await;
    // Known when the copy was made: the copy has it
    let (picked, id) = confirmed(&desk, &[hat], "b@example.org").await;
    let copy = desk
        .app
        .query(
            "purchases.getCheckoutSnapshot",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await
        .ok()
        .body["value"]
        .clone();
    let items = copy["items"].as_array().unwrap();
    let held = |product: Uuid| {
        let item = items.iter().find(|i| i["productId"] == json!(product));
        item.unwrap()["reservation"].clone()
    };
    assert_eq!(held(hat)["number"], 1);
    assert_eq!(held(ski), Value::Null);

    // Reserved after it, and sold without connection
    let (token, _) = confirmed(&desk, &[ski, boots], "a@example.org").await;
    let sold = |relation: Uuid, extra: Value| {
        let mut item = json!({ "eventProductId": relation, "productId": ski, "title": "Kopie",
            "paid": 5.0, "priceSource": "list" });
        let extra = extra.as_object().unwrap().clone();
        item.as_object_mut().unwrap().extend(extra);
        json!({ "deskSaleId": Uuid::new_v4(), "soldAt": Utc::now().timestamp_millis(),
            "items": [item] })
    };
    let synced = desk
        .sync(json!([
            sold(relation, json!({})),
            sold(hat_relation, json!({ "reservationId": id }))
        ]))
        .await
        .ok();
    assert_eq!(
        synced.body["value"].to_string().matches("error").count(),
        0,
        "{}",
        synced.body
    );
    assert!(desk.purchase(ski).await.is_some());
    assert!(desk.purchase(hat).await.is_some());
    assert_eq!(view(&desk.app, &picked).await["status"], "pickedUp");
    let rest = view(&desk.app, &token).await;
    assert_eq!(rest["status"], "confirmed");
    assert_eq!(rest["items"][0]["releasedAs"], "sold");
    assert_eq!(rest["items"][1]["releasedAs"], Value::Null);
    sweep(&desk).await;
    let told = subjects(&desk.mails().await, "a@example.org");
    assert!(told.contains(&"Änderung an deiner Reservierung bei „Basar“".to_owned()));

    // The last item gone as well: the reservation is over
    desk.sync(json!([sold(boots_relation, json!({}))]))
        .await
        .ok();
    assert_eq!(view(&desk.app, &token).await["status"], "lost");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn offers_and_reservations_exclude_each_other(db: PgPool) {
    let desk = desk(db).await;
    let (ski, relation) = desk.item("Ski", 50.0).await;
    let (boots, _) = desk.item("Boots", 20.0).await;
    exec!(&desk.db, "UPDATE products SET accepts_offers = true");
    let buyer = fixtures::session(&desk.db, fixtures::user(&desk.db, "Buyer").await).await;
    let seller = fixtures::session(&desk.db, desk.seller).await;
    let offer = |product: Uuid| {
        let args = json!({ "productId": product, "amount": 15.0 });
        desk.app.mutation("offers.makeOffer", args, Some(&buyer))
    };
    let respond = |offer: Value| {
        let args = json!({ "offerId": offer, "accept": true });
        desk.app
            .mutation("offers.respondToOffer", args, Some(&seller))
    };
    let open = offer(ski).await.ok().body["value"].clone();
    let accepted = offer(boots).await.ok().body["value"].clone();
    respond(accepted).await.ok();
    // Promised to somebody at a price already
    let refused = reserve(&desk, &[boots], "a@example.org").await;
    assert_eq!(refused.body["code"], "reservation.itemsGone");
    let (token, _) = confirmed(&desk, &[ski], "a@example.org").await;
    assert_eq!(respond(open).await.body["code"], "offer.reserved");
    exec!(&desk.db, "DELETE FROM product_offers");
    assert_eq!(offer(ski).await.body["code"], "offer.reserved");

    // A lower price also counts for who reserved
    exec!(
        &desk.db,
        "UPDATE event_products SET discount_percent = 20 WHERE id = $1",
        relation
    );
    assert_eq!(view(&desk.app, &token).await["total"], 40.0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn returned_removed_blocked_and_deleted_items(db: PgPool) {
    let desk = desk(db).await;
    let mut items = Vec::new();
    for title in ["Returned", "Accepted", "Hidden", "Deleted"] {
        items.push(desk.item(title, 5.0).await);
    }
    let products: Vec<Uuid> = items.iter().map(|(product, _)| *product).collect();
    let (token, _) = confirmed(&desk, &products, "a@example.org").await;
    let set_status = |index: usize, status: &str| {
        desk.app.mutation(
            "eventProducts.updateProductStatus",
            json!({ "eventProductId": items[index].1, "status": status }),
            Some(&desk.team),
        )
    };
    set_status(0, "returned").await.ok();
    // Somebody comes to pick it up: taking the intake back has to wait (#469)
    let reply = set_status(1, "announced").await;
    assert_eq!(reply.body["code"], "product.undoAcceptReserved");
    let admin = fixtures::session(&desk.db, fixtures::admin(&desk.db, "Admin").await).await;
    desk.app
        .mutation(
            "moderation.hideProduct",
            json!({ "productId": products[2], "reason": "Verboten" }),
            Some(&admin),
        )
        .await
        .ok();
    let seen = view(&desk.app, &token).await;
    let released: Vec<&Value> = (0..4).map(|i| &seen["items"][i]["releasedAs"]).collect();
    assert_eq!(
        released,
        [
            &json!("returned"),
            &Value::Null,
            &json!("removed"),
            &Value::Null
        ]
    );

    // The bazaar goes: the person hears of it, the personal data goes with it
    desk.app
        .mutation(
            "events.deleteEvent",
            json!({ "id": desk.event }),
            Some(&desk.team),
        )
        .await
        .ok();
    assert_eq!(view(&desk.app, &token).await, Value::Null);
    let told = subjects(&desk.mails().await, "a@example.org");
    assert!(told.contains(&"Deine Reservierung bei „Basar“ ist aufgehoben".to_owned()));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn personal_data_is_exported_and_deleted(db: PgPool) {
    let desk = desk(db).await;
    let (ski, _) = desk.item("Ski", 50.0).await;
    let (boots, _) = desk.item("Boots", 20.0).await;
    let session = desk.app.user_session("a@example.org", false).await;
    confirmed(&desk, &[ski], "a@example.org").await;
    let export = desk
        .app
        .query("users.getExportData", json!({}), Some(&session))
        .await
        .ok();
    let exported = &export.body["value"]["reservations"][0];
    assert_eq!(exported["event"], "Basar");
    assert_eq!(exported["items"], json!(["Ski"]));

    desk.app
        .mutation("users.setDeleted", json!({}), Some(&session))
        .await;
    reserve(&desk, &[boots], "c@example.org").await.ok();
    let run = async || {
        let mut conn = desk.db.acquire().await.unwrap();
        let now = Utc::now();
        bazarpro_backend::jobs::enqueue(&mut conn, "retention.run", &json!({}), now)
            .await
            .unwrap();
        desk.app.run_jobs().await;
    };
    run().await;
    let left = || async {
        scalar!(
            &desk.db,
            "SELECT count(*) FROM reservations WHERE email = 'c@example.org'"
        )
    };
    let count: i64 = left().await;
    assert_eq!(count, 1);
    exec!(
        &desk.db,
        "UPDATE reservations SET confirm_by = now() - interval '2 days'"
    );
    sweep(&desk).await;
    run().await;
    let count: i64 = left().await;
    assert_eq!(count, 0, "nobody confirmed the address");
    exec!(
        &desk.db,
        "UPDATE events SET start_date = now() - interval '20 days', end_date = now() - interval '15 days'"
    );
    sweep(&desk).await;
    run().await;
    let count: i64 = scalar!(&desk.db, "SELECT count(*) FROM reservations");
    assert_eq!(count, 0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_switch_needs_the_catalogue_and_sensible_times(db: PgPool) {
    let desk = desk(db).await;
    exec!(
        &desk.db,
        "UPDATE events SET start_date = now() + interval '1 day', end_date = now() + interval '2 days'"
    );
    let ms = |hours: i64| (Utc::now() + Duration::hours(hours)).timestamp_millis();
    let save = async |features: Value| {
        let mut args = edit_args(&desk.app, &desk.team, desk.event).await;
        args["startDate"] = json!(ms(24));
        args["endDate"] = json!(ms(30));
        let mut all = json!({ "publicCatalog": true, "priceOffers": false,
            "reservations": true });
        let own = features.as_object().unwrap().clone();
        all.as_object_mut().unwrap().extend(own);
        args["features"] = all;
        desk.app
            .mutation("events.editEvent", args, Some(&desk.team))
            .await
    };
    let on = || async {
        let on: bool = scalar!(
            &desk.db,
            "SELECT (features->>'reservations')::bool FROM events WHERE id = $1",
            desk.event
        );
        on
    };
    save(json!({ "reservationsStartAt": ms(1), "reservationsEndAt": ms(12) }))
        .await
        .ok();
    assert!(on().await);
    for wrong in [
        json!({ "reservationsStartAt": ms(12), "reservationsEndAt": ms(1) }),
        json!({ "reservationsEndAt": ms(12), "reservationsPickupUntil": ms(11) }),
        json!({ "reservationsPickupUntil": ms(31) }),
    ] {
        let reply = save(wrong).await;
        assert_eq!(
            reply.body["code"], "event.reservationTimes",
            "{}",
            reply.body
        );
    }
    save(json!({ "publicCatalog": false })).await.ok();
    assert!(!on().await);
    save(json!({ "directSale": true })).await.ok();
    assert!(!on().await);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_moved_bazaar_takes_its_reservations_along(db: PgPool) {
    let desk = desk(db).await;
    let start = Utc::now() + Duration::days(3);
    let until = start + Duration::hours(4);
    exec!(
        &desk.db,
        "UPDATE events SET start_date = $1, end_date = $1 + interval '6 hours',
           features = features - 'reservationsEndAt' || jsonb_build_object('reservationsPickupUntil', $2::bigint)",
        start,
        until.timestamp_millis()
    );
    let (ski, _) = desk.item("Ski", 50.0).await;
    let (token, _) = confirmed(&desk, &[ski], "erika@example.org").await;
    desk.mails().await;
    let edit = async |days: i64, change: Value| {
        let mut args = edit_args(&desk.app, &desk.team, desk.event).await;
        for key in ["startDate", "endDate"] {
            args[key] = json!(args[key].as_f64().unwrap() as i64 + days * 86_400_000);
        }
        let event = desk
            .app
            .query(
                "events.getEvent",
                json!({ "id": desk.event }),
                Some(&desk.team),
            )
            .await;
        args["features"] = event.body["value"]["features"].clone();
        for (key, value) in change.as_object().unwrap() {
            args["features"][key] = value.clone();
        }
        desk.app
            .mutation("events.editEvent", args, Some(&desk.team))
            .await
    };
    let told = async || {
        desk.app.run_jobs().await;
        let mut sent = desk.app.sent.lock().unwrap();
        let mails: Vec<_> = sent
            .drain(..)
            .filter(|mail| mail.to == "erika@example.org")
            .map(|mail| mail.subject)
            .collect();
        mails
    };
    told().await;

    // 28 days, so that no change of the clocks matters more than the hour it moves
    edit(28, json!({})).await.ok();
    assert_eq!(told().await, ["Neuer Termin: Basar"]);
    let moved: f64 = scalar!(
        &desk.db,
        "SELECT (features->>'reservationsPickupUntil')::float8 FROM events"
    );
    let expected = (until + Duration::days(28)).timestamp_millis();
    assert!((moved as i64 - expected).abs() <= 3_600_000);
    sweep(&desk).await;
    assert_eq!(view(&desk.app, &token).await["status"], "confirmed");
    // Earlier again: also the old time, now after the end, comes along
    edit(-14, json!({})).await.ok();
    assert_eq!(told().await.len(), 1);

    let later = expected - 14 * 86_400_000 + 3_600_000;
    edit(0, json!({ "reservationsPickupUntil": later }))
        .await
        .ok();
    assert_eq!(told().await, ["Neue Abholzeit bei „Basar“"]);
    edit(0, json!({})).await.ok();
    assert!(told().await.is_empty(), "nothing new");

    // Not switched off while somebody comes for their items
    let off = json!({ "reservations": false, "reservationsPickupUntil": null });
    assert_eq!(edit(0, off.clone()).await.body["code"], "reservation.inUse");
    with_token(&desk.app, "reservations.cancel", &token)
        .await
        .ok();
    // Who only reserved does not count, and can no longer confirm
    let (skates, _) = desk.item("Skates", 10.0).await;
    reserve(&desk, &[skates], "late@example.org").await.ok();
    let late = self::token(&desk.app, "late@example.org").await;
    edit(0, off).await.ok();
    let refused = with_token(&desk.app, "reservations.confirm", &late).await;
    assert_eq!(refused.body["code"], "reservation.closed");
}

/// Reserving that has begun goes on when the bazaar is moved, and a time that is missing on
/// the day the clocks change is no error.
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_moved_bazaar_keeps_reservations_open(db: PgPool) {
    let desk = desk(db).await;
    // The next day without 2:30 in the morning
    let night = (30..500)
        .map(|day| (Utc::now() + Duration::days(day)).date_naive())
        .find(|day| {
            let time = day.and_hms_opt(2, 30, 0).unwrap();
            Berlin.from_local_datetime(&time).earliest().is_none()
        })
        .unwrap();
    let ends = Berlin
        .from_local_datetime(&(night - Duration::days(7)).and_hms_opt(2, 30, 0).unwrap())
        .unwrap()
        .to_utc();
    let began = (Utc::now() - Duration::days(2)).timestamp_millis();
    exec!(
        &desk.db,
        "UPDATE events SET start_date = $1, end_date = $1 + interval '6 hours',
           features = features - 'reservationsPickupUntil' || jsonb_build_object(
             'reservationsStartAt', $2::bigint, 'reservationsEndAt', $3::bigint)",
        ends + Duration::hours(6),
        began,
        ends.timestamp_millis()
    );
    let mut args = edit_args(&desk.app, &desk.team, desk.event).await;
    for key in ["startDate", "endDate"] {
        args[key] = json!(args[key].as_f64().unwrap() as i64 + 7 * 86_400_000);
    }
    desk.app
        .mutation("events.editEvent", args, Some(&desk.team))
        .await
        .ok();
    let (start, end): (f64, f64) = sqlx::query_as(
        "SELECT (features->>'reservationsStartAt')::float8,
                (features->>'reservationsEndAt')::float8 FROM events",
    )
    .fetch_one(&desk.db)
    .await
    .unwrap();
    assert_eq!(start as i64, began);
    let expected = (ends + Duration::days(7)).timestamp_millis();
    assert!((end as i64 - expected).abs() <= 3_600_000);
    let (ski, _) = desk.item("Ski", 50.0).await;
    reserve(&desk, &[ski], "erika@example.org").await.ok();
}

/// Whoever comes by the label or a shared link reserves on the page of the item (#462).
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_item_page_knows_the_reservation_times(db: PgPool) {
    let desk = desk(db).await;
    let (ski, _) = desk.item("Ski", 50.0).await;
    let at = |hours: i64| (Utc::now() + Duration::hours(hours)).timestamp_millis();
    let (start, end, until) = (at(-2), at(2), at(3));
    let listed = async || {
        desk.app
            .query("products.getProduct", json!({ "productId": ski }), None)
            .await
            .ok()
            .body["value"]["activeListing"]["features"]
            .clone()
    };
    exec!(
        &desk.db,
        "UPDATE events SET features = features || $2 WHERE id = $1",
        desk.event,
        json!({ "reservationsStartAt": start, "reservationsEndAt": end,
                "reservationsPickupUntil": until })
    );
    let features = listed().await;
    assert_eq!(features["reservations"], true, "{features}");
    let time = |key: &str| features[key].as_f64().unwrap() as i64;
    assert_eq!(time("reservationsStartAt"), start);
    assert_eq!(time("reservationsEndAt"), end);
    assert_eq!(time("reservationsPickupUntil"), until);

    exec!(
        &desk.db,
        "UPDATE events SET features = '{\"publicCatalog\": true}' WHERE id = $1",
        desk.event
    );
    let features = listed().await;
    assert_eq!(features["reservations"], false);
    assert!(features.get("reservationsEndAt").is_none(), "{features}");
}

/// Whoever has an account with the address finds the reservations again without the mails.
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_account_finds_its_reservations(db: PgPool) {
    let desk = desk(db).await;
    let (ski, _) = desk.item("Ski", 50.0).await;
    let (boots, relation) = desk.item("Boots", 20.0).await;
    let (sled, _) = desk.item("Sled", 10.0).await;
    let erika = fixtures::user(&desk.db, "Erika").await;
    let session = fixtures::session(&desk.db, erika).await;
    let stranger = fixtures::session(&desk.db, fixtures::user(&desk.db, "Fremd").await).await;
    let ask = async |function: &str, args: Value, session: Option<&str>| {
        desk.app.query(function, args, session).await.ok().body["value"].clone()
    };
    let (_, picked) = confirmed(&desk, &[ski, boots], "erika@test.example").await;
    let list = async |session: Option<&str>| {
        ask("reservations.getMine", json!({}), session)
            .await
            .as_array()
            .unwrap()
            .clone()
    };
    // Anybody can sign up with any address: only a confirmed one counts
    assert!(list(Some(&session)).await.is_empty());
    let id = json!({ "reservationId": picked });
    let one = "reservations.getMyReservation";
    assert_eq!(ask(one, id.clone(), Some(&session)).await, Value::Null);
    exec!(&desk.db, "UPDATE users SET email_verified_at = now()");

    let mine = list(Some(&session)).await;
    assert_eq!(mine.len(), 1);
    assert_eq!(mine[0]["status"], "confirmed");
    assert_eq!(mine[0]["number"], 1);
    assert_eq!(mine[0]["itemCount"], 2);
    let detail = ask(one, id.clone(), Some(&session)).await;
    assert_eq!(detail["total"], 70.0);
    for other in [None, Some(stranger.as_str())] {
        assert!(list(other).await.is_empty());
        assert_eq!(ask(one, id.clone(), other).await, Value::Null);
        for function in ["reservations.cancel", "reservations.confirm"] {
            let refused = desk.app.mutation(function, id.clone(), other).await;
            assert_eq!(refused.status, StatusCode::NOT_FOUND, "{function}");
        }
    }
    desk.cart(
        json!([{ "eventProductId": relation, "reservationId": picked }]),
        None,
    )
    .await
    .ok();
    let detail = ask(one, id, Some(&session)).await;
    assert_eq!(detail["receipt"]["total"], 20.0);
    assert_eq!(list(Some(&session)).await[0]["itemCount"], 1);

    // Confirmed and called off from the account
    reserve(&desk, &[sled], "erika@test.example").await.ok();
    let mine = list(Some(&session)).await;
    assert_eq!(mine[0]["status"], "pending", "open ones first");
    let id = json!({ "reservationId": mine[0]["_id"] });
    let number = desk
        .app
        .mutation("reservations.confirm", id.clone(), Some(&session))
        .await
        .ok();
    assert_eq!(number.body["value"]["number"], 2);
    desk.app.run_jobs().await;
    let path = format!("/my-reservations/{}", mine[0]["_id"].as_str().unwrap());
    assert!(
        desk.app
            .sent
            .lock()
            .unwrap()
            .last()
            .unwrap()
            .text
            .contains(&path)
    );
    desk.app
        .mutation("reservations.cancel", id, Some(&session))
        .await
        .ok();
    assert_eq!(list(Some(&session)).await[0]["status"], "cancelled");
}
