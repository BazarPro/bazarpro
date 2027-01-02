//! Cash registers: change money, whose takings, handover between shifts, counting.

use crate::common;

use common::Reply;
use common::desk::Desk;
use common::fixtures;
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

async fn change(desk: &Desk, name: &str, mut args: Value, session: &str) -> Reply {
    args["eventId"] = json!(desk.event);
    let name = format!("cashRegisters.{name}");
    desk.app.mutation(&name, args, Some(session)).await
}

async fn ask(desk: &Desk, name: &str, session: &str) -> Reply {
    let args = json!({ "eventId": desk.event });
    let name = format!("cashRegisters.{name}");
    desk.app.query(&name, args, Some(session)).await
}

async fn summary(desk: &Desk) -> Value {
    let reply = ask(desk, "getSummary", &desk.team).await.ok();
    reply.body["value"].clone()
}

async fn register(desk: &Desk, name: &str, float: f64) -> Value {
    let args = json!({ "name": name, "openingFloat": float });
    let reply = change(desk, "save", args, &desk.team).await.ok();
    reply.body["value"].clone()
}

async fn sell(desk: &Desk, title: &str, price: f64, method: &str, register: Option<&Value>) {
    let (_, relation) = desk.item(title, price).await;
    let mut args = json!({ "items": [{ "eventProductId": relation }], "paymentMethod": method });
    if let Some(register) = register {
        args["registerId"] = register.clone();
    }
    desk.app
        .mutation("purchases.sellProducts", args, Some(&desk.team))
        .await
        .ok();
}

async fn helper(desk: &Desk, name: &str, permissions: &[&str]) -> String {
    let user = fixtures::user(&desk.db, name).await;
    fixtures::role(&desk.db, desk.event, user, "coorganizer").await;
    exec!(
        &desk.db,
        "UPDATE event_roles SET permissions = $3 WHERE event_id = $1 AND user_id = $2",
        desk.event,
        user,
        permissions
            .iter()
            .map(|p| p.to_string())
            .collect::<Vec<_>>()
    );
    fixtures::session(&desk.db, user).await
}

