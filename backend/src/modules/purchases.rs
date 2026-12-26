//! The cash desk: selling items, the cart, undoing a sale, the seller's sales.
//!
//! Commission and payout are computed in cents: the commission is rounded, the payout is
//! what remains, so both always add up to the price.

use std::collections::HashMap;

use chrono::{DateTime, Duration, Utc};
use rust_decimal::Decimal;
use rust_decimal::prelude::FromPrimitive;
use serde::{Deserialize, Serialize};
use serde_with::skip_serializing_none;
use uuid::Uuid;

use super::category_fields::{self, Attribute};
use super::docs::{self, Event, EventProduct, Product};
use super::event_products::{fields_of, relation, relation_by_id, relations_of_product};
use super::event_roles::{
    Permission, assert_vendor_not_paid_out, check_sale_permission, require_permission, require_team,
};
use super::features::discounted_price;
use super::fee_groups::{self, FeeBook};
use super::instance::EMAIL_PATTERN;
use super::notifications::{self, Area, Category, Content, T, format_deduction, format_euro};
use super::offers::{
    self, OfferView, accepted_offers_of_event, close_offers_for_event_product, reopen_closed_offers,
};
use super::receipts::receipt_number;
use super::reservations::{self, AtSale, Hold};
use super::sales::{self, IntakeFee, SaleInfo, intake_fee_for_seller};
use super::seller_records::snapshot_seller;
use crate::error::{AppError, AppResult};
use crate::flags;
use crate::i18n::Locale;
use crate::mail::{Detail, DetailStyle};
use crate::money::Cents;
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::{Id, ms, ms_opt};

mod proofs;
pub fn register(registry: &mut Registry) {
    proofs::register(registry);
    register!(registry, Mutation "purchases.sellProduct" => sell_product);
    register!(registry, Mutation "purchases.sellProducts" => sell_products);
    register!(registry, Query "purchases.getCheckoutItem" => get_checkout_item);
    register!(registry, Query "purchases.getCheckoutSnapshot" => get_checkout_snapshot);
    register!(registry, Mutation "purchases.syncOfflineSales" => sync_offline_sales);
    register!(registry, Query "purchases.getSaleConflicts" => get_sale_conflicts);
    register!(registry, Mutation "purchases.resolveSaleConflict" => resolve_sale_conflict);
    register!(registry, Mutation "purchases.undoSale" => undo_sale);
    register!(registry, Query "purchases.getPurchasesForEvent" => get_purchases_for_event);
    register!(registry, Query "purchases.getMySales" => get_my_sales);
}

/// A cart holds what one buyer takes home; more is a typing or scanning error.
const MAX_CART_ITEMS: usize = 100;
/// Offline sales per sync call; the app sends its queue in batches of this size.
const MAX_SYNC_SALES: usize = 50;

/// The price at the cash desk without offer: the label price minus the seller's discount.
pub fn current_list_price(product: &Product, relation: &EventProduct) -> Decimal {
    discounted_price(product.price, relation.discount_percent).cents()
}

fn money(value: f64) -> Option<Decimal> {
    Decimal::from_f64(value).map(|v| v.cents())
}

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SaleRequest {
    event_product_id: Id,
    offer_id: Option<Id>,
    negotiated_price: Option<f64>,
    /// The reservation the item is picked up with (#430)
    reservation_id: Option<Id>,
    /// Held by this reservation, but the team sells it to somebody else
    release_reservation_id: Option<Id>,
    /// Its price is agreed with this offer, but the team sells it to somebody else (#474)
    release_offer_id: Option<Id>,
}

struct SoldItem {
    purchase: Uuid,
    product: Product,
    total: Decimal,
    /// The seller's discount that led to the price
    discount: Option<Decimal>,
    commission: Decimal,
    payout: Decimal,
    /// Paid to the seller at the item; the desk took only the commission
    direct: bool,
}

impl SoldItem {
    /// "3,50 € − 25 %" or "12,50 €": the price on the label, where the buyer paid less (#489)
    fn label_price(&self) -> Option<String> {
        let label = self.product.price;
        if self.total >= label {
            return None;
        }
        let discounted =
            |percent: &Decimal| discounted_price(label, Some(*percent)).cents() == self.total;
        Some(match self.discount.filter(discounted) {
            Some(percent) => format!("{} − {} %", format_euro(label), percent.normalize()),
            None => format_euro(label),
        })
    }

    /// What the cash desk took for the item: the price, or the commission at a direct sale
    fn taken(&self) -> Decimal {
        docs::desk_takes(self.direct, self.total, self.commission)
    }
}

fn receipt_address(buyer_email: Option<&str>) -> AppResult<Option<String>> {
    let address = buyer_email.map(str::trim).filter(|a| !a.is_empty());
    if address.is_some_and(|a| !EMAIL_PATTERN.is_match(a)) {
        return Err(AppError::bad_request("checkout.invalidEmail"));
    }
    Ok(address.map(str::to_owned))
}

/// An item the cash desk may sell: on sale at its event, the seller not paid out yet.
struct Sellable {
    relation: EventProduct,
    event: Event,
    product: Product,
}

/// The checks before a sale of an item of `event`; only reads, so a failed check leaves
/// nothing behind. The caller checked once that the user may sell at `event`.
async fn sellable(ctx: &mut Ctx, event: Uuid, event_product: Uuid) -> AppResult<Sellable> {
    let relation = relation_by_id(ctx.conn(), event_product)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.product"))?;
    if relation.event_id != event {
        return Err(AppError::bad_request("checkout.mixedEvents"));
    }
    let event = docs::event(ctx.conn(), relation.event_id)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.event"))?;
    let product = docs::product(ctx.conn(), relation.product_id)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.product"))?;
    if docs::event_seller(ctx.conn(), event.id, product.vendor_id)
        .await?
        .is_some_and(|seller| seller.payout_received)
    {
        return Err(AppError::bad_request("seller.paidOutNoSales"));
    }
    if relation.status != "available" {
        return Err(AppError::bad_request("product.notForSale"));
    }
    // Sold at another bazaar the item is still listed for
    if product.sold {
        return Err(AppError::bad_request("product.alreadySold"));
    }
    Ok(Sellable {
        relation,
        event,
        product,
    })
}

/// What the buyer pays for an item and why.
struct Price {
    total: Decimal,
    discount: Option<Decimal>,
    source: &'static str,
    /// The accepted offer the sale redeems
    offer: Option<Uuid>,
}

/// The price at an online cash desk: list price with discount, a redeemed offer or a
/// negotiated price within the seller's minimum and the list price.
async fn online_price(ctx: &mut Ctx, item: &Sellable, request: &SaleRequest) -> AppResult<Price> {
    if request.offer_id.is_some() && request.negotiated_price.is_some() {
        return Err(AppError::bad_request("checkout.offerOrNegotiated"));
    }
    let list_price = current_list_price(&item.product, &item.relation);
    if let Some(offer) = request.offer_id {
        let amount = accepted_offer(ctx, offer.0, item.relation.id)
            .await?
            .ok_or_else(|| AppError::bad_request("checkout.offerNotAccepted"))?;
        return Ok(Price {
            total: amount.min(list_price),
            discount: None,
            source: "offer",
            offer: Some(offer.0),
        });
    }
    if let Some(negotiated) = request.negotiated_price {
        let features = item.event.resolved_features();
        // At a direct sale seller and buyer agree on the price themselves; the desk books it
        let minimum = if features.direct_sale {
            Some(Decimal::new(1, 2))
        } else {
            item.product
                .minimum_price
                .filter(|_| features.minimum_price)
        };
        let Some(minimum) = minimum else {
            return Err(AppError::bad_request("checkout.noNegotiation"));
        };
        // The guard is about the seller's minimum; a direct sale has none
        if !features.direct_sale && minimum >= list_price {
            return Err(AppError::bad_request("checkout.labelAtMinimum"));
        }
        let price = money(negotiated).filter(|price| *price >= minimum && *price <= list_price);
        let total = price.ok_or_else(|| {
            AppError::coded(
                axum::http::StatusCode::BAD_REQUEST,
                "checkout.priceRange",
                &[
                    ("min", &format_euro(minimum)),
                    ("max", &format_euro(list_price)),
                ],
            )
        })?;
        return Ok(Price {
            total,
            discount: None,
            source: "negotiated",
            offer: None,
        });
    }
    Ok(Price {
        total: list_price,
        discount: item.relation.discount_percent,
        source: "list",
        offer: None,
    })
}

