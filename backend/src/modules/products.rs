//! Items of sellers.

use std::collections::{BTreeMap, HashMap, HashSet};

use chrono::{DateTime, Utc};
use rust_decimal::Decimal;
use rust_decimal::prelude::FromPrimitive;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use serde_with::skip_serializing_none;
use sqlx::PgConnection;
use uuid::Uuid;

use super::access::is_platform_admin;
use super::categories::assert_for_items;
use super::category_fields::{self, Attribute};
use super::category_limits;
use super::docs::{self, Event, EventProduct, Product};
use super::donations;
use super::event_products::{
    Events, announce_at, are_relations_locked, assert_category_allowed, fields_of,
    is_product_locked, missing_for_event, missing_label, pick_active_listing, relations_of_product,
    relations_of_products, withdraw_except,
};
use super::event_roles::find_organizer_event;
use super::events::{admitted_by_visibility, is_live};
use super::features::discount_unavailable;
use super::reservations::reserved_among;
use super::sales::{self, SaleInfo};
use super::seller_records::{ItemChange, assert_item_data_unchanged};
use crate::error::{AppError, AppResult};
use crate::money::Cents;
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry, check_id_count};
use crate::shape::{Id, ms_opt};
use crate::storage;

pub fn register(registry: &mut Registry) {
    register!(registry, Mutation "products.generateUploadUrl" => generate_upload_url);
    register!(registry, Mutation "products.addProduct" => add_product);
    register!(registry, Mutation "products.updateProduct" => update_product);
    register!(registry, Mutation "products.addProductImages" => add_product_images);
    register!(registry, Mutation "products.addProductAttributes" => add_product_attributes);
    register!(registry, Mutation "products.setProductReadyForSale" => set_product_ready_for_sale);
    register!(registry, Mutation "products.deleteProduct" => delete_product);
    register!(registry, Mutation "products.deleteProducts" => delete_products);
    register!(registry, Query "products.canDeleteProduct" => can_delete_product);
    register!(registry, Query "products.getProduct" => get_product);
    register!(registry, Query "products.getImageUrls" => get_image_urls);
    register!(registry, Query "products.getMyProducts" => get_my_products);
}

const CONDITIONS: [&str; 4] = ["new", "very-good", "good", "ok"];

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NoArgs {}

/// All items that are not hidden, without the private fields.
/// Signed-in users only, so the storage cannot be filled anonymously. The upload goes to
/// the returned address and answers `{storageId}`.
async fn generate_upload_url(ctx: &mut Ctx, _: NoArgs) -> AppResult<String> {
    if ctx.user.is_none() {
        return Err(AppError::unauthorized("auth.loginToUpload"));
    }
    Ok(format!("{}/api/files", ctx.state.config.site_url))
}

/// Rejects values longer than their field allows, e.g. sizes that would not fit on the
/// labels. Only sizes are that short; other fields are cut at 120 characters.
pub(super) fn check_attribute_lengths(
    fields: &[category_fields::CategoryField],
    attributes: Option<&BTreeMap<String, String>>,
) -> AppResult<()> {
    match category_fields::too_long(fields, attributes) {
        Some(field) => Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "product.sizeTooLong",
            &[("max", &field.max_length().to_string())],
        )),
        None => Ok(()),
    }
}

/// Shared checks of the optional fields: attributes of the category only, minimum price
/// below the price.
pub(super) async fn normalize_extras(
    conn: &mut PgConnection,
    category: Uuid,
    price: Decimal,
    attributes: Option<&BTreeMap<String, String>>,
    minimum_price: Option<f64>,
) -> AppResult<(Option<BTreeMap<String, String>>, Option<Decimal>)> {
    let fields = &fields_of(conn, category).await?;
    check_attribute_lengths(fields, attributes)?;
    let minimum = match minimum_price {
        Some(minimum) if !minimum.is_finite() || minimum < 0.0 => {
            return Err(AppError::bad_request("product.minimumNegative"));
        }
        Some(minimum) => {
            let minimum = Decimal::from_f64(minimum).unwrap_or_default().cents();
            if minimum >= price {
                return Err(AppError::bad_request("product.minimumAbovePrice"));
            }
            Some(minimum)
        }
        None => None,
    };
    Ok((
        category_fields::sanitize_attributes(fields, attributes),
        minimum,
    ))
}

/// Highest price of an item, so it fits on the labels next to the size; whole euros may
/// go up to MAX_WHOLE_PRICE, they are printed without cents. Same as in
/// src/shared/constants.ts.
const MAX_PRICE: Decimal = Decimal::from_parts(99_999, 0, 0, false, 2);
pub(super) const MAX_WHOLE_PRICE: Decimal = Decimal::from_parts(9_999, 0, 0, false, 0);

pub(super) fn price(value: f64) -> AppResult<Decimal> {
    if !value.is_finite() || value < 0.0 {
        return Err(AppError::bad_request("product.priceNegative"));
    }
    let price = Decimal::from_f64(value).unwrap_or_default().cents();
    if price > MAX_PRICE && (!price.fract().is_zero() || price > MAX_WHOLE_PRICE) {
        return Err(AppError::bad_request("product.priceTooHigh"));
    }
    Ok(price)
}

pub(super) fn check_condition(condition: &str) -> AppResult<()> {
    if CONDITIONS.contains(&condition) {
        Ok(())
    } else {
        Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "INVALID_ARGUMENTS",
            &[("details", "condition")],
        ))
    }
}

