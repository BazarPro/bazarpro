//! Items in events: announcing, intake, returns, discounts, location.
//!
//! addProductToEvent only accepts the status `announced` from the seller (the app never
//! sends another), so a seller cannot register an item as handed in or sold, skipping
//! intake and cash desk.
//!
//! Items the seller did not hand in on time the team turns down (`rejected`, #252): they
//! are neither listed nor sold, and the relation stays, so the seller cannot announce them
//! for the bazaar again.

use std::collections::HashMap;

use chrono::{DateTime, Utc};
use futures::FutureExt;
use futures::future::BoxFuture;
use rust_decimal::Decimal;
use rust_decimal::prelude::FromPrimitive;
use serde::{Deserialize, Serialize};
use serde_with::skip_serializing_none;
use sqlx::PgConnection;
use uuid::Uuid;

use super::category_fields::{self, CategoryField};
use super::category_limits;
use super::docs::{self, EVENT_PRODUCT_COLUMNS, Event, EventProduct, Product, User};
use super::donations;
use super::event_exclusions::{assert_not_excluded, exclusion};
use super::event_roles::{
    Permission, Role, TEAM, assert_vendor_not_paid_out, has_any_role_or_admin, has_role,
    is_bystander, is_handover_closed, require_permission, require_seller_view, require_team,
};
use super::events::{admitted_by_visibility, is_live};
use super::features::discount_unavailable;
use super::features::item_registration_is_open;
use super::fee_groups;
use super::notifications::{self, Area, Content, T};
use super::offers::{close_offers_for_event_product, reopen_closed_offers};
use super::reservations;
use super::sales::{self, SaleInfo};
use super::seller_numbers::assert_item_limit;
use super::seller_records::{assert_address_known, fixed_item_data, forget_offer, record_offers};
use crate::error::{AppError, AppResult};
use crate::flags;
use crate::money::Cents;
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Audience, Ctx, Registry};
use crate::shape::Id;

const MAX_INTERNAL_NOTE_LENGTH: usize = 500;

pub fn register(registry: &mut Registry) {
    register!(registry, Mutation "eventProducts.addProductToEvent" => add_product_to_event);
    register!(registry, Mutation "eventProducts.removeProductFromEvent" => remove_product_from_event);
    register!(registry, Mutation "eventProducts.setProductEvents" => set_product_events);
    register!(registry, Query "eventProducts.getEventIdsForProduct" => get_event_ids_for_product);
    register!(registry, Query "eventProducts.getEventLocationsForProduct" => get_event_locations_for_product);
    register!(registry, Query "eventProducts.getMyEventProductStatuses" => get_my_event_product_statuses);
    register!(registry, Query "eventProducts.getFixedItemData" => get_fixed_item_data);
    register!(registry, Query "eventProducts.isProductLockedForSeller" => is_product_locked_for_seller);
    register!(registry, Query "eventProducts.getProductsForEvent" => get_products_for_event);
    registry.share(
        "eventProducts.getProductsForEvent",
        products_for_event_audience,
    );
    register!(registry, Query "eventProducts.getProductsForEventManagement" => get_products_for_event_management);
    register!(registry, Query "eventProducts.getEventProduct" => get_event_product);
    register!(registry, Mutation "eventProducts.setEventProductNote" => set_event_product_note);
    register!(registry, Mutation "eventProducts.updateProductDiscount" => update_product_discount);
    register!(registry, Mutation "eventProducts.updateProductStatus" => update_product_status);
    register!(registry, Mutation "eventProducts.markAllVendorProductsAvailable" => mark_all_vendor_products_available);
    register!(registry, Mutation "eventProducts.returnLeftovers" => return_leftovers);
    register!(registry, Mutation "eventProducts.returnToSeller" => return_to_seller);
    register!(registry, Mutation "eventProducts.undoReturn" => undo_return);
    register!(registry, Mutation "eventProducts.rejectNotHandedIn" => reject_not_handed_in);
    register!(registry, Mutation "eventProducts.undoRejection" => undo_rejection);
    register!(registry, Query "eventProducts.getMyRejections" => get_my_rejections);
    register!(registry, Mutation "eventProducts.setMissing" => set_missing);
}

/// Loads events at most once per function (many relations share one event).
#[derive(Default)]
pub struct Events(HashMap<Uuid, Option<Event>>);

impl Events {
    pub async fn get(&mut self, conn: &mut PgConnection, id: Uuid) -> sqlx::Result<Option<&Event>> {
        if let std::collections::hash_map::Entry::Vacant(entry) = self.0.entry(id) {
            entry.insert(docs::event(conn, id).await?);
        }
        Ok(self.0[&id].as_ref())
    }

    /// Loads these events at once, so `get` does not ask for each of them.
    pub async fn load(&mut self, conn: &mut PgConnection, ids: &[Uuid]) -> sqlx::Result<()> {
        for event in docs::events_where(conn, "e.id = ANY($1)", ids).await? {
            self.0.insert(event.id, Some(event));
        }
        Ok(())
    }
}

pub async fn relations_of_product(
    conn: &mut PgConnection,
    product: Uuid,
) -> sqlx::Result<Vec<EventProduct>> {
    let _sql = crate::bench_timing::sql();
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {EVENT_PRODUCT_COLUMNS} FROM event_products ep WHERE ep.product_id = $1 ORDER BY ep.created_at, ep.id"
    )))
    .bind(product)
    .fetch_all(conn)
    .await
}

/// `relations_of_product` for many items at once, by item; without an entry if there are none.
pub async fn relations_of_products(
    conn: &mut PgConnection,
    products: &[Uuid],
) -> sqlx::Result<HashMap<Uuid, Vec<EventProduct>>> {
    let relations: Vec<EventProduct> = sql_as!(
        fetch_all,
        conn,
        sqlx::AssertSqlSafe(format!(
            "SELECT {EVENT_PRODUCT_COLUMNS} FROM event_products ep WHERE ep.product_id = ANY($1) ORDER BY ep.created_at, ep.id"
        )),
        products
    );
    let mut by_product: HashMap<Uuid, Vec<EventProduct>> = HashMap::new();
    for relation in relations {
        by_product
            .entry(relation.product_id)
            .or_default()
            .push(relation);
    }
    Ok(by_product)
}

pub async fn relation(
    conn: &mut PgConnection,
    event: Uuid,
    product: Uuid,
) -> sqlx::Result<Option<EventProduct>> {
    let _sql = crate::bench_timing::sql();
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {EVENT_PRODUCT_COLUMNS} FROM event_products ep WHERE ep.event_id = $1 AND ep.product_id = $2"
    )))
    .bind(event)
    .bind(product)
    .fetch_optional(conn)
    .await
}

pub async fn relation_by_id(
    conn: &mut PgConnection,
    id: Uuid,
) -> sqlx::Result<Option<EventProduct>> {
    let _sql = crate::bench_timing::sql();
    sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {EVENT_PRODUCT_COLUMNS} FROM event_products ep WHERE ep.id = $1"
    )))
    .bind(id)
    .fetch_optional(conn)
    .await
}

/// The listing that matters for buyers right now: the running or next upcoming event in
/// which the product is announced or available. Offers and questions belong to it.
pub async fn pick_active_listing(
    conn: &mut PgConnection,
    relations: &[EventProduct],
    events: &mut Events,
    now: DateTime<Utc>,
) -> sqlx::Result<Option<(Event, EventProduct)>> {
    let mut best: Option<(Event, EventProduct)> = None;
    for relation in relations {
        if relation.status != "announced" && relation.status != "available" {
            continue;
        }
        let Some(event) = events.get(&mut *conn, relation.event_id).await? else {
            continue;
        };
        if event.end_date < now || !is_live(event) {
            continue;
        }
        if best
            .as_ref()
            .is_none_or(|(b, _)| event.start_date < b.start_date)
        {
            best = Some((event.clone(), relation.clone()));
        }
    }
    Ok(best)
}

