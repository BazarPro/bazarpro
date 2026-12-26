//! The event team without internet. Intake actions done offline are replayed through the
//! same functions once the app is online again (`offline.replay`); what the backend
//! refuses then becomes a failed action the team settles. The seller's ID QR code carries
//! a time-based code (TOTP, RFC 6238 with SHA-256) that phone and team devices compute
//! without connection, with a key per user and event (event_key). The event's key version
//! is raised when someone leaves its team, so their devices make no valid codes after.

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use chrono::{DateTime, Utc};
use hmac::{Hmac, KeyInit, Mac};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use serde_with::skip_serializing_none;
use sha2::Sha256;
use uuid::Uuid;

use super::event_roles::{Permission, Role, has_role_or_admin, require_permission, require_team};
use crate::error::{AppError, AppResult};
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::{Id, ms, ms_opt};

pub fn register(registry: &mut Registry) {
    register!(registry, Mutation "offline.replay" => replay);
    register!(registry, Query "offline.getFailedActions" => get_failed_actions);
    register!(registry, Mutation "offline.resolveFailedAction" => resolve_failed_action);
    register!(registry, Mutation "offline.ensureCheckInSecret" => ensure_check_in_secret);
    register!(registry, Mutation "offline.getCheckInSecretsForEvent" => get_check_in_secrets_for_event);
    register!(registry, Mutation "offline.renewCheckInKeys" => renew_check_in_keys_for_event);
    register!(registry, Query "offline.getOwnCheckInVersions" => get_own_check_in_versions);
    register!(registry, Query "offline.getPreparationStamp" => get_preparation_stamp);
}

/// What the app may do offline and replay: intake actions that set a state, so doing
/// them later still means what the team did.
const REPLAYABLE: &[&str] = &[
    "eventProducts.updateProductStatus",
    "eventProducts.setEventProductNote",
    "eventProducts.markAllVendorProductsAvailable",
];
/// Actions per replay call; the app sends its queue in batches of this size.
const MAX_ACTIONS: usize = 100;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Action {
    id: Id,
    name: String,
    args: Value,
    label: String,
    #[serde(with = "ms")]
    done_at: DateTime<Utc>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ReplayArgs {
    event_id: Id,
    actions: Vec<Action>,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Replayed {
    id: Uuid,
    /// False when an earlier call already did it
    done_now: bool,
    /// Error code when the backend refused it
    error: Option<String>,
}

/// Replays the offline actions of the team in order, each once however often it is sent.
/// An action the backend refuses does not stop the others: it is recorded with its error
/// and nothing of it stays.
async fn replay(ctx: &mut Ctx, args: ReplayArgs) -> AppResult<Vec<Replayed>> {
    let user = ctx.require_user()?;
    let event = args.event_id.0;
    require_team(ctx, event).await?;
    if args.actions.len() > MAX_ACTIONS {
        return Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "offline.tooMany",
            &[("max", &MAX_ACTIONS.to_string())],
        ));
    }
    let mut result = Vec::with_capacity(args.actions.len());
    for action in args.actions {
        let id = action.id.0;
        let known: Option<Option<String>> = sql_scalar!(
            fetch_optional,
            ctx.conn(),
            "SELECT error FROM offline_actions WHERE id = $1",
            id
        );
        if let Some(error) = known {
            result.push(Replayed {
                id,
                done_now: false,
                error,
            });
            continue;
        }
        let refused = if !REPLAYABLE.contains(&action.name.as_str()) {
            Some(Refusal::of(AppError::bad_request("offline.notReplayable")))
        } else if !targets_event(ctx, &action.args, event).await? {
            // Stored and shown at this bazaar, so it must be about one of its items
            Some(Refusal::of(AppError::bad_request("offline.wrongEvent")))
        } else {
            sql_exec!(ctx.conn(), "SAVEPOINT offline_action");
            match ctx
                .call(Some(user), &action.name, action.args.clone())
                .await
            {
                Ok(_) => {
                    sql_exec!(ctx.conn(), "RELEASE SAVEPOINT offline_action");
                    None
                }
                // A conflict with a parallel mutation: the whole call is retried
                Err(err) if crate::rpc::is_conflict(&err) => return Err(err),
                // Refused like online (withdrawn item, paid-out seller): undo what it did.
                // Also an unexpected error, else it would hold up the queue behind it.
                Err(err) => {
                    sql_exec!(ctx.conn(), "ROLLBACK TO SAVEPOINT offline_action");
                    if err.code().is_none() {
                        tracing::error!(function = %action.name, error = %err, "offline action failed");
                    }
                    Some(Refusal::of(err))
                }
            }
        };
        sql_exec!(
            ctx.conn(),
            "INSERT INTO offline_actions (id, event_id, user_id, name, args, label, done_at,
               error, error_message, error_params, error_cause)
             VALUES ($1, $2, $3, $4, $5, $6, LEAST($7, now()), $8, $9, $10, $11)",
            id,
            event,
            user,
            &action.name,
            &action.args,
            &action.label,
            action.done_at,
            refused.as_ref().map(|r| r.code),
            refused.as_ref().map(|r| &r.message),
            refused.as_ref().map(|r| &r.params),
            refused.as_ref().and_then(|r| r.cause.as_ref())
        );
        if refused.is_some() {
            ctx.touch(Topic::Event(event));
        }
        result.push(Replayed {
            id,
            done_now: true,
            error: refused.map(|r| r.code.to_owned()),
        });
    }
    Ok(result)
}

