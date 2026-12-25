//! Unsold items as a donation (#423): the seller releases single items for one bazaar, the
//! team confirms them when sorting back. The release alone moves nothing: what counts is
//! its state when the team confirms, and only items taken in and not sold can be donated.

use chrono::{DateTime, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use serde_with::skip_serializing_none;
use uuid::Uuid;

use super::docs::{self, Event};
use super::event_products::{relation_by_id, relations_of_product, touch_listing};
use super::event_roles::{Permission, assert_vendor_not_paid_out, require_permission};
use super::offers::{close_offers_for_event_product, reopen_closed_offers};
use super::sales;
use crate::error::{AppError, AppResult};
use crate::flags;
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::Id;

/// Items per call; more than any bazaar has of one seller
const MAX_ITEMS: usize = 2000;

/// `event_products ep` a person still has to hand back or donate: at the bazaar, or returned
/// by the cron only, which nobody saw (#305).
pub const NOT_HANDED_BACK: &str =
    "(ep.status = 'available' OR (ep.status = 'returned' AND ep.auto_returned_at IS NOT NULL))";

/// `event_products ep` released as a donation, while their bazaar takes donations.
pub const RELEASED: &str = "(ep.donation_released_at IS NOT NULL AND EXISTS (
    SELECT 1 FROM events de WHERE de.id = ep.event_id AND (de.features->>'donations')::boolean))";

pub fn register(registry: &mut Registry) {
    register!(registry, Query "donations.getMyItems" => get_my_items);
    register!(registry, Mutation "donations.setReleased" => set_released);
    register!(registry, Mutation "donations.confirm" => confirm);
    register!(registry, Mutation "donations.undo" => undo);
}

async fn event_of(ctx: &mut Ctx, event: Uuid) -> AppResult<Event> {
    docs::event(ctx.conn(), event)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.event"))
}

fn coded(code: &'static str, title: &str) -> AppError {
    AppError::coded(
        axum::http::StatusCode::BAD_REQUEST,
        code,
        &[("title", title)],
    )
}

fn assert_not_too_many(ids: &[Uuid]) -> AppResult<()> {
    if ids.len() > MAX_ITEMS {
        return Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "donation.tooMany",
            &[("max", &MAX_ITEMS.to_string())],
        ));
    }
    Ok(())
}

/// Whether the seller can still change their mind about the item.
fn is_open(status: &str, auto_returned: bool) -> bool {
    matches!(status, "announced" | "available") || (status == "returned" && auto_returned)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventArgs {
    event_id: Id,
}

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct MyItem {
    product_id: Uuid,
    title: String,
    price: Decimal,
    image: Option<Uuid>,
    size: Option<String>,
    status: String,
    released: bool,
    /// Returned by the cron only: nobody saw it picked up
    auto_returned: bool,
    /// Its label was printed, no longer fits and is not on a handed-in item yet
    reprint: bool,
    #[sqlx(skip)]
    changeable: bool,
}

/// The signed-in seller's items at the bazaar with what happens to them unsold.
async fn get_my_items(ctx: &mut Ctx, args: EventArgs) -> AppResult<Vec<MyItem>> {
    let user = ctx.require_user()?;
    ctx.read(Topic::Event(args.event_id.0));
    ctx.read(Topic::User(user));
    let mut items: Vec<MyItem> = sql_as!(
        fetch_all,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT p.id AS product_id, p.title, p.price, p.attributes->>'size' AS size,
               (SELECT file_id FROM product_images i WHERE i.product_id = p.id
                ORDER BY position LIMIT 1) AS image,
               ep.status::text AS status, {RELEASED} AS released,
               ep.auto_returned_at IS NOT NULL AS auto_returned,
               ep.status = 'announced' AND NOT p.sold AND p.label_printed_before
                 AND p.label_printed_at IS NULL AS reprint
             FROM event_products ep JOIN products p ON p.id = ep.product_id
             WHERE ep.event_id = $1 AND p.vendor_id = $2 AND ep.status <> 'rejected'
             ORDER BY p.created_at DESC, p.id"
        )),
        args.event_id.0,
        user
    );
    for item in &mut items {
        item.changeable = is_open(&item.status, item.auto_returned);
    }
    Ok(items)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ReleaseArgs {
    event_id: Id,
    product_ids: Vec<Id>,
    released: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Updated {
    updated_count: usize,
}

#[derive(sqlx::FromRow)]
struct Listed {
    id: Uuid,
    product_id: Uuid,
    vendor_id: Uuid,
    title: String,
    status: String,
    auto_returned: bool,
    released: bool,
    /// The bazaar the seller was entered at by its team
    managed_by: Option<Uuid>,
}

/// These items as they stand at the bazaar, locked until the end of the call.
async fn listed(ctx: &mut Ctx, event: Uuid, products: &[Uuid]) -> AppResult<Vec<Listed>> {
    let mut wanted = products.to_vec();
    wanted.sort_unstable();
    wanted.dedup();
    let rows: Vec<Listed> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT ep.id, p.id AS product_id, p.vendor_id, p.title, ep.status::text AS status,
           ep.auto_returned_at IS NOT NULL AS auto_returned,
           ep.donation_released_at IS NOT NULL AS released, u.managed_by_event_id AS managed_by
         FROM event_products ep JOIN products p ON p.id = ep.product_id
         JOIN users u ON u.id = p.vendor_id
         WHERE ep.event_id = $1 AND p.id = ANY($2) ORDER BY ep.id FOR UPDATE OF ep",
        event,
        &wanted
    );
    if rows.len() < wanted.len() {
        return Err(AppError::not_found("notFound.product"));
    }
    Ok(rows)
}

