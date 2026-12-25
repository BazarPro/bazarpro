//! Accounts and profiles.
//!
//! `update` does not take `status`, so a banned user cannot make themselves active
//! again; `changePassword` checks the minimum length like sign-up; check-in tokens come
//! from a secure random generator.

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use chrono::{DateTime, Duration, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use serde_with::skip_serializing_none;
use sqlx::PgConnection;
use uuid::Uuid;

use super::access::require_admin;
use super::account_deletion;
use super::docs::{self, User};
use super::event_roles::{Role, has_any_role, require_seller_view};
use super::features::{postal_code_digits, profile_country};
use super::offline;
use super::payouts;
use super::seller_records::{
    FIXED_PROFILE_FIELDS, is_postal_code_fixed, is_profile_fixed, missing_profile_fields,
    postal_code_fixed_by, profile_field,
};
use crate::auth::{session, users::promote_configured_admin};
use crate::error::{AppError, AppResult};
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::{Id, ms, ms_opt};
use crate::{flags, i18n::Locale};

pub fn register(registry: &mut Registry) {
    register!(registry, Query "users.viewer" => viewer);
    register!(registry, Query "users.getUserSystemRole" => get_user_system_role);
    register!(registry, Query "users.getUserProviders" => get_user_providers);
    register!(registry, Mutation "users.markOnboardingSeen" => mark_onboarding_seen);
    register!(registry, Query "users.getUserById" => get_user_by_id);
    register!(registry, Mutation "users.update" => update);
    register!(registry, Query "users.isMyProfileFixed" => is_my_profile_fixed);
    register!(registry, Query "users.isMyPostalCodeFixed" => is_my_postal_code_fixed);
    register!(registry, Query "users.getMissinfProfileData" => get_missing_profile_data);
    register!(registry, Mutation "users.setDeleted" => set_deleted);
    register!(registry, Mutation "users.generateCheckInToken" => generate_check_in_token);
    register!(registry, Query "users.getUserByCheckInToken" => get_user_by_check_in_token);
    register!(registry, Query "users.getExportData" => get_export_data);
    register!(registry, Query "users.getE2eVerificationCode" => get_e2e_verification_code);
    register!(registry, Mutation "users.confirmEmailForE2E" => confirm_email_for_e2e);
    register!(registry, Mutation "users.setProfileForE2E" => set_profile_for_e2e);
    register!(registry, Query "users.listUsersForAdmin" => list_users_for_admin);
    register!(registry, Mutation "users.setUserStatusForAdmin" => set_user_status_for_admin);
    register!(registry, Mutation "users.setMyLocale" => set_my_locale);
    register!(registry, InternalMutation "users.makeAdmin" => make_admin);
    register!(registry, InternalMutation "users.promoteConfiguredAdmin" => promote_configured_admin_on_start);
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NoArgs {}

/// Signs the user out everywhere.
pub async fn revoke_sessions(conn: &mut PgConnection, user: Uuid) -> sqlx::Result<()> {
    session::delete_all_of_user(conn, user).await
}

async fn me(ctx: &mut Ctx) -> AppResult<(Uuid, User)> {
    let id = ctx.require_user()?;
    ctx.read(Topic::User(id));
    let user = docs::user(ctx.conn(), id)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.user"))?;
    Ok((id, user))
}

/// The signed-in user, or null.
async fn viewer(ctx: &mut Ctx, _: NoArgs) -> AppResult<Option<User>> {
    let Some(id) = ctx.user else { return Ok(None) };
    ctx.read(Topic::User(id));
    Ok(docs::user(ctx.conn(), id).await?)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct UserArgs {
    user_id: Id,
}

async fn get_user_system_role(ctx: &mut Ctx, args: UserArgs) -> AppResult<Option<String>> {
    ctx.read(Topic::User(args.user_id.0));
    Ok(sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT system_role::text FROM users WHERE id = $1",
        args.user_id.0
    )
    .flatten())
}

/// Sign-in methods of the current user (password, google, github).
async fn get_user_providers(ctx: &mut Ctx, _: NoArgs) -> AppResult<Vec<String>> {
    let Some(id) = ctx.user else {
        return Ok(Vec::new());
    };
    ctx.read(Topic::User(id));
    Ok(sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT provider FROM auth_accounts WHERE user_id = $1 ORDER BY created_at",
        id
    ))
}

async fn mark_onboarding_seen(ctx: &mut Ctx, _: NoArgs) -> AppResult<()> {
    let (id, user) = me(ctx).await?;
    if user.needs_onboarding == Some(true) {
        sql_exec!(
            ctx.conn(),
            "UPDATE users SET needs_onboarding = false WHERE id = $1",
            id
        );
        ctx.touch(Topic::User(id));
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct UserByIdArgs {
    user_id: Id,
    event_id: Option<Id>,
}

/// Oneself, or a seller or helper of an event the viewer organizes.
async fn get_user_by_id(ctx: &mut Ctx, args: UserByIdArgs) -> AppResult<Option<User>> {
    let viewer = ctx.require_user()?;
    match args.event_id {
        None if viewer != args.user_id.0 => return Err(AppError::forbidden("auth.forbidden")),
        None => {}
        Some(event) => {
            let view = require_seller_view(ctx, event.0).await?;
            let roles = [Role::Organizer, Role::Coorganizer, Role::Seller];
            if !has_any_role(ctx.conn(), event.0, args.user_id.0, &roles).await? {
                return Err(AppError::forbidden("auth.forbidden"));
            }
            ctx.read(Topic::User(args.user_id.0));
            let user = docs::user(ctx.conn(), args.user_id.0).await?;
            return Ok(user.map(|user| view.user(user)));
        }
    }
    ctx.read(Topic::User(args.user_id.0));
    Ok(docs::user(ctx.conn(), args.user_id.0).await?)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct UpdateArgs {
    first_name: Option<String>,
    last_name: Option<String>,
    phone: Option<String>,
    street: Option<String>,
    city: Option<String>,
    zip_code: Option<String>,
    country: Option<String>,
}

impl UpdateArgs {
    fn get(&self, field: &str) -> Option<&str> {
        match field {
            "firstName" => self.first_name.as_deref(),
            "lastName" => self.last_name.as_deref(),
            "phone" => self.phone.as_deref(),
            "street" => self.street.as_deref(),
            "city" => self.city.as_deref(),
            "zipCode" => self.zip_code.as_deref(),
            "country" => self.country.as_deref(),
            _ => None,
        }
    }
}

/// The own profile. Name and address are fixed while a bazaar keeps a record of the user.
async fn update(ctx: &mut Ctx, args: UpdateArgs) -> AppResult<()> {
    let (id, user) = me(ctx).await?;
    // Names go on labels and lists: each part within its limit, unless unchanged
    if let Some(first) = &args.first_name {
        super::text_limits::check("personName", first, user.first_name.as_deref())?;
    }
    if let Some(last) = &args.last_name {
        super::text_limits::check("personName", last, user.last_name.as_deref())?;
    }
    let changes_fixed = FIXED_PROFILE_FIELDS.iter().any(|field| {
        args.get(field)
            .is_some_and(|value| value != profile_field(&user, field).unwrap_or(""))
    });
    if changes_fixed && is_profile_fixed(ctx.conn(), id).await? {
        return Err(AppError::bad_request("profile.fixed"));
    }
    // As the region reads them: "89073 " is 89073, no country is Germany
    let changes_postal_code = args.zip_code.as_deref().is_some_and(|code| {
        postal_code_digits(code) != postal_code_digits(user.zip_code.as_deref().unwrap_or(""))
    }) || args.country.as_deref().is_some_and(|country| {
        profile_country(Some(country)) != profile_country(user.country.as_deref())
    });
    if changes_postal_code && is_postal_code_fixed(ctx.conn(), id).await? {
        return Err(AppError::bad_request("profile.postalCodeFixed"));
    }
    let first = args.first_name.clone().or(user.first_name);
    let last = args.last_name.clone().or(user.last_name);
    let name = [first, last]
        .into_iter()
        .flatten()
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    sql_exec!(
        ctx.conn(),
        "UPDATE users SET
           first_name = COALESCE($2, first_name), last_name = COALESCE($3, last_name),
           phone = COALESCE($4, phone), street = COALESCE($5, street), city = COALESCE($6, city),
           zip_code = COALESCE($7, zip_code), country = COALESCE($8, country),
           name = CASE WHEN $9 <> '' THEN $9 ELSE name END
         WHERE id = $1",
        id,
        args.first_name,
        args.last_name,
        args.phone,
        args.street,
        args.city,
        args.zip_code,
        args.country,
        name
    );
    ctx.touch(Topic::User(id));
    Ok(())
}

/// Whether postal code and country stay as they are: a bazaar for its region (#304) let the
/// user in by them.
async fn is_my_postal_code_fixed(ctx: &mut Ctx, _: NoArgs) -> AppResult<bool> {
    let Some(id) = ctx.user else { return Ok(false) };
    ctx.read(Topic::User(id));
    let (fixed, events) = postal_code_fixed_by(ctx.conn(), id).await?;
    // The organizer may take the region away or move the end
    for event in events {
        ctx.read(Topic::Event(event));
    }
    Ok(fixed)
}

async fn is_my_profile_fixed(ctx: &mut Ctx, _: NoArgs) -> AppResult<bool> {
    let Some(id) = ctx.user else { return Ok(false) };
    ctx.read(Topic::User(id));
    Ok(is_profile_fixed(ctx.conn(), id).await?)
}

/// Profile fields the user still has to fill in before joining a bazaar; only their own.
async fn get_missing_profile_data(ctx: &mut Ctx, args: UserArgs) -> AppResult<Vec<&'static str>> {
    if ctx.require_user()? != args.user_id.0 {
        return Err(AppError::forbidden("auth.forbidden"));
    }
    ctx.read(Topic::User(args.user_id.0));
    let user = docs::user(ctx.conn(), args.user_id.0)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.user"))?;
    Ok(missing_profile_fields(&user))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct DeleteArgs {
    /// Anonymize right away instead of after the grace period
    #[serde(default)]
    immediately: bool,
    /// The organizer of past bazaars confirms they exported the settlements
    #[serde(default)]
    settlement_exported: bool,
}

/// Deletes the own account, see `account_deletion`. Organizers of running or upcoming
/// events and users with open sales cannot; seller and helper roles are removed, sessions
/// ended. The account can be reactivated within the grace period unless `immediately`.
async fn set_deleted(ctx: &mut Ctx, args: DeleteArgs) -> AppResult<()> {
    let id = ctx.require_user()?;
    account_deletion::close_account(ctx, id, args.settlement_exported).await?;
    if args.immediately {
        account_deletion::anonymize(ctx, id).await?;
    }
    Ok(())
}

#[derive(Serialize)]
struct CheckInToken {
    token: String,
    #[serde(with = "ms")]
    expires: DateTime<Utc>,
}

/// A token for the QR code the cash desk scans; valid for 60 seconds.
async fn generate_check_in_token(ctx: &mut Ctx, _: NoArgs) -> AppResult<CheckInToken> {
    let id = ctx.require_user()?;
    let token = URL_SAFE_NO_PAD.encode(rand::random::<[u8; 16]>());
    let expires = Utc::now() + Duration::seconds(60);
    sql_exec!(
        ctx.conn(),
        "UPDATE users SET check_in_token = $2, check_in_token_expires_at = $3 WHERE id = $1",
        id,
        &token,
        expires
    );
    Ok(CheckInToken { token, expires })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CheckInArgs {
    token: String,
    event_id: Id,
}

/// The user of a scanned QR code, for the team of the event; null if expired. The token
/// is the 60-second one from generateCheckInToken or `<user>.<code>[.<code>…]`, the
/// time-based codes of the user's bazaars; one must be the code for this event.
async fn get_user_by_check_in_token(ctx: &mut Ctx, args: CheckInArgs) -> AppResult<Option<User>> {
    let view = require_seller_view(ctx, args.event_id.0).await?;
    let user = match args.token.split_once('.') {
        // "<user>.<codes>": the time-based codes the phone shows, also offline
        Some((user, codes)) => match Uuid::parse_str(user) {
            Ok(user) => {
                let secret: Option<Vec<u8>> = sql_scalar!(
                    fetch_optional,
                    ctx.conn(),
                    "SELECT check_in_secret FROM users WHERE id = $1",
                    user
                )
                .flatten();
                let version = offline::check_in_key_version(ctx, args.event_id.0).await?;
                secret
                    .filter(|secret| {
                        offline::event_code_matches(
                            secret,
                            args.event_id.0,
                            version,
                            codes,
                            Utc::now(),
                        )
                    })
                    .map(|_| user)
            }
            Err(_) => None,
        },
        None => sql_scalar!(
            fetch_optional,
            ctx.conn(),
            "SELECT id FROM users WHERE check_in_token = $1 AND check_in_token_expires_at >= now()",
            &args.token
        ),
    };
    let Some(user) = user else { return Ok(None) };
    ctx.read(Topic::User(user));
    let user = docs::user(ctx.conn(), user).await?;
    Ok(user.map(|user| view.user(user)))
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ExportProfile {
    name: Option<String>,
    email: Option<String>,
    phone: Option<String>,
    first_name: Option<String>,
    last_name: Option<String>,
    street: Option<String>,
    city: Option<String>,
    zip_code: Option<String>,
    country: Option<String>,
    #[serde(with = "ms")]
    created_at: DateTime<Utc>,
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct ExportProduct {
    title: String,
    description: String,
    price: Decimal,
    condition: String,
    #[serde(with = "ms")]
    created_at: DateTime<Utc>,
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct ExportEvent {
    title: String,
    description: String,
    location: String,
    #[serde(with = "ms")]
    start_date: DateTime<Utc>,
    #[serde(with = "ms")]
    end_date: DateTime<Utc>,
    #[serde(with = "ms")]
    created_at: DateTime<Utc>,
}

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct ExportSale {
    event: String,
    title: Option<String>,
    total_amount: Decimal,
    commission_amount: Decimal,
    payout_amount: Decimal,
    #[serde(with = "ms")]
    sold_at: DateTime<Utc>,
}

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct ExportParticipation {
    event: String,
    seller_number: Option<i32>,
    payout_received: bool,
    payout_amount: Decimal,
    intake_fee: Option<Decimal>,
    #[serde(with = "ms_opt")]
    private_seller_confirmed_at: Option<DateTime<Utc>>,
    /// Name, address and contact as the bazaar keeps them
    recorded_details: Option<serde_json::Value>,
    /// What the team wrote for the seller (`seller_notes`); its internal note is not in here
    note_from_team: Option<String>,
}

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct ExportApplication {
    event: String,
    status: String,
    message: Option<String>,
    answer_from_team: Option<String>,
    #[serde(with = "ms")]
    applied_at: DateTime<Utc>,
}

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct ExportOffer {
    event: String,
    product: String,
    amount: Decimal,
    message: Option<String>,
    status: String,
    #[serde(with = "ms")]
    created_at: DateTime<Utc>,
}

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct ExportQuestion {
    event: String,
    product: String,
    question: String,
    answer: Option<String>,
    #[serde(with = "ms")]
    created_at: DateTime<Utc>,
}

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct ExportReservation {
    event: String,
    name: String,
    pickup_number: Option<i32>,
    items: Vec<String>,
    #[serde(with = "ms")]
    created_at: DateTime<Utc>,
}

/// Items left to a bazaar as a donation (#423)
#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct ExportDonation {
    event: String,
    product: String,
    #[serde(with = "ms_opt")]
    released_at: Option<DateTime<Utc>>,
    #[serde(with = "ms_opt")]
    donated_at: Option<DateTime<Utc>>,
}

/// Passes for somebody else to pick up the unsold items (#420)
#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct ExportPickupPass {
    event: String,
    #[serde(with = "ms")]
    created_at: DateTime<Utc>,
    #[serde(with = "ms")]
    valid_until: DateTime<Utc>,
    #[serde(with = "ms_opt")]
    revoked_at: Option<DateTime<Utc>>,
    #[serde(with = "ms_opt")]
    used_at: Option<DateTime<Utc>>,
    returned_count: Option<i32>,
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct ExportRole {
    event: String,
    role: String,
    #[serde(with = "ms")]
    created_at: DateTime<Utc>,
}

/// A booked time slot, with the account or by its address
#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct ExportTimeSlot {
    event: String,
    purpose: String,
    #[serde(with = "ms")]
    start: DateTime<Utc>,
    #[serde(with = "ms")]
    end: DateTime<Utc>,
    name: Option<String>,
    places: i32,
    #[serde(with = "ms")]
    booked_at: DateTime<Utc>,
    #[serde(with = "ms_opt")]
    arrived_at: Option<DateTime<Utc>>,
}

/// The place bazaars around are watched for (#445)
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct ExportAlert {
    place: String,
    radius_km: i32,
    /// sell, shop or both
    interest: String,
    #[serde(with = "ms")]
    created_at: DateTime<Utc>,
}

/// A task promised or wished for, with the account or through the link by its address (#436)
#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct ExportShift {
    event: String,
    task: String,
    /// Milliseconds, as the plan holds them
    start: i64,
    end: i64,
    /// As given when signing up without an account
    name: Option<String>,
    variant: Option<String>,
    /// false: signed up, but the link in the mail was not used yet
    confirmed: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Export {
    profile: ExportProfile,
    products: Vec<ExportProduct>,
    organized_events: Vec<ExportEvent>,
    sales: Vec<ExportSale>,
    seller_participations: Vec<ExportParticipation>,
    applications: Vec<ExportApplication>,
    offers: Vec<ExportOffer>,
    questions: Vec<ExportQuestion>,
    /// Made without an account, with the address of this one
    reservations: Vec<ExportReservation>,
    donations: Vec<ExportDonation>,
    pickup_passes: Vec<ExportPickupPass>,
    event_roles: Vec<ExportRole>,
    time_slots: Vec<ExportTimeSlot>,
    payout_choices: Vec<payouts::ExportChoice>,
    bazaar_alert: Option<ExportAlert>,
    volunteer_shifts: Vec<ExportShift>,
    export_date: String,
}

/// The own data for download (GDPR, Art. 15 and 20): profile, items, organized events,
/// sales and payouts with the bank details, applications, offers, questions, donations, pickup
/// passes, roles, time slots, volunteer shifts and the place of the bazaar alerts.
async fn get_export_data(ctx: &mut Ctx, _: NoArgs) -> AppResult<Export> {
    let (id, user) = me(ctx).await?;
    let products = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT title, description, price, condition::text AS condition, created_at
         FROM products WHERE vendor_id = $1 ORDER BY created_at",
        id
    );
    let organized_events = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT title, description, location, start_date, end_date, created_at
         FROM events WHERE organizer_id = $1 ORDER BY created_at",
        id
    );
    let sales = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT e.title AS event, COALESCE(pu.product_title, p.title) AS title, pu.total_amount,
                pu.commission_amount, pu.payout_amount, pu.created_at AS sold_at
         FROM purchases pu JOIN events e ON e.id = pu.event_id
         LEFT JOIN products p ON p.id = pu.product_id
         WHERE pu.seller_id = $1 ORDER BY pu.created_at",
        id
    );
    let seller_participations = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT e.title AS event, s.number AS seller_number, s.payout_received, s.payout_amount,
                s.intake_fee, s.private_seller_confirmed_at, s.seller_snapshot AS recorded_details,
                n.text AS note_from_team
         FROM event_sellers s JOIN events e ON e.id = s.event_id
         LEFT JOIN seller_notes n
           ON n.event_id = s.event_id AND n.user_id = s.user_id AND n.audience = 'seller'
         WHERE s.user_id = $1 ORDER BY s.created_at",
        id
    );
    let applications = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT e.title AS event, a.status, a.message, a.answer AS answer_from_team, a.applied_at
         FROM event_applications a JOIN events e ON e.id = a.event_id
         WHERE a.user_id = $1 ORDER BY a.applied_at",
        id
    );
    let offers = sql_as!(fetch_all, ctx.conn(), "SELECT e.title AS event, p.title AS product, o.amount, o.proposed_amount, o.message, o.status::text AS status,
                o.created_at
         FROM product_offers o JOIN events e ON e.id = o.event_id JOIN products p ON p.id = o.product_id
         WHERE o.buyer_id = $1 ORDER BY o.created_at", id);
    let questions = sql_as!(fetch_all, ctx.conn(), "SELECT e.title AS event, p.title AS product, q.question, q.answer, q.created_at
         FROM product_questions q JOIN events e ON e.id = q.event_id JOIN products p ON p.id = q.product_id
         WHERE q.asker_id = $1 ORDER BY q.created_at", id);
    let reservations = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT e.title AS event, r.name, r.number AS pickup_number, r.created_at,
                ARRAY(SELECT title FROM reservation_items i WHERE i.reservation_id = r.id
                      ORDER BY position) AS items
         FROM reservations r JOIN events e ON e.id = r.event_id
         JOIN users u ON lower(btrim(u.email)) = r.email
         WHERE u.id = $1 AND u.email_verified_at IS NOT NULL ORDER BY r.created_at",
        id
    );
    let donations = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT e.title AS event, p.title AS product, ep.donation_released_at AS released_at,
                ep.donated_at
         FROM event_products ep JOIN events e ON e.id = ep.event_id
         JOIN products p ON p.id = ep.product_id
         WHERE p.vendor_id = $1 AND ep.donation_released_at IS NOT NULL
         ORDER BY ep.donation_released_at, ep.id",
        id
    );
    let pickup_passes = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT e.title AS event, w.created_at, w.valid_until, w.revoked_at, w.used_at,
                w.returned_count
         FROM pickup_passes w JOIN events e ON e.id = w.event_id
         WHERE w.user_id = $1 ORDER BY w.created_at",
        id
    );
    let event_roles = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT e.title AS event, r.role::text AS role, r.created_at
         FROM event_roles r JOIN events e ON e.id = r.event_id
         WHERE r.user_id = $1 ORDER BY r.created_at",
        id
    );
    let time_slots = sql_as!(
        fetch_all,
        ctx.conn(),
        r#"SELECT e.title AS event, b.purpose, s.starts AS start, s.ends AS "end", b.name, b.places,
                b.created_at AS booked_at, b.arrived_at
         FROM slot_bookings b JOIN time_slots s ON s.id = b.slot_id JOIN events e ON e.id = b.event_id
         WHERE b.user_id = $1 OR b.email = lower(btrim($2)) ORDER BY b.created_at"#,
        id,
        &user.email
    );
    let payout_choices = payouts::own_choices(ctx, id).await?;
    let bazaar_alert = sql_as!(
        fetch_optional,
        ctx.conn(),
        "SELECT place, radius_km, interest, created_at FROM bazaar_alerts WHERE user_id = $1",
        id
    );
    let volunteer_shifts = sql_as!(
        fetch_all,
        ctx.conn(),
        r#"SELECT * FROM (
             SELECT e.title AS event, t.title AS task, t.starts AS start, t.ends AS "end", v.guest AS name,
               v.variant, true AS confirmed
             FROM volunteer_entries v JOIN volunteer_tasks t ON t.id = v.task_id
             JOIN events e ON e.id = v.event_id LEFT JOIN volunteer_guests g ON g.id = v.guest_id
             WHERE v.user_id = $1 OR g.email = lower(btrim($2))
             UNION ALL
             SELECT e.title, t.title, t.starts, t.ends, g.name, w->>'variant', false
             FROM volunteer_guests g CROSS JOIN jsonb_array_elements(g.wishes) w
             JOIN volunteer_tasks t ON t.id = (w->>'task')::uuid JOIN events e ON e.id = g.event_id
             WHERE g.email = lower(btrim($2))) shifts
           ORDER BY start, task"#,
        id,
        &user.email
    );
    Ok(Export {
        profile: ExportProfile {
            name: user.name,
            email: user.email,
            phone: user.phone,
            first_name: user.first_name,
            last_name: user.last_name,
            street: user.street,
            city: user.city,
            zip_code: user.zip_code,
            country: user.country,
            created_at: user.created_at,
        },
        products,
        organized_events,
        sales,
        seller_participations,
        applications,
        offers,
        questions,
        reservations,
        donations,
        pickup_passes,
        event_roles,
        time_slots,
        payout_choices,
        bazaar_alert,
        volunteer_shifts,
        export_date: Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
    })
}

