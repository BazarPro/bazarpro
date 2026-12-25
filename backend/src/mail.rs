//! Sending emails. Mails go out from jobs, so a slow or failing SMTP
//! server delays them and retries instead of failing the user's request.

use std::sync::{Arc, Mutex};

use anyhow::Context;
use chrono::{Datelike, Utc};
use futures::FutureExt;
use futures::future::BoxFuture;
use lettre::message::{Mailbox, Message, MultiPart};
use lettre::transport::smtp::authentication::Credentials;
use lettre::transport::smtp::client::{Tls, TlsParameters};
use lettre::transport::smtp::extension::ClientId;
use lettre::{AsyncSmtpTransport, AsyncTransport, Tokio1Executor};
use serde::{Deserialize, Serialize};
use sqlx::PgConnection;

use crate::config::{Config, InstanceMode};
use crate::i18n::{Locale, mail_text};
use crate::{AppState, flags};

/// A rendered email.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Mail {
    pub to: String,
    pub subject: String,
    pub html: String,
    /// The same as plain text, for mail programs without HTML and for spam filters
    pub text: String,
    /// Display name instead of the one in AUTH_EMAIL_FROM, e.g. the association's name
    pub sender_name: Option<String>,
    /// List-Unsubscribe (RFC 8058): the link, and whether one-click POST works
    pub list_unsubscribe: Option<(String, bool)>,
}

/// `List-Unsubscribe` header
#[derive(Clone)]
struct ListUnsubscribe(String);

impl lettre::message::header::Header for ListUnsubscribe {
    fn name() -> lettre::message::header::HeaderName {
        lettre::message::header::HeaderName::new_from_ascii_str("List-Unsubscribe")
    }

    fn parse(value: &str) -> Result<Self, Box<dyn std::error::Error + Send + Sync>> {
        Ok(Self(value.to_owned()))
    }

    fn display(&self) -> lettre::message::header::HeaderValue {
        lettre::message::header::HeaderValue::new(Self::name(), self.0.clone())
    }
}

/// `List-Unsubscribe-Post: List-Unsubscribe=One-Click`
#[derive(Clone)]
struct ListUnsubscribePost;

impl lettre::message::header::Header for ListUnsubscribePost {
    fn name() -> lettre::message::header::HeaderName {
        lettre::message::header::HeaderName::new_from_ascii_str("List-Unsubscribe-Post")
    }

    fn parse(_: &str) -> Result<Self, Box<dyn std::error::Error + Send + Sync>> {
        Ok(Self)
    }

    fn display(&self) -> lettre::message::header::HeaderValue {
        lettre::message::header::HeaderValue::new(
            Self::name(),
            "List-Unsubscribe=One-Click".to_owned(),
        )
    }
}

#[derive(Clone)]
pub enum Mailer {
    Smtp {
        transport: Box<AsyncSmtpTransport<Tokio1Executor>>,
        from: Mailbox,
    },
    /// Tests: keeps the mails instead of sending them
    Memory(Arc<Mutex<Vec<Mail>>>),
    /// No AUTH_SMTP_HOST: mails are logged and dropped
    Disabled,
}

impl Mailer {
    pub fn from_config(config: &Config) -> anyhow::Result<Self> {
        let Some(smtp) = &config.smtp else {
            return Ok(Self::Disabled);
        };
        let from: Mailbox = config
            .email_from
            .parse()
            .context("AUTH_EMAIL_FROM is not an address")?;
        let tls_parameters = TlsParameters::new(smtp.host.clone())?;
        let tls = if smtp.secure {
            Tls::Wrapper(tls_parameters)
        } else if smtp.starttls {
            Tls::Required(tls_parameters)
        } else {
            Tls::None
        };
        let ehlo = smtp.ehlo_host.clone().unwrap_or_else(|| {
            // The domain of the sender address
            let domain = from.email.domain();
            if domain.contains('.') {
                domain.to_owned()
            } else {
                "localhost".to_owned()
            }
        });
        let mut builder = AsyncSmtpTransport::<Tokio1Executor>::builder_dangerous(&smtp.host)
            .port(smtp.port)
            .tls(tls)
            .hello_name(ClientId::Domain(ehlo))
            .timeout(Some(smtp.timeout));
        if let (Some(user), Some(pass)) = (&smtp.user, &smtp.pass) {
            builder = builder.credentials(Credentials::new(user.clone(), pass.clone()));
        }
        Ok(Self::Smtp {
            transport: Box::new(builder.build()),
            from,
        })
    }

