//! Seller numbers: every seller of an event gets a short running number (1, 2, …) for
//! labels, sorting items back after the bazaar and calling sellers at the pay-out.
//! Numbers are never reused within an event.

use serde::{Deserialize, Serialize};
use serde_with::skip_serializing_none;
use uuid::Uuid;

use super::docs::{self, Event, EventSeller};
use super::event_roles::require_team;
use crate::error::{AppError, AppResult};
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::Id;

pub fn register(registry: &mut Registry) {
    register!(registry, Mutation "sellerNumbers.assignMissingSellerNumbers" => assign_missing_seller_numbers);
    register!(registry, Query "sellerNumbers.getMySellerNumber" => get_my_seller_number);
    register!(registry, Query "sellerNumbers.getMyItemPlaces" => get_my_item_places);
}

/// Open entries of the list of regulars (`event_invitations i` of `events e`) whose number no
/// longer waits for them: they declined, or the deadline has passed (#418). Nobody ever had
/// these numbers at this bazaar, so they may be given away.
pub const RELEASED: &str = "i.from_list AND i.closed_at IS NULL AND i.seller_number IS NOT NULL
    AND (i.declined_at IS NOT NULL
         OR to_timestamp((e.features->>'sellerNumbersUntil')::float8 / 1000) <= now())";

/// The lowest number that waited for a regular in vain, taken from their entry: whoever gets
/// it keeps it. Boxes labelled for it are used after all.
async fn take_released(ctx: &mut Ctx, event: Uuid) -> sqlx::Result<Option<i32>> {
    sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "WITH free AS (
           SELECT i.id, i.seller_number FROM event_invitations i JOIN events e ON e.id = i.event_id
           WHERE i.event_id = $1 AND e.features->>'labelMark' = 'sellerNumber' AND {RELEASED}
             AND NOT EXISTS (SELECT 1 FROM event_sellers s
                             WHERE s.event_id = i.event_id AND s.number = i.seller_number)
           ORDER BY i.seller_number LIMIT 1 FOR UPDATE OF i
         ), taken AS (
           UPDATE event_invitations i SET seller_number = NULL FROM free WHERE i.id = free.id
         )
         SELECT seller_number FROM free"
    )))
    .bind(event)
    .fetch_optional(ctx.conn())
    .await
}

/// The next number: one that waited for a regular in vain, else a new one. The counter on the
/// event remembers numbers of sellers who left.
pub async fn next_seller_number(ctx: &mut Ctx, event: Uuid) -> AppResult<i32> {
    if let Some(number) = take_released(ctx, event).await? {
        ctx.touch(Topic::Event(event));
        return Ok(number);
    }
    let number: Option<i32> = sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "UPDATE events SET last_seller_number = GREATEST(
           COALESCE(last_seller_number, 0),
           COALESCE((SELECT max(number) FROM event_sellers WHERE event_id = $1), 0)) + 1
         WHERE id = $1 RETURNING last_seller_number",
        event
    );
    ctx.touch(Topic::Event(event));
    number.ok_or_else(|| AppError::not_found("notFound.event"))
}

/// Whether no seller of the event has the number.
pub async fn number_is_free(ctx: &mut Ctx, event: Uuid, number: i32) -> sqlx::Result<bool> {
    Ok(sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT NOT EXISTS (SELECT 1 FROM event_sellers WHERE event_id = $1 AND number = $2)",
        event,
        number
    ))
}

/// New sellers get numbers above `number` from now on: the ones up to it belong to regular
/// sellers, also to those who sit this bazaar out.
pub async fn keep_numbers_up_to(ctx: &mut Ctx, event: Uuid, number: i32) -> sqlx::Result<()> {
    sql_exec!(
        ctx.conn(),
        "UPDATE events SET last_seller_number = GREATEST(COALESCE(last_seller_number, 0), $2)
         WHERE id = $1",
        event,
        number
    );
    Ok(())
}

/// The seller's row of the event with a number; created or numbered if missing.
pub async fn ensure_seller_row(ctx: &mut Ctx, event: &Event, user: Uuid) -> AppResult<EventSeller> {
    let row = docs::event_seller(ctx.conn(), event.id, user).await?;
    if let Some(row) = &row
        && row.number.is_some()
    {
        return Ok(row.clone());
    }
    let number = next_seller_number(ctx, event.id).await?;
    match row {
        Some(row) => {
            sql_exec!(
                ctx.conn(),
                "UPDATE event_sellers SET number = $2 WHERE id = $1",
                row.id,
                number
            );
        }
        None => {
            sql_exec!(ctx.conn(), "INSERT INTO event_sellers (event_id, user_id, total_fee, commission_fee, payout_amount,
                   payout_received, number)
                 VALUES ($1, $2, 0, 0, 0, false, $3)", event.id, user, number);
        }
    }
    ctx.touch(Topic::User(user));
    Ok(docs::event_seller(ctx.conn(), event.id, user)
        .await?
        .expect("just written"))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventArgs {
    event_id: Id,
}

/// Numbers for sellers from before numbers existed, in the order they joined; when the
/// event team opens the lists.
async fn assign_missing_seller_numbers(ctx: &mut Ctx, args: EventArgs) -> AppResult<i64> {
    require_team(ctx, args.event_id.0).await?;
    let event = docs::event(ctx.conn(), args.event_id.0)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.event"))?;
    let without: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT r.user_id FROM event_roles r
         LEFT JOIN event_sellers s ON s.event_id = r.event_id AND s.user_id = r.user_id
         WHERE r.event_id = $1 AND r.role = 'seller' AND s.number IS NULL
         ORDER BY r.created_at",
        event.id
    );
    for user in &without {
        ensure_seller_row(ctx, &event, *user).await?;
    }
    Ok(without.len() as i64)
}