/// Why the backend refused an offline action: the error code with its parameters, which
/// the app translates, and the German text for logs and rows from before.
struct Refusal {
    code: &'static str,
    message: String,
    params: Value,
    cause: Option<Value>,
}

impl Refusal {
    /// Errors without code (a bug, not a refusal) become offline.failed.
    fn of(err: AppError) -> Self {
        match (err.code(), err.message(), err.params()) {
            (Some(code), Some(message), Some((params, cause))) => Self {
                code,
                message: message.to_owned(),
                params: Value::Object(params.clone()),
                cause: cause.cloned(),
            },
            _ => Self::of(AppError::coded(
                axum::http::StatusCode::INTERNAL_SERVER_ERROR,
                "offline.failed",
                &[],
            )),
        }
    }
}

/// Whether the replayable action is about `event`: its `eventId`, or the event of its
/// `eventProductId`. One of an unknown item passes, the function refuses it.
async fn targets_event(ctx: &mut Ctx, args: &Value, event: Uuid) -> AppResult<bool> {
    let id = |key: &str| {
        args.get(key)
            .and_then(Value::as_str)
            .and_then(|id| Uuid::parse_str(id).ok())
    };
    if let Some(target) = id("eventId") {
        return Ok(target == event);
    }
    let Some(relation) = id("eventProductId") else {
        return Ok(false);
    };
    let target: Option<Uuid> = sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT event_id FROM event_products WHERE id = $1",
        relation
    );
    Ok(target.is_none_or(|target| target == event))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventArgs {
    event_id: Id,
}

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct FailedAction {
    #[serde(rename = "_id")]
    id: Uuid,
    name: String,
    label: String,
    error: String,
    /// The German text, for rows from before error_params
    error_message: String,
    /// Parameters of the error code, for the app's text
    error_params: Option<Value>,
    /// The error of the item when the error is about more (AppError::with_cause)
    error_cause: Option<Value>,
    #[serde(with = "ms")]
    done_at: DateTime<Utc>,
    /// Who did it on the device
    user_name: Option<String>,
    #[serde(with = "ms_opt")]
    resolved_at: Option<DateTime<Utc>>,
}