pub async fn find_active_listing(
    conn: &mut PgConnection,
    product: Uuid,
    now: DateTime<Utc>,
) -> sqlx::Result<Option<(Event, EventProduct)>> {
    let relations = relations_of_product(&mut *conn, product).await?;
    pick_active_listing(conn, &relations, &mut Events::default(), now).await
}

/// Locked for the seller while handed in at a running or upcoming bazaar, and for good
/// once sold or donated. Returned items are back with the seller; items still available after a
/// bazaar ended (never booked back) do not lock either.
pub async fn are_relations_locked(
    conn: &mut PgConnection,
    relations: &[EventProduct],
    events: &mut Events,
    now: DateTime<Utc>,
) -> sqlx::Result<bool> {
    for relation in relations {
        if relation.status == "sold" || relation.status == "donated" {
            return Ok(true);
        }
        if relation.status != "available" {
            continue;
        }
        if events
            .get(&mut *conn, relation.event_id)
            .await?
            .is_some_and(|event| event.end_date >= now)
        {
            return Ok(true);
        }
    }
    Ok(false)
}

pub async fn is_product_locked(
    conn: &mut PgConnection,
    product: Uuid,
    now: DateTime<Utc>,
) -> sqlx::Result<bool> {
    let sold: Option<bool> = sql_scalar!(
        fetch_optional,
        &mut *conn,
        "SELECT sold FROM products WHERE id = $1",
        product
    );
    if sold == Some(true) {
        return Ok(true);
    }
    let relations = relations_of_product(&mut *conn, product).await?;
    are_relations_locked(conn, &relations, &mut Events::default(), now).await
}

/// What the item still needs for this event: a photo (`photo`) or a required field of
/// its category (`field:<key>`). Products may be saved without photo; only events that
/// require photos ask for one.
pub fn missing_for_event(
    product: &Product,
    event: &Event,
    fields: &[CategoryField],
) -> Vec<String> {
    let features = event.resolved_features();
    let mut missing = Vec::new();
    if product.images.is_empty() && !features.photos_optional {
        missing.push("photo".to_owned());
    }
    for key in &features.required_fields {
        if !fields.iter().any(|field| &field.key == key) {
            continue;
        }
        let value = product
            .attributes
            .as_ref()
            .and_then(|a| a.get(key))
            .and_then(|v| v.as_str())
            .map(str::trim)
            .unwrap_or("");
        if value.is_empty() {
            missing.push(format!("field:{key}"));
        }
    }
    missing
}

/// German name of what is missing, for error messages.
pub fn missing_label(info: &str, fields: &[CategoryField]) -> String {
    match info.strip_prefix("field:") {
        Some(key) => fields
            .iter()
            .find(|field| field.key == key)
            .map_or_else(|| key.to_owned(), |field| field.label.to_owned()),
        None => "Foto".to_owned(),
    }
}

pub async fn fields_of(
    conn: &mut PgConnection,
    category: Uuid,
) -> sqlx::Result<Vec<CategoryField>> {
    Ok(category_fields::FieldIndex::load(conn)
        .await?
        .fields(category))
}

/// A bazaar takes items of the categories it allows; one that allows a main category
/// takes its sub-categories too. Bazaars without a list take everything.
pub async fn assert_category_allowed(
    conn: &mut PgConnection,
    category: Uuid,
    event: &Event,
) -> AppResult<()> {
    if event.categories.is_empty() || event.categories.contains(&category) {
        return Ok(());
    }
    let parent: Option<Uuid> = sql_scalar!(
        fetch_optional,
        conn,
        "SELECT parent_id FROM categories WHERE id = $1",
        category
    )
    .flatten();
    if parent.is_some_and(|parent| event.categories.contains(&parent)) {
        return Ok(());
    }
    Err(AppError::coded(
        axum::http::StatusCode::BAD_REQUEST,
        "product.categoryNotAllowed",
        &[("event", &event.title)],
    ))
}

/// Refuses a new announcement when the item lacks something the event requires.
async fn assert_ready_for_event(
    conn: &mut PgConnection,
    product: &Product,
    event: &Event,
) -> AppResult<()> {
    assert_category_allowed(conn, product.product_category, event).await?;
    let fields = &fields_of(conn, product.product_category).await?;
    let missing = missing_for_event(product, event, fields);
    if missing.is_empty() {
        return Ok(());
    }
    let labels: Vec<String> = missing
        .iter()
        .map(|info| missing_label(info, fields))
        .collect();
    Err(AppError::coded(
        axum::http::StatusCode::BAD_REQUEST,
        "product.incomplete",
        &[
            ("title", &product.title),
            ("event", &event.title),
            ("missing", &labels.join(", ")),
        ],
    ))
}

async fn own_product(ctx: &mut Ctx, product: Uuid) -> AppResult<(Uuid, Product)> {
    let user = ctx.require_user()?;
    let product = docs::product(ctx.conn(), product)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.product"))?;
    if product.vendor_id != user {
        return Err(AppError::forbidden("auth.forbidden"));
    }
    Ok((user, product))
}

pub fn touch_listing(ctx: &mut Ctx, event: Uuid, product: Uuid, vendor: Uuid) {
    ctx.touch(Topic::Event(event));
    ctx.touch(Topic::Product(product));
    ctx.touch(Topic::User(vendor));
}

/// Only sellers of the bazaar announce items: joining is where the access code, the
/// registration window and the seller limit are checked. Items have a deadline of their own.
async fn insert_announcement(ctx: &mut Ctx, event: &Event, product: &Product) -> AppResult<Uuid> {
    assert_not_excluded(ctx.conn(), event.id, product.vendor_id).await?;
    if donations::is_donated(&relations_of_product(ctx.conn(), product.id).await?) {
        return Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "donation.gone",
            &[("title", &product.title)],
        ));
    }
    if !has_role(ctx.conn(), event.id, product.vendor_id, Role::Seller).await? {
        return Err(AppError::bad_request("product.notRegistered"));
    }
    if !item_registration_is_open(event, Utc::now()) {
        return Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "product.registrationClosed",
            &[("event", &event.title)],
        ));
    }
    assert_ready_for_event(ctx.conn(), product, event).await?;
    assert_item_limit(ctx, event, product.vendor_id, 1).await?;
    category_limits::assert_space(
        ctx,
        event,
        product.vendor_id,
        product.product_category,
        None,
    )
    .await?;
    let id = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "INSERT INTO event_products (event_id, product_id, status) VALUES ($1, $2, 'announced') RETURNING id",
        event.id,
        product.id
    );
    super::labels::outdate_foreign_label(ctx, event, product).await?;
    touch_listing(ctx, event.id, product.id, product.vendor_id);
    Ok(id)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AddArgs {
    event_id: Id,
    product_id: Id,
    status: Option<String>,
}

/// The seller announces their item for an event; returns the existing relation if any.
async fn add_product_to_event(ctx: &mut Ctx, args: AddArgs) -> AppResult<Uuid> {
    ctx.require_user()?;
    if args
        .status
        .as_deref()
        .is_some_and(|status| status != "announced")
    {
        return Err(AppError::forbidden("auth.forbidden"));
    }
    let event = docs::require_event(ctx, args.event_id.0).await?;
    if event.end_date < Utc::now() {
        return Err(AppError::bad_request("product.pastNoAdd"));
    }
    let (_, product) = own_product(ctx, args.product_id.0).await?;
    if product.sold {
        return Err(AppError::bad_request("product.soldNoEvents"));
    }
    if let Some(existing) = relation(ctx.conn(), event.id, product.id).await? {
        if existing.status == "rejected" {
            return Err(rejected_here(&product, &event));
        }
        return Ok(existing.id);
    }
    insert_announcement(ctx, &event, &product).await
}

