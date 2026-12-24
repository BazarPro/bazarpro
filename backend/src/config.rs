use std::net::SocketAddr;
use std::time::Duration;

use anyhow::Context;
use base64::Engine;

/// Where the Capacitor app runs: iOS and Android
const DEFAULT_APP_ORIGINS: &str = "capacitor://localhost,https://localhost";

const SUMUP_API_URL: &str = "https://api.sumup.com";
/// Payments with the reader SDK, the merchant code for the team (`/me`), the Solo over the
/// Cloud API (`readers.*`) and the transaction code of its payments
const SUMUP_SCOPES: &str =
    "payments user.profile_readonly readers.read readers.write transactions.history";
/// The app ID SumUp ties the affiliate key to
const SUMUP_APP_ID: &str = "de.bazarpro.app";

/// Settings from the environment; see backend/README.md.
#[derive(Clone, Debug)]
pub struct Config {
    pub database_url: String,
    pub listen_addr: SocketAddr,
    /// Max. connections per instance; several instances share the Postgres limit.
    pub database_max_connections: u32,
    /// Jobs run at the same time per instance, plus one worker for urgent jobs (#271)
    pub job_workers: usize,
    /// Set to false on instances that should only serve HTTP.
    pub run_workers: bool,
    /// Address of the app, e.g. https://bazarpro.de; the API is served below /api.
    pub site_url: String,
    /// Origins of the mobile app (Capacitor), allowed to call the API with a bearer token
    pub app_origins: Vec<String>,
    pub mode: InstanceMode,
    /// Demo and review instances only: the tools of `modules::demo_tools`, which also need
    /// the demo mode. Only the server's environment turns them on, never the admin area.
    pub demo_tools: bool,
    /// Self-hosting: this account becomes administrator once its address is verified.
    pub admin_email: Option<String>,
    pub smtp: Option<SmtpConfig>,
    /// From header, e.g. `BazarPro <noreply@bazarpro.de>`
    pub email_from: String,
    pub google: Option<OAuthCredentials>,
    pub oidc: Option<OAuthCredentials>,
    pub oidc_issuer: Option<String>,
    pub github: Option<OAuthCredentials>,
    /// SumUp OAuth app for card payments at the cash desk (modules::sumup); without it the
    /// app logs the SumUp SDK in with SumUp's own login screen on each device
    pub sumup: Option<OAuthCredentials>,
    /// SumUp's API; tests point it to a local stand-in
    pub sumup_api_url: String,
    /// What BazarPro asks the merchant for; SumUp has to enable `payments` for the app
    pub sumup_scopes: String,
    /// Optional restriction for public demos using a single sandbox merchant.
    pub sumup_allowed_merchant: Option<String>,
    /// Sent with payments on the Solo (modules::sumup_solo), so SumUp counts them for
    /// BazarPro; optional
    pub sumup_affiliate: Option<SumUpAffiliate>,
    pub storage: StorageConfig,
    /// Days a deleted account can be reactivated before its data is anonymized
    pub account_deletion_grace_days: i32,
    /// Key for the hashes of banned addresses; without one the instance makes its own
    pub identity_hmac_key: Option<String>,
    pub retention: Retention,
}

/// How long data is kept (#169), see modules::retention. The settlement period of a bazaar
/// is sales::SETTLEMENT_DAYS.
#[derive(Clone, Debug)]
pub struct Retention {
    /// Days the page of a past bazaar stays public; then only its team sees it, and its
    /// images, texts and messages are deleted
    pub event_public_days: i32,
    /// Sales, sellers and the bazaar are deleted this many years after the end of its year
    /// (§ 147 AO)
    pub records_years: i32,
    /// Bazaars with fixedSellerData: the sellers' addresses are reduced to name and number
    /// this many years after the end of its year (§ 195 BGB)
    pub seller_record_years: i32,
    /// Days after their last bazaar the address and phone of walk-in sellers are kept
    pub walk_in_contact_days: i32,
    /// Days a handled contact message is kept; unhandled ones twice as long
    pub contact_message_days: i32,
    /// Days after a report is resolved that the reporter's address and details are kept
    pub report_days: i32,
    /// Days the moderation log is kept
    pub moderation_log_days: i32,
}

impl Default for Retention {
    fn default() -> Self {
        Self {
            event_public_days: 365,
            records_years: 8,
            seller_record_years: 3,
            walk_in_contact_days: 90,
            contact_message_days: 180,
            report_days: 180,
            moderation_log_days: 730,
        }
    }
}

