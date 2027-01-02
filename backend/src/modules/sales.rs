//! Sales, intake fees and payouts as sellers, organizers and receipts need them.

use std::collections::HashMap;

use chrono::{DateTime, Utc};
use rust_decimal::Decimal;
use serde::Serialize;
use serde_with::skip_serializing_none;
use sqlx::PgConnection;
use uuid::Uuid;

use super::docs::{Event, EventSeller, Purchase};
use super::features::{IntakeFeeMode, PayoutRounding, discounted_price};
use super::fee_groups::{self, SellerFees};
use crate::error::{AppError, AppResult};
use crate::money::Cents;
use crate::shape::ms;

/// Days after a bazaar for pick-up, payout and questions (settlement). Afterwards sales and
/// returns can no longer be undone; from #53 on its data is reduced to what the law needs.
pub const SETTLEMENT_DAYS: i64 = 90;

/// Refuses changes to sales and returns of a bazaar whose settlement period is over.
pub fn assert_settlement_open(event: &Event) -> AppResult<()> {
    if event.end_date + chrono::Duration::days(SETTLEMENT_DAYS) < Utc::now() {
        return Err(AppError::bad_request("event.settlementClosed"));
    }
    Ok(())
}

#[skip_serializing_none]
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaleInfo {
    /// Label price of the item
    pub list_price: Decimal,
    /// Discount at the time of sale; only for sales at the (discounted) list price
    pub discount_percent: Option<Decimal>,
    pub price_source: String,
    /// What the buyer paid
    pub total_amount: Decimal,
    /// Fee the bazaar keeps
    pub commission: Decimal,
    /// What the seller gets from the bazaar; 0 at a direct sale
    pub payout: Decimal,
    /// The buyer paid the seller at the item; the seller paid the commission at the desk
    pub direct_sale: bool,
    /// The commission is the bazaar's least one per item, not the percentage (#362)
    pub min_commission_applied: bool,
    #[serde(with = "ms")]
    pub sold_at: DateTime<Utc>,
}

pub fn list_price(purchase: &Purchase) -> Decimal {
    // Older rows have no listPrice; derive it from the discount
    purchase
        .list_price
        .unwrap_or_else(|| match purchase.discount_percent {
            // 100 % leaves no price to derive it from
            Some(percent) if !percent.is_zero() && percent < Decimal::ONE_HUNDRED => {
                (purchase.total_amount / (Decimal::ONE - percent / Decimal::ONE_HUNDRED)).cents()
            }
            _ => purchase.total_amount,
        })
}

pub fn sale_info(purchase: &Purchase) -> SaleInfo {
    SaleInfo {
        list_price: list_price(purchase),
        discount_percent: purchase.discount_percent,
        price_source: purchase
            .price_source
            .clone()
            .unwrap_or_else(|| "list".to_owned()),
        total_amount: purchase.total_amount,
        commission: purchase.commission_amount,
        payout: purchase.payout_amount,
        direct_sale: purchase.direct_sale,
        min_commission_applied: purchase.min_commission_applied,
        sold_at: purchase.created_at,
    }
}

/// The discount the price came from. An offline desk may have sold with an older one than the
/// one stored; then the price alone counts.
pub fn applied_discount(sale: &SaleInfo) -> Option<Decimal> {
    sale.discount_percent.filter(|percent| {
        sale.price_source == "list"
            && sale.total_amount < sale.list_price
            && discounted_price(sale.list_price, Some(*percent)).cents() == sale.total_amount
    })
}

/// Items the bazaar took in at intake; they pay the fee whether they sell or not, unless it
/// is only for sold ones (`IntakeFeeMode::Sold`).
pub const ACCEPTED_STATUSES: &str = "('available', 'sold', 'returned', 'donated')";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IntakeFee {
    /// Fee per item in €
    pub per_item: Decimal,
    pub items: i64,
    /// Fee in € kept from the payout
    pub total: Decimal,
}