pub(super) async fn check_category(conn: &mut PgConnection, category: Uuid) -> AppResult<()> {
    let exists: bool = sql_scalar!(
        fetch_one,
        conn,
        "SELECT EXISTS (SELECT 1 FROM categories WHERE id = $1)",
        category
    );
    if exists {
        Ok(())
    } else {
        Err(AppError::not_found("notFound.category"))
    }
}

pub async fn set_images(ctx: &mut Ctx, product: Uuid, images: &[Id]) -> AppResult<()> {
    for image in images {
        storage::ensure_exists(ctx.conn(), image.0).await?;
    }
    sql_exec!(
        ctx.conn(),
        "DELETE FROM product_images WHERE product_id = $1",
        product
    );
    for (position, image) in images.iter().enumerate() {
        sql_exec!(
            ctx.conn(),
            "INSERT INTO product_images (product_id, position, file_id) VALUES ($1, $2, $3)",
            product,
            position as i16,
            image.0
        );
    }
    Ok(())
}

pub(super) fn attributes_json(attributes: Option<BTreeMap<String, String>>) -> Value {
    serde_json::to_value(attributes.unwrap_or_default()).unwrap_or_default()
}

/// Touches what shows the item: its page, the lists of its events and the seller's lists.
async fn touch_product(ctx: &mut Ctx, product: Uuid, vendor: Uuid) -> sqlx::Result<()> {
    ctx.touch(Topic::Product(product));
    ctx.touch(Topic::User(vendor));
    ctx.touch(Topic::Table("products"));
    let events: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT event_id FROM event_products WHERE product_id = $1",
        product
    );
    for event in events {
        ctx.touch(Topic::Event(event));
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AddArgs {
    title: String,
    vendor_id: Id,
    description: String,
    condition: String,
    images: Vec<Id>,
    product_category: Id,
    price: f64,
    ready_for_sale: bool,
    sold: bool,
    attributes: Option<BTreeMap<String, String>>,
    accepts_offers: Option<bool>,
    minimum_price: Option<f64>,
}

/// Title and description of an item within their limits (text_limits); unchanged ones
/// stay as stored.
pub(super) fn check_item_texts(
    title: &str,
    description: &str,
    stored: Option<&docs::Product>,
) -> AppResult<()> {
    use super::text_limits::check;
    check("itemTitle", title, stored.map(|p| p.title.as_str()))?;
    check(
        "itemDescription",
        description,
        stored.map(|p| p.description.as_str()),
    )
}

async fn add_product(ctx: &mut Ctx, args: AddArgs) -> AppResult<Uuid> {
    let user = ctx.require_user()?;
    if args.vendor_id.0 != user {
        return Err(AppError::forbidden("auth.forbidden"));
    }
    check_item_texts(&args.title, &args.description, None)?;
    check_condition(&args.condition)?;
    check_category(ctx.conn(), args.product_category.0).await?;
    assert_for_items(ctx.conn(), args.product_category.0).await?;
    let price = price(args.price)?;
    let (attributes, minimum) = normalize_extras(
        ctx.conn(),
        args.product_category.0,
        price,
        args.attributes.as_ref(),
        args.minimum_price,
    )
    .await?;
    let id: Uuid = sql_scalar!(fetch_one, ctx.conn(), "INSERT INTO products (title, vendor_id, description, condition, category_id, price, ready_for_sale,
           sold, attributes, accepts_offers, minimum_price)
         VALUES ($1, $2, $3, $4::product_condition, $5, $6, $7, $8, $9, $10, $11) RETURNING id", &args.title, user, &args.description, &args.condition, args.product_category.0, price, args.ready_for_sale, args.sold, attributes_json(attributes), args.accepts_offers, minimum);
    set_images(ctx, id, &args.images).await?;
    touch_product(ctx, id, user).await?;
    Ok(id)
}

async fn own_product(ctx: &mut Ctx, id: Uuid) -> AppResult<Product> {
    let user = ctx.require_user()?;
    let product = docs::product(ctx.conn(), id)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.product"))?;
    if product.vendor_id != user {
        return Err(AppError::forbidden("auth.forbidden"));
    }
    Ok(product)
}

async fn own_unlocked_product(ctx: &mut Ctx, id: Uuid) -> AppResult<Product> {
    let product = own_product(ctx, id).await?;
    if is_product_locked(ctx.conn(), id, Utc::now()).await? {
        return Err(AppError::bad_request("product.locked"));
    }
    Ok(product)
}

/// The own item unless it is gone: sold or donated. Whether it is at a bazaar right now,
/// where only what does not touch the label or the sale may change.
async fn own_kept_product(ctx: &mut Ctx, id: Uuid) -> AppResult<(Product, bool)> {
    let product = own_product(ctx, id).await?;
    let relations = relations_of_product(ctx.conn(), id).await?;
    if product.sold
        || relations
            .iter()
            .any(|r| r.status == "sold" || r.status == "donated")
    {
        return Err(AppError::bad_request("product.locked"));
    }
    let handed_in =
        are_relations_locked(ctx.conn(), &relations, &mut Events::default(), Utc::now()).await?;
    Ok((product, handed_in))
}

/// An edit must not remove what an upcoming event of the item requires, e.g. its last
/// photo or a required field like the frame number.
async fn assert_ready_for_upcoming_events(ctx: &mut Ctx, product: &Product) -> AppResult<()> {
    let fields = &fields_of(ctx.conn(), product.product_category).await?;
    let now = Utc::now();
    for relation in relations_of_product(ctx.conn(), product.id).await? {
        // Back with the seller or turned down: that bazaar asks for nothing any more
        if relation.status != "announced" && relation.status != "available" {
            continue;
        }
        let Some(event) = docs::event(ctx.conn(), relation.event_id).await? else {
            continue;
        };
        if event.end_date < now {
            continue;
        }
        let missing = missing_for_event(product, &event, fields);
        if missing.iter().any(|m| m == "photo") {
            return Err(AppError::coded(
                axum::http::StatusCode::BAD_REQUEST,
                "product.photoRequired",
                &[("event", &event.title)],
            ));
        }
        if let Some(field) = missing.iter().find(|m| m.starts_with("field:")) {
            return Err(AppError::coded(
                axum::http::StatusCode::BAD_REQUEST,
                "product.fieldRequired",
                &[
                    ("event", &event.title),
                    ("field", &missing_label(field, fields)),
                ],
            ));
        }
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct UpdateArgs {
    product_id: Id,
    title: String,
    description: String,
    condition: String,
    product_category: Id,
    images: Vec<Id>,
    price: f64,
    ready_for_sale: bool,
    attributes: Option<BTreeMap<String, String>>,
    accepts_offers: Option<bool>,
    minimum_price: Option<f64>,
    /// The bazaars it is announced for from now on, saved in one step with the data they
    /// ask for; without it they stay
    event_ids: Option<Vec<Id>>,
}

/// The seller edits an item and chooses its bazaars. The data is checked against the
/// bazaars it is for afterwards: one it leaves asks for nothing any more, one it joins
/// sees the new data. All or nothing.
async fn update_product(ctx: &mut Ctx, args: UpdateArgs) -> AppResult<()> {
    let (product, handed_in) = own_kept_product(ctx, args.product_id.0).await?;
    let wanted: Option<Vec<Uuid>> = args
        .event_ids
        .as_ref()
        .map(|ids| ids.iter().map(|id| id.0).collect());
    if let Some(wanted) = &wanted {
        withdraw_except(ctx, &product, wanted).await?;
    }
    if handed_in {
        update_handed_in(ctx, &product, &args).await?;
    } else {
        update_all(ctx, &product, &args).await?;
    }
    if let Some(wanted) = &wanted {
        let product = docs::product(ctx.conn(), product.id)
            .await?
            .ok_or_else(|| AppError::not_found("notFound.product"))?;
        announce_at(ctx, &product, wanted).await?;
    }
    Ok(())
}

/// At a bazaar the item stays what the team took in and the label says. Description,
/// photos and negotiating are still up to the seller (#482).
async fn update_handed_in(ctx: &mut Ctx, product: &Product, args: &UpdateArgs) -> AppResult<()> {
    check_item_texts(&product.title, &args.description, Some(product))?;
    let (attributes, minimum) = normalize_extras(
        ctx.conn(),
        product.product_category,
        product.price,
        args.attributes.as_ref(),
        args.minimum_price,
    )
    .await?;
    let stored: BTreeMap<String, String> = product
        .attributes
        .as_ref()
        .and_then(|a| serde_json::from_value(a.clone()).ok())
        .unwrap_or_default();
    if args.title != product.title
        || args.condition != product.condition
        || args.product_category.0 != product.product_category
        || price(args.price)? != product.price
        || attributes.unwrap_or_default() != stored
    {
        return Err(AppError::bad_request("product.handedInFixed"));
    }
    let next = Product {
        images: args.images.iter().map(|id| id.0).collect(),
        ..product.clone()
    };
    // Only the photos can lack now; what the item never had is not asked for afterwards
    if next.images.is_empty() && !product.images.is_empty() {
        assert_ready_for_upcoming_events(ctx, &next).await?;
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE products SET description = $2, accepts_offers = $3, minimum_price = $4,
           updated_at = now()
         WHERE id = $1",
        product.id,
        &args.description,
        args.accepts_offers,
        minimum
    );
    set_images(ctx, product.id, &args.images).await?;
    touch_product(ctx, product.id, product.vendor_id).await?;
    Ok(())
}

/// Everything about an item that is with its seller, except the fixed data of a bazaar
/// that keeps a record.
async fn update_all(ctx: &mut Ctx, product: &Product, args: &UpdateArgs) -> AppResult<()> {
    check_item_texts(&args.title, &args.description, Some(product))?;
    check_condition(&args.condition)?;
    check_category(ctx.conn(), args.product_category.0).await?;
    if args.product_category.0 != product.product_category {
        assert_for_items(ctx.conn(), args.product_category.0).await?;
        // The bazaars it is announced for must take the new category
        let events: Vec<Uuid> = sql_scalar!(
            fetch_all,
            ctx.conn(),
            "SELECT event_id FROM event_products WHERE product_id = $1 AND status = 'announced'",
            product.id
        );
        for event in events {
            if let Some(event) = docs::event(ctx.conn(), event).await?
                && event.end_date >= Utc::now()
            {
                assert_category_allowed(ctx.conn(), args.product_category.0, &event).await?;
                category_limits::assert_space(
                    ctx,
                    &event,
                    product.vendor_id,
                    args.product_category.0,
                    Some(product.product_category),
                )
                .await?;
            }
        }
    }
    let price = price(args.price)?;
    let (attributes, minimum) = normalize_extras(
        ctx.conn(),
        args.product_category.0,
        price,
        args.attributes.as_ref(),
        args.minimum_price,
    )
    .await?;
    let empty = BTreeMap::new();
    assert_item_data_unchanged(
        ctx.conn(),
        product,
        &ItemChange {
            title: Some(&args.title),
            category: Some(args.product_category.0),
            price: Some(price),
            attributes: Some(attributes.as_ref().unwrap_or(&empty)),
        },
    )
    .await?;
    let next = Product {
        title: args.title.clone(),
        description: args.description.clone(),
        condition: args.condition.clone(),
        product_category: args.product_category.0,
        images: args.images.iter().map(|id| id.0).collect(),
        price,
        ready_for_sale: args.ready_for_sale,
        attributes: attributes
            .clone()
            .map(|a| serde_json::to_value(a).unwrap_or_default()),
        accepts_offers: args.accepts_offers,
        minimum_price: minimum,
        ..product.clone()
    };
    assert_ready_for_upcoming_events(ctx, &next).await?;
    sql_exec!(ctx.conn(), "UPDATE products SET title = $2, description = $3, condition = $4::product_condition, category_id = $5,
           price = $6, ready_for_sale = $7, attributes = $8, accepts_offers = $9, minimum_price = $10,
           updated_at = now()
         WHERE id = $1", product.id, &args.title, &args.description, &args.condition, args.product_category.0, price, args.ready_for_sale, attributes_json(attributes), args.accepts_offers, minimum);
    set_images(ctx, product.id, &args.images).await?;
    touch_product(ctx, product.id, product.vendor_id).await?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ImagesArgs {
    product_id: Id,
    images: Vec<Id>,
}

/// Adds photos, e.g. when an event requires one before the item can be announced.
async fn add_product_images(ctx: &mut Ctx, args: ImagesArgs) -> AppResult<()> {
    let (product, _) = own_kept_product(ctx, args.product_id.0).await?;
    let mut images: Vec<Id> = product.images.iter().map(|id| Id(*id)).collect();
    images.extend(args.images);
    set_images(ctx, product.id, &images).await?;
    sql_exec!(
        ctx.conn(),
        "UPDATE products SET updated_at = now() WHERE id = $1",
        product.id
    );
    touch_product(ctx, product.id, product.vendor_id).await?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AttributesArgs {
    product_id: Id,
    attributes: BTreeMap<String, String>,
}

/// Fills in category fields, e.g. the frame number an event requires; keeps the others.
async fn add_product_attributes(ctx: &mut Ctx, args: AttributesArgs) -> AppResult<()> {
    let product = own_unlocked_product(ctx, args.product_id.0).await?;
    let fields = &fields_of(ctx.conn(), product.product_category).await?;
    check_attribute_lengths(fields, Some(&args.attributes))?;
    let mut merged: BTreeMap<String, String> = product
        .attributes
        .as_ref()
        .and_then(|a| serde_json::from_value(a.clone()).ok())
        .unwrap_or_default();
    merged.extend(args.attributes);
    let merged = category_fields::sanitize_attributes(fields, Some(&merged));
    let empty = BTreeMap::new();
    assert_item_data_unchanged(
        ctx.conn(),
        &product,
        &ItemChange {
            title: None,
            category: None,
            price: None,
            attributes: Some(merged.as_ref().unwrap_or(&empty)),
        },
    )
    .await?;
    sql_exec!(
        ctx.conn(),
        "UPDATE products SET attributes = $2, updated_at = now() WHERE id = $1",
        product.id,
        attributes_json(merged)
    );
    touch_product(ctx, product.id, product.vendor_id).await?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ReadyArgs {
    product_id: Id,
    ready_for_sale: bool,
}

async fn set_product_ready_for_sale(ctx: &mut Ctx, args: ReadyArgs) -> AppResult<()> {
    let product = own_product(ctx, args.product_id.0).await?;
    sql_exec!(
        ctx.conn(),
        "UPDATE products SET ready_for_sale = $2 WHERE id = $1",
        product.id,
        args.ready_for_sale
    );
    touch_product(ctx, product.id, product.vendor_id).await?;
    Ok(())
}

/// Items handed in, sold or donated at a bazaar stay until it has ended; returned items are back
/// with the seller and may go right away.
async fn can_delete(
    conn: &mut PgConnection,
    relations: &[EventProduct],
    events: &mut Events,
) -> sqlx::Result<bool> {
    let now = Utc::now();
    for relation in relations {
        if matches!(
            relation.status.as_str(),
            "announced" | "returned" | "rejected"
        ) {
            continue;
        }
        if events
            .get(&mut *conn, relation.event_id)
            .await?
            .is_some_and(|event| event.end_date > now)
        {
            return Ok(false);
        }
    }
    Ok(true)
}

/// Deletes an item of the seller, with its images, offers and questions (the files are left
/// to the cleanup). A sale keeps what the settlement needs (#167).
async fn delete_own_product(ctx: &mut Ctx, id: Uuid) -> AppResult<()> {
    let user = ctx.require_user()?;
    let Some(product) = docs::product(ctx.conn(), id).await? else {
        return Ok(());
    };
    if product.vendor_id != user {
        return Err(AppError::forbidden("auth.forbidden"));
    }
    let relations = relations_of_product(ctx.conn(), id).await?;
    if !can_delete(ctx.conn(), &relations, &mut Events::default()).await? {
        return Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "product.acceptedNoDelete",
            &[("title", &product.title)],
        ));
    }
    touch_product(ctx, id, user).await?;
    sql_exec!(ctx.conn(), "DELETE FROM products WHERE id = $1", id);
    Ok(())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct IdArgs {
    id: Id,
}

async fn delete_product(ctx: &mut Ctx, args: IdArgs) -> AppResult<()> {
    own_product(ctx, args.id.0).await?;
    delete_own_product(ctx, args.id.0).await
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct IdsArgs {
    ids: Vec<Id>,
}

async fn delete_products(ctx: &mut Ctx, args: IdsArgs) -> AppResult<()> {
    ctx.require_user()?;
    for id in args.ids {
        delete_own_product(ctx, id.0).await?;
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ProductArgs {
    product_id: Id,
}

async fn can_delete_product(ctx: &mut Ctx, args: ProductArgs) -> AppResult<bool> {
    let Some(user) = ctx.user else {
        return Ok(false);
    };
    ctx.read(Topic::Product(args.product_id.0));
    let Some(product) = docs::product(ctx.conn(), args.product_id.0).await? else {
        return Ok(false);
    };
    if product.vendor_id != user {
        return Ok(false);
    }
    let relations = relations_of_product(ctx.conn(), product.id).await?;
    Ok(can_delete(ctx.conn(), &relations, &mut Events::default()).await?)
}

/// Discount rules of the running event, so the app can explain why discounts are locked.
#[skip_serializing_none]
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscountRules {
    allowed: bool,
    reason: Option<String>,
    max_discount_percent: u32,
    #[serde(with = "ms_opt")]
    discount_starts_at: Option<DateTime<Utc>>,
}

fn discount_rules(event: &Event, now: DateTime<Utc>) -> DiscountRules {
    let features = event.resolved_features();
    let reason = discount_unavailable(event, now).map(|code| crate::i18n::error_text(code, &[]));
    DiscountRules {
        allowed: reason.is_none(),
        reason,
        max_discount_percent: features.max_discount_percent,
        discount_starts_at: features.discount_starts_at,
    }
}

#[derive(Default)]
struct RunningInfo {
    discount_percent: Option<Decimal>,
    discount_rules: Option<DiscountRules>,
    is_available: Option<bool>,
}

/// Discount and availability of the item in the event running right now, if any.
async fn running_event_info(
    conn: &mut PgConnection,
    relations: &[EventProduct],
    events: &mut Events,
    now: DateTime<Utc>,
) -> sqlx::Result<RunningInfo> {
    for relation in relations {
        if let Some(event) = events.get(&mut *conn, relation.event_id).await?
            && event.start_date <= now
            && now <= event.end_date
        {
            return Ok(RunningInfo {
                discount_percent: relation.discount_percent,
                discount_rules: Some(discount_rules(event, now)),
                is_available: Some(relation.status == "available"),
            });
        }
    }
    Ok(RunningInfo::default())
}

/// Where the item is at one of its bazaars, for its seller.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct EventStatus {
    event_id: Uuid,
    event_title: String,
    /// As stored, or `reserved` for an item taken in that somebody reserved
    status: String,
    #[serde(with = "crate::shape::ms")]
    end_date: DateTime<Utc>,
}

/// The item at its bazaars, the one that tells where it is now first: taken in, then
/// announced for the next one, then back from a running one, then the past ones from the
/// latest on. A past bazaar it was never handed in at says nothing and is left out.
async fn event_statuses(
    conn: &mut PgConnection,
    relations: &[EventProduct],
    events: &mut Events,
    reserved: &HashSet<Uuid>,
    now: DateTime<Utc>,
) -> sqlx::Result<Vec<EventStatus>> {
    let mut statuses = Vec::new();
    for relation in relations {
        let Some(event) = events.get(&mut *conn, relation.event_id).await? else {
            continue;
        };
        let past = event.end_date < now;
        if past && matches!(relation.status.as_str(), "announced" | "rejected") {
            continue;
        }
        let rank = match relation.status.as_str() {
            _ if past => (3, -event.end_date.timestamp()),
            "available" => (0, event.start_date.timestamp()),
            "announced" => (1, event.start_date.timestamp()),
            _ => (2, event.start_date.timestamp()),
        };
        let status = if reserved.contains(&relation.id) {
            "reserved".to_owned()
        } else {
            relation.status.clone()
        };
        statuses.push((
            rank,
            EventStatus {
                event_id: event.id,
                event_title: event.title.clone(),
                status,
                end_date: event.end_date,
            },
        ));
    }
    statuses.sort_by_key(|(rank, _)| *rank);
    Ok(statuses.into_iter().map(|(_, status)| status).collect())
}

/// The bazaars of the item as its page prefers them for the team: the running one, then
/// where it is or will be on sale, the next first, then the past ones from the latest on.
async fn events_by_relevance(
    conn: &mut PgConnection,
    relations: &[EventProduct],
    events: &mut Events,
    now: DateTime<Utc>,
) -> sqlx::Result<Vec<Uuid>> {
    let mut ranked = Vec::new();
    for relation in relations {
        let Some(event) = events.get(&mut *conn, relation.event_id).await? else {
            continue;
        };
        let offered = relation.status == "announced" || relation.status == "available";
        let rank = if event.end_date < now {
            (3, -event.end_date.timestamp())
        } else {
            let group = match (event.start_date <= now, offered) {
                (true, true) => 0,
                (true, false) => 1,
                (false, _) => 2,
            };
            (group, event.start_date.timestamp())
        };
        ranked.push((rank, event.id));
    }
    ranked.sort_by_key(|(rank, _)| *rank);
    Ok(ranked.into_iter().map(|(_, id)| id).collect())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ActiveListing {
    event_id: Uuid,
    event_product_id: Uuid,
    event_title: String,
    features: Value,
    /// Whether the viewer may ask and make offers there
    may_participate: bool,
    /// Status in that event and its dates, e.g. for when offers open
    status: String,
    #[serde(with = "crate::shape::ms")]
    start_date: DateTime<Utc>,
    #[serde(with = "crate::shape::ms")]
    end_date: DateTime<Utc>,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ProductDetails {
    #[serde(flatten)]
    product: Product,
    attribute_list: Vec<Attribute>,
    #[serde(serialize_with = "nullable")]
    active_listing: Option<ActiveListing>,
    /// Price can be negotiated at the cash desk; the minimum itself stays private
    is_negotiable: bool,
    /// For search engines: not when the item is only in events that are not public
    indexable: bool,
    vendor_phone: Option<String>,
    vendor_first_name: Option<String>,
    vendor_last_name: Option<String>,
    category_name: String,
    is_organizer: bool,
    #[serde(serialize_with = "nullable")]
    organizer_event_id: Option<Uuid>,
    discount_percent: Option<Decimal>,
    discount_rules: Option<DiscountRules>,
    is_locked: bool,
    /// For the seller only: the item at each of its bazaars, the one that matters now first
    event_statuses: Option<Vec<EventStatus>>,
    is_available: Option<bool>,
}

fn nullable<T: Serialize, S: serde::Serializer>(
    value: &Option<T>,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    value.serialize(serializer)
}

/// The resolved features as the app reads them (resolveEventFeatures).
fn features_json(event: &Event) -> Value {
    let f = event.resolved_features();
    let mut value = serde_json::json!({
        "discounts": f.discounts,
        "maxDiscountPercent": f.max_discount_percent,
        "priceOffers": f.price_offers,
        "minimumPrice": f.minimum_price,
        "questions": f.questions,
        "questionsDuringEventOnly": f.questions_during_event_only,
        "photosOptional": f.photos_optional,
        "volunteerPlan": f.volunteer_plan,
        "donations": f.donations,
        "publicCatalog": f.public_catalog,
        "labelFormat": f.label_format,
        "priceOnLabel": f.price_on_label,
        "labelMark": f.label_mark,
        "privateSellersOnly": f.private_sellers_only,
        "fixedSellerData": f.fixed_seller_data,
        "cardPayments": f.card_payments,
        "reservations": f.reservations,
    });
    let map = value.as_object_mut().expect("object");
    // The item page offers to reserve at the same times as the catalogue
    for (key, at) in [
        ("reservationsStartAt", f.reservations_start_at),
        ("reservationsEndAt", f.reservations_end_at),
        ("reservationsPickupUntil", f.reservations_pickup_until),
    ] {
        if let Some(at) = at {
            map.insert(key.into(), serde_json::json!(crate::shape::to_ms(&at)));
        }
    }
    if let Some(start) = f.discount_starts_at {
        map.insert(
            "discountStartsAt".into(),
            serde_json::json!(crate::shape::to_ms(&start)),
        );
    }
    if !f.required_fields.is_empty() {
        map.insert(
            "requiredFields".into(),
            serde_json::json!(f.required_fields),
        );
    }
    if let Some(limit) = f.max_items_per_seller {
        map.insert("maxItemsPerSeller".into(), serde_json::json!(limit));
    }
    if let Some(limit) = f.max_items_total {
        map.insert("maxItemsTotal".into(), serde_json::json!(limit));
    }
    if let Some(least) = f.min_commission {
        map.insert("minCommission".into(), serde_json::json!(least));
    }
    if let Some(fee) = f.intake_fee {
        map.insert("intakeFee".into(), serde_json::json!(fee));
    }
    if let Some(cap) = f.max_fees_per_seller {
        map.insert("maxFeesPerSeller".into(), serde_json::json!(cap));
    }
    value
}

/// Whether all bazaars of the item are over. An item never registered is not.
async fn is_past_item(
    conn: &mut PgConnection,
    relations: &[EventProduct],
    events: &mut Events,
    now: DateTime<Utc>,
) -> sqlx::Result<bool> {
    for relation in relations {
        if events
            .get(&mut *conn, relation.event_id)
            .await?
            .is_none_or(|event| event.end_date >= now)
        {
            return Ok(false);
        }
    }
    Ok(!relations.is_empty())
}

/// The item page: for the public without private fields; the seller and the organizers
/// of its events see more. Hidden items and items of past bazaars only for seller,
/// event team and admins. Whatever the visibility of its events it opens by its link, so
/// customers scanning the label at the bazaar learn the price; search engines stay out
/// (`indexable`).
async fn get_product(ctx: &mut Ctx, args: ProductArgs) -> AppResult<Option<ProductDetails>> {
    ctx.read(Topic::Product(args.product_id.0));
    let Some(product) = docs::product(ctx.conn(), args.product_id.0).await? else {
        return Ok(None);
    };
    let viewer = ctx.user;
    let now = Utc::now();
    let relations = relations_of_product(ctx.conn(), product.id).await?;
    for relation in &relations {
        ctx.read(Topic::Event(relation.event_id));
    }
    let mut events = Events::default();
    let organizer_event = match viewer {
        Some(user) => {
            let ids = events_by_relevance(ctx.conn(), &relations, &mut events, now).await?;
            find_organizer_event(ctx.conn(), &ids, user).await?
        }
        None => None,
    };
    let is_organizer = organizer_event.is_some();
    let is_locked =
        product.sold || are_relations_locked(ctx.conn(), &relations, &mut events, now).await?;
    let is_owner = viewer == Some(product.vendor_id);
    let is_admin = is_platform_admin(ctx.conn(), viewer).await?;
    let running = running_event_info(ctx.conn(), &relations, &mut events, now).await?;
    if !is_owner && !is_organizer && !is_admin {
        // Items of past bazaars are no longer public (#169), turned down ones never (#252)
        let rejected_everywhere =
            !relations.is_empty() && relations.iter().all(|r| r.status == "rejected");
        if product.moderation.is_some()
            || rejected_everywhere
            || is_past_item(ctx.conn(), &relations, &mut events, now).await?
        {
            return Ok(None);
        }
    }
    let fields = &fields_of(ctx.conn(), product.product_category).await?;
    let listing = pick_active_listing(ctx.conn(), &relations, &mut events, now).await?;
    let mut indexable = relations.is_empty();
    for relation in relations.iter().filter(|r| r.status != "rejected") {
        indexable |= events
            .get(ctx.conn(), relation.event_id)
            .await?
            .is_some_and(|event| {
                event.visibility == "public"
                    && is_live(event)
                    && event.resolved_features().public_catalog
            });
    }
    let may_participate = match &listing {
        // Guests can sign in; for a closed event it takes joining with the code
        Some((event, _)) if event.visibility == "approved" => {
            admitted_by_visibility(ctx.conn(), event, viewer).await?
        }
        _ => true,
    };
    let vendor = if is_organizer {
        ctx.read(Topic::User(product.vendor_id));
        docs::user(ctx.conn(), product.vendor_id).await?
    } else {
        None
    };
    let category: Option<String> = sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT label FROM categories WHERE id = $1",
        product.product_category
    );
    let event_statuses = if is_owner {
        for relation in &relations {
            ctx.read(Topic::Reservations(relation.event_id));
        }
        let ids: Vec<Uuid> = relations.iter().map(|r| r.id).collect();
        let reserved = reserved_among(ctx.conn(), &ids).await?;
        Some(event_statuses(ctx.conn(), &relations, &mut events, &reserved, now).await?)
    } else {
        None
    };
    let is_negotiable = listing.as_ref().is_some_and(|(event, _)| {
        event.resolved_features().minimum_price && product.minimum_price.is_some()
    });
    Ok(Some(ProductDetails {
        attribute_list: category_fields::describe_attributes(fields, product.attributes.as_ref()),
        active_listing: listing.map(|(event, relation)| ActiveListing {
            event_id: event.id,
            event_product_id: relation.id,
            event_title: event.title.clone(),
            features: features_json(&event),
            may_participate,
            status: relation.status,
            start_date: event.start_date,
            end_date: event.end_date,
        }),
        is_negotiable,
        indexable,
        vendor_phone: vendor.as_ref().and_then(|v| v.phone.clone()),
        vendor_first_name: is_organizer.then(|| {
            vendor
                .as_ref()
                .and_then(|v| v.first_name.clone().or_else(|| v.name.clone()))
                .unwrap_or_else(|| "Anonym".to_owned())
        }),
        vendor_last_name: is_organizer.then(|| {
            vendor
                .as_ref()
                .and_then(|v| v.last_name.clone())
                .unwrap_or_default()
        }),
        category_name: category.unwrap_or_else(|| "–".to_owned()),
        is_organizer,
        organizer_event_id: organizer_event,
        discount_percent: running.discount_percent,
        discount_rules: running.discount_rules,
        is_locked,
        event_statuses,
        is_available: running.is_available,
        product: if is_owner || is_organizer {
            product
        } else {
            product.without_private_fields()
        },
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ImageUrlsArgs {
    storage_ids: Vec<Id>,
}

async fn get_image_urls(ctx: &mut Ctx, args: ImageUrlsArgs) -> AppResult<Vec<String>> {
    check_id_count(args.storage_ids.len())?;
    let ids: Vec<Uuid> = args.storage_ids.iter().map(|id| id.0).collect();
    let existing: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT id FROM files WHERE id = ANY($1) AND NOT private",
        &ids
    );
    let config = ctx.state.config.clone();
    Ok(ids
        .into_iter()
        .filter(|id| existing.contains(id))
        .map(|id| storage::url(&config, id))
        .collect())
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ProductWithEvents {
    #[serde(flatten)]
    product: Product,
    event_ids: Vec<Uuid>,
    discount_percent: Option<Decimal>,
    discount_rules: Option<DiscountRules>,
    pending_offer_count: Option<i64>,
    unanswered_question_count: Option<i64>,
    is_locked: bool,
    can_delete: Option<bool>,
    /// Where the item is: its state at the bazaar that matters now, see event_statuses
    event_status: Option<String>,
    is_available: Option<bool>,
    /// Kept by a bazaar as a donation (#423): like a sold item it is gone
    donated: Option<bool>,
    /// Bazaars that may keep it as a donation when it does not sell
    donation_events: Vec<Uuid>,
    /// Sold items: price, fee and payout of the sale
    sale: Option<SaleInfo>,
}

/// The seller's items with their state in events.
async fn get_my_products(ctx: &mut Ctx, _: NoArgs) -> AppResult<Vec<ProductWithEvents>> {
    let user = ctx.require_user()?;
    ctx.read(Topic::User(user));
    let products = docs::products_where(ctx.conn(), "p.vendor_id = $1", user).await?;
    let now = Utc::now();
    // Everything for all items at once: the number of queries does not grow with the items
    let ids: Vec<Uuid> = products.iter().map(|p| p.id).collect();
    let mut relations_by_product = relations_of_products(ctx.conn(), &ids).await?;
    let mut event_ids: Vec<Uuid> = relations_by_product
        .values()
        .flatten()
        .map(|r| r.event_id)
        .collect();
    event_ids.sort_unstable();
    event_ids.dedup();
    let mut events = Events::default();
    events.load(ctx.conn(), &event_ids).await?;
    for event in &event_ids {
        ctx.read(Topic::Reservations(*event));
    }
    let relation_ids: Vec<Uuid> = relations_by_product
        .values()
        .flatten()
        .map(|r| r.id)
        .collect();
    let reserved = reserved_among(ctx.conn(), &relation_ids).await?;
    let sold: Vec<Uuid> = products.iter().filter(|p| p.sold).map(|p| p.id).collect();
    let mut purchases: HashMap<Uuid, docs::Purchase> = HashMap::new();
    for purchase in docs::purchases_where(ctx.conn(), "product_id = ANY($1)", sold).await? {
        if let Some(product) = purchase.product_id {
            // Oldest first, as sorted
            purchases.entry(product).or_insert(purchase);
        }
    }
    // Offers belong to an event of the item; only running or upcoming ones count
    let pending_offers: Vec<(Uuid, i64)> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT o.product_id, count(*) FROM product_offers o JOIN events e ON e.id = o.event_id
         WHERE o.product_id = ANY($1) AND o.status = 'pending' AND e.end_date >= now()
         GROUP BY o.product_id",
        &ids
    );
    let pending_offers: HashMap<Uuid, i64> = pending_offers.into_iter().collect();
    let unanswered: Vec<(Uuid, i64)> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT product_id, count(*) FROM product_questions
         WHERE product_id = ANY($1) AND answer IS NULL AND hidden_at IS NULL GROUP BY product_id",
        &ids
    );
    let unanswered: HashMap<Uuid, i64> = unanswered.into_iter().collect();
    let mut result = Vec::with_capacity(products.len());
    for product in products {
        ctx.read(Topic::Product(product.id));
        let relations = relations_by_product.remove(&product.id).unwrap_or_default();
        for relation in &relations {
            ctx.read(Topic::Event(relation.event_id));
        }
        let event_ids = relations.iter().map(|r| r.event_id).collect();
        let can_delete = can_delete(ctx.conn(), &relations, &mut events).await?;
        if product.sold {
            let purchase = purchases.remove(&product.id);
            result.push(ProductWithEvents {
                event_ids,
                discount_percent: purchase.as_ref().and_then(|p| p.discount_percent),
                discount_rules: None,
                pending_offer_count: Some(0),
                unanswered_question_count: Some(0),
                is_locked: true,
                can_delete: Some(can_delete),
                event_status: None,
                is_available: None,
                donated: None,
                donation_events: Vec::new(),
                sale: purchase.as_ref().map(sales::sale_info),
                product,
            });
            continue;
        }
        let is_locked = are_relations_locked(ctx.conn(), &relations, &mut events, now).await?;
        let running = running_event_info(ctx.conn(), &relations, &mut events, now).await?;
        let statuses = event_statuses(ctx.conn(), &relations, &mut events, &reserved, now).await?;
        let mut donation_events = Vec::new();
        for relation in &relations {
            if relation.donation_released_at.is_some()
                && let Some(event) = events.get(ctx.conn(), relation.event_id).await?
                && donations::released_at(relation, event, now)
            {
                donation_events.push(relation.event_id);
            }
        }
        result.push(ProductWithEvents {
            event_ids,
            discount_percent: running.discount_percent,
            discount_rules: running.discount_rules,
            pending_offer_count: Some(pending_offers.get(&product.id).copied().unwrap_or(0)),
            unanswered_question_count: Some(unanswered.get(&product.id).copied().unwrap_or(0)),
            is_locked,
            can_delete: Some(can_delete),
            event_status: statuses.into_iter().next().map(|status| status.status),
            is_available: running.is_available,
            donated: donations::is_donated(&relations).then_some(true),
            donation_events,
            sale: None,
            product,
        });
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prices_fit_on_the_labels() {
        assert!(price(999.99).is_ok());
        assert!(price(1000.5).is_err());
        assert!(price(1200.0).is_ok());
        assert!(price(9999.0).is_ok());
        assert!(price(10_000.0).is_err());
        assert!(price(-1.0).is_err());
    }
}
