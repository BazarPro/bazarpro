//! Sign-in with password, `signIn('password', { flow, … })` of the login pages: sign-up,
//! sign-in, email confirmation and password reset as one endpoint.

use axum::Json;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum_extra::extract::CookieJar;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::PgConnection;
use uuid::Uuid;

use super::password;
use super::rate_limit::{self, Attempt, Client};
use super::session::{self, AuthUser};
use super::users::{
    Profile, SignInKind, create_or_update_user, ensure_active, ensure_login_enabled,
    normalize_email,
};
use crate::AppState;
use crate::demo;
use crate::error::{AppError, AppResult};
use crate::i18n::Locale;
use crate::mail::{self, VerificationMail};
use crate::realtime::{self, Topic};

pub const PROVIDER: &str = "password";
/// Codes for sign-up confirmation and password reset
const OTP_PROVIDER: &str = "smtp-otp";
const OTP_VALID_MINUTES: i32 = 15;
/// Wrong guesses after which a code is no longer accepted, from whomever they come. With
/// the 10 code mails per hour an address gets, nobody finds a 6-digit code by trying;
/// every flow that sends a code to an existing account has to ask `may_send_code` first.
const MAX_CODE_GUESSES: i32 = 5;

#[derive(Debug, Deserialize)]
#[serde(tag = "flow", rename_all_fields = "camelCase")]
pub enum PasswordRequest {
    #[serde(rename = "signUp")]
    SignUp {
        email: String,
        password: String,
        name: Option<String>,
        /// The verification email goes out in the language of the app
        locale: Option<String>,
        redirect_to: Option<String>,
    },
    #[serde(rename = "signIn")]
    SignIn {
        email: String,
        password: String,
        redirect_to: Option<String>,
    },
    /// With `code`: confirms the address. Without: sends a new code.
    #[serde(rename = "email-verification")]
    EmailVerification {
        email: String,
        code: Option<String>,
        redirect_to: Option<String>,
    },
    #[serde(rename = "reset")]
    Reset {
        email: String,
        redirect_to: Option<String>,
    },
    #[serde(rename = "reset-verification")]
    ResetVerification {
        email: String,
        code: String,
        new_password: String,
    },
    /// Brings a deleted account back within the grace period; the address is confirmed
    /// again at the next sign-in.
    #[serde(rename = "reactivate")]
    Reactivate { email: String, password: String },
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SignInResult {
    /// false: a code was sent and has to be entered first
    pub signing_in: bool,
    /// Only for the mobile app, which sends it as bearer token
    #[serde(skip_serializing_if = "Option::is_none")]
    pub token: Option<String>,
}

/// What a flow did; the handler turns a session into the cookie.
pub enum Outcome {
    CodeSent,
    Reactivated,
    SignedIn { token: String },
}

pub async fn handler(
    State(state): State<AppState>,
    headers: HeaderMap,
    client: Client,
    jar: CookieJar,
    Json(request): Json<PasswordRequest>,
) -> AppResult<(CookieJar, Json<SignInResult>)> {
    let outcome = run(&state, request, &client).await?;
    let waiting = SignInResult {
        signing_in: false,
        token: None,
    };
    Ok(match outcome {
        Outcome::CodeSent | Outcome::Reactivated => (jar, Json(waiting)),
        Outcome::SignedIn { token } => signed_in(&state, &headers, jar, token),
    })
}

/// The new session as cookie, or for the mobile app as token in the answer.
pub fn signed_in(
    state: &AppState,
    headers: &HeaderMap,
    jar: CookieJar,
    token: String,
) -> (CookieJar, Json<SignInResult>) {
    let app = session::is_app(headers);
    let result = SignInResult {
        signing_in: true,
        token: app.then(|| token.clone()),
    };
    if app {
        (jar, Json(result))
    } else {
        (jar.add(session::cookie(&state.config, token)), Json(result))
    }
}

fn invalid_credentials() -> AppError {
    AppError::coded(StatusCode::UNAUTHORIZED, "INVALID_CREDENTIALS", &[])
}

fn invalid_code() -> AppError {
    AppError::coded(StatusCode::BAD_REQUEST, "INVALID_CODE", &[])
}

fn invalid_password() -> AppError {
    AppError::coded(StatusCode::BAD_REQUEST, "INVALID_PASSWORD", &[])
}

struct Account {
    id: Uuid,
    user_id: Uuid,
    secret: Option<String>,
    email_verified: bool,
}

async fn find_account(conn: &mut PgConnection, email: &str) -> sqlx::Result<Option<Account>> {
    let row: Option<(Uuid, Uuid, Option<String>, bool)> = sql_as!(
        fetch_optional,
        conn,
        "SELECT id, user_id, secret, email_verified IS NOT NULL FROM auth_accounts
         WHERE provider = $1 AND lower(provider_account_id) = lower($2)
         ORDER BY provider_account_id = $2 DESC, created_at LIMIT 1",
        PROVIDER,
        email
    );
    Ok(row.map(|(id, user_id, secret, email_verified)| Account {
        id,
        user_id,
        secret,
        email_verified,
    }))
}

fn code_hash(code: &str) -> Vec<u8> {
    Sha256::digest(code.trim().as_bytes()).to_vec()
}

/// Replaces the account's code with a new one and sends it.
async fn send_code(
    conn: &mut PgConnection,
    account_id: Uuid,
    email: &str,
    reset: bool,
    redirect_to: Option<String>,
) -> anyhow::Result<()> {
    let code = rand::random_range(100_000..1_000_000).to_string();
    sql_exec!(
        &mut *conn,
        "INSERT INTO verification_codes (account_id, provider, code_hash, expires_at)
         VALUES ($1, $2, $3, now() + make_interval(mins => $4))
         ON CONFLICT (account_id) DO UPDATE SET
           code_hash = EXCLUDED.code_hash, created_at = now(), expires_at = EXCLUDED.expires_at,
           failed_attempts = 0",
        account_id,
        OTP_PROVIDER,
        code_hash(&code),
        OTP_VALID_MINUTES
    );
    mail::queue_verification(
        conn,
        VerificationMail {
            to: email.to_owned(),
            code,
            reset,
            redirect_to: redirect_to.map(|path| safe_redirect(&path)),
        },
    )
    .await
}

/// Whether another code mail may go to the address, so nobody can flood an inbox: 10 per
/// hour, counted for unknown addresses too, so the limit does not reveal which exist.
/// On the pool, before the transaction of the flow.
async fn may_send_code(state: &AppState, email: &str) -> AppResult<bool> {
    let identifier = format!("codeMail:{email}");
    let allowed =
        rate_limit::try_consume(&state.db, &identifier, rate_limit::GUESSES_PER_HOUR).await?;
    if !allowed {
        tracing::info!("code mail limit reached");
    }
    Ok(allowed)
}

/// Whether `code` is the one sent to the address. A wrong guess is counted on the code,
/// and after `MAX_CODE_GUESSES` the code is refused even if right. Counting and comparing
/// are one statement, so parallel guesses do not get more tries. On the pool, before the
/// transaction of the flow: the count stays although the flow fails.
async fn claim_code(state: &AppState, email: &str, code: &str) -> AppResult<Account> {
    let mut conn = state.db.acquire().await?;
    let account = find_account(&mut conn, email)
        .await?
        .ok_or_else(invalid_code)?;
    let matches: Option<bool> = sql_scalar!(
        fetch_optional,
        &mut *conn,
        "UPDATE verification_codes
         SET failed_attempts = failed_attempts + (code_hash <> $2)::int
         WHERE account_id = $1 AND expires_at > now() AND failed_attempts < $3
         RETURNING code_hash = $2",
        account.id,
        code_hash(code),
        MAX_CODE_GUESSES
    );
    match matches {
        Some(true) => Ok(account),
        _ => Err(invalid_code()),
    }
}

/// Uses up the code `claim_code` accepted; confirms the address of account and user.
async fn confirm_code(
    state: &AppState,
    conn: &mut PgConnection,
    account: Account,
    email: &str,
    code: &str,
) -> AppResult<Account> {
    let used = sql_exec!(
        &mut *conn,
        "DELETE FROM verification_codes
         WHERE account_id = $1 AND code_hash = $2 AND expires_at > now()",
        account.id,
        code_hash(code)
    );
    if used.rows_affected() == 0 {
        return Err(invalid_code());
    }
    sql_exec!(
        &mut *conn,
        "UPDATE auth_accounts SET email_verified = $2 WHERE id = $1",
        account.id,
        email
    );
    let profile = Profile {
        email: Some(email.to_owned()),
        ..Profile::default()
    };
    create_or_update_user(
        conn,
        &state.config,
        Some(account.user_id),
        SignInKind::Verification,
        &profile,
    )
    .await?;
    Ok(Account {
        email_verified: true,
        ..account
    })
}

/// Only paths inside the app, so links in emails cannot lead elsewhere.
pub fn safe_redirect(path: &str) -> String {
    if path.starts_with('/') && !path.starts_with("//") && !path.contains('\\') {
        path.to_owned()
    } else {
        "/".to_owned()
    }
}

fn too_many_attempts() -> AppError {
    AppError::too_many_requests("TOO_MANY_FAILED_ATTEMPTS")
}

impl PasswordRequest {
    /// Takes the attempt of a flow that checks a secret; None for the other flows.
    async fn attempt(&self, state: &AppState, client: &Client) -> AppResult<Option<Attempt>> {
        let attempt = match self {
            Self::SignIn { email, .. } | Self::Reactivate { email, .. } => {
                Attempt::password(&state.db, &normalize_email(email), client).await?
            }
            Self::EmailVerification {
                email,
                code: Some(_),
                ..
            }
            | Self::ResetVerification { email, .. } => {
                Attempt::code(&state.db, &normalize_email(email), client).await?
            }
            _ => return Ok(None),
        };
        attempt.map(Some).ok_or_else(too_many_attempts)
    }
}

/// Runs a flow with the rate limit around it. The attempt is taken before and settled
/// after the flow's transaction, so a request never holds two connections: with as many
/// parallel sign-ins as pool connections, all would wait for a second one.
pub async fn run(
    state: &AppState,
    request: PasswordRequest,
    client: &Client,
) -> AppResult<Outcome> {
    let attempt = request.attempt(state, client).await?;
    let result = run_flow(state, request, client).await;
    if let Some(attempt) = attempt {
        match &result {
            Ok(_) => attempt.succeeded(&state.db).await?,
            // The wrong guess stays counted
            Err(err) if matches!(err.code(), Some("INVALID_CREDENTIALS" | "INVALID_CODE")) => {}
            Err(_) => attempt.not_counted(&state.db).await?,
        }
    }
    result
}

async fn run_flow(
    state: &AppState,
    request: PasswordRequest,
    client: &Client,
) -> AppResult<Outcome> {
    // Password hashing takes a moment of CPU: it happens before the transaction, so a
    // connection of the pool is only held for the database work
    let (outcome, tx) = match request {
        PasswordRequest::SignUp {
            email,
            password,
            name,
            locale,
            redirect_to,
        } => {
            let email = normalize_email(&email);
            if !password::is_valid(&password) {
                return Err(invalid_password());
            }
            // Before the hashing: a refused sign-up costs no CPU, user row or mail
            if !rate_limit::may_sign_up(&state.db, client).await? {
                tracing::info!("sign-up limit reached");
                return Err(AppError::too_many_requests("account.tooManySignUps"));
            }
            let secret = password::hash(password).await?;
            let mut tx = state.db.begin().await?;
            if find_account(&mut tx, &email).await?.is_some() {
                return Err(AppError::coded(
                    StatusCode::CONFLICT,
                    "ACCOUNT_ALREADY_EXISTS",
                    &[],
                ));
            }
            let profile = Profile {
                email: Some(email.clone()),
                name,
                locale: locale.as_deref().and_then(Locale::parse),
                ..Profile::default()
            };
            // Never linked to the signed-in user: the address is not confirmed yet, and
            // confirming it later would make whoever signed up here its owner
            let user_id = create_or_update_user(
                &mut tx,
                &state.config,
                None,
                SignInKind::Credentials,
                &profile,
            )
            .await?;
            let account_id: Uuid = sql_scalar!(
                fetch_optional,
                &mut *tx,
                "INSERT INTO auth_accounts (user_id, provider, provider_account_id, secret)
                 VALUES ($1, $2, $3, $4)
                 ON CONFLICT (provider, provider_account_id) DO NOTHING
                 RETURNING id",
                user_id,
                PROVIDER,
                &email,
                secret
            )
            // A parallel sign-up with the same address won
            .ok_or_else(|| AppError::coded(StatusCode::CONFLICT, "ACCOUNT_ALREADY_EXISTS", &[]))?;
            send_code(&mut tx, account_id, &email, false, redirect_to).await?;
            (Outcome::CodeSent, tx)
        }

        PasswordRequest::SignIn {
            email,
            password,
            redirect_to,
        } => {
            let email = normalize_email(&email);
            let account = {
                let mut conn = state.db.acquire().await?;
                let account = find_account(&mut conn, &email).await?;
                // Before the password check, so the refusal costs no attempts
                ensure_login_enabled(&mut conn, account.as_ref().map(|a| a.user_id)).await?;
                account
            };
            let Some(account) = account else {
                return Err(invalid_credentials());
            };
            let Some(secret) = account.secret.clone() else {
                return Err(invalid_credentials());
            };
            // The demo tools know the demo accounts by this hash, so there it stays or returns
            let demo_account = state.config.demo_tools && password == demo::PASSWORD;
            let verified = password::verify(password.clone(), secret).await?;
            if !verified.matches {
                return Err(invalid_credentials());
            }
            let rehashed = match verified.needs_rehash {
                _ if demo_account => Some(demo::PASSWORD_HASH.to_owned()),
                true => Some(password::hash(password).await?),
                false => None,
            };
            // The right password does not confirm the address: whoever signed up with a
            // foreign address knows it too. So the code mails count against the limit of
            // the address like any other, and at the limit the last code stays as it is,
            // with the wrong guesses counted on it
            let may_send = !account.email_verified && may_send_code(state, &email).await?;
            let mut tx = state.db.begin().await?;
            ensure_active(&mut tx, account.user_id).await?;
            if let Some(secret) = rehashed {
                sql_exec!(
                    &mut *tx,
                    "UPDATE auth_accounts SET secret = $2 WHERE id = $1",
                    account.id,
                    secret
                );
            }
            let outcome = if account.email_verified {
                Outcome::SignedIn {
                    token: session::create(&mut tx, account.user_id).await?,
                }
            } else {
                if may_send {
                    send_code(&mut tx, account.id, &email, false, redirect_to).await?;
                }
                Outcome::CodeSent
            };
            (outcome, tx)
        }

        PasswordRequest::EmailVerification {
            email,
            code,
            redirect_to,
        } => {
            let email = normalize_email(&email);
            let may_send = code.is_none() && may_send_code(state, &email).await?;
            let claimed = match &code {
                Some(code) => Some(claim_code(state, &email, code).await?),
                None => None,
            };
            let mut tx = state.db.begin().await?;
            let outcome = match code.zip(claimed) {
                Some((code, account)) => {
                    let account = confirm_code(state, &mut tx, account, &email, &code).await?;
                    ensure_active(&mut tx, account.user_id).await?;
                    Outcome::SignedIn {
                        token: session::create(&mut tx, account.user_id).await?,
                    }
                }
                // Unknown, banned and deleted accounts and the mail limit answer like a sent
                // code, as in reset
                None => {
                    if may_send && let Some(account) = find_account(&mut tx, &email).await? {
                        send_code(&mut tx, account.id, &email, false, redirect_to).await?;
                    }
                    Outcome::CodeSent
                }
            };
            (outcome, tx)
        }

        PasswordRequest::Reset { email, redirect_to } => {
            let email = normalize_email(&email);
            let may_send = may_send_code(state, &email).await?;
            let mut tx = state.db.begin().await?;
            let account = find_account(&mut tx, &email).await?;
            // The reset ends in a sign-in; no code that could not be used
            ensure_login_enabled(&mut tx, account.as_ref().map(|a| a.user_id)).await?;
            // No password account (unknown or OAuth-only) or the mail limit reached: answer
            // like a sent code, so the form does not reveal which addresses exist. A banned or
            // deleted account gets a code too: only who reads its mails learns what is up
            if may_send && let Some(account) = account {
                send_code(&mut tx, account.id, &email, true, redirect_to).await?;
            }
            (Outcome::CodeSent, tx)
        }

        PasswordRequest::ResetVerification {
            email,
            code,
            new_password,
        } => {
            let email = normalize_email(&email);
            if !password::is_valid(&new_password) {
                return Err(invalid_password());
            }
            // Before the hashing: a wrong code costs no CPU
            let account = claim_code(state, &email, &code).await?;
            let secret = password::hash(new_password).await?;
            let mut tx = state.db.begin().await?;
            let account = confirm_code(state, &mut tx, account, &email, &code).await?;
            ensure_active(&mut tx, account.user_id).await?;
            sql_exec!(
                &mut *tx,
                "UPDATE auth_accounts SET secret = $2 WHERE id = $1",
                account.id,
                secret
            );
            // Whoever knew the old password is signed out
            session::delete_all_of_user(&mut tx, account.user_id).await?;
            let token = session::create(&mut tx, account.user_id).await?;
            (Outcome::SignedIn { token }, tx)
        }

        PasswordRequest::Reactivate { email, password } => {
            let email = normalize_email(&email);
            let account = {
                let mut conn = state.db.acquire().await?;
                find_account(&mut conn, &email).await?
            };
            let Some(Account {
                user_id,
                secret: Some(secret),
                ..
            }) = account
            else {
                return Err(invalid_credentials());
            };
            if !password::verify(password, secret).await?.matches {
                return Err(invalid_credentials());
            }
            let mut tx = state.db.begin().await?;
            // Banned accounts stay banned; anonymized ones have no password account left
            let reactivated = sql_exec!(
                &mut *tx,
                "UPDATE users SET status = 'active', deletion_requested_at = NULL
                 WHERE id = $1 AND status = 'deleted' AND anonymized_at IS NULL",
                user_id
            );
            if reactivated.rows_affected() == 0 {
                return Err(AppError::bad_request("account.cannotReactivate"));
            }
            realtime::touch(&mut tx, &[Topic::User(user_id)]).await?;
            (Outcome::Reactivated, tx)
        }
    };
    tx.commit().await?;
    Ok(outcome)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChangePassword {
    old_password: String,
    new_password: String,
}

/// The signed-in user changes their password and is signed out on their other devices.
/// Like the sign-in, the hashing runs outside any transaction and wrong old passwords
/// count against the limit of the address.
pub async fn change_password(
    State(state): State<AppState>,
    current: AuthUser,
    client: Client,
    Json(args): Json<ChangePassword>,
) -> AppResult<StatusCode> {
    let account: Option<(Uuid, String, Option<String>)> = sql_as!(
        fetch_optional,
        &state.db,
        "SELECT id, provider_account_id, secret FROM auth_accounts
         WHERE user_id = $1 AND provider = $2",
        current.user_id,
        PROVIDER
    );
    let Some((account, email, secret)) = account else {
        return Err(AppError::not_found("PASSWORD_ACCOUNT_NOT_FOUND"));
    };
    let Some(secret) = secret else {
        return Err(AppError::bad_request("PASSWORD_ACCOUNT_INCOMPLETE"));
    };
    if !password::is_valid(&args.new_password) {
        return Err(invalid_password());
    }
    let attempt = Attempt::password(&state.db, &normalize_email(&email), &client)
        .await?
        .ok_or_else(too_many_attempts)?;
    match password::verify(args.old_password, secret).await {
        Ok(verified) if verified.matches => attempt.succeeded(&state.db).await?,
        // The wrong guess stays counted
        Ok(_) => return Err(AppError::bad_request("account.wrongPassword")),
        Err(err) => {
            attempt.not_counted(&state.db).await?;
            return Err(err.into());
        }
    }
    let secret = password::hash(args.new_password).await?;
    let mut tx = state.db.begin().await?;
    sql_exec!(
        &mut *tx,
        "UPDATE auth_accounts SET secret = $2 WHERE id = $1",
        account,
        secret
    );
    // Whoever knew the old password is signed out, this device stays signed in
    session::delete_others_of_user(&mut tx, current.user_id, current.session_id).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Sets the password of an account from the command line (`bazarpro-backend password
/// <email>`), e.g. for an instance without SMTP or the admin of the demo instance. Signs
/// the account out everywhere.
pub async fn set_password(
    db: &sqlx::PgPool,
    email: &str,
    new_password: String,
) -> anyhow::Result<()> {
    if !password::is_valid(&new_password) {
        anyhow::bail!(
            "the password needs at least {} characters",
            password::MIN_LENGTH
        );
    }
    let mut tx = db.begin().await?;
    let Some(account) = find_account(&mut tx, email).await? else {
        anyhow::bail!("no account with a password for {email}");
    };
    let secret = password::hash(new_password).await?;
    sql_exec!(
        &mut *tx,
        "UPDATE auth_accounts SET secret = $2 WHERE id = $1",
        account.id,
        secret
    );
    session::delete_all_of_user(&mut tx, account.user_id).await?;
    tx.commit().await?;
    Ok(())
}