/// Offline actions the backend refused, open ones first. Event team only.
async fn get_failed_actions(ctx: &mut Ctx, args: EventArgs) -> AppResult<Vec<FailedAction>> {
    require_team(ctx, args.event_id.0).await?;
    ctx.read(Topic::Event(args.event_id.0));
    Ok(sql_as!(fetch_all, ctx.conn(), "SELECT a.id, a.name, a.label, a.error, COALESCE(a.error_message, a.error) AS error_message,
                a.error_params, a.error_cause, a.done_at, u.name AS user_name, a.resolved_at
         FROM offline_actions a LEFT JOIN users u ON u.id = a.user_id
         WHERE a.event_id = $1 AND a.error IS NOT NULL
         ORDER BY a.resolved_at IS NOT NULL, a.done_at", args.event_id.0))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ActionArgs {
    action_id: Id,
}

#[derive(Serialize)]
struct Success {
    success: bool,
}

/// The team settled a refused offline action by hand.
async fn resolve_failed_action(ctx: &mut Ctx, args: ActionArgs) -> AppResult<Success> {
    let user = ctx.require_user()?;
    let event: Uuid = sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT event_id FROM offline_actions WHERE id = $1 AND error IS NOT NULL",
        args.action_id.0
    )
    .ok_or_else(|| AppError::not_found("notFound.content"))?;
    require_permission(ctx, event, Permission::Payout).await?;
    sql_exec!(
        ctx.conn(),
        "UPDATE offline_actions SET resolved_at = now(), resolved_by = $2
         WHERE id = $1 AND resolved_at IS NULL",
        args.action_id.0,
        user
    );
    ctx.touch(Topic::Event(event));
    Ok(Success { success: true })
}

// --- the time-based code of the ID QR code

/// Seconds a code is valid for; the app shows the next one in time.
pub const TOTP_STEP_SECONDS: i64 = 30;
/// Codes before and after the current one that still count: clocks of phones differ.
pub const TOTP_WINDOW: i64 = 2;
const TOTP_DIGITS: u32 = 8;

/// The code of `secret` for time step `counter` (RFC 4226 dynamic truncation).
pub fn totp(secret: &[u8], counter: u64) -> String {
    let mut mac = Hmac::<Sha256>::new_from_slice(secret).expect("HMAC takes keys of any length");
    mac.update(&counter.to_be_bytes());
    let hash = mac.finalize().into_bytes();
    let offset = (hash[hash.len() - 1] & 0x0f) as usize;
    let binary = u32::from_be_bytes([
        hash[offset] & 0x7f,
        hash[offset + 1],
        hash[offset + 2],
        hash[offset + 3],
    ]);
    format!(
        "{:0width$}",
        binary % 10u32.pow(TOTP_DIGITS),
        width = TOTP_DIGITS as usize
    )
}

/// Whether `code` is the code of `secret` now, give or take TOTP_WINDOW steps.
pub fn totp_matches(secret: &[u8], code: &str, now: DateTime<Utc>) -> bool {
    let step = now.timestamp() / TOTP_STEP_SECONDS;
    (step - TOTP_WINDOW..=step + TOTP_WINDOW)
        .filter(|counter| *counter >= 0)
        .any(|counter| totp(secret, counter as u64) == code)
}

/// The key of the user's codes for one event in the event's key `version`. The team's
/// devices only get these, so a helper of one bazaar cannot make valid codes for another
/// one, nor for it once the version was raised.
pub fn event_key(secret: &[u8], event: Uuid, version: i32) -> Vec<u8> {
    let mut mac = Hmac::<Sha256>::new_from_slice(secret).expect("HMAC takes keys of any length");
    mac.update(event.as_bytes());
    mac.update(&version.to_be_bytes());
    mac.finalize().into_bytes().to_vec()
}

/// The current key version of the event; 0 for an unknown one.
pub async fn check_in_key_version(ctx: &mut Ctx, event: Uuid) -> sqlx::Result<i32> {
    Ok(sql_scalar!(
        fetch_optional,
        ctx.conn(),
        "SELECT check_in_key_version FROM events WHERE id = $1",
        event
    )
    .unwrap_or(0))
}

/// New keys for the ID codes at the event: the old ones, also those on the devices of a
/// former helper, make no valid codes any more. The phones of the sellers and the team's
/// devices fetch the new ones while online (getOwnCheckInVersions, getPreparationStamp).
pub async fn renew_check_in_keys(ctx: &mut Ctx, event: Uuid) -> sqlx::Result<()> {
    sql_exec!(
        ctx.conn(),
        "UPDATE events SET check_in_key_version = check_in_key_version + 1 WHERE id = $1",
        event
    );
    let sellers: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT user_id FROM event_roles WHERE event_id = $1 AND role = 'seller'",
        event
    );
    for seller in sellers {
        ctx.touch(Topic::User(seller));
    }
    ctx.touch(Topic::Event(event));
    Ok(())
}

/// Whether one of `codes` (the phone shows one per bazaar, joined by ".") is the user's
/// code for `event` now. More codes than the phone shows, or ones of another length, are
/// refused: each costs a few HMACs, and many would be guessing.
pub fn event_code_matches(
    secret: &[u8],
    event: Uuid,
    version: i32,
    codes: &str,
    now: DateTime<Utc>,
) -> bool {
    let codes: Vec<&str> = codes.split('.').collect();
    let well_formed = |code: &&str| {
        code.len() == TOTP_DIGITS as usize && code.bytes().all(|b| b.is_ascii_digit())
    };
    if codes.len() > MAX_OWN_EVENTS as usize || !codes.iter().all(well_formed) {
        return false;
    }
    let key = event_key(secret, event, version);
    codes.iter().any(|code| totp_matches(&key, code, now))
}

