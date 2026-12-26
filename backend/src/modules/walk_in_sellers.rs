//! Walk-in sellers: people who come to the bazaar without an account. An organizer
//! creates them on site; they cannot sign in. The organizers of that event create their
//! items and answer for them.

use std::collections::BTreeMap;

use chrono::Utc;
use rust_decimal::Decimal;
use serde::Deserialize;
use uuid::Uuid;

use super::account_deletion::anonymize;
use super::docs::{self, Event};
use super::event_exclusions::has_handed_in;
use super::event_products::accept_announced;
use super::event_roles::{self, Permission, Role, require_permission};
use super::event_seller::remove_seller_and_coorganizer_roles_for_user;
use super::instance::EMAIL_PATTERN;
use super::products::{
    attributes_json, check_category, check_condition, check_item_texts, normalize_extras, price,
    set_images,
};
use super::seller_numbers::{self, next_seller_number};
use super::seller_records::{keeps_seller_record, profile_field, records_address, snapshot_seller};
use crate::error::{AppError, AppResult};
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::Id;
use crate::storage;

/// Same limit as the product form of sellers
const MAX_WALK_IN_IMAGES: usize = 3;
/// Most items of one CSV import, e.g. the stock list of a shop (#241)
const MAX_IMPORT_ITEMS: usize = 1000;

pub fn register(registry: &mut Registry) {
    register!(registry, Mutation "walkInSellers.createWalkInSeller" => create_walk_in_seller);
    register!(registry, Mutation "walkInSellers.updateWalkInSeller" => update_walk_in_seller);
    register!(registry, Mutation "walkInSellers.deleteWalkInSeller" => delete_walk_in_seller);
    register!(registry, Mutation "walkInSellers.saveWalkInProduct" => save_walk_in_product);
    register!(registry, Mutation "walkInSellers.deleteWalkInProduct" => delete_walk_in_product);
    register!(registry, Mutation "walkInSellers.importWalkInProducts" => import_walk_in_products);
}

/// Event team with the intake right, at an event that is not over.
async fn require_open_event_manager(ctx: &mut Ctx, event: Uuid) -> AppResult<Event> {
    require_permission(ctx, event, Permission::Intake).await?;
    let event = docs::require_event(ctx, event).await?;
    if event.end_date < Utc::now() {
        return Err(AppError::bad_request("event.over"));
    }
    Ok(event)
}

/// Whether the seller was created at this event's desk.
pub async fn is_walk_in_of(ctx: &mut Ctx, event: Uuid, seller: Uuid) -> sqlx::Result<bool> {
    Ok(sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT EXISTS (SELECT 1 FROM users
                        WHERE id = $1 AND managed_by_event_id = $2 AND anonymized_at IS NULL)",
        seller,
        event
    ))
}

/// The seller was created at this event's desk and is not paid out yet.
async fn require_unsettled_walk_in(ctx: &mut Ctx, event: Uuid, seller: Uuid) -> AppResult<()> {
    if !is_walk_in_of(ctx, event, seller).await? {
        return Err(AppError::bad_request("product.walkInOnly"));
    }
    if docs::event_seller(ctx.conn(), event, seller)
        .await?
        .is_some_and(|row| row.payout_received)
    {
        return Err(AppError::bad_request("seller.paidOut"));
    }
    Ok(())
}

/// What the intake writes down about a seller without an account.
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct WalkInDetails {
    pub first_name: String,
    pub last_name: String,
    pub contact_email: Option<String>,
    pub phone: Option<String>,
    pub street: Option<String>,
    pub zip_code: Option<String>,
    pub city: Option<String>,
    /// Code like in a profile; without one Germany
    pub country: Option<String>,
}

fn text(value: &Option<String>) -> Option<&str> {
    value.as_deref().map(str::trim).filter(|v| !v.is_empty())
}

