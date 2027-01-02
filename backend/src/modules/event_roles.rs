//! Roles in an event: organizer, co-organizer (helper), seller.
//! Platform administrators count as organizer of every event.

use std::collections::{HashMap, HashSet};

use chrono::{DateTime, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use serde_with::skip_serializing_none;
use sqlx::PgConnection;
use uuid::Uuid;

use super::access::is_platform_admin;
use super::docs::{self, User};
use super::event_exclusions::{Exclusion, exclusions_of_event};
use super::features::label_mark;
use super::fee_groups::{self, Membership};
use super::fee_payments;
use super::labels::seller_sort_codes;
use super::payouts::{self, PendingTransfer};
use super::sales::{self, IntakeFee};
use super::seller_records::{keeps_seller_record, with_snapshot};
use crate::error::{AppError, AppResult};
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::{Id, ms_opt};

pub fn register(registry: &mut Registry) {
    register!(registry, Query "eventRoles.getVendorsForEvent" => get_vendors_for_event);
    register!(registry, Query "eventRoles.getMyRolesForEvent" => get_my_roles_for_event);
    register!(registry, Query "eventRoles.getMyRolesForEvents" => get_my_roles_for_events);
    register!(registry, Query "eventRoles.getMyPermissionsForEvent" => get_my_permissions_for_event);
    register!(registry, Mutation "eventRoles.addCoOrganizerForEvent" => add_co_organizer_for_event);
    register!(registry, Mutation "eventRoles.removeCoOrganizerForEvent" => remove_co_organizer_for_event);
    register!(registry, Mutation "eventRoles.setHelperPermissions" => set_helper_permissions);
    register!(registry, Mutation "eventRoles.transferOrganizer" => transfer_organizer);
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    Organizer,
    Coorganizer,
    Seller,
}

impl Role {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Organizer => "organizer",
            Self::Coorganizer => "coorganizer",
            Self::Seller => "seller",
        }
    }
}

/// The organizer roles, which administrators have in every event
pub const TEAM: [Role; 2] = [Role::Organizer, Role::Coorganizer];

/// What a helper may do at the bazaar; the organizer chooses per helper (#47). Organizers
/// and administrators may always do everything, helpers without a choice too.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Permission {
    /// Intake: accept items, walk-in sellers and their items
    Intake,
    /// Cash desk: sell, undo sales, settle offline sales
    Sale,
    /// Give items back to their sellers
    Return,
    /// Settle sellers and pay them out
    Payout,
    /// See the cash summary (Kassensturz)
    CashSummary,
    /// See the sellers' contact details, addresses and revenue (`SellerView`)
    SellerData,
}

impl Permission {
    pub const ALL: [Permission; 6] = [
        Self::Intake,
        Self::Sale,
        Self::Return,
        Self::Payout,
        Self::CashSummary,
        Self::SellerData,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Intake => "intake",
            Self::Sale => "sale",
            Self::Return => "return",
            Self::Payout => "payout",
            Self::CashSummary => "cashSummary",
            Self::SellerData => "sellerData",
        }
    }

    fn parse(value: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|p| p.as_str() == value)
    }

    /// The error when the helper lacks it
    fn missing(self) -> AppError {
        AppError::forbidden(match self {
            Self::Intake => "helper.intake",
            Self::Sale => "helper.sale",
            Self::Return => "helper.return",
            Self::Payout => "helper.payout",
            Self::CashSummary => "helper.cashSummary",
            Self::SellerData => "helper.sellerData",
        })
    }
}

/// The stored choice as permissions: none stored means all. Unknown names are left out.
fn permissions_of(stored: Option<Vec<String>>) -> Vec<Permission> {
    match stored {
        None => Permission::ALL.to_vec(),
        Some(names) => Permission::ALL
            .into_iter()
            .filter(|p| names.iter().any(|name| Permission::parse(name) == Some(*p)))
            .collect(),
    }
}

/// The own rights of a helper and those of their shifts in the volunteer plan together.
fn with_shifts(own: &[Permission], shifts: Vec<String>) -> Vec<Permission> {
    let shifts = permissions_of(Some(shifts));
    Permission::ALL
        .into_iter()
        .filter(|p| own.contains(p) || shifts.contains(p))
        .collect()
}

/// For storing: in the order of `Permission::ALL`, each once.
pub fn permission_names(permissions: &[Permission]) -> Vec<&'static str> {
    Permission::ALL
        .into_iter()
        .filter(|p| permissions.contains(p))
        .map(Permission::as_str)
        .collect()
}

/// What the user may do at the event: all for organizers and administrators, the chosen
/// for helpers; `None` outside the event team. One look at the roles, so the team check
/// and the permissions come from the same answer.
pub async fn team_permissions(
    conn: &mut PgConnection,
    event: Uuid,
    user: Uuid,
) -> sqlx::Result<Option<Vec<Permission>>> {
    if is_platform_admin(conn, Some(user)).await? {
        return Ok(Some(Permission::ALL.to_vec()));
    }
    let roles: Vec<(String, Option<Vec<String>>, Vec<String>)> = sql_as!(
        fetch_all,
        conn,
        "SELECT role::text, permissions, shift_permissions FROM event_roles
         WHERE event_id = $1 AND user_id = $2 AND role IN ('organizer', 'coorganizer')",
        event,
        user
    );
    if roles
        .iter()
        .any(|(role, _, _)| role == Role::Organizer.as_str())
    {
        return Ok(Some(Permission::ALL.to_vec()));
    }
    Ok(roles
        .into_iter()
        .next()
        .map(|(_, stored, shifts)| with_shifts(&permissions_of(stored), shifts)))
}

/// What the user may do at the event; nothing outside the team.
pub async fn permissions(
    conn: &mut PgConnection,
    event: Uuid,
    user: Uuid,
) -> sqlx::Result<Vec<Permission>> {
    Ok(team_permissions(conn, event, user)
        .await?
        .unwrap_or_default())
}

