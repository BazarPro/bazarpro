//! Preparing the payouts: sellers of a bazaar with `bankTransfer` choose between cash and a
//! transfer, and the team gets one overview of what is still to be paid, a file for the
//! organizer's online banking (#421) and the data for the envelopes and the signature list
//! (#429). A file pays nobody: until the organizer books it, its sellers are neither settled
//! nor may they be paid another way (`PendingTransfer`). Booking says the bank carried it out
//! and settles them all at once, except those it did not reach. Everyone else is settled in
//! modules::event_seller.
//!
//! Account holder and IBAN are stored encrypted with a key derived from IDENTITY_HMAC_KEY
//! (without it from the instance's own key in the database). In full they are only shown to
//! the seller and written into the file; the retention cron deletes them after the
//! settlement period.

use std::collections::HashMap;

use chrono::{DateTime, Duration, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use serde_with::skip_serializing_none;
use sqlx::PgConnection;
use uuid::Uuid;

use super::berlin_time;
use super::docs::{self, Event};
use super::event_roles::{
    self, Permission, Role, load_vendors_with_calculations, require_permission,
};
use super::event_seller::{self, Settles};
use super::notifications::{self, Content, T};
use super::sales::{SETTLEMENT_DAYS, assert_settlement_open};
use super::sepa::{Account, CreditTransfer, MAX_NAME, Payment, mask_iban, parse_iban, sepa_text};
use crate::auth::banned_identities;
use crate::error::{AppError, AppResult};
use crate::mail::Detail;
use crate::money::Cents;
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::sealed;
use crate::shape::{Id, ms, ms_opt};

pub fn register(registry: &mut Registry) {
    register!(registry, Query "payouts.getMine" => get_mine);
    register!(registry, Mutation "payouts.setMine" => set_mine);
    register!(registry, Query "payouts.getOverview" => get_overview);
    register!(registry, Query "payouts.getForSeller" => get_for_seller);
    register!(registry, Mutation "payouts.setForSeller" => set_for_seller);
    register!(registry, Mutation "payouts.payMissingInCash" => pay_missing_in_cash);
    register!(registry, Mutation "payouts.exportTransfers" => export_transfers);
    register!(registry, Query "payouts.getFiles" => get_files);
    register!(registry, Mutation "payouts.bookFile" => book_file);
    register!(registry, Mutation "payouts.discardFile" => discard_file);
    register!(registry, Mutation "payouts.reopenFile" => reopen_file);
}

/// How many files the overview lists
const LISTED_EXPORTS: i64 = 20;

/// SQL of the retention cron: bank details go with the settlement period ($1 days after the
/// bazaar), or the night after the organizer switched transfers off. That someone wants cash
/// stays.
pub const DELETE_BANK_DETAILS_SQL: &str = "DELETE FROM payout_choices c USING events e
     WHERE e.id = c.event_id AND c.method = 'transfer'
       AND (e.end_date < now() - make_interval(days => $1)
            OR NOT COALESCE((e.features->>'bankTransfer')::boolean, false)
            OR COALESCE((e.features->>'directSale')::boolean, false))";
/// The same for the organizer's account
pub const DELETE_PAYERS_SQL: &str = "DELETE FROM payout_payers p USING events e
     WHERE e.id = p.event_id
       AND (e.end_date < now() - make_interval(days => $1)
            OR NOT COALESCE((e.features->>'bankTransfer')::boolean, false)
            OR COALESCE((e.features->>'directSale')::boolean, false))";

// --- encryption

const PURPOSE: &str = "bazarpro bank details v1";

/// What the details belong to: the seller at the bazaar, or the bazaar itself.
fn owner(event: Uuid, seller: Option<Uuid>) -> Vec<u8> {
    [event, seller.unwrap_or_default()]
        .map(Uuid::into_bytes)
        .concat()
}

async fn seal(
    ctx: &mut Ctx,
    event: Uuid,
    seller: Option<Uuid>,
    account: &Account,
) -> AppResult<Vec<u8>> {
    let config = ctx.state.config.clone();
    let key = banned_identities::key(ctx.conn(), &config).await?;
    let text = serde_json::to_string(account).map_err(anyhow::Error::from)?;
    Ok(sealed::seal(&key, PURPOSE, &owner(event, seller), &text))
}

/// None when the instance has another key now, or the details no longer pass the checks.
fn unseal(key: &[u8], event: Uuid, seller: Option<Uuid>, details: &[u8]) -> Option<Account> {
    let text = sealed::open(key, PURPOSE, &owner(event, seller), details)?;
    let account: Account = serde_json::from_str(&text).ok()?;
    (parse_iban(&account.iban).is_some() && !sepa_text(&account.holder, MAX_NAME).is_empty())
        .then_some(account)
}

async fn stored_key(ctx: &mut Ctx) -> AppResult<Vec<u8>> {
    let config = ctx.state.config.clone();
    Ok(banned_identities::existing_key(ctx.conn(), &config)
        .await?
        .unwrap_or_default())
}

// --- choices

/// How a seller wants the money.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Method {
    Cash,
    Transfer,
}

impl Method {
    fn stored(text: &str) -> Self {
        match text {
            "cash" => Self::Cash,
            _ => Self::Transfer,
        }
    }