impl WalkInDetails {
    fn check(&self) -> AppResult<()> {
        if self.first_name.trim().is_empty() || self.last_name.trim().is_empty() {
            return Err(AppError::bad_request("profile.nameRequired"));
        }
        super::text_limits::check("personName", &self.first_name, None)?;
        super::text_limits::check("personName", &self.last_name, None)?;
        for part in [&self.street, &self.zip_code, &self.city, &self.country] {
            super::text_limits::check("address", part.as_deref().unwrap_or_default(), None)?;
        }
        if text(&self.contact_email).is_some_and(|e| !EMAIL_PATTERN.is_match(e)) {
            return Err(AppError::bad_request("common.invalidEmail"));
        }
        Ok(())
    }

    /// The proof of a bazaar that keeps a record of its sellers needs the address (#473).
    fn assert_address(&self, event: &Event) -> AppResult<()> {
        let address = [&self.street, &self.zip_code, &self.city];
        if keeps_seller_record(event) && address.into_iter().any(|part| text(part).is_none()) {
            return Err(AppError::bad_request("seller.addressMissing"));
        }
        Ok(())
    }

    /// Only with an address: a country alone says nothing
    fn country(&self) -> Option<&str> {
        let address = text(&self.street)
            .or(text(&self.zip_code))
            .or(text(&self.city));
        address.and(text(&self.country).or(Some("DE")))
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CreateArgs {
    event_id: Id,
    #[serde(flatten)]
    details: WalkInDetails,
}

async fn create_walk_in_seller(ctx: &mut Ctx, args: CreateArgs) -> AppResult<Uuid> {
    let event = require_open_event_manager(ctx, args.event_id.0).await?;
    args.details.assert_address(&event)?;
    insert_seller(ctx, &event, &args.details, None).await
}

/// A seller without an account; `number` was checked to be free, without one the next is taken.
pub async fn insert_seller(
    ctx: &mut Ctx,
    event: &Event,
    details: &WalkInDetails,
    number: Option<i32>,
) -> AppResult<Uuid> {
    details.check()?;
    let (first, last) = (details.first_name.trim(), details.last_name.trim());
    let user: Uuid = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "INSERT INTO users (name, first_name, last_name, phone, contact_email, street, zip_code,
           city, country, status, system_role, needs_onboarding, managed_by_event_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'active', 'user', false, $10) RETURNING id",
        format!("{first} {last}"),
        first,
        last,
        text(&details.phone),
        text(&details.contact_email),
        text(&details.street),
        text(&details.zip_code),
        text(&details.city),
        details.country(),
        event.id
    );
    let number = match number {
        Some(number) => number,
        None => next_seller_number(ctx, event.id).await?,
    };
    sql_exec!(ctx.conn(), "INSERT INTO event_sellers (event_id, user_id, total_fee, commission_fee, payout_amount, payout_received, number)
         VALUES ($1, $2, 0, 0, 0, false, $3)", event.id, user, number);
    event_roles::add_role(ctx, event.id, user, Role::Seller).await?;
    Ok(user)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateArgs {
    event_id: Id,
    seller_id: Id,
    #[serde(flatten)]
    changes: WalkInChanges,
}

/// Fields left out stay: the app may not know them, contact details are not for every helper.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WalkInChanges {
    first_name: Option<String>,
    last_name: Option<String>,
    contact_email: Option<String>,
    phone: Option<String>,
    street: Option<String>,
    zip_code: Option<String>,
    city: Option<String>,
    country: Option<String>,
}

impl WalkInChanges {
    fn applied_to(self, user: &docs::User) -> WalkInDetails {
        WalkInDetails {
            first_name: self
                .first_name
                .or_else(|| user.first_name.clone())
                .unwrap_or_default(),
            last_name: self
                .last_name
                .or_else(|| user.last_name.clone())
                .unwrap_or_default(),
            contact_email: self.contact_email.or_else(|| user.contact_email.clone()),
            phone: self.phone.or_else(|| user.phone.clone()),
            street: self.street.or_else(|| user.street.clone()),
            zip_code: self.zip_code.or_else(|| user.zip_code.clone()),
            city: self.city.or_else(|| user.city.clone()),
            country: self.country.or_else(|| user.country.clone()),
        }
    }
}

/// Corrects what was written down about a seller without an account, who has no profile to
/// do it themselves. Name and address stay once the bazaar recorded them, like in a profile;
/// a record without an address can still get one.
async fn update_walk_in_seller(ctx: &mut Ctx, args: UpdateArgs) -> AppResult<()> {
    let event = require_open_event_manager(ctx, args.event_id.0).await?;
    let seller = args.seller_id.0;
    require_unsettled_walk_in(ctx, event.id, seller).await?;
    let user = docs::user(ctx.conn(), seller)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.user"))?;
    let details = args.changes.applied_to(&user);
    details.check()?;
    details.assert_address(&event)?;
    let recorded = docs::event_seller(ctx.conn(), event.id, seller)
        .await?
        .and_then(|row| row.seller_snapshot)
        .filter(|_| keeps_seller_record(&event));
    let name = [&details.first_name, &details.last_name].map(|part| Some(part.trim()));
    let changes = |fields: &[(&str, Option<&str>)]| {
        fields.iter().any(|(field, value)| {
            profile_field(&user, field).unwrap_or_default() != value.unwrap_or_default()
        })
    };
    if let Some(record) = &recorded {
        let renamed = changes(&[("firstName", name[0]), ("lastName", name[1])]);
        let moved = changes(&[
            ("street", text(&details.street)),
            ("zipCode", text(&details.zip_code)),
            ("city", text(&details.city)),
            ("country", details.country()),
        ]);
        if renamed || (moved && records_address(record)) {
            return Err(AppError::bad_request("seller.detailsRecorded"));
        }
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE users SET name = $2, first_name = $3, last_name = $4, phone = $5,
           contact_email = $6, street = $7, zip_code = $8, city = $9, country = $10
         WHERE id = $1",
        seller,
        format!("{} {}", details.first_name.trim(), details.last_name.trim()),
        name[0],
        name[1],
        text(&details.phone),
        text(&details.contact_email),
        text(&details.street),
        text(&details.zip_code),
        text(&details.city),
        details.country()
    );
    if recorded.is_some_and(|record| !records_address(&record)) {
        sql_exec!(
            ctx.conn(),
            "UPDATE event_sellers SET seller_snapshot = NULL WHERE event_id = $1 AND user_id = $2",
            event.id,
            seller
        );
        snapshot_seller(ctx.conn(), &event, seller, false).await?;
    }
    ctx.touch(Topic::Event(event.id));
    ctx.touch(Topic::User(seller));
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SellerArgs {
    event_id: Id,
    seller_id: Id,
}

/// Deletes a seller created by mistake, e.g. twice, with the items recorded for them. Not once
/// the bazaar took something in: the settlement and the record need them then.
async fn delete_walk_in_seller(ctx: &mut Ctx, args: SellerArgs) -> AppResult<()> {
    let event = require_open_event_manager(ctx, args.event_id.0).await?;
    let seller = args.seller_id.0;
    require_unsettled_walk_in(ctx, event.id, seller).await?;
    if has_handed_in(ctx.conn(), event.id, seller).await? {
        return Err(AppError::bad_request("seller.walkInHasItems"));
    }
    remove_seller_and_coorganizer_roles_for_user(ctx, seller).await?;
    anonymize(ctx, seller).await?;
    close_invitations(ctx, seller).await?;
    ctx.touch(Topic::Event(event.id));
    Ok(())
}

/// The links that would hand this seller over to an account are void.
async fn close_invitations(ctx: &mut Ctx, walk_in: Uuid) -> sqlx::Result<()> {
    sql_exec!(
        ctx.conn(),
        "UPDATE event_invitations SET closed_at = now()
         WHERE walk_in_id = $1 AND closed_at IS NULL",
        walk_in
    );
    Ok(())
}

/// The seller has an account now: their items, number, sales, settlement and what the team
/// noted go to it, and the entry without a login is gone. The account must not sell at the
/// event yet. Returns the seller row and the number.
pub async fn hand_over(
    ctx: &mut Ctx,
    event: &Event,
    walk_in: Uuid,
    account: Uuid,
) -> AppResult<(Uuid, Option<i32>)> {
    // The letters on their labels, unless the account has its own from another bazaar. Before
    // the items: getting one gives the account a new code
    let code: Option<Option<i32>> = sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT w.sort_code FROM users w JOIN users a ON a.id = $2 AND a.sort_code IS NULL
         WHERE w.id = $1",
        walk_in,
        account
    );
    let code = code.flatten();
    if code.is_some() {
        for (user, code) in [(walk_in, None), (account, code)] {
            sql_exec!(
                ctx.conn(),
                "UPDATE users SET sort_code = $2 WHERE id = $1",
                user,
                code
            );
        }
    }
    let products: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "UPDATE products SET vendor_id = $2 WHERE vendor_id = $1 RETURNING id",
        walk_in,
        account
    );
    // Notes, time slots and the choice of the payout follow through their foreign keys
    let seller: (Uuid, Option<i32>) = sql_as!(
        fetch_one,
        ctx.conn(),
        "UPDATE event_sellers SET user_id = $3,
           private_seller_confirmed_at = COALESCE(private_seller_confirmed_at,
                                                  CASE WHEN $4 THEN now() END)
         WHERE event_id = $1 AND user_id = $2 RETURNING id, number",
        event.id,
        walk_in,
        account,
        event.resolved_features().private_sellers_only
    );
    for statement in [
        "UPDATE purchases SET seller_id = $2 WHERE seller_id = $1",
        "UPDATE offer_records SET seller_id = $2 WHERE seller_id = $1",
        "UPDATE pickup_passes SET user_id = $2 WHERE user_id = $1",
        "UPDATE payout_export_items SET user_id = $2 WHERE user_id = $1",
        // The account may have got the same message, e.g. as a helper
        "UPDATE event_broadcast_recipients r SET user_id = $2 WHERE user_id = $1
           AND NOT EXISTS (SELECT 1 FROM event_broadcast_recipients o
                           WHERE o.broadcast_id = r.broadcast_id AND o.user_id = $2)",
    ] {
        sql_exec!(ctx.conn(), statement, walk_in, account);
    }
    event_roles::remove_role(ctx, event.id, walk_in, Role::Seller).await?;
    event_roles::add_role(ctx, event.id, account, Role::Seller).await?;
    anonymize(ctx, walk_in).await?;
    close_invitations(ctx, walk_in).await?;
    for product in products {
        ctx.touch(Topic::Product(product));
    }
    ctx.touch(Topic::Event(event.id));
    ctx.touch(Topic::Sale(event.id));
    ctx.touch(Topic::User(account));
    Ok(seller)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SaveArgs {
    event_id: Id,
    seller_id: Id,
    product_id: Option<Id>,
    title: String,
    description: String,
    condition: String,
    product_category: Id,
    price: f64,
    attributes: Option<BTreeMap<String, String>>,
    accepts_offers: Option<bool>,
    minimum_price: Option<f64>,
    /// Photos taken at the desk; on update they replace the existing ones
    images: Option<Vec<Id>>,
    /// The new item lies on the table: taken in at once instead of announced first
    #[serde(default)]
    accept: bool,
}

/// Creates (or with productId updates) an item of a walk-in seller and lists it in the
/// event; new items go through the normal intake, right away with `accept`.
async fn save_walk_in_product(ctx: &mut Ctx, args: SaveArgs) -> AppResult<Uuid> {
    let event = require_open_event_manager(ctx, args.event_id.0).await?;
    let seller = args.seller_id.0;
    require_unsettled_walk_in(ctx, event.id, seller).await?;
    let item = check_item(
        ctx,
        &args.title,
        &args.condition,
        args.product_category.0,
        args.price,
        args.attributes.as_ref(),
        args.minimum_price,
    )
    .await?;
    if args
        .images
        .as_ref()
        .is_some_and(|images| images.len() > MAX_WALK_IN_IMAGES)
    {
        return Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "product.tooManyImages",
            &[("max", &MAX_WALK_IN_IMAGES.to_string())],
        ));
    }
    let changed = match args.product_id {
        Some(id) => {
            let current: Option<Uuid> = sql_scalar!(
                fetch_optional,
                ctx.conn(),
                "SELECT category_id FROM products WHERE id = $1",
                id.0
            );
            current != Some(args.product_category.0)
        }
        None => true,
    };
    if changed {
        check_new_category(ctx, args.product_category.0, &event).await?;
    }
    // Without an account nobody could answer online offers
    let _ = args.accepts_offers;
    let id = match args.product_id {
        Some(id) => {
            let product = docs::product(ctx.conn(), id.0)
                .await?
                .filter(|p| p.vendor_id == seller)
                .ok_or_else(|| AppError::not_found("notFound.product"))?;
            if product.sold {
                return Err(AppError::bad_request("product.soldNoEdit"));
            }
            check_item_texts(&args.title, &args.description, Some(&product))?;
            sql_exec!(ctx.conn(), "UPDATE products SET title = $2, description = $3, condition = $4::product_condition, category_id = $5,
                   price = $6, attributes = $7, accepts_offers = false, minimum_price = $8, updated_at = now()
                 WHERE id = $1", product.id, &item.title, &args.description, &args.condition, args.product_category.0, item.price, attributes_json(item.attributes), item.minimum_price);
            if let Some(images) = &args.images {
                set_images(ctx, product.id, images).await?;
            }
            product.id
        }
        None => {
            check_item_texts(&args.title, &args.description, None)?;
            // The hall has no more room for walk-in items than for announced ones
            seller_numbers::assert_market_space(ctx, &event, 1).await?;
            let id = insert_item(
                ctx,
                event.id,
                seller,
                item,
                &args.description,
                &args.condition,
                args.product_category.0,
            )
            .await?;
            set_images(ctx, id, args.images.as_deref().unwrap_or(&[])).await?;
            if args.accept {
                accept_announced(ctx, &event, seller, Some(vec![id])).await?;
            }
            id
        }
    };
    ctx.touch(Topic::Event(event.id));
    ctx.touch(Topic::Product(id));
    ctx.touch(Topic::User(seller));
    Ok(id)
}