async fn get_my_seller_number(ctx: &mut Ctx, args: EventArgs) -> AppResult<Option<i32>> {
    let Some(user) = ctx.user else {
        return Ok(None);
    };
    ctx.read(Topic::Event(args.event_id.0));
    ctx.read(Topic::User(user));
    Ok(sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT number FROM event_sellers WHERE event_id = $1 AND user_id = $2",
        args.event_id.0,
        user
    )
    .flatten())
}

/// Items that take a place at the event: all but rejected ones, whose place is free again.
pub const TAKING_PLACE: &str = "ep.status <> 'rejected'";

/// Refuses when `adding` more items would exceed the event's limit per seller or the
/// limit of the whole market. Items already in stay when the organizer lowers a limit.
pub async fn assert_item_limit(
    ctx: &mut Ctx,
    event: &Event,
    vendor: Uuid,
    adding: i64,
) -> AppResult<()> {
    if adding <= 0 {
        return Ok(());
    }
    // A fee group may allow more items (#302); a self-declared one only once checked
    let limit = super::fee_groups::seller_fees(ctx.conn(), event, vendor)
        .await?
        .max_items_per_seller;
    if let Some(limit) = limit {
        let current = seller_items(ctx, event.id, vendor).await?;
        let limit = i64::from(limit);
        if current + adding > limit {
            let left = (limit - current).max(0).to_string();
            return Err(AppError::coded(
                axum::http::StatusCode::BAD_REQUEST,
                "seller.itemLimit",
                &[
                    ("event", &event.title),
                    ("limit", &limit.to_string()),
                    ("left", &left),
                ],
            ));
        }
    }
    assert_market_space(ctx, event, adding).await
}

/// How many items the seller may bring and has at the bazaar, for the choice of items.
#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ItemPlaces {
    /// Limit per seller, of their fee group if it has one; none: no limit
    limit: Option<u32>,
    taken: i64,
    /// Limits of single categories (#426)
    categories: Vec<super::category_limits::CategoryPlaces>,
}

/// The seller's own places at the bazaar; null without an account or for others than sellers.
async fn get_my_item_places(ctx: &mut Ctx, args: EventArgs) -> AppResult<Option<ItemPlaces>> {
    let Some(user) = ctx.user else {
        return Ok(None);
    };
    let id = args.event_id.0;
    ctx.read(Topic::Event(id));
    ctx.read(Topic::User(user));
    if !super::event_roles::has_role(ctx.conn(), id, user, super::event_roles::Role::Seller).await?
    {
        return Ok(None);
    }
    let Some(event) = docs::event(ctx.conn(), id).await? else {
        return Ok(None);
    };
    let limit = super::fee_groups::seller_fees(ctx.conn(), &event, user)
        .await?
        .max_items_per_seller;
    Ok(Some(ItemPlaces {
        limit,
        taken: seller_items(ctx, id, user).await?,
        categories: super::category_limits::places(ctx.conn(), &event, user).await?,
    }))
}

/// Items of the seller that take a place at the event.
async fn seller_items(ctx: &mut Ctx, event: Uuid, vendor: Uuid) -> sqlx::Result<i64> {
    sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT count(*) FROM event_products ep JOIN products p ON p.id = ep.product_id
         WHERE ep.event_id = $1 AND p.vendor_id = $2 AND {TAKING_PLACE}"
    )))
    .bind(event)
    .bind(vendor)
    .fetch_one(ctx.conn())
    .await
}

/// Refuses when `adding` more items would exceed the limit of the whole market
/// (maxItemsTotal), whoever brings them: online sellers as well as walk-in sellers.
pub async fn assert_market_space(ctx: &mut Ctx, event: &Event, adding: i64) -> AppResult<()> {
    let Some(limit) = event.resolved_features().max_items_total else {
        return Ok(());
    };
    if adding <= 0 {
        return Ok(());
    }
    // Two sellers must not both get the last place
    docs::lock_event(ctx.conn(), event.id).await?;
    let taken = items_taking_place(ctx, event.id).await?;
    if taken + adding > i64::from(limit) {
        return Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "event.full",
            &[("event", &event.title), ("limit", &limit.to_string())],
        ));
    }
    Ok(())
}

/// Items of all sellers that take a place at the event.
pub async fn items_taking_place(ctx: &mut Ctx, event: Uuid) -> sqlx::Result<i64> {
    sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT count(*) FROM event_products ep WHERE ep.event_id = $1 AND {TAKING_PLACE}"
    )))
    .bind(event)
    .fetch_one(ctx.conn())
    .await
}