/// How much of the sellers the viewer sees: name, number and state of the settlement always,
/// the rest with the right to it or where their task needs it.
#[derive(Clone, Copy)]
pub struct SellerView {
    /// Mail, phone and everything else of the account
    contact: bool,
    /// The intake compares it with the ID card where the bazaar records the sellers
    address: bool,
    /// Revenue, fees and payout; whoever settles needs them too
    money: bool,
}

impl SellerView {
    fn of(permissions: &[Permission], keeps_record: bool) -> Self {
        let has = |permission| permissions.contains(&permission);
        let all = has(Permission::SellerData);
        Self {
            contact: all,
            address: all || (keeps_record && has(Permission::Intake)),
            money: all || has(Permission::Payout),
        }
    }

    /// Addresses and phone numbers, also of who reserved items
    pub fn shows_contact(self) -> bool {
        self.contact
    }

    /// Without what the viewer may not see
    pub fn user(self, user: User) -> User {
        if self.contact {
            return user;
        }
        let address = self.address;
        User {
            email: None,
            email_verified_at: None,
            phone: None,
            phone_verified_at: None,
            contact_email: None,
            is_mail_confirmed: None,
            last_login_at: None,
            notification_prefs: None,
            check_in_token_expires_at: None,
            street: user.street.filter(|_| address),
            city: user.city.filter(|_| address),
            zip_code: user.zip_code.filter(|_| address),
            country: user.country.filter(|_| address),
            ..user
        }
    }
}

/// Signed in and in the event team, with what the viewer sees of its sellers.
pub async fn require_seller_view(ctx: &mut Ctx, event: Uuid) -> AppResult<SellerView> {
    let user = ctx.require_user()?;
    // The answer depends on the rights, which are stored on the role
    ctx.read(Topic::Event(event));
    let permissions = team_permissions(ctx.conn(), event, user)
        .await?
        .ok_or_else(|| AppError::forbidden("auth.forbidden"))?;
    let keeps_record = docs::event(ctx.conn(), event)
        .await?
        .is_some_and(|event| keeps_seller_record(&event));
    Ok(SellerView::of(&permissions, keeps_record))
}

/// Signed in and in the event team with at least one of the permissions, else `missing`.
pub async fn require_any_permission(
    ctx: &mut Ctx,
    event: Uuid,
    any_of: &[Permission],
    missing: &'static str,
) -> AppResult<Uuid> {
    let user = ctx.require_user()?;
    ctx.read(Topic::Event(event));
    let permissions = team_permissions(ctx.conn(), event, user)
        .await?
        .ok_or_else(|| AppError::forbidden("auth.forbidden"))?;
    if !any_of.iter().any(|one| permissions.contains(one)) {
        return Err(AppError::forbidden(missing));
    }
    Ok(user)
}

/// Signed in and in the event team with the permission. Outside the team the answer is the
/// same as for `require_team`, helpers learn which permission they lack.
pub async fn require_permission(
    ctx: &mut Ctx,
    event: Uuid,
    permission: Permission,
) -> AppResult<Uuid> {
    require_permission_or(ctx, event, permission, "auth.forbidden").await
}

/// `require_permission` with its own error for users outside the team.
pub async fn require_permission_or(
    ctx: &mut Ctx,
    event: Uuid,
    permission: Permission,
    outside_team: &'static str,
) -> AppResult<Uuid> {
    // The answer of a query depends on the choice, which is stored on the role
    ctx.read(Topic::Event(event));
    check_permission(ctx, event, permission, outside_team).await
}

/// Sale mutations report their own changes. Registering a read on the whole
/// event here would also publish it as changed and discard the stable catalog.
pub(super) async fn check_sale_permission(ctx: &mut Ctx, event: Uuid) -> AppResult<Uuid> {
    check_permission(ctx, event, Permission::Sale, "auth.forbidden").await
}

async fn check_permission(
    ctx: &mut Ctx,
    event: Uuid,
    permission: Permission,
    outside_team: &'static str,
) -> AppResult<Uuid> {
    let user = ctx.require_user()?;
    match team_permissions(ctx.conn(), event, user).await? {
        None => Err(AppError::forbidden(outside_team)),
        Some(permissions) if !permissions.contains(&permission) => Err(permission.missing()),
        Some(_) => Ok(user),
    }
}

pub async fn has_role(
    conn: &mut PgConnection,
    event: Uuid,
    user: Uuid,
    role: Role,
) -> sqlx::Result<bool> {
    let _sql = crate::bench_timing::sql();
    sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM event_roles
                        WHERE event_id = $1 AND user_id = $2 AND role = $3::event_role_kind)",
    )
    .bind(event)
    .bind(user)
    .bind(role.as_str())
    .fetch_one(conn)
    .await
}

pub async fn has_any_role(
    conn: &mut PgConnection,
    event: Uuid,
    user: Uuid,
    roles: &[Role],
) -> sqlx::Result<bool> {
    let roles: Vec<&str> = roles.iter().map(|role| role.as_str()).collect();
    let _sql = crate::bench_timing::sql();
    sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM event_roles
                        WHERE event_id = $1 AND user_id = $2 AND role::text = ANY($3))",
    )
    .bind(event)
    .bind(user)
    .bind(roles)
    .fetch_one(conn)
    .await
}

/// Neither administrator nor in the event team nor selling items there, and the event is
/// public: sees the event and its items like a visitor without an account, so the answers are
/// shared (`rpc::Audience`). Other events show visitors nothing, signed-in users more.
pub async fn is_bystander(conn: &mut PgConnection, event: Uuid, user: Uuid) -> sqlx::Result<bool> {
    if is_platform_admin(conn, Some(user)).await? {
        return Ok(false);
    }
    let team: Vec<&str> = TEAM.iter().map(|role| role.as_str()).collect();
    sqlx::query_scalar(
        "SELECT EXISTS (SELECT 1 FROM events WHERE id = $1 AND visibility = 'public')
            AND NOT EXISTS (SELECT 1 FROM events WHERE id = $1 AND organizer_id = $2)
            AND NOT EXISTS (SELECT 1 FROM event_roles
                            WHERE event_id = $1 AND user_id = $2 AND role::text = ANY($3))
            AND NOT EXISTS (SELECT 1 FROM event_products ep JOIN products p ON p.id = ep.product_id
                            WHERE ep.event_id = $1 AND p.vendor_id = $2)",
    )
    .bind(event)
    .bind(user)
    .bind(team)
    .fetch_one(conn)
    .await
}

