//! When the fee per item is due: for every item, only for sold ones, or paid when handing in.

use crate::common;

use common::desk::Desk;
use common::fixtures;
use serde_json::{Value, json};
use sqlx::PgPool;

async fn desk(db: &PgPool, mode: &str) -> Desk {
    let features = json!({ "intakeFee": 1, "intakeFeeMode": mode });
    let desk = Desk::new(db.clone(), features).await;
    fixtures::event_seller(db, desk.event, desk.seller, 1, false).await;
    desk
}

async fn vendor(desk: &Desk) -> Value {
    let args = json!({ "eventId": desk.event });
    let name = "eventRoles.getVendorsForEvent";
    let reply = desk.app.query(name, args, Some(&desk.team)).await.ok();
    reply.body["value"]
        .as_array()
        .unwrap()
        .iter()
        .find(|vendor| vendor["_id"] == json!(desk.seller))
        .unwrap()
        .clone()
}

async fn collect(desk: &Desk, amount: f64, method: &str) -> common::Reply {
    let args = json!({
        "eventId": desk.event, "sellerId": desk.seller, "amount": amount, "method": method,
    });
    desk.app
        .mutation("feePayments.collect", args, Some(&desk.team))
        .await
}

async fn settle(desk: &Desk) {
    let args = json!({ "eventId": desk.event, "vendorUserId": desk.seller });
    desk.app
        .mutation("eventSeller.settleVendor", args, Some(&desk.team))
        .await
        .ok();
}

async fn summary(desk: &Desk) -> Value {
    let name = "events.getEventFinancialSummary";
    let args = json!({ "eventId": desk.event });
    desk.app.query(name, args, Some(&desk.team)).await.ok().body["value"].clone()
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn only_sold_items_cost_the_fee(db: PgPool) {
    let desk = desk(&db, "sold").await;
    let (_, ball) = desk.item("Ball", 10.0).await;
    desk.item("Helm", 10.0).await;
    let row = vendor(&desk).await;
    // Nothing sold: nothing to pay, whatever was handed in
    assert_eq!(row["intakeFee"]["total"], 0.0);
    assert_eq!(row["settlement"], "itemsLeft");
    desk.sell(json!({ "eventProductId": ball })).await.ok();
    let row = vendor(&desk).await;
    assert_eq!(
        row["intakeFee"],
        json!({ "perItem": 1.0, "items": 1, "total": 1.0 })
    );
    assert_eq!(row["payout"], 8.0);
    settle(&desk).await;
    assert_eq!(vendor(&desk).await["payout"], 8.0);
    let reply = collect(&desk, 1.0, "cash").await;
    assert_eq!(reply.body["code"], "feePayment.notPrepaid");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn who_paid_in_advance_and_sold_nothing_is_done(db: PgPool) {
    let desk = desk(&db, "prepaid").await;
    let (_, ball) = desk.item("Ball", 10.0).await;
    desk.item("Helm", 10.0).await;
    assert_eq!(vendor(&desk).await["prepaidFeeDue"], 2.0);
    // The team saw another amount
    let reply = collect(&desk, 1.0, "cash").await;
    assert_eq!(reply.body["code"], "feePayment.changed");
    collect(&desk, 2.0, "cash").await.ok();
    let row = vendor(&desk).await;
    assert_eq!(
        (&row["prepaidFee"], &row["prepaidFeeDue"]),
        (&json!(2.0), &json!(0.0))
    );
    assert_eq!(
        (&row["payout"], &row["settlement"]),
        (&json!(0.0), &json!("itemsLeft"))
    );
    assert_eq!(row["hasMoney"], false);
    let reply = collect(&desk, 0.0, "cash").await;
    assert_eq!(reply.body["code"], "feePayment.nothingDue");
    assert_eq!(summary(&desk).await["cashInHandSoll"], 2.0);

    // A third item later: only its fee is due; that one came by transfer
    desk.item("Rad", 10.0).await;
    assert_eq!(vendor(&desk).await["prepaidFeeDue"], 1.0);
    collect(&desk, 1.0, "transfer").await.ok();
    assert_eq!(summary(&desk).await["cashInHandSoll"], 2.0);
    assert_eq!(summary(&desk).await["totalPrepaidFees"], 3.0);

    // Sold: the fee is not taken twice
    desk.sell(json!({ "eventProductId": ball })).await.ok();
    assert_eq!(vendor(&desk).await["payout"], 9.0);
    settle(&desk).await;
    assert_eq!(vendor(&desk).await["payout"], 9.0);
    // 2 € fee and 10 € for the ball in, 9 € out
    assert_eq!(summary(&desk).await["cashInHandSoll"], 3.0);
    let reply = desk
        .app
        .mutation(
            "feePayments.undo",
            json!({ "eventId": desk.event, "sellerId": desk.seller }),
            Some(&desk.team),
        )
        .await;
    assert_eq!(reply.body["code"], "seller.paidOutUndoFirst");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_fee_not_paid_in_advance_is_kept_from_the_payout(db: PgPool) {
    let desk = desk(&db, "prepaid").await;
    let (_, ball) = desk.item("Ball", 10.0).await;
    collect(&desk, 1.0, "cash").await.ok();
    desk.app
        .mutation(
            "feePayments.undo",
            json!({ "eventId": desk.event, "sellerId": desk.seller }),
            Some(&desk.team),
        )
        .await
        .ok();
    desk.sell(json!({ "eventProductId": ball })).await.ok();
    assert_eq!(vendor(&desk).await["payout"], 8.0);
}
