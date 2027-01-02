//! Data for the label PDFs.

use std::collections::HashMap;

use chrono::Utc;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use serde_with::skip_serializing_none;
use sqlx::PgConnection;
use uuid::Uuid;

use super::docs::{self, Event, Product};
use super::donations;
use super::event_products::{find_active_listing, relation, relations_of_products};
use super::event_roles::{TEAM, has_any_role_or_admin};
use super::features::{keeps_seller_numbers, label_mark, shows_price_on_label};
use crate::error::{AppError, AppResult};
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::Id;

/// More labels at once would be a huge PDF; nobody prints that many in one go.
const MAX_LABELS: usize = 500;
/// Sorting codes with the same rest differ by the extra letter only: SORT_PATTERNS in
/// src/shared/sortCode.ts and sort_code_patterns() in migration 0023
const SORT_PATTERNS: i32 = 9_956_000;

pub fn register(registry: &mut Registry) {
    register!(registry, Query "labels.getLabelData" => get_label_data);
    register!(registry, Mutation "labels.markPrinted" => mark_printed);
    register!(registry, Query "labels.getSortMarkClashes" => get_sort_mark_clashes);
    register!(registry, Query "labels.getMyBasketLabel" => get_my_basket_label);
    register!(registry, Query "labels.getEventLabelIds" => get_event_label_ids);
    register!(registry, Query "labels.getMyPrintHelp" => get_my_print_help);
    register!(registry, Mutation "labels.askForPrint" => ask_for_print);
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct LabelArgs {
    product_ids: Vec<Id>,
    event_id: Option<Id>,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Label {
    /// The sheet of its bazaar; items without one go on the sheet of the others
    format: String,
    product_id: Uuid,
    title: String,
    /// The seller's lasting code for sorting back; none on QR-only labels
    sort_code: Option<i32>,
    /// The seller's number at this bazaar, where its labels show that instead
    seller_number: Option<i32>,
    size: Option<String>,
    price: Option<Decimal>,
    /// The seller leaves it to the bazaar when it does not sell (#423): a small mark
    donation: Option<bool>,
    /// Never printed or changed since, and not handed in yet
    missing: Option<bool>,
}

#[derive(Serialize)]
struct Labels {
    format: String,
    labels: Vec<Label>,
}

/// The labels of these items were printed: "label missing" goes away for their sellers.
/// Allowed for whoever may print them (see `get_label_data`).
async fn mark_printed(ctx: &mut Ctx, args: LabelArgs) -> AppResult<()> {
    let user = ctx.require_user()?;
    if args.product_ids.len() > MAX_LABELS {
        return Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "product.tooManyLabels",
            &[("max", &MAX_LABELS.to_string())],
        ));
    }
    let team = match args.event_id {
        Some(id) => has_any_role_or_admin(ctx.conn(), id.0, user, &TEAM).await?,
        None => false,
    };
    let event = match args.event_id {
        Some(id) => docs::event(ctx.conn(), id.0).await?,
        None => None,
    };
    let now = Utc::now();
    let ids: Vec<Uuid> = args.product_ids.iter().map(|id| id.0).collect();
    let relations = relations_of_products(ctx.conn(), &ids).await?;
    for id in &args.product_ids {
        let Some(product) = docs::product(ctx.conn(), id.0).await? else {
            continue;
        };
        if product.vendor_id != user {
            let listed = match args.event_id {
                Some(event) => relation(ctx.conn(), event.0, product.id).await?.is_some(),
                None => false,
            };
            if !team || !listed {
                return Err(AppError::forbidden("auth.forbidden"));
            }
        }
        let label_event = match &event {
            Some(event) => Some(event.clone()),
            None => find_active_listing(ctx.conn(), product.id, now)
                .await?
                .map(|(event, _)| event),
        };
        let numbered = match &label_event {
            Some(event) => numbered_seller(ctx, event, product.vendor_id).await?,
            None => None,
        };
        sql_exec!(
            ctx.conn(),
            "UPDATE products SET label_printed_at = now(), label_printed_before = true,
               label_seller_id = $2, label_donation_event = $3 WHERE id = $1",
            product.id,
            numbered.map(|(seller, _)| seller),
            label_event
                .filter(|event| is_released(&relations, event, product.id, now))
                .map(|event| event.id)
        );
        ctx.touch(Topic::Product(product.id));
        ctx.touch(Topic::User(product.vendor_id));
    }
    // The overview tells for whom the team still has to print
    if let Some(event) = event.filter(|event| event.resolved_features().print_help) {
        ctx.touch(Topic::Event(event.id));
    }
    ctx.touch(Topic::Table("products"));
    Ok(())
}