/// Sells at the event or was appointed as its helper, who need not sell (#471).
pub async fn takes_part(conn: &mut PgConnection, event: Uuid, user: Uuid) -> sqlx::Result<bool> {
    Ok(sql_scalar!(
        fetch_one,
        conn,
        "SELECT EXISTS (SELECT 1 FROM event_roles WHERE event_id = $1 AND user_id = $2
                        AND (role = 'seller' OR (role = 'coorganizer' AND appointed)))",
        event,
        user
    ))
}

/// Any of the roles; administrators pass when an organizer role is asked for.
pub async fn has_any_role_or_admin(
    conn: &mut PgConnection,
    event: Uuid,
    user: Uuid,
    roles: &[Role],
) -> sqlx::Result<bool> {
    let admin_bypass = roles.iter().any(|role| TEAM.contains(role));
    if admin_bypass && is_platform_admin(conn, Some(user)).await? {
        return Ok(true);
    }
    has_any_role(conn, event, user, roles).await
}

pub async fn has_role_or_admin(
    conn: &mut PgConnection,
    event: Uuid,
    user: Uuid,
    role: Role,
) -> sqlx::Result<bool> {
    has_any_role_or_admin(conn, event, user, &[role]).await
}

/// Signed in and organizer (or admin) of the event: what helpers may not decide, e.g. whom
/// the bazaar has as sellers.
pub async fn require_organizer(ctx: &mut Ctx, event: Uuid) -> AppResult<Uuid> {
    let user = ctx.require_user()?;
    if !has_role_or_admin(ctx.conn(), event, user, Role::Organizer).await? {
        return Err(AppError::forbidden("auth.forbidden"));
    }
    Ok(user)
}

/// `require_organizer` with the event.
pub async fn organizer_event(ctx: &mut Ctx, event: Uuid) -> AppResult<(Uuid, docs::Event)> {
    let user = require_organizer(ctx, event).await?;
    Ok((user, docs::require_event(ctx, event).await?))
}

/// Signed in and organizer or co-organizer (or admin) of the event.
pub async fn require_team(ctx: &mut Ctx, event: Uuid) -> AppResult<Uuid> {
    let user = ctx.require_user()?;
    if !has_any_role_or_admin(ctx.conn(), event, user, &TEAM).await? {
        return Err(AppError::forbidden("auth.forbidden"));
    }
    Ok(user)
}

/// The bazaar lists show the places left for sellers of a bazaar with a seller limit: who
/// joins, leaves, is excluded or changes sides with the team moves them. Other bazaars
/// show no places, so their sellers do not make every open list load anew.
pub async fn touch_seller_places(ctx: &mut Ctx, event: Uuid) -> sqlx::Result<()> {
    let limited: bool = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT EXISTS (SELECT 1 FROM events WHERE id = $1 AND vendor_limit > 0)",
        event
    );
    if limited {
        ctx.touch(Topic::Events);
    }
    Ok(())
}

async fn touch_roles(ctx: &mut Ctx, event: Uuid, user: Uuid) -> sqlx::Result<()> {
    ctx.touch(Topic::Event(event));
    ctx.touch(Topic::User(user));
    touch_seller_places(ctx, event).await
}

pub async fn add_role(ctx: &mut Ctx, event: Uuid, user: Uuid, role: Role) -> sqlx::Result<()> {
    // Who so far only had the rights of their shifts is appointed now, with all rights
    sql_exec!(
        ctx.conn(),
        "INSERT INTO event_roles AS r (event_id, user_id, role)
         VALUES ($1, $2, $3::event_role_kind)
         ON CONFLICT (event_id, user_id, role) DO UPDATE SET appointed = true, permissions = NULL
         WHERE NOT r.appointed",
        event,
        user,
        role.as_str()
    );
    touch_roles(ctx, event, user).await
}

pub async fn remove_role(ctx: &mut Ctx, event: Uuid, user: Uuid, role: Role) -> sqlx::Result<()> {
    sql_exec!(
        ctx.conn(),
        "DELETE FROM event_roles WHERE event_id = $1 AND user_id = $2 AND role = $3::event_role_kind",
        event,
        user,
        role.as_str()
    );
    touch_roles(ctx, event, user).await
}

/// The helpers of the event with a right, given in person or by a released shift. Without the
/// organizers, who may do everything.
pub async fn helpers_with(
    conn: &mut PgConnection,
    event: Uuid,
    permission: Permission,
) -> sqlx::Result<Vec<Uuid>> {
    Ok(sql_scalar!(
        fetch_all,
        conn,
        "SELECT r.user_id FROM event_roles r
         WHERE r.event_id = $1 AND r.role = 'coorganizer'
           AND (r.permissions IS NULL OR $2 = ANY(r.permissions) OR $2 = ANY(r.shift_permissions))
           AND NOT EXISTS (SELECT 1 FROM event_roles o WHERE o.event_id = r.event_id
                           AND o.user_id = r.user_id AND o.role = 'organizer')
           AND NOT EXISTS (SELECT 1 FROM event_exclusions x
                           WHERE x.event_id = r.event_id AND x.user_id = r.user_id)
         ORDER BY r.created_at, r.user_id",
        event,
        permission.as_str()
    ))
}

/// Whether the organizer appointed the user as helper. Rights that only go with a shift
/// make no such helper: they do not lower the fees (#302).
pub async fn is_appointed(conn: &mut PgConnection, event: Uuid, user: Uuid) -> sqlx::Result<bool> {
    Ok(sql_scalar!(
        fetch_one,
        conn,
        "SELECT EXISTS (SELECT 1 FROM event_roles WHERE event_id = $1 AND user_id = $2
                        AND role = 'coorganizer' AND appointed)",
        event,
        user
    ))
}

