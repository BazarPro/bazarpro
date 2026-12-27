//! Moderation by platform administrators: reports from users
//! (notice and action), hiding items and events with a stated reason, deleting
//! questions, banning accounts, the contact inbox and a log of every admin decision.
//!
//! Admin lists search in SQL instead of reading at most 5000 documents; the platform
//! totals are counted with one query instead of batches.

use chrono::{DateTime, Duration, Utc};
use futures::FutureExt;
use futures::future::BoxFuture;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use serde_with::skip_serializing_none;
use uuid::Uuid;

use super::access::{active_admins, is_platform_admin, require_admin};
use super::berlin_time::format_range;
use super::docs::{self, Moderation};
use super::instance::{EMAIL_PATTERN, brand_name, site_settings};
use super::notifications::{self, Area, Content, T};
use super::offers::{close_offers_for_event_product, display_name, reopen_closed_offers};
use super::reservations;
use super::users::revoke_sessions;
use crate::AppState;
use crate::auth::rate_limit;
use crate::error::{AppError, AppResult};
use crate::i18n::Locale;
use crate::mail::{Detail, Link};
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::{Id, ms, ms_opt};
use crate::storage;

pub const STATS_JOB: &str = "moderation.refreshPlatformStats";
const MIN_DETAILS_LENGTH: usize = 10;
const MAX_DETAILS_LENGTH: usize = 2000;
const MAX_REASON_LENGTH: usize = 1000;
/// Keeps a single account from flooding the admins with reports
const MAX_OPEN_REPORTS_PER_REPORTER: i64 = 20;
/// Reports without login are only limited by the address typed in, which costs nothing
/// to change; these caps keep a script from flooding the queue and the admins.
const MAX_ANONYMOUS_REPORTS_PER_HOUR: i64 = 30;
const MAX_OPEN_REPORTS_PER_TARGET: i64 = 10;
/// Beyond this, new reports only show up in the admin badge, without an email
const MAX_REPORT_MAILS_PER_HOUR: i64 = 10;
const LIST_LIMIT: i64 = 200;
/// Items and questions per page on the content page
const CONTENT_PAGE_SIZE: i64 = 20;

pub fn register(registry: &mut Registry) {
    register!(registry, Mutation "moderation.reportContent" => report_content);
    register!(registry, Query "moderation.getOverview" => get_overview);
    register!(registry, InternalMutation "moderation.refreshPlatformStats" => refresh_platform_stats);
    register!(registry, Query "moderation.listReports" => list_reports);
    register!(registry, Mutation "moderation.resolveReport" => resolve_report);
    register!(registry, Mutation "moderation.hideProduct" => hide_product);
    register!(registry, Mutation "moderation.restoreProduct" => restore_product);
    register!(registry, Mutation "moderation.hideEvent" => hide_event);
    register!(registry, Mutation "moderation.restoreEvent" => restore_event);
    register!(registry, Mutation "moderation.deleteQuestion" => delete_question);
    register!(registry, Mutation "moderation.banUser" => ban_user);
    register!(registry, Mutation "moderation.unbanUser" => unban_user);
    register!(registry, Query "moderation.listProducts" => list_products);
    register!(registry, Query "moderation.listQuestions" => list_questions);
    register!(registry, Query "moderation.getUserSummary" => get_user_summary);
    register!(registry, Query "moderation.listMessages" => list_messages);
    register!(registry, Mutation "moderation.setMessageHandled" => set_message_handled);
    register!(registry, Query "moderation.listLog" => list_log);
    register!(registry, Query "moderation.isViewerAdmin" => is_viewer_admin);
    register!(registry, Query "moderation.getMenuCounts" => get_menu_counts);
}

pub struct LogEntry<'a> {
    pub admin: Uuid,
    pub action: &'a str,
    pub target_type: &'a str,
    pub target_id: Uuid,
    pub target_label: &'a str,
    pub reason: Option<&'a str>,
    pub report: Option<Uuid>,
}

pub async fn log_action(ctx: &mut Ctx, entry: LogEntry<'_>) -> sqlx::Result<()> {
    sql_exec!(ctx.conn(), "INSERT INTO moderation_log (admin_id, action, target_type, target_id, target_label, reason, report_id)
         VALUES ($1, $2::moderation_action, $3::report_target, $4, $5, $6, $7)", entry.admin, entry.action, entry.target_type, entry.target_id, entry.target_label, entry.reason, entry.report);
    ctx.touch(Topic::Admin);
    Ok(())
}

#[derive(Deserialize, Serialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "camelCase")]
enum Target {
    Product,
    Event,
    Question,
    User,
}

impl Target {
    fn as_str(self) -> &'static str {
        match self {
            Self::Product => "product",
            Self::Event => "event",
            Self::Question => "question",
            Self::User => "user",
        }
    }

    fn parse(value: &str) -> Option<Self> {
        match value {
            "product" => Some(Self::Product),
            "event" => Some(Self::Event),
            "question" => Some(Self::Question),
            "user" => Some(Self::User),
            _ => None,
        }
    }
}

#[derive(Deserialize, Clone, Copy)]
#[serde(rename_all = "camelCase")]
enum Reason {
    Illegal,
    Fraud,
    Offensive,
    PersonalData,
    Spam,
    Other,
}

impl Reason {
    fn as_str(self) -> &'static str {
        match self {
            Self::Illegal => "illegal",
            Self::Fraud => "fraud",
            Self::Offensive => "offensive",
            Self::PersonalData => "personalData",
            Self::Spam => "spam",
            Self::Other => "other",
        }
    }

    fn label(self) -> &'static str {
        match self {
            Self::Illegal => "Rechtswidriger Inhalt",
            Self::Fraud => "Betrug oder Fälschung",
            Self::Offensive => "Beleidigend oder diskriminierend",
            Self::PersonalData => "Persönliche Daten ohne Einwilligung",
            Self::Spam => "Spam oder Werbung",
            Self::Other => "Sonstiges",
        }
    }
}

/// What a report is about, for lists and mails.
#[skip_serializing_none]
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct TargetInfo {
    label: String,
    /// The item a question was asked about
    product_title: Option<String>,
    /// App path to look at the content
    path: Option<String>,
    /// Account responsible for the content, notified about decisions
    owner_id: Option<Uuid>,
    owner_name: Option<String>,
    /// Hidden by moderation, deleted or banned
    is_restricted: bool,
    exists: bool,
}

fn name_or_email(user: Option<&docs::User>) -> Option<String> {
    user.and_then(|u| u.name.clone().or_else(|| u.email.clone()))
}

