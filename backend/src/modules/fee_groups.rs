//! Fee groups (#302): sellers with own fees instead of the bazaar's, e.g. club members or
//! helpers. A seller is in at most one group at a time; who would be in several gets the
//! cheapest. Self-declared groups are checked by the team at the intake: until then no
//! item of the seller can be accepted, so nobody is settled with a group nobody checked.

use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};

use chrono::{DateTime, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use serde_with::skip_serializing_none;
use sqlx::PgConnection;
use uuid::Uuid;

use super::docs::{self, Event};
use super::event_roles::{self, Permission, Role, require_permission};
use super::features::{FeeGroup, FeeGroupAssignment, IntakeFeeMode};
use super::sales::{self, ACCEPTED_STATUSES};
use crate::error::{AppError, AppResult};
use crate::money::Cents;
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::{Id, ms_opt};

pub fn register(registry: &mut Registry) {
    register!(registry, Query "feeGroups.getMyFeeGroup" => get_my_fee_group);
    register!(registry, Mutation "feeGroups.chooseFeeGroup" => choose_fee_group);
    register!(registry, Mutation "feeGroups.confirmFeeGroup" => confirm_fee_group);
    register!(registry, Mutation "feeGroups.removeFeeGroup" => remove_fee_group);
    register!(registry, Mutation "feeGroups.assignFeeGroup" => assign_fee_group);
    register!(registry, Query "feeGroups.previewAssignment" => preview_assignment);
    register!(registry, Mutation "feeGroups.assignFeeGroupToSellers" => assign_fee_group_to_sellers);
}

/// The fees one seller pays at the bazaar: the bazaar's or those of their group.
#[derive(Debug, Clone, PartialEq)]
pub struct SellerFees {
    /// The group whose fees apply; none: the bazaar's
    pub group: Option<FeeGroup>,
    /// Percent of each sale
    pub commission: Decimal,
    /// Least commission in € per sold item (#362)
    pub min_commission: Option<Decimal>,
    /// € per item, see `intake_fee_mode`
    pub intake_fee: Option<Decimal>,
    /// The bazaar's, also for groups: one way to charge the fee per bazaar
    pub intake_fee_mode: IntakeFeeMode,
    /// All fees of the seller together at most
    pub max_fees_per_seller: Option<Decimal>,
    pub max_items_per_seller: Option<u32>,
}

impl SellerFees {
    /// The bazaar's own fees
    pub fn of_event(event: &Event) -> Self {
        let features = event.resolved_features();
        Self {
            group: None,
            commission: event.commission,
            min_commission: features.min_commission,
            intake_fee: features.intake_fee.filter(|fee| *fee > Decimal::ZERO),
            intake_fee_mode: features.intake_fee_mode,
            max_fees_per_seller: features.max_fees_per_seller,
            max_items_per_seller: features.max_items_per_seller,
        }
    }

    /// The fees of a group: cap and item limit fall back to the bazaar's
    pub fn of_group(event: &Event, group: &FeeGroup) -> Self {
        let base = Self::of_event(event);
        Self {
            group: Some(group.clone()),
            commission: group.commission,
            min_commission: group.min_commission,
            intake_fee: group.intake_fee.filter(|fee| *fee > Decimal::ZERO),
            intake_fee_mode: base.intake_fee_mode,
            max_fees_per_seller: group.max_fees_per_seller.or(base.max_fees_per_seller),
            max_items_per_seller: group.max_items_per_seller.or(base.max_items_per_seller),
        }
    }

    /// The commission of a sale at `total`, in cents: the percentage, at least
    /// `min_commission`, never more than the price. The app computes the same
    /// (commissionOf, src/lib/checkout.ts).
    pub fn commission_of(&self, total: Decimal) -> Option<Decimal> {
        let percentage = self.percentage_of(total)?;
        Some(match self.min_commission {
            Some(least) => percentage.max(least.min(total)),
            None => percentage,
        })
    }

    /// Whether the least commission decides the commission of a sale at `total`
    pub fn min_commission_applies(&self, total: Decimal) -> bool {
        self.percentage_of(total)
            .zip(self.commission_of(total))
            .is_some_and(|(percentage, commission)| commission > percentage)
    }

    fn percentage_of(&self, total: Decimal) -> Option<Decimal> {
        total
            .checked_mul(self.commission)
            .map(|c| (c / Decimal::ONE_HUNDRED).cents())
    }
}

/// Which of two fee sets is cheaper for the seller: the lower commission, then the lower
/// least commission, then the lower intake fee, then the lower cap. The app sorts the same (compareFees in feeGroups.ts).
/// Deliberately not by the expected total: that would need the seller's items and could
/// switch the group with every sale. The editor tells organizers that commission decides.
fn compare(a: &SellerFees, b: &SellerFees) -> Ordering {
    let key = |f: &SellerFees| {
        (
            f.commission,
            f.min_commission.unwrap_or_default(),
            f.intake_fee.unwrap_or_default(),
            f.max_fees_per_seller.unwrap_or(Decimal::MAX),
        )
    };
    key(a).cmp(&key(b))
}

/// The fees of a seller in the stored group `stored` (if it still exists) and, as helper,
/// in every helper group: the cheapest of them; the bazaar's without any. A group never
/// costs more than the bazaar: once the bazaar's fees are lowered below a group's, its
/// members pay the bazaar's, keeping the group's item limit if that is higher.
pub fn fees_for(event: &Event, stored: Option<&str>, helper: bool) -> SellerFees {
    with_bonuses(event, stored, helper, &[])
}

fn with_bonuses(
    event: &Event,
    stored: Option<&str>,
    helper: bool,
    bonuses: &[String],
) -> SellerFees {
    let groups = event.resolved_features().fee_groups;
    let bazaar = SellerFees::of_event(event);
    let Some(cheapest) = groups
        .iter()
        .filter(|group| {
            Some(group.id.as_str()) == stored
                || bonuses.contains(&group.id)
                || (helper && group.assignment == FeeGroupAssignment::Helpers)
        })
        .map(|group| SellerFees::of_group(event, group))
        .min_by(compare)
    else {
        return bazaar;
    };
    if compare(&bazaar, &cheapest) != Ordering::Less {
        return cheapest;
    }
    // None: no limit
    let max_items_per_seller = match (bazaar.max_items_per_seller, cheapest.max_items_per_seller) {
        (Some(a), Some(b)) => Some(a.max(b)),
        _ => None,
    };
    SellerFees {
        max_items_per_seller,
        ..bazaar
    }
}

/// What the event needs to know of a seller for their group.
#[derive(Debug, Clone, Default)]
pub struct Membership {
    pub bonuses: Vec<String>,
    pub stored: Option<String>,
    pub decided_at: Option<DateTime<Utc>>,
    pub helper: bool,
}

impl Membership {
    fn from_row(row: Option<&docs::EventSeller>, helper: bool) -> Self {
        Self {
            bonuses: row.map(|r| r.bonuses.clone()).unwrap_or_default(),
            stored: row.and_then(|row| row.fee_group_id.clone()),
            decided_at: row.and_then(|row| row.fee_group_decided_at),
            helper,
        }
    }

    /// The fees as the seller claims them, counting a self-declared group nobody checked yet
    pub fn claimed(&self, event: &Event) -> SellerFees {
        with_bonuses(event, self.stored.as_deref(), self.helper, &self.bonuses)
    }

    /// A self-declared group the team has not checked yet, and it would be the one that
    /// applies
    pub fn pending(&self, event: &Event) -> Option<FeeGroup> {
        self.claimed(event).group.filter(|group| {
            self.decided_at.is_none()
                && group.assignment == FeeGroupAssignment::SelfDeclared
                && self.stored.as_deref() == Some(group.id.as_str())
        })
    }

    /// The fees that apply: an unchecked self-declaration does not count until the team
    /// confirms it, so nobody is booked, limited or settled by a group nobody checked. That
    /// matters for a helper who chose a group and loses the role after items were accepted.
    pub fn fees(&self, event: &Event) -> SellerFees {
        if self.pending(event).is_some() {
            with_bonuses(event, None, self.helper, &self.bonuses)
        } else {
            self.claimed(event)
        }
    }
}

async fn is_helper(conn: &mut PgConnection, event: Uuid, seller: Uuid) -> sqlx::Result<bool> {
    event_roles::is_appointed(conn, event, seller).await
}

/// The group of one seller.
pub async fn membership(
    conn: &mut PgConnection,
    event: &Event,
    seller: Uuid,
) -> sqlx::Result<Membership> {
    if event.resolved_features().fee_groups.is_empty() {
        return Ok(Membership::default());
    }
    let row = docs::event_seller(&mut *conn, event.id, seller).await?;
    let helper = is_helper(conn, event.id, seller).await?;
    Ok(Membership::from_row(row.as_ref(), helper))
}

/// The fees one seller pays at the event.
pub async fn seller_fees(
    conn: &mut PgConnection,
    event: &Event,
    seller: Uuid,
) -> sqlx::Result<SellerFees> {
    if event.resolved_features().fee_groups.is_empty() {
        return Ok(SellerFees::of_event(event));
    }
    Ok(membership(conn, event, seller).await?.fees(event))
}

/// Seller, stored group, when the team decided on it, helper
type FeeBookRow = (
    Uuid,
    Option<String>,
    Option<DateTime<Utc>>,
    bool,
    Vec<String>,
);

/// The fees of every seller of the event, for the cash desk and the lists. Sellers without
/// a group pay the bazaar's.
pub struct FeeBook {
    default: SellerFees,
    by_seller: HashMap<Uuid, SellerFees>,
}

impl FeeBook {
    pub async fn load(conn: &mut PgConnection, event: &Event) -> sqlx::Result<Self> {
        let default = SellerFees::of_event(event);
        let mut by_seller = HashMap::new();
        if !event.resolved_features().fee_groups.is_empty() {
            let rows: Vec<FeeBookRow> = sql_as!(
                fetch_all,
                conn,
                "SELECT u.user_id, s.fee_group_id, s.fee_group_decided_at, bool_or(u.helper),
                   COALESCE(b.groups, '{}') FROM (
                   SELECT user_id, false AS helper FROM event_sellers
                   WHERE event_id = $1
                   UNION ALL SELECT user_id, true FROM event_roles
                   WHERE event_id = $1 AND role = 'coorganizer' AND appointed
                 ) u
                 LEFT JOIN event_sellers s ON s.event_id = $1 AND s.user_id = u.user_id
                 LEFT JOIN volunteer_bonuses b ON b.event_id=$1 AND b.user_id=u.user_id
                 GROUP BY b.groups,u.user_id, s.fee_group_id, s.fee_group_decided_at",
                event.id
            );
            for (seller, stored, decided_at, helper, bonuses) in rows {
                let member = Membership {
                    bonuses,
                    stored,
                    decided_at,
                    helper,
                };
                by_seller.insert(seller, member.fees(event));
            }
        }
        Ok(Self { default, by_seller })
    }

    pub fn get(&self, seller: Uuid) -> &SellerFees {
        self.by_seller.get(&seller).unwrap_or(&self.default)
    }
}

/// Refuses the intake of a seller whose self-declared group the team has not checked:
/// confirming or taking it away comes first.
pub async fn assert_group_decided(
    conn: &mut PgConnection,
    event: &Event,
    seller: Uuid,
) -> AppResult<()> {
    let member = membership(conn, event, seller).await?;
    if let Some(group) = member.pending(event) {
        return Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "feeGroup.unconfirmed",
            &[("group", &group.label)],
        ));
    }
    Ok(())
}