/// Gives the user the rights of the shifts the organizer released them for, besides those
/// given to them in person, and takes them back when the shift is gone. After every change
/// of the sign-ups or of the rights of a shift.
pub async fn sync_shift_rights(ctx: &mut Ctx, event: Uuid, user: Uuid) -> sqlx::Result<()> {
    // Excluded sellers, walk-in sellers and deleted accounts get none
    let names: Vec<String> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT DISTINCT unnest(t.permissions)
         FROM volunteer_entries n
         JOIN volunteer_tasks t ON t.id = n.task_id
         JOIN users u ON u.id = n.user_id
         WHERE n.event_id = $1 AND n.user_id = $2 AND n.released
           AND u.managed_by_event_id IS NULL AND u.anonymized_at IS NULL
           AND EXISTS (SELECT 1 FROM event_roles r
                       WHERE r.event_id = $1 AND r.user_id = $2
                         AND (r.role = 'seller' OR (r.role = 'coorganizer' AND r.appointed)))
           AND NOT EXISTS (SELECT 1 FROM event_roles r
                           WHERE r.event_id = $1 AND r.user_id = $2 AND r.role = 'organizer')
           AND NOT EXISTS (SELECT 1 FROM event_exclusions x
                           WHERE x.event_id = $1 AND x.user_id = $2)",
        event,
        user
    );
    let names = permission_names(&permissions_of(Some(names)));
    let stored: Option<(bool, Vec<String>)> = sql_as!(
        fetch_optional,
        ctx.conn(),
        "SELECT appointed, shift_permissions FROM event_roles
         WHERE event_id = $1 AND user_id = $2 AND role = 'coorganizer'",
        event,
        user
    );
    match stored {
        None if names.is_empty() => return Ok(()),
        Some((false, _)) if names.is_empty() => {
            remove_role(ctx, event, user, Role::Coorganizer).await?;
            // Their devices may keep the keys of the sellers' ID codes
            return super::offline::renew_check_in_keys(ctx, event).await;
        }
        Some((_, before)) if before == names => return Ok(()),
        _ => {}
    }
    sql_exec!(
        ctx.conn(),
        "INSERT INTO event_roles
           (event_id, user_id, role, appointed, permissions, shift_permissions)
         VALUES ($1, $2, 'coorganizer', false, '{}', $3)
         ON CONFLICT (event_id, user_id, role)
         DO UPDATE SET shift_permissions = EXCLUDED.shift_permissions",
        event,
        user,
        names
    );
    touch_roles(ctx, event, user).await
}

/// The user leaves the team for good: their shifts give no rights any more, also not when
/// they change later.
pub async fn withdraw_shift_rights(ctx: &mut Ctx, event: Uuid, user: Uuid) -> sqlx::Result<()> {
    sql_exec!(
        ctx.conn(),
        "UPDATE volunteer_entries SET released = false WHERE event_id = $1 AND user_id = $2",
        event,
        user
    );
    Ok(())
}

/// Once a seller is paid out, the settlement is final: no more sales, returns or undos
/// for their items. To correct it, the payout has to be taken back first.
pub async fn assert_vendor_not_paid_out(
    conn: &mut PgConnection,
    event: Uuid,
    vendor: Uuid,
) -> AppResult<()> {
    if is_paid_out(conn, event, vendor).await? {
        return Err(AppError::bad_request("seller.paidOutUndoFirst"));
    }
    Ok(())
}

pub async fn is_paid_out(conn: &mut PgConnection, event: Uuid, vendor: Uuid) -> sqlx::Result<bool> {
    let paid: Option<bool> = sql_scalar!(
        fetch_optional,
        conn,
        "SELECT payout_received FROM event_sellers WHERE event_id = $1 AND user_id = $2",
        event,
        vendor
    );
    Ok(paid == Some(true))
}

/// Like `is_paid_out`, for handing items over. The night after the bazaar the cron returns what
/// is left and settles sellers without money (`settle_sellers_without_money`), but nobody has
/// handed them anything yet: with such items still there, a settlement without sales, fees and
/// payout is not final, as giving the items back changes nothing in it. The same goes for money
/// that went to the seller's account: nobody met them for it.
pub async fn is_handover_closed(
    conn: &mut PgConnection,
    event: Uuid,
    vendor: Uuid,
) -> sqlx::Result<bool> {
    Ok(sql_scalar!(
        fetch_one,
        conn,
        "SELECT EXISTS (
           SELECT 1 FROM event_sellers s
           WHERE s.event_id = $1 AND s.user_id = $2 AND s.payout_received
             AND NOT s.paid_by_transfer
             AND NOT (s.commission_fee = 0 AND s.payout_amount = 0
               AND COALESCE(s.intake_fee, 0) = 0
               AND NOT EXISTS (SELECT 1 FROM purchases pu
                 WHERE pu.event_id = s.event_id AND pu.seller_id = s.user_id)
               AND EXISTS (SELECT 1 FROM event_products ep JOIN products p ON p.id = ep.product_id
                 WHERE ep.event_id = s.event_id AND p.vendor_id = s.user_id
                   AND ep.status = 'returned' AND ep.auto_returned_at IS NOT NULL)))",
        event,
        vendor
    ))
}

/// The first event of the list the user organizes; administrators get the first of all.
pub async fn find_organizer_event(
    conn: &mut PgConnection,
    events: &[Uuid],
    user: Uuid,
) -> sqlx::Result<Option<Uuid>> {
    let organized: Option<Uuid> = sql_scalar!(
        fetch_optional,
        &mut *conn,
        "SELECT event_id FROM event_roles
         WHERE event_id = ANY($1) AND user_id = $2 AND role IN ('organizer', 'coorganizer')
         ORDER BY array_position($1, event_id) LIMIT 1",
        events,
        user
    );
    if organized.is_some() || events.is_empty() || !is_platform_admin(conn, Some(user)).await? {
        return Ok(organized);
    }
    sqlx::query_scalar(
        "SELECT id FROM events WHERE id = ANY($1) ORDER BY array_position($1, id) LIMIT 1",
    )
    .bind(events)
    .fetch_optional(conn)
    .await
}