impl Retention {
    fn from_env() -> anyhow::Result<Self> {
        let defaults = Self::default();
        Ok(Self {
            event_public_days: env_number(
                "RETENTION_EVENT_PUBLIC_DAYS",
                defaults.event_public_days,
            )?,
            records_years: env_number("RETENTION_RECORDS_YEARS", defaults.records_years)?,
            seller_record_years: env_number(
                "RETENTION_SELLER_RECORD_YEARS",
                defaults.seller_record_years,
            )?,
            walk_in_contact_days: env_number(
                "RETENTION_WALK_IN_CONTACT_DAYS",
                defaults.walk_in_contact_days,
            )?,
            contact_message_days: env_number(
                "RETENTION_CONTACT_MESSAGE_DAYS",
                defaults.contact_message_days,
            )?,
            report_days: env_number("RETENTION_REPORT_DAYS", defaults.report_days)?,
            moderation_log_days: env_number(
                "RETENTION_MODERATION_LOG_DAYS",
                defaults.moderation_log_days,
            )?,
        })
    }
}

/// Where uploaded files are kept.
#[derive(Clone, Debug)]
pub enum StorageConfig {
    /// A directory (Docker volume); enough for one server
    Local { dir: String },
    /// S3-compatible bucket, needed when several instances run
    S3 {
        bucket: String,
        /// Self-hosted store, e.g. http://garage:3900; unset means AWS
        endpoint: Option<String>,
        region: String,
        access_key_id: String,
        secret_access_key: String,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum InstanceMode {
    /// bazarpro.de with many organizers and the marketing pages
    Platform,
    /// A self-hosted instance of one association that runs its own bazaars
    Single,
}

#[derive(Clone, Debug)]
pub struct SmtpConfig {
    pub host: String,
    pub port: u16,
    /// Implicit TLS (port 465)
    pub secure: bool,
    /// Require STARTTLS unless implicit TLS is active
    pub starttls: bool,
    pub user: Option<String>,
    pub pass: Option<String>,
    pub ehlo_host: Option<String>,
    pub timeout: Duration,
}

#[derive(Clone, Debug)]
pub struct SumUpAffiliate {
    pub app_id: String,
    pub key: String,
}

#[derive(Clone, Debug)]
pub struct OAuthCredentials {
    pub client_id: String,
    pub client_secret: String,
}

impl Config {
    pub fn from_env() -> anyhow::Result<Self> {
        let smtp = match env("AUTH_SMTP_HOST") {
            Some(host) => Some(SmtpConfig {
                host,
                port: env_or("AUTH_SMTP_PORT", "587")
                    .parse()
                    .context("AUTH_SMTP_PORT is not a port")?,
                secure: env_bool("AUTH_SMTP_SECURE", false),
                starttls: env_bool("AUTH_SMTP_STARTTLS", true),
                user: env("AUTH_SMTP_USER"),
                pass: env("AUTH_SMTP_PASS"),
                ehlo_host: env("AUTH_SMTP_EHLO_HOST"),
                timeout: Duration::from_millis(
                    env_or("AUTH_SMTP_TIMEOUT_MS", "30000")
                        .parse()
                        .context("AUTH_SMTP_TIMEOUT_MS is not a number")?,
                ),
            }),
            None => None,
        };
        Ok(Self {
            database_url: env("DATABASE_URL").context("DATABASE_URL is not set")?,
            listen_addr: env_or("LISTEN_ADDR", "0.0.0.0:3000")
                .parse()
                .context("LISTEN_ADDR is not an address")?,
            database_max_connections: env_or("DATABASE_MAX_CONNECTIONS", "10")
                .parse()
                .context("DATABASE_MAX_CONNECTIONS is not a number")?,
            job_workers: env_or("JOB_WORKERS", "2")
                .parse()
                .context("JOB_WORKERS is not a number")?,
            run_workers: env_or("RUN_WORKERS", "true") != "false",
            site_url: env_or("SITE_URL", "http://localhost:5173")
                .trim_end_matches('/')
                .to_owned(),
            app_origins: env_or("APP_ORIGINS", DEFAULT_APP_ORIGINS)
                .split(',')
                .map(|origin| origin.trim().to_owned())
                .filter(|origin| !origin.is_empty())
                .collect(),
            mode: match env("BAZARPRO_MODE").as_deref() {
                Some("single") => InstanceMode::Single,
                _ => InstanceMode::Platform,
            },
            demo_tools: env_bool("DEMO_TOOLS", false),
            admin_email: env("ADMIN_EMAIL"),
            smtp,
            email_from: decode_email_from(env("AUTH_EMAIL_FROM")),
            google: oauth("AUTH_GOOGLE_ID", "AUTH_GOOGLE_SECRET"),
            oidc: {
                let credentials = oauth("AUTH_OIDC_ID", "AUTH_OIDC_SECRET");
                if env("AUTH_OIDC_ID").is_some()
                    || env("AUTH_OIDC_SECRET").is_some()
                    || env("AUTH_OIDC_ISSUER").is_some()
                {
                    anyhow::ensure!(
                        credentials.is_some()
                            && env("AUTH_OIDC_ISSUER").is_some_and(|s| s.starts_with("https://")),
                        "OIDC requires an HTTPS issuer, client ID and secret"
                    );
                }
                credentials
            },
            oidc_issuer: env("AUTH_OIDC_ISSUER"),
            github: oauth("AUTH_GITHUB_ID", "AUTH_GITHUB_SECRET"),
            sumup: oauth("SUMUP_CLIENT_ID", "SUMUP_CLIENT_SECRET"),
            sumup_api_url: env_or("SUMUP_API_URL", SUMUP_API_URL)
                .trim_end_matches('/')
                .to_owned(),
            sumup_allowed_merchant: env("SUMUP_ALLOWED_MERCHANT"),
            sumup_scopes: env_or("SUMUP_SCOPES", SUMUP_SCOPES),
            sumup_affiliate: env("SUMUP_AFFILIATE_KEY").map(|key| SumUpAffiliate {
                app_id: env_or("SUMUP_APP_ID", SUMUP_APP_ID),
                key,
            }),
            storage: match env("S3_BUCKET") {
                Some(bucket) => StorageConfig::S3 {
                    bucket,
                    endpoint: env("S3_ENDPOINT"),
                    region: env_or("S3_REGION", "garage"),
                    access_key_id: env("S3_ACCESS_KEY_ID")
                        .context("S3_ACCESS_KEY_ID is not set")?,
                    secret_access_key: env("S3_SECRET_ACCESS_KEY")
                        .context("S3_SECRET_ACCESS_KEY is not set")?,
                },
                None => StorageConfig::Local {
                    dir: env_or("STORAGE_DIR", "/data/files"),
                },
            },
            account_deletion_grace_days: env_or("ACCOUNT_DELETION_GRACE_DAYS", "30")
                .parse()
                .context("ACCOUNT_DELETION_GRACE_DAYS is not a number")?,
            identity_hmac_key: env("IDENTITY_HMAC_KEY"),
            retention: Retention::from_env()?,
        })
    }

    /// Settings for tests: no SMTP, no OAuth, platform mode.
    pub fn for_tests(database_url: &str) -> Self {
        Self {
            database_url: database_url.to_owned(),
            listen_addr: "127.0.0.1:0".parse().unwrap(),
            // Enough for both job workers, see jobs::general_workers
            database_max_connections: 8,
            job_workers: 2,
            run_workers: false,
            site_url: "https://bazarpro.test".to_owned(),
            app_origins: DEFAULT_APP_ORIGINS.split(',').map(str::to_owned).collect(),
            mode: InstanceMode::Platform,
            demo_tools: false,
            admin_email: None,
            smtp: None,
            email_from: "BazarPro <noreply@bazarpro.test>".to_owned(),
            google: None,
            github: None,
            oidc: None,
            oidc_issuer: None,
            sumup: None,
            sumup_api_url: SUMUP_API_URL.to_owned(),
            sumup_allowed_merchant: None,
            sumup_scopes: SUMUP_SCOPES.to_owned(),
            sumup_affiliate: None,
            storage: StorageConfig::Local {
                dir: "unused-in-tests".to_owned(),
            },
            account_deletion_grace_days: 30,
            identity_hmac_key: None,
            retention: Retention::default(),
        }
    }

    /// Cookies get `Secure` unless the app runs on plain http (local development).
    pub fn secure_cookies(&self) -> bool {
        self.site_url.starts_with("https://")
    }
}

fn env(key: &str) -> Option<String> {
    std::env::var(key)
        .ok()
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
}

fn env_or(key: &str, default: &str) -> String {
    env(key).unwrap_or_else(|| default.to_owned())
}

fn env_number(key: &str, default: i32) -> anyhow::Result<i32> {
    match env(key) {
        Some(value) => value
            .parse()
            .with_context(|| format!("{key} is not a number")),
        None => Ok(default),
    }
}

fn env_bool(key: &str, default: bool) -> bool {
    env(key).map_or(default, |value| value.eq_ignore_ascii_case("true"))
}

fn oauth(id: &str, secret: &str) -> Option<OAuthCredentials> {
    Some(OAuthCredentials {
        client_id: env(id)?,
        client_secret: env(secret)?,
    })
}

/// AUTH_EMAIL_FROM may be base64-encoded, because `<` and `>` were hard to pass through
/// some deployment tools.
fn decode_email_from(raw: Option<String>) -> String {
    let Some(raw) = raw else {
        return "BazarPro <noreply@localhost>".to_owned();
    };
    if raw.contains('<') && raw.contains('@') {
        return raw;
    }
    base64::engine::general_purpose::STANDARD
        .decode(&raw)
        .ok()
        .and_then(|bytes| String::from_utf8(bytes).ok())
        .map(|decoded| decoded.trim().to_owned())
        .filter(|decoded| decoded.contains('<') && decoded.contains('@'))
        .unwrap_or(raw)
}