/// Books the seller's sales of the event anew with the fees that apply now, after their
/// group changed. Sales through the desk: commission of the price, the rest is paid out.
/// Direct sales: the desk took what it took, so what the seller paid too much comes back
/// with the payout and what is missing is owed (a negative payout of that sale); the cap
/// applies in booking order. Not for paid-out sellers: the settlement is final.
pub async fn reprice_seller_sales(
    conn: &mut PgConnection,
    event: &Event,
    seller: Uuid,
) -> sqlx::Result<()> {
    let fees = seller_fees(&mut *conn, event, seller).await?;
    let rows: Vec<(Uuid, Decimal, Decimal, Decimal, bool, bool)> = sql_as!(
        fetch_all,
        &mut *conn,
        "SELECT id, total_amount, commission_amount, payout_amount, direct_sale,
           min_commission_applied FROM purchases
         WHERE event_id = $1 AND seller_id = $2 ORDER BY created_at, id",
        event.id,
        seller
    );
    let mut paid_directly = Decimal::ZERO;
    for (id, total, commission, payout, direct, least_applied) in rows {
        let least_applies = fees.min_commission_applies(total);
        let full = fees.commission_of(total).unwrap_or(commission);
        let (due, rest) = if direct {
            let due = sales::capped_commission(full, paid_directly, fees.max_fees_per_seller);
            paid_directly += due;
            // What the desk took stays: commission + payout
            (due, commission + payout - due)
        } else {
            (full, total - full)
        };
        if due != commission || least_applies != least_applied {
            sql_exec!(
                &mut *conn,
                "UPDATE purchases SET commission_amount = $2, payout_amount = $3,
                   min_commission_applied = $4 WHERE id = $1",
                id,
                due,
                rest,
                least_applies
            );
        }
    }
    Ok(())
}