/// Where a seller stands in the settlement (#330). Only `Due` waits for the team.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Settlement {
    /// Marked as settled
    Settled,
    /// Money is still to change hands: sales to pay out or fees to collect
    Due,
    /// No money either way, but unsold items are still at the bazaar
    ItemsLeft,
    /// No money either way and nothing left at the bazaar: as good as settled
    Clear,
    /// Never handed anything in: cannot be settled
    NothingHandedIn,
}

/// A seller of the event with their sales totals and payout state.
#[skip_serializing_none]
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VendorWithCalculations {
    #[serde(flatten)]
    pub user: User,
    /// The amounts below are 0 for a viewer who may not see them (`amounts_hidden`)
    pub total_revenue: Decimal,
    pub commission: Decimal,
    /// Fixed fee per accepted item, kept from the payout
    pub intake_fee: IntakeFee,
    /// Fees above the cap (maxFeesPerSeller) the seller gets back
    pub fee_cap_credit: Decimal,
    /// Fees paid when handing in (`fee_payments`); part of the payout
    pub prepaid_fee: Decimal,
    /// What is still to be paid of them, at a bazaar with prepaid fees
    pub prepaid_fee_due: Decimal,
    /// Sales minus commission and intake fee, plus the cap credit and the prepaid fee, with
    /// `payout_rounding`; negative when the seller owes the bazaar
    pub payout: Decimal,
    /// Added to the payout in cash (or taken off), so it needs no small coins
    pub payout_rounding: Decimal,
    /// Direct sales: what the seller got from the buyers and keeps, so it is not in the payout
    pub received_directly: Decimal,
    pub paid: bool,
    /// Paid out by bank transfer instead of cash
    pub paid_by_transfer: bool,
    /// How the seller wants the money, where the bazaar offers transfers; missing: not chosen
    pub payout_method: Option<payouts::Method>,
    /// In a file for the bank that nobody booked yet: must not be paid another way
    pub pending_transfer: Option<PendingTransfer>,
    pub settlement: Settlement,
    /// Items still to be handed in
    pub items_announced: i64,
    /// Unsold items still at the bazaar
    pub items_left: i64,
    /// Items only the night's cron marked as returned, while they may still be there
    pub items_unconfirmed: i64,
    /// Handed in, whatever became of them
    pub items_accepted: i64,
    #[serde(with = "ms_opt")]
    pub accepted_at: Option<DateTime<Utc>>,
    #[serde(with = "ms_opt")]
    pub settled_at: Option<DateTime<Utc>>,
    /// Sales to pay out or fees to collect, settled already or not: these sellers count in
    /// the progress of the settlement
    pub has_money: bool,
    pub gross_revenue: Decimal,
    pub total_discount: Decimal,
    /// The viewer may not see the seller's amounts
    pub amounts_hidden: Option<bool>,
    pub is_helper: bool,
    /// Counts among the sellers (`event_seller::SELLS`); helpers who only help do not
    pub sells: bool,
    /// What the helper may do, by appointment and by shifts; only for helpers
    pub helper_permissions: Option<Vec<Permission>>,
    /// The rights the organizer gave the helper in person; missing when not appointed
    pub own_permissions: Option<Vec<Permission>>,
    /// The rights that go with the helper's shifts in the volunteer plan
    pub shift_permissions: Option<Vec<Permission>>,
    /// Seller number of this event; missing for sellers from before numbers existed
    pub seller_number: Option<i32>,
    /// The seller's lasting code, on bazaars with universal labels
    pub sort_code: Option<i32>,
    /// Bazaars with fixedSellerData: name and address are recorded (first item accepted).
    /// Before, the team checks them against the ID card and the seller may still correct them.
    pub details_recorded: Option<bool>,
    /// The organizer took the seller out of the bazaar
    pub excluded: Option<Exclusion>,
    /// The fee group whose fees apply (#302)
    pub fee_group: Option<VendorFeeGroup>,
    /// The seller's commission in percent: their group's or the bazaar's; once paid out the
    /// one settled with
    pub commission_percent: Decimal,
    /// The least commission in € per sold item that goes with it (#362)
    pub min_commission: Option<Decimal>,
    /// Has not announced any item yet (#304, `event_seller::WITHOUT_ITEMS`)
    pub without_items: Option<bool>,
    /// Has no printer: the team prints the labels (`labels::sellers_without_printer`)
    pub without_printer: Option<bool>,
}

impl VendorWithCalculations {
    /// The money is or will be in a file for the bank: nobody pays it out at the table
    pub fn goes_by_transfer(&self) -> bool {
        !self.paid
            && (self.pending_transfer.is_some()
                || (self.payout_method == Some(payouts::Method::Transfer)
                    && self.payout > Decimal::ZERO))
    }

    fn seen_with(self, view: SellerView) -> Self {
        let seller = Self {
            user: view.user(self.user),
            ..self
        };
        if view.money {
            return seller;
        }
        Self {
            total_revenue: Decimal::ZERO,
            commission: Decimal::ZERO,
            intake_fee: IntakeFee {
                per_item: seller.intake_fee.per_item,
                items: 0,
                total: Decimal::ZERO,
            },
            fee_cap_credit: Decimal::ZERO,
            payout: Decimal::ZERO,
            payout_rounding: Decimal::ZERO,
            payout_method: None,
            pending_transfer: None,
            received_directly: Decimal::ZERO,
            gross_revenue: Decimal::ZERO,
            total_discount: Decimal::ZERO,
            amounts_hidden: Some(true),
            ..seller
        }
    }
}

/// A seller's fee group as the team sees it.
#[skip_serializing_none]
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VendorFeeGroup {
    pub id: Option<String>,
    pub label: String,
    /// Self-declared and not checked yet: the intake has to confirm or take it away
    pub pending: bool,
    /// By the helper role, not chosen or assigned
    pub by_role: bool,
    /// The group the seller chose or was put in, when another one applies or none
    pub chosen: Option<String>,
}

/// Helper, whether appointed, the rights given in person, the rights by shifts
type HelperRow = (Uuid, bool, Option<Vec<String>>, Vec<String>);

