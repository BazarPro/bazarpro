//! Sellers bring their own item list from a CSV or Excel file into "Meine Artikel" (#417).
//! The app reads the file and shows a preview; only the chosen rows come here. They are
//! announced nowhere: choosing items for a bazaar stays its own step with its own checks.

use std::collections::{BTreeMap, HashMap};

use rust_decimal::Decimal;
use serde::Deserialize;
use serde_json::Value;
use uuid::Uuid;

use super::category_fields::{self, CategoryField, FieldIndex};
use super::products::{
    attributes_json, check_attribute_lengths, check_condition, check_item_texts, price,
};
use crate::error::{AppError, AppResult};
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::Id;

/// Items per import. Same as MAX_OWN_IMPORT_ITEMS in src/lib/csvImport.ts.
const MAX_ITEMS: usize = 500;

pub fn register(registry: &mut Registry) {
    register!(registry, Mutation "products.importMyProducts" => import_my_products);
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
    /// Random, one per confirmed import: sent again (double click, lost answer) it adds nothing
    request_id: Id,
    items: Vec<ImportItem>,
}

/// Creates the items in the seller's own stock, all or nothing. Returns their number.
async fn import_my_products(ctx: &mut Ctx, args: ImportArgs) -> AppResult<usize> {
    let user = ctx.require_user()?;
    if args.items.is_empty() {
        return Err(AppError::bad_request("product.importEmpty"));
    }
    if args.items.len() > MAX_ITEMS {
        return Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "product.importTooMany",
            &[("max", &MAX_ITEMS.to_string())],
        ));
    }
    let index = FieldIndex::load(ctx.conn()).await?;
    let mut fields: HashMap<Uuid, Vec<CategoryField>> = HashMap::new();
    let count = args.items.len();
    let mut ids: Vec<Uuid> = Vec::with_capacity(count);
    let mut titles: Vec<String> = Vec::with_capacity(count);
    let mut descriptions: Vec<String> = Vec::with_capacity(count);
    let mut conditions: Vec<String> = Vec::with_capacity(count);
    let mut categories: Vec<Uuid> = Vec::with_capacity(count);
    let mut prices: Vec<Decimal> = Vec::with_capacity(count);
    let mut attributes: Vec<Value> = Vec::with_capacity(count);
    for (position, item) in args.items.into_iter().enumerate() {
        let title = item.title.trim().to_owned();
        if title.chars().count() < 3 {
            return Err(AppError::bad_request("product.titleTooShort"));
        }
        let description = item.description.trim().to_owned();
        check_item_texts(&title, &description, None)?;
        check_condition(&item.condition)?;
        let category = item.product_category.0;
        if !index.categories.iter().any(|c| c.id == category) {
            return Err(AppError::not_found("notFound.category"));
        }
        // A main category only groups its sub-categories
        if index.categories.iter().any(|c| c.parent == Some(category)) {
            return Err(AppError::bad_request("product.chooseSubcategory"));
        }
        let fields = fields
            .entry(category)
            .or_insert_with(|| index.fields(category));
        check_attribute_lengths(fields, item.attributes.as_ref())?;
        prices.push(price(item.price)?);
        attributes.push(attributes_json(category_fields::sanitize_attributes(
            fields,
            item.attributes.as_ref(),
        )));
        // The same request leads to the same ids, so a repeated one finds its items there
        ids.push(Uuid::new_v5(
            &user,
            format!("import:{}:{position}", args.request_id.0).as_bytes(),
        ));
        titles.push(title);
        descriptions.push(description);
        conditions.push(item.condition);
        categories.push(category);
    }
    sql_exec!(
        ctx.conn(),
        "INSERT INTO products (id, title, vendor_id, description, condition, category_id, price,
           ready_for_sale, sold, attributes)
         SELECT i.id, i.title, $1, i.description, i.condition::product_condition, i.category, i.price,
           true, false, i.attributes
         FROM UNNEST($2::uuid[], $3::text[], $4::text[], $5::text[], $6::uuid[], $7::numeric[],
           $8::jsonb[]) AS i (id, title, description, condition, category, price, attributes)
         ON CONFLICT (id) DO NOTHING",
        user,
        &ids,
        &titles,
        &descriptions,
        &conditions,
        &categories,
        &prices,
        &attributes
    );
    ctx.touch(Topic::User(user));
    ctx.touch(Topic::Table("products"));
    Ok(count)
}
