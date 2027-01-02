//! Fees paid when handing in (`features.intakeFeeMode` = prepaid): the team takes the fee per
//! item at the intake instead of keeping it from the payout, so sellers who sell nothing owe
//! nothing in the end. What was paid counts in the settlement (`sales::payout_of`): too much
//! goes back with the payout, too little is kept from it.

use std::collections::HashMap;

use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use sqlx::PgConnection;
use uuid::Uuid;

use super::docs;
use super::event_roles::{
    Permission, assert_vendor_not_paid_out, load_vendors_with_calculations, require_any_permission,
};
use super::features::IntakeFeeMode;
use super::sales::assert_settlement_open;
use crate::error::{AppError, AppResult};
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::Id;

pub fn register(registry: &mut Registry) {
    register!(registry, Mutation "feePayments.collect" => collect);
    register!(registry, Mutation "feePayments.undo" => undo);
}

/// Whoever takes the items in stands at the table where the fee is paid, and whoever settles
/// may put it right later.
const COLLECTORS: [Permission; 2] = [Permission::Intake, Permission::Payout];

/// What the sellers of an event paid in advance, all of them or just this one.
pub async fn paid_by_seller(
    conn: &mut PgConnection,
    event: Uuid,
    seller: Option<Uuid>,
) -> sqlx::Result<HashMap<Uuid, Decimal>> {
    let rows: Vec<(Uuid, Decimal)> = sql_as!(
        fetch_all,
        conn,
        "SELECT user_id, sum(amount) FROM fee_payments
         WHERE event_id = $1 AND ($2::uuid IS NULL OR user_id = $2) GROUP BY user_id",
        event,
        seller
    );
    Ok(rows.into_iter().collect())
}

/// What one seller paid in advance
pub async fn paid_by(conn: &mut PgConnection, event: Uuid, seller: Uuid) -> sqlx::Result<Decimal> {
    Ok(paid_by_seller(conn, event, Some(seller))
        .await?
        .remove(&seller)
        .unwrap_or_default())
}

/// The part of it that went into the cash box
pub async fn paid_in_cash(conn: &mut PgConnection, event: Uuid) -> sqlx::Result<Decimal> {
    Ok(sql_scalar!(
        fetch_one,
        conn,
        "SELECT COALESCE(sum(amount), 0) FROM fee_payments WHERE event_id = $1 AND method = 'cash'",
        event
    ))
}

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
enum Method {
    Cash,
    /// Already on the organizer's account
    Transfer,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CollectArgs {
    event_id: Id,
    seller_id: Id,
    /// What the team saw as due: refused when an item came or went meanwhile
    amount: Decimal,
    method: Method,
    /// The cash register the money goes into
    register_id: Option<Id>,
}

#[derive(Serialize)]
struct Collected {
    amount: Decimal,
}

/// The seller paid what is due for the items taken in so far.
async fn collect(ctx: &mut Ctx, args: CollectArgs) -> AppResult<Collected> {
    let (event_id, seller) = (args.event_id.0, args.seller_id.0);
    let by = require_any_permission(ctx, event_id, &COLLECTORS, "feePayment.staffOnly").await?;
    let event = docs::require_event(ctx, event_id).await?;
    if event.resolved_features().intake_fee_mode != IntakeFeeMode::Prepaid {
        return Err(AppError::bad_request("feePayment.notPrepaid"));
    }
    assert_settlement_open(&event)?;
    assert_vendor_not_paid_out(ctx.conn(), event_id, seller).await?;
    let due = load_vendors_with_calculations(ctx, event_id)
        .await?
        .into_iter()
        .find(|vendor| vendor.user.id == seller)
        .ok_or_else(|| AppError::bad_request("seller.notSeller"))?
        .prepaid_fee_due;
    if due.is_zero() {
        return Err(AppError::bad_request("feePayment.nothingDue"));
    }
    if due != args.amount {
        return Err(AppError::coded(
            axum::http::StatusCode::CONFLICT,
            "feePayment.changed",
            &[],
        ));
    }
    sql_exec!(
        ctx.conn(),
        "INSERT INTO fee_payments (event_id, user_id, amount, method, created_by, register_id)
         VALUES ($1, $2, $3, $4, $5, booking_register($1, $6))",
        event_id,
        seller,
        due,
        match args.method {
            Method::Cash => "cash",
            Method::Transfer => "transfer",
        },
        by,
        args.register_id.map(|id| id.0)
    );
    ctx.touch(Topic::Event(event_id));
    ctx.touch(Topic::User(seller));
    Ok(Collected { amount: due })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct UndoArgs {
    event_id: Id,
    seller_id: Id,
}

/// The fee was not paid after all, or went back: everything noted for the seller goes.
async fn undo(ctx: &mut Ctx, args: UndoArgs) -> AppResult<()> {
    let (event_id, seller) = (args.event_id.0, args.seller_id.0);
    require_any_permission(ctx, event_id, &COLLECTORS, "feePayment.staffOnly").await?;
    assert_vendor_not_paid_out(ctx.conn(), event_id, seller).await?;
    sql_exec!(
        ctx.conn(),
        "DELETE FROM fee_payments WHERE event_id = $1 AND user_id = $2",
        event_id,
        seller
    );
    ctx.touch(Topic::Event(event_id));
    ctx.touch(Topic::User(seller));
    Ok(())
}