    pub fn memory() -> (Self, Arc<Mutex<Vec<Mail>>>) {
        let sent = Arc::new(Mutex::new(Vec::new()));
        (Self::Memory(sent.clone()), sent)
    }

    pub async fn send(&self, mail: Mail) -> anyhow::Result<()> {
        match self {
            Self::Smtp { transport, from } => {
                let mut from = from.clone();
                if let Some(name) = &mail.sender_name {
                    from.name = Some(
                        name.replace(['<', '>', '"', '\\', '\r', '\n'], "")
                            .trim()
                            .to_owned(),
                    );
                }
                let mut builder = Message::builder()
                    .from(from)
                    .to(mail.to.parse().context("invalid recipient")?)
                    .subject(mail.subject);
                if let Some((link, one_click)) = mail.list_unsubscribe {
                    builder = builder.header(ListUnsubscribe(format!("<{link}>")));
                    if one_click {
                        builder = builder.header(ListUnsubscribePost);
                    }
                }
                let message =
                    builder.multipart(MultiPart::alternative_plain_html(mail.text, mail.html))?;
                transport.send(message).await?;
            }
            Self::Memory(sent) => sent.lock().unwrap().push(mail),
            Self::Disabled => {
                tracing::warn!(
                    subject = mail.subject,
                    "no SMTP server configured, mail dropped"
                );
            }
        }
        Ok(())
    }
}

/// Name and logo in the mails: the association on self-hosted instances.
#[derive(Clone, Debug)]
pub struct Brand {
    pub name: String,
    /// A PNG or JPG on the web: Gmail and Outlook do not show SVG in the mail
    pub logo_url: String,
    /// Self-hosted association: its name is also the sender name
    pub is_instance: bool,
}

impl Brand {
    /// BazarPro itself
    pub fn bazarpro(config: &Config) -> Self {
        Self {
            name: "BazarPro".to_owned(),
            logo_url: default_logo(config),
            is_instance: false,
        }
    }
}

fn default_logo(config: &Config) -> String {
    format!("{}/icon-192.png", config.site_url)
}

pub async fn load_brand(conn: &mut PgConnection, config: &Config) -> sqlx::Result<Brand> {
    if config.mode != InstanceMode::Single {
        return Ok(Brand::bazarpro(config));
    }
    let settings: Option<(Option<String>, Option<uuid::Uuid>)> = sql_as!(
        fetch_optional,
        conn,
        "SELECT name, logo_id FROM site_settings"
    );
    let (name, logo) = settings.unwrap_or_default();
    Ok(Brand {
        name: name
            .filter(|name| !name.is_empty())
            .unwrap_or_else(|| "Basar".to_owned()),
        logo_url: logo.map_or_else(
            || default_logo(config),
            |id| crate::storage::url(config, id),
        ),
        is_instance: true,
    })
}

