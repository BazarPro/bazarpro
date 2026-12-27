//! The purchases of a bazaar as receipts (#433): found again by their number or by an item
//! and shown or printed once more. Reading only, nothing is booked.
//!
//! A purchase is a desk sale (desk_sales) with all its items. Sales from before 0011 have
//! none: each of their items is a receipt of its own, never put together by the time. The
//! number comes from the ID, which the desk gives out, so it is the same on every device.

use chrono::{DateTime, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use serde_with::skip_serializing_none;
use uuid::Uuid;

use super::docs;
use super::event_roles::{Permission, team_permissions};
use crate::error::{AppError, AppResult};
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::{Id, ms, ms_opt};

pub fn register(registry: &mut Registry) {
    register!(registry, Query "receipts.list" => list);
    register!(registry, Query "receipts.get" => get);
    register!(registry, Query "receipts.getPeople" => get_people);
}

const PAGE_SIZE: i64 = 30;
/// Longer than any title; a search is no upload
const MAX_SEARCH_LENGTH: usize = 200;

/// "7F3A-92C1": the first 8 digits of the ID, short enough to read out and to type.
pub fn receipt_number(id: Uuid) -> String {
    let digits = id.simple().to_string().to_uppercase();
    format!("{}-{}", &digits[..4], &digits[4..8])
}

/// The digits of a receipt number as typed: with or without the dash, "Nr." or spaces.
/// None when it cannot be one, e.g. a title. Three digits are the least, so that a word
/// like "ab" does not find half the list.
fn number_digits(search: &str) -> Option<String> {
    let text = search.trim().to_lowercase();
    let text = text.strip_prefix("nr").unwrap_or(&text);
    let digits: String = text
        .chars()
        .filter(|c| !matches!(c, ' ' | '-' | '.' | '#' | ':'))
        .collect();
    (digits.len() >= 3 && digits.chars().all(|c| c.is_ascii_hexdigit())).then_some(digits)
}

/// Whoever sells or keeps the books of the bazaar may see its purchases.
async fn require_receipts(ctx: &mut Ctx, event: Uuid) -> AppResult<()> {
    let user = ctx.require_user()?;
    ctx.read(Topic::Event(event));
    let permissions = team_permissions(ctx.conn(), event, user)
        .await?
        .ok_or_else(|| AppError::forbidden("auth.forbidden"))?;
    if !permissions.contains(&Permission::Sale) && !permissions.contains(&Permission::CashSummary) {
        return Err(AppError::forbidden("helper.sale"));
    }
    Ok(())
}

/// Every item sold at the event `$1`, also the undone ones, with the receipt it is on.
///
/// `list_price`, `discount_percent` and `price_source` say how the price came about; of an
/// undone sale only the price is kept.
const LINES: &str = "SELECT COALESCE(desk_sale_id, id) AS receipt, desk_sale_id IS NULL AS single,
           product_id, COALESCE(product_title, '') AS title, seller_number,
           total_amount AS amount, direct_sale, payment_method, created_at AS sold_at,
           NULL::timestamptz AS cancelled_at, list_price, discount_percent,
           price_source::text AS price_source, seller_id
    FROM purchases WHERE event_id = $1
    UNION ALL
    SELECT COALESCE(desk_sale_id, purchase_id), desk_sale_id IS NULL, NULL, title, seller_number,
           amount, direct_sale, payment_method, sold_at, cancelled_at, NULL, NULL, NULL,
           (SELECT s.user_id FROM event_sellers s
            WHERE s.event_id = sale_cancellations.event_id AND s.number = seller_number)
    FROM sale_cancellations WHERE event_id = $1";

/// Why the buyer paid less than the label says (#489), of a line with its price as `amount`:
/// `list_price` with `discount_percent`, or that the price was `agreed`.
const WHY_LESS: &str = "CASE WHEN list_price > amount THEN list_price END AS list_price,
           -- An offline desk may have sold with an older discount than the one stored
           CASE WHEN list_price > amount AND price_source = 'list'
                  AND round(list_price * (1 - discount_percent / 100), 2) = amount
             THEN discount_percent END AS discount_percent,
           CASE WHEN list_price > amount AND price_source <> 'list' THEN true END AS agreed";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ListArgs {
    event_id: Id,
    /// A receipt number, its beginning, or part of an item's title
    search: Option<String>,
    /// Only what this person sold
    cashier_id: Option<Id>,
    /// Only what no cashier is known for (`insights.getCashiers`)
    unassigned: Option<bool>,
    /// Only purchases with an item of this seller
    seller_id: Option<Id>,
    page: Option<i64>,
}

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct ReceiptRow {
    #[serde(rename = "_id")]
    id: Uuid,
    #[sqlx(default)]
    number: String,
    /// An item from before purchases were recorded: what else was bought is not known
    single: bool,
    #[serde(with = "ms")]
    sold_at: DateTime<Utc>,
    cashier: Option<String>,
    /// To show what else they sold
    cashier_id: Option<Uuid>,
    /// Items that were not undone
    items: i64,
    cancelled: i64,
    /// The first few titles
    titles: Vec<String>,
    total: Decimal,
}