/// An item's data after the checks of the product form.
struct CheckedItem {
    title: String,
    price: Decimal,
    attributes: Option<BTreeMap<String, String>>,
    minimum_price: Option<Decimal>,
}

/// The checks of the product form; required fields of the event are not enforced, the
/// organizer answers for walk-in items (#241: a missing size must not stop an import).
async fn check_item(
    ctx: &mut Ctx,
    title: &str,
    condition: &str,
    category: Uuid,
    price_value: f64,
    attributes: Option<&BTreeMap<String, String>>,
    minimum_price: Option<f64>,
) -> AppResult<CheckedItem> {
    let title = title.trim().to_owned();
    if title.chars().count() < 3 {
        return Err(AppError::bad_request("product.titleTooShort"));
    }
    let price = price(price_value)?;
    check_condition(condition)?;
    check_category(ctx.conn(), category).await?;
    let (attributes, minimum_price) =
        normalize_extras(ctx.conn(), category, price, attributes, minimum_price).await?;
    Ok(CheckedItem {
        title,
        price,
        attributes,
        minimum_price,
    })
}

/// A category chosen anew must take items and be allowed at the event.
async fn check_new_category(ctx: &mut Ctx, category: Uuid, event: &Event) -> AppResult<()> {
    super::categories::assert_for_items(ctx.conn(), category).await?;
    super::event_products::assert_category_allowed(ctx.conn(), category, event).await
}