/// Whether the label of the item for `event` gets the donation mark.
fn is_released(
    relations: &HashMap<Uuid, Vec<docs::EventProduct>>,
    event: &Event,
    product: Uuid,
    now: chrono::DateTime<Utc>,
) -> bool {
    relations
        .get(&product)
        .into_iter()
        .flatten()
        .any(|r| r.event_id == event.id && donations::released_at(r, event, now))
}

/// The seller's participation and number, where the labels of the bazaar show it.
async fn numbered_seller(
    ctx: &mut Ctx,
    event: &Event,
    seller: Uuid,
) -> AppResult<Option<(Uuid, i32)>> {
    if !keeps_seller_numbers(event) {
        return Ok(None);
    }
    Ok(docs::event_seller(ctx.conn(), event.id, seller)
        .await?
        .and_then(|row| Some((row.id, row.number?))))
}

/// An item announced at `event`: a label with the number of another bazaar does not fit
/// there, and one without a number does not fit a bazaar that sorts by numbers. Nor does
/// one with the donation mark of another bazaar: the choice was for that one only (#423).
pub async fn outdate_foreign_label(
    ctx: &mut Ctx,
    event: &Event,
    product: &Product,
) -> AppResult<()> {
    let numbered = numbered_seller(ctx, event, product.vendor_id).await?;
    sql_exec!(
        ctx.conn(),
        "UPDATE products SET label_printed_at = NULL
         WHERE id = $1 AND label_text IS NOT NULL
           AND (label_seller_id IS DISTINCT FROM $2 OR label_donation_event <> $3)",
        product.id,
        numbered.map(|(seller, _)| seller),
        event.id
    );
    Ok(())
}

/// The bazaar changed to seller numbers or away from them: the labels printed so far lack
/// the new mark, so the sellers are asked to print them again.
pub async fn outdate_labels(ctx: &mut Ctx, event: Uuid) -> AppResult<()> {
    let sellers: Vec<(Uuid, Uuid)> = sql_as!(
        fetch_all,
        ctx.conn(),
        "UPDATE products p SET label_printed_at = NULL
         FROM event_products ep
         WHERE ep.product_id = p.id AND ep.event_id = $1 AND ep.status = 'announced'
           AND p.label_text IS NOT NULL
         RETURNING p.id, p.vendor_id",
        event
    );
    for (product, seller) in sellers {
        ctx.touch(Topic::Product(product));
        ctx.touch(Topic::User(seller));
    }
    Ok(())
}