/// The seller releases items as a donation, or takes that back, until the team confirmed it
/// or handed the item back. For sellers without an account the intake does it.
async fn set_released(ctx: &mut Ctx, args: ReleaseArgs) -> AppResult<Updated> {
    let user = ctx.require_user()?;
    let products: Vec<Uuid> = args.product_ids.into_iter().map(|id| id.0).collect();
    assert_not_too_many(&products)?;
    let event = event_of(ctx, args.event_id.0).await?;
    let rows = listed(ctx, event.id, &products).await?;
    if rows.iter().any(|row| row.vendor_id != user) {
        if rows
            .iter()
            .any(|row| row.vendor_id != user && row.managed_by != Some(event.id))
        {
            return Err(AppError::forbidden("auth.forbidden"));
        }
        require_permission(ctx, event.id, Permission::Intake).await?;
    }
    if event.moderation.is_some() {
        return Err(AppError::forbidden("event.blocked"));
    }
    if !event.resolved_features().donations {
        return Err(AppError::bad_request("donation.off"));
    }
    sales::assert_settlement_open(&event)?;
    if let Some(row) = rows
        .iter()
        .find(|row| !is_open(&row.status, row.auto_returned))
    {
        return Err(coded("donation.decided", &row.title));
    }
    let changed: Vec<&Listed> = rows
        .iter()
        .filter(|row| row.released != args.released)
        .collect();
    let ids: Vec<Uuid> = changed.iter().map(|row| row.id).collect();
    sql_exec!(
        ctx.conn(),
        "UPDATE event_products SET donation_released_at = CASE WHEN $2 THEN now() END
         WHERE id = ANY($1)",
        &ids,
        args.released
    );
    // The label no longer shows the choice. Once handed in it hangs on the item: the team
    // sees that it is out of date (`label_outdated`) and goes by the current state
    let to_print: Vec<Uuid> = changed
        .iter()
        .filter(|row| row.status == "announced")
        .map(|row| row.product_id)
        .collect();
    sql_exec!(
        ctx.conn(),
        "UPDATE products SET label_printed_at = NULL
         WHERE id = ANY($1) AND label_printed_at IS NOT NULL
           AND (label_donation_event IS NOT DISTINCT FROM $2) <> $3",
        &to_print,
        event.id,
        args.released
    );
    for row in &changed {
        touch_listing(ctx, event.id, row.product_id, row.vendor_id);
    }
    Ok(Updated {
        updated_count: changed.len(),
    })
}