pub const NO_FEE: IntakeFee = IntakeFee {
    per_item: Decimal::ZERO,
    items: 0,
    total: Decimal::ZERO,
};

fn fee_for(per_item: Decimal, items: i64) -> IntakeFee {
    IntakeFee {
        per_item,
        items,
        total: (per_item * Decimal::from(items)).cents(),
    }
}

/// The fee as stored at payout, so later changes of the setting do not alter old settlements.
fn stored_fee(seller: Option<&EventSeller>) -> Option<IntakeFee> {
    let seller = seller.filter(|seller| seller.payout_received)?;
    let total = seller.intake_fee?;
    let items = i64::from(seller.intake_fee_items.unwrap_or(0));
    Some(IntakeFee {
        per_item: if items > 0 {
            total / Decimal::from(items)
        } else {
            Decimal::ZERO
        },
        items,
        total,
    })
}

/// What a seller announced and handed in at the event.
#[derive(Debug, Clone, Copy, Default)]
pub struct HandedIn {
    /// Still to be handed in
    pub announced: i64,
    /// Accepted items, whatever became of them
    pub accepted: i64,
    /// Of those still at the bazaar, unsold
    pub left: i64,
    /// Marked as returned by the night's cron: nobody has handed them over yet
    pub unconfirmed: i64,
    /// When the last one was accepted
    pub accepted_at: Option<DateTime<Utc>>,
}

/// Seller, then the fields of `HandedIn` in order
type HandedInRow = (Uuid, i64, i64, i64, i64, Option<DateTime<Utc>>);

/// Items handed in per seller of the event, for the event-wide views.
pub async fn handed_in_by_seller(
    conn: &mut PgConnection,
    event_id: Uuid,
) -> sqlx::Result<HashMap<Uuid, HandedIn>> {
    let rows: Vec<HandedInRow> = sql_as!(
        fetch_all,
        conn,
        sqlx::AssertSqlSafe(format!(
            "SELECT p.vendor_id, count(*) FILTER (WHERE ep.status = 'announced'),
           count(*) FILTER (WHERE ep.status IN {ACCEPTED_STATUSES}),
           count(*) FILTER (WHERE ep.status = 'available'),
           count(*) FILTER (WHERE ep.status = 'returned' AND ep.auto_returned_at IS NOT NULL
                              AND ep.missing_at IS NULL),
           max(ep.accepted_at)
         FROM event_products ep JOIN products p ON p.id = ep.product_id
         WHERE ep.event_id = $1
         GROUP BY p.vendor_id"
        )),
        event_id
    );
    Ok(rows
        .into_iter()
        .map(
            |(seller, announced, accepted, left, unconfirmed, accepted_at)| {
                let items = HandedIn {
                    announced,
                    accepted,
                    left,
                    unconfirmed,
                    accepted_at,
                };
                (seller, items)
            },
        )
        .collect())
}

/// Intake fee of one seller, given the accepted items (see handed_in_by_seller), those sold
/// and the fees that apply to them (their group's or the bazaar's).
pub fn intake_fee_of(
    fees: &SellerFees,
    seller: Option<&EventSeller>,
    accepted_items: i64,
    sold_items: i64,
) -> IntakeFee {
    if let Some(stored) = stored_fee(seller) {
        return stored;
    }
    match fees.intake_fee {
        Some(per_item) if per_item > Decimal::ZERO => fee_for(
            per_item,
            match fees.intake_fee_mode {
                IntakeFeeMode::Sold => sold_items,
                IntakeFeeMode::Accepted | IntakeFeeMode::Prepaid => accepted_items,
            },
        ),
        _ => NO_FEE,
    }
}