pub fn escape_html(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn footer_line(brand: &Brand, locale: Locale) -> String {
    let t = |key: &str| mail_text(locale, key, &[]);
    let year = Utc::now().year();
    if brand.is_instance {
        format!("© {year} {} · {}", brand.name, t("layout.poweredBy"))
    } else {
        format!("© {year} BazarPro. {}", t("layout.rights"))
    }
}

/// The plain text version of an email: its parts with a blank line between, then the
/// footer. Empty parts are left out.
pub fn text_layout(parts: &[String], brand: &Brand, locale: Locale) -> String {
    let mut text: String = parts
        .iter()
        .map(|part| part.trim())
        .filter(|part| !part.is_empty())
        .flat_map(|part| [part, "\n\n"])
        .collect();
    text.push_str("-- \n");
    text.push_str(&footer_line(brand, locale));
    text.push('\n');
    text
}

/// Shared frame of all emails: logo, white content box, footer.
pub fn layout(content: &str, brand: &Brand, locale: Locale) -> String {
    let name = escape_html(&brand.name);
    // "BazarPro" in two tones like the app's logo; another brand name in one colour
    let word_mark = match name.strip_suffix("Pro") {
        Some(start) if !start.is_empty() => format!(r#"{start}<span class="pro">Pro</span>"#),
        _ => name.clone(),
    };
    let footer = escape_html(&footer_line(brand, locale));
    let logo = format!(
        r#"<img src="{}" alt="" height="40" style="height: 40px; width: auto; vertical-align: middle;">"#,
        escape_html(&brand.logo_url)
    );
    let lang = mail_text(locale, "layout.lang", &[]);
    format!(
        r#"
      <!DOCTYPE html>
      <html lang="{lang}">
      <head>
        <meta charset="utf-8">
        <style>
          body {{ font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; line-height: 1.6; color: #333; margin: 0; padding: 0; }}
          .container {{ max-width: 600px; margin: 0 auto; padding: 40px 20px; }}
          .header {{ text-align: center; margin-bottom: 30px; }}
          .logo-container {{ display: inline-flex; align-items: center; gap: 10px; text-decoration: none; }}
          .logo-text {{ font-size: 24px; font-weight: 800; letter-spacing: -0.02em; color: #111827; }}
          .logo-text .pro {{ color: #1d4ed8; }}
          .content {{ background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px; padding: 32px; text-align: center; box-shadow: 0 1px 3px 0 rgba(0, 0, 0, 0.1); }}
          h1 {{ font-size: 20px; font-weight: 600; margin-bottom: 16px; color: #111827; }}
          p {{ margin-bottom: 24px; color: #4b5563; }}
          .code-container {{ background: #f3f4f6; border-radius: 8px; padding: 16px; margin: 24px 0; letter-spacing: 4px; font-size: 32px; font-weight: bold; color: #111827; }}
          .footer {{ text-align: center; margin-top: 30px; font-size: 14px; color: #9ca3af; }}
          .button {{ display: inline-block; padding: 12px 24px; background-color: #1d4ed8; color: #ffffff !important; text-decoration: none; border-radius: 9999px; font-weight: 500; margin-top: 16px; }}
          .expiry {{ font-size: 13px; color: #9ca3af; margin-top: 24px; }}
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <div class="logo-container">
              {logo}
              <span class="logo-text">{word_mark}</span>
            </div>
          </div>
          <div class="content">{content}          </div>
          <div class="footer">
            {footer}
          </div>
        </div>
      </body>
      </html>
"#
    )
}

pub const VERIFICATION_JOB: &str = "mail.verification";

/// Payload of the verification job: sign-up confirmation or password reset code.
#[derive(Debug, Serialize, Deserialize)]
pub struct VerificationMail {
    pub to: String,
    pub code: String,
    pub reset: bool,
    /// Path in the app the link opens, e.g. `/register`
    pub redirect_to: Option<String>,
}

/// Link in the mail: the app page with the code, so one click confirms.
fn verification_link(config: &Config, mail: &VerificationMail) -> String {
    let path = mail.redirect_to.as_deref().unwrap_or("/");
    let (path, query) = path.split_once('?').unwrap_or((path, ""));
    let mut params: Vec<(String, String)> = query
        .split('&')
        .filter(|pair| !pair.is_empty())
        .filter_map(|pair| {
            let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
            Some((
                urlencoding::decode(key).ok()?.into_owned(),
                urlencoding::decode(value).ok()?.into_owned(),
            ))
        })
        .filter(|(key, _)| {
            !matches!(
                key.as_str(),
                "code" | "mode" | "resetCode" | "verifyCode" | "email"
            )
        })
        .collect();
    let (mode, code_param) = if mail.reset {
        ("reset", "resetCode")
    } else {
        ("verify", "verifyCode")
    };
    params.push(("mode".to_owned(), mode.to_owned()));
    params.push((code_param.to_owned(), mail.code.clone()));
    params.push(("email".to_owned(), mail.to.clone()));
    let query: Vec<String> = params
        .iter()
        .map(|(key, value)| {
            format!(
                "{}={}",
                urlencoding::encode(key),
                urlencoding::encode(value)
            )
        })
        .collect();
    format!("{}{path}?{}", config.site_url, query.join("&"))
}

pub async fn render_verification(
    conn: &mut PgConnection,
    config: &Config,
    mail: &VerificationMail,
) -> anyhow::Result<Mail> {
    let brand = load_brand(conn, config).await?;
    // The account exists already: sign-up stores the language chosen in the app
    let locale: Option<Locale> = sql_scalar!(
        fetch_optional,
        &mut *conn,
        "SELECT locale FROM users WHERE lower(email) = lower($1) ORDER BY created_at LIMIT 1",
        &mail.to
    )
    .flatten();
    let locale = locale.unwrap_or_default();
    let flow = if mail.reset { "reset" } else { "verify" };
    let t = |key: &str| mail_text(locale, &format!("{flow}.{key}"), &[("brand", &brand.name)]);
    let link = verification_link(config, mail);
    let expiry = mail_text(locale, "verify.expiry", &[]);
    let button = format!(
        r#"<a href="{}" class="button">{}</a>"#,
        escape_html(&link),
        escape_html(&t("button"))
    );
    let content = format!(
        r#"
            <h1>{}</h1>
            <p>{}</p>

            <div class="code-container">{}</div>

            {button}

            <p class="expiry">{}</p>
"#,
        escape_html(&t("heading")),
        escape_html(&t("text")),
        escape_html(&mail.code),
        escape_html(&expiry),
    );
    Ok(Mail {
        to: mail.to.clone(),
        subject: t("subject"),
        html: layout(&content, &brand, locale),
        text: text_layout(
            &[
                t("heading"),
                t("text"),
                mail.code.clone(),
                format!("{}: {link}", t("button")),
                expiry,
            ],
            &brand,
            locale,
        ),
        sender_name: brand.is_instance.then(|| brand.name.clone()),
        list_unsubscribe: None,
    })
}

pub fn send_verification(
    state: AppState,
    payload: serde_json::Value,
) -> BoxFuture<'static, anyhow::Result<()>> {
    async move {
        let mail: VerificationMail = serde_json::from_value(payload)?;
        let mut conn = state.db.acquire().await?;
        let rendered = render_verification(&mut conn, &state.config, &mail).await?;
        // Not held while talking to the mail server
        drop(conn);
        state.mailer.send(rendered).await
    }
    .boxed()
}

/// Sends the code, or with the E2E flag stores it for the tests to read.
pub async fn queue_verification(
    conn: &mut PgConnection,
    mail: VerificationMail,
) -> anyhow::Result<()> {
    if flags::get(conn, flags::E2E_AUTH_SKIP_EMAIL, false).await? {
        sql_exec!(
            conn,
            "INSERT INTO e2e_auth_tokens (email, code) VALUES ($1, $2)
             ON CONFLICT (email) DO UPDATE SET code = EXCLUDED.code, created_at = now()",
            &mail.to,
            &mail.code
        );
        return Ok(());
    }
    crate::jobs::enqueue(conn, VERIFICATION_JOB, &mail, Utc::now()).await?;
    Ok(())
}

pub const NOTIFICATION_JOB: &str = "mail.notification";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Detail {
    pub label: String,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Link {
    pub label: String,
    /// Path in the app, relative to SITE_URL
    pub path: String,
}

/// One of several things a mail is about, with its own way there.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Entry {
    pub link: Link,
    pub text: String,
}

/// Links to switch a category of emails off without logging in.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Unsubscribe {
    /// Page in the app, relative to SITE_URL
    pub path: String,
    /// One-click POST target (RFC 8058), relative to SITE_URL
    pub one_click_path: String,
    /// Title of the category, for the footer
    pub category: String,
}

/// How the details of a notification are shown.
#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum DetailStyle {
    /// Below the text
    #[default]
    Plain,
    /// Above the text, which only adds to them
    First,
    /// A calculation: amounts on the right, a line above the last one, the result
    Sum,
}

/// Payload of the notification job. All text is
/// escaped when rendering; callers pass plain strings.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct NotificationMail {
    /// The user it goes to; not sent once the account is deleted. None for plain addresses.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub user_id: Option<uuid::Uuid>,
    pub to: String,
    pub subject: String,
    pub heading: String,
    pub paragraphs: Vec<String>,
    #[serde(default)]
    pub details: Vec<Detail>,
    #[serde(default)]
    pub detail_style: DetailStyle,
    /// Below the text and the details
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub entries: Vec<Entry>,
    pub link: Option<Link>,
    /// A second way on, shown as a plain link
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub more: Option<Link>,
    pub footnote: Option<String>,
    /// A decision of the moderation, also sent to a banned account
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub moderation: bool,
    pub locale: Locale,
    pub unsubscribe: Option<Unsubscribe>,
}

pub fn render_notification(config: &Config, brand: &Brand, mail: &NotificationMail) -> Mail {
    let locale = mail.locale;
    let site = &config.site_url;
    let sum = mail.detail_style == DetailStyle::Sum;
    let last = mail.details.len().saturating_sub(1);
    let rows: String = mail
        .details
        .iter()
        .enumerate()
        .map(|(index, row)| {
            // Inline and with `align`: mail programs drop most of the rest
            let (line, value) = match (sum, index == last && index > 0) {
                (true, true) => (
                    " border-top: 1px solid #d1d5db; padding-top: 8px;",
                    r#" align="right" style="padding: 4px 0; color: #111827; font-weight: 700; white-space: nowrap; text-align: right; border-top: 1px solid #d1d5db; padding-top: 8px;""#,
                ),
                (true, false) => (
                    "",
                    r#" align="right" style="padding: 4px 0; color: #111827; white-space: nowrap; text-align: right;""#,
                ),
                (false, _) => (
                    "",
                    r#" style="padding: 4px 0; color: #111827; font-weight: 600;""#,
                ),
            };
            format!(
                r#"<tr><td style="padding: 4px 16px 4px 0; color: #6b7280; vertical-align: top;{line}">{}</td><td{value}>{}</td></tr>"#,
                escape_html(&row.label),
                escape_html(&row.value)
            )
        })
        .collect();
    let paragraphs: String = mail
        .paragraphs
        .iter()
        .map(|text| format!("\n            <p>{}</p>", escape_html(text)))
        .collect();
    let table = if rows.is_empty() {
        String::new()
    } else {
        let width = if sum { r#" width="100%""# } else { "" };
        format!(
            r#"
            <table{width} style="margin: 0 0 16px; text-align: left; border-collapse: collapse;{}">{rows}</table>"#,
            if sum { " width: 100%;" } else { "" }
        )
    };
    let body = if mail.detail_style == DetailStyle::First {
        format!("{table}{paragraphs}")
    } else {
        format!("{paragraphs}{table}")
    };
    let entries: String = mail
        .entries
        .iter()
        .map(|entry| {
            format!(
                r#"
            <p style="margin: 0 0 16px;"><a href="{site}{}" style="color: #1d4ed8; font-weight: 600;">{}</a><br>{}</p>"#,
                escape_html(&entry.link.path),
                escape_html(&entry.link.label),
                escape_html(&entry.text)
            )
        })
        .collect();
    let button = mail
        .link
        .as_ref()
        .map(|link| {
            format!(
                r#"<a href="{site}{}" class="button">{}</a>"#,
                escape_html(&link.path),
                escape_html(&link.label)
            )
        })
        .unwrap_or_default();
    let more = mail
        .more
        .as_ref()
        .map(|link| {
            format!(
                r#"<p style="margin: 16px 0 0;"><a href="{site}{}" style="color: #1d4ed8;">{}</a></p>"#,
                escape_html(&link.path),
                escape_html(&link.label)
            )
        })
        .unwrap_or_default();
    let footnote = mail
        .footnote
        .as_ref()
        .map(|text| format!(r#"<p class="expiry">{}</p>"#, escape_html(text)))
        .unwrap_or_default();
    let why = |links: &Unsubscribe| {
        mail_text(
            locale,
            "layout.whyThisMail",
            &[("category", &links.category)],
        )
    };
    let unsubscribe = mail
        .unsubscribe
        .as_ref()
        .map(|links| {
            format!(
                r#"<p class="expiry">{} <a href="{site}{}">{}</a></p>"#,
                escape_html(&why(links)),
                escape_html(&links.path),
                escape_html(&mail_text(locale, "layout.unsubscribe", &[]))
            )
        })
        .unwrap_or_default();
    // Read like a letter; only the codes of `render_verification` stand in the middle
    let content = format!(
        r#"
            <div style="text-align: left;">
            <h1>{}</h1>{body}{entries}
            {button}
            {more}
            {footnote}
            {unsubscribe}
            </div>
    "#,
        escape_html(&mail.heading),
    );
    let link_line = |link: &Link| format!("{}: {site}{}", link.label, link.path);
    let details = mail
        .details
        .iter()
        .map(|row| format!("{}: {}", row.label, row.value))
        .collect::<Vec<_>>()
        .join("\n");
    let mut parts = vec![mail.heading.clone()];
    if mail.detail_style == DetailStyle::First {
        parts.push(details);
        parts.extend(mail.paragraphs.iter().cloned());
    } else {
        parts.extend(mail.paragraphs.iter().cloned());
        parts.push(details);
    }
    parts.extend(mail.entries.iter().map(|entry| {
        format!(
            "{}\n{}\n{site}{}",
            entry.link.label, entry.text, entry.link.path
        )
    }));
    parts.extend(mail.link.iter().chain(&mail.more).map(link_line));
    parts.extend(mail.footnote.clone());
    parts.extend(mail.unsubscribe.as_ref().map(|links| {
        format!(
            "{} {}: {site}{}",
            why(links),
            mail_text(locale, "layout.unsubscribe", &[]),
            links.path
        )
    }));
    Mail {
        to: mail.to.clone(),
        subject: mail.subject.clone(),
        html: layout(&content, brand, locale),
        text: text_layout(&parts, brand, locale),
        sender_name: brand.is_instance.then(|| brand.name.clone()),
        // The API is served by the same host as the app, so one-click always works
        list_unsubscribe: mail
            .unsubscribe
            .as_ref()
            .map(|links| (format!("{site}{}", links.one_click_path), true)),
    }
}

pub fn send_notification(
    state: AppState,
    payload: serde_json::Value,
) -> BoxFuture<'static, anyhow::Result<()>> {
    async move {
        let mail: NotificationMail = serde_json::from_value(payload)?;
        let mut conn = state.db.acquire().await?;
        if flags::get(&mut conn, flags::E2E_AUTH_SKIP_EMAIL, false).await? {
            return Ok(());
        }
        // Delayed mails may come due after the user deleted the account or was banned. The
        // moderation tells a banned account why, so its own mails still go out.
        if let Some(user) = mail.user_id {
            let blocked: Option<bool> = sql_scalar!(
                fetch_optional,
                &mut *conn,
                "SELECT COALESCE(status = 'deleted' OR (status = 'banned' AND NOT $2), false)
                   OR anonymized_at IS NOT NULL
                 FROM users WHERE id = $1",
                user,
                mail.moderation
            )
            .flatten();
            if blocked != Some(false) {
                return Ok(());
            }
        }
        let brand = load_brand(&mut conn, &state.config).await?;
        drop(conn);
        state
            .mailer
            .send(render_notification(&state.config, &brand, &mail))
            .await
    }
    .boxed()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn required_starttls_never_submits_mail_to_a_plaintext_server() {
        use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let mut config = Config::for_tests("");
        config.smtp = Some(crate::config::SmtpConfig {
            host: "127.0.0.1".into(),
            port: listener.local_addr().unwrap().port(),
            secure: false,
            starttls: true,
            user: None,
            pass: None,
            ehlo_host: None,
            timeout: std::time::Duration::from_secs(3),
        });
        let mailer = Mailer::from_config(&config).unwrap();
        let server = tokio::spawn(async move {
            let (socket, _) = listener.accept().await.unwrap();
            let mut socket = BufReader::new(socket);
            socket
                .write_all(b"220 localhost SMTP ready\r\n")
                .await
                .unwrap();
            let mut line = String::new();
            socket.read_line(&mut line).await.unwrap();
            assert!(line.starts_with("EHLO"));
            socket.write_all(b"250 localhost\r\n").await.unwrap();
            line.clear();
            socket.read_line(&mut line).await.unwrap();
            assert!(line.is_empty() || line.starts_with("QUIT"), "{line}");
        });
        let result = mailer
            .send(Mail {
                to: "admin@example.org".into(),
                subject: "Test".into(),
                html: "Test".into(),
                text: "Test".into(),
                sender_name: None,
                list_unsubscribe: None,
            })
            .await;
        assert!(result.is_err());
        tokio::time::timeout(std::time::Duration::from_secs(5), server)
            .await
            .unwrap()
            .unwrap();
    }

    fn brand(name: &str) -> Brand {
        Brand {
            name: name.to_owned(),
            logo_url: "https://bazarpro.test/icon-192.png".to_owned(),
            is_instance: false,
        }
    }

    #[test]
    fn the_frame_carries_the_price_tag_mark_and_the_two_tone_word_mark() {
        let html = layout("<p>Hallo</p>", &brand("BazarPro"), Locale::De);
        // An image of the web: Gmail and Outlook show no SVG
        assert!(html.contains(r#"<img src="https://bazarpro.test/icon-192.png""#));
        assert!(!html.contains("<svg"));
        assert!(html.contains(r#"Bazar<span class="pro">Pro</span>"#));
    }

    #[test]
    fn another_brand_name_stays_in_one_colour() {
        let html = layout("<p>Hallo</p>", &brand("Kinderbasar Ulm"), Locale::De);
        assert!(html.contains(r#"<span class="logo-text">Kinderbasar Ulm</span>"#));
        let html = layout("<p>Hallo</p>", &brand("Pro"), Locale::De);
        assert!(html.contains(r#"<span class="logo-text">Pro</span>"#));
    }

    #[test]
    fn a_calculation_lines_up_and_the_plain_text_says_the_same() {
        let config = Config::for_tests("");
        let row = |label: &str, value: &str| Detail {
            label: label.into(),
            value: value.into(),
        };
        let mail = NotificationMail {
            user_id: None,
            to: "anna@example.org".into(),
            subject: "Verkauft".into(),
            heading: "Verkauft".into(),
            paragraphs: vec!["Rad & Helm".into()],
            details: vec![
                row("Rad", "100,00 €"),
                row("Provision", "−10,00 €"),
                row("Auszahlung", "90,00 €"),
            ],
            detail_style: DetailStyle::Sum,
            entries: Vec::new(),
            link: Some(Link {
                label: "Meine Verkäufe".into(),
                path: "/my-sales".into(),
            }),
            more: None,
            footnote: None,
            moderation: false,
            locale: Locale::De,
            unsubscribe: None,
        };
        let rendered = render_notification(&config, &brand("BazarPro"), &mail);
        assert_eq!(rendered.html.matches(r#"align="right""#).count(), 3);
        // Only above the result
        assert_eq!(rendered.html.matches("<tr><td").count(), 3);
        assert_eq!(rendered.html.matches("border-top").count(), 2);
        assert!(rendered.html.contains("Rad &amp; Helm"));
        assert!(rendered.text.starts_with(&format!(
            "Verkauft\n\nRad & Helm\n\nRad: 100,00 €\nProvision: −10,00 €\nAuszahlung: 90,00 €\n\nMeine Verkäufe: {}/my-sales\n\n-- \n© ",
            config.site_url
        )));
    }

    #[test]
    fn several_things_come_with_a_link_each() {
        let config = Config::for_tests("");
        let site = &config.site_url;
        let mail = NotificationMail {
            user_id: None,
            to: "anna@example.org".into(),
            subject: "Neu".into(),
            heading: "Neu".into(),
            paragraphs: vec!["Offen:".into()],
            details: Vec::new(),
            detail_style: DetailStyle::Plain,
            entries: vec![Entry {
                link: Link {
                    label: "Rad & Helm".into(),
                    path: "/public-events/1".into(),
                },
                text: "Samstag · Ulm".into(),
            }],
            link: None,
            more: None,
            footnote: None,
            moderation: false,
            locale: Locale::De,
            unsubscribe: None,
        };
        let rendered = render_notification(&config, &brand("BazarPro"), &mail);
        assert!(
            rendered
                .html
                .contains(&format!(r#"<a href="{site}/public-events/1""#))
        );
        assert!(
            rendered
                .html
                .contains("Rad &amp; Helm</a><br>Samstag · Ulm")
        );
        assert!(rendered.text.contains(&format!(
            "Offen:\n\nRad & Helm\nSamstag · Ulm\n{site}/public-events/1"
        )));
    }
}