async fn accepted_offer(ctx: &mut Ctx, offer: Uuid, relation: Uuid) -> AppResult<Option<Decimal>> {
    Ok(sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT amount FROM product_offers WHERE id = $1 AND event_product_id = $2 AND status = 'accepted'",
        offer,
        relation
    ))
}

/// Books a checked item at its price: purchase record, closing its offers and other
/// listings. The emails are sent by the caller, so a cart can bundle them.
async fn book(
    ctx: &mut Ctx,
    item: Sellable,
    price: Price,
    desk_sale: DeskSale,
    direct: bool,
) -> AppResult<(Event, SoldItem)> {
    let Sellable {
        relation,
        event,
        product,
    } = item;
    let total = price.total;
    // The seller's fees: their group's or the bazaar's (#302)
    let fees = fee_groups::seller_fees(ctx.conn(), &event, product.vendor_id).await?;
    let mut commission = fees
        .commission_of(total)
        .ok_or_else(|| AppError::bad_request("checkout.invalidPrice"))?;
    let min_commission_applied = fees.min_commission_applies(total);
    // The seller pays the commission of a direct sale right away: only up to the fee cap
    let cap = fees.max_fees_per_seller;
    if direct && cap.is_some() {
        // Two desks selling for the same seller at once must not both take the rest
        sales::lock_seller_fees(ctx.conn(), event.id, product.vendor_id).await?;
        let paid = sales::direct_commission_paid(ctx.conn(), event.id, product.vendor_id).await?;
        commission = sales::capped_commission(commission, paid, cap);
    }
    // Direct sale: the seller has the money already and pays the commission at the desk
    let payout = if direct {
        Decimal::ZERO
    } else {
        total - commission
    };

    sql_exec!(
        ctx.conn(),
        "UPDATE event_products SET status = 'sold', missing_at = NULL WHERE id = $1",
        relation.id
    );
    // The redeemed offer cannot be used again; every other open offer is void now
    if let Some(offer) = price.offer {
        sql_exec!(
            ctx.conn(),
            "UPDATE product_offers SET status = 'redeemed', responded_at = now() WHERE id = $1",
            offer
        );
    }
    close_offers_for_event_product(ctx, relation.id, &product.title, "sale").await?;
    sql_exec!(
        ctx.conn(),
        "UPDATE products SET sold = true WHERE id = $1",
        product.id
    );
    // Sold: the item leaves all other events
    for other in relations_of_product(ctx.conn(), product.id).await? {
        if other.event_id != event.id {
            close_offers_for_event_product(ctx, other.id, &product.title, "removed").await?;
            sql_exec!(
                ctx.conn(),
                "DELETE FROM event_products WHERE id = $1",
                other.id
            );
            ctx.touch(Topic::Event(other.event_id));
        }
    }
    // An offline sale counts from when the buyer paid, not from when it was booked
    let purchase: Uuid = sql_scalar!(fetch_one, ctx.conn(), "INSERT INTO purchases (product_id, event_id, seller_id, total_amount, commission_amount, payout_amount,
           payout_status, payout_date, discount_percent, list_price, price_source, offer_id,
           product_title, category_id, category_label, product_attributes, seller_number,
           offer_record_id, desk_sale_id, created_at, payment_method, direct_sale,
           min_commission_applied)
         VALUES ($1, $2, $3, $4, $5, $6, false, 'epoch', $7, $8, $9::purchase_price_source, $10,
           $11, $12, (SELECT label FROM categories WHERE id = $12), $13,
           (SELECT number FROM event_sellers WHERE event_id = $2 AND user_id = $3),
           (SELECT id FROM offer_records WHERE event_id = $2 AND product_id = $1),
           $14, $15, $16::payment_method, $17, $18)
         RETURNING id", product.id, event.id, product.vendor_id, total, commission, payout, price.discount, product.price, price.source, price.offer, &product.title, product.product_category, &product.attributes, desk_sale.id, desk_sale.sold_at, desk_sale.method.as_str(), direct, min_commission_applied);
    snapshot_seller(ctx.conn(), &event, product.vendor_id, false).await?;
    ctx.touch(Topic::Sale(event.id));
    ctx.touch(Topic::Product(product.id));
    ctx.touch(Topic::User(product.vendor_id));
    ctx.touch(Topic::Table("products"));
    Ok((
        event,
        SoldItem {
            purchase,
            product,
            total,
            discount: price.discount,
            commission,
            payout,
            direct,
        },
    ))
}

/// The event of the item, where the user must be allowed to sell. Checked once per sale,
/// not per item: `sellable` then only checks that each item is of this event.
async fn selling_event(ctx: &mut Ctx, event_product: Uuid) -> AppResult<Uuid> {
    let event = relation_by_id(ctx.conn(), event_product)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.product"))?
        .event_id;
    check_sale_permission(ctx, event).await?;
    Ok(event)
}

/// Sells one item of `event` at the online price.
async fn sell_event_product(
    ctx: &mut Ctx,
    event: Uuid,
    request: &SaleRequest,
    desk_sale: DeskSale,
) -> AppResult<(Event, SoldItem)> {
    let item = sellable(ctx, event, request.event_product_id.0).await?;
    let desk = AtSale {
        pickup: request.reservation_id.map(|id| id.0),
        release: request.release_reservation_id.map(|id| id.0),
        offline: false,
    };
    reservations::at_sale(ctx, &item.relation, desk).await?;
    let known = [&request.offer_id, &request.release_offer_id].map(|id| id.as_ref().map(|id| id.0));
    offers::assert_not_agreed(ctx, item.relation.id, &known).await?;
    let price = online_price(ctx, &item, request).await?;
    let direct = item.event.resolved_features().direct_sale;
    book(ctx, item, price, desk_sale, direct).await
}

/// A sale of one cash desk (desk_sales), what one buyer took home: the ID comes from the
/// app, so the same sale sent twice is booked once.
#[derive(Clone, Copy)]
struct DeskSale {
    id: Uuid,
    sold_at: DateTime<Utc>,
    method: PaymentMethod,
}

impl DeskSale {
    fn now(id: Uuid, method: PaymentMethod) -> Self {
        Self {
            id,
            sold_at: Utc::now(),
            method,
        }
    }
}

/// How the buyer paid. Card payments run over the organizer's own terminal; the desk only
/// records them, so the cash summary knows what is not in the cash box.
#[derive(Clone, Copy, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
enum PaymentMethod {
    #[default]
    Cash,
    Card,
}

impl PaymentMethod {
    fn as_str(self) -> &'static str {
        match self {
            Self::Cash => "cash",
            Self::Card => "card",
        }
    }
}

/// SumUp's transaction code of a card payment, kept with the sale so the team finds the
/// payment in SumUp. Only for card payments. It comes from the payment terminal and is no
/// reason to refuse a sale the buyer has paid for, so anything odd is dropped.
fn card_transaction_code(method: PaymentMethod, code: Option<&str>) -> Option<&str> {
    let code = code?.trim();
    let plausible = !code.is_empty()
        && code.len() <= 64
        && code
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    (matches!(method, PaymentMethod::Card) && plausible).then_some(code)
}

enum Claim {
    New,
    /// Booked before; its purchases
    Booked(Vec<Uuid>),
}