/// Sellers and helpers of an event with their sales totals and payout state. No permission
/// check. Helpers who do not sell have neither a seller number nor money (#471).
///
/// Sellers are found by role, seller row and sales, so one whose role is gone (account
/// deleted) stays in the settlement. Once the bazaar is over, or the account deleted,
/// name, address and contact come from the snapshot of the seller row.
pub async fn load_vendors_with_calculations(
    ctx: &mut Ctx,
    event_id: Uuid,
) -> AppResult<Vec<VendorWithCalculations>> {
    ctx.read(Topic::Event(event_id));
    let Some(event) = docs::event(ctx.conn(), event_id).await? else {
        return Ok(Vec::new());
    };
    let vendor_ids: Vec<Uuid> = sql_scalar!(fetch_all, ctx.conn(), "SELECT user_id FROM (
           SELECT user_id, created_at, 0 AS source FROM event_roles WHERE event_id = $1 AND role = 'seller'
           UNION ALL SELECT user_id, created_at, 1 FROM event_sellers WHERE event_id = $1
           UNION ALL SELECT seller_id, created_at, 2 FROM purchases WHERE event_id = $1
           UNION ALL SELECT user_id, created_at, 3 FROM event_roles WHERE event_id = $1 AND role = 'coorganizer'
         ) sellers
         GROUP BY user_id
         ORDER BY min(source), min(created_at) FILTER (WHERE source = 0), min(created_at), user_id", event_id);
    let features = event.resolved_features();
    let groups = !features.fee_groups.is_empty();
    let handed_in = sales::handed_in_by_seller(ctx.conn(), event_id).await?;
    let settled_at: HashMap<Uuid, DateTime<Utc>> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT user_id, settled_at FROM event_sellers
         WHERE event_id = $1 AND settled_at IS NOT NULL",
        event_id
    )
    .into_iter()
    .collect();
    let helpers: Vec<HelperRow> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT user_id, appointed, permissions, shift_permissions FROM event_roles
         WHERE event_id = $1 AND role = 'coorganizer'",
        event_id
    );

    let mut prepaid = fee_payments::paid_by_seller(ctx.conn(), event_id, None).await?;
    let mut methods = if features.bank_transfer {
        payouts::chosen_methods(ctx.conn(), event_id).await?
    } else {
        HashMap::new()
    };
    let mut transfers = payouts::pending_transfers(ctx.conn(), event_id, None).await?;
    let sells = super::event_seller::sellers_of_event(ctx.conn(), event_id).await?;

    let mut exclusions = exclusions_of_event(ctx.conn(), event_id).await?;
    let all_purchases = docs::purchases_where(ctx.conn(), "event_id = $1", event_id).await?;
    let mut purchases_by_seller: HashMap<Uuid, Vec<&docs::Purchase>> = HashMap::new();
    for purchase in &all_purchases {
        purchases_by_seller
            .entry(purchase.seller_id)
            .or_default()
            .push(purchase);
    }
    let mut helpers: HashMap<Uuid, _> = helpers
        .into_iter()
        .map(|(user, appointed, stored, shifts)| (user, (appointed, stored, shifts)))
        .collect();
    let mut vendors = Vec::with_capacity(vendor_ids.len());
    let mut users: HashMap<Uuid, docs::User> = docs::users(ctx.conn(), &vendor_ids)
        .await?
        .into_iter()
        .map(|user| (user.id, user))
        .collect();
    let over = event.end_date < Utc::now();
    let keeps_record = keeps_seller_record(&event);
    let mut sellers = docs::event_sellers(ctx.conn(), event_id).await?;
    let sort_codes = if label_mark(&event) == "universal" {
        seller_sort_codes(ctx.conn(), &vendor_ids).await?
    } else {
        HashMap::new()
    };
    for vendor in vendor_ids {
        let Some(mut user) = users.remove(&vendor) else {
            continue;
        };
        ctx.read(Topic::User(vendor));
        let purchases = purchases_by_seller.remove(&vendor).unwrap_or_default();
        let total_revenue: Decimal = purchases.iter().map(|p| p.total_amount).sum();
        let commission: Decimal = purchases.iter().map(|p| p.commission_amount).sum();
        let sales_payout: Decimal = purchases.iter().map(|p| p.payout_amount).sum();
        let gross_revenue: Decimal = purchases.iter().map(|p| sales::list_price(p)).sum();
        let received_directly: Decimal = purchases.iter().map(|p| p.received_directly()).sum();
        let seller = sellers.remove(&vendor);
        if (over || user.status.as_deref() == Some("deleted"))
            && let Some(snapshot) = seller.as_ref().and_then(|s| s.seller_snapshot.as_ref())
        {
            user = with_snapshot(user, snapshot);
        }
        let (own_permissions, shift_permissions, helper_permissions) = match helpers.remove(&vendor)
        {
            None => (None, None, None),
            Some((appointed, stored, shifts)) => {
                let own = appointed.then(|| permissions_of(stored));
                let all = with_shifts(own.as_deref().unwrap_or_default(), shifts.clone());
                let shifts = (!shifts.is_empty()).then(|| permissions_of(Some(shifts)));
                (own, shifts, Some(all))
            }
        };
        let member = if groups {
            Membership {
                bonuses: seller
                    .as_ref()
                    .map(|r| r.bonuses.clone())
                    .unwrap_or_default(),
                stored: seller.as_ref().and_then(|s| s.fee_group_id.clone()),
                decided_at: seller.as_ref().and_then(|s| s.fee_group_decided_at),
                helper: own_permissions.is_some(),
            }
        } else {
            Membership::default()
        };
        let fees = member.fees(&event);
        // A group still to be checked shows, marked pending, though its fees do not apply yet
        let shown = member.claimed(&event);
        let pending = member.pending(&event).is_some();
        let paid = seller.as_ref().is_some_and(|seller| seller.payout_received);
        let commission_percent = seller
            .as_ref()
            .filter(|_| paid)
            .and_then(|seller| seller.commission_percent)
            .unwrap_or(fees.commission);
        let min_commission = if paid {
            seller.as_ref().and_then(|seller| seller.min_commission)
        } else {
            fees.min_commission
        };
        let fee_group = match (
            &shown.group,
            seller.as_ref().and_then(|s| s.fee_group_label.clone()),
        ) {
            // Paid out: the group as settled
            (_, Some(label)) if paid => Some(VendorFeeGroup {
                id: None,
                label,
                pending: false,
                by_role: false,
                chosen: None,
            }),
            _ if paid => None,
            (Some(group), _) => Some(VendorFeeGroup {
                id: Some(group.id.clone()),
                label: group.label.clone(),
                pending,
                by_role: member.stored.as_deref() != Some(group.id.as_str()),
                chosen: member.stored.clone().filter(|chosen| *chosen != group.id),
            }),
            (None, _) => None,
        };
        let items = handed_in.get(&vendor).copied().unwrap_or_default();
        let intake_fee = sales::intake_fee_of(
            &fees,
            seller.as_ref(),
            items.accepted,
            purchases.len() as i64,
        );
        let fee_cap_credit =
            sales::fee_cap_credit_of(&fees, seller.as_ref(), commission, &intake_fee);
        let prepaid_fee = prepaid.remove(&vendor).unwrap_or_default();
        let payout_method = methods.remove(&vendor);
        let sales::Payout {
            amount: payout,
            rounding: payout_rounding,
        } = sales::payout_of(
            features.payout_rounding,
            seller.as_ref(),
            sales_payout,
            &intake_fee,
            fee_cap_credit,
            prepaid_fee,
            payout_method == Some(payouts::Method::Transfer),
        );
        // Direct sales were paid to the seller at the item: no money of the bazaar's
        let has_money = payout.abs() >= Decimal::new(5, 3)
            // Paid when handing in: settled then
            || (!intake_fee.total.is_zero() && prepaid_fee.is_zero())
            || purchases.iter().any(|p| !p.direct_sale);
        let paid_by_transfer = seller
            .as_ref()
            .is_some_and(|seller| paid && seller.paid_by_transfer);
        // Who was settled in person took the items along; see `is_handover_closed`
        let handed_over = paid && !paid_by_transfer && (has_money || !commission.is_zero());
        let settlement = if paid {
            Settlement::Settled
        } else if has_money {
            Settlement::Due
        } else if items.left > 0 || items.unconfirmed > 0 {
            Settlement::ItemsLeft
        } else if items.accepted > 0 || !purchases.is_empty() {
            Settlement::Clear
        } else {
            Settlement::NothingHandedIn
        };
        vendors.push(VendorWithCalculations {
            user,
            total_revenue,
            commission,
            intake_fee,
            fee_cap_credit,
            prepaid_fee,
            prepaid_fee_due: if paid {
                Decimal::ZERO
            } else {
                sales::prepaid_fee_due(&fees, &intake_fee, prepaid_fee)
            },
            payout,
            payout_rounding,
            received_directly,
            paid,
            paid_by_transfer,
            payout_method,
            pending_transfer: transfers.remove(&vendor),
            settlement,
            items_announced: items.announced,
            items_left: items.left,
            items_unconfirmed: if handed_over { 0 } else { items.unconfirmed },
            items_accepted: items.accepted,
            accepted_at: items.accepted_at,
            settled_at: settled_at.get(&vendor).copied(),
            has_money,
            gross_revenue,
            total_discount: gross_revenue - total_revenue,
            amounts_hidden: None,
            is_helper: helper_permissions.is_some(),
            sells: sells.contains(&vendor),
            helper_permissions,
            own_permissions,
            shift_permissions,
            details_recorded: keeps_record.then(|| {
                seller
                    .as_ref()
                    .is_some_and(|seller| seller.seller_snapshot.is_some())
            }),
            seller_number: seller.and_then(|seller| seller.number),
            sort_code: sort_codes.get(&vendor).copied(),
            excluded: exclusions.remove(&vendor),
            fee_group,
            commission_percent,
            min_commission,
            // Only the seller list needs it: `get_vendors_for_event`
            without_items: None,
            without_printer: None,
        });
    }
    Ok(vendors)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventArgs {
    event_id: Id,
}