async fn describe_target(ctx: &mut Ctx, target: Target, id: Uuid) -> AppResult<TargetInfo> {
    let missing = TargetInfo {
        label: "Gelöschter Inhalt".into(),
        product_title: None,
        path: None,
        owner_id: None,
        owner_name: None,
        is_restricted: true,
        exists: false,
    };
    Ok(match target {
        Target::Product => match docs::product(ctx.conn(), id).await? {
            None => missing,
            Some(product) => {
                let owner = docs::user(ctx.conn(), product.vendor_id).await?;
                TargetInfo {
                    path: Some(format!("/products/view/{}", product.id)),
                    owner_id: Some(product.vendor_id),
                    owner_name: name_or_email(owner.as_ref()),
                    is_restricted: product.moderation.is_some(),
                    exists: true,
                    product_title: None,
                    label: product.title,
                }
            }
        },
        Target::Event => match docs::event(ctx.conn(), id).await? {
            None => missing,
            Some(event) => {
                let owner = docs::user(ctx.conn(), event.organizer_id).await?;
                TargetInfo {
                    path: Some(format!("/events/view/{}", event.id)),
                    owner_id: Some(event.organizer_id),
                    owner_name: name_or_email(owner.as_ref()),
                    is_restricted: event.moderation.is_some(),
                    exists: true,
                    product_title: None,
                    label: event.title,
                }
            }
        },
        Target::Question => {
            let question: Option<(String, Uuid, Uuid, bool, String)> = sql_as!(
                fetch_optional,
                ctx.conn(),
                "SELECT q.question, q.product_id, q.asker_id, q.hidden_at IS NOT NULL, p.title
                 FROM product_questions q JOIN products p ON p.id = q.product_id WHERE q.id = $1",
                id
            );
            match question {
                None => missing,
                Some((question, product, asker, hidden, title)) => {
                    let owner = docs::user(ctx.conn(), asker).await?;
                    TargetInfo {
                        label: format!("„{question}“"),
                        product_title: Some(title),
                        path: Some(format!("/products/view/{product}")),
                        owner_id: Some(asker),
                        owner_name: name_or_email(owner.as_ref()),
                        is_restricted: hidden,
                        exists: true,
                    }
                }
            }
        }
        Target::User => match docs::user(ctx.conn(), id).await? {
            None => missing,
            Some(user) => TargetInfo {
                label: user
                    .name
                    .clone()
                    .or_else(|| user.email.clone())
                    .unwrap_or_else(|| "Unbekannt".into()),
                product_title: None,
                path: None,
                owner_id: Some(user.id),
                owner_name: name_or_email(Some(&user)),
                is_restricted: user.status.as_deref() == Some("banned"),
                exists: true,
            },
        },
    })
}

fn require_reason(reason: &str) -> AppResult<String> {
    let text = reason.trim();
    if text.chars().count() < 5 {
        return Err(AppError::bad_request("moderation.reasonRequired"));
    }
    Ok(text.chars().take(MAX_REASON_LENGTH).collect())
}

/// The optional text to the person who reported.
fn reporter_message(message: Option<&str>) -> Option<String> {
    message
        .map(str::trim)
        .filter(|text| !text.is_empty())
        .map(|text| text.chars().take(MAX_REASON_LENGTH).collect())
}

/// The way to object, below every decision.
fn contact_link(t: T) -> Option<Link> {
    t.link("moderation.contact", "/contact")
}

/// How a report ended.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Outcome {
    /// The reported content is hidden, deleted or its account banned
    Restricted,
    /// Against the rules, but dealt with in another way
    HandledOtherwise,
    Dismissed,
}

/// What the admin wrote when closing a report: the reason is for the log and the person
/// reported, only the message goes to the person who reported.
#[derive(Clone, Copy, Default)]
struct Texts<'a> {
    reason: Option<&'a str>,
    to_reporter: Option<&'a str>,
}

/// The rows of a mail to who reported: anybody may report an account by its id, so its name
/// or address stay out.
fn reporter_details(target: Target, info: &TargetInfo, t: T) -> Vec<Detail> {
    if target == Target::User {
        return vec![Detail {
            label: t.t("report.closed.target", &[]),
            value: t.t("report.account", &[]),
        }];
    }
    report_details(info, t)
}

/// The rows of a mail that say what was reported.
fn report_details(target: &TargetInfo, t: T) -> Vec<Detail> {
    let mut details = vec![Detail {
        label: t.t("report.closed.target", &[]),
        value: target.label.clone(),
    }];
    if let Some(title) = &target.product_title {
        details.push(Detail {
            label: t.t("report.product", &[]),
            value: title.clone(),
        });
    }
    details
}

/// Target, account, address and language of whoever reported.
type Reporter = (String, Uuid, Option<Uuid>, Option<String>, Option<Locale>);

/// Closes a report after a decision and tells the reporter the outcome.
async fn close_report(
    ctx: &mut Ctx,
    admin: Uuid,
    report: Uuid,
    outcome: Outcome,
    texts: Texts<'_>,
) -> AppResult<()> {
    let status = match outcome {
        Outcome::Dismissed => "dismissed",
        _ => "resolved",
    };
    let message = reporter_message(texts.to_reporter);
    let row: Option<Reporter> = sql_as!(fetch_optional, ctx.conn(), "UPDATE reports SET status = $2::report_status, resolved_at = now(), resolved_by = $3, resolution_note = $4,
           reporter_message = $5
         WHERE id = $1 AND status = 'open'
         RETURNING target_type::text, target_id, reporter_id, reporter_email, reporter_locale", report, status, admin, texts.reason, &message);
    let Some((target_type, target_id, reporter, email, locale)) = row else {
        return Ok(());
    };
    ctx.touch(Topic::Admin);
    let kind = Target::parse(&target_type).unwrap_or(Target::User);
    let target = describe_target(ctx, kind, target_id).await?;
    let content = |t: T| {
        let mut paragraphs = vec![t.t(
            match outcome {
                Outcome::Restricted => "report.closed.resolved",
                Outcome::HandledOtherwise => "report.closed.handled",
                Outcome::Dismissed => "report.closed.dismissed",
            },
            &[],
        )];
        paragraphs.extend(message.clone());
        paragraphs.push(t.t("moderation.appeal", &[]));
        Content {
            subject: t.t("report.closed.subject", &[]),
            heading: t.t("report.closed.heading", &[]),
            paragraphs,
            details: reporter_details(kind, &target, t),
            link: contact_link(t),
            moderation: true,
            ..Content::default()
        }
    };
    match (reporter, email) {
        (Some(reporter), _) => {
            notifications::notify_user(ctx, reporter, content, None, Duration::zero()).await
        }
        (None, Some(email)) => {
            notifications::notify_address(ctx, email, locale.unwrap_or_default(), content).await
        }
        _ => Ok(()),
    }
}

/// Closes all open reports about the same content once it is restricted.
async fn close_reports_for_target(
    ctx: &mut Ctx,
    admin: Uuid,
    target: Target,
    id: Uuid,
    texts: Texts<'_>,
) -> AppResult<()> {
    let reports: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT id FROM reports WHERE target_type = $1::report_target AND target_id = $2 AND status = 'open' ORDER BY created_at",
        target.as_str(),
        id
    );
    for report in reports {
        close_report(ctx, admin, report, Outcome::Restricted, texts).await?;
    }
    Ok(())
}

/// Tells the person who reported that the report arrived, with the content and the date.
/// Their own words stay out: without an account the address could be anybody's.
async fn confirm_report(
    ctx: &mut Ctx,
    kind: Target,
    target: &TargetInfo,
    email: Option<String>,
    locale: Locale,
) -> AppResult<()> {
    let now = Utc::now();
    let content = |t: T| {
        let mut details = reporter_details(kind, target, t);
        details.push(Detail {
            label: t.t("report.received.date", &[]),
            value: format_range(now, None, t.0),
        });
        Content {
            subject: t.t("report.received.subject", &[]),
            heading: t.t("report.received.heading", &[]),
            paragraphs: vec![t.t("report.received.text", &[])],
            details,
            moderation: true,
            ..Content::default()
        }
    };
    match (ctx.user, email) {
        (Some(user), _) => {
            notifications::notify_user(ctx, user, content, None, Duration::zero()).await
        }
        (None, Some(email)) => {
            if rate_limit::may_mail(ctx.conn(), "reportMail", &email.to_lowercase()).await? {
                notifications::notify_address(ctx, email, locale, content).await?;
            }
            Ok(())
        }
        _ => Ok(()),
    }
}

async fn brand(ctx: &mut Ctx) -> sqlx::Result<String> {
    let settings = site_settings(ctx).await?;
    Ok(brand_name(&ctx.state.config, settings.as_ref()))
}