async fn in_hand(desk: &Desk) -> Value {
    let args = json!({ "eventId": desk.event });
    let name = "events.getEventFinancialSummary";
    let reply = desk.app.query(name, args, Some(&desk.team)).await.ok();
    reply.body["value"]["cashInHandSoll"].clone()
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn with_one_register_everything_belongs_to_it(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    fixtures::event_seller(&db, desk.event, desk.seller, 1, false).await;
    sell(&desk, "Before", 10., "cash", None).await;
    let before = summary(&desk).await;
    assert_eq!(before["registers"], json!([]));
    assert_eq!(before["unassigned"]["cash"], 10.);
    assert_eq!(before["totalExpected"], 10.);

    let till = register(&desk, "Kasse", 150.).await;
    sell(&desk, "After", 20., "cash", None).await;
    sell(&desk, "Card", 40., "card", None).await;
    let now = summary(&desk).await;
    let one = &now["registers"][0];
    assert_eq!(one["_id"], till);
    assert_eq!((&one["cash"], &one["card"]), (&json!(30.), &json!(40.)));
    assert_eq!(one["purchases"], 3);
    assert_eq!(one["expected"], 180.);
    assert!(now.get("unassigned").is_none());

    // The seller gets 63 € of the 70 € from the till
    let args = json!({ "eventId": desk.event, "vendorUserId": desk.seller });
    desk.app
        .mutation("eventSeller.settleVendor", args.clone(), Some(&desk.team))
        .await
        .ok();
    let paid = summary(&desk).await;
    assert_eq!(paid["registers"][0]["paidOut"], 63.);
    assert_eq!(paid["totalExpected"], 117.);
    assert_eq!(paid["totalFloat"], 150.);
    assert_eq!(in_hand(&desk).await, -33.);
    let name = "eventSeller.unmarkVendorPayoutReceived";
    desk.app.mutation(name, args, Some(&desk.team)).await.ok();
    assert_eq!(summary(&desk).await["registers"][0]["paidOut"], 0.);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn several_registers_keep_their_money_apart(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let first = register(&desk, "Kasse 1", 100.).await;
    let second = register(&desk, "Kasse 2", 50.5).await;
    sell(&desk, "One", 10., "cash", Some(&first)).await;
    sell(&desk, "Two", 20., "cash", Some(&second)).await;
    sell(&desk, "None", 5., "cash", None).await;
    // A desk that names a register that is gone still sells
    sell(&desk, "Gone", 7., "cash", Some(&json!(Uuid::new_v4()))).await;
    let (product, relation) = desk.item("Offline", 30.).await;
    let sale = json!({
        "deskSaleId": Uuid::new_v4(), "soldAt": chrono::Utc::now().timestamp_millis(),
        "registerId": second,
        "items": [{ "eventProductId": relation, "productId": product, "title": "Offline",
                    "paid": 30, "priceSource": "list" }],
    });
    desk.sync(json!([sale])).await.ok();

    let all = summary(&desk).await;
    let expected = |i: usize| all["registers"][i]["expected"].clone();
    assert_eq!((expected(0), expected(1)), (json!(110.), json!(100.5)));
    assert_eq!(all["unassigned"]["cash"], 12.);
    assert_eq!(all["totalExpected"], 222.5);
    assert_eq!(in_hand(&desk).await, 72.);

    // What was booked at a register keeps it
    let args = json!({ "registerId": first });
    let reply = change(&desk, "remove", args, &desk.team).await;
    assert_eq!(reply.body["code"], "register.used");
    let spare = register(&desk, "Kasse 3", 0.).await;
    let args = json!({ "registerId": spare });
    change(&desk, "remove", args, &desk.team).await.ok();
    for (name, float, code) in [
        (" ", 0., "register.invalidName"),
        ("kasse 1", 0., "register.nameTaken"),
        ("Kasse 4", -1., "register.invalidAmount"),
        ("Kasse 4", 1.005, "register.invalidAmount"),
    ] {
        let args = json!({ "name": name, "openingFloat": float });
        let reply = change(&desk, "save", args, &desk.team).await;
        assert_eq!(reply.body["code"], code, "{name} {float}");
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_next_shift_takes_the_register_over(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let first = register(&desk, "Kasse 1", 0.).await;
    let second = register(&desk, "Kasse 2", 0.).await;
    let anna = helper(&desk, "Anna", &["sale"]).await;
    let ben = helper(&desk, "Ben", &["payout"]).await;
    let nobody = helper(&desk, "Return", &["return"]).await;
    let take = |register: &Value| json!({ "registerId": register });
    change(&desk, "take", take(&first), &anna).await.ok();
    sell(&desk, "Anna's", 10., "cash", Some(&first)).await;
    change(&desk, "take", take(&first), &ben).await.ok();
    sell(&desk, "Ben's", 25., "card", Some(&first)).await;

    let seen = ask(&desk, "list", &ben).await.ok().body["value"].clone();
    assert_eq!(seen[0]["holder"], "Ben");
    assert_eq!(seen[0]["mine"], true);
    assert_eq!(seen[1]["mine"], false);
    assert!(seen[1].get("holder").is_none());
    assert_eq!(
        ask(&desk, "list", &anna).await.ok().body["value"][0]["mine"],
        false
    );

    let all = summary(&desk).await;
    let shifts = all["registers"][0]["shifts"].as_array().unwrap();
    let of = |i: usize| (shifts[i]["name"].clone(), shifts[i]["taken"].clone());
    assert_eq!(of(0), (json!("Ben"), json!(25.)));
    assert_eq!(of(1), (json!("Anna"), json!(10.)));
    assert!(shifts[0].get("endedAt").is_none() && shifts[1].get("endedAt").is_some());

    // One person, one register
    change(&desk, "take", take(&second), &ben).await.ok();
    change(&desk, "leave", take(&second), &ben).await.ok();
    let seen = ask(&desk, "list", &ben).await.ok().body["value"].clone();
    assert!(seen[0].get("holder").is_none() && seen[1].get("holder").is_none());

    // The amounts and the setup need the right to the cash summary
    assert_eq!(ask(&desk, "getSummary", &anna).await.status, 403);
    assert_eq!(ask(&desk, "list", &nobody).await.status, 403);
    let args = json!({ "name": "Mine", "openingFloat": 0 });
    assert_eq!(change(&desk, "save", args, &anna).await.status, 403);
    let args = json!({ "registerId": first, "amount": 1 });
    assert_eq!(change(&desk, "count", args, &anna).await.status, 403);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_count_keeps_what_was_expected_then(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let till = register(&desk, "Kasse", 50.).await;
    sell(&desk, "One", 10., "cash", None).await;
    let args = json!({ "registerId": till, "amount": 58.5 });
    change(&desk, "count", args, &desk.team).await.ok();
    sell(&desk, "Later", 20., "cash", None).await;
    let one = summary(&desk).await["registers"][0].clone();
    assert_eq!(one["counted"]["amount"], 58.5);
    assert_eq!(one["counted"]["expected"], 60.);
    assert_eq!(one["counted"]["by"], "Orga");
    assert_eq!(one["expected"], 80.);
    let args = json!({ "registerId": till });
    change(&desk, "count", args, &desk.team).await.ok();
    assert!(
        summary(&desk).await["registers"][0]
            .get("counted")
            .is_none()
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn fees_paid_at_the_intake_go_into_the_named_register(db: PgPool) {
    let features = json!({ "intakeFee": 1, "intakeFeeMode": "prepaid" });
    let desk = Desk::new(db.clone(), features).await;
    fixtures::event_seller(&db, desk.event, desk.seller, 1, false).await;
    let cash_desk = register(&desk, "Kasse", 0.).await;
    let intake = register(&desk, "Annahme", 20.).await;
    desk.item("Ball", 10.).await;
    let args = json!({
        "eventId": desk.event, "sellerId": desk.seller, "amount": 1, "method": "cash",
        "registerId": intake,
    });
    desk.app
        .mutation("feePayments.collect", args, Some(&desk.team))
        .await
        .ok();
    // Nothing sold: the euro stays, the payout is 0 €
    let args =
        json!({ "eventId": desk.event, "vendorUserId": desk.seller, "registerId": cash_desk });
    desk.app
        .mutation("eventSeller.settleVendor", args, Some(&desk.team))
        .await
        .ok();
    let all = summary(&desk).await;
    assert_eq!(all["registers"][0]["expected"], 0.);
    assert_eq!(all["registers"][1]["expected"], 21.);
}