/// After a helper role came or went: the seller's group may be another now.
pub async fn after_role_change(ctx: &mut Ctx, event: Uuid, seller: Uuid) -> AppResult<()> {
    let Some(event) = docs::event(ctx.conn(), event).await? else {
        return Ok(());
    };
    let helper_groups = event
        .resolved_features()
        .fee_groups
        .iter()
        .any(|group| group.assignment == FeeGroupAssignment::Helpers);
    let paid = docs::event_seller(ctx.conn(), event.id, seller)
        .await?
        .is_some_and(|row| row.payout_received);
    if helper_groups && !paid {
        sales::lock_seller_fees(ctx.conn(), event.id, seller).await?;
        reprice_seller_sales(ctx.conn(), &event, seller).await?;
    }
    Ok(())
}

/// Whether the team took in an item of the seller already: then the seller can no longer
/// change their group themselves.
async fn has_accepted_items(
    conn: &mut PgConnection,
    event: Uuid,
    seller: Uuid,
) -> sqlx::Result<bool> {
    sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT EXISTS (SELECT 1 FROM event_products ep JOIN products p ON p.id = ep.product_id
         WHERE ep.event_id = $1 AND p.vendor_id = $2 AND ep.status IN {ACCEPTED_STATUSES})"
    )))
    .bind(event)
    .bind(seller)
    .fetch_one(conn)
    .await
}