/// The team turned the item down for this bazaar: it cannot be announced there again.
fn rejected_here(product: &Product, event: &Event) -> AppError {
    AppError::coded(
        axum::http::StatusCode::BAD_REQUEST,
        "product.rejectedHere",
        &[("title", &product.title), ("event", &event.title)],
    )
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventProductArgs {
    event_id: Id,
    product_id: Id,
}

/// The seller withdraws an announced item.
async fn remove_product_from_event(ctx: &mut Ctx, args: EventProductArgs) -> AppResult<()> {
    ctx.require_user()?;
    let event = docs::require_event(ctx, args.event_id.0).await?;
    if event.end_date < Utc::now() {
        return Err(AppError::bad_request("product.pastNoRemove"));
    }
    let (_, product) = own_product(ctx, args.product_id.0).await?;
    if product.sold {
        return Err(AppError::bad_request("product.soldNoRemove"));
    }
    if let Some(relation) = relation(ctx.conn(), event.id, product.id).await? {
        // A rejected item stays with the bazaar, else it could simply be announced again
        if relation.status == "rejected" {
            return Err(AppError::bad_request("product.rejectedNoRemove"));
        }
        if relation.status != "announced" {
            return Err(AppError::bad_request("product.acceptedNoRemove"));
        }
        sql_exec!(
            ctx.conn(),
            "DELETE FROM event_products WHERE id = $1",
            relation.id
        );
        touch_listing(ctx, event.id, product.id, product.vendor_id);
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SetEventsArgs {
    product_id: Id,
    event_ids: Vec<Id>,
}

/// Replaces the announcements of an item. Handed-in, sold and returned entries are the
/// bazaar's history and stay as they are.
async fn set_product_events(ctx: &mut Ctx, args: SetEventsArgs) -> AppResult<Vec<Uuid>> {
    let (_, product) = own_product(ctx, args.product_id.0).await?;
    if product.sold && !args.event_ids.is_empty() {
        return Err(AppError::bad_request("product.soldNoEvents"));
    }
    let wanted: Vec<Uuid> = args.event_ids.iter().map(|id| id.0).collect();
    withdraw_except(ctx, &product, &wanted).await?;
    announce_at(ctx, &product, &wanted).await
}

/// Takes the item off all bazaars it is only announced for, except these.
pub async fn withdraw_except(ctx: &mut Ctx, product: &Product, wanted: &[Uuid]) -> AppResult<()> {
    for relation in relations_of_product(ctx.conn(), product.id).await? {
        if relation.status == "announced" && !wanted.contains(&relation.event_id) {
            close_offers_for_event_product(ctx, relation.id, &product.title, "removed").await?;
            sql_exec!(
                ctx.conn(),
                "DELETE FROM event_products WHERE id = $1",
                relation.id
            );
            touch_listing(ctx, relation.event_id, product.id, product.vendor_id);
        }
    }
    Ok(())
}

/// Announces the item at these bazaars, where it is not yet.
pub async fn announce_at(
    ctx: &mut Ctx,
    product: &Product,
    wanted: &[Uuid],
) -> AppResult<Vec<Uuid>> {
    let existing = relations_of_product(ctx.conn(), product.id).await?;
    let mut ids = Vec::new();
    for event_id in wanted.iter().copied() {
        if let Some(existing) = existing.iter().find(|r| r.event_id == event_id) {
            if existing.status == "rejected" {
                // The event only for the message
                return Err(rejected_here(
                    product,
                    &docs::require_event(ctx, event_id).await?,
                ));
            }
            ids.push(existing.id);
            continue;
        }
        let Some(event) = docs::event(ctx.conn(), event_id).await? else {
            continue;
        };
        if event.end_date < Utc::now() {
            return Err(AppError::bad_request("product.pastNoLink"));
        }
        ids.push(insert_announcement(ctx, &event, product).await?);
    }
    Ok(ids)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ProductArgs {
    product_id: Id,
}

async fn get_event_ids_for_product(ctx: &mut Ctx, args: ProductArgs) -> AppResult<Vec<Uuid>> {
    ctx.read(Topic::Product(args.product_id.0));
    let ids: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT event_id FROM event_products WHERE product_id = $1 AND status <> 'rejected'
         ORDER BY created_at, id",
        args.product_id.0
    );
    let mut visible = Vec::new();
    for id in ids {
        if may_see_event(ctx, id).await? {
            visible.push(id);
        }
    }
    Ok(visible)
}

async fn may_see_event(ctx: &mut Ctx, id: Uuid) -> sqlx::Result<bool> {
    if let Some(user) = ctx.user {
        ctx.read(Topic::User(user));
    }
    ctx.read(Topic::Event(id));
    let Some(event) = docs::event(ctx.conn(), id).await? else {
        return Ok(false);
    };
    let viewer = ctx.user;
    admitted_by_visibility(ctx.conn(), &event, viewer).await
}

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct EventLocation {
    event_id: Uuid,
    location_label: Option<String>,
}

async fn get_event_locations_for_product(
    ctx: &mut Ctx,
    args: ProductArgs,
) -> AppResult<Vec<EventLocation>> {
    ctx.read(Topic::Product(args.product_id.0));
    let rows: Vec<EventLocation> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT ep.event_id, l.label AS location_label FROM event_products ep
         LEFT JOIN event_location_categories l ON l.id = ep.location_category_id
         WHERE ep.product_id = $1 ORDER BY ep.created_at, ep.id",
        args.product_id.0
    );
    let mut visible = Vec::new();
    for row in rows {
        if may_see_event(ctx, row.event_id).await? {
            visible.push(row);
        }
    }
    Ok(visible)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventArgs {
    event_id: Id,
}

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct MyStatus {
    product_id: Uuid,
    /// As stored, or `reserved` for an item taken in that somebody reserved
    status: String,
    discount_percent: Option<Decimal>,
    /// Left to the bazaar as a donation when it does not sell (#423)
    donation_released: bool,
}

async fn get_my_event_product_statuses(ctx: &mut Ctx, args: EventArgs) -> AppResult<Vec<MyStatus>> {
    let user = ctx.require_user()?;
    ctx.read(Topic::Event(args.event_id.0));
    ctx.read(Topic::Reservations(args.event_id.0));
    ctx.read(Topic::User(user));
    Ok(sql_as!(
        fetch_all,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT ep.product_id, CASE WHEN {} THEN 'reserved' ELSE ep.status::text END AS status,
               ep.discount_percent,
               {} AS donation_released
             FROM event_products ep JOIN products p ON p.id = ep.product_id
             WHERE ep.event_id = $1 AND p.vendor_id = $2 ORDER BY ep.created_at, ep.id",
            reservations::RESERVED,
            donations::RELEASED
        )),
        args.event_id.0,
        user
    ))
}

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct MyRejection {
    product_id: Uuid,
    title: String,
    image: Option<Uuid>,
    #[serde(with = "crate::shape::ms")]
    rejected_at: DateTime<Utc>,
}

/// The signed-in seller's items the team turned down at this bazaar, newest first; shown
/// on the bazaar's page.
async fn get_my_rejections(ctx: &mut Ctx, args: EventArgs) -> AppResult<Vec<MyRejection>> {
    let Some(user) = ctx.user else {
        return Ok(Vec::new());
    };
    ctx.read(Topic::Event(args.event_id.0));
    ctx.read(Topic::User(user));
    Ok(sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT p.id AS product_id, p.title,
           (SELECT file_id FROM product_images i WHERE i.product_id = p.id
            ORDER BY position LIMIT 1) AS image,
           COALESCE(ep.rejected_at, ep.created_at) AS rejected_at
         FROM event_products ep JOIN products p ON p.id = ep.product_id
         WHERE ep.event_id = $1 AND p.vendor_id = $2 AND ep.status = 'rejected'
         ORDER BY rejected_at DESC, p.id",
        args.event_id.0,
        user
    ))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FixedItemData {
    fixed: bool,
    field_keys: Vec<String>,
}

/// Which item data is fixed for the seller, see seller_records::fixed_item_data.
async fn get_fixed_item_data(ctx: &mut Ctx, args: ProductArgs) -> AppResult<FixedItemData> {
    ctx.read(Topic::Product(args.product_id.0));
    Ok(
        match fixed_item_data(ctx.conn(), args.product_id.0).await? {
            Some(keys) => FixedItemData {
                fixed: true,
                field_keys: keys,
            },
            None => FixedItemData {
                fixed: false,
                field_keys: Vec::new(),
            },
        },
    )
}

async fn is_product_locked_for_seller(ctx: &mut Ctx, args: ProductArgs) -> AppResult<bool> {
    ctx.read(Topic::Product(args.product_id.0));
    Ok(is_product_locked(ctx.conn(), args.product_id.0, Utc::now()).await?)
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ListedProduct {
    #[serde(flatten)]
    pub product: Product,
    pub event_product_id: Uuid,
    pub status: String,
    pub discount_percent: Option<Decimal>,
    pub location_category_id: Option<Uuid>,
    pub location_label: Option<String>,
    pub internal_note: Option<String>,
    pub sale: Option<SaleInfo>,
    /// Returned by the cron after the bazaar (#305)
    #[serde(with = "crate::shape::ms_opt")]
    pub auto_returned_at: Option<DateTime<Utc>>,
    /// Returned by settling the seller: taking that back can put it on sale again (#411)
    pub returned_by_settlement: Option<bool>,
    /// The seller leaves it to the bazaar as a donation when it does not sell (#423)
    pub donation_released: Option<bool>,
    /// The label shows another choice; the current one counts
    pub donation_label_outdated: Option<bool>,
    /// Looked for and not found when giving back what was not sold (#495)
    pub missing: Option<bool>,
    /// Taken in, and somebody reserved it or agreed a price
    pub reserved: Option<bool>,
}

async fn listed_products(
    ctx: &mut Ctx,
    event: Uuid,
) -> AppResult<Vec<(EventProduct, Product, Option<String>)>> {
    let relations: Vec<EventProduct> = sql_as!(
        fetch_all,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT {EVENT_PRODUCT_COLUMNS} FROM event_products ep WHERE ep.event_id = $1 ORDER BY ep.created_at, ep.id"
        )),
        event
    );
    let products = docs::products_where(
        ctx.conn(),
        "p.id IN (SELECT product_id FROM event_products WHERE event_id = $1)",
        event,
    )
    .await?;
    let labels: Vec<(Uuid, String)> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT id, label FROM event_location_categories WHERE event_id = $1",
        event
    );
    let mut products: HashMap<_, _> = products.into_iter().map(|p| (p.id, p)).collect();
    let labels: HashMap<_, _> = labels.into_iter().collect();
    Ok(relations
        .into_iter()
        .filter_map(|relation| {
            // (event_id, product_id) is unique. Preserve the order of the relations.
            let product = products.remove(&relation.product_id)?;
            let label = relation
                .location_category_id
                .and_then(|id| labels.get(&id).cloned());
            Some((relation, product, label))
        })
        .collect())
}