/// Title, sorting code or seller number, size and, where the bazaar prints it, the price of the items.
/// With `eventId` for that bazaar (event team or the items' seller); without, for each
/// item's current or next bazaar (own items only).
async fn get_label_data(ctx: &mut Ctx, args: LabelArgs) -> AppResult<Labels> {
    let user = ctx.require_user()?;
    if args.product_ids.len() > MAX_LABELS {
        return Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "product.tooManyLabels",
            &[("max", &MAX_LABELS.to_string())],
        ));
    }
    let event = match args.event_id {
        Some(id) => Some(docs::require_event(ctx, id.0).await?),
        None => None,
    };
    let team = match &event {
        Some(event) => has_any_role_or_admin(ctx.conn(), event.id, user, &TEAM).await?,
        None => false,
    };
    let now = Utc::now();
    let ids: Vec<Uuid> = args.product_ids.iter().map(|id| id.0).collect();
    let relations = relations_of_products(ctx.conn(), &ids).await?;
    let mut formats: Vec<String> = Vec::new();
    let mut labels = Vec::new();
    for id in args.product_ids {
        ctx.read(Topic::Product(id.0));
        let Some(product) = docs::product(ctx.conn(), id.0).await? else {
            continue;
        };
        if product.vendor_id != user {
            // Others' items only for the event team, and only items of that bazaar
            let listed = match &event {
                Some(event) => relation(ctx.conn(), event.id, product.id).await?.is_some(),
                None => false,
            };
            if !team || !listed {
                return Err(AppError::forbidden("auth.forbidden"));
            }
        }
        let label_event: Option<Event> = match &event {
            Some(event) => Some(event.clone()),
            None => find_active_listing(ctx.conn(), product.id, now)
                .await?
                .map(|(event, _)| event),
        };
        let mut price = None;
        // Without a bazaar yet the label stays usable with the seller's code
        let universal = label_event
            .as_ref()
            .is_none_or(|event| label_mark(event) == "universal");
        let sort_code = if universal {
            seller_sort_code(ctx, product.vendor_id).await?
        } else {
            None
        };
        let mut seller_number = None;
        let mut label_format = None;
        if let Some(label_event) = &label_event {
            seller_number = numbered_seller(ctx, label_event, product.vendor_id)
                .await?
                .map(|(_, number)| number);
            let format = label_event.resolved_features().label_format;
            if !formats.contains(&format) {
                formats.push(format.clone());
            }
            label_format = Some(format);
            if shows_price_on_label(label_event) {
                price = Some(product.price);
            }
        }
        let donation = label_event
            .as_ref()
            .is_some_and(|event| is_released(&relations, event, product.id, now));
        // As in the app (labelMissing in useMyProductsFilters.ts)
        let missing = product.label_printed_at.is_none()
            && label_event.as_ref().is_none_or(|event| {
                relations
                    .get(&product.id)
                    .into_iter()
                    .flatten()
                    .any(|r| r.event_id == event.id && r.status == "announced")
            });
        labels.push(Label {
            donation: donation.then_some(true),
            missing: missing.then_some(true),
            format: label_format.unwrap_or_default(),
            product_id: product.id,
            size: product
                .attributes
                .as_ref()
                .and_then(|a| a.get("size"))
                .and_then(|v| v.as_str())
                .map(str::to_owned),
            title: product.title,
            sort_code,
            seller_number,
            price,
        });
    }
    // Items of bazaars with different sheets: each label names its own. Apps from before
    // that put all of them on the large one
    let format = if formats.len() == 1 {
        formats.remove(0)
    } else {
        "standard".to_owned()
    };
    for label in &mut labels {
        if label.format.is_empty() {
            label.format.clone_from(&format);
        }
    }
    Ok(Labels { format, labels })
}

/// The seller's lasting code; given with the first item or bazaar (migration 0020).
pub async fn seller_sort_code(ctx: &mut Ctx, seller: Uuid) -> AppResult<Option<i32>> {
    let code: Option<Option<i32>> = sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT sort_code FROM users WHERE id = $1",
        seller
    );
    Ok(code.flatten())
}