/// Intake fee of one seller; counts only that seller's items.
pub async fn intake_fee_for_seller(
    conn: &mut PgConnection,
    event: &Event,
    seller_id: Uuid,
    seller: Option<&EventSeller>,
) -> sqlx::Result<IntakeFee> {
    if let Some(stored) = stored_fee(seller) {
        return Ok(stored);
    }
    let fees = fee_groups::seller_fees(&mut *conn, event, seller_id).await?;
    let Some(per_item) = fees.intake_fee.filter(|fee| *fee > Decimal::ZERO) else {
        return Ok(NO_FEE);
    };
    let items: i64 = sql_scalar!(
        fetch_one,
        conn,
        sqlx::AssertSqlSafe(match fees.intake_fee_mode {
            // A sold item may be deleted since, its purchase stays
            IntakeFeeMode::Sold =>
                "SELECT count(*) FROM purchases WHERE event_id = $1 AND seller_id = $2".to_owned(),
            IntakeFeeMode::Accepted | IntakeFeeMode::Prepaid => format!(
                "SELECT count(*) FROM event_products ep JOIN products p ON p.id = ep.product_id
         WHERE ep.event_id = $1 AND p.vendor_id = $2 AND ep.status IN {ACCEPTED_STATUSES}"
            ),
        }),
        event.id,
        seller_id
    );
    Ok(fee_for(per_item, items))
}

/// What the fee cap gives back of a seller's fees (commission and intake fee): everything
/// above it. The app computes the same (feeCapCredit, src/shared/feeCap.ts).
pub fn fee_cap_credit(fees: Decimal, cap: Option<Decimal>) -> Decimal {
    cap.map_or(Decimal::ZERO, |cap| (fees - cap).max(Decimal::ZERO))
}

/// The commission of a direct sale under the cap: at most what is left of it after the
/// commissions the seller `paid` before. The app shows the same (cappedCommission).
pub fn capped_commission(commission: Decimal, paid: Decimal, cap: Option<Decimal>) -> Decimal {
    cap.map_or(commission, |cap| {
        commission.min((cap - paid).max(Decimal::ZERO))
    })
}

/// The fee cap credit of one seller: as stored at the payout, otherwise from the setting.
pub fn fee_cap_credit_of(
    fees: &SellerFees,
    seller: Option<&EventSeller>,
    commission: Decimal,
    intake_fee: &IntakeFee,
) -> Decimal {
    if let Some(seller) = seller.filter(|seller| seller.payout_received) {
        return seller.fee_cap_credit.unwrap_or(Decimal::ZERO);
    }
    fee_cap_credit(commission + intake_fee.total, fees.max_fees_per_seller)
}

/// What a seller gets in the end, and what of it is rounding.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Payout {
    /// Negative when the seller owes the bazaar
    pub amount: Decimal,
    /// Added to it (or taken off) so no small coins are needed; 0 for a bank transfer
    pub rounding: Decimal,
}

/// The one calculation of a payout: sales minus commission (`sales`), minus the intake fee,
/// plus what the cap gives back and what was paid before (`prepaid`), rounded for cash. A
/// settled seller keeps the rounding of the settlement.
pub fn payout_of(
    rounding: Option<PayoutRounding>,
    seller: Option<&EventSeller>,
    sales: Decimal,
    intake_fee: &IntakeFee,
    fee_cap_credit: Decimal,
    prepaid: Decimal,
    by_transfer: bool,
) -> Payout {
    let exact = sales - intake_fee.total + fee_cap_credit + prepaid;
    let rounding = match seller.filter(|seller| seller.payout_received) {
        Some(seller) => seller.payout_rounding.unwrap_or_default(),
        None if by_transfer => Decimal::ZERO,
        None => rounding.map_or(Decimal::ZERO, |rule| rule.apply(exact) - exact),
    };
    Payout {
        amount: exact + rounding,
        rounding,
    }
}

/// What a seller still has to pay when handing in, at a bazaar with prepaid fees: the fee for
/// the items taken in, at most the cap, minus what was paid.
pub fn prepaid_fee_due(fees: &SellerFees, intake_fee: &IntakeFee, prepaid: Decimal) -> Decimal {
    if fees.intake_fee_mode != IntakeFeeMode::Prepaid {
        return Decimal::ZERO;
    }
    let fee = fees
        .max_fees_per_seller
        .map_or(intake_fee.total, |cap| intake_fee.total.min(cap));
    (fee - prepaid).max(Decimal::ZERO)
}