/// The items of an event for visitors: the viewer's own and those ready for sale.
/// Only the team and the event's sellers see more than visitors.
fn products_for_event_audience<'a>(
    conn: &'a mut PgConnection,
    user: Uuid,
    args: &'a serde_json::Value,
) -> BoxFuture<'a, sqlx::Result<Audience>> {
    async move {
        let Ok(args) = EventArgs::deserialize(args) else {
            return Ok(Audience::Personal);
        };
        Ok(if is_bystander(conn, args.event_id.0, user).await? {
            Audience::Visitors
        } else {
            Audience::Personal
        })
    }
    .boxed()
}

async fn get_products_for_event(ctx: &mut Ctx, args: EventArgs) -> AppResult<Vec<ListedProduct>> {
    let event_id = args.event_id.0;
    ctx.read(Topic::Event(event_id));
    let Some(event) = docs::event(ctx.conn(), event_id).await? else {
        return Ok(Vec::new());
    };
    ctx.catalog_end = Some(event.end_date);
    let viewer = ctx.user;
    let team = match viewer {
        Some(user) => has_any_role_or_admin(ctx.conn(), event_id, user, &TEAM).await?,
        None => false,
    };
    // Blocked by moderation: only the event team and admins still see the items
    if event.moderation.is_some() && !team {
        return Ok(Vec::new());
    }
    // Hidden from whom the event is hidden; sellers still see their own items
    if let Some(user) = viewer {
        ctx.read(Topic::User(user));
    }
    // Without the online list visitors only reach an item through the QR code on its label
    let open = team
        || (event.resolved_features().public_catalog
            && admitted_by_visibility(ctx.conn(), &event, viewer).await?
            && is_live(&event));
    // After the bazaar its items are no longer public (#169), sellers still see their own
    let over = event.end_date < Utc::now() && !team;
    Ok(listed_products(ctx, event_id)
        .await?
        .into_iter()
        // Rejected items are not offered, not even in the seller's own view of the listing
        .filter(|(relation, product, _)| {
            relation.status != "rejected"
                && (Some(product.vendor_id) == viewer
                    || (open && !over && product.ready_for_sale && product.moderation.is_none()))
        })
        .map(|(relation, product, label)| ListedProduct {
            product: product.without_private_fields(),
            event_product_id: relation.id,
            status: relation.status,
            discount_percent: relation.discount_percent,
            location_category_id: relation.location_category_id,
            location_label: label,
            internal_note: None,
            sale: None,
            auto_returned_at: None,
            returned_by_settlement: None,
            donation_released: None,
            donation_label_outdated: None,
            missing: None,
            reserved: None,
        })
        .collect())
}