async fn get_vendors_for_event(
    ctx: &mut Ctx,
    args: EventArgs,
) -> AppResult<Vec<VendorWithCalculations>> {
    let view = require_seller_view(ctx, args.event_id.0).await?;
    let mut vendors = load_vendors_with_calculations(ctx, args.event_id.0).await?;
    let without_items: HashSet<Uuid> =
        super::event_seller::sellers_without_items(ctx.conn(), args.event_id.0)
            .await?
            .into_iter()
            .collect();
    let event = docs::require_event(ctx, args.event_id.0).await?;
    let without_printer = super::labels::sellers_without_printer(ctx, &event).await?;
    for vendor in &mut vendors {
        vendor.without_printer = without_printer
            .contains_key(&vendor.user.id)
            .then_some(true);
        vendor.without_items = without_items.contains(&vendor.user.id).then_some(true);
    }
    Ok(vendors
        .into_iter()
        .map(|vendor| vendor.seen_with(view))
        .collect())
}

async fn get_my_roles_for_event(ctx: &mut Ctx, args: EventArgs) -> AppResult<Vec<String>> {
    let Some(user) = ctx.user else {
        return Ok(Vec::new());
    };
    ctx.read(Topic::User(user));
    if is_platform_admin(ctx.conn(), Some(user)).await? {
        return Ok(vec!["organizer".to_owned()]);
    }
    Ok(sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT role::text FROM event_roles WHERE event_id = $1 AND user_id = $2 ORDER BY created_at",
        args.event_id.0,
        user
    ))
}