/// A new item of the walk-in seller, announced at the event like any other.
async fn insert_item(
    ctx: &mut Ctx,
    event: Uuid,
    seller: Uuid,
    item: CheckedItem,
    description: &str,
    condition: &str,
    category: Uuid,
) -> AppResult<Uuid> {
    let id: Uuid = sql_scalar!(fetch_one, ctx.conn(), "INSERT INTO products (title, vendor_id, description, condition, category_id, price, ready_for_sale,
           sold, attributes, accepts_offers, minimum_price)
         VALUES ($1, $2, $3, $4::product_condition, $5, $6, true, false, $7, false, $8) RETURNING id", &item.title, seller, description, condition, category, item.price, attributes_json(item.attributes), item.minimum_price);
    sql_exec!(
        ctx.conn(),
        "INSERT INTO event_products (event_id, product_id, status) VALUES ($1, $2, 'announced')",
        event,
        id
    );
    Ok(id)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ImportItem {
    title: String,
    description: String,
    condition: String,
    product_category: Id,
    price: f64,
    attributes: Option<BTreeMap<String, String>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ImportArgs {
    event_id: Id,
    seller_id: Id,
    items: Vec<ImportItem>,
}

/// Creates many items of a walk-in seller at once, e.g. from the CSV list of a shop
/// (#241). All or nothing: one invalid item rejects the import, so it can be repeated
/// after a fix without duplicates. Returns the number of items.
async fn import_walk_in_products(ctx: &mut Ctx, args: ImportArgs) -> AppResult<usize> {
    let event = require_open_event_manager(ctx, args.event_id.0).await?;
    let seller = args.seller_id.0;
    require_unsettled_walk_in(ctx, event.id, seller).await?;
    if args.items.is_empty() {
        return Err(AppError::bad_request("product.importEmpty"));
    }
    if args.items.len() > MAX_IMPORT_ITEMS {
        return Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "product.importTooMany",
            &[("max", &MAX_IMPORT_ITEMS.to_string())],
        ));
    }
    // The hall has no more room for imported items than for announced ones
    seller_numbers::assert_market_space(ctx, &event, args.items.len() as i64).await?;
    for item in &args.items {
        check_item_texts(&item.title, &item.description, None)?;
        let checked = check_item(
            ctx,
            &item.title,
            &item.condition,
            item.product_category.0,
            item.price,
            item.attributes.as_ref(),
            None,
        )
        .await?;
        check_new_category(ctx, item.product_category.0, &event).await?;
        insert_item(
            ctx,
            event.id,
            seller,
            checked,
            item.description.trim(),
            &item.condition,
            item.product_category.0,
        )
        .await?;
    }
    ctx.touch(Topic::Event(event.id));
    ctx.touch(Topic::User(seller));
    Ok(args.items.len())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct DeleteArgs {
    event_id: Id,
    product_id: Id,
}

/// Deletes an item recorded by mistake: not when sold or the seller is paid out; its
/// questions and photos go with it.
async fn delete_walk_in_product(ctx: &mut Ctx, args: DeleteArgs) -> AppResult<()> {
    let event = require_open_event_manager(ctx, args.event_id.0).await?;
    let product = docs::product(ctx.conn(), args.product_id.0)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.product"))?;
    require_unsettled_walk_in(ctx, event.id, product.vendor_id).await?;
    let sold_somewhere: bool = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT EXISTS (SELECT 1 FROM event_products WHERE product_id = $1 AND status = 'sold')",
        product.id
    );
    if product.sold || sold_somewhere {
        return Err(AppError::bad_request("product.soldNoDelete"));
    }
    // Event products, questions and offers go with it through the foreign keys
    sql_exec!(ctx.conn(), "DELETE FROM products WHERE id = $1", product.id);
    for image in &product.images {
        storage::delete_later(ctx.conn(), *image).await?;
    }
    ctx.touch(Topic::Event(event.id));
    ctx.touch(Topic::Product(product.id));
    ctx.touch(Topic::User(product.vendor_id));
    Ok(())
}