/// All items of an event with intake state, notes and sales, for the event team.
async fn get_products_for_event_management(
    ctx: &mut Ctx,
    args: EventArgs,
) -> AppResult<Vec<ListedProduct>> {
    let event_id = args.event_id.0;
    require_team(ctx, event_id).await?;
    ctx.read(Topic::Event(event_id));
    let donations = docs::event(ctx.conn(), event_id)
        .await?
        .is_some_and(|event| event.resolved_features().donations);
    // What was actually paid: offers and negotiated prices differ from the label
    let purchases = docs::purchases_where(ctx.conn(), "event_id = $1", event_id).await?;
    let mut by_product = HashMap::new();
    for purchase in &purchases {
        if let Some(id) = purchase.product_id {
            by_product.entry(id).or_insert(purchase);
        }
    }
    ctx.read(Topic::Reservations(event_id));
    let reserved = reservations::reserved_in(ctx.conn(), event_id).await?;
    Ok(listed_products(ctx, event_id)
        .await?
        .into_iter()
        .map(|(relation, product, label)| {
            let sale = (relation.status == "sold")
                .then(|| by_product.get(&product.id).copied())
                .flatten()
                .map(sales::sale_info);
            let released = donations && relation.donation_released_at.is_some();
            let missing = relation.missing_at.is_some() && may_be_missing(&relation.status);
            let label_outdated = donations
                && donations::label_outdated(event_id, released, product.label_donation_event);
            ListedProduct {
                product,
                event_product_id: relation.id,
                status: relation.status,
                discount_percent: relation.discount_percent,
                location_category_id: relation.location_category_id,
                location_label: label,
                internal_note: relation.internal_note,
                sale,
                auto_returned_at: relation.auto_returned_at,
                returned_by_settlement: relation.returned_by_settlement.then_some(true),
                donation_released: released.then_some(true),
                donation_label_outdated: label_outdated.then_some(true),
                missing: missing.then_some(true),
                reserved: reserved.contains(&relation.id).then_some(true),
            }
        })
        .collect())
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct EventProductDetails {
    #[serde(flatten)]
    relation: EventProduct,
    product: Product,
    vendor: Option<User>,
    location_label: Option<String>,
    /// Taken in, and somebody reserved it or agreed a price
    reserved: bool,
}

async fn get_event_product(
    ctx: &mut Ctx,
    args: EventProductArgs,
) -> AppResult<Option<EventProductDetails>> {
    let view = require_seller_view(ctx, args.event_id.0).await?;
    ctx.read(Topic::Product(args.product_id.0));
    let Some(relation) = relation(ctx.conn(), args.event_id.0, args.product_id.0).await? else {
        return Ok(None);
    };
    let Some(product) = docs::product(ctx.conn(), args.product_id.0).await? else {
        return Ok(None);
    };
    ctx.read(Topic::User(product.vendor_id));
    let vendor = docs::user(ctx.conn(), product.vendor_id)
        .await?
        .map(|vendor| view.user(vendor));
    let location_label: Option<String> = match relation.location_category_id {
        Some(id) => {
            sql_scalar!(
                fetch_optional,
                ctx.conn(),
                "SELECT label FROM event_location_categories WHERE id = $1",
                id
            )
        }
        None => None,
    };
    ctx.read(Topic::Reservations(relation.event_id));
    let reserved = reservations::reserved_among(ctx.conn(), &[relation.id])
        .await?
        .contains(&relation.id);
    Ok(Some(EventProductDetails {
        reserved,
        relation,
        product,
        vendor,
        location_label,
    }))
}

/// The relation, after checking the viewer is in the event team.
async fn team_relation(ctx: &mut Ctx, id: Uuid) -> AppResult<EventProduct> {
    ctx.require_user()?;
    let relation = relation_by_id(ctx.conn(), id)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.product"))?;
    require_team(ctx, relation.event_id).await?;
    Ok(relation)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct NoteArgs {
    event_product_id: Id,
    note: String,
    /// The note the team saw ("" for none), e.g. when written offline: refused if someone
    /// changed it since, so an older note does not overwrite a newer one
    from_note: Option<String>,
}

/// The organizers' note on an item, e.g. the hook number on the key board; empty removes it.
async fn set_event_product_note(ctx: &mut Ctx, args: NoteArgs) -> AppResult<()> {
    let relation = team_relation(ctx, args.event_product_id.0).await?;
    let note = args.note.trim();
    let current = relation.internal_note.as_deref().unwrap_or("");
    if let Some(from) = &args.from_note
        && current != from.trim()
        && current != note
    {
        return Err(AppError::bad_request("product.noteChanged"));
    }
    if note.chars().count() > MAX_INTERNAL_NOTE_LENGTH {
        return Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "product.noteTooLong",
            &[("max", &MAX_INTERNAL_NOTE_LENGTH.to_string())],
        ));
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE event_products SET internal_note = NULLIF($2, '') WHERE id = $1",
        relation.id,
        note
    );
    ctx.touch(Topic::Event(relation.event_id));
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct DiscountArgs {
    event_id: Id,
    product_id: Id,
    discount_percent: f64,
}

/// The seller discounts an item handed in at the running event, up to the event's
/// maximum; a discount can only go up.
async fn update_product_discount(ctx: &mut Ctx, args: DiscountArgs) -> AppResult<()> {
    let (user, product) = own_product(ctx, args.product_id.0).await?;
    let event = docs::require_event(ctx, args.event_id.0).await?;
    if let Some(code) = discount_unavailable(&event, Utc::now()) {
        return Err(AppError::bad_request(code));
    }
    let max = event.resolved_features().max_discount_percent;
    if !(0.0..=f64::from(max)).contains(&args.discount_percent) {
        return Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "discount.max",
            &[("max", &max.to_string())],
        ));
    }
    let relation = relation(ctx.conn(), event.id, product.id)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.product"))?;
    if relation.status != "available" {
        return Err(AppError::bad_request("discount.onlyAvailable"));
    }
    let percent = Decimal::from_f64(args.discount_percent)
        .unwrap_or_default()
        .cents();
    if relation
        .discount_percent
        .is_some_and(|current| percent < current)
    {
        return Err(AppError::bad_request("discount.onlyIncrease"));
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE event_products SET discount_percent = $2 WHERE id = $1",
        relation.id,
        percent
    );
    touch_listing(ctx, event.id, product.id, user);
    Ok(())
}

#[derive(Deserialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
enum Status {
    Announced,
    Available,
    Sold,
    Returned,
}