#[derive(Serialize, sqlx::FromRow)]
struct ReceiptCounts {
    /// Rows in all pages
    total: i64,
    /// Purchases with at least one item not undone, as the figures count them
    purchases: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ReceiptList {
    #[serde(flatten)]
    counts: ReceiptCounts,
    page_size: i64,
    receipts: Vec<ReceiptRow>,
}

/// The purchases of the bazaar, the latest first, a page at a time.
async fn list(ctx: &mut Ctx, args: ListArgs) -> AppResult<ReceiptList> {
    let event = args.event_id.0;
    require_receipts(ctx, event).await?;
    let search: Option<String> = args
        .search
        .map(|text| text.trim().chars().take(MAX_SEARCH_LENGTH).collect())
        .filter(|text: &String| !text.is_empty());
    let digits = search.as_deref().and_then(number_digits);
    let page = args.page.unwrap_or(1).clamp(1, 100_000);
    let receipts = format!(
        "WITH lines AS ({LINES}),
         receipts AS (
           SELECT l.receipt AS id, bool_and(l.single) AS single, min(l.sold_at) AS sold_at,
                  count(*) FILTER (WHERE l.cancelled_at IS NULL) AS items,
                  count(*) FILTER (WHERE l.cancelled_at IS NOT NULL) AS cancelled,
                  (array_agg(l.title ORDER BY l.cancelled_at IS NOT NULL, l.title))[1:3] AS titles,
                  COALESCE(sum(l.amount) FILTER (WHERE l.cancelled_at IS NULL), 0) AS total,
                  bool_or(position(lower($2) IN lower(l.title)) > 0) AS title_found,
                  bool_or(l.seller_id = $6) AS of_seller
           FROM lines l GROUP BY l.receipt),
         found AS (
           SELECT r.*, u.name AS cashier, d.user_id AS cashier_id
           FROM receipts r
           LEFT JOIN desk_sales d ON d.id = r.id
           LEFT JOIN users u ON u.id = d.user_id
           WHERE ($2::text IS NULL OR r.title_found
                  OR starts_with(replace(r.id::text, '-', ''), $3))
             AND ($4::uuid IS NULL OR d.user_id = $4)
             AND (NOT $5 OR d.user_id IS NULL)
             AND ($6::uuid IS NULL OR r.of_seller))"
    );
    let cashier = args.cashier_id.map(|id| id.0);
    let unassigned = args.unassigned.unwrap_or(false);
    let seller = args.seller_id.map(|id| id.0);
    let counts: ReceiptCounts = sql_as!(
        fetch_one,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "{receipts} SELECT count(*) AS total,
               count(*) FILTER (WHERE NOT single AND items > 0) AS purchases FROM found"
        )),
        event,
        search.as_deref(),
        digits.as_deref(),
        cashier,
        unassigned,
        seller
    );
    let mut rows: Vec<ReceiptRow> = sql_as!(
        fetch_all,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "{receipts} SELECT * FROM found ORDER BY sold_at DESC, id LIMIT $7 OFFSET $8"
        )),
        event,
        search.as_deref(),
        digits.as_deref(),
        cashier,
        unassigned,
        seller,
        PAGE_SIZE,
        (page - 1) * PAGE_SIZE
    );
    for row in &mut rows {
        row.number = receipt_number(row.id);
    }
    Ok(ReceiptList {
        counts,
        page_size: PAGE_SIZE,
        receipts: rows,
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct GetArgs {
    event_id: Id,
    receipt_id: Option<Id>,
    /// The purchase this item was sold with
    product_id: Option<Id>,
}

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct ReceiptItem {
    title: String,
    /// The item, while it still exists
    product_id: Option<Uuid>,
    /// For the team; not on the buyer's print
    seller_number: Option<i32>,
    /// ... and who that is, while the seller is known
    seller_id: Option<Uuid>,
    amount: Decimal,
    /// The price on the label, where the buyer paid less
    list_price: Option<Decimal>,
    /// ... because of the seller's discount in percent
    discount_percent: Option<Decimal>,
    /// ... because the price was agreed. Neither: an offline desk sold with an older discount
    agreed: Option<bool>,
    /// The buyer paid the seller at the item
    direct_sale: bool,
    #[serde(with = "ms_opt")]
    cancelled_at: Option<DateTime<Utc>>,
    #[serde(skip)]
    single: bool,
    #[serde(skip)]
    sold_at: DateTime<Utc>,
    #[serde(skip)]
    payment_method: String,
}

/// An item of an offline sale the desk took money for, but that could not be booked
#[derive(Serialize, sqlx::FromRow)]
struct Unbooked {
    title: String,
    amount: Decimal,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Receipt {
    #[serde(rename = "_id")]
    id: Uuid,
    number: String,
    event_title: String,
    event_place: String,
    #[serde(with = "ms")]
    sold_at: DateTime<Utc>,
    payment_method: String,
    cashier: Option<String>,
    cashier_id: Option<Uuid>,
    single: bool,
    items: Vec<ReceiptItem>,
    /// Without what was undone
    total: Decimal,
    /// Still to be settled by the team (purchases.getSaleConflicts)
    unbooked: Vec<Unbooked>,
}

/// One purchase of this bazaar with all its items. None when there is none, also for the ID
/// of another bazaar's.
async fn get(ctx: &mut Ctx, args: GetArgs) -> AppResult<Option<Receipt>> {
    let event_id = args.event_id.0;
    require_receipts(ctx, event_id).await?;
    let id: Option<Uuid> = match (args.receipt_id, args.product_id) {
        (Some(id), None) => Some(id.0),
        // Sold once at most: an undone sale is gone from the purchases
        (None, Some(product)) => sql_scalar!(
            fetch_optional,
            ctx.conn(),
            "SELECT COALESCE(desk_sale_id, id) FROM purchases
             WHERE event_id = $1 AND product_id = $2 ORDER BY created_at DESC LIMIT 1",
            event_id,
            product.0
        ),
        _ => {
            return Err(AppError::coded(
                axum::http::StatusCode::BAD_REQUEST,
                "INVALID_ARGUMENTS",
                &[("details", "receiptId or productId")],
            ));
        }
    };
    let Some(id) = id else { return Ok(None) };
    let items: Vec<ReceiptItem> = sql_as!(
        fetch_all,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT title, (SELECT p.id FROM products p WHERE p.id = product_id) AS product_id,
                    seller_number, seller_id, amount, direct_sale, cancelled_at, single, sold_at,
                    payment_method::text AS payment_method,
                    {WHY_LESS}
             FROM ({LINES}) lines WHERE receipt = $2
             ORDER BY cancelled_at IS NOT NULL, title, cancelled_at"
        )),
        event_id,
        id
    );
    let Some(first) = items.first() else {
        return Ok(None);
    };
    let Some(event) = docs::event(ctx.conn(), event_id).await? else {
        return Ok(None);
    };
    let cashier: Option<(Option<String>, Option<Uuid>)> = sql_as!(
        fetch_optional,
        ctx.conn(),
        "SELECT u.name, u.id FROM desk_sales d LEFT JOIN users u ON u.id = d.user_id WHERE d.id = $1",
        id
    );
    let (cashier, cashier_id) = cashier.unwrap_or_default();
    let unbooked: Vec<Unbooked> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT title, amount FROM sale_conflicts
         WHERE desk_sale_id = $1 AND resolved_at IS NULL ORDER BY title",
        id
    );
    Ok(Some(Receipt {
        id,
        number: receipt_number(id),
        event_place: event.place(),
        event_title: event.title,
        sold_at: first.sold_at,
        payment_method: first.payment_method.clone(),
        single: first.single,
        cashier,
        cashier_id,
        total: items
            .iter()
            .filter(|item| item.cancelled_at.is_none())
            .map(|item| item.amount)
            .sum(),
        items,
        unbooked,
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PeopleArgs {
    event_id: Id,
}

/// Somebody to filter the purchases by
#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct Person {
    #[serde(rename = "_id")]
    id: Uuid,
    name: String,
    /// The seller number; missing for cashiers
    number: Option<i32>,
}

#[derive(Serialize)]
struct People {
    /// Who sold something at the desk, by name
    cashiers: Vec<Person>,
    /// Whose items were sold, by number
    sellers: Vec<Person>,
}

/// Whom the search can find: the names are shown to everyone in the team anyway.
async fn get_people(ctx: &mut Ctx, args: PeopleArgs) -> AppResult<People> {
    let event = args.event_id.0;
    require_receipts(ctx, event).await?;
    let cashiers: Vec<Person> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT DISTINCT u.id, COALESCE(u.name, '') AS name, NULL::int AS number
         FROM desk_sales d JOIN users u ON u.id = d.user_id
         WHERE d.event_id = $1
         ORDER BY name, u.id",
        event
    );
    let sellers: Vec<Person> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT u.id, COALESCE(u.name, '') AS name, s.number
         FROM users u LEFT JOIN event_sellers s ON s.event_id = $1 AND s.user_id = u.id
         WHERE u.id IN (SELECT seller_id FROM purchases WHERE event_id = $1)
         ORDER BY s.number NULLS LAST, name, u.id",
        event
    );
    Ok(People { cashiers, sellers })
}

/// What the buyer reads of their own purchase: nothing the team alone needs, and no item
/// that was undone.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BuyerReceipt {
    number: String,
    #[serde(with = "ms")]
    sold_at: DateTime<Utc>,
    payment_method: String,
    items: Vec<BuyerItem>,
    total: Decimal,
}

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct BuyerItem {
    title: String,
    amount: Decimal,
    /// As on the receipt of the desk, see `ReceiptItem`
    list_price: Option<Decimal>,
    discount_percent: Option<Decimal>,
    agreed: Option<bool>,
    direct_sale: bool,
    #[serde(skip)]
    sold_at: DateTime<Utc>,
    #[serde(skip)]
    payment_method: String,
}