/// Commissions the seller paid at the desk for direct sales of the event so far.
pub async fn direct_commission_paid(
    conn: &mut PgConnection,
    event_id: Uuid,
    seller_id: Uuid,
) -> sqlx::Result<Decimal> {
    let _sql = crate::bench_timing::sql();
    sqlx::query_scalar(
        "SELECT COALESCE(sum(commission_amount), 0) FROM purchases
         WHERE event_id = $1 AND seller_id = $2 AND direct_sale",
    )
    .bind(event_id)
    .bind(seller_id)
    .fetch_one(conn)
    .await
}

/// Holds a lock on the fee cap of one seller until the transaction ends, so two desks
/// selling for the same seller cannot both take the rest of the cap. Desks selling for
/// other sellers do not wait.
pub async fn lock_seller_fees(
    conn: &mut PgConnection,
    event_id: Uuid,
    seller_id: Uuid,
) -> sqlx::Result<()> {
    lock_fees_of_sellers(conn, event_id, &[seller_id]).await
}

/// `lock_seller_fees` for several sellers, in the order given: sorted by the caller, so two
/// of these do not wait for each other.
pub async fn lock_fees_of_sellers(
    conn: &mut PgConnection,
    event_id: Uuid,
    sellers: &[Uuid],
) -> sqlx::Result<()> {
    sql_exec!(
        conn,
        "SELECT pg_advisory_xact_lock(hashtextextended($1::text || ':' || s.id::text, 301))
         FROM unnest($2::uuid[]) AS s (id)",
        event_id,
        sellers
    );
    Ok(())
}

/// A direct sale as the cap needs it.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct DirectSale {
    /// Full commission without the cap
    pub full: Decimal,
    /// The commission booked (counts towards the cap)
    pub commission: Decimal,
    /// What the desk took: the commission, less what is still owed at the settlement
    pub taken: Decimal,
}

/// After a direct sale of the seller is undone: the room it leaves under the cap goes to
/// the later sales that were capped, in booking order, up to their full commission. What
/// the desk did not take for it stays owed and is settled at the payout (a negative payout
/// of that sale). A commission never goes down here, and the sum never exceeds the cap.
pub fn recap_direct_sales(sales: &[DirectSale], cap: Option<Decimal>) -> Vec<Decimal> {
    let Some(cap) = cap else {
        return sales
            .iter()
            .map(|sale| sale.full.max(sale.commission))
            .collect();
    };
    let booked: Decimal = sales.iter().map(|sale| sale.commission).sum();
    let mut room = (cap - booked).max(Decimal::ZERO);
    sales
        .iter()
        .map(|sale| {
            let more = (sale.full - sale.commission).max(Decimal::ZERO).min(room);
            room -= more;
            sale.commission + more
        })
        .collect()
}