pub async fn require_e2e(ctx: &mut Ctx) -> AppResult<()> {
    if flags::get(ctx.conn(), flags::E2E_AUTH_SKIP_EMAIL, false).await? {
        Ok(())
    } else {
        Err(AppError::forbidden("E2E_AUTH_DISABLED"))
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct EmailArgs {
    email: String,
}

async fn get_e2e_verification_code(ctx: &mut Ctx, args: EmailArgs) -> AppResult<String> {
    require_e2e(ctx).await?;
    let code: Option<String> = sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT code FROM e2e_auth_tokens WHERE lower(email) = lower($1)",
        &args.email
    );
    code.ok_or_else(|| AppError::not_found("E2E_CODE_NOT_FOUND"))
}

async fn user_by_email(ctx: &mut Ctx, email: &str) -> AppResult<Uuid> {
    let user: Option<Uuid> = sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT id FROM users WHERE lower(email) = lower($1) ORDER BY created_at LIMIT 1",
        email
    );
    user.ok_or_else(|| {
        AppError::coded(
            axum::http::StatusCode::NOT_FOUND,
            "notFound.accountByEmail",
            &[("email", email)],
        )
    })
}

#[derive(Serialize)]
struct Done {
    ok: bool,
}

async fn confirm_email_for_e2e(ctx: &mut Ctx, args: EmailArgs) -> AppResult<Done> {
    require_e2e(ctx).await?;
    let user = user_by_email(ctx, &args.email).await?;
    sql_exec!(
        ctx.conn(),
        "UPDATE users SET is_mail_confirmed = true, email_verified_at = now() WHERE id = $1",
        user
    );
    sql_exec!(
        ctx.conn(),
        "UPDATE auth_accounts SET email_verified = $1 WHERE lower(provider_account_id) = lower($1)",
        &args.email
    );
    ctx.touch(Topic::User(user));
    Ok(Done { ok: true })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct E2eProfileArgs {
    email: String,
    first_name: Option<String>,
    last_name: Option<String>,
    phone: Option<String>,
    street: Option<String>,
    zip_code: Option<String>,
    city: Option<String>,
    country: Option<String>,
}

/// E2E tests: fills the profile, avoiding flaky form interactions.
async fn set_profile_for_e2e(ctx: &mut Ctx, args: E2eProfileArgs) -> AppResult<Done> {
    require_e2e(ctx).await?;
    let user = user_by_email(ctx, &args.email).await?;
    sql_exec!(
        ctx.conn(),
        "UPDATE users SET first_name = $2, last_name = $3, phone = $4, street = $5, zip_code = $6,
           city = $7, country = $8 WHERE id = $1",
        user,
        args.first_name.unwrap_or_else(|| "E2E".into()),
        args.last_name.unwrap_or_else(|| "Onboarding".into()),
        args.phone.unwrap_or_else(|| "+49 123 456789".into()),
        args.street.unwrap_or_else(|| "Musterstraße 1".into()),
        args.zip_code.unwrap_or_else(|| "12345".into()),
        args.city.unwrap_or_else(|| "Musterstadt".into()),
        args.country.unwrap_or_else(|| "DE".into())
    );
    ctx.touch(Topic::User(user));
    Ok(Done { ok: true })
}

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct AdminUser {
    #[serde(rename = "_id")]
    id: Uuid,
    #[serde(rename = "_creationTime", with = "ms")]
    created_at: DateTime<Utc>,
    name: Option<String>,
    email: Option<String>,
    phone: Option<String>,
    status: Option<String>,
    system_role: Option<String>,
    #[serde(with = "ms_opt")]
    last_login_at: Option<DateTime<Utc>>,
    is_walk_in: bool,
}

async fn list_users_for_admin(ctx: &mut Ctx, _: NoArgs) -> AppResult<Vec<AdminUser>> {
    require_admin(ctx).await?;
    ctx.read(Topic::Admin);
    Ok(sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT id, created_at, name, email, phone, status::text AS status,
                system_role::text AS system_role, last_login_at,
                managed_by_event_id IS NOT NULL AS is_walk_in
         FROM users WHERE anonymized_at IS NULL ORDER BY created_at, id"
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct StatusArgs {
    user_id: Id,
    status: UserStatus,
}

#[derive(Deserialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
enum UserStatus {
    NotVerified,
    Active,
    Inactive,
    Deleted,
    Banned,
}

impl UserStatus {
    fn as_str(self) -> &'static str {
        match self {
            Self::NotVerified => "notVerified",
            Self::Active => "active",
            Self::Inactive => "inactive",
            Self::Deleted => "deleted",
            Self::Banned => "banned",
        }
    }
}

/// Admins set the status of a user; banning or deleting ends the user's sessions.
async fn set_user_status_for_admin(ctx: &mut Ctx, args: StatusArgs) -> AppResult<Done> {
    let admin = require_admin(ctx).await?;
    let user = args.user_id.0;
    if admin == user && args.status == UserStatus::Banned {
        return Err(AppError::bad_request("moderation.noBanSelf"));
    }
    // Only the status: deleting for good, with its checks, is users.deleteUserForAdmin.
    // Any other status ends a pending deletion.
    let updated = sql_exec!(
        ctx.conn(),
        "UPDATE users SET status = $2::user_status,
           deletion_requested_at = CASE WHEN $2 = 'deleted' THEN deletion_requested_at END
         WHERE id = $1 AND anonymized_at IS NULL",
        user,
        args.status.as_str()
    );
    if updated.rows_affected() == 0 {
        return Err(AppError::not_found("notFound.user"));
    }
    if matches!(args.status, UserStatus::Banned | UserStatus::Deleted) {
        revoke_sessions(ctx.conn(), user).await?;
    }
    ctx.touch(Topic::User(user));
    ctx.touch(Topic::Admin);
    Ok(Done { ok: true })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LocaleArgs {
    locale: Locale,
}

/// The language the user chose; emails to them use it as well.
async fn set_my_locale(ctx: &mut Ctx, args: LocaleArgs) -> AppResult<()> {
    let Some(id) = ctx.user else { return Ok(()) };
    sql_exec!(
        ctx.conn(),
        "UPDATE users SET locale = $2 WHERE id = $1",
        id,
        args.locale
    );
    ctx.touch(Topic::User(id));
    Ok(())
}

/// Makes an existing user administrator: `bazarpro-backend run users.makeAdmin '{"email":"…"}'`
async fn make_admin(ctx: &mut Ctx, args: EmailArgs) -> AppResult<String> {
    let email = args.email.trim().to_owned();
    let user = user_by_email(ctx, &email).await?;
    sql_exec!(
        ctx.conn(),
        "UPDATE users SET system_role = 'admin' WHERE id = $1",
        user
    );
    ctx.touch(Topic::User(user));
    Ok(format!("{email} ist jetzt Administrator."))
}

/// On every start of a self-hosted instance: makes the verified account with ADMIN_EMAIL
/// administrator. Until it exists, sign-up promotes it later (auth::users).
async fn promote_configured_admin_on_start(ctx: &mut Ctx, _: NoArgs) -> AppResult<String> {
    let Some(email) = ctx.state.config.admin_email.clone() else {
        return Ok("ADMIN_EMAIL ist nicht gesetzt.".to_owned());
    };
    // Imported addresses keep how they were typed; .env may differ in case
    let user: Option<(Uuid, Option<bool>)> = sql_as!(
        fetch_optional,
        ctx.conn(),
        "SELECT id, is_mail_confirmed FROM users WHERE lower(email) = lower($1)
         ORDER BY email = $1 DESC, created_at LIMIT 1",
        &email
    );
    match user {
        Some((id, Some(true))) => {
            let config = ctx.state.config.clone();
            promote_configured_admin(ctx.conn(), &config, id, &email).await?;
            ctx.touch(Topic::User(id));
            Ok(format!("{email} ist Administrator."))
        }
        _ => Ok(format!(
            "{email} wird Administrator, sobald sich das Konto registriert und die E-Mail bestätigt."
        )),
    }
}