    fn as_str(self) -> &'static str {
        match self {
            Self::Cash => "cash",
            Self::Transfer => "transfer",
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AccountArgs {
    holder: String,
    iban: String,
}

impl AccountArgs {
    fn checked(self) -> AppResult<Account> {
        let holder = self.holder.split_whitespace().collect::<Vec<_>>().join(" ");
        if holder.chars().count() > MAX_NAME || sepa_text(&holder, MAX_NAME).is_empty() {
            return Err(AppError::bad_request("payout.holder"));
        }
        let iban = parse_iban(&self.iban).ok_or_else(|| AppError::bad_request("payout.iban"))?;
        Ok(Account { holder, iban })
    }
}

/// Method and sealed details
type ChoiceRow = (String, Option<Vec<u8>>, DateTime<Utc>);

async fn choice_of(
    conn: &mut PgConnection,
    event: Uuid,
    seller: Uuid,
) -> sqlx::Result<Option<ChoiceRow>> {
    Ok(sql_as!(
        fetch_optional,
        conn,
        "SELECT method, bank_details, updated_at FROM payout_choices
         WHERE event_id = $1 AND user_id = $2",
        event,
        seller
    ))
}

/// Whether settling the seller now means a bank transfer (`event_seller::write_payout`).
pub async fn paid_by_transfer(
    conn: &mut PgConnection,
    event: &Event,
    seller: Uuid,
) -> sqlx::Result<bool> {
    if !event.resolved_features().bank_transfer {
        return Ok(false);
    }
    Ok(choice_of(conn, event.id, seller)
        .await?
        .is_some_and(|(method, ..)| method == "transfer"))
}

/// What the sellers of the event chose, without their accounts
pub async fn chosen_methods(
    conn: &mut PgConnection,
    event: Uuid,
) -> sqlx::Result<HashMap<Uuid, Method>> {
    let rows: Vec<(Uuid, String)> = sql_as!(
        fetch_all,
        conn,
        "SELECT user_id, method FROM payout_choices WHERE event_id = $1",
        event
    );
    Ok(rows
        .into_iter()
        .map(|(seller, method)| (seller, Method::stored(&method)))
        .collect())
}

/// A seller's money in a file for the bank that nobody booked yet
#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingTransfer {
    /// When the file was made
    #[serde(with = "ms")]
    pub exported_at: DateTime<Utc>,
    /// What the file says; the payout may have changed since
    pub amount: Decimal,
}

/// The money on its way of each seller, or of just this one: at most one file per seller.
pub async fn pending_transfers(
    conn: &mut PgConnection,
    event: Uuid,
    seller: Option<Uuid>,
) -> sqlx::Result<HashMap<Uuid, PendingTransfer>> {
    let rows: Vec<(Uuid, DateTime<Utc>, Decimal)> = sql_as!(
        fetch_all,
        conn,
        "SELECT DISTINCT ON (i.user_id) i.user_id, x.created_at, i.amount
         FROM payout_exports x JOIN payout_export_items i ON i.export_id = x.id
         WHERE x.event_id = $1 AND ($2::uuid IS NULL OR i.user_id = $2)
           AND i.booked_at IS NULL AND i.released_at IS NULL
         ORDER BY i.user_id, x.created_at DESC",
        event,
        seller
    );
    Ok(rows
        .into_iter()
        .map(|(seller, exported_at, amount)| {
            let transfer = PendingTransfer {
                exported_at,
                amount,
            };
            (seller, transfer)
        })
        .collect())
}

/// The seller is settled: the money on its way arrived (`booked`), or it never went out.
pub async fn close_transfers(
    conn: &mut PgConnection,
    event: Uuid,
    seller: Uuid,
    booked: bool,
) -> sqlx::Result<()> {
    sql_exec!(
        conn,
        "UPDATE payout_export_items i
         SET booked_at = CASE WHEN $3 THEN now() END, released_at = CASE WHEN NOT $3 THEN now() END
         FROM payout_exports x
         WHERE x.id = i.export_id AND x.event_id = $1 AND i.user_id = $2
           AND i.booked_at IS NULL AND i.released_at IS NULL",
        event,
        seller,
        booked
    );
    Ok(())
}

/// The settlement by transfer was undone: the file waits for its booking again.
pub async fn reopen_transfer(
    conn: &mut PgConnection,
    event: Uuid,
    seller: Uuid,
) -> sqlx::Result<()> {
    sql_exec!(
        conn,
        "UPDATE payout_export_items i SET booked_at = NULL FROM payout_exports x
         WHERE x.id = i.export_id AND x.event_id = $1 AND i.user_id = $2
           AND i.booked_at IS NOT NULL",
        event,
        seller
    );
    Ok(())
}

async fn store_choice(
    ctx: &mut Ctx,
    event: Uuid,
    seller: Uuid,
    method: Method,
    account: Option<AccountArgs>,
) -> AppResult<()> {
    let details = match (method, account) {
        (Method::Cash, _) => None,
        (Method::Transfer, None) => return Err(AppError::bad_request("payout.iban")),
        (Method::Transfer, Some(account)) => {
            Some(seal(ctx, event, Some(seller), &account.checked()?).await?)
        }
    };
    let by = ctx.user;
    sql_exec!(
        ctx.conn(),
        "INSERT INTO payout_choices (event_id, user_id, method, bank_details, updated_by)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (event_id, user_id) DO UPDATE
           SET method = EXCLUDED.method, bank_details = EXCLUDED.bank_details,
             updated_by = EXCLUDED.updated_by, updated_at = now()",
        event,
        seller,
        method.as_str(),
        details,
        by
    );
    ctx.touch(Topic::Event(event));
    ctx.touch(Topic::User(seller));
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventArgs {
    event_id: Id,
}

/// Why the seller can no longer change the choice; the team still can.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Locked {
    /// Settled
    Paid,
    /// In a file for the bank: cash on top would pay twice
    Exported,
    /// Cash, and the bazaar is over: the envelope may be ready
    Cash,
    /// Chosen, and the bazaar has taken in an item: agreed at the table
    HandedIn,
    /// The settlement period is over
    Closed,
}

impl Locked {
    fn error(self) -> AppError {
        AppError::bad_request(match self {
            Self::Paid => "seller.paidOut",
            Self::Exported => "payout.exported",
            Self::Cash => "payout.cashFixed",
            Self::HandedIn => "payout.handedIn",
            Self::Closed => "event.settlementClosed",
        })
    }
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Mine {
    method: Option<Method>,
    /// The own account in full; missing for cash
    account: Option<Account>,
    /// The name in the profile, to start with
    name: String,
    locked: Option<Locked>,
}

/// Whether the bazaar took in an item of the seller, whatever became of it.
async fn has_handed_in(conn: &mut PgConnection, event: Uuid, seller: Uuid) -> sqlx::Result<bool> {
    Ok(sql_scalar!(
        fetch_one,
        conn,
        "SELECT EXISTS (SELECT 1 FROM event_products ep JOIN products p ON p.id = ep.product_id
           WHERE ep.event_id = $1 AND p.vendor_id = $2
             AND ep.status NOT IN ('announced', 'rejected'))",
        event,
        seller
    ))
}

async fn load_mine(ctx: &mut Ctx, event_id: Uuid, user: Uuid) -> AppResult<Option<Mine>> {
    let Some(event) = docs::event(ctx.conn(), event_id).await? else {
        return Ok(None);
    };
    if !event.resolved_features().bank_transfer {
        return Ok(None);
    }
    let Some(seller) = docs::event_seller(ctx.conn(), event_id, user).await? else {
        return Ok(None);
    };
    let choice = choice_of(ctx.conn(), event_id, user).await?;
    let in_file = !pending_transfers(ctx.conn(), event_id, Some(user))
        .await?
        .is_empty();
    let method = choice.as_ref().map(|(method, ..)| Method::stored(method));
    let account = match choice.and_then(|(_, details, _)| details) {
        Some(details) => unseal(&stored_key(ctx).await?, event_id, Some(user), &details),
        None => None,
    };
    // Nothing chosen yet or details nobody can read: the seller can still complete them
    let usable = method == Some(Method::Cash) || account.is_some();
    let locked = if seller.payout_received {
        Some(Locked::Paid)
    } else if event.end_date + Duration::days(SETTLEMENT_DAYS) < Utc::now() {
        Some(Locked::Closed)
    } else if in_file {
        Some(Locked::Exported)
    } else if method == Some(Method::Cash) && event.end_date < Utc::now() {
        Some(Locked::Cash)
    } else if usable && has_handed_in(ctx.conn(), event_id, user).await? {
        Some(Locked::HandedIn)
    } else {
        None
    };
    let name = docs::user(ctx.conn(), user)
        .await?
        .as_ref()
        .map(docs::User::person_name)
        .unwrap_or_default();
    Ok(Some(Mine {
        method,
        account,
        name,
        locked,
    }))
}

/// The own choice at a bazaar; null when it pays in cash only or the user does not sell there.
async fn get_mine(ctx: &mut Ctx, args: EventArgs) -> AppResult<Option<Mine>> {
    let Some(user) = ctx.user else {
        return Ok(None);
    };
    ctx.read(Topic::Event(args.event_id.0));
    ctx.read(Topic::User(user));
    load_mine(ctx, args.event_id.0, user).await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SetMineArgs {
    event_id: Id,
    method: Method,
    account: Option<AccountArgs>,
}

async fn set_mine(ctx: &mut Ctx, args: SetMineArgs) -> AppResult<()> {
    let user = ctx.require_user()?;
    let mine = load_mine(ctx, args.event_id.0, user)
        .await?
        .ok_or_else(|| AppError::bad_request("payout.notOffered"))?;
    if let Some(locked) = mine.locked {
        return Err(locked.error());
    }
    store_choice(ctx, args.event_id.0, user, args.method, args.account).await
}

// --- the team

/// What happens to the money of a seller who still gets or got some.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Group {
    /// Complete bank details: goes into the file
    Transfer,
    Cash,
    /// The bazaar offers transfers, and the seller has not chosen
    Missing,
    /// Wants a transfer, but the details cannot be read or used
    Invalid,
    Paid,
}

/// A seller with a positive payout, with the account in full; only for this module.
struct Payout {
    seller: Uuid,
    number: Option<i32>,
    name: String,
    amount: Decimal,
    group: Group,
    account: Option<Account>,
    by_transfer: bool,
    /// In a file nobody booked yet
    pending: Option<PendingTransfer>,
}

/// The seller in front of a [`ChoiceRow`]
type SellerChoiceRow = (Uuid, String, Option<Vec<u8>>, DateTime<Utc>);

/// All positive payouts by seller number: the one source of the file, both printouts and the
/// overview, with the amounts of the settlement.
async fn load_payouts(ctx: &mut Ctx, event: &Event) -> AppResult<Vec<Payout>> {
    let transfers = event.resolved_features().bank_transfer;
    let vendors = load_vendors_with_calculations(ctx, event.id).await?;
    let choices: Vec<SellerChoiceRow> = if transfers {
        sql_as!(
            fetch_all,
            ctx.conn(),
            "SELECT user_id, method, bank_details, updated_at FROM payout_choices
             WHERE event_id = $1",
            event.id
        )
    } else {
        Vec::new()
    };
    let mut choices: HashMap<Uuid, ChoiceRow> = choices
        .into_iter()
        .map(|(seller, method, details, changed)| (seller, (method, details, changed)))
        .collect();
    let key = stored_key(ctx).await?;
    let mut payouts: Vec<Payout> = vendors
        .into_iter()
        .filter(|vendor| vendor.payout.cents() > Decimal::ZERO)
        .map(|vendor| {
            let seller = vendor.user.id;
            let choice = choices.remove(&seller);
            let account = choice
                .as_ref()
                .and_then(|(_, details, _)| details.as_deref())
                .and_then(|details| unseal(&key, event.id, Some(seller), details));
            let group = match &choice {
                _ if vendor.paid => Group::Paid,
                _ if !transfers => Group::Cash,
                None => Group::Missing,
                Some((method, ..)) if method == "cash" => Group::Cash,
                Some(_) if account.is_some() => Group::Transfer,
                Some(_) => Group::Invalid,
            };
            Payout {
                seller,
                number: vendor.seller_number,
                name: vendor.user.person_name(),
                amount: vendor.payout.cents(),
                group,
                account,
                by_transfer: vendor.paid_by_transfer,
                pending: vendor.pending_transfer,
            }
        })
        .collect();
    payouts.sort_by(|a, b| {
        let order = |payout: &Payout| payout.number.unwrap_or(i32::MAX);
        order(a)
            .cmp(&order(b))
            .then_with(|| a.name.cmp(&b.name))
            .then_with(|| a.seller.cmp(&b.seller))
    });
    Ok(payouts)
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PayoutView {
    seller_id: Uuid,
    seller_number: Option<i32>,
    name: String,
    amount: Decimal,
    group: Group,
    /// Whose account and its IBAN, masked
    holder: Option<String>,
    iban: Option<String>,
    /// Settled by transfer, not in cash
    paid_by_transfer: bool,
    #[serde(with = "ms_opt")]
    exported_at: Option<DateTime<Utc>>,
    /// The amount in that file; the payout may have changed since
    exported_amount: Option<Decimal>,
    /// In a file nobody booked yet: the next one leaves them out unless asked
    in_file: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ExportView {
    #[serde(rename = "_id")]
    id: Uuid,
    #[serde(with = "ms")]
    created_at: DateTime<Utc>,
    /// Null when the account is gone
    created_by: Option<String>,
    message_id: String,
    payments: i32,
    total: Decimal,
}

/// The columns of an [`ExportView`]
type ExportRow = (Uuid, DateTime<Utc>, Option<String>, String, i32, Decimal);

#[derive(Serialize)]
struct PayerView {
    holder: String,
    /// Masked
    iban: String,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Overview {
    title: String,
    #[serde(with = "ms")]
    end_date: DateTime<Utc>,
    /// When the amounts were computed, for the printouts
    #[serde(with = "ms")]
    as_of: DateTime<Utc>,
    /// The bazaar offers transfers; otherwise every open payout is cash
    bank_transfer: bool,
    /// By seller number
    payouts: Vec<PayoutView>,
    payer: Option<PayerView>,
    /// The latest files, newest first
    exports: Vec<ExportView>,
    /// The viewer may make the file
    may_export: bool,
}

async fn stored_payer(ctx: &mut Ctx, event: Uuid) -> AppResult<Option<Account>> {
    let details: Option<Vec<u8>> = sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT bank_details FROM payout_payers WHERE event_id = $1",
        event
    );
    Ok(match details {
        Some(details) => unseal(&stored_key(ctx).await?, event, None, &details),
        None => None,
    })
}

/// Who still gets money and how. Whoever may settle the sellers.
async fn get_overview(ctx: &mut Ctx, args: EventArgs) -> AppResult<Overview> {
    let event_id = args.event_id.0;
    require_permission(ctx, event_id, Permission::Payout).await?;
    let event = docs::require_event(ctx, event_id).await?;
    let payouts = load_payouts(ctx, &event).await?;
    let payer = stored_payer(ctx, event_id).await?;
    let may_export = may_export(ctx, event_id).await?;
    let exports: Vec<ExportRow> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT x.id, x.created_at, u.name, x.message_id, x.payments, x.total
         FROM payout_exports x LEFT JOIN users u ON u.id = x.created_by
         WHERE x.event_id = $1 ORDER BY x.created_at DESC LIMIT $2",
        event_id,
        LISTED_EXPORTS
    );
    Ok(Overview {
        may_export,
        bank_transfer: event.resolved_features().bank_transfer,
        title: event.title,
        end_date: event.end_date,
        as_of: Utc::now(),
        payouts: payouts
            .into_iter()
            .map(|payout| {
                let (holder, iban) = payout
                    .account
                    .map(|account| (account.holder, mask_iban(&account.iban)))
                    .unzip();
                PayoutView {
                    seller_id: payout.seller,
                    seller_number: payout.number,
                    name: payout.name,
                    amount: payout.amount,
                    group: payout.group,
                    holder,
                    iban,
                    paid_by_transfer: payout.by_transfer,
                    exported_at: payout.pending.map(|transfer| transfer.exported_at),
                    exported_amount: payout.pending.map(|transfer| transfer.amount),
                    in_file: payout.pending.is_some(),
                }
            })
            .collect(),
        payer: payer.map(|account| PayerView {
            iban: mask_iban(&account.iban),
            holder: account.holder,
        }),
        exports: exports
            .into_iter()
            .map(
                |(id, created_at, created_by, message_id, payments, total)| ExportView {
                    id,
                    created_at,
                    created_by,
                    message_id,
                    payments,
                    total,
                },
            )
            .collect(),
    })
}

/// The file has every full IBAN and says where the money goes: only for the organizer, also
/// where helpers may settle.
async fn may_export(ctx: &mut Ctx, event: Uuid) -> AppResult<bool> {
    let user = ctx.require_user()?;
    Ok(event_roles::has_role_or_admin(ctx.conn(), event, user, Role::Organizer).await?)
}

/// The event, when its team may prepare transfers now.
async fn require_transfers(ctx: &mut Ctx, event: Uuid) -> AppResult<Event> {
    require_permission(ctx, event, Permission::Payout).await?;
    let event = docs::require_event(ctx, event).await?;
    if !event.resolved_features().bank_transfer {
        return Err(AppError::bad_request("payout.notOffered"));
    }
    Ok(event)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SellerArgs {
    event_id: Id,
    seller_id: Id,
}

/// The choice of one seller as the team sees it while settling, also before any sale.
#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SellerChoice {
    method: Option<Method>,
    /// Missing for a transfer whose details cannot be used
    holder: Option<String>,
    /// Masked
    iban: Option<String>,
    #[serde(with = "ms_opt")]
    exported_at: Option<DateTime<Utc>>,
    /// The amount in that file; the payout may have changed since
    exported_amount: Option<Decimal>,
    /// Who of the team noted it; missing when the seller chose
    noted_by: Option<String>,
}

/// Null when the bazaar pays in cash only or the user does not sell there.
async fn get_for_seller(ctx: &mut Ctx, args: SellerArgs) -> AppResult<Option<SellerChoice>> {
    let event_id = args.event_id.0;
    let seller = args.seller_id.0;
    require_permission(ctx, event_id, Permission::Payout).await?;
    let event = docs::require_event(ctx, event_id).await?;
    if !event.resolved_features().bank_transfer
        || docs::event_seller(ctx.conn(), event_id, seller)
            .await?
            .is_none()
    {
        return Ok(None);
    }
    let choice = choice_of(ctx.conn(), event_id, seller).await?;
    let method = choice.as_ref().map(|(method, ..)| Method::stored(method));
    let account = match choice.and_then(|(_, details, _)| details) {
        Some(details) => unseal(&stored_key(ctx).await?, event_id, Some(seller), &details),
        None => None,
    };
    let (holder, iban) = account
        .map(|account| (account.holder, mask_iban(&account.iban)))
        .unzip();
    let pending = pending_transfers(ctx.conn(), event_id, Some(seller)).await?;
    let (exported_at, exported_amount) = pending
        .get(&seller)
        .map(|transfer| (transfer.exported_at, transfer.amount))
        .unzip();
    let noted_by: Option<String> = sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT u.name FROM payout_choices c JOIN users u ON u.id = c.updated_by
         WHERE c.event_id = $1 AND c.user_id = $2 AND c.updated_by <> c.user_id",
        event_id,
        seller
    )
    .flatten();
    Ok(Some(SellerChoice {
        method,
        holder,
        iban,
        exported_at,
        exported_amount,
        noted_by,
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SetForSellerArgs {
    event_id: Id,
    seller_id: Id,
    method: Method,
    account: Option<AccountArgs>,
    /// The seller's money is in a file for the bank, and the team knows that this file does
    /// not pay them. Without it the change is refused, as they would get the money twice.
    #[serde(default)]
    not_transferred: bool,
}

/// The team notes the choice, e.g. for sellers without an account or who changed their mind.
/// Whenever an account comes, changes or goes, the seller gets a mail: a swapped one would
/// otherwise only show once the money is gone.
async fn set_for_seller(ctx: &mut Ctx, args: SetForSellerArgs) -> AppResult<()> {
    let event = require_transfers(ctx, args.event_id.0).await?;
    let seller = args.seller_id.0;
    let row = docs::event_seller(ctx.conn(), event.id, seller)
        .await?
        .ok_or_else(|| AppError::bad_request("seller.notSeller"))?;
    if row.payout_received {
        return Err(AppError::bad_request("seller.paidOut"));
    }
    if args.method == Method::Transfer {
        // The cron would delete the details the same night
        assert_settlement_open(&event)?;
    }
    let pending = pending_transfers(ctx.conn(), event.id, Some(seller)).await?;
    if !pending.is_empty() {
        if !args.not_transferred {
            return Err(AppError::bad_request("payout.inFile"));
        }
        close_transfers(ctx.conn(), event.id, seller, false).await?;
    }
    let before = account_of(ctx, event.id, seller).await?;
    store_choice(ctx, event.id, seller, args.method, args.account).await?;
    let account = account_of(ctx, event.id, seller).await?;
    if account == before || ctx.user == Some(seller) {
        return Ok(());
    }
    notifications::notify_user(
        ctx,
        seller,
        |t: T| changed_mail(&event, account.as_ref(), t),
        None,
        Duration::zero(),
    )
    .await
}

/// The account the seller gets the money on; none for cash and for unusable details.
async fn account_of(ctx: &mut Ctx, event: Uuid, seller: Uuid) -> AppResult<Option<Account>> {
    let Some((_, Some(details), _)) = choice_of(ctx.conn(), event, seller).await? else {
        return Ok(None);
    };
    Ok(unseal(
        &stored_key(ctx).await?,
        event,
        Some(seller),
        &details,
    ))
}

/// Always sent, with the account masked.
fn changed_mail(event: &Event, account: Option<&Account>, t: T) -> Content {
    let values = [("event", event.title.as_str())];
    let mut details = vec![Detail {
        label: t.t("payoutChanged.payout", &[]),
        value: t.t(
            match account {
                Some(_) => "payoutChanged.transfer",
                None => "payoutChanged.cash",
            },
            &[],
        ),
    }];
    if let Some(account) = account {
        details.push(Detail {
            label: t.t("payoutChanged.account", &[]),
            value: format!("{}, {}", account.holder, mask_iban(&account.iban)),
        });
    }
    let contact = event.contact_info.trim();
    if !contact.is_empty() {
        details.push(Detail {
            label: t.t("payoutChanged.contact", &[]),
            value: contact.to_owned(),
        });
    }
    Content {
        subject: t.t("payoutChanged.subject", &values),
        heading: t.t("payoutChanged.heading", &[]),
        paragraphs: vec![
            t.t("payoutChanged.text", &values),
            t.t("payoutChanged.wrong", &[]),
        ],
        details,
        link: t.link(
            "payoutChanged.link",
            notifications::own_bazaar_path(event.id),
        ),
        category: None,
        ..Content::default()
    }
}

/// A stored choice in the download of the own data
#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportChoice {
    event: String,
    method: Method,
    holder: Option<String>,
    iban: Option<String>,
    #[serde(with = "ms")]
    updated_at: DateTime<Utc>,
}

/// What is stored about how the user gets the money, readable for the user only.
pub async fn own_choices(ctx: &mut Ctx, user: Uuid) -> AppResult<Vec<ExportChoice>> {
    type Row = (Uuid, String, String, Option<Vec<u8>>, DateTime<Utc>);
    let rows: Vec<Row> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT c.event_id, e.title, c.method, c.bank_details, c.updated_at
         FROM payout_choices c JOIN events e ON e.id = c.event_id
         WHERE c.user_id = $1 ORDER BY c.updated_at, c.event_id",
        user
    );
    let key = stored_key(ctx).await?;
    Ok(rows
        .into_iter()
        .map(|(event_id, event, method, details, updated_at)| {
            let account = details.and_then(|bytes| unseal(&key, event_id, Some(user), &bytes));
            let (holder, iban) = account
                .map(|account| (account.holder, account.iban))
                .unzip();
            ExportChoice {
                event,
                method: Method::stored(&method),
                holder,
                iban,
                updated_at,
            }
        })
        .collect())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct MissingArgs {
    event_id: Id,
    /// As the team saw them; whoever chose in the meantime keeps the choice
    seller_ids: Vec<Id>,
}

#[derive(Serialize)]
struct Changed {
    changed: usize,
}

/// Everyone who did not choose, or whose details cannot be used, gets cash.
async fn pay_missing_in_cash(ctx: &mut Ctx, args: MissingArgs) -> AppResult<Changed> {
    let event = require_transfers(ctx, args.event_id.0).await?;
    let asked: Vec<Uuid> = args.seller_ids.into_iter().map(|id| id.0).collect();
    let missing: Vec<Uuid> = load_payouts(ctx, &event)
        .await?
        .into_iter()
        .filter(|payout| {
            matches!(payout.group, Group::Missing | Group::Invalid) && payout.pending.is_none()
        })
        .map(|payout| payout.seller)
        .filter(|seller| asked.contains(seller))
        .collect();
    let by = ctx.user;
    let changed: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "INSERT INTO payout_choices (event_id, user_id, method, updated_by)
         SELECT event_id, user_id, 'cash', $3 FROM event_sellers
         WHERE event_id = $1 AND user_id = ANY($2)
         ON CONFLICT (event_id, user_id) DO UPDATE
           SET method = 'cash', bank_details = NULL, updated_by = $3, updated_at = now()
         RETURNING user_id",
        event.id,
        &missing,
        by
    );
    for seller in &changed {
        ctx.touch(Topic::User(*seller));
    }
    ctx.touch(Topic::Event(event.id));
    Ok(Changed {
        changed: changed.len(),
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ExportArgs {
    event_id: Id,
    /// The account the money goes out from; missing: the one stored for this bazaar
    payer: Option<AccountArgs>,
    /// Also who was in an earlier file, e.g. when that one was never handed in
    #[serde(default)]
    again: bool,
    /// What the preview showed: the file is made only if it still holds
    payments: usize,
    total: Decimal,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ExportedFile {
    message_id: String,
    xml: String,
    payments: usize,
    total: Decimal,
}

/// The file for the online banking with every open payout by transfer, after the bazaar.
/// Pays nobody and settles nobody; who made it, when and with how many is recorded.
async fn export_transfers(ctx: &mut Ctx, args: ExportArgs) -> AppResult<ExportedFile> {
    let event = require_transfers(ctx, args.event_id.0).await?;
    if !may_export(ctx, event.id).await? {
        return Err(AppError::forbidden("payout.organizerOnly"));
    }
    let user = ctx.require_user()?;
    let now = Utc::now();
    if event.end_date > now {
        return Err(AppError::bad_request("payout.notOver"));
    }
    let payer = match args.payer {
        Some(payer) => {
            let payer = payer.checked()?;
            let details = seal(ctx, event.id, None, &payer).await?;
            sql_exec!(
                ctx.conn(),
                "INSERT INTO payout_payers (event_id, bank_details) VALUES ($1, $2)
                 ON CONFLICT (event_id) DO UPDATE
                   SET bank_details = EXCLUDED.bank_details, updated_at = now()",
                event.id,
                details
            );
            payer
        }
        None => stored_payer(ctx, event.id)
            .await?
            .ok_or_else(|| AppError::bad_request("payout.payer"))?,
    };

    let run = hex::encode(rand::random::<[u8; 4]>()).to_uppercase();
    let message_id = format!("BP{}{run}", now.format("%Y%m%d%H%M%S"));
    let mut sellers = Vec::new();
    let mut payments = Vec::new();
    for payout in load_payouts(ctx, &event).await? {
        if payout.group != Group::Transfer || (payout.pending.is_some() && !args.again) {
            continue;
        }
        let Some(to) = payout.account else { continue };
        let who = payout
            .number
            .map_or_else(|| format!("P{}", payments.len() + 1), |n| format!("NR{n}"));
        let purpose = match payout.number {
            Some(number) => format!("Auszahlung Verkäufer Nr. {number}, {}", event.title),
            None => format!("Auszahlung {}", event.title),
        };
        sellers.push(payout.seller);
        payments.push(Payment {
            reference: format!("BP{run}-{who}"),
            to,
            amount: payout.amount,
            purpose,
        });
    }
    if payments.is_empty() {
        return Err(AppError::bad_request("payout.nothing"));
    }
    let amounts: Vec<Decimal> = payments.iter().map(|payment| payment.amount).collect();
    let file = CreditTransfer {
        message_id,
        created_at: now,
        execution_date: berlin_time::date(now),
        from: payer,
        payments,
    };
    let total = file.total();
    if file.payments.len() != args.payments || total != args.total.cents() {
        return Err(AppError::coded(
            axum::http::StatusCode::CONFLICT,
            "payout.changed",
            &[],
        ));
    }

    // This file takes the place of the earlier ones they were in
    for seller in &sellers {
        close_transfers(ctx.conn(), event.id, *seller, false).await?;
    }
    let export: Uuid = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "INSERT INTO payout_exports (event_id, created_by, message_id, payments, total)
         VALUES ($1, $2, $3, $4, $5) RETURNING id",
        event.id,
        user,
        &file.message_id,
        file.payments.len() as i32,
        total
    );
    sql_exec!(
        ctx.conn(),
        "INSERT INTO payout_export_items (export_id, user_id, amount)
         SELECT $1, seller, amount FROM unnest($2::uuid[], $3::numeric[]) AS p (seller, amount)",
        export,
        &sellers,
        &amounts
    );
    for seller in &sellers {
        ctx.touch(Topic::User(*seller));
    }
    ctx.touch(Topic::Event(event.id));
    Ok(ExportedFile {
        xml: file.to_xml(),
        payments: file.payments.len(),
        message_id: file.message_id,
        total,
    })
}

// --- the files afterwards

/// What became of one payment in a file
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum PaymentState {
    /// Nobody knows yet
    Open,
    /// The bank carried it out and the seller is settled
    Booked,
    /// Not carried out, or another file took its place
    Released,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FilePayment {
    seller_id: Uuid,
    seller_number: Option<i32>,
    name: String,
    amount: Decimal,
    state: PaymentState,
    /// The payout as it is now, where an open payment no longer fits it: it is not booked with
    /// the file, the team looks at the seller first
    payout_now: Option<Decimal>,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FileView {
    #[serde(rename = "_id")]
    id: Uuid,
    #[serde(with = "ms")]
    created_at: DateTime<Utc>,
    /// Missing when the account is gone
    created_by: Option<String>,
    message_id: String,
    total: Decimal,
    /// By seller number
    payments: Vec<FilePayment>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Files {
    /// Newest first
    files: Vec<FileView>,
    /// The viewer may book them
    may_book: bool,
}

/// File, who, how much, what became of it
type PaymentRow = (Uuid, Uuid, Decimal, String);

const PAYMENT_STATE: &str = "CASE WHEN i.booked_at IS NOT NULL THEN 'booked'
     WHEN i.released_at IS NOT NULL THEN 'released' ELSE 'open' END";

/// Id, when, by whom, message id and total
type FileRow = (Uuid, DateTime<Utc>, Option<String>, String, Decimal);

/// Every file made for the bank with everyone in it. Whoever may settle the sellers.
async fn get_files(ctx: &mut Ctx, args: EventArgs) -> AppResult<Files> {
    let event = args.event_id.0;
    require_permission(ctx, event, Permission::Payout).await?;
    let may_book = may_export(ctx, event).await?;
    let sellers: HashMap<Uuid, _> = load_vendors_with_calculations(ctx, event)
        .await?
        .into_iter()
        .map(|vendor| {
            let name = vendor.user.person_name();
            (
                vendor.user.id,
                (vendor.seller_number, name, vendor.payout.cents()),
            )
        })
        .collect();
    let rows: Vec<PaymentRow> = sql_as!(
        fetch_all,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT i.export_id, i.user_id, i.amount, {PAYMENT_STATE}
             FROM payout_export_items i JOIN payout_exports x ON x.id = i.export_id
             WHERE x.event_id = $1"
        )),
        event
    );
    let mut payments: HashMap<Uuid, Vec<FilePayment>> = HashMap::new();
    for (file, seller_id, amount, state) in rows {
        let (seller_number, name, payout) =
            sellers
                .get(&seller_id)
                .cloned()
                .unwrap_or((None, String::new(), amount));
        let state = match state.as_str() {
            "booked" => PaymentState::Booked,
            "released" => PaymentState::Released,
            _ => PaymentState::Open,
        };
        payments.entry(file).or_default().push(FilePayment {
            seller_id,
            seller_number,
            name,
            amount,
            state,
            payout_now: (state == PaymentState::Open && payout != amount).then_some(payout),
        });
    }
    let files: Vec<FileRow> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT x.id, x.created_at, u.name, x.message_id, x.total
         FROM payout_exports x LEFT JOIN users u ON u.id = x.created_by
         WHERE x.event_id = $1 ORDER BY x.created_at DESC, x.id",
        event
    );
    Ok(Files {
        files: files
            .into_iter()
            .map(|(id, created_at, created_by, message_id, total)| {
                let mut payments = payments.remove(&id).unwrap_or_default();
                payments.sort_by(|a, b| {
                    let order = |payment: &FilePayment| payment.seller_number.unwrap_or(i32::MAX);
                    order(a).cmp(&order(b)).then_with(|| a.name.cmp(&b.name))
                });
                FileView {
                    id,
                    created_at,
                    created_by,
                    message_id,
                    total,
                    payments,
                }
            })
            .collect(),
        may_book,
    })
}

/// The event of a file, for whoever may book it, and the payments of it in this state.
async fn require_file(
    ctx: &mut Ctx,
    event: Uuid,
    file: Uuid,
    state: PaymentState,
) -> AppResult<(Event, Vec<(Uuid, Decimal)>)> {
    require_permission(ctx, event, Permission::Payout).await?;
    if !may_export(ctx, event).await? {
        return Err(AppError::forbidden("payout.bookOrganizerOnly"));
    }
    let event = docs::require_event(ctx, event).await?;
    let rows: Vec<PaymentRow> = sql_as!(
        fetch_all,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT i.export_id, i.user_id, i.amount, {PAYMENT_STATE}
             FROM payout_export_items i JOIN payout_exports x ON x.id = i.export_id
             WHERE x.event_id = $1 AND x.id = $2 ORDER BY i.user_id FOR UPDATE OF i"
        )),
        event.id,
        file
    );
    if rows.is_empty() {
        return Err(AppError::not_found("payout.fileGone"));
    }
    let wanted = match state {
        PaymentState::Open => "open",
        PaymentState::Booked => "booked",
        PaymentState::Released => "released",
    };
    Ok((
        event,
        rows.into_iter()
            .filter(|(.., state)| state == wanted)
            .map(|(_, seller, amount, _)| (seller, amount))
            .collect(),
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BookArgs {
    event_id: Id,
    file_id: Id,
    /// Whom the bank did not pay, e.g. because of a wrong IBAN: they stay open and go into
    /// the next file
    #[serde(default)]
    not_transferred: Vec<Id>,
}

#[derive(Serialize)]
struct Booked {
    /// Settled with it
    booked: usize,
    /// Still open because their payout is no longer what the file says
    changed: usize,
}

/// The bank carried the file out: everyone in it is settled by transfer. Their unsold items
/// stay as they are; money on the account says nothing about them.
async fn book_file(ctx: &mut Ctx, args: BookArgs) -> AppResult<Booked> {
    let (event, open) =
        require_file(ctx, args.event_id.0, args.file_id.0, PaymentState::Open).await?;
    let not_transferred: Vec<Uuid> = args.not_transferred.into_iter().map(|id| id.0).collect();
    let mut result = Booked {
        booked: 0,
        changed: 0,
    };
    for (seller, amount) in open {
        if not_transferred.contains(&seller) {
            close_transfers(ctx.conn(), event.id, seller, false).await?;
            ctx.touch(Topic::User(seller));
        } else if event_seller::write_payout(ctx, &event, seller, Settles::Transferred(amount))
            .await?
        {
            event_seller::notify_settled(ctx, &event, seller).await?;
            result.booked += 1;
        } else {
            result.changed += 1;
        }
    }
    ctx.touch(Topic::Event(event.id));
    Ok(result)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct FileArgs {
    event_id: Id,
    file_id: Id,
}

/// The file never went to the bank: everyone in it who is not settled is open again.
async fn discard_file(ctx: &mut Ctx, args: FileArgs) -> AppResult<()> {
    let (event, open) =
        require_file(ctx, args.event_id.0, args.file_id.0, PaymentState::Open).await?;
    for (seller, _) in open {
        close_transfers(ctx.conn(), event.id, seller, false).await?;
        ctx.touch(Topic::User(seller));
    }
    ctx.touch(Topic::Event(event.id));
    Ok(())
}

/// Booked by mistake: the settlements of the file are taken back and it is open again.
async fn reopen_file(ctx: &mut Ctx, args: FileArgs) -> AppResult<()> {
    let (event, booked) =
        require_file(ctx, args.event_id.0, args.file_id.0, PaymentState::Booked).await?;
    for (seller, _) in booked {
        event_seller::unsettle(ctx, &event, seller, false).await?;
    }
    ctx.touch(Topic::Event(event.id));
    Ok(())
}