impl Status {
    fn as_str(self) -> &'static str {
        match self {
            Self::Announced => "announced",
            Self::Available => "available",
            Self::Sold => "sold",
            Self::Returned => "returned",
        }
    }

    /// What a helper needs to move an item from `current` to this status: taking a
    /// returned item back in undoes the return, so it is part of the return.
    fn permission_from(self, current: &str) -> Permission {
        match self {
            Self::Announced => Permission::Intake,
            Self::Available if current == "returned" => Permission::Return,
            Self::Available => Permission::Intake,
            Self::Sold => Permission::Sale,
            Self::Returned => Permission::Return,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct StatusArgs {
    event_product_id: Id,
    status: Status,
    location_category_id: Option<Id>,
    /// The status the team saw, e.g. when done offline: refused if the item has moved on
    /// since (another device accepted it and it was sold)
    from_status: Option<Status>,
}

async fn check_location(ctx: &mut Ctx, event: Uuid, location: Uuid) -> AppResult<()> {
    let ok: bool = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT EXISTS (SELECT 1 FROM event_location_categories WHERE id = $1 AND event_id = $2)",
        location,
        event
    );
    if ok {
        Ok(())
    } else {
        Err(AppError::bad_request("event.invalidLocationCategory"))
    }
}

/// The event team moves an item on: intake (with location), return (`give_back`), back in.
async fn update_product_status(ctx: &mut Ctx, args: StatusArgs) -> AppResult<Uuid> {
    // Only the cash desk sells (purchases.*): it books the purchase with the status
    if args.status == Status::Sold {
        return Err(AppError::bad_request("product.sellAtCheckout"));
    }
    let relation = team_relation(ctx, args.event_product_id.0).await?;
    // First whether the step still fits: a stale offline replay is told the item changed,
    // not that a permission for some other step is missing
    if let Some(from) = args.from_status
        && relation.status != from.as_str()
        && relation.status != args.status.as_str()
    {
        return Err(AppError::bad_request("product.statusChanged"));
    }
    // The step as the team member meant it: from the status they saw, if they sent it
    let from = args
        .from_status
        .map_or(relation.status.as_str(), |from| from.as_str());
    let permission = args.status.permission_from(from);
    require_permission(ctx, relation.event_id, permission).await?;
    // Rejected is final for the intake; only undoRejection brings the item back
    if relation.status == "rejected" {
        return Err(AppError::bad_request("product.rejected"));
    }
    // Kept by the bazaar; only donations.undo brings it back
    if relation.status == "donated" {
        return Err(AppError::bad_request("donation.donated"));
    }
    // Only purchases.undoSale takes a sale back: it also deletes the purchase, otherwise
    // the item could be sold and paid out twice
    if relation.status == "sold" {
        return Err(AppError::bad_request("product.alreadySold"));
    }
    let event = docs::require_event(ctx, relation.event_id).await?;
    sales::assert_settlement_open(&event)?;
    let product = docs::product(ctx.conn(), relation.product_id).await?;
    if let Some(product) = &product {
        // Handing over has rules of its own: `give_back`
        if args.status != Status::Returned {
            assert_vendor_not_paid_out(ctx.conn(), relation.event_id, product.vendor_id).await?;
        }
        // The intake checks a self-declared fee group first (#302)
        if args.status == Status::Available && relation.status == "announced" {
            fee_groups::assert_group_decided(ctx.conn(), &event, product.vendor_id).await?;
            assert_address_known(ctx.conn(), &event, product.vendor_id).await?;
        }
    }
    if args.status == Status::Announced {
        undo_acceptance(ctx, &event, &relation, product.as_ref()).await?;
        return Ok(relation.id);
    }
    if args.location_category_id.is_some() && args.status != Status::Available {
        return Err(AppError::bad_request("event.locationOnlyOnAccept"));
    }
    if let (Status::Returned, Some(product)) = (args.status, &product) {
        let by = GivesBack::Team {
            seller: product.vendor_id,
            items: &[relation.id],
        };
        give_back(ctx, relation.event_id, by).await?;
        return Ok(relation.id);
    }
    if let Some(location) = args.location_category_id {
        check_location(ctx, relation.event_id, location.0).await?;
    }
    let title = product
        .as_ref()
        .map_or_else(|| "Artikel".to_owned(), |p| p.title.clone());
    if args.status == Status::Available && relation.status == "returned" {
        // Taken back in after a return: same as undoing it
        reopen_closed_offers(ctx, relation.id, &title, "return").await?;
    }
    // Whoever takes an item in has it in their hands: not missing any more
    sql_exec!(
        ctx.conn(),
        "UPDATE event_products SET status = $2::event_product_status, auto_returned_at = NULL,
           missing_at = NULL,
           location_category_id = CASE WHEN $3 THEN $4 ELSE location_category_id END
         WHERE id = $1",
        relation.id,
        args.status.as_str(),
        args.location_category_id.is_some(),
        args.location_category_id.map(|id| id.0)
    );
    if let Some(product) = product {
        if args.status == Status::Available {
            record_offers(ctx.conn(), &event, product.vendor_id, &[product.id]).await?;
        }
        touch_listing(ctx, relation.event_id, product.id, product.vendor_id);
    }
    Ok(relation.id)
}

/// The item was taken in by mistake (#469): it is announced again, as if it never came, and
/// costs no intake fee, which counts the accepted items. Not once it was sold, donated or
/// handed back (checked before), nor while somebody reserved it to pick it up. The row is
/// locked, so a sale or reservation at the same moment comes before or after.
async fn undo_acceptance(
    ctx: &mut Ctx,
    event: &Event,
    relation: &EventProduct,
    product: Option<&Product>,
) -> AppResult<()> {
    if relation.status == "announced" {
        return Ok(());
    }
    sql_exec!(
        ctx.conn(),
        "SELECT 1 FROM event_products WHERE id = $1 FOR UPDATE",
        relation.id
    );
    // What only the cron returned nobody handed back, see `donations::NOT_HANDED_BACK`
    if relation.status == "returned" && relation.auto_returned_at.is_none() {
        return Err(AppError::bad_request("product.undoAcceptReturned"));
    }
    // Kept for somebody, by a reservation or an agreed price
    let agreed = super::reservations::reserved_among(ctx.conn(), &[relation.id]).await?;
    if !agreed.is_empty() || super::reservations::is_held(ctx, relation.id).await? {
        return Err(AppError::bad_request("product.undoAcceptReserved"));
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE event_products SET status = 'announced', auto_returned_at = NULL,
           location_category_id = NULL, missing_at = NULL
         WHERE id = $1",
        relation.id
    );
    if let Some(product) = product {
        forget_offer(ctx.conn(), event.id, product.vendor_id, product.id).await?;
        touch_listing(ctx, event.id, product.id, product.vendor_id);
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct MissingArgs {
    event_product_id: Id,
    missing: bool,
}

/// Items that can be missing: unsold ones the bazaar has or thinks it gave back.
fn may_be_missing(status: &str) -> bool {
    matches!(status, "available" | "returned")
}

/// The team did not find the item when giving back what was not sold, or found it again
/// (#495). It only tells the others; what the item counts for stays as it is.
async fn set_missing(ctx: &mut Ctx, args: MissingArgs) -> AppResult<()> {
    let relation = team_relation(ctx, args.event_product_id.0).await?;
    require_permission(ctx, relation.event_id, Permission::Return).await?;
    if args.missing && !may_be_missing(&relation.status) {
        return Err(AppError::bad_request("product.statusChanged"));
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE event_products SET missing_at = CASE WHEN $2 THEN COALESCE(missing_at, now()) END
         WHERE id = $1",
        relation.id,
        args.missing
    );
    ctx.touch(Topic::Event(relation.event_id));
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Updated {
    updated_count: i64,
}

/// Intake of all announced items of a seller at once.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AcceptAllArgs {
    event_id: Id,
    vendor_id: Id,
    /// The announced items the team saw, e.g. when done offline: only these are accepted,
    /// not ones the seller announced since (they were not handed in)
    seen_product_ids: Option<Vec<Id>>,
}

async fn mark_all_vendor_products_available(
    ctx: &mut Ctx,
    args: AcceptAllArgs,
) -> AppResult<Updated> {
    require_permission(ctx, args.event_id.0, Permission::Intake).await?;
    let event = docs::require_event(ctx, args.event_id.0).await?;
    let seen = args
        .seen_product_ids
        .map(|ids| ids.into_iter().map(|id| id.0).collect());
    let updated_count = accept_announced(ctx, &event, args.vendor_id.0, seen).await?;
    Ok(Updated { updated_count })
}

/// The intake of the seller's announced items, all of them or only `seen`; the right to it is
/// the caller's to check. Returns how many it took in.
pub async fn accept_announced(
    ctx: &mut Ctx,
    event: &Event,
    vendor: Uuid,
    seen: Option<Vec<Uuid>>,
) -> AppResult<i64> {
    assert_vendor_not_paid_out(ctx.conn(), event.id, vendor).await?;
    fee_groups::assert_group_decided(ctx.conn(), event, vendor).await?;
    assert_address_known(ctx.conn(), event, vendor).await?;
    let products: Vec<Uuid> = sql_scalar!(fetch_all, ctx.conn(), "UPDATE event_products ep SET status = 'available' FROM products p
         WHERE ep.product_id = p.id AND ep.event_id = $1 AND p.vendor_id = $2 AND ep.status = 'announced'
           AND ($3::uuid[] IS NULL OR p.id = ANY($3))
         RETURNING p.id", event.id, vendor, seen);
    if !products.is_empty() {
        record_offers(ctx.conn(), event, vendor, &products).await?;
    }
    for product in &products {
        touch_listing(ctx, event.id, *product, vendor);
    }
    Ok(products.len() as i64)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct LeftoverArgs {
    event_id: Id,
    /// The items the team saw as left over: only these go back, not ones taken in since
    product_ids: Vec<Id>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LeftoversReturned {
    returned_count: i64,
    seller_count: i64,
}

/// After the bazaar the team returns all items still available at once (#305), instead
/// of scanning each. Sold, announced and rejected items stay as they are; so do the items
/// of sellers already paid out, whose settlement is done, and what sellers left to the
/// bazaar as a donation: a person confirms that (`donations.confirm`).
async fn return_leftovers(ctx: &mut Ctx, args: LeftoverArgs) -> AppResult<LeftoversReturned> {
    let event_id = args.event_id.0;
    require_permission(ctx, event_id, Permission::Return).await?;
    let event = docs::require_event(ctx, event_id).await?;
    if event.end_date > Utc::now() {
        return Err(AppError::bad_request("leftovers.notOver"));
    }
    sales::assert_settlement_open(&event)?;
    let products: Vec<Uuid> = args.product_ids.into_iter().map(|id| id.0).collect();
    let returned = give_back(ctx, event_id, GivesBack::AllAtOnce(&products)).await?;
    let sellers: std::collections::HashSet<Uuid> = returned.iter().map(|r| r.seller_id).collect();
    Ok(LeftoversReturned {
        returned_count: returned.len() as i64,
        seller_count: sellers.len() as i64,
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ReturnToSellerArgs {
    event_id: Id,
    seller_id: Id,
    /// Of the items those the team keeps as a donation (#423)
    #[serde(default)]
    donated_product_ids: Vec<Id>,
}

/// The seller is here and takes everything along that did not sell, also what the cron had
/// marked as returned. Only the items: the money is settled on its own, e.g. by transfer.
async fn return_to_seller(ctx: &mut Ctx, args: ReturnToSellerArgs) -> AppResult<Returned> {
    let (event_id, seller) = (args.event_id.0, args.seller_id.0);
    let by = require_permission(ctx, event_id, Permission::Return).await?;
    let event = docs::require_event(ctx, event_id).await?;
    sales::assert_settlement_open(&event)?;
    let donated: Vec<Uuid> = args
        .donated_product_ids
        .into_iter()
        .map(|id| id.0)
        .collect();
    donations::donate(ctx, &event, &donated, by, None).await?;
    let items: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT ep.id FROM event_products ep JOIN products p ON p.id = ep.product_id
         WHERE ep.event_id = $1 AND p.vendor_id = $2
           AND (ep.status = 'available'
                OR (ep.status = 'returned' AND ep.auto_returned_at IS NOT NULL
                    AND ep.missing_at IS NULL))",
        event_id,
        seller
    );
    let by = GivesBack::Team {
        seller,
        items: &items,
    };
    Ok(Returned {
        returned: give_back(ctx, event_id, by).await?.len(),
    })
}

#[derive(Serialize)]
struct Returned {
    returned: usize,
}

/// Who gives items back to their sellers. It decides which items may go and how they are
/// marked; everything else about a return is the same, see `give_back`.
pub enum GivesBack<'a> {
    /// The team hands these items (`event_products`) of one seller over, to the seller or to
    /// whoever brought the pickup pass: also what the cron had returned, or was missing.
    Team { seller: Uuid, items: &'a [Uuid] },
    /// The team returns what is left at once (#305), of these products. What sellers left to
    /// the bazaar stays: a person confirms that (`donations.confirm`).
    AllAtOnce(&'a [Uuid]),
    /// Nobody did, so the cron marks them. Also donations nobody confirmed, so nothing stays
    /// open for good; marked as they are, the team can still confirm them.
    Cron,
    /// Paying the seller out, which settles the rest of their items
    Settlement(Uuid),
}

#[derive(sqlx::FromRow)]
pub struct GivenBack {
    pub id: Uuid,
    pub product_id: Uuid,
    pub seller_id: Uuid,
    pub title: String,
}

/// The one way items go back to their sellers. Not those of sellers already paid out in cash,
/// whose settlement is final (money on the account says nothing about the items): the team is told when it hands some over, the rest skips them. What
/// only the cron returned can still be handed over (`event_roles::is_handover_closed`). Open
/// offers and reservations of the items end. The caller checks the rights.
pub async fn give_back(ctx: &mut Ctx, event: Uuid, by: GivesBack<'_>) -> AppResult<Vec<GivenBack>> {
    let handing_over = matches!(by, GivesBack::Team { .. });
    if let GivesBack::Team { seller, .. } = by
        && is_handover_closed(ctx.conn(), event, seller).await?
    {
        return Err(AppError::bad_request("seller.paidOutUndoFirst"));
    }
    let (set, id, which, items, seller) = match by {
        GivesBack::Team { seller, items } => (
            "auto_returned_at = NULL, missing_at = NULL",
            "ep.id",
            "ep.status IN ('announced', 'available', 'returned')".to_owned(),
            Some(items),
            Some(seller),
        ),
        GivesBack::AllAtOnce(products) => (
            "auto_returned_at = NULL",
            "p.id",
            format!("ep.status = 'available' AND NOT {}", donations::RELEASED),
            Some(products),
            None,
        ),
        GivesBack::Cron => (
            "auto_returned_at = now()",
            "p.id",
            "ep.status = 'available'".to_owned(),
            None,
            None,
        ),
        GivesBack::Settlement(seller) => (
            "returned_by_settlement = true",
            "p.id",
            "ep.status = 'available'".to_owned(),
            None,
            Some(seller),
        ),
    };
    // The settlement itself has just marked its seller as paid out
    let settling = matches!(by, GivesBack::Settlement(_));
    let returned: Vec<GivenBack> = sql_as!(
        fetch_all,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "UPDATE event_products ep SET status = 'returned', {set}
             FROM products p
             WHERE ep.product_id = p.id AND ep.event_id = $1
               AND ($2::uuid[] IS NULL OR {id} = ANY($2)) AND {which}
               AND ($3::uuid IS NULL OR p.vendor_id = $3)
               AND ($4 OR ($5 AND ep.auto_returned_at IS NOT NULL)
                 OR NOT EXISTS (SELECT 1 FROM event_sellers s
                 WHERE s.event_id = ep.event_id AND s.user_id = p.vendor_id AND s.payout_received
                   AND NOT s.paid_by_transfer))
             RETURNING ep.id, p.id AS product_id, p.vendor_id AS seller_id, p.title"
        )),
        event,
        items,
        seller,
        settling,
        handing_over
    );
    for item in &returned {
        close_offers_for_event_product(ctx, item.id, &item.title, "return").await?;
        touch_listing(ctx, event, item.product_id, item.seller_id);
    }
    Ok(returned)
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

/// Takes a returned item back in; needs the flag allow_undo_inventory_actions.
async fn undo_return(ctx: &mut Ctx, args: RelationArgs) -> AppResult<Success> {
    ctx.require_user()?;
    if !flags::get(ctx.conn(), flags::UNDO_INVENTORY_ACTIONS, false).await? {
        return Err(AppError::forbidden("feature.disabled"));
    }
    let relation = team_relation(ctx, args.event_product_id.0).await?;
    require_permission(ctx, relation.event_id, Permission::Return).await?;
    if relation.status != "returned" {
        return Err(AppError::bad_request("product.notReturned"));
    }
    sales::assert_settlement_open(&docs::require_event(ctx, relation.event_id).await?)?;
    let product = docs::product(ctx.conn(), relation.product_id).await?;
    if let Some(product) = &product {
        assert_vendor_not_paid_out(ctx.conn(), relation.event_id, product.vendor_id).await?;
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE event_products SET status = 'available', auto_returned_at = NULL WHERE id = $1",
        relation.id
    );
    let title = product
        .as_ref()
        .map_or_else(|| "Artikel".to_owned(), |p| p.title.clone());
    reopen_closed_offers(ctx, relation.id, &title, "return").await?;
    if let Some(product) = product {
        touch_listing(ctx, relation.event_id, product.id, product.vendor_id);
    }
    Ok(Success { success: true })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RejectArgs {
    event_id: Id,
    /// Only this seller's items, e.g. right after the intake of what they brought
    vendor_id: Option<Id>,
    /// The announced items the team saw: only these are turned down, not ones the seller
    /// announced since
    product_ids: Vec<Id>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Rejected {
    rejected_count: i64,
    seller_count: i64,
}

/// Titles named in the mail; more are only counted
const MAX_TITLES_IN_MAIL: usize = 20;

/// "„Ski“, „Helm“ and 3 more": the items a mail is about.
pub fn named_items(t: T, titles: &[String]) -> String {
    let named = titles
        .iter()
        .take(MAX_TITLES_IN_MAIL)
        .map(|title| t.t("participation.rejected.item", &[("title", title)]))
        .collect::<Vec<_>>()
        .join(", ");
    match titles.len().saturating_sub(MAX_TITLES_IN_MAIL) as i64 {
        0 => named,
        more => t.count("participation.rejected.more", more, &[("items", &named)]),
    }
}

/// The team turns down announced items the sellers did not hand in on time, for the whole
/// bazaar or one seller. Helpers with the intake right may do it too. Each seller gets one
/// mail for all of their items. Sellers already paid out are left alone: their settlement
/// is done and left these items out anyway.
async fn reject_not_handed_in(ctx: &mut Ctx, args: RejectArgs) -> AppResult<Rejected> {
    let event_id = args.event_id.0;
    let reviewer = require_permission(ctx, event_id, Permission::Intake).await?;
    let event = docs::require_event(ctx, event_id).await?;
    if event.end_date < Utc::now() {
        return Err(AppError::bad_request("rejection.past"));
    }
    let vendor = args.vendor_id.map(|id| id.0);
    if let Some(vendor) = vendor {
        assert_vendor_not_paid_out(ctx.conn(), event_id, vendor).await?;
    }
    let products: Vec<Uuid> = args.product_ids.into_iter().map(|id| id.0).collect();
    let mut rejected: Vec<(Uuid, Uuid, Uuid, String)> = sql_as!(
        fetch_all,
        ctx.conn(),
        "UPDATE event_products ep SET status = 'rejected', rejected_at = now(), rejected_by = $4,
           discount_percent = NULL
         FROM products p
         WHERE ep.product_id = p.id AND ep.event_id = $1 AND ep.status = 'announced'
           AND p.id = ANY($2) AND ($3::uuid IS NULL OR p.vendor_id = $3)
           AND NOT EXISTS (SELECT 1 FROM event_sellers s
             WHERE s.event_id = ep.event_id AND s.user_id = p.vendor_id AND s.payout_received)
         RETURNING ep.id, p.id, p.vendor_id, p.title",
        event_id,
        &products,
        vendor,
        reviewer
    );
    rejected.sort_by(|a, b| a.3.cmp(&b.3));
    let mut by_seller: std::collections::BTreeMap<Uuid, Vec<String>> = Default::default();
    for (relation, product, vendor, title) in &rejected {
        close_offers_for_event_product(ctx, *relation, title, "removed").await?;
        touch_listing(ctx, event_id, *product, *vendor);
        by_seller.entry(*vendor).or_default().push(title.clone());
    }
    for (vendor, titles) in &by_seller {
        notify_rejected(ctx, &event, *vendor, titles).await?;
    }
    Ok(Rejected {
        rejected_count: rejected.len() as i64,
        seller_count: by_seller.len() as i64,
    })
}

/// Tags the marker of a rejection mail; broadcasts share its area and bazaar.
const REJECTION_NOTICE: &str = "rejection";

/// One mail per seller and turn, naming the items; the marker belongs to the bazaar's
/// page, which lists them too.
async fn notify_rejected(
    ctx: &mut Ctx,
    event: &Event,
    vendor: Uuid,
    titles: &[String],
) -> AppResult<()> {
    let count = titles.len() as i64;
    let (event_title, path) = (
        event.title.clone(),
        notifications::own_bazaar_path(event.id),
    );
    notifications::notify_user_at_event(
        ctx,
        vendor,
        |t: T| {
            let values = [("event", event_title.as_str())];
            let mut paragraphs = vec![t.count("participation.rejected.text", count, &values)];
            paragraphs.push(named_items(t, titles));
            paragraphs.push(t.count("participation.rejected.final", count, &[]));
            Content {
                subject: t.count("participation.rejected.subject", count, &values),
                heading: t.count("participation.rejected.heading", count, &[]),
                paragraphs,
                link: t.link("participation.openEvent", path.clone()),
                ..Content::default()
            }
        },
        Some(Area::Messages),
        Some(event.id),
        Some(REJECTION_NOTICE),
        chrono::Duration::zero(),
    )
    .await?;
    Ok(())
}

/// Takes a rejection back: the item is announced again, as before. Within the seller's
/// item limit, still ready for the bazaar, not for a seller the organizer excluded
/// meanwhile and not after the seller's payout. The seller learns of it by mail; once no
/// rejected item is left, the marker of the rejection mail goes.
async fn undo_rejection(ctx: &mut Ctx, args: RelationArgs) -> AppResult<Success> {
    let relation = team_relation(ctx, args.event_product_id.0).await?;
    require_permission(ctx, relation.event_id, Permission::Intake).await?;
    if relation.status != "rejected" {
        return Ok(Success { success: true });
    }
    let event = docs::require_event(ctx, relation.event_id).await?;
    if event.end_date < Utc::now() {
        return Err(AppError::bad_request("rejection.past"));
    }
    let product = docs::product(ctx.conn(), relation.product_id)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.product"))?;
    if exclusion(ctx.conn(), event.id, product.vendor_id)
        .await?
        .is_some()
    {
        return Err(AppError::bad_request("rejection.sellerExcluded"));
    }
    // Left the bazaar meanwhile: the rejected row stayed, the seller did not
    if !has_role(ctx.conn(), event.id, product.vendor_id, Role::Seller).await? {
        return Err(AppError::bad_request("rejection.sellerLeft"));
    }
    // The settlement is done and left the item out; announced again it could be taken in
    assert_vendor_not_paid_out(ctx.conn(), event.id, product.vendor_id).await?;
    if product.sold {
        return Err(AppError::bad_request("product.alreadySold"));
    }
    assert_ready_for_event(ctx.conn(), &product, &event).await?;
    assert_item_limit(ctx, &event, product.vendor_id, 1).await?;
    category_limits::assert_space(
        ctx,
        &event,
        product.vendor_id,
        product.product_category,
        None,
    )
    .await?;
    sql_exec!(
        ctx.conn(),
        "UPDATE event_products SET status = 'announced', rejected_at = NULL, rejected_by = NULL
         WHERE id = $1",
        relation.id
    );
    touch_listing(ctx, event.id, product.id, product.vendor_id);
    notify_rejection_undone(ctx, &event, &product).await?;
    Ok(Success { success: true })
}

/// Tells the seller the item is announced again. The marker of the rejection mail stays
/// while other items of theirs are still rejected at the bazaar.
async fn notify_rejection_undone(ctx: &mut Ctx, event: &Event, product: &Product) -> AppResult<()> {
    let vendor = product.vendor_id;
    let still_rejected: bool = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT EXISTS (SELECT 1 FROM event_products ep JOIN products p ON p.id = ep.product_id
                        WHERE ep.event_id = $1 AND p.vendor_id = $2 AND ep.status = 'rejected')",
        event.id,
        vendor
    );
    if !still_rejected {
        sql_exec!(
            ctx.conn(),
            "DELETE FROM unread_notices
             WHERE user_id = $1 AND area = 'messages' AND event_id = $2 AND reason = $3",
            vendor,
            event.id,
            REJECTION_NOTICE
        );
        ctx.touch(Topic::User(vendor));
    }
    let (event_title, title, path) = (
        event.title.clone(),
        product.title.clone(),
        notifications::own_bazaar_path(event.id),
    );
    notifications::notify_user(
        ctx,
        vendor,
        |t: T| {
            let values = [("event", event_title.as_str()), ("title", title.as_str())];
            Content {
                subject: t.t("participation.rejectionUndone.subject", &values),
                heading: t.t("participation.rejectionUndone.heading", &[]),
                paragraphs: vec![t.t("participation.rejectionUndone.text", &values)],
                link: t.link("participation.openEvent", path.clone()),
                ..Content::default()
            }
        },
        None,
        chrono::Duration::zero(),
    )
    .await?;
    Ok(())
}