/// The receipt of a sale at the cash desk for who bought there. The caller checks that it is
/// theirs. None once everything on it was undone.
pub async fn for_buyer(
    ctx: &mut Ctx,
    event: Uuid,
    desk_sale: Uuid,
) -> sqlx::Result<Option<BuyerReceipt>> {
    let items: Vec<BuyerItem> = sql_as!(
        fetch_all,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT title, amount, direct_sale, sold_at, payment_method, {WHY_LESS}
             FROM (SELECT id, COALESCE(product_title, '') AS title, total_amount AS amount,
                          direct_sale, created_at AS sold_at, list_price, discount_percent,
                          payment_method::text AS payment_method, price_source::text AS price_source
                   FROM purchases WHERE event_id = $1 AND desk_sale_id = $2) lines
             ORDER BY title, id"
        )),
        event,
        desk_sale
    );
    Ok(items
        .first()
        .map(|first| (first.sold_at, first.payment_method.clone()))
        .map(|(sold_at, payment_method)| BuyerReceipt {
            number: receipt_number(desk_sale),
            sold_at,
            payment_method,
            total: items.iter().map(|item| item.amount).sum(),
            items,
        }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_are_short_and_found_as_typed() {
        let id = Uuid::parse_str("7f3a92c1-0000-4000-8000-000000000000").unwrap();
        assert_eq!(receipt_number(id), "7F3A-92C1");
        for typed in ["7F3A-92C1", "7f3a92c1", " Nr. 7f3a 92c1", "#7F3A-92C1"] {
            assert_eq!(number_digits(typed).as_deref(), Some("7f3a92c1"), "{typed}");
        }
        assert_eq!(number_digits("7f3").as_deref(), Some("7f3"));
        // Titles and too little to search for
        for typed in ["ab", "Nr. 7", "Faltrad", ""] {
            assert_eq!(number_digits(typed), None, "{typed}");
        }
    }
}
