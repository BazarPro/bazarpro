//! Item limits per category and seller (#426), e.g. at most three pairs of shoes. A limit on
//! a main category counts the items of its sub-categories together; limits of single
//! sub-categories and the seller's total limit (`seller_numbers`) hold at the same time.
//!
//! Like the total limit they bind what sellers announce themselves and what comes back from
//! a rejection. What the team records for walk-in sellers is up to the team.

use std::collections::BTreeMap;

use serde::Serialize;
use serde_json::{Map, Value, json};
use sqlx::PgConnection;
use uuid::Uuid;

use super::docs::Event;
use super::features::EventFeatures;
use super::seller_numbers::TAKING_PLACE;
use crate::error::{AppError, AppResult};
use crate::rpc::Ctx;

/// More than a bazaar has categories; keeps the stored settings small
const MAX_LIMITS: usize = 500;

/// Checks the limits as the form sends them. An empty number has no key.
pub fn sanitize(limits: BTreeMap<Uuid, f64>) -> AppResult<Value> {
    if limits.len() > MAX_LIMITS {
        return Err(AppError::bad_request("event.itemLimitInvalid"));
    }
    let mut stored = Map::new();
    for (category, limit) in limits {
        if limit.fract() != 0.0 || !(1.0..=10_000.0).contains(&limit) {
            return Err(AppError::bad_request("event.itemLimitInvalid"));
        }
        stored.insert(category.to_string(), json!(limit));
    }
    Ok(if stored.is_empty() {
        Value::Null
    } else {
        Value::Object(stored)
    })
}

/// Drops limits that can never count: of deleted categories and of ones the bazaar does not
/// take, neither themselves nor any of their sub-categories. `accepted` empty: takes all.
pub async fn keep_accepted(
    conn: &mut PgConnection,
    features: &mut Value,
    accepted: &[Uuid],
) -> sqlx::Result<()> {
    let Some(limits) = features
        .get_mut("maxItemsPerCategory")
        .and_then(Value::as_object_mut)
    else {
        return Ok(());
    };
    let known: Vec<Uuid> = sql_scalar!(
        fetch_all,
        conn,
        "SELECT id FROM categories c
         WHERE cardinality($1::uuid[]) = 0 OR id = ANY($1) OR parent_id = ANY($1)
            OR EXISTS (SELECT 1 FROM categories child
                       WHERE child.parent_id = c.id AND child.id = ANY($1))",
        accepted
    );
    limits.retain(|key, _| key.parse().is_ok_and(|id: Uuid| known.contains(&id)));
    if limits.is_empty()
        && let Some(features) = features.as_object_mut()
    {
        features.remove("maxItemsPerCategory");
    }
    Ok(())
}

/// Whether a category gets fewer places than sellers registered with: a new or a lower limit.
pub fn stricter(old: &EventFeatures, new: &EventFeatures) -> bool {
    new.max_items_per_category.iter().any(|(category, limit)| {
        old.max_items_per_category
            .get(category)
            .is_none_or(|before| limit < before)
    })
}

/// The seller's items that take a place at the bazaar, per limited category.
async fn taken(
    conn: &mut PgConnection,
    event: Uuid,
    vendor: Uuid,
    limited: &[Uuid],
) -> sqlx::Result<BTreeMap<Uuid, i64>> {
    let rows: Vec<(Uuid, i64)> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT l.id, count(*) FROM event_products ep
         JOIN products p ON p.id = ep.product_id
         JOIN categories c ON c.id = p.category_id
         JOIN unnest($3::uuid[]) AS l (id) ON l.id IN (c.id, c.parent_id)
         WHERE ep.event_id = $1 AND p.vendor_id = $2 AND {TAKING_PLACE}
         GROUP BY l.id"
    )))
    .bind(event)
    .bind(vendor)
    .bind(limited)
    .fetch_all(conn)
    .await?;
    Ok(rows.into_iter().collect())
}

/// Refuses an item that would exceed the limit of its category or of its main category, and
/// names the one reached. `from`: the category of an item that has its place already and only
/// moves; within a limit it takes no other place. Safe under parallel requests: mutations
/// run serializable.
pub async fn assert_space(
    ctx: &mut Ctx,
    event: &Event,
    vendor: Uuid,
    category: Uuid,
    from: Option<Uuid>,
) -> AppResult<()> {
    let limits = event.resolved_features().max_items_per_category;
    if limits.is_empty() {
        return Ok(());
    }
    let above: Vec<(Uuid, Option<Uuid>, String)> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT id, parent_id, label FROM categories
         WHERE id = ANY($1) OR id IN (SELECT parent_id FROM categories WHERE id = ANY($1))",
        &[Some(category), from]
            .into_iter()
            .flatten()
            .collect::<Vec<Uuid>>()
    );
    // The category itself and its main category
    let line = |id: Uuid| {
        let parent = above.iter().find(|row| row.0 == id).and_then(|row| row.1);
        [Some(id), parent]
    };
    let before = from.map(line).unwrap_or_default();
    let hit: Vec<Uuid> = line(category)
        .into_iter()
        .filter(|id| !before.contains(id))
        .flatten()
        .filter(|id| limits.contains_key(id))
        .collect();
    if hit.is_empty() {
        return Ok(());
    }
    let taken = taken(ctx.conn(), event.id, vendor, &hit).await?;
    for id in hit {
        let limit = i64::from(limits[&id]);
        if taken.get(&id).copied().unwrap_or(0) >= limit {
            let label = above.iter().find(|row| row.0 == id).map(|row| &row.2);
            return Err(AppError::coded(
                axum::http::StatusCode::BAD_REQUEST,
                "seller.categoryLimit",
                &[
                    ("event", &event.title),
                    ("category", label.map_or("", String::as_str)),
                    ("limit", &limit.to_string()),
                ],
            ));
        }
    }
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryPlaces {
    category_id: Uuid,
    limit: u32,
    taken: i64,
}

/// The limits of the bazaar with what the seller already uses of each.
pub async fn places(
    conn: &mut PgConnection,
    event: &Event,
    vendor: Uuid,
) -> sqlx::Result<Vec<CategoryPlaces>> {
    let limits = event.resolved_features().max_items_per_category;
    if limits.is_empty() {
        return Ok(Vec::new());
    }
    let ids: Vec<Uuid> = limits.keys().copied().collect();
    let taken = taken(conn, event.id, vendor, &ids).await?;
    Ok(limits
        .into_iter()
        .map(|(category_id, limit)| CategoryPlaces {
            category_id,
            limit,
            taken: taken.get(&category_id).copied().unwrap_or(0),
        })
        .collect())
}