/// Records a desk sale of the event, or finds that it was booked before. Concurrent calls
/// with the same ID conflict on the primary key and the mutation retries.
async fn claim_desk_sale(
    ctx: &mut Ctx,
    sale: DeskSale,
    card_code: Option<&str>,
    event: Uuid,
    user: Uuid,
) -> AppResult<Claim> {
    let existing: Option<Uuid> = sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT event_id FROM desk_sales WHERE id = $1",
        sale.id
    );
    match existing {
        Some(other) if other != event => Err(AppError::bad_request("checkout.mixedEvents")),
        Some(_) => Ok(Claim::Booked(sql_scalar!(
            fetch_all,
            ctx.conn(),
            "SELECT id FROM purchases WHERE desk_sale_id = $1 ORDER BY created_at, id",
            sale.id
        ))),
        None => {
            sql_exec!(
                ctx.conn(),
                "INSERT INTO desk_sales (id, event_id, user_id, sold_at, payment_method,
                   card_transaction_code)
                 VALUES ($1, $2, $3, $4, $5::payment_method, $6)",
                sale.id,
                event,
                user,
                sale.sold_at,
                sale.method.as_str(),
                card_code
            );
            Ok(Claim::New)
        }
    }
}

/// A sold item as the mail to its seller names it
#[derive(sqlx::FromRow)]
struct MailedSale {
    purchase: Uuid,
    title: String,
    total: Decimal,
    commission: Decimal,
    payout: Decimal,
    direct: bool,
}

impl From<&SoldItem> for MailedSale {
    fn from(item: &SoldItem) -> Self {
        Self {
            purchase: item.purchase,
            title: item.product.title.clone(),
            total: item.total,
            commission: item.commission,
            payout: item.payout,
            direct: item.direct,
        }
    }
}

/// One email per seller: a single item, or several items as a list with the total. The
/// purchases remember it, so undoing a sale can take it back (`tell_seller_undone`).
async fn notify_seller(
    ctx: &mut Ctx,
    event: &Event,
    vendor: Uuid,
    items: &[MailedSale],
    area: Option<Area>,
) -> AppResult<()> {
    let title = event.title.clone();
    // A direct sale pays nothing out: the seller has the money and paid the commission
    let direct = items.iter().any(|item| item.direct);
    let (commission_key, footnote_key) = if direct {
        ("sale.commissionPaid", "sale.directFootnote")
    } else {
        ("sale.commission", "sale.footnote")
    };
    // The direct sale has no result to work out: the commission is a second payment
    let (deducted, detail_style): (fn(Decimal) -> String, _) = if direct {
        (format_euro, DetailStyle::Plain)
    } else {
        (format_deduction, DetailStyle::Sum)
    };
    let count = items.len() as i64;
    let commission: Decimal = items.iter().map(|item| item.commission).sum();
    let payout: Decimal = items.iter().map(|item| item.payout).sum();
    let content = |t: T| {
        let mut details: Vec<Detail> = match items {
            [item] => vec![Detail {
                label: t.t("sale.price", &[]),
                value: format_euro(item.total),
            }],
            _ => items
                .iter()
                .map(|item| Detail {
                    label: item.title.clone(),
                    value: format_euro(item.total),
                })
                .collect(),
        };
        details.push(Detail {
            label: t.t(commission_key, &[]),
            value: deducted(commission),
        });
        if !direct {
            details.push(Detail {
                label: t.t("sale.payout", &[]),
                value: format_euro(payout),
            });
        }
        let common = Content {
            category: Some(Category::Sales),
            details,
            detail_style,
            footnote: Some(t.t(footnote_key, &[])),
            ..Content::default()
        };
        match items {
            [item] => Content {
                subject: t.t("sale.one.subject", &[("title", &item.title)]),
                heading: t.t("sale.one.heading", &[]),
                paragraphs: vec![t.t(
                    "sale.one.text",
                    &[("title", &item.title), ("event", &title)],
                )],
                link: t.link("sale.one.link", "/my-products"),
                ..common
            },
            _ => Content {
                subject: t.count("sale.many.subject", count, &[("event", &title)]),
                heading: t.count("sale.many.heading", count, &[]),
                paragraphs: vec![t.count("sale.many.text", count, &[("event", &title)])],
                link: t.link("sale.many.link", "/my-sales"),
                ..common
            },
        }
    };
    let job =
        notifications::queue_for_user(ctx, vendor, content, area, None, None, Duration::zero())
            .await?;
    let purchases: Vec<Uuid> = items.iter().map(|item| item.purchase).collect();
    sql_exec!(
        ctx.conn(),
        "UPDATE purchases SET seller_mail_job = $2 WHERE id = ANY($1)",
        &purchases,
        job
    );
    Ok(())
}

/// One email to each seller of the sold items.
async fn notify_sellers(ctx: &mut Ctx, event: &Event, sold: &[SoldItem]) -> AppResult<()> {
    let mut by_vendor: Vec<(Uuid, Vec<MailedSale>)> = Vec::new();
    for item in sold {
        match by_vendor
            .iter_mut()
            .find(|(vendor, _)| *vendor == item.product.vendor_id)
        {
            Some((_, items)) => items.push(item.into()),
            None => by_vendor.push((item.product.vendor_id, vec![item.into()])),
        }
    }
    for (vendor, items) in &by_vendor {
        notify_seller(ctx, event, *vendor, items, Some(Area::Sales)).await?;
    }
    Ok(())
}

/// After a sale was undone its seller must not be left with a mail that promises the money
/// (#467). Still waiting, the mail is taken back; the other items it named get a new one.
/// Already out, another one says that the sale does not count.
async fn tell_seller_undone(
    ctx: &mut Ctx,
    event: &Event,
    vendor: Uuid,
    title: &str,
    amount: Decimal,
    direct: bool,
    mail: Option<Uuid>,
) -> AppResult<()> {
    if let Some(mail) = mail
        && crate::jobs::take_back(ctx.conn(), mail).await?
    {
        let others: Vec<MailedSale> = sql_as!(
            fetch_all,
            ctx.conn(),
            "SELECT id AS purchase, COALESCE(product_title, '') AS title, total_amount AS total,
                    commission_amount AS commission, payout_amount AS payout, direct_sale AS direct
             FROM purchases WHERE seller_mail_job = $1 ORDER BY created_at, id",
            mail
        );
        if !others.is_empty() {
            // The menu has its marker from the first mail
            notify_seller(ctx, event, vendor, &others, None).await?;
        }
        return Ok(());
    }
    let amount = format_euro(amount);
    notifications::notify_user(
        ctx,
        vendor,
        |t: T| {
            let values = [
                ("title", title),
                ("event", event.title.as_str()),
                ("amount", amount.as_str()),
            ];
            Content {
                category: Some(Category::Sales),
                subject: t.t("sale.undone.subject", &values),
                heading: t.t("sale.undone.heading", &[]),
                paragraphs: vec![
                    t.t("sale.undone.text", &values),
                    // The seller has the buyer's money already
                    t.t(
                        match direct {
                            true => "sale.undone.direct",
                            false => "sale.undone.next",
                        },
                        &[],
                    ),
                ],
                link: t.link("sale.many.link", "/my-sales"),
                ..Content::default()
            }
        },
        None,
        Duration::zero(),
    )
    .await
}