/// `seller_sort_code` for many sellers at once; without an entry for those who have none.
pub async fn seller_sort_codes(
    conn: &mut PgConnection,
    sellers: &[Uuid],
) -> sqlx::Result<HashMap<Uuid, i32>> {
    let codes: Vec<(Uuid, i32)> = sql_as!(
        fetch_all,
        conn,
        "SELECT id, sort_code FROM users WHERE id = ANY($1) AND sort_code IS NOT NULL",
        sellers
    );
    Ok(codes.into_iter().collect())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ClashArgs {
    event_ids: Vec<Id>,
}

/// Bazaars with universal labels among the given ones where another seller has the same
/// pattern as the viewer, so that their labels differ by the extra letter only. Names no one.
async fn get_sort_mark_clashes(ctx: &mut Ctx, args: ClashArgs) -> AppResult<Vec<Uuid>> {
    let user = ctx.require_user()?;
    let mut clashes = Vec::new();
    for id in args.event_ids {
        ctx.read(Topic::Event(id.0));
        let Some(event) = docs::event(ctx.conn(), id.0).await? else {
            continue;
        };
        if label_mark(&event) != "universal" {
            continue;
        }
        let clash: bool = sql_scalar!(fetch_one, ctx.conn(), "SELECT EXISTS (
               SELECT 1
               FROM event_sellers mine
               JOIN users me ON me.id = mine.user_id
               JOIN event_sellers theirs ON theirs.event_id = mine.event_id AND theirs.user_id <> mine.user_id
               JOIN users other ON other.id = theirs.user_id
               WHERE mine.event_id = $1 AND mine.user_id = $2
                 AND other.sort_code % $3 = me.sort_code % $3
             )", event.id, user, SORT_PATTERNS);
        if clash {
            clashes.push(event.id);
        }
    }
    Ok(clashes)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NoArgs {}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct BasketLabel {
    sort_code: i32,
    name: Option<String>,
}

/// What the viewer's basket label shows; none before the first item or bazaar.
async fn get_my_basket_label(ctx: &mut Ctx, _: NoArgs) -> AppResult<Option<BasketLabel>> {
    let user = ctx.require_user()?;
    ctx.read(Topic::User(user));
    let row: Option<(Option<i32>, Option<String>)> = sql_as!(
        fetch_optional,
        ctx.conn(),
        "SELECT sort_code, name FROM users WHERE id = $1",
        user
    );
    Ok(row.and_then(|(code, name)| code.map(|sort_code| BasketLabel { sort_code, name })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventLabelsArgs {
    event_id: Id,
    /// Only of sellers without a printer
    #[serde(default)]
    print_help: bool,
}

/// The items of a bazaar that still need a label, for the team: not sold or returned, one
/// seller after the other, so that the sheets can be handed out by seller.
async fn get_event_label_ids(ctx: &mut Ctx, args: EventLabelsArgs) -> AppResult<Vec<Uuid>> {
    let user = ctx.require_user()?;
    if !has_any_role_or_admin(ctx.conn(), args.event_id.0, user, &TEAM).await? {
        return Err(AppError::forbidden("auth.forbidden"));
    }
    ctx.read(Topic::Event(args.event_id.0));
    let numbered = docs::event(ctx.conn(), args.event_id.0)
        .await?
        .is_some_and(|event| keeps_seller_numbers(&event));
    Ok(sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT p.id
         FROM event_products ep
         JOIN products p ON p.id = ep.product_id
         JOIN users u ON u.id = p.vendor_id
         LEFT JOIN event_sellers s ON s.event_id = ep.event_id AND s.user_id = u.id
         WHERE ep.event_id = $1 AND ep.status IN ('announced', 'available')
           AND (NOT $3 OR s.needs_print)
         ORDER BY CASE WHEN $2 THEN s.number ELSE u.sort_code END, u.id, p.created_at, p.id",
        args.event_id.0,
        numbered,
        args.print_help
    ))
}

/// Bazaars that print the viewer's labels: they said there that they have no printer.
async fn get_my_print_help(ctx: &mut Ctx, _: NoArgs) -> AppResult<Vec<Uuid>> {
    let Some(user) = ctx.user else {
        return Ok(Vec::new());
    };
    ctx.read(Topic::User(user));
    ctx.read(Topic::Events);
    Ok(print_help_events(ctx.conn(), user).await?)
}

/// The bazaars, not over yet, that print the labels of this seller.
pub async fn print_help_events(conn: &mut PgConnection, seller: Uuid) -> sqlx::Result<Vec<Uuid>> {
    Ok(sql_scalar!(
        fetch_all,
        conn,
        "SELECT e.id FROM event_sellers s JOIN events e ON e.id = s.event_id
         WHERE s.user_id = $1 AND s.needs_print AND e.features->'printHelp' = 'true'
           AND e.end_date >= now()
         ORDER BY e.start_date, e.id",
        seller
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PrintHelpArgs {
    event_id: Id,
    wanted: bool,
}

/// A seller has no printer, or found one after all.
async fn ask_for_print(ctx: &mut Ctx, args: PrintHelpArgs) -> AppResult<()> {
    let user = ctx.require_user()?;
    let event = docs::require_event(ctx, args.event_id.0).await?;
    if args.wanted && (!event.resolved_features().print_help || event.end_date < Utc::now()) {
        return Err(AppError::bad_request("labels.noPrintHelp"));
    }
    let updated = sql_exec!(
        ctx.conn(),
        "UPDATE event_sellers SET needs_print = $3 WHERE event_id = $1 AND user_id = $2",
        event.id,
        user,
        args.wanted
    );
    if updated.rows_affected() == 0 {
        return Err(AppError::forbidden("auth.forbidden"));
    }
    ctx.touch(Topic::User(user));
    ctx.touch(Topic::Event(event.id));
    Ok(())
}

/// Sellers without a printer, and whether labels of theirs are still to be printed. Empty
/// where the bazaar does not offer it.
pub async fn sellers_without_printer(
    ctx: &mut Ctx,
    event: &Event,
) -> sqlx::Result<HashMap<Uuid, bool>> {
    if !event.resolved_features().print_help {
        return Ok(HashMap::new());
    }
    let sellers: Vec<(Uuid, bool)> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT s.user_id, EXISTS (
           SELECT 1 FROM event_products ep JOIN products p ON p.id = ep.product_id
           WHERE ep.event_id = s.event_id AND p.vendor_id = s.user_id
             AND ep.status = 'announced' AND p.label_printed_at IS NULL)
         FROM event_sellers s WHERE s.event_id = $1 AND s.needs_print",
        event.id
    );
    Ok(sellers.into_iter().collect())
}