/// What the signed-in user may do at the event (`Permission`); empty outside the team.
async fn get_my_permissions_for_event(
    ctx: &mut Ctx,
    args: EventArgs,
) -> AppResult<Vec<Permission>> {
    let Some(user) = ctx.user else {
        return Ok(Vec::new());
    };
    ctx.read(Topic::User(user));
    ctx.read(Topic::Event(args.event_id.0));
    Ok(permissions(ctx.conn(), args.event_id.0, user).await?)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventsArgs {
    event_ids: Vec<Id>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct EventRoles {
    event_id: Uuid,
    roles: Vec<String>,
}

async fn get_my_roles_for_events(ctx: &mut Ctx, args: EventsArgs) -> AppResult<Vec<EventRoles>> {
    let Some(user) = ctx.user else {
        return Ok(Vec::new());
    };
    ctx.read(Topic::User(user));
    let ids: Vec<Uuid> = args.event_ids.iter().map(|id| id.0).collect();
    let rows: Vec<(Uuid, String)> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT event_id, role::text FROM event_roles WHERE user_id = $1 AND event_id = ANY($2)
         ORDER BY created_at",
        user,
        ids
    );
    let mut by_event: Vec<EventRoles> = Vec::new();
    for (event_id, role) in rows {
        match by_event.iter_mut().find(|entry| entry.event_id == event_id) {
            Some(entry) if !entry.roles.contains(&role) => entry.roles.push(role),
            Some(_) => {}
            None => by_event.push(EventRoles {
                event_id,
                roles: vec![role],
            }),
        }
    }
    Ok(by_event)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventUserArgs {
    event_id: Id,
    user_id: Id,
}

#[derive(Serialize)]
struct Success {
    success: bool,
}

async fn organizer_of(ctx: &mut Ctx, event: Uuid) -> AppResult<Uuid> {
    require_organizer(ctx, event).await?;
    let organizer: Option<Uuid> = sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT organizer_id FROM events WHERE id = $1",
        event
    );
    organizer.ok_or_else(|| AppError::not_found("notFound.event"))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AddHelperArgs {
    event_id: Id,
    user_id: Id,
    /// What the helper may do; without it everything
    permissions: Option<Vec<Permission>>,
}

/// The organizer makes a seller of the event a helper (co-organizer), or appoints a helper anew.
async fn add_co_organizer_for_event(ctx: &mut Ctx, args: AddHelperArgs) -> AppResult<Success> {
    let (event, user) = (args.event_id.0, args.user_id.0);
    if organizer_of(ctx, event).await? == user {
        return Err(AppError::bad_request("seller.organizerHasAll"));
    }
    if !takes_part(ctx.conn(), event, user).await? {
        return Err(AppError::bad_request("seller.notParticipant"));
    }
    // Excluded sellers keep the role for the return of handed-in items, not for the team
    super::event_exclusions::assert_not_excluded(ctx.conn(), event, user).await?;
    add_role(ctx, event, user, Role::Coorganizer).await?;
    // Also when already a helper: appointing again sets the rights anew
    store_permissions(ctx, event, user, args.permissions.as_deref()).await?;
    // Helpers may pay the fees of a helper group (#302)
    fee_groups::after_role_change(ctx, event, user).await?;
    Ok(Success { success: true })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PermissionsArgs {
    event_id: Id,
    user_id: Id,
    permissions: Vec<Permission>,
}

/// The organizer changes what a helper may do in person; the rights of shifts stay.
async fn set_helper_permissions(ctx: &mut Ctx, args: PermissionsArgs) -> AppResult<Success> {
    let (event, user) = (args.event_id.0, args.user_id.0);
    organizer_of(ctx, event).await?;
    if !is_appointed(ctx.conn(), event, user).await? {
        return Err(AppError::bad_request("seller.notHelper"));
    }
    store_permissions(ctx, event, user, Some(&args.permissions)).await?;
    Ok(Success { success: true })
}

/// Stores what the helper may do; `None`: everything.
async fn store_permissions(
    ctx: &mut Ctx,
    event: Uuid,
    user: Uuid,
    permissions: Option<&[Permission]>,
) -> sqlx::Result<()> {
    sql_exec!(
        ctx.conn(),
        "UPDATE event_roles SET permissions = $3
         WHERE event_id = $1 AND user_id = $2 AND role = 'coorganizer'",
        event,
        user,
        permissions.map(permission_names)
    );
    ctx.touch(Topic::Event(event));
    ctx.touch(Topic::User(user));
    Ok(())
}

async fn remove_co_organizer_for_event(ctx: &mut Ctx, args: EventUserArgs) -> AppResult<Success> {
    let (event, user) = (args.event_id.0, args.user_id.0);
    if organizer_of(ctx, event).await? == user {
        return Err(AppError::bad_request("seller.organizerRoleFixed"));
    }
    remove_role(ctx, event, user, Role::Coorganizer).await?;
    // The rights of their shifts stay until they are taken off them
    sync_shift_rights(ctx, event, user).await?;
    fee_groups::after_role_change(ctx, event, user).await?;
    // Their devices may keep the keys of the sellers' ID codes
    super::offline::renew_check_in_keys(ctx, event).await?;
    Ok(Success { success: true })
}

/// The organizer hands the event over to one of its helpers, e.g. before deleting their
/// account, so the settlement keeps an owner. The former organizer stays as helper.
async fn transfer_organizer(ctx: &mut Ctx, args: EventUserArgs) -> AppResult<Success> {
    let (event, user) = (args.event_id.0, args.user_id.0);
    let organizer = organizer_of(ctx, event).await?;
    if organizer == user {
        return Err(AppError::bad_request("seller.organizerHasAll"));
    }
    if !has_role(ctx.conn(), event, user, Role::Coorganizer).await? {
        return Err(AppError::bad_request("seller.notHelper"));
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE events SET organizer_id = $2 WHERE id = $1",
        event,
        user
    );
    // The new role first: with none left, their places in the volunteer plan would go
    add_role(ctx, event, user, Role::Organizer).await?;
    remove_role(ctx, event, user, Role::Coorganizer).await?;
    add_role(ctx, event, organizer, Role::Coorganizer).await?;
    remove_role(ctx, event, organizer, Role::Organizer).await?;
    sync_shift_rights(ctx, event, organizer).await?;
    fee_groups::after_role_change(ctx, event, user).await?;
    fee_groups::after_role_change(ctx, event, organizer).await?;
    ctx.touch(Topic::Events);
    Ok(Success { success: true })
}