/// A group sellers may choose themselves; `None` (no group) is always fine.
pub fn check_choice(event: &Event, group: Option<&str>) -> AppResult<()> {
    let Some(group) = group else {
        return Ok(());
    };
    let choosable = event
        .resolved_features()
        .fee_groups
        .iter()
        .any(|g| g.id == group && g.assignment == FeeGroupAssignment::SelfDeclared);
    if !choosable {
        return Err(AppError::bad_request("feeGroup.unknown"));
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventArgs {
    event_id: Id,
}

/// The seller's group as they see it.
#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MyFeeGroup {
    /// The group the seller chose or was put in
    chosen: Option<String>,
    /// The group whose fees apply: the chosen one or, as helper, a helper group
    applied: Option<String>,
    /// The chosen group is still to be checked at the intake
    pending: bool,
    /// The team decided on the group: confirmed, put in or taken away
    #[serde(with = "ms_opt")]
    decided_at: Option<DateTime<Utc>>,
    /// The seller can no longer change it (first item accepted, or the team decided)
    locked: bool,
}

async fn get_my_fee_group(ctx: &mut Ctx, args: EventArgs) -> AppResult<Option<MyFeeGroup>> {
    let Some(user) = ctx.user else {
        return Ok(None);
    };
    let event_id = args.event_id.0;
    ctx.read(Topic::Event(event_id));
    ctx.read(Topic::User(user));
    let Some(event) = docs::event(ctx.conn(), event_id).await? else {
        return Ok(None);
    };
    if event.resolved_features().fee_groups.is_empty()
        || !event_roles::has_role(ctx.conn(), event_id, user, Role::Seller).await?
    {
        return Ok(None);
    }
    let member = membership(ctx.conn(), &event, user).await?;
    let pending = member.pending(&event).is_some();
    let locked = member.decided_at.is_some()
        || has_accepted_items(ctx.conn(), event_id, user).await?
        || event.end_date < Utc::now();
    Ok(Some(MyFeeGroup {
        // A pending group shows as applied, marked as still to be checked
        applied: member.claimed(&event).group.map(|group| group.id),
        chosen: member.stored,
        pending,
        decided_at: member.decided_at,
        locked,
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ChooseArgs {
    event_id: Id,
    /// None: no group
    group_id: Option<String>,
}

/// The seller chooses a self-declared group, or none, until the first item is accepted.
async fn choose_fee_group(ctx: &mut Ctx, args: ChooseArgs) -> AppResult<()> {
    let user = ctx.require_user()?;
    let event = docs::require_event(ctx, args.event_id.0).await?;
    if !event_roles::has_role(ctx.conn(), event.id, user, Role::Seller).await? {
        return Err(AppError::bad_request("seller.notParticipant"));
    }
    if event.end_date < Utc::now() {
        return Err(AppError::bad_request("join.past"));
    }
    check_choice(&event, args.group_id.as_deref())?;
    let row = docs::event_seller(ctx.conn(), event.id, user).await?;
    if row
        .as_ref()
        .is_some_and(|row| row.fee_group_decided_at.is_some())
    {
        return Err(AppError::bad_request("feeGroup.decided"));
    }
    if has_accepted_items(ctx.conn(), event.id, user).await? {
        return Err(AppError::bad_request("feeGroup.locked"));
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE event_sellers SET fee_group_id = $3 WHERE event_id = $1 AND user_id = $2",
        event.id,
        user,
        args.group_id
    );
    ctx.touch(Topic::Event(event.id));
    ctx.touch(Topic::User(user));
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SellerArgs {
    event_id: Id,
    seller_id: Id,
}

/// Stores the team's decision on the seller's group and books their sales anew.
async fn decide(
    ctx: &mut Ctx,
    event: &Event,
    seller: Uuid,
    by: Uuid,
    group: Option<Option<String>>,
) -> AppResult<()> {
    let row = docs::event_seller(ctx.conn(), event.id, seller).await?;
    match locked(row.as_ref()) {
        Some(Skip::PaidOut) => return Err(AppError::bad_request("seller.paidOutUndoFirst")),
        Some(_) => return Err(AppError::bad_request("seller.notSeller")),
        None => {}
    }
    store_decision(ctx, event, &[seller], by, group).await
}

/// Why nobody can decide on the seller's group: no seller of the event, or settled.
fn locked(row: Option<&docs::EventSeller>) -> Option<Skip> {
    match row {
        None => Some(Skip::NotSeller),
        Some(row) if row.payout_received => Some(Skip::PaidOut),
        Some(_) => None,
    }
}

/// Stores the decision for sellers who are not `locked`. Only those with sales are booked
/// anew, one by one.
async fn store_decision(
    ctx: &mut Ctx,
    event: &Event,
    sellers: &[Uuid],
    by: Uuid,
    group: Option<Option<String>>,
) -> AppResult<()> {
    let mut sellers = sellers.to_vec();
    // Always in the same order, so two of these do not wait for each other
    sellers.sort_unstable();
    let with_sales: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT DISTINCT seller_id FROM purchases
         WHERE event_id = $1 AND seller_id = ANY($2) ORDER BY seller_id",
        event.id,
        &sellers
    );
    sales::lock_fees_of_sellers(ctx.conn(), event.id, &sellers).await?;
    sql_exec!(
        ctx.conn(),
        "UPDATE event_sellers SET fee_group_id = CASE WHEN $3 THEN $4 ELSE fee_group_id END,
           fee_group_decided_at = now(), fee_group_decided_by = $5
         WHERE event_id = $1 AND user_id = ANY($2)",
        event.id,
        &sellers,
        group.is_some(),
        group.flatten(),
        by
    );
    for seller in with_sales {
        reprice_seller_sales(ctx.conn(), event, seller).await?;
    }
    ctx.touch(Topic::Event(event.id));
    for seller in sellers {
        ctx.touch(Topic::User(seller));
    }
    Ok(())
}

/// Who may confirm or take away the seller's group: helpers with the intake right only a
/// self-declared group still to be checked, anything else changes money the organizer set,
/// so organizers only. Returns who decides and the stored group; none stored is refused.
async fn require_decider(ctx: &mut Ctx, event: &Event, seller: Uuid) -> AppResult<Uuid> {
    let by = require_permission(ctx, event.id, Permission::Intake).await?;
    let row = docs::event_seller(ctx.conn(), event.id, seller).await?;
    let Some(stored) = row.as_ref().and_then(|row| row.fee_group_id.clone()) else {
        // Nothing to confirm or take away, e.g. from a screen not up to date
        return Err(AppError::bad_request("feeGroup.none"));
    };
    let unchecked = row
        .as_ref()
        .is_some_and(|row| row.fee_group_decided_at.is_none())
        && event
            .resolved_features()
            .fee_groups
            .iter()
            .any(|g| g.id == stored && g.assignment == FeeGroupAssignment::SelfDeclared);
    if !unchecked
        && !event_roles::has_role_or_admin(ctx.conn(), event.id, by, Role::Organizer).await?
    {
        return Err(AppError::forbidden("feeGroup.decidedOrganizerOnly"));
    }
    Ok(by)
}

/// The team saw the proof (e.g. the member card) at the intake. Helpers with the intake
/// right may do it while the group is still to be checked.
async fn confirm_fee_group(ctx: &mut Ctx, args: SellerArgs) -> AppResult<()> {
    let event = docs::require_event(ctx, args.event_id.0).await?;
    let seller = args.seller_id.0;
    let by = require_decider(ctx, &event, seller).await?;
    let stored = docs::event_seller(ctx.conn(), event.id, seller)
        .await?
        .and_then(|row| row.fee_group_id);
    let exists = event
        .resolved_features()
        .fee_groups
        .iter()
        .any(|group| Some(&group.id) == stored.as_ref());
    if !exists {
        return Err(AppError::bad_request("feeGroup.none"));
    }
    decide(ctx, &event, seller, by, None).await
}

/// The proof is missing: the seller pays the bazaar's fees (or a helper group's).
async fn remove_fee_group(ctx: &mut Ctx, args: SellerArgs) -> AppResult<()> {
    let event = docs::require_event(ctx, args.event_id.0).await?;
    let seller = args.seller_id.0;
    let by = require_decider(ctx, &event, seller).await?;
    decide(ctx, &event, seller, by, Some(None)).await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AssignArgs {
    event_id: Id,
    seller_id: Id,
    /// None: no group
    group_id: Option<String>,
}

/// Who hands out groups by hand: it changes money, so organizers only. Also checks the group.
async fn require_assigner(
    ctx: &mut Ctx,
    event_id: Uuid,
    group: Option<&str>,
) -> AppResult<(Uuid, Event)> {
    let by = ctx.require_user()?;
    if !event_roles::has_role_or_admin(ctx.conn(), event_id, by, Role::Organizer).await? {
        return Err(AppError::forbidden("feeGroup.organizerOnly"));
    }
    let event = docs::require_event(ctx, event_id).await?;
    if let Some(group) = group
        && !event
            .resolved_features()
            .fee_groups
            .iter()
            // Shifts are earned, not assigned
            .any(|g| g.id == group && g.assignment != FeeGroupAssignment::Shifts)
    {
        return Err(AppError::bad_request("feeGroup.unknown"));
    }
    Ok((by, event))
}

/// The organizer puts a seller in a group by hand, e.g. a helper without rights in the
/// helper group.
async fn assign_fee_group(ctx: &mut Ctx, args: AssignArgs) -> AppResult<()> {
    let (by, event) = require_assigner(ctx, args.event_id.0, args.group_id.as_deref()).await?;
    decide(ctx, &event, args.seller_id.0, by, Some(args.group_id)).await
}

/// Most sellers in one assignment; more than any bazaar has, and the ids fit in a query
const MAX_ASSIGNED: usize = 1000;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AssignManyArgs {
    event_id: Id,
    seller_ids: Vec<Id>,
    /// None: no group
    group_id: Option<String>,
}

/// Why an assignment leaves a seller as they are
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Skip {
    /// Settled: the fees are final
    PaidOut,
    /// Not a seller of the event (any more)
    NotSeller,
    /// In the group already, or without one
    Unchanged,
    /// Says to belong to this very group, and nobody has seen the proof yet: that is
    /// checked in person, one by one
    ProofPending,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Assigned {
    seller_id: Uuid,
    /// Another group stays in effect, by the helper role or by shifts: it is cheaper
    applies: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Skipped {
    seller_id: Uuid,
    reason: Skip,
}

/// What an assignment changes and whom it leaves out, in the order asked for
#[derive(Serialize)]
struct Assignment {
    changed: Vec<Assigned>,
    skipped: Vec<Skipped>,
}

/// Decides for each seller whether the group is assigned, with the checks of the single
/// assignment (`locked`). Shared by the preview and the assignment itself.
async fn plan_assignment(
    ctx: &mut Ctx,
    event: &Event,
    sellers: &[Id],
    group: Option<&str>,
) -> AppResult<Assignment> {
    if sellers.len() > MAX_ASSIGNED {
        return Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "feeGroup.tooMany",
            &[("max", &MAX_ASSIGNED.to_string())],
        ));
    }
    let mut rows = docs::event_sellers(ctx.conn(), event.id).await?;
    let helpers: HashSet<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT user_id FROM event_roles
         WHERE event_id = $1 AND role = 'coorganizer' AND appointed",
        event.id
    )
    .into_iter()
    .collect();
    let groups = event.resolved_features().fee_groups;
    let mut plan = Assignment {
        changed: Vec::new(),
        skipped: Vec::new(),
    };
    let mut seen = HashSet::new();
    for seller in sellers.iter().map(|id| id.0).filter(|id| seen.insert(*id)) {
        let row = rows.remove(&seller);
        let helper = helpers.contains(&seller);
        // A group gone from the settings counts as none
        let stored = row
            .as_ref()
            .and_then(|row| row.fee_group_id.as_deref())
            .filter(|stored| groups.iter().any(|g| g.id == *stored));
        let reason = locked(row.as_ref()).or_else(|| {
            let waits = row
                .as_ref()
                .is_some_and(|row| row.fee_group_decided_at.is_none())
                && groups.iter().any(|g| {
                    Some(g.id.as_str()) == stored
                        && g.assignment == FeeGroupAssignment::SelfDeclared
                });
            match (stored == group, waits) {
                (true, true) => Some(Skip::ProofPending),
                (true, false) => Some(Skip::Unchanged),
                (false, _) => None,
            }
        });
        if let Some(reason) = reason {
            plan.skipped.push(Skipped {
                seller_id: seller,
                reason,
            });
            continue;
        }
        let after = Membership {
            stored: group.map(str::to_owned),
            decided_at: Some(Utc::now()),
            ..Membership::from_row(row.as_ref(), helper)
        };
        plan.changed.push(Assigned {
            seller_id: seller,
            applies: after
                .fees(event)
                .group
                .filter(|applied| Some(applied.id.as_str()) != group)
                .map(|applied| applied.label),
        });
    }
    Ok(plan)
}

/// What `assign_fee_group_to_sellers` would do now; changes nothing.
async fn preview_assignment(ctx: &mut Ctx, args: AssignManyArgs) -> AppResult<Assignment> {
    ctx.read(Topic::Event(args.event_id.0));
    let (_, event) = require_assigner(ctx, args.event_id.0, args.group_id.as_deref()).await?;
    plan_assignment(ctx, &event, &args.seller_ids, args.group_id.as_deref()).await
}

/// Puts several sellers in a group at once, or takes them out (#443). Whoever cannot be
/// changed is left out and named with the reason; the others are changed.
async fn assign_fee_group_to_sellers(ctx: &mut Ctx, args: AssignManyArgs) -> AppResult<Assignment> {
    let (by, event) = require_assigner(ctx, args.event_id.0, args.group_id.as_deref()).await?;
    let plan = plan_assignment(ctx, &event, &args.seller_ids, args.group_id.as_deref()).await?;
    let sellers: Vec<Uuid> = plan.changed.iter().map(|seller| seller.seller_id).collect();
    if !sellers.is_empty() {
        store_decision(ctx, &event, &sellers, by, Some(args.group_id)).await?;
    }
    Ok(plan)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn event(features: serde_json::Value) -> Event {
        let mut event: Event = crate::modules::features::tests_event(features);
        event.commission = Decimal::new(10, 0);
        event
    }

    fn groups() -> serde_json::Value {
        json!({
            "intakeFee": 1.0,
            "maxFeesPerSeller": 20.0,
            "maxItemsPerSeller": 20,
            "feeGroups": [
                { "id": "members", "label": "Mitglieder", "commission": 5,
                  "assignment": "selfDeclared", "proofHint": "Ausweis zeigen" },
                { "id": "helpers", "label": "Helfer", "commission": 0, "intakeFee": 0.5,
                  "maxItemsPerSeller": 40, "assignment": "helpers" }
            ]
        })
    }

    #[test]
    fn sellers_without_a_group_pay_the_bazaars_fees() {
        let event = event(groups());
        let fees = fees_for(&event, None, false);
        assert_eq!(fees.group, None);
        assert_eq!(fees.commission, Decimal::new(10, 0));
        assert_eq!(fees.intake_fee, Some(Decimal::new(100, 2)));
        // A group that is gone counts as none
        assert_eq!(fees_for(&event, Some("gone"), false).group, None);
    }

    #[test]
    fn a_group_has_its_own_fees_and_falls_back_to_the_bazaars_cap_and_limit() {
        let event = event(groups());
        let members = fees_for(&event, Some("members"), false);
        assert_eq!(members.commission, Decimal::new(5, 0));
        // No intake fee in the group: none
        assert_eq!(members.intake_fee, None);
        assert_eq!(members.max_fees_per_seller, Some(Decimal::new(2000, 2)));
        assert_eq!(members.max_items_per_seller, Some(20));
        let helpers = fees_for(&event, None, true);
        assert_eq!(helpers.group.map(|g| g.id), Some("helpers".to_owned()));
        assert_eq!(helpers.max_items_per_seller, Some(40));
    }

    #[test]
    fn who_is_in_two_groups_gets_the_cheapest() {
        let event = event(groups());
        let fees = fees_for(&event, Some("members"), true);
        assert_eq!(fees.group.map(|g| g.id), Some("helpers".to_owned()));
    }

    #[test]
    fn a_group_never_costs_more_than_the_bazaar() {
        // The bazaar was lowered below the helper group: helpers pay the bazaar's fees
        let mut event = event(groups());
        event.commission = Decimal::ZERO;
        let mut features = event.features.clone().unwrap();
        features["intakeFee"] = json!(0.25);
        event.features = Some(features);
        let helpers = fees_for(&event, None, true);
        assert_eq!(helpers.group, None);
        assert_eq!(helpers.commission, Decimal::ZERO);
        assert_eq!(helpers.intake_fee, Some(Decimal::new(25, 2)));
        // ... and keep the group's higher item limit
        assert_eq!(helpers.max_items_per_seller, Some(40));
        // Members too
        assert_eq!(
            fees_for(&event, Some("members"), false).commission,
            Decimal::ZERO
        );
        // A self-declaration costing more than the bazaar is nothing to check
        let member = Membership {
            bonuses: vec![],
            stored: Some("members".to_owned()),
            decided_at: None,
            helper: false,
        };
        assert!(member.pending(&event).is_none());
    }

    #[test]
    fn only_an_unchecked_self_declaration_is_pending() {
        let event = event(groups());
        let mut member = Membership {
            bonuses: vec![],
            stored: Some("members".to_owned()),
            decided_at: None,
            helper: false,
        };
        assert!(member.pending(&event).is_some());
        // Until checked the bazaar's fees and item limit apply
        assert_eq!(member.fees(&event), SellerFees::of_event(&event));
        assert_eq!(member.claimed(&event).commission, Decimal::new(5, 0));
        // As helper the helper group applies, nothing to check
        member.helper = true;
        assert!(member.pending(&event).is_none());
        assert_eq!(
            member.fees(&event).group.map(|g| g.id),
            Some("helpers".to_owned())
        );
        member.helper = false;
        member.decided_at = Some(Utc::now());
        assert!(member.pending(&event).is_none());
        assert_eq!(member.fees(&event).commission, Decimal::new(5, 0));
    }

    #[test]
    fn at_least_the_least_commission_but_never_more_than_the_price() {
        let cents = |cents: i64| Decimal::new(cents, 2);
        let event = event(json!({
            "minCommission": 0.5,
            "feeGroups": [
                { "id": "members", "label": "Mitglieder", "commission": 10, "minCommission": 0.2,
                  "assignment": "manual" },
                { "id": "helpers", "label": "Helfer", "commission": 0, "assignment": "helpers" }
            ]
        }));
        let fees = fees_for(&event, None, false);
        // 10 %, at least 0.50 €: the same cases as in src/lib/checkout.test.ts
        for (price, commission, least) in [
            (0, 0, false),
            (30, 30, true),
            (100, 50, true),
            (500, 50, false),
            (510, 51, false),
            (2000, 200, false),
        ] {
            assert_eq!(
                fees.commission_of(cents(price)),
                Some(cents(commission)),
                "{price}"
            );
            assert_eq!(fees.min_commission_applies(cents(price)), least, "{price}");
        }
        // Same percentage: the lower least commission is cheaper
        let members = fees_for(&event, Some("members"), false);
        assert_eq!(
            members.group.as_ref().map(|g| g.id.as_str()),
            Some("members")
        );
        assert_eq!(members.commission_of(cents(100)), Some(cents(20)));
        // A group without one does not take over the bazaar's: helpers pay nothing
        let helpers = fees_for(&event, None, true);
        assert_eq!(helpers.commission_of(cents(100)), Some(cents(0)));
    }

    #[test]
    fn commission_in_cents() {
        let event = event(groups());
        let fees = fees_for(&event, Some("members"), false);
        assert_eq!(
            fees.commission_of(Decimal::new(1999, 2)),
            Some(Decimal::new(100, 2))
        );
    }
}