/// The buyer's receipt; the address is used for this email only, in the language of the
/// cash desk (the buyer has no account).
async fn send_receipt(
    ctx: &mut Ctx,
    address: String,
    event: &Event,
    items: &[SoldItem],
    locale: Locale,
    desk_sale: Uuid,
    proof_token: Option<Uuid>,
) -> AppResult<()> {
    let title = event.title.clone();
    // The team finds the purchase again by it (receipts.rs)
    let number = receipt_number(desk_sale);
    if let [item] = items {
        let fields = &fields_of(ctx.conn(), item.product.product_category).await?;
        let attributes =
            category_fields::describe_attributes(fields, item.product.attributes.as_ref());
        let (product, total, path) = (
            item.product.title.clone(),
            item.total,
            format!("/products/view/{}", item.product.id),
        );
        let label_price = item.label_price();
        return notifications::notify_address(ctx, address, locale, |t: T| {
            let mut details = vec![Detail {
                label: t.t("receipt.item", &[]),
                value: product.clone(),
            }];
            details.extend(attributes.iter().map(|a| Detail {
                label: match (&a.label_en, locale) {
                    (Some(en), Locale::En) => en.clone(),
                    _ => a.label.clone(),
                },
                value: a.value.clone(),
            }));
            if let Some(price) = &label_price {
                details.push(Detail {
                    label: t.t("receipt.labelPrice", &[]),
                    value: price.clone(),
                });
            }
            details.push(Detail {
                label: t.t("receipt.paid", &[]),
                value: format_euro(total),
            });
            Content {
                subject: t.t("receipt.one.subject", &[("title", &product)]),
                heading: t.t("receipt.heading", &[]),
                paragraphs: vec![
                    t.t("receipt.one.text", &[("event", &title)]),
                    t.t("receipt.number", &[("number", &number)]),
                ],
                details,
                link: proof_token
                    .and_then(|token| t.link("receipt.proof", format!("/proof#{token}")))
                    .or_else(|| t.link("moderation.viewProduct", path.clone())),
                footnote: Some(t.t("receipt.footnote", &[])),
                ..Content::default()
            }
        })
        .await;
    }
    let count = items.len() as i64;
    let lines: Vec<(String, Decimal)> = items
        .iter()
        .map(|item| {
            let title = &item.product.title;
            let label = match item.label_price() {
                Some(price) => format!("{title} ({price})"),
                None => title.clone(),
            };
            (label, item.total)
        })
        .collect();
    let paid: Decimal = items.iter().map(|item| item.total).sum();
    notifications::notify_address(ctx, address, locale, |t: T| {
        let mut details: Vec<Detail> = lines
            .iter()
            .map(|(label, total)| Detail {
                label: label.clone(),
                value: format_euro(*total),
            })
            .collect();
        details.push(Detail {
            label: t.t("receipt.paid", &[]),
            value: format_euro(paid),
        });
        Content {
            subject: t.count("receipt.many.subject", count, &[("event", &title)]),
            heading: t.t("receipt.heading", &[]),
            link: proof_token.and_then(|token| t.link("receipt.proof", format!("/proof#{token}"))),
            paragraphs: vec![
                t.t("receipt.many.text", &[("event", &title)]),
                t.t("receipt.number", &[("number", &number)]),
            ],
            details,
            detail_style: DetailStyle::Sum,
            footnote: Some(t.t("receipt.footnote", &[])),
            ..Content::default()
        }
    })
    .await
}

async fn cash_desk_locale(ctx: &mut Ctx, user: Uuid) -> AppResult<Locale> {
    let locale: Option<Locale> = sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT locale FROM users WHERE id = $1",
        user
    )
    .flatten();
    Ok(locale.unwrap_or_default())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SellArgs {
    event_product_id: Id,
    offer_id: Option<Id>,
    negotiated_price: Option<f64>,
    buyer_email: Option<String>,
}