/// The keys of the users, made on first use. Only users without one are written: an
/// update of every row would make a new version of each and conflict with their
/// profile changes.
async fn check_in_secrets(ctx: &mut Ctx, users: &[Uuid]) -> AppResult<Vec<(Uuid, Vec<u8>)>> {
    let missing: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT id FROM users WHERE id = ANY($1) AND check_in_secret IS NULL",
        users
    );
    if !missing.is_empty() {
        let fresh: Vec<Vec<u8>> = missing
            .iter()
            .map(|_| rand::random::<[u8; 20]>().to_vec())
            .collect();
        sql_exec!(
            ctx.conn(),
            "UPDATE users u SET check_in_secret = COALESCE(u.check_in_secret, f.secret)
             FROM unnest($1::uuid[], $2::bytea[]) AS f (id, secret) WHERE u.id = f.id",
            &missing,
            &fresh
        );
    }
    Ok(sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT id, check_in_secret FROM users WHERE id = ANY($1) AND check_in_secret IS NOT NULL",
        users
    ))
}

/// Bazaars the phone shows a code for at once; each makes the QR code denser.
const MAX_OWN_EVENTS: i64 = 4;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct EventCheckInKey {
    event_id: Uuid,
    /// The event's key version, to see when the key is outdated
    version: i32,
    /// Base64url without padding
    secret: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OwnCheckInKeys {
    user_id: Uuid,
    /// One per running or coming bazaar the user sells at, the next first
    keys: Vec<EventCheckInKey>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NoArgs {}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct OwnCheckInVersion {
    event_id: Uuid,
    version: i32,
}

/// The running or coming bazaars the user sells at, the next first, with their key version.
/// Rejected, pending, unpublished or hidden ones take no place (events::is_live): four of them
/// starting earlier would push out the one running today.
async fn own_check_in_events(ctx: &mut Ctx, user: Uuid) -> sqlx::Result<Vec<OwnCheckInVersion>> {
    sqlx::query_as(
        "SELECT e.id AS event_id, e.check_in_key_version AS version
         FROM events e JOIN event_roles r ON r.event_id = e.id
         WHERE r.user_id = $1 AND r.role = 'seller' AND e.end_date >= now()
           AND e.hidden_at IS NULL
           AND (NOT e.held_back OR e.publish_at <= now())
           AND (e.approval_status = 'approved'
                OR (e.approval_status IS NULL AND e.is_approved IS DISTINCT FROM false))
         ORDER BY e.start_date, e.id LIMIT $2",
    )
    .bind(user)
    .bind(MAX_OWN_EVENTS)
    .fetch_all(ctx.conn())
    .await
}

/// The own keys, kept by the app so the ID QR code works offline.
async fn ensure_check_in_secret(ctx: &mut Ctx, _: NoArgs) -> AppResult<OwnCheckInKeys> {
    let user = ctx.require_user()?;
    let events = own_check_in_events(ctx, user).await?;
    let keys = match check_in_secrets(ctx, &[user]).await?.pop() {
        Some((_, secret)) => events
            .into_iter()
            .map(|event| EventCheckInKey {
                event_id: event.event_id,
                version: event.version,
                secret: URL_SAFE_NO_PAD.encode(event_key(&secret, event.event_id, event.version)),
            })
            .collect(),
        None => Vec::new(),
    };
    Ok(OwnCheckInKeys {
        user_id: user,
        keys,
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct CheckInSecret {
    user_id: Uuid,
    /// The key for this event (event_key), base64url without padding
    secret: String,
}

/// The keys of every seller of the event for this event, for the team's devices to
/// recognise ID QR codes offline. A mutation: sellers who never opened their ID get
/// their key now, so it is the one their phone fetches later.
async fn get_check_in_secrets_for_event(
    ctx: &mut Ctx,
    args: EventArgs,
) -> AppResult<Vec<CheckInSecret>> {
    let event = args.event_id.0;
    require_team(ctx, event).await?;
    let sellers: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT DISTINCT user_id FROM event_roles WHERE event_id = $1 AND role = 'seller'",
        event
    );
    let version = check_in_key_version(ctx, event).await?;
    Ok(check_in_secrets(ctx, &sellers)
        .await?
        .into_iter()
        .map(|(seller, secret)| CheckInSecret {
            user_id: seller,
            secret: URL_SAFE_NO_PAD.encode(event_key(&secret, event, version)),
        })
        .collect())
}

/// The organizer renews the keys of the ID codes at the event, e.g. when a team device
/// got lost. Leaving the team does it on its own.
async fn renew_check_in_keys_for_event(ctx: &mut Ctx, args: EventArgs) -> AppResult<Success> {
    let user = ctx.require_user()?;
    let event = args.event_id.0;
    if !has_role_or_admin(ctx.conn(), event, user, Role::Organizer).await? {
        return Err(AppError::forbidden("auth.forbidden"));
    }
    renew_check_in_keys(ctx, event).await?;
    Ok(Success { success: true })
}

/// The bazaars the phone shows a code for, with their key versions: when they differ from
/// the kept keys (joined a bazaar, keys renewed), the app fetches them again.
async fn get_own_check_in_versions(ctx: &mut Ctx, _: NoArgs) -> AppResult<Vec<OwnCheckInVersion>> {
    let user = ctx.require_user()?;
    ctx.read(Topic::User(user));
    Ok(own_check_in_events(ctx, user).await?)
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct PreparationStamp {
    /// Changes with the sellers and the key version: the device needs the keys again
    keys: String,
    /// Changes with the items of the event: the device lacks the pages of new ones
    products: String,
}

/// What the offline copy of the event depends on, for the team's devices to see when
/// theirs is outdated. Event team only.
async fn get_preparation_stamp(ctx: &mut Ctx, args: EventArgs) -> AppResult<PreparationStamp> {
    let event = args.event_id.0;
    require_team(ctx, event).await?;
    ctx.read(Topic::Event(event));
    sql_as!(
        fetch_optional,
        ctx.conn(),
        "SELECT md5(e.check_in_key_version || ':' || COALESCE((
                  SELECT string_agg(DISTINCT r.user_id::text, ',' ORDER BY r.user_id::text)
                  FROM event_roles r
                  WHERE r.event_id = e.id AND r.role = 'seller'), '')) AS keys,
                md5(COALESCE((
                  SELECT string_agg(ep.product_id::text, ',' ORDER BY ep.product_id)
                  FROM event_products ep WHERE ep.event_id = e.id), '')) AS products
         FROM events e WHERE e.id = $1",
        event
    )
    .ok_or_else(|| AppError::not_found("notFound.event"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codes_follow_rfc_6238_with_sha256() {
        // RFC 6238 appendix B, SHA-256 seed, T = 59 s → counter 1
        let seed = b"12345678901234567890123456789012";
        assert_eq!(totp(seed, 1), "46119246");
        assert_eq!(totp(seed, 1111111109 / 30), "68084774");
    }

    #[test]
    fn a_code_counts_for_a_minute_around_now() {
        let secret = b"geheim";
        let now = DateTime::from_timestamp(1_800_000_000, 0).unwrap();
        let code = totp(secret, (now.timestamp() / TOTP_STEP_SECONDS) as u64);
        assert!(totp_matches(secret, &code, now));
        assert!(totp_matches(
            secret,
            &code,
            now + chrono::Duration::seconds(55)
        ));
        assert!(!totp_matches(
            secret,
            &code,
            now + chrono::Duration::seconds(120)
        ));
        assert!(!totp_matches(secret, "00000000", now));
    }

    #[test]
    fn only_as_many_codes_as_the_phone_shows_count() {
        let secret = b"geheim";
        let event = Uuid::new_v4();
        let now = DateTime::from_timestamp(1_800_000_000, 0).unwrap();
        let code = totp(
            &event_key(secret, event, 0),
            (now.timestamp() / TOTP_STEP_SECONDS) as u64,
        );
        let wrong = "00000000.".repeat(MAX_OWN_EVENTS as usize - 1);
        assert!(event_code_matches(
            secret,
            event,
            0,
            &format!("{wrong}{code}"),
            now
        ));
        assert!(!event_code_matches(
            secret,
            event,
            0,
            &format!("{wrong}00000000.{code}"),
            now
        ));
        assert!(!event_code_matches(
            secret,
            event,
            0,
            &format!("{code}.123"),
            now
        ));
        // The code of another bazaar does not count here
        assert!(!event_code_matches(secret, Uuid::new_v4(), 0, &code, now));
        // Nor the code of the old keys once they were renewed
        assert!(!event_code_matches(secret, event, 1, &code, now));
    }
}
