//! Proofs are private, short-lived snapshots. Never put contact details in cached queries.
use super::*;
use serde_json::{Value, json};

pub(super) fn register(registry: &mut Registry) {
    register!(registry, Mutation "purchases.deskProofToken" => desk_token);
    register!(registry, Mutation "purchases.openProofs" => open);
    register!(registry, Mutation "purchases.shareContact" => share);
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct DeskArgs {
    event_id: Id,
    desk_sale_id: Id,
}

/// Recover a queued sale after sync without storing a bearer token on the device.
async fn desk_token(ctx: &mut Ctx, args: DeskArgs) -> AppResult<Option<Uuid>> {
    let user = ctx.require_user()?;
    require_permission(ctx, args.event_id.0, Permission::Sale).await?;
    token_for_sale(ctx, args.event_id.0, args.desk_sale_id.0, user).await
}

pub(super) async fn token_for_sale(
    ctx: &mut Ctx,
    event: Uuid,
    sale: Uuid,
    user: Uuid,
) -> AppResult<Option<Uuid>> {
    Ok(sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT access_token FROM purchase_proofs d
         JOIN purchases p ON p.id=d.purchase_id JOIN desk_sales s ON s.id=p.desk_sale_id
         WHERE s.id=$1 AND s.user_id=$2 AND s.event_id=$3 AND d.expires_at>now() LIMIT 1",
        sale,
        user,
        event
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Selection {
    product_id: Id,
    coding: Option<String>,
}

pub(super) async fn create(
    ctx: &mut Ctx,
    event: &Event,
    sold: &[SoldItem],
    selections: Option<&[Selection]>,
) -> AppResult<Option<Uuid>> {
    let Some(settings) = event
        .features
        .as_ref()
        .and_then(|f| f.get("purchaseProofs"))
    else {
        return Ok(None);
    };
    let all = match settings["mode"].as_str() {
        Some("all") => true,
        Some("suggest" | "request") => false,
        _ => return Ok(None),
    };
    let token = Uuid::new_v4();
    let mut created = false;
    for item in sold {
        let product = &item.product;
        let selection = selections
            .unwrap_or_default()
            .iter()
            .take(MAX_CART_ITEMS)
            .find(|s| s.product_id.0 == product.id);
        if !all && selection.is_none() {
            continue;
        }
        let coding = selection
            .and_then(|s| s.coding.as_deref())
            .map(str::trim)
            .filter(|s| valid(s, 100));
        let user = docs::user(ctx.conn(), product.vendor_id).await?;
        let seller = docs::event_seller(ctx.conn(), event.id, product.vendor_id)
            .await?
            .and_then(|s| s.seller_snapshot)
            .or_else(|| {
                user.as_ref().map(|u| json!({
                "firstName": u.first_name, "lastName": u.last_name, "name": u.name,
                "street": u.street, "city": u.city, "zipCode": u.zip_code, "country": u.country
            }))
            })
            .unwrap_or_default();
        let name = ["firstName", "lastName"]
            .iter()
            .filter_map(|k| seller[*k].as_str())
            .collect::<Vec<_>>()
            .join(" ");
        let name = if name.trim().is_empty() {
            seller["name"].as_str().unwrap_or_default()
        } else {
            name.trim()
        };
        let address = if settings["address"] == true {
            ["street", "zipCode", "city", "country"]
                .iter()
                .filter_map(|k| seller[*k].as_str())
                .collect::<Vec<_>>()
                .join(", ")
        } else {
            String::new()
        };
        let fields = fields_of(ctx.conn(), product.product_category).await?;
        let attributes = category_fields::describe_attributes(&fields, product.attributes.as_ref());

        let contact = settings["contact"] == true
            && user.is_some_and(|u| {
                !matches!(u.status.as_deref(), Some("deleted" | "banned"))
                    && (u.email.is_some() || u.contact_email.is_some())
            });
        let document = json!({
            "id": item.purchase, "event": event.title, "organizerContact": event.contact_info,
            "title": product.title, "seller": name, "address": address,
            "attributes": attributes, "coding": coding, "contact": contact, "price": item.total
        });
        sql_exec!(ctx.conn(),
            "INSERT INTO purchase_proofs (purchase_id, access_token, document)
             SELECT id, $2, $3::jsonb || jsonb_build_object('soldAt', floor(extract(epoch from created_at)*1000)::bigint)
             FROM purchases WHERE id=$1", item.purchase, token, document);
        created = true;
    }
    Ok(created.then_some(token))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct OpenArgs {
    token: Option<Uuid>,
    purchase_id: Option<Uuid>,
}

async fn open(ctx: &mut Ctx, args: OpenArgs) -> AppResult<Vec<Value>> {
    // A buyer link never reveals submitted contacts, including after forwarding.
    match (args.token, args.purchase_id) {
        (Some(token), None) => Ok(sql_scalar!(
            fetch_all,
            ctx.conn(),
            "SELECT document || jsonb_build_object('shared',buyer IS NOT NULL,'withdrawn',withdrawn_at IS NOT NULL) FROM purchase_proofs WHERE access_token=$1 AND expires_at>now() ORDER BY purchase_id",
            token
        )),
        (None, Some(id)) => {
            let user = ctx.require_user()?;
            Ok(sql_scalar!(
                fetch_all,
                ctx.conn(),
                "SELECT document || jsonb_build_object('buyer',buyer) FROM purchase_proofs JOIN purchases ON purchases.id=purchase_id WHERE purchase_id=$1 AND seller_id=$2 AND expires_at>now()",
                id,
                user
            ))
        }
        _ => Ok(vec![]),
    }
}

fn valid(value: &str, max: usize) -> bool {
    !value.trim().is_empty() && value.chars().count() <= max && !value.chars().any(char::is_control)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ShareArgs {
    token: Uuid,
    purchase_id: Uuid,
    consent: bool,
    name: Option<String>,
    email: Option<String>,
    address: Option<String>,
}

async fn share(ctx: &mut Ctx, args: ShareArgs) -> AppResult<bool> {
    if !args.consent {
        let vendor: Option<(Uuid, String)> = sql_as!(
            fetch_optional,
            ctx.conn(),
            "UPDATE purchase_proofs d SET buyer=NULL, withdrawn_at=now()
             FROM purchases p WHERE p.id=d.purchase_id AND d.purchase_id=$1
             AND d.access_token=$2 AND d.expires_at>now() AND d.buyer IS NOT NULL
             RETURNING p.seller_id, d.document->>'title'",
            args.purchase_id,
            args.token
        );
        let Some((vendor, title)) = vendor else {
            return Ok(false);
        };
        notifications::notify_user(
            ctx,
            vendor,
            |t| Content {
                subject: t.t("receipt.withdrawn", &[]),
                heading: t.t("receipt.withdrawn", &[]),
                paragraphs: vec![t.t("receipt.remove", &[])],
                details: vec![Detail {
                    label: t.t("receipt.reference", &[]),
                    value: format!("{title} · {}", args.purchase_id),
                }],
                ..Content::default()
            },
            None,
            Duration::zero(),
        )
        .await?;
        return Ok(true);
    }
    let name = args.name.as_deref().unwrap_or_default().trim();
    let address = args.address.as_deref().unwrap_or_default().trim();
    let email = receipt_address(args.email.as_deref())?
        .ok_or_else(|| AppError::bad_request("checkout.invalidEmail"))?;
    if !valid(name, 120) || !valid(&email, 254) || (!address.is_empty() && !valid(address, 200)) {
        return Ok(false);
    }
    let buyer = json!({"name":name,"email":email,"address":address});
    let vendor: Option<(Uuid, String)> = sql_as!(
        fetch_optional,
        ctx.conn(),
        "UPDATE purchase_proofs d SET buyer=$3, consent_at=now(), consent_version=1
         FROM purchases p JOIN users u ON u.id=p.seller_id
         WHERE p.id=d.purchase_id AND d.purchase_id=$1 AND d.access_token=$2
         AND d.expires_at>now() AND d.document->>'contact'='true' AND d.consent_at IS NULL
         AND COALESCE(u.status::text,'') NOT IN ('deleted','banned')
         AND COALESCE(u.email,u.contact_email) IS NOT NULL
         RETURNING p.seller_id, d.document->>'title'",
        args.purchase_id,
        args.token,
        buyer
    );
    let Some((vendor, title)) = vendor else {
        return Ok(false);
    };
    notifications::notify_user(
        ctx,
        vendor,
        |t| Content {
            subject: t.t("receipt.contact", &[]),
            heading: t.t("receipt.contact", &[]),
            paragraphs: vec![t.t("receipt.purpose", &[])],
            details: vec![
                Detail {
                    label: t.t("receipt.reference", &[]),
                    value: format!("{title} · {}", args.purchase_id),
                },
                Detail {
                    label: t.t("receipt.contact", &[]),
                    value: [name, email.as_str(), address]
                        .into_iter()
                        .filter(|v| !v.is_empty())
                        .collect::<Vec<_>>()
                        .join(", "),
                },
            ],
            ..Content::default()
        },
        None,
        Duration::zero(),
    )
    .await?;
    Ok(true)
}