/// Re-applies the cap to the seller's direct sales of the event (see recap_direct_sales).
pub async fn recap_seller_direct_sales(
    conn: &mut PgConnection,
    event: &Event,
    seller_id: Uuid,
) -> sqlx::Result<()> {
    let fees = fee_groups::seller_fees(&mut *conn, event, seller_id).await?;
    let cap = fees.max_fees_per_seller;
    if cap.is_none() {
        return Ok(());
    }
    let rows: Vec<(Uuid, Decimal, Decimal, Decimal)> = sql_as!(
        fetch_all,
        &mut *conn,
        "SELECT id, total_amount, commission_amount, payout_amount FROM purchases
         WHERE event_id = $1 AND seller_id = $2 AND direct_sale ORDER BY created_at, id",
        event.id,
        seller_id
    );
    let sales: Vec<DirectSale> = rows
        .iter()
        .map(|(_, total, commission, payout)| DirectSale {
            full: fees.commission_of(*total).unwrap_or(*commission),
            commission: *commission,
            taken: commission + payout,
        })
        .collect();
    let due = recap_direct_sales(&sales, cap);
    for ((id, ..), (sale, due)) in rows.iter().zip(sales.iter().zip(due)) {
        if due != sale.commission {
            sql_exec!(
                &mut *conn,
                "UPDATE purchases SET commission_amount = $2, payout_amount = $3 WHERE id = $1",
                id,
                due,
                sale.taken - due
            );
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn euro(cents: i64) -> Decimal {
        Decimal::new(cents, 2)
    }

    #[test]
    fn the_cap_gives_back_what_is_above_it() {
        assert_eq!(fee_cap_credit(euro(3500), None), Decimal::ZERO);
        assert_eq!(fee_cap_credit(euro(1500), Some(euro(2000))), Decimal::ZERO);
        assert_eq!(fee_cap_credit(euro(2000), Some(euro(2000))), Decimal::ZERO);
        assert_eq!(fee_cap_credit(euro(3550), Some(euro(2000))), euro(1550));
        // A cap of 0 waives every fee
        assert_eq!(fee_cap_credit(euro(300), Some(Decimal::ZERO)), euro(300));
    }

    #[test]
    fn direct_sales_pay_commission_up_to_the_cap() {
        assert_eq!(capped_commission(euro(1400), euro(0), None), euro(1400));
        assert_eq!(
            capped_commission(euro(1400), euro(0), Some(euro(2000))),
            euro(1400)
        );
        assert_eq!(
            capped_commission(euro(1400), euro(1400), Some(euro(2000))),
            euro(600)
        );
        assert_eq!(
            capped_commission(euro(1400), euro(2000), Some(euro(2000))),
            Decimal::ZERO
        );
        // Paid more before the cap was lowered: nothing more, never a refund
        assert_eq!(
            capped_commission(euro(500), euro(2500), Some(euro(2000))),
            Decimal::ZERO
        );
    }

    #[test]
    fn capped_direct_sales_and_the_settlement_agree() {
        // Three direct sales of 14 € commission each, cap 20 €, intake fee 3 €
        let cap = Some(euro(2000));
        let mut paid = Decimal::ZERO;
        for _ in 0..3 {
            paid += capped_commission(euro(1400), paid, cap);
        }
        assert_eq!(paid, euro(2000));
        // The intake fee is waived at the payout: all fees stay at the cap
        assert_eq!(fee_cap_credit(paid + euro(300), cap), euro(300));
    }

    #[test]
    fn undoing_a_sale_makes_later_sales_owe_their_commission() {
        let cap = Some(euro(2000));
        let sale = |full, commission| DirectSale {
            full: euro(full),
            commission: euro(commission),
            taken: euro(commission),
        };
        // Sale A (14 €) was undone; sale B was capped to 6 € and owes 14 € again
        assert_eq!(
            recap_direct_sales(&[sale(1400, 600)], cap),
            vec![euro(1400)]
        );
        // Two later sales: the room is shared in booking order
        assert_eq!(
            recap_direct_sales(&[sale(1400, 600), sale(1400, 0)], cap),
            vec![euro(1400), euro(600)]
        );
        // A sale with its full commission keeps it; the sum stays at the cap
        let due = recap_direct_sales(&[sale(900, 600), sale(500, 0), sale(1000, 1000)], cap);
        assert_eq!(due, vec![euro(900), euro(100), euro(1000)]);
        assert_eq!(due.iter().sum::<Decimal>(), euro(2000));
        // Nothing to fill: commissions stay as they are, never lower
        assert_eq!(
            recap_direct_sales(&[sale(1400, 1400)], cap),
            vec![euro(1400)]
        );
        assert_eq!(
            recap_direct_sales(&[sale(1400, 600)], None),
            vec![euro(1400)]
        );
    }
}