/// Sells one item at the cash desk; with `buyerEmail` the buyer gets a receipt.
async fn sell_product(ctx: &mut Ctx, args: SellArgs) -> AppResult<Uuid> {
    let user = ctx.require_user()?;
    let address = receipt_address(args.buyer_email.as_deref())?;
    let request = SaleRequest {
        event_product_id: args.event_product_id,
        offer_id: args.offer_id,
        negotiated_price: args.negotiated_price,
        reservation_id: None,
        release_reservation_id: None,
        release_offer_id: None,
    };
    let event = selling_event(ctx, request.event_product_id.0).await?;
    let sale = DeskSale::now(Uuid::new_v4(), PaymentMethod::Cash);
    claim_desk_sale(ctx, sale, None, event, user).await?;
    let (event, sold) = sell_event_product(ctx, event, &request, sale).await?;
    notify_sellers(ctx, &event, std::slice::from_ref(&sold)).await?;
    let purchase = sold.purchase;
    if let Some(address) = address {
        let locale = cash_desk_locale(ctx, user).await?;
        let token = proofs::create(ctx, &event, std::slice::from_ref(&sold), None).await?;
        send_receipt(ctx, address, &event, &[sold], locale, sale.id, token).await?;
    }
    Ok(purchase)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CartArgs {
    proofs: Option<Vec<proofs::Selection>>,
    items: Vec<SaleRequest>,
    buyer_email: Option<String>,
    /// From the app: a retry after a lost reply returns the first sale
    desk_sale_id: Option<Id>,
    /// Cash unless the desk says otherwise
    payment_method: Option<PaymentMethod>,
    /// SumUp's code of the card payment, see card_transaction_code
    card_transaction_code: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CartResult {
    #[serde(skip_serializing_if = "Option::is_none")]
    proof_token: Option<Uuid>,
    purchase_ids: Vec<Uuid>,
    total: Decimal,
    /// What the desk took: the total, at direct sales only their commission
    taken: Decimal,
}

/// The cart: all items of one buyer in one transaction. If one cannot be sold, nothing is
/// sold and the error names the item. One email per seller, one receipt for the buyer.
/// With `deskSaleId` a cart sent again is not sold twice.
async fn sell_products(ctx: &mut Ctx, args: CartArgs) -> AppResult<CartResult> {
    let user = ctx.require_user()?;
    if args.items.is_empty() {
        return Err(AppError::bad_request("checkout.empty"));
    }
    if args.items.len() > MAX_CART_ITEMS {
        return Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "checkout.tooMany",
            &[("max", &MAX_CART_ITEMS.to_string())],
        ));
    }
    let mut seen = std::collections::HashSet::new();
    if !args
        .items
        .iter()
        .all(|item| seen.insert(item.event_product_id.0))
    {
        return Err(AppError::bad_request("checkout.duplicate"));
    }
    let address = receipt_address(args.buyer_email.as_deref())?;
    // The cart is of one event, the first item's
    let event_id = selling_event(ctx, args.items[0].event_product_id.0).await?;

    // Older apps send no ID: the sale gets one here, so its items stay one purchase and
    // the cashier is known (receipts.rs, insights.rs)
    let desk_sale = DeskSale::now(
        args.desk_sale_id.map_or_else(Uuid::new_v4, |id| id.0),
        args.payment_method.unwrap_or_default(),
    );
    let card_code = card_transaction_code(desk_sale.method, args.card_transaction_code.as_deref());
    if let Claim::Booked(purchase_ids) =
        claim_desk_sale(ctx, desk_sale, card_code, event_id, user).await?
    {
        let booked = docs::purchases_where(ctx.conn(), "desk_sale_id = $1", desk_sale.id).await?;
        return Ok(CartResult {
            proof_token: proofs::token_for_sale(ctx, event_id, desk_sale.id, user).await?,
            purchase_ids,
            total: booked.iter().map(|p| p.total_amount).sum(),
            taken: booked.iter().map(docs::Purchase::taken).sum(),
        });
    }

    let mut event: Option<Event> = None;
    let mut sold: Vec<SoldItem> = Vec::new();
    for item in &args.items {
        match sell_event_product(ctx, event_id, item, desk_sale).await {
            Ok((item_event, item_sold)) => {
                event = Some(item_event);
                sold.push(item_sold);
            }
            Err(err) => {
                // The mutation rolls back as a whole; tell the cash desk which item failed
                let title: Option<String> = sqlx::query_scalar(
                    "SELECT p.title FROM event_products ep JOIN products p ON p.id = ep.product_id WHERE ep.id = $1",
                )
                .bind(item.event_product_id.0)
                .fetch_optional(ctx.conn())
                .await
                .ok()
                .flatten();
                return Err(match title {
                    Some(title) => {
                        AppError::with_cause("checkout.itemFailed", &[("title", &title)], err)
                    }
                    None => err,
                });
            }
        }
    }
    let event = event.ok_or_else(|| AppError::bad_request("checkout.empty"))?;
    let pickups: Vec<Uuid> = args
        .items
        .iter()
        .filter_map(|item| item.reservation_id.map(|id| id.0))
        .collect();
    reservations::picked_up(ctx, &pickups, desk_sale.id).await?;
    notify_sellers(ctx, &event, &sold).await?;
    let proof_token = proofs::create(ctx, &event, &sold, args.proofs.as_deref()).await?;
    let result = CartResult {
        proof_token,
        purchase_ids: sold.iter().map(|item| item.purchase).collect(),
        total: sold.iter().map(|item| item.total).sum(),
        taken: sold.iter().map(SoldItem::taken).sum(),
    };
    if let Some(address) = address {
        let locale = cash_desk_locale(ctx, user).await?;
        send_receipt(
            ctx,
            address,
            &event,
            &sold,
            locale,
            desk_sale.id,
            proof_token,
        )
        .await?;
    }
    Ok(result)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CheckoutItemArgs {
    event_id: Id,
    product_id: String,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CheckoutItem {
    category_id: Uuid,
    event_product_id: Uuid,
    product_id: Uuid,
    title: String,
    #[serde(serialize_with = "nullable")]
    image: Option<Uuid>,
    status: String,
    price: Decimal,
    discount_percent: Option<Decimal>,
    list_price: Decimal,
    minimum_price: Option<Decimal>,
    seller_paid_out: bool,
    attributes: Vec<Attribute>,
    /// The team's note from the drop-off, e.g. the hook of the key
    internal_note: Option<String>,
    /// The seller, so a cart can share the rest of the fee cap among their items
    seller_id: Uuid,
    /// Direct sale with a fee cap: the commission the seller still pays at most (#301)
    fee_cap_left: Option<Decimal>,
    /// The seller's commission in percent, when their fee group has its own (#302)
    commission_percent: Option<Decimal>,
    /// The seller's least commission in € per sold item (#362): their group's or the bazaar's
    min_commission: Option<Decimal>,
    /// Held for somebody who picks it up (#430)
    reservation: Option<Hold>,
}

/// What the desk needs of each seller's fees: the commission when it is not the bazaar's
/// (fee group, #302) and, at a direct sale with a fee cap, what is left of the cap after
/// the commissions they paid at the desk.
struct DeskFees {
    book: FeeBook,
    direct: bool,
    paid: HashMap<Uuid, Decimal>,
    commission: Decimal,
}

impl DeskFees {
    async fn load(conn: &mut sqlx::PgConnection, event: &Event) -> sqlx::Result<Self> {
        let direct = event.resolved_features().direct_sale;
        let book = FeeBook::load(&mut *conn, event).await?;
        let paid: Vec<(Uuid, Decimal)> = if direct {
            sql_as!(
                fetch_all,
                conn,
                "SELECT seller_id, sum(commission_amount) FROM purchases
                 WHERE event_id = $1 AND direct_sale GROUP BY seller_id",
                event.id
            )
        } else {
            Vec::new()
        };
        Ok(Self {
            book,
            direct,
            paid: paid.into_iter().collect(),
            commission: event.commission,
        })
    }

    fn cap_left(&self, seller: Uuid) -> Option<Decimal> {
        let cap = self
            .book
            .get(seller)
            .max_fees_per_seller
            .filter(|_| self.direct)?;
        let paid = self.paid.get(&seller).copied().unwrap_or_default();
        Some((cap - paid).max(Decimal::ZERO))
    }

    fn commission_percent(&self, seller: Uuid) -> Option<Decimal> {
        Some(self.book.get(seller).commission).filter(|percent| *percent != self.commission)
    }
}

fn nullable<S: serde::Serializer>(value: &Option<Uuid>, serializer: S) -> Result<S::Ok, S::Error> {
    value.serialize(serializer)
}

/// One line of the cart: the scanned item of this event with its current price; live, so
/// a sale at another desk shows up right away. Event team only. The product ID comes from
/// the scanner and may be anything.
async fn get_checkout_item(
    ctx: &mut Ctx,
    args: CheckoutItemArgs,
) -> AppResult<Option<CheckoutItem>> {
    let event_id = args.event_id.0;
    require_team(ctx, event_id).await?;
    let Some(product_id) = Id::parse(&args.product_id) else {
        return Ok(None);
    };
    ctx.read(Topic::Event(event_id));
    ctx.read(Topic::Product(product_id.0));
    ctx.read(Topic::Reservations(event_id));
    let (Some(event), Some(product), Some(relation)) = (
        docs::event(ctx.conn(), event_id).await?,
        docs::product(ctx.conn(), product_id.0).await?,
        relation(ctx.conn(), event_id, product_id.0).await?,
    ) else {
        return Ok(None);
    };
    let paid_out = docs::event_seller(ctx.conn(), event_id, product.vendor_id)
        .await?
        .is_some_and(|seller| seller.payout_received);
    let list_price = current_list_price(&product, &relation);
    let fields = &fields_of(ctx.conn(), product.product_category).await?;
    let minimum_price = product
        .minimum_price
        .filter(|minimum| event.resolved_features().minimum_price && *minimum < list_price);
    let features = event.resolved_features();
    let fees = fee_groups::seller_fees(ctx.conn(), &event, product.vendor_id).await?;
    let fee_cap_left = match fees.max_fees_per_seller.filter(|_| features.direct_sale) {
        Some(cap) => {
            let paid =
                sales::direct_commission_paid(ctx.conn(), event.id, product.vendor_id).await?;
            Some((cap - paid).max(Decimal::ZERO))
        }
        None => None,
    };
    let commission_percent = Some(fees.commission).filter(|percent| *percent != event.commission);
    let reservation = reservations::hold_of(ctx, relation.id).await?;
    Ok(Some(CheckoutItem {
        category_id: product.product_category,
        event_product_id: relation.id,
        product_id: product.id,
        image: product.images.first().copied(),
        status: relation.status,
        price: product.price,
        discount_percent: relation.discount_percent,
        list_price,
        minimum_price,
        seller_paid_out: paid_out,
        attributes: category_fields::describe_attributes(fields, product.attributes.as_ref()),
        internal_note: relation.internal_note,
        seller_id: product.vendor_id,
        fee_cap_left,
        commission_percent,
        min_commission: fees.min_commission,
        reservation,
        title: product.title,
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventIdArgs {
    event_id: Id,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SnapshotItem {
    #[serde(flatten)]
    item: CheckoutItem,
    /// Accepted offers the desk may redeem
    offers: Vec<OfferView>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CheckoutSnapshot {
    #[serde(with = "ms")]
    taken_at: DateTime<Utc>,
    items: Vec<SnapshotItem>,
}

/// Every item of the event as the cash desk sees it, for the app to sell offline. Event
/// team only. Not live: the app loads it again when it is online.
async fn get_checkout_snapshot(ctx: &mut Ctx, args: EventIdArgs) -> AppResult<CheckoutSnapshot> {
    let event_id = args.event_id.0;
    require_team(ctx, event_id).await?;
    let event = docs::event(ctx.conn(), event_id)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.event"))?;
    let minimum_allowed = event.resolved_features().minimum_price;
    let relations: Vec<EventProduct> = sql_as!(
        fetch_all,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT {} FROM event_products ep WHERE ep.event_id = $1",
            docs::EVENT_PRODUCT_COLUMNS
        )),
        event_id
    );
    let products: HashMap<Uuid, Product> = docs::products_where(
        ctx.conn(),
        "p.id IN (SELECT product_id FROM event_products WHERE event_id = $1)",
        event_id,
    )
    .await?
    .into_iter()
    .map(|product| (product.id, product))
    .collect();
    let paid_out: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT user_id FROM event_sellers WHERE event_id = $1 AND payout_received",
        event_id
    );
    let index = category_fields::FieldIndex::load(ctx.conn()).await?;
    let mut offers = accepted_offers_of_event(ctx, event_id).await?;
    let mut holds = reservations::holds_of_event(ctx, event_id).await?;
    let desk_fees = DeskFees::load(ctx.conn(), &event).await?;
    let mut items = Vec::with_capacity(relations.len());
    for relation in relations {
        let Some(product) = products.get(&relation.product_id) else {
            continue;
        };
        let list_price = current_list_price(product, &relation);
        let fields = index.fields(product.product_category);
        items.push(SnapshotItem {
            offers: offers.remove(&relation.id).unwrap_or_default(),
            item: CheckoutItem {
                category_id: product.product_category,
                event_product_id: relation.id,
                product_id: product.id,
                title: product.title.clone(),
                image: product.images.first().copied(),
                status: relation.status,
                price: product.price,
                discount_percent: relation.discount_percent,
                list_price,
                minimum_price: product
                    .minimum_price
                    .filter(|minimum| minimum_allowed && *minimum < list_price),
                seller_paid_out: paid_out.contains(&product.vendor_id),
                attributes: category_fields::describe_attributes(
                    &fields,
                    product.attributes.as_ref(),
                ),
                internal_note: relation.internal_note,
                seller_id: product.vendor_id,
                fee_cap_left: desk_fees.cap_left(product.vendor_id),
                commission_percent: desk_fees.commission_percent(product.vendor_id),
                min_commission: desk_fees.book.get(product.vendor_id).min_commission,
                reservation: holds.remove(&relation.id),
            },
        });
    }
    Ok(CheckoutSnapshot {
        taken_at: Utc::now(),
        items,
    })
}

#[derive(Deserialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
enum PriceSource {
    List,
    Offer,
    Negotiated,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct OfflineItem {
    event_product_id: Id,
    product_id: Id,
    /// From the snapshot, for the conflict when the item is gone
    title: String,
    /// What the buyer paid at the desk
    paid: f64,
    price_source: PriceSource,
    offer_id: Option<Id>,
    /// Picked up with this reservation, called up from the copy
    reservation_id: Option<Id>,
    /// Direct sale: the commission the desk took. Only for the conflict, should the item not
    /// be booked; missing from older apps
    taken: Option<f64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct OfflineSale {
    proofs: Option<Vec<proofs::Selection>>,
    desk_sale_id: Id,
    #[serde(with = "ms")]
    sold_at: DateTime<Utc>,
    items: Vec<OfflineItem>,
    buyer_email: Option<String>,
    payment_method: Option<PaymentMethod>,
    card_transaction_code: Option<String>,
    /// How the desk sold: true, it took only the commission. False counts whatever the
    /// event says by now: the money changed hands that way and is in the till. True only
    /// where the event has direct sales, else it is a conflict for the team: no desk may
    /// book a sale whose seller then gets nothing at a bazaar without direct sales.
    /// Absent (older apps): as the event says
    direct_sale: Option<bool>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SyncArgs {
    event_id: Id,
    sales: Vec<OfflineSale>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SyncedSale {
    desk_sale_id: Uuid,
    /// False when the sale was booked by an earlier call
    booked_now: bool,
    purchase_ids: Vec<Uuid>,
    /// Products that could not be booked; the team sees them in getSaleConflicts
    conflicts: Vec<Uuid>,
}

/// The price an offline desk took: the money is in the till, so it counts as paid even
/// when a discount changed since the snapshot. An offer is redeemed if it is still
/// accepted. None when the amount is no price.
async fn offline_price(
    ctx: &mut Ctx,
    item: &Sellable,
    request: &OfflineItem,
) -> AppResult<Option<Price>> {
    // No item costs more than the highest product price; a larger amount is a typo or a
    // damaged queue entry and becomes a conflict of this sale alone (#273)
    let Some(total) = money(request.paid)
        .filter(|paid| *paid >= Decimal::ZERO && *paid <= super::products::MAX_WHOLE_PRICE)
    else {
        return Ok(None);
    };
    let offer = match (request.price_source, request.offer_id) {
        (PriceSource::Offer, Some(offer)) => accepted_offer(ctx, offer.0, item.relation.id)
            .await?
            .map(|_| offer.0),
        _ => None,
    };
    Ok(Some(match request.price_source {
        PriceSource::List => Price {
            total,
            discount: item.relation.discount_percent,
            source: "list",
            offer: None,
        },
        PriceSource::Offer => Price {
            total,
            discount: None,
            source: "offer",
            offer,
        },
        PriceSource::Negotiated => Price {
            total,
            discount: None,
            source: "negotiated",
            offer: None,
        },
    }))
}

/// Books the queue of an offline cash desk. Each sale is booked once, however often it
/// is sent. Unlike the online cart an item that cannot be sold any more (sold at another
/// desk, gone from the bazaar, seller paid out) does not stop the sale: the buyer has
/// paid, so it becomes a conflict for the team and the other items are booked.
async fn sync_offline_sales(ctx: &mut Ctx, args: SyncArgs) -> AppResult<Vec<SyncedSale>> {
    let user = ctx.require_user()?;
    let event_id = args.event_id.0;
    check_sale_permission(ctx, event_id).await?;
    if args.sales.len() > MAX_SYNC_SALES {
        return Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "checkout.tooManySales",
            &[("max", &MAX_SYNC_SALES.to_string())],
        ));
    }
    let mut result = Vec::with_capacity(args.sales.len());
    for sale in args.sales {
        if sale.items.len() > MAX_CART_ITEMS {
            return Err(AppError::coded(
                axum::http::StatusCode::BAD_REQUEST,
                "checkout.tooMany",
                &[("max", &MAX_CART_ITEMS.to_string())],
            ));
        }
        let desk_sale = DeskSale {
            id: sale.desk_sale_id.0,
            // A wrong clock on the device must not date a sale into the future
            sold_at: sale.sold_at.min(Utc::now()),
            method: sale.payment_method.unwrap_or_default(),
        };
        let card_code =
            card_transaction_code(desk_sale.method, sale.card_transaction_code.as_deref());
        if let Claim::Booked(purchase_ids) =
            claim_desk_sale(ctx, desk_sale, card_code, event_id, user).await?
        {
            result.push(SyncedSale {
                desk_sale_id: desk_sale.id,
                booked_now: false,
                purchase_ids,
                conflicts: Vec::new(),
            });
            continue;
        }
        let mut sold: Vec<SoldItem> = Vec::new();
        let mut conflicts = Vec::new();
        for request in &sale.items {
            let checked = match sellable(ctx, event_id, request.event_product_id.0).await {
                Ok(item)
                    if sale.direct_sale == Some(true)
                        && !item.event.resolved_features().direct_sale =>
                {
                    Err("checkout.directSaleMismatch")
                }
                Ok(item) => match offline_price(ctx, &item, request).await? {
                    Some(price) => Ok((item, price)),
                    None => Err("checkout.invalidPrice"),
                },
                Err(err) => Err(err.code().ok_or(err)?),
            };
            match checked {
                Ok((item, price)) => {
                    // The buyer has the item: the sale counts, whoever reserved it since
                    let desk = AtSale {
                        pickup: request.reservation_id.map(|id| id.0),
                        offline: true,
                        ..AtSale::default()
                    };
                    reservations::at_sale(ctx, &item.relation, desk).await?;
                    let direct = sale
                        .direct_sale
                        .unwrap_or_else(|| item.event.resolved_features().direct_sale);
                    sold.push(book(ctx, item, price, desk_sale, direct).await?.1)
                }
                Err(reason) => {
                    // Not said by an older app: as it would have been booked
                    let direct = match sale.direct_sale {
                        Some(direct) => direct,
                        None => docs::event(ctx.conn(), event_id)
                            .await?
                            .is_some_and(|event| event.resolved_features().direct_sale),
                    };
                    record_conflict(ctx, desk_sale.id, event_id, request, direct, reason).await?;
                    conflicts.push(request.product_id.0);
                }
            }
        }
        let pickups: Vec<Uuid> = sale
            .items
            .iter()
            .filter_map(|item| item.reservation_id.map(|id| id.0))
            .collect();
        reservations::picked_up(ctx, &pickups, desk_sale.id).await?;
        if !sold.is_empty() {
            let event = docs::event(ctx.conn(), event_id)
                .await?
                .ok_or_else(|| AppError::not_found("notFound.event"))?;
            notify_sellers(ctx, &event, &sold).await?;
            let proof_token = proofs::create(ctx, &event, &sold, sale.proofs.as_deref()).await?;
            // The desk checked the address offline; a bad one costs the receipt, not the sale
            if let Ok(Some(address)) = receipt_address(sale.buyer_email.as_deref()) {
                let locale = cash_desk_locale(ctx, user).await?;
                send_receipt(
                    ctx,
                    address,
                    &event,
                    &sold,
                    locale,
                    desk_sale.id,
                    proof_token,
                )
                .await?;
            }
        }
        if !conflicts.is_empty() {
            ctx.touch(Topic::Event(event_id));
        }
        result.push(SyncedSale {
            desk_sale_id: desk_sale.id,
            booked_now: true,
            purchase_ids: sold.iter().map(|item| item.purchase).collect(),
            conflicts,
        });
    }
    Ok(result)
}

async fn record_conflict(
    ctx: &mut Ctx,
    desk_sale: Uuid,
    event: Uuid,
    request: &OfflineItem,
    direct: bool,
    reason: &str,
) -> AppResult<()> {
    let taken = request
        .taken
        .filter(|_| direct)
        .and_then(money)
        .filter(|taken| *taken >= Decimal::ZERO && *taken <= super::products::MAX_WHOLE_PRICE);
    sqlx::query(
        "INSERT INTO sale_conflicts (desk_sale_id, event_id, product_id, title, amount, reason,
           direct_sale, taken)
         VALUES ($1, $2, (SELECT id FROM products WHERE id = $3),
           COALESCE((SELECT title FROM products WHERE id = $3), $4), $5, $6, $7, $8)",
    )
    .bind(desk_sale)
    .bind(event)
    .bind(request.product_id.0)
    .bind(&request.title)
    // numeric(12, 2): an amount that does not fit is recorded as 0 instead of failing
    // the whole sync (#273)
    .bind(
        money(request.paid)
            .filter(|amount| amount.abs() < Decimal::from(10_000_000_000_i64))
            .unwrap_or_default(),
    )
    .bind(reason)
    .bind(direct)
    .bind(taken)
    .execute(ctx.conn())
    .await?;
    Ok(())
}

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct SaleConflict {
    #[serde(rename = "_id")]
    id: Uuid,
    product_id: Option<Uuid>,
    title: String,
    amount: Decimal,
    reason: String,
    #[serde(with = "ms")]
    sold_at: DateTime<Utc>,
    /// Who sold it at the desk
    cashier: Option<String>,
    /// `card`: the money is on the organizer's account, a refund goes through SumUp
    payment_method: String,
    card_transaction_code: Option<String>,
    #[serde(with = "ms_opt")]
    resolved_at: Option<DateTime<Utc>>,
    resolved_by: Option<String>,
    /// Whether the buyer got the money back; missing where nobody was asked
    refunded: Option<bool>,
    /// The buyer paid the seller at the item, the desk took only the commission
    direct_sale: bool,
    /// What the desk took: the amount, at a direct sale the commission (missing: not known)
    taken: Option<Decimal>,
    /// Sold by the person who asks: their desk shows it until it is settled
    mine: bool,
    /// The sale of the item that counts, while there is one: its receipt and who sold it
    #[sqlx(default)]
    valid_receipt: Option<String>,
    valid_cashier: Option<String>,
    #[serde(skip)]
    valid_sale: Option<Uuid>,
}

/// Items of offline sales, and of card payments, that could not be booked; open ones
/// first. Event team only.
async fn get_sale_conflicts(ctx: &mut Ctx, args: EventIdArgs) -> AppResult<Vec<SaleConflict>> {
    let user = require_team(ctx, args.event_id.0).await?;
    ctx.read(Topic::Event(args.event_id.0));
    let mut conflicts: Vec<SaleConflict> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT c.id, c.product_id, c.title, c.amount, c.reason, d.sold_at, u.name AS cashier,
                d.payment_method::text AS payment_method, d.card_transaction_code, c.resolved_at,
                r.name AS resolved_by, c.refunded, c.direct_sale,
                CASE WHEN c.direct_sale THEN c.taken ELSE c.amount END AS taken,
                d.user_id IS NOT DISTINCT FROM $2 AS mine,
                valid.sale AS valid_sale, valid.cashier AS valid_cashier
         FROM sale_conflicts c
         JOIN desk_sales d ON d.id = c.desk_sale_id
         LEFT JOIN users u ON u.id = d.user_id
         LEFT JOIN users r ON r.id = c.resolved_by
         LEFT JOIN LATERAL (
           SELECT COALESCE(p.desk_sale_id, p.id) AS sale, vu.name AS cashier
           FROM purchases p
           LEFT JOIN desk_sales vd ON vd.id = p.desk_sale_id
           LEFT JOIN users vu ON vu.id = vd.user_id
           WHERE p.event_id = c.event_id AND p.product_id = c.product_id
           ORDER BY p.created_at DESC LIMIT 1) valid ON true
         WHERE c.event_id = $1
         ORDER BY c.resolved_at IS NOT NULL, c.resolved_at DESC, d.sold_at",
        args.event_id.0,
        user
    );
    for conflict in &mut conflicts {
        conflict.valid_receipt = conflict.valid_sale.map(receipt_number);
    }
    Ok(conflicts)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ConflictArgs {
    conflict_id: Id,
    /// Whether the buyer got the money back
    refunded: Option<bool>,
}

/// The team settled a conflict by hand (money back to the buyer, or booked otherwise).
async fn resolve_sale_conflict(ctx: &mut Ctx, args: ConflictArgs) -> AppResult<Success> {
    let user = ctx.require_user()?;
    let event: Uuid = sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT event_id FROM sale_conflicts WHERE id = $1",
        args.conflict_id.0
    )
    .ok_or_else(|| AppError::not_found("notFound.content"))?;
    // Money goes back or is booked by hand: part of the settlement (#481)
    require_permission(ctx, event, Permission::Payout).await?;
    sql_exec!(
        ctx.conn(),
        "UPDATE sale_conflicts SET resolved_at = now(), resolved_by = $2, refunded = $3
         WHERE id = $1 AND resolved_at IS NULL",
        args.conflict_id.0,
        user,
        args.refunded
    );
    ctx.touch(Topic::Event(event));
    Ok(Success { success: true })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct UndoArgs {
    event_product_id: Id,
}

#[derive(Serialize)]
struct Success {
    success: bool,
}

/// Undoes a sale (flag allow_undo_inventory_actions): the item is available again, a
/// redeemed offer accepted again, the offers the sale closed valid again.
async fn undo_sale(ctx: &mut Ctx, args: UndoArgs) -> AppResult<Success> {
    let user = ctx.require_user()?;
    if !flags::get(ctx.conn(), flags::UNDO_INVENTORY_ACTIONS, false).await? {
        return Err(AppError::forbidden("feature.disabled"));
    }
    let relation = relation_by_id(ctx.conn(), args.event_product_id.0)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.product"))?;
    check_sale_permission(ctx, relation.event_id).await?;
    if relation.status != "sold" {
        return Err(AppError::bad_request("product.notSold"));
    }
    let event = docs::event(ctx.conn(), relation.event_id)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.event"))?;
    sales::assert_settlement_open(&event)?;
    let product = docs::product(ctx.conn(), relation.product_id)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.product"))?;
    assert_vendor_not_paid_out(ctx.conn(), relation.event_id, product.vendor_id).await?;
    if fee_groups::seller_fees(ctx.conn(), &event, product.vendor_id)
        .await?
        .max_fees_per_seller
        .is_some()
    {
        sales::lock_seller_fees(ctx.conn(), event.id, product.vendor_id).await?;
    }
    let deleted: Option<(Option<Uuid>, bool, Decimal, Option<Uuid>)> = sql_as!(
        fetch_optional,
        ctx.conn(),
        // The buyer's receipt still shows the item, as cancelled (receipts.rs)
        "WITH undone AS (
           DELETE FROM purchases WHERE id = (
             SELECT id FROM purchases WHERE event_id = $1 AND seller_id = $2 AND product_id = $3
             ORDER BY created_at LIMIT 1)
           RETURNING *),
         kept AS (
           INSERT INTO sale_cancellations (event_id, desk_sale_id, purchase_id, title,
             seller_number, amount, direct_sale, payment_method, sold_at, cancelled_by)
           SELECT event_id, desk_sale_id, id, COALESCE(product_title, $4), seller_number,
             total_amount, direct_sale, payment_method, created_at, $5
           FROM undone)
         SELECT offer_id, direct_sale, total_amount, seller_mail_job FROM undone",
        relation.event_id,
        product.vendor_id,
        product.id,
        &product.title,
        user
    );
    // The commission of an undone direct sale no longer counts towards the fee cap: the
    // seller's later direct sales owe theirs again, up to the cap
    if let Some((_, true, ..)) = deleted {
        sales::recap_seller_direct_sales(ctx.conn(), &event, product.vendor_id).await?;
    }
    if let Some((_, direct, amount, mail)) = deleted {
        let title = &product.title;
        tell_seller_undone(ctx, &event, product.vendor_id, title, amount, direct, mail).await?;
    }
    let offer = deleted.map(|(offer, ..)| offer);
    // The buyer gets their deal back, so the offer can be redeemed at the next sale
    if let Some(Some(offer)) = offer {
        sql_exec!(
            ctx.conn(),
            "UPDATE product_offers SET status = 'accepted' WHERE id = $1 AND status = 'redeemed'",
            offer
        );
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE event_products SET status = 'available' WHERE id = $1",
        relation.id
    );
    sql_exec!(
        ctx.conn(),
        "UPDATE products SET sold = false WHERE id = $1",
        product.id
    );
    reopen_closed_offers(ctx, relation.id, &product.title, "sale").await?;
    ctx.touch(Topic::Sale(relation.event_id));
    ctx.touch(Topic::Product(product.id));
    ctx.touch(Topic::User(product.vendor_id));
    Ok(Success { success: true })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventArgs {
    event_id: Id,
}

async fn get_purchases_for_event(ctx: &mut Ctx, args: EventArgs) -> AppResult<Vec<docs::Purchase>> {
    require_permission(ctx, args.event_id.0, Permission::SellerData).await?;
    Ok(docs::purchases_where(ctx.conn(), "event_id = $1", args.event_id.0).await?)
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SaleItem {
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    has_proof: bool,
    purchase_id: Uuid,
    /// None once the product is deleted
    product_id: Option<Uuid>,
    title: String,
    description: String,
    images: Vec<Uuid>,
    sale: SaleInfo,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SalesEvent {
    #[serde(rename = "_id")]
    id: Uuid,
    title: String,
    #[serde(with = "ms")]
    start_date: DateTime<Utc>,
    #[serde(with = "ms")]
    end_date: DateTime<Utc>,
    /// The seller's commission: their fee group's or the bazaar's
    commission_percent: Decimal,
    /// The least commission in € per sold item that goes with it (#362)
    min_commission: Option<Decimal>,
    /// The seller's fee group (#302)
    fee_group: Option<String>,
    /// The seller chooses between cash and a bank transfer (modules::payouts)
    bank_transfer: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Totals {
    revenue: Decimal,
    commission: Decimal,
    intake_fee: IntakeFee,
    /// Fees above the cap given back
    fee_cap_credit: Decimal,
    payout: Decimal,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SalesGroup {
    event: SalesEvent,
    paid: bool,
    /// Paid out by bank transfer instead of cash
    paid_by_transfer: bool,
    seller_number: Option<i32>,
    items: Vec<SaleItem>,
    /// What did not sell and is back with the seller or was donated
    unsold: Vec<UnsoldItem>,
    totals: Totals,
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct UnsoldItem {
    #[serde(skip)]
    event_id: Uuid,
    product_id: Uuid,
    title: String,
    /// `returned` or `donated`
    status: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NoArgs {}

/// The seller's sales per event with totals and payout state, and the items that came back.
/// Bazaars without a sale count where items came back or an intake fee is due. Newest
/// event first.
async fn get_my_sales(ctx: &mut Ctx, _: NoArgs) -> AppResult<Vec<SalesGroup>> {
    let Some(user) = ctx.user else {
        return Ok(Vec::new());
    };
    ctx.read(Topic::User(user));
    let purchases = docs::purchases_where(ctx.conn(), "seller_id = $1", user).await?;
    let proofs: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT purchase_id FROM purchase_proofs JOIN purchases ON purchases.id=purchase_id WHERE seller_id=$1 AND expires_at>now()",
        user
    );
    let mut events: Vec<Uuid> = Vec::new();
    for purchase in &purchases {
        if !events.contains(&purchase.event_id) {
            events.push(purchase.event_id);
        }
    }
    let seller_events: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT event_id FROM event_roles WHERE user_id = $1 AND role = 'seller'",
        user
    );
    for event in seller_events {
        if !events.contains(&event) {
            events.push(event);
        }
    }
    let mut unsold: HashMap<Uuid, Vec<UnsoldItem>> = HashMap::new();
    let unsold_items: Vec<UnsoldItem> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT ep.event_id, p.id AS product_id, p.title, ep.status::text AS status
         FROM event_products ep JOIN products p ON p.id = ep.product_id
         WHERE p.vendor_id = $1 AND ep.status IN ('returned', 'donated')
         ORDER BY p.title, p.id",
        user
    );
    for item in unsold_items {
        unsold.entry(item.event_id).or_default().push(item);
    }
    let mut products: HashMap<Uuid, Option<Product>> = HashMap::new();
    let mut groups = Vec::new();
    for event_id in events {
        ctx.read(Topic::Event(event_id));
        let Some(event) = docs::event(ctx.conn(), event_id).await? else {
            continue;
        };
        let seller = docs::event_seller(ctx.conn(), event_id, user).await?;
        let mut items = Vec::new();
        for purchase in purchases.iter().filter(|p| p.event_id == event_id) {
            let product = match purchase.product_id {
                Some(id) => {
                    if let std::collections::hash_map::Entry::Vacant(e) = products.entry(id) {
                        let product = docs::product(ctx.conn(), id).await?;
                        e.insert(product);
                    }
                    products[&id].as_ref()
                }
                None => None,
            };
            // The title at the sale, even when the item was renamed or deleted since
            let title = purchase
                .product_title
                .clone()
                .or_else(|| product.map(|p| p.title.clone()))
                .unwrap_or_else(|| "Gelöschter Artikel".to_owned());
            items.push(SaleItem {
                has_proof: proofs.contains(&purchase.id),
                purchase_id: purchase.id,
                product_id: purchase.product_id,
                title,
                description: product.map(|p| p.description.clone()).unwrap_or_default(),
                images: product.map(|p| p.images.clone()).unwrap_or_default(),
                sale: sales::sale_info(purchase),
            });
        }
        items.sort_by_key(|item| std::cmp::Reverse(item.sale.sold_at));
        let intake_fee = intake_fee_for_seller(ctx.conn(), &event, user, seller.as_ref()).await?;
        let unsold = unsold.remove(&event_id).unwrap_or_default();
        if items.is_empty() && unsold.is_empty() && intake_fee.total.is_zero() {
            continue;
        }
        let revenue: Decimal = items.iter().map(|i| i.sale.total_amount).sum();
        let commission: Decimal = items.iter().map(|i| i.sale.commission).sum();
        let fees = fee_groups::seller_fees(ctx.conn(), &event, user).await?;
        let fee_cap_credit =
            sales::fee_cap_credit_of(&fees, seller.as_ref(), commission, &intake_fee);
        let paid = seller.as_ref().is_some_and(|s| s.payout_received);
        // Paid out: group and rate as settled, not as the settings are now
        let (fee_group, commission_percent, min_commission) = if paid {
            (
                seller.as_ref().and_then(|s| s.fee_group_label.clone()),
                seller
                    .as_ref()
                    .and_then(|s| s.commission_percent)
                    .unwrap_or(fees.commission),
                seller.as_ref().and_then(|s| s.min_commission),
            )
        } else {
            (
                fees.group.as_ref().map(|group| group.label.clone()),
                fees.commission,
                fees.min_commission,
            )
        };
        let payout: Decimal = items.iter().map(|i| i.sale.payout).sum::<Decimal>()
            - intake_fee.total
            + fee_cap_credit;
        groups.push(SalesGroup {
            event: SalesEvent {
                id: event.id,
                title: event.title.clone(),
                start_date: event.start_date,
                end_date: event.end_date,
                commission_percent,
                min_commission,
                fee_group,
                bank_transfer: event.resolved_features().bank_transfer,
            },
            paid_by_transfer: seller
                .as_ref()
                .is_some_and(|s| s.payout_received && s.paid_by_transfer),
            paid: seller.as_ref().is_some_and(|s| s.payout_received),
            seller_number: seller.and_then(|s| s.number),
            items,
            unsold,
            totals: Totals {
                revenue,
                commission,
                intake_fee,
                fee_cap_credit,
                payout,
            },
        });
    }
    groups.sort_by_key(|group| std::cmp::Reverse(group.event.start_date));
    Ok(groups)
}