async fn notify_admins_about_report(
    ctx: &mut Ctx,
    target: &TargetInfo,
    reason: &str,
) -> AppResult<()> {
    let label = target.label.as_str();
    let brand = brand(ctx).await?;
    for admin in active_admins(ctx.conn()).await? {
        notifications::notify_user(
            ctx,
            admin,
            |t: T| Content {
                subject: t.t("report.new.subject", &[("label", label)]),
                heading: t.t("report.new.heading", &[]),
                paragraphs: vec![t.t("report.new.text", &[("brand", &brand)])],
                details: report_details(target, t)
                    .into_iter()
                    .chain([Detail {
                        label: t.t("report.new.reason", &[]),
                        value: reason.to_owned(),
                    }])
                    .collect(),
                link: t.link("report.new.link", "/admin/reports"),
                footnote: Some(t.t("report.new.footnote", &[("brand", &brand)])),
                ..Content::default()
            },
            None,
            Duration::zero(),
        )
        .await?;
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ReportArgs {
    target_type: Target,
    target_id: String,
    reason: Reason,
    details: String,
    email: Option<String>,
    /// For the answers to a reporter without an account
    locale: Option<Locale>,
}

/// Reports content to the administrators. Signed-in users report with their account,
/// everybody else leaves an address for the outcome.
async fn report_content(ctx: &mut Ctx, args: ReportArgs) -> AppResult<()> {
    let user = ctx.user;
    let email = args
        .email
        .as_deref()
        .map(str::trim)
        .filter(|e| !e.is_empty())
        .map(str::to_owned);
    if user.is_none() && !email.as_ref().is_some_and(|e| EMAIL_PATTERN.is_match(e)) {
        return Err(AppError::bad_request("report.emailRequired"));
    }
    let details = args.details.trim().to_owned();
    let length = details.chars().count();
    if length < MIN_DETAILS_LENGTH {
        return Err(AppError::bad_request("report.detailsRequired"));
    }
    if length > MAX_DETAILS_LENGTH {
        return Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "report.detailsTooLong",
            &[("max", &MAX_DETAILS_LENGTH.to_string())],
        ));
    }
    let target_id = Id::parse(&args.target_id)
        .ok_or_else(|| AppError::not_found("notFound.content"))?
        .0;
    let target = describe_target(ctx, args.target_type, target_id).await?;
    if !target.exists {
        return Err(AppError::not_found("notFound.content"));
    }
    let (email, locale) = match user {
        Some(_) => (None, None),
        None => (email, args.locale),
    };
    let (last_hour, anonymous_last_hour): (i64, i64) = sql_as!(
        fetch_one,
        ctx.conn(),
        "SELECT count(*), count(*) FILTER (WHERE reporter_id IS NULL) FROM reports WHERE created_at >= now() - interval '1 hour'"
    );
    if user.is_none() && anonymous_last_hour >= MAX_ANONYMOUS_REPORTS_PER_HOUR {
        return Err(AppError::too_many_requests("report.rateLimited"));
    }
    let open_for_target: i64 = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT count(*) FROM reports WHERE target_type = $1::report_target AND target_id = $2 AND status = 'open'",
        args.target_type.as_str(),
        target_id
    );
    if open_for_target >= MAX_OPEN_REPORTS_PER_TARGET {
        return Err(AppError::bad_request("report.alreadyReported"));
    }
    let (mine, mine_for_target): (i64, i64) = sql_as!(fetch_one, ctx.conn(), "SELECT count(*), count(*) FILTER (WHERE target_type = $3::report_target AND target_id = $4)
         FROM reports WHERE status = 'open' AND (reporter_id = $1 OR ($1 IS NULL AND reporter_email = $2))", user, &email, args.target_type.as_str(), target_id);
    if mine_for_target > 0 {
        return Err(AppError::bad_request("report.youReported"));
    }
    if mine >= MAX_OPEN_REPORTS_PER_REPORTER {
        return Err(AppError::bad_request("report.tooManyOpen"));
    }
    sql_exec!(ctx.conn(), "INSERT INTO reports (target_type, target_id, reason, details, reporter_id, reporter_email, reporter_locale, status)
         VALUES ($1::report_target, $2, $3::report_reason, $4, $5, $6, $7, 'open')", args.target_type.as_str(), target_id, args.reason.as_str(), &details, user, &email, locale);
    ctx.touch(Topic::Admin);
    confirm_report(
        ctx,
        args.target_type,
        &target,
        email,
        locale.unwrap_or_default(),
    )
    .await?;
    // Further reports about the same content and floods only raise the badge count
    if open_for_target == 0 && last_hour < MAX_REPORT_MAILS_PER_HOUR {
        notify_admins_about_report(ctx, &target, args.reason.label()).await?;
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NoArgs {}

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct Overview {
    open_reports: i64,
    pending_events: i64,
    unhandled_messages: i64,
    running_events: i64,
    upcoming_events: i64,
    users: Option<i64>,
    new_users: i64,
    banned_users: i64,
    products: Option<i64>,
    #[serde(with = "ms_opt")]
    stats_updated_at: Option<DateTime<Utc>>,
    hidden_products: i64,
    hidden_events: i64,
}

/// The admin dashboard; the totals of users and items come from the hourly count.
async fn get_overview(ctx: &mut Ctx, _: NoArgs) -> AppResult<Overview> {
    require_admin(ctx).await?;
    ctx.read(Topic::Admin);
    ctx.read(Topic::Events);
    Ok(sql_as!(fetch_one, ctx.conn(), "SELECT
           (SELECT count(*) FROM reports WHERE status = 'open') AS open_reports,
           (SELECT count(*) FROM events WHERE approval_status = 'pending' AND visibility = 'public') AS pending_events,
           (SELECT count(*) FROM contact_messages WHERE handled_at IS NULL) AS unhandled_messages,
           (SELECT count(*) FROM events WHERE end_date >= now() AND start_date <= now()) AS running_events,
           (SELECT count(*) FROM events WHERE start_date > now()) AS upcoming_events,
           (SELECT users FROM platform_stats) AS users,
           (SELECT count(*) FROM users WHERE created_at >= now() - interval '7 days'
              AND managed_by_event_id IS NULL AND status IS DISTINCT FROM 'deleted') AS new_users,
           (SELECT count(*) FROM users WHERE status = 'banned' AND managed_by_event_id IS NULL) AS banned_users,
           (SELECT products FROM platform_stats) AS products,
           (SELECT updated_at FROM platform_stats) AS stats_updated_at,
           (SELECT count(*) FROM products WHERE hidden_at IS NOT NULL) AS hidden_products,
           (SELECT count(*) FROM events WHERE hidden_at IS NOT NULL) AS hidden_events"))
}

/// Counts users (people, not walk-ins or deleted accounts) and items for the overview.
async fn refresh_platform_stats(ctx: &mut Ctx, _: NoArgs) -> AppResult<()> {
    sql_exec!(ctx.conn(), "INSERT INTO platform_stats (users, products, updated_at)
         SELECT (SELECT count(*) FROM users WHERE managed_by_event_id IS NULL AND status IS DISTINCT FROM 'deleted'),
                (SELECT count(*) FROM products), now()
         ON CONFLICT (singleton) DO UPDATE SET users = EXCLUDED.users, products = EXCLUDED.products,
           updated_at = EXCLUDED.updated_at");
    ctx.touch(Topic::Admin);
    Ok(())
}

pub fn stats_job(state: AppState, _: Value) -> BoxFuture<'static, anyhow::Result<()>> {
    async move {
        crate::rpc::call(
            &state,
            None,
            "moderation.refreshPlatformStats",
            serde_json::json!({}),
        )
        .await
        .map_err(|err| anyhow::anyhow!("{err}"))?;
        Ok(())
    }
    .boxed()
}

#[derive(sqlx::FromRow)]
struct ReportRow {
    id: Uuid,
    created_at: DateTime<Utc>,
    target_type: String,
    target_id: Uuid,
    reason: String,
    details: String,
    reporter_id: Option<Uuid>,
    reporter_email: Option<String>,
    status: String,
    resolved_at: Option<DateTime<Utc>>,
    resolved_by: Option<Uuid>,
    resolution_note: Option<String>,
    reporter_message: Option<String>,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ReportView {
    #[serde(rename = "_id")]
    id: Uuid,
    #[serde(rename = "_creationTime", with = "ms")]
    creation_time: DateTime<Utc>,
    target_type: String,
    target_id: Uuid,
    reason: String,
    details: String,
    reporter_id: Option<Uuid>,
    reporter_email: Option<String>,
    status: String,
    #[serde(with = "ms")]
    created_at: DateTime<Utc>,
    #[serde(with = "ms_opt")]
    resolved_at: Option<DateTime<Utc>>,
    resolved_by: Option<Uuid>,
    resolution_note: Option<String>,
    reporter_message: Option<String>,
    target: TargetInfo,
    report_count: i64,
    reporter_label: String,
    resolver_name: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct StatusArgs {
    status: String,
}

async fn list_reports(ctx: &mut Ctx, args: StatusArgs) -> AppResult<Vec<ReportView>> {
    require_admin(ctx).await?;
    if !["open", "resolved", "dismissed"].contains(&args.status.as_str()) {
        return Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "INVALID_ARGUMENTS",
            &[("details", "status")],
        ));
    }
    ctx.read(Topic::Admin);
    let reports: Vec<ReportRow> = sql_as!(fetch_all, ctx.conn(), "SELECT id, created_at, target_type::text AS target_type, target_id, reason::text AS reason, details,
                reporter_id, reporter_email, status::text AS status, resolved_at, resolved_by, resolution_note, reporter_message
         FROM reports WHERE status = $1::report_status ORDER BY created_at DESC LIMIT $2", &args.status, LIST_LIMIT);
    let mut views = Vec::new();
    for report in reports {
        let target = describe_target(
            ctx,
            Target::parse(&report.target_type).unwrap_or(Target::User),
            report.target_id,
        )
        .await?;
        let count: i64 = sql_scalar!(
            fetch_one,
            ctx.conn(),
            "SELECT count(*) FROM reports WHERE target_type = $1::report_target AND target_id = $2",
            &report.target_type,
            report.target_id
        );
        let reporter = match report.reporter_id {
            Some(id) => docs::user(ctx.conn(), id).await?,
            None => None,
        };
        let resolver = match report.resolved_by {
            Some(id) => docs::user(ctx.conn(), id).await?,
            None => None,
        };
        views.push(ReportView {
            reporter_label: match &reporter {
                Some(reporter) => name_or_email(Some(reporter)).unwrap_or_else(|| "Nutzer".into()),
                None => report
                    .reporter_email
                    .clone()
                    .unwrap_or_else(|| "Anonym".into()),
            },
            resolver_name: name_or_email(resolver.as_ref()),
            id: report.id,
            creation_time: report.created_at,
            target_type: report.target_type,
            target_id: report.target_id,
            reason: report.reason,
            details: report.details,
            reporter_id: report.reporter_id,
            reporter_email: report.reporter_email,
            status: report.status,
            created_at: report.created_at,
            resolved_at: report.resolved_at,
            resolved_by: report.resolved_by,
            resolution_note: report.resolution_note,
            reporter_message: report.reporter_message,
            target,
            report_count: count,
        });
    }
    Ok(views)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ResolveArgs {
    report_id: Id,
    status: String,
    /// For the log, not for the reporter
    note: Option<String>,
    reporter_message: Option<String>,
}

/// Closes a report without touching the content: it is fine ("dismissed"), or it was dealt
/// with already or in another way ("resolved").
async fn resolve_report(ctx: &mut Ctx, args: ResolveArgs) -> AppResult<()> {
    let admin = require_admin(ctx).await?;
    if args.status != "resolved" && args.status != "dismissed" {
        return Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "INVALID_ARGUMENTS",
            &[("details", "status")],
        ));
    }
    let report: Option<(String, String, Uuid)> = sql_as!(
        fetch_optional,
        ctx.conn(),
        "SELECT status::text, target_type::text, target_id FROM reports WHERE id = $1",
        args.report_id.0
    );
    let (status, target_type, target_id) =
        report.ok_or_else(|| AppError::not_found("notFound.report"))?;
    if status != "open" {
        return Err(AppError::bad_request("report.closed"));
    }
    let note = args
        .note
        .as_deref()
        .map(str::trim)
        .filter(|n| !n.is_empty())
        .map(str::to_owned);
    let target = describe_target(
        ctx,
        Target::parse(&target_type).unwrap_or(Target::User),
        target_id,
    )
    .await?;
    let outcome = match args.status.as_str() {
        "dismissed" => Outcome::Dismissed,
        _ if target.is_restricted => Outcome::Restricted,
        _ => Outcome::HandledOtherwise,
    };
    let texts = Texts {
        reason: note.as_deref(),
        to_reporter: args.reporter_message.as_deref(),
    };
    close_report(ctx, admin, args.report_id.0, outcome, texts).await?;
    log_action(
        ctx,
        LogEntry {
            admin,
            action: if args.status == "resolved" {
                "resolveReport"
            } else {
                "dismissReport"
            },
            target_type: &target_type,
            target_id,
            target_label: &target.label,
            reason: note.as_deref(),
            report: Some(args.report_id.0),
        },
    )
    .await?;
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct HideProductArgs {
    product_id: Id,
    reason: String,
    report_id: Option<Id>,
    reporter_message: Option<String>,
}

async fn hide_product(ctx: &mut Ctx, args: HideProductArgs) -> AppResult<()> {
    let admin = require_admin(ctx).await?;
    let product = docs::product(ctx.conn(), args.product_id.0)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.product"))?;
    let reason = require_reason(&args.reason)?;
    sql_exec!(
        ctx.conn(),
        "UPDATE products SET hidden_at = now(), hidden_by = $2, hidden_reason = $3,
           hidden_with_ban = false WHERE id = $1",
        product.id,
        admin,
        &reason
    );
    end_dealings(ctx, &[product.id]).await?;
    touch_products(ctx, &[product.id], product.vendor_id).await?;
    log_action(
        ctx,
        LogEntry {
            admin,
            action: "hideProduct",
            target_type: "product",
            target_id: product.id,
            target_label: &product.title,
            reason: Some(&reason),
            report: args.report_id.map(|id| id.0),
        },
    )
    .await?;
    let (title, path) = (
        product.title.clone(),
        format!("/products/view/{}", product.id),
    );
    notifications::notify_user(
        ctx,
        product.vendor_id,
        |t: T| Content {
            subject: t.t("moderation.productHidden.subject", &[("title", &title)]),
            heading: t.t("moderation.productHidden.heading", &[]),
            paragraphs: vec![
                t.t("moderation.productHidden.text", &[]),
                t.t("moderation.reason", &[("reason", &reason)]),
                t.t("moderation.appeal", &[]),
            ],
            link: t.link("moderation.viewProduct", path.clone()),
            more: contact_link(t),
            moderation: true,
            ..Content::default()
        },
        Some(Area::Products),
        Duration::zero(),
    )
    .await?;
    close_reports_for_target(
        ctx,
        admin,
        Target::Product,
        product.id,
        Texts {
            reason: Some(&reason),
            to_reporter: args.reporter_message.as_deref(),
        },
    )
    .await
}

async fn touch_products(ctx: &mut Ctx, products: &[Uuid], vendor: Uuid) -> sqlx::Result<()> {
    for product in products {
        ctx.touch(Topic::Product(*product));
    }
    ctx.touch(Topic::User(vendor));
    ctx.touch(Topic::Table("products"));
    let events: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT DISTINCT event_id FROM event_products WHERE product_id = ANY($1)",
        products
    );
    for event in events {
        ctx.touch(Topic::Event(event));
    }
    Ok(())
}

/// Nobody can ask for a hidden item any more, so what buyers have running on it ends and
/// they are told: reservations and offers. An item already taken in stays in the bazaar;
/// the team still finds it, sells it at the desk and settles it.
async fn end_dealings(ctx: &mut Ctx, products: &[Uuid]) -> AppResult<()> {
    let offered: Vec<(Uuid, String)> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT ep.id, p.title FROM event_products ep JOIN products p ON p.id = ep.product_id
         JOIN events e ON e.id = ep.event_id
         WHERE ep.product_id = ANY($1) AND e.end_date >= now()
           AND EXISTS (SELECT 1 FROM product_offers o WHERE o.event_product_id = ep.id
                         AND o.status IN ('pending', 'accepted'))",
        products
    );
    for (relation, title) in offered {
        close_offers_for_event_product(ctx, relation, &title, "removed").await?;
    }
    reservations::products_gone(ctx, products).await
}

/// The items are visible again: offers that ended with `end_dealings` count again while the
/// item is still for sale. Reservations do not come back, somebody else may have it.
async fn resume_offers(ctx: &mut Ctx, products: &[Uuid]) -> AppResult<()> {
    let offered: Vec<(Uuid, String)> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT ep.id, p.title FROM event_products ep JOIN products p ON p.id = ep.product_id
         JOIN events e ON e.id = ep.event_id
         WHERE ep.product_id = ANY($1) AND ep.status = 'available' AND NOT p.sold
           AND e.start_date <= now() AND e.end_date >= now()
           AND EXISTS (SELECT 1 FROM product_offers o WHERE o.event_product_id = ep.id
                         AND o.status = 'rejected' AND o.closed_by = 'removed')",
        products
    );
    for (relation, title) in offered {
        reopen_closed_offers(ctx, relation, &title, "removed").await?;
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ProductArgs {
    product_id: Id,
}

async fn restore_product(ctx: &mut Ctx, args: ProductArgs) -> AppResult<()> {
    let admin = require_admin(ctx).await?;
    let product = docs::product(ctx.conn(), args.product_id.0)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.product"))?;
    if product.moderation.is_none() {
        return Ok(());
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE products SET hidden_at = NULL, hidden_by = NULL, hidden_reason = NULL,
           hidden_with_ban = false WHERE id = $1",
        product.id
    );
    resume_offers(ctx, &[product.id]).await?;
    touch_products(ctx, &[product.id], product.vendor_id).await?;
    log_action(
        ctx,
        LogEntry {
            admin,
            action: "restoreProduct",
            target_type: "product",
            target_id: product.id,
            target_label: &product.title,
            reason: None,
            report: None,
        },
    )
    .await?;
    let (title, path) = (
        product.title.clone(),
        format!("/products/view/{}", product.id),
    );
    notifications::notify_user(
        ctx,
        product.vendor_id,
        |t: T| Content {
            subject: t.t("moderation.productRestored.subject", &[("title", &title)]),
            heading: t.t("moderation.productRestored.heading", &[]),
            paragraphs: vec![t.t("moderation.productRestored.text", &[])],
            link: t.link("moderation.viewProduct", path.clone()),
            moderation: true,
            ..Content::default()
        },
        Some(Area::Products),
        Duration::zero(),
    )
    .await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct HideEventArgs {
    event_id: Id,
    reason: String,
    report_id: Option<Id>,
    reporter_message: Option<String>,
}

/// Hides an event from everybody except its team; works for every visibility.
async fn hide_event(ctx: &mut Ctx, args: HideEventArgs) -> AppResult<()> {
    let admin = require_admin(ctx).await?;
    let event = docs::require_event(ctx, args.event_id.0).await?;
    let reason = require_reason(&args.reason)?;
    sql_exec!(
        ctx.conn(),
        "UPDATE events SET hidden_at = now(), hidden_by = $2, hidden_reason = $3 WHERE id = $1",
        event.id,
        admin,
        &reason
    );
    ctx.touch(Topic::Event(event.id));
    ctx.touch(Topic::Events);
    log_action(
        ctx,
        LogEntry {
            admin,
            action: "hideEvent",
            target_type: "event",
            target_id: event.id,
            target_label: &event.title,
            reason: Some(&reason),
            report: args.report_id.map(|id| id.0),
        },
    )
    .await?;
    let (title, path) = (event.title.clone(), format!("/events/view/{}", event.id));
    notifications::notify_user(
        ctx,
        event.organizer_id,
        |t: T| Content {
            subject: t.t("moderation.eventHidden.subject", &[("title", &title)]),
            heading: t.t("moderation.eventHidden.heading", &[]),
            paragraphs: vec![
                t.t("moderation.eventHidden.text", &[]),
                t.t("moderation.reason", &[("reason", &reason)]),
                t.t("moderation.appeal", &[]),
            ],
            link: t.link("moderation.openEvent", path.clone()),
            more: contact_link(t),
            moderation: true,
            ..Content::default()
        },
        Some(Area::Events),
        Duration::zero(),
    )
    .await?;
    close_reports_for_target(
        ctx,
        admin,
        Target::Event,
        event.id,
        Texts {
            reason: Some(&reason),
            to_reporter: args.reporter_message.as_deref(),
        },
    )
    .await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventArgs {
    event_id: Id,
}

async fn restore_event(ctx: &mut Ctx, args: EventArgs) -> AppResult<()> {
    let admin = require_admin(ctx).await?;
    let event = docs::require_event(ctx, args.event_id.0).await?;
    if event.moderation.is_none() {
        return Ok(());
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE events SET hidden_at = NULL, hidden_by = NULL, hidden_reason = NULL WHERE id = $1",
        event.id
    );
    ctx.touch(Topic::Event(event.id));
    ctx.touch(Topic::Events);
    log_action(
        ctx,
        LogEntry {
            admin,
            action: "restoreEvent",
            target_type: "event",
            target_id: event.id,
            target_label: &event.title,
            reason: None,
            report: None,
        },
    )
    .await?;
    let (title, path) = (event.title.clone(), format!("/events/view/{}", event.id));
    notifications::notify_user(
        ctx,
        event.organizer_id,
        |t: T| Content {
            subject: t.t("moderation.eventRestored.subject", &[("title", &title)]),
            heading: t.t("moderation.eventRestored.heading", &[]),
            paragraphs: vec![t.t("moderation.eventRestored.text", &[])],
            link: t.link("moderation.openEvent", path.clone()),
            moderation: true,
            ..Content::default()
        },
        Some(Area::Events),
        Duration::zero(),
    )
    .await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct DeleteQuestionArgs {
    question_id: Id,
    reason: String,
    report_id: Option<Id>,
    reporter_message: Option<String>,
}

async fn delete_question(ctx: &mut Ctx, args: DeleteQuestionArgs) -> AppResult<()> {
    let admin = require_admin(ctx).await?;
    let question: Option<(String, Option<String>, Uuid, Uuid)> = sql_as!(
        fetch_optional,
        ctx.conn(),
        "SELECT question, answer, product_id, asker_id FROM product_questions WHERE id = $1",
        args.question_id.0
    );
    let (question, answer, product_id, asker) =
        question.ok_or_else(|| AppError::not_found("notFound.question"))?;
    let reason = require_reason(&args.reason)?;
    let product = docs::product(ctx.conn(), product_id).await?;
    close_reports_for_target(
        ctx,
        admin,
        Target::Question,
        args.question_id.0,
        Texts {
            reason: Some(&reason),
            to_reporter: args.reporter_message.as_deref(),
        },
    )
    .await?;
    sql_exec!(
        ctx.conn(),
        "DELETE FROM product_questions WHERE id = $1",
        args.question_id.0
    );
    ctx.touch(Topic::Product(product_id));
    let label = match &answer {
        Some(answer) => format!("„{question}“ / Antwort: „{answer}“"),
        None => format!("„{question}“"),
    };
    log_action(
        ctx,
        LogEntry {
            admin,
            action: "deleteQuestion",
            target_type: "question",
            target_id: args.question_id.0,
            target_label: &label,
            reason: Some(&reason),
            report: args.report_id.map(|id| id.0),
        },
    )
    .await?;
    let title = product.map(|p| p.title);
    notifications::notify_user(
        ctx,
        asker,
        |t: T| Content {
            subject: t.t("moderation.questionDeleted.subject", &[]),
            heading: t.t("moderation.questionDeleted.heading", &[]),
            paragraphs: vec![
                match &title {
                    Some(title) => t.t(
                        "moderation.questionDeleted.textProduct",
                        &[("title", title)],
                    ),
                    None => t.t("moderation.questionDeleted.text", &[]),
                },
                t.t("moderation.reason", &[("reason", &reason)]),
                t.t("moderation.appeal", &[]),
            ],
            details: vec![Detail {
                label: t.t("moderation.questionDeleted.question", &[]),
                value: question.clone(),
            }],
            link: contact_link(t),
            moderation: true,
            ..Content::default()
        },
        None,
        Duration::zero(),
    )
    .await
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct BanArgs {
    user_id: Id,
    reason: String,
    report_id: Option<Id>,
    reporter_message: Option<String>,
    /// Hides the items and public questions of the account too
    #[serde(default)]
    hide_content: bool,
}

async fn ban_user(ctx: &mut Ctx, args: BanArgs) -> AppResult<()> {
    let admin = require_admin(ctx).await?;
    let target = args.user_id.0;
    if admin == target {
        return Err(AppError::bad_request("moderation.noBanSelf"));
    }
    let user = docs::user(ctx.conn(), target)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.user"))?;
    if user.system_role.as_deref() == Some("admin") {
        return Err(AppError::bad_request("moderation.noBanAdmin"));
    }
    // No account to lock and nobody to tell; the organizers answer for them
    if user.managed_by_event_id.is_some() {
        return Err(AppError::bad_request("moderation.noBanWalkIn"));
    }
    let reason = require_reason(&args.reason)?;
    sql_exec!(
        ctx.conn(),
        "UPDATE users SET status = 'banned' WHERE id = $1",
        target
    );
    revoke_sessions(ctx.conn(), target).await?;
    ctx.touch(Topic::User(target));
    let brand = brand(ctx).await?;
    notifications::notify_user(
        ctx,
        target,
        |t: T| {
            let mut paragraphs = vec![
                t.t("moderation.banned.text", &[]),
                t.t("moderation.reason", &[("reason", &reason)]),
            ];
            if args.hide_content {
                paragraphs.push(t.t("moderation.banned.content", &[]));
            }
            paragraphs.push(t.t("moderation.appeal", &[]));
            Content {
                subject: t.t("moderation.banned.subject", &[("brand", &brand)]),
                heading: t.t("moderation.banned.heading", &[]),
                paragraphs,
                link: contact_link(t),
                moderation: true,
                ..Content::default()
            }
        },
        None,
        Duration::zero(),
    )
    .await?;
    let label = user
        .name
        .clone()
        .or_else(|| user.email.clone())
        .unwrap_or_else(|| "Unbekannt".into());
    log_action(
        ctx,
        LogEntry {
            admin,
            action: "banUser",
            target_type: "user",
            target_id: target,
            target_label: &label,
            reason: Some(&reason),
            report: args.report_id.map(|id| id.0),
        },
    )
    .await?;
    let texts = Texts {
        reason: Some(&reason),
        to_reporter: args.reporter_message.as_deref(),
    };
    if args.hide_content {
        hide_content_of(ctx, admin, target, &reason, texts).await?;
    }
    close_reports_for_target(ctx, admin, Target::User, target, texts).await
}

/// Hides the items and questions of a banned account and closes the reports about them.
/// Reported ones lose the marker of the ban, so they stay hidden when it is lifted.
async fn hide_content_of(
    ctx: &mut Ctx,
    admin: Uuid,
    user: Uuid,
    reason: &str,
    texts: Texts<'_>,
) -> AppResult<()> {
    let products: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "UPDATE products p SET hidden_at = now(), hidden_by = $2, hidden_reason = $3,
           hidden_with_ban = NOT EXISTS (SELECT 1 FROM reports r WHERE r.target_type = 'product'
                                           AND r.target_id = p.id AND r.status = 'open')
         WHERE p.vendor_id = $1 AND p.hidden_at IS NULL RETURNING p.id",
        user,
        admin,
        reason
    );
    let asked_about: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "UPDATE product_questions q SET hidden_at = now(),
           hidden_with_ban = NOT EXISTS (SELECT 1 FROM reports r WHERE r.target_type = 'question'
                                           AND r.target_id = q.id AND r.status = 'open')
         WHERE q.asker_id = $1 AND q.hidden_at IS NULL RETURNING q.product_id",
        user
    );
    for product in asked_about {
        ctx.touch(Topic::Product(product));
    }
    end_dealings(ctx, &products).await?;
    touch_products(ctx, &products, user).await?;
    let reports: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT r.id {CONTENT_REPORTS} ORDER BY r.created_at"
        )),
        user
    );
    for report in reports {
        close_report(ctx, admin, report, Outcome::Restricted, texts).await?;
    }
    Ok(())
}

/// Open reports about items and questions of the account $1
const CONTENT_REPORTS: &str = "FROM reports r WHERE r.status = 'open' AND (
       r.target_type = 'product' AND r.target_id IN (SELECT id FROM products WHERE vendor_id = $1)
    OR r.target_type = 'question'
       AND r.target_id IN (SELECT id FROM product_questions WHERE asker_id = $1))";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct UserArgs {
    user_id: Id,
}

async fn unban_user(ctx: &mut Ctx, args: UserArgs) -> AppResult<()> {
    let admin = require_admin(ctx).await?;
    let user = docs::user(ctx.conn(), args.user_id.0)
        .await?
        .ok_or_else(|| AppError::not_found("notFound.user"))?;
    if user.status.as_deref() != Some("banned") {
        return Ok(());
    }
    // An account deleted before the ban stays deleted and is anonymized after the grace period
    sql_exec!(ctx.conn(), "UPDATE users
         SET status = CASE WHEN deletion_requested_at IS NULL THEN 'active' ELSE 'deleted' END::user_status
         WHERE id = $1", user.id);
    ctx.touch(Topic::User(user.id));
    show_content_of(ctx, user.id).await?;
    let brand = brand(ctx).await?;
    notifications::notify_user(
        ctx,
        user.id,
        |t: T| Content {
            subject: t.t("moderation.unbanned.subject", &[("brand", &brand)]),
            heading: t.t("moderation.unbanned.heading", &[]),
            paragraphs: vec![t.t("moderation.unbanned.text", &[])],
            link: t.link("moderation.unbanned.link", "/login"),
            moderation: true,
            ..Content::default()
        },
        None,
        Duration::zero(),
    )
    .await?;
    let label = user
        .name
        .clone()
        .or_else(|| user.email.clone())
        .unwrap_or_else(|| "Unbekannt".into());
    log_action(
        ctx,
        LogEntry {
            admin,
            action: "unbanUser",
            target_type: "user",
            target_id: user.id,
            target_label: &label,
            reason: None,
            report: None,
        },
    )
    .await?;
    Ok(())
}

/// Shows again what only the ban hid. Items an admin hid on their own or that were reported
/// stay hidden, they are decided one by one.
async fn show_content_of(ctx: &mut Ctx, user: Uuid) -> AppResult<()> {
    let products: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "UPDATE products SET hidden_at = NULL, hidden_by = NULL, hidden_reason = NULL,
           hidden_with_ban = false
         WHERE vendor_id = $1 AND hidden_with_ban RETURNING id",
        user
    );
    let asked_about: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "UPDATE product_questions SET hidden_at = NULL, hidden_with_ban = false
         WHERE asker_id = $1 AND hidden_with_ban RETURNING product_id",
        user
    );
    for product in asked_about {
        ctx.touch(Topic::Product(product));
    }
    resume_offers(ctx, &products).await?;
    touch_products(ctx, &products, user).await?;
    Ok(())
}

/// `%term%` for ILIKE, with the wildcards of the term escaped.
fn like(term: &str) -> String {
    format!(
        "%{}%",
        term.replace('\\', "\\\\")
            .replace('%', "\\%")
            .replace('_', "\\_")
    )
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ListProductsArgs {
    search: Option<String>,
    vendor_id: Option<Id>,
    only_hidden: Option<bool>,
    page: Option<i64>,
}

/// One page of a list. `page` is the page actually delivered: when the list got shorter
/// (the last hidden item was restored), the last page instead of an empty one.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ContentPage<T> {
    items: Vec<T>,
    page: i64,
    total_pages: i64,
}

/// (page, total pages, offset) for a list of `total` rows; an empty list has one empty page.
fn content_page(requested: Option<i64>, total: i64) -> (i64, i64, i64) {
    let total_pages = ((total + CONTENT_PAGE_SIZE - 1) / CONTENT_PAGE_SIZE).max(1);
    let page = requested.unwrap_or(1).clamp(1, total_pages);
    (page, total_pages, (page - 1) * CONTENT_PAGE_SIZE)
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct AdminProduct {
    #[serde(rename = "_id")]
    id: Uuid,
    #[serde(rename = "_creationTime", with = "ms")]
    created_at: DateTime<Utc>,
    title: String,
    description: String,
    price: Decimal,
    sold: bool,
    moderation: Option<Moderation>,
    #[serde(serialize_with = "nullable")]
    image_url: Option<String>,
    vendor_id: Uuid,
    vendor_name: String,
}

fn nullable<S: serde::Serializer>(
    value: &Option<String>,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    value.serialize(serializer)
}

/// Latest items, optionally filtered by text (or ID), seller or moderation state.
async fn list_products(
    ctx: &mut Ctx,
    args: ListProductsArgs,
) -> AppResult<ContentPage<AdminProduct>> {
    require_admin(ctx).await?;
    ctx.read(Topic::Table("products"));
    let term = args
        .search
        .as_deref()
        .map(str::trim)
        .filter(|t| !t.is_empty());
    let total: i64 = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT count(*) FROM products
         WHERE ($1::uuid IS NULL OR vendor_id = $1) AND (NOT $2 OR hidden_at IS NOT NULL)
           AND ($3::text IS NULL OR title ILIKE $3 OR description ILIKE $3 OR id::text = $4)",
        args.vendor_id.map(|id| id.0),
        args.only_hidden == Some(true),
        term.map(like),
        term.map(str::to_lowercase)
    );
    let (page, total_pages, offset) = content_page(args.page, total);
    let ids: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT id FROM products
         WHERE ($1::uuid IS NULL OR vendor_id = $1) AND (NOT $2 OR hidden_at IS NOT NULL)
           AND ($3::text IS NULL OR title ILIKE $3 OR description ILIKE $3 OR id::text = $4)
         ORDER BY created_at DESC, id DESC LIMIT $5 OFFSET $6",
        args.vendor_id.map(|id| id.0),
        args.only_hidden == Some(true),
        term.map(like),
        term.map(str::to_lowercase),
        CONTENT_PAGE_SIZE,
        offset
    );
    let config = ctx.state.config.clone();
    let mut result = Vec::new();
    for id in ids {
        let Some(product) = docs::product(ctx.conn(), id).await? else {
            continue;
        };
        let vendor = docs::user(ctx.conn(), product.vendor_id).await?;
        result.push(AdminProduct {
            id: product.id,
            created_at: product.created_at,
            image_url: product
                .images
                .first()
                .map(|image| storage::url(&config, *image)),
            vendor_id: product.vendor_id,
            vendor_name: name_or_email(vendor.as_ref()).unwrap_or_else(|| "Unbekannt".into()),
            title: product.title,
            description: product.description,
            price: product.price,
            sold: product.sold,
            moderation: product.moderation,
        });
    }
    Ok(ContentPage {
        items: result,
        page,
        total_pages,
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ListQuestionsArgs {
    search: Option<String>,
    asker_id: Option<Id>,
    page: Option<i64>,
}

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct AdminQuestion {
    #[serde(rename = "_id")]
    id: Uuid,
    #[serde(rename = "_creationTime", with = "ms")]
    creation_time: DateTime<Utc>,
    event_id: Uuid,
    product_id: Uuid,
    asker_id: Uuid,
    question: String,
    answer: Option<String>,
    answered_by: Option<Uuid>,
    #[serde(with = "ms")]
    created_at: DateTime<Utc>,
    #[serde(with = "ms_opt")]
    answered_at: Option<DateTime<Utc>>,
    /// Hidden with the ban of the asker
    #[serde(with = "ms_opt")]
    hidden_at: Option<DateTime<Utc>>,
    #[sqlx(default)]
    product_title: String,
    #[sqlx(default)]
    asker_name: String,
}

/// Latest public questions and answers.
async fn list_questions(
    ctx: &mut Ctx,
    args: ListQuestionsArgs,
) -> AppResult<ContentPage<AdminQuestion>> {
    require_admin(ctx).await?;
    ctx.read(Topic::Admin);
    let term = args
        .search
        .as_deref()
        .map(str::trim)
        .filter(|t| !t.is_empty());
    let total: i64 = sql_scalar!(fetch_one, ctx.conn(), "SELECT count(*) FROM product_questions q
         WHERE ($1::uuid IS NULL OR q.asker_id = $1) AND ($2::text IS NULL OR q.question ILIKE $2 OR q.answer ILIKE $2)", args.asker_id.map(|id| id.0), term.map(like));
    let (page, total_pages, offset) = content_page(args.page, total);
    let mut questions: Vec<AdminQuestion> = sql_as!(fetch_all, ctx.conn(), "SELECT q.id, q.created_at AS creation_time, q.event_id, q.product_id, q.asker_id, q.question, q.answer,
                q.answered_by, q.created_at, q.answered_at, q.hidden_at, COALESCE(p.title, 'Gelöschter Artikel') AS product_title
         FROM product_questions q LEFT JOIN products p ON p.id = q.product_id
         WHERE ($1::uuid IS NULL OR q.asker_id = $1) AND ($2::text IS NULL OR q.question ILIKE $2 OR q.answer ILIKE $2)
         ORDER BY q.created_at DESC, q.id DESC LIMIT $3 OFFSET $4", args.asker_id.map(|id| id.0), term.map(like), CONTENT_PAGE_SIZE, offset);
    for question in &mut questions {
        let asker = docs::user(ctx.conn(), question.asker_id).await?;
        question.asker_name = name_or_email(asker.as_ref())
            .unwrap_or_else(|| display_name(asker.as_ref(), T(Locale::De)));
    }
    Ok(ContentPage {
        items: questions,
        page,
        total_pages,
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SummaryEvent {
    #[serde(rename = "_id")]
    id: Uuid,
    title: String,
    hidden: bool,
}

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct LogView {
    #[serde(rename = "_id")]
    id: Uuid,
    #[serde(rename = "_creationTime", with = "ms")]
    creation_time: DateTime<Utc>,
    admin_id: Uuid,
    action: String,
    target_type: String,
    target_id: Uuid,
    target_label: String,
    reason: Option<String>,
    report_id: Option<Uuid>,
    #[serde(with = "ms")]
    created_at: DateTime<Utc>,
    #[sqlx(default)]
    admin_name: Option<String>,
}

const LOG_COLUMNS: &str = "id, created_at AS creation_time, admin_id, action::text AS action,
    target_type::text AS target_type, target_id, target_label, reason, report_id, created_at";

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UserSummary {
    #[serde(rename = "_id")]
    id: Uuid,
    name: Option<String>,
    email: Option<String>,
    phone: Option<String>,
    status: String,
    system_role: Option<String>,
    #[serde(with = "ms")]
    created_at: DateTime<Utc>,
    #[serde(with = "ms_opt")]
    last_login_at: Option<DateTime<Utc>>,
    is_walk_in: bool,
    /// The bazaar whose team created this seller without an account
    managed_by_event: Option<SummaryEvent>,
    product_count: i64,
    hidden_product_count: i64,
    events: Vec<SummaryEvent>,
    question_count: i64,
    seller_event_count: i64,
    report_count: i64,
    /// What a ban can hide: items and questions still visible, open reports about them
    visible_question_count: i64,
    open_content_report_count: i64,
    /// What lifting the ban shows again
    ban_hid_products: i64,
    ban_hid_questions: i64,
    history: Vec<LogView>,
}

/// Everything an account has created, for the user detail view.
async fn get_user_summary(ctx: &mut Ctx, args: UserArgs) -> AppResult<Option<UserSummary>> {
    require_admin(ctx).await?;
    ctx.read(Topic::Admin);
    ctx.read(Topic::User(args.user_id.0));
    let Some(user) = docs::user(ctx.conn(), args.user_id.0).await? else {
        return Ok(None);
    };
    let (products, hidden, questions, seller_events, reports): (i64, i64, i64, i64, i64) = sql_as!(
        fetch_one,
        ctx.conn(),
        "SELECT (SELECT count(*) FROM products WHERE vendor_id = $1),
                (SELECT count(*) FROM products WHERE vendor_id = $1 AND hidden_at IS NOT NULL),
                (SELECT count(*) FROM product_questions WHERE asker_id = $1),
                (SELECT count(*) FROM event_roles WHERE user_id = $1 AND role = 'seller'),
                (SELECT count(*) FROM reports WHERE target_type = 'user' AND target_id = $1)",
        user.id
    );
    let (visible_questions, content_reports, ban_products, ban_questions): (i64, i64, i64, i64) = sql_as!(
        fetch_one,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT (SELECT count(*) FROM product_questions WHERE asker_id = $1 AND hidden_at IS NULL),
                    (SELECT count(*) {CONTENT_REPORTS}),
                    (SELECT count(*) FROM products WHERE vendor_id = $1 AND hidden_with_ban),
                    (SELECT count(*) FROM product_questions WHERE asker_id = $1 AND hidden_with_ban)"
        )),
        user.id
    );
    let events: Vec<(Uuid, String, bool)> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT id, title, hidden_at IS NOT NULL FROM events WHERE organizer_id = $1 ORDER BY created_at",
        user.id
    );
    let managed_by: Option<(Uuid, String, bool)> = sql_as!(
        fetch_optional,
        ctx.conn(),
        "SELECT id, title, hidden_at IS NOT NULL FROM events WHERE id = $1",
        user.managed_by_event_id
    );
    let history: Vec<LogView> = sql_as!(
        fetch_all,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT {LOG_COLUMNS} FROM moderation_log WHERE target_type = 'user' AND target_id = $1 ORDER BY created_at DESC"
        )),
        user.id
    );
    Ok(Some(UserSummary {
        id: user.id,
        email: user.email.clone().or_else(|| user.contact_email.clone()),
        name: user.name,
        phone: user.phone,
        status: user.status.unwrap_or_else(|| "active".into()),
        system_role: user.system_role,
        created_at: user.created_at,
        last_login_at: user.last_login_at,
        is_walk_in: user.managed_by_event_id.is_some(),
        managed_by_event: managed_by.map(|(id, title, hidden)| SummaryEvent { id, title, hidden }),
        product_count: products,
        hidden_product_count: hidden,
        events: events
            .into_iter()
            .map(|(id, title, hidden)| SummaryEvent { id, title, hidden })
            .collect(),
        question_count: questions,
        seller_event_count: seller_events,
        report_count: reports,
        visible_question_count: visible_questions,
        open_content_report_count: content_reports,
        ban_hid_products: ban_products,
        ban_hid_questions: ban_questions,
        history,
    }))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct MessagesArgs {
    handled: bool,
}

#[skip_serializing_none]
#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct MessageView {
    #[serde(rename = "_id")]
    id: Uuid,
    #[serde(rename = "_creationTime", with = "ms")]
    creation_time: DateTime<Utc>,
    name: String,
    email: String,
    message: String,
    accepted_privacy_policy: bool,
    #[serde(with = "ms")]
    created_at: DateTime<Utc>,
    #[serde(with = "ms_opt")]
    handled_at: Option<DateTime<Utc>>,
    handled_by: Option<Uuid>,
}

/// The contact inbox: open messages newest first, or handled ones by handling time.
async fn list_messages(ctx: &mut Ctx, args: MessagesArgs) -> AppResult<Vec<MessageView>> {
    require_admin(ctx).await?;
    ctx.read(Topic::Admin);
    let condition = if args.handled {
        "handled_at IS NOT NULL ORDER BY handled_at DESC"
    } else {
        "handled_at IS NULL ORDER BY created_at DESC"
    };
    Ok(sql_as!(fetch_all, ctx.conn(), sqlx::AssertSqlSafe(format!(
        "SELECT id, created_at AS creation_time, name, email, message, accepted_privacy_policy, created_at,
                handled_at, handled_by
         FROM contact_messages WHERE {condition} LIMIT $1"
    )), LIST_LIMIT))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct HandledArgs {
    message_id: Id,
    handled: bool,
}

async fn set_message_handled(ctx: &mut Ctx, args: HandledArgs) -> AppResult<()> {
    let admin = require_admin(ctx).await?;
    sql_exec!(ctx.conn(), "UPDATE contact_messages SET handled_at = CASE WHEN $2 THEN now() END, handled_by = CASE WHEN $2 THEN $3 END
         WHERE id = $1", args.message_id.0, args.handled, admin);
    ctx.touch(Topic::Admin);
    Ok(())
}

async fn list_log(ctx: &mut Ctx, _: NoArgs) -> AppResult<Vec<LogView>> {
    require_admin(ctx).await?;
    ctx.read(Topic::Admin);
    let mut entries: Vec<LogView> = sql_as!(
        fetch_all,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "SELECT {LOG_COLUMNS} FROM moderation_log ORDER BY created_at DESC LIMIT $1"
        )),
        LIST_LIMIT
    );
    for entry in &mut entries {
        let admin = docs::user(ctx.conn(), entry.admin_id).await?;
        // An anonymized admin has neither name nor address left
        entry.admin_name = Some(name_or_email(admin.as_ref()).unwrap_or_else(|| {
            match admin.and_then(|admin| admin.status) {
                Some(status) if status == "deleted" => "Gelöschtes Konto".into(),
                _ => "Admin".into(),
            }
        }));
    }
    Ok(entries)
}

/// Whether the viewer is an admin; shows the moderation tools on public pages.
async fn is_viewer_admin(ctx: &mut Ctx, _: NoArgs) -> AppResult<bool> {
    let viewer = ctx.user;
    if let Some(user) = viewer {
        ctx.read(Topic::User(user));
    }
    Ok(is_platform_admin(ctx.conn(), viewer).await?)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MenuCounts {
    open_reports: i64,
    unhandled_messages: i64,
}

/// Small counters for the admin menu; null for everybody else.
async fn get_menu_counts(ctx: &mut Ctx, _: NoArgs) -> AppResult<Option<MenuCounts>> {
    let viewer = ctx.user;
    if !is_platform_admin(ctx.conn(), viewer).await? {
        return Ok(None);
    }
    ctx.read(Topic::Admin);
    let (open_reports, unhandled_messages): (i64, i64) = sql_as!(
        fetch_one,
        ctx.conn(),
        "SELECT (SELECT count(*) FROM reports WHERE status = 'open'),
                (SELECT count(*) FROM contact_messages WHERE handled_at IS NULL)"
    );
    Ok(Some(MenuCounts {
        open_reports,
        unhandled_messages,
    }))
}