/// Whether the label of an item shows another choice than its current one at `event`;
/// `printed`: the bazaar whose donation mark is on it.
pub fn label_outdated(event: Uuid, released: bool, printed: Option<Uuid>) -> bool {
    if released {
        printed != Some(event)
    } else {
        printed.is_some()
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ConfirmArgs {
    event_id: Id,
    product_ids: Vec<Id>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Donated {
    donated_count: usize,
}

/// The team keeps released items as a donation. All or none: an item that may not be
/// donated (any more) stops the call, so the team looks again.
async fn confirm(ctx: &mut Ctx, args: ConfirmArgs) -> AppResult<Donated> {
    let user = require_permission(ctx, args.event_id.0, Permission::Return).await?;
    let event = event_of(ctx, args.event_id.0).await?;
    sales::assert_settlement_open(&event)?;
    let products: Vec<Uuid> = args.product_ids.into_iter().map(|id| id.0).collect();
    Ok(Donated {
        donated_count: donate(ctx, &event, &products, user, None).await?,
    })
}

/// Marks the items as donated, those donated already are left as they are. `settling`: the
/// seller settled with it, whose settlement can put them back on sale.
pub async fn donate(
    ctx: &mut Ctx,
    event: &Event,
    products: &[Uuid],
    by: Uuid,
    settling: Option<Uuid>,
) -> AppResult<usize> {
    if products.is_empty() {
        return Ok(0);
    }
    assert_not_too_many(products)?;
    if !event.resolved_features().donations {
        return Err(AppError::bad_request("donation.off"));
    }
    let rows = listed(ctx, event.id, products).await?;
    let mut donated = 0;
    for row in rows {
        if settling.is_some_and(|seller| seller != row.vendor_id) {
            return Err(AppError::not_found("notFound.product"));
        }
        match row.status.as_str() {
            "donated" => continue,
            "sold" => return Err(AppError::bad_request("product.alreadySold")),
            "announced" | "rejected" => return Err(coded("donation.notAccepted", &row.title)),
            "returned" if !row.auto_returned => {
                return Err(coded("donation.handedBack", &row.title));
            }
            _ => {}
        }
        if !row.released {
            return Err(coded("donation.notReleased", &row.title));
        }
        close_offers_for_event_product(ctx, row.id, &row.title, "return").await?;
        // Like a sale: the item is gone and leaves the other bazaars
        for other in relations_of_product(ctx.conn(), row.product_id).await? {
            match other.status.as_str() {
                "available" if other.event_id != event.id => {
                    return Err(coded("donation.elsewhere", &row.title));
                }
                "announced" => {
                    close_offers_for_event_product(ctx, other.id, &row.title, "removed").await?;
                    sql_exec!(
                        ctx.conn(),
                        "DELETE FROM event_products WHERE id = $1",
                        other.id
                    );
                    ctx.touch(Topic::Event(other.event_id));
                }
                _ => {}
            }
        }
        sql_exec!(
            ctx.conn(),
            "UPDATE event_products SET status = 'donated', donated_at = now(), donated_by = $2,
               auto_returned_at = NULL, returned_by_settlement = $3
             WHERE id = $1",
            row.id,
            by,
            settling.is_some()
        );
        touch_listing(ctx, event.id, row.product_id, row.vendor_id);
        donated += 1;
    }
    Ok(donated)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RelationArgs {
    event_product_id: Id,
}

#[derive(Serialize)]
struct Success {
    success: bool,
}

/// Takes a confirmed donation back: the item is at the bazaar again and still released.
/// Like undoing a return it needs the flag allow_undo_inventory_actions.
async fn undo(ctx: &mut Ctx, args: RelationArgs) -> AppResult<Success> {
    ctx.require_user()?;
    let relation = relation_by_id(ctx.conn(), args.event_product_id.0)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.product"))?;
    require_permission(ctx, relation.event_id, Permission::Return).await?;
    if !flags::get(ctx.conn(), flags::UNDO_INVENTORY_ACTIONS, false).await? {
        return Err(AppError::forbidden("feature.disabled"));
    }
    if relation.status != "donated" {
        return Err(AppError::bad_request("donation.notDonated"));
    }
    sales::assert_settlement_open(&event_of(ctx, relation.event_id).await?)?;
    let product = docs::product(ctx.conn(), relation.product_id)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.product"))?;
    assert_vendor_not_paid_out(ctx.conn(), relation.event_id, product.vendor_id).await?;
    sql_exec!(
        ctx.conn(),
        "UPDATE event_products SET status = 'available', donated_at = NULL, donated_by = NULL
         WHERE id = $1",
        relation.id
    );
    reopen_closed_offers(ctx, relation.id, &product.title, "return").await?;
    touch_listing(ctx, relation.event_id, product.id, product.vendor_id);
    Ok(Success { success: true })
}

/// Whether the item was given away as a donation: it cannot be offered anywhere any more.
pub fn is_donated(relations: &[docs::EventProduct]) -> bool {
    relations
        .iter()
        .any(|relation| relation.status == "donated")
}

/// The bazaars where the item is released as a donation and nothing is decided yet.
pub fn released_at(relation: &docs::EventProduct, event: &Event, now: DateTime<Utc>) -> bool {
    relation.donation_released_at.is_some()
        && is_open(&relation.status, relation.auto_returned_at.is_some())
        && event.resolved_features().donations
        && now < event.end_date + chrono::Duration::days(sales::SETTLEMENT_DAYS)
}
