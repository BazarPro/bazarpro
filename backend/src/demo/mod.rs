//! Demo data for review apps, local development, screenshots of the docs and the
//! end-to-end tests.
//!
//! `core` writes the users and events the end-to-end tests rely on straight to the
//! tables. `extended` then plays through bazaars in every state by calling the real
//! functions as organizers, sellers, buyers and admins, so the data is as consistent as
//! data from real use. Everything runs in one transaction: emails the functions
//! schedule are dropped before the commit, and the dates are moved to their final
//! values at the end.
//!
//! `bazarpro-backend seed [--force] [--locale en]`; English is for screenshots.

pub mod catalog;
pub mod core;
mod extended;

use std::collections::HashMap;

use bytes::Bytes;
use chrono::{DateTime, Duration, Utc};
use futures::future::join_all;
use serde_json::json;
use uuid::Uuid;

use crate::AppState;
use crate::error::AppResult;
use crate::i18n::Locale;
use crate::rpc::Ctx;
use crate::{mail, storage};
use catalog::{CATEGORIES, Cat, IMAGES, Text};

/// The password of every demo account
pub(crate) const PASSWORD: &str = "123456";
/// Its Lucia scrypt hash
pub(crate) const PASSWORD_HASH: &str = "65100a5141a9667926e801573731697a:6061b961e66b635a66ae6a46a35894399203d79c0b65a8518d0ff78c6e2f80630ecc8aff6da48628cb309029ca645b0756e0f8cd56bfce5c6fe2884bc1c6f323";

/// The photos of the end-to-end items, in the order the showcase hands them out.
const PRODUCT_IMAGE_KEYS: [&str; 7] = [
    "ski",
    "ski_helmet",
    "jacket",
    "boots",
    "mtb",
    "mtb_mountains",
    "bike_helmet",
];

pub struct Options {
    /// Seed even when the demo admin exists
    pub force: bool,
    pub locale: Locale,
    /// Download the photos from Unsplash (not in tests)
    pub images: bool,
}

/// What the demo writers share: language, the moment of seeding, photos and categories.
pub struct Seeder {
    pub locale: Locale,
    pub now: DateTime<Utc>,
    images: HashMap<&'static str, Uuid>,
    product_images: Vec<Uuid>,
    categories: HashMap<Cat, Uuid>,
    /// Default categories by German label
    subs: HashMap<&'static str, Uuid>,
}

pub struct UserSpec<'a> {
    pub email: &'a str,
    pub name: &'a str,
    pub first_name: Option<&'a str>,
    pub last_name: Option<&'a str>,
    pub admin: bool,
    pub status: &'a str,
    pub verified: bool,
    pub street: Option<String>,
    pub zip_code: Option<&'a str>,
    pub city: Option<&'a str>,
    pub country: Option<&'a str>,
    pub phone: Option<String>,
    pub locale: Option<Locale>,
    pub days_ago: i64,
}

impl<'a> UserSpec<'a> {
    pub fn simple(email: &'a str, name: &'a str) -> Self {
        Self {
            email,
            name,
            first_name: None,
            last_name: None,
            admin: false,
            status: "active",
            verified: true,
            street: None,
            zip_code: None,
            city: None,
            country: None,
            phone: None,
            locale: None,
            days_ago: 0,
        }
    }
}

impl Seeder {
    /// Makes sure the default categories exist in the language of the demo, with their
    /// sub-categories, as an instance gets them on its first start.
    pub async fn load(
        ctx: &mut Ctx,
        locale: Locale,
        images: HashMap<&'static str, Uuid>,
        product_images: Option<Vec<Uuid>>,
    ) -> AppResult<Self> {
        crate::modules::categories::insert_default_tree(ctx, locale == Locale::En).await?;
        let mut categories = HashMap::new();
        for (cat, names) in CATEGORIES {
            let label = names.get(locale);
            let existing: Option<Uuid> = sql_scalar!(
                fetch_optional,
                ctx.conn(),
                "SELECT id FROM categories WHERE label = $1 ORDER BY created_at LIMIT 1",
                label
            );
            let id = match existing {
                Some(id) => id,
                None => {
                    // A German demo carries the English name too; an English one needs none
                    let translations = match locale {
                        Locale::De => json!({ "en": names.en }),
                        Locale::En => json!({}),
                    };
                    sql_scalar!(
                        fetch_one,
                        ctx.conn(),
                        "INSERT INTO categories (label, translations) VALUES ($1, $2) RETURNING id",
                        label,
                        translations
                    )
                }
            };
            categories.insert(*cat, id);
        }
        // Items go into the sub-categories of the default tree
        let english = locale == Locale::En;
        let mut subs = HashMap::new();
        for category in &crate::modules::categories::DEFAULT_CATEGORIES {
            let label = crate::modules::categories::default_label(category.label, english);
            let id: Option<Uuid> = sql_scalar!(
                fetch_optional,
                ctx.conn(),
                "SELECT id FROM categories WHERE label = $1 ORDER BY created_at LIMIT 1",
                label
            );
            if let Some(id) = id {
                subs.insert(category.label, id);
            }
        }
        ctx.touch(crate::realtime::Topic::Table("categories"));
        let product_images = product_images.unwrap_or_else(|| {
            PRODUCT_IMAGE_KEYS
                .iter()
                .filter_map(|key| images.get(key).copied())
                .collect()
        });
        let now: DateTime<Utc> = sql_scalar!(fetch_one, ctx.conn(), "SELECT now()");
        Ok(Self {
            locale,
            now,
            images,
            product_images,
            categories,
            subs,
        })
    }

    pub fn text(&self, text: Text) -> &'static str {
        text.get(self.locale)
    }

    pub fn image(&self, key: &str) -> Option<Uuid> {
        self.images.get(key).copied()
    }

    pub fn product_images(&self) -> Vec<Uuid> {
        self.product_images.clone()
    }

    /// The main category, e.g. for the categories a bazaar allows.
    pub fn category(&self, cat: Cat) -> Uuid {
        self.categories[&cat]
    }

    /// The sub-category of an item, by the words of its title (catalog::sub_label).
    pub fn item_category(&self, cat: Cat, title: &str) -> Uuid {
        self.subs[catalog::sub_label(cat, title)]
    }

    /// The user with this email, created with a password account if missing.
    pub async fn ensure_user(&self, ctx: &mut Ctx, spec: &UserSpec<'_>) -> AppResult<Uuid> {
        let existing: Option<Uuid> = sql_scalar!(
            fetch_optional,
            ctx.conn(),
            "SELECT id FROM users WHERE email = $1 ORDER BY created_at LIMIT 1",
            spec.email
        );
        if let Some(id) = existing {
            return Ok(id);
        }
        let mut parts = spec.name.splitn(2, ' ');
        let first = spec.first_name.or(parts.next()).unwrap_or(spec.name);
        let last = spec.last_name.or(parts.next()).unwrap_or("User");
        let created = self.now - Duration::days(spec.days_ago);
        let id: Uuid = sql_scalar!(fetch_one, ctx.conn(), "INSERT INTO users (name, email, first_name, last_name, system_role, status, is_mail_confirmed,
               email_verified_at, needs_onboarding, street, zip_code, city, country, phone, locale, created_at)
             VALUES ($1, $2, $3, $4, $5::system_role, $6::user_status, $7, $8, false, $9, $10, $11, $12,
               $13, $14::locale, $15)
             RETURNING id", spec.name, spec.email, first, last, if spec.admin { "admin" } else { "user" }, spec.status, spec.verified, spec.verified.then_some(created), spec.street.as_deref(), spec.zip_code, spec.city, spec.country, spec.phone.as_deref(), spec.locale.map(Locale::as_str), created);
        sql_exec!(ctx.conn(), "INSERT INTO auth_accounts (user_id, provider, provider_account_id, secret, email_verified)
             VALUES ($1, 'password', $2, $3, $4)", id, spec.email, PASSWORD_HASH, spec.verified.then_some(spec.email));
        Ok(id)
    }

    pub async fn add_role(
        &self,
        ctx: &mut Ctx,
        event: Uuid,
        user: Uuid,
        role: &str,
    ) -> AppResult<()> {
        sql_exec!(
            ctx.conn(),
            "INSERT INTO event_roles (event_id, user_id, role) VALUES ($1, $2, $3::event_role_kind)
             ON CONFLICT DO NOTHING",
            event,
            user,
            role
        );
        Ok(())
    }

    /// Registers a user as seller of an event with the next seller number, like joining.
    pub async fn add_seller(
        &self,
        ctx: &mut Ctx,
        event: Uuid,
        user: Uuid,
        payout_received: bool,
    ) -> AppResult<()> {
        self.add_role(ctx, event, user, "seller").await?;
        let number: i32 = sql_scalar!(
            fetch_one,
            ctx.conn(),
            "UPDATE events SET last_seller_number = COALESCE(last_seller_number, 0) + 1
             WHERE id = $1 RETURNING last_seller_number",
            event
        );
        sql_exec!(ctx.conn(), "INSERT INTO event_sellers (event_id, user_id, payout_received, total_fee, commission_fee,
               payout_amount, number)
             VALUES ($1, $2, $3, 0, 0, 0, $4)", event, user, payout_received, number);
        Ok(())
    }

    pub async fn set_images(ctx: &mut Ctx, product: Uuid, images: &[Uuid]) -> AppResult<()> {
        for (position, file) in images.iter().enumerate() {
            sql_exec!(
                ctx.conn(),
                "INSERT INTO product_images (product_id, position, file_id) VALUES ($1, $2, $3)",
                product,
                position as i16,
                file
            );
        }
        Ok(())
    }
}

/// A grey 1×1 PNG for photos that could not be downloaded.
const PLACEHOLDER_PNG: &[u8] = &[
    0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x00, 0x00, 0x00, 0x00, 0x3A, 0x7E, 0x9B,
    0x55, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0xD8, 0x00, 0x00, 0x00,
    0xB2, 0x00, 0xB1, 0x55, 0x0A, 0xE8, 0x2A, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, 0xAE,
    0x42, 0x60, 0x82,
];

/// Downloads the photos (with `download`); a photo that fails, or all of them without
/// `download`, becomes a grey placeholder, so seeding works offline and in tests.
async fn load_images(
    state: &AppState,
    download: bool,
) -> anyhow::Result<HashMap<&'static str, Uuid>> {
    let downloads = join_all(IMAGES.iter().map(|(key, id)| async move {
        if !download {
            return (*key, None);
        }
        let response = state
            .http
            .get(catalog::image_url(id))
            .send()
            .await
            .and_then(|response| response.error_for_status());
        let bytes: Option<Bytes> = match response {
            Ok(response) => response.bytes().await.ok(),
            Err(err) => {
                tracing::warn!(%err, key, "demo photo not downloaded");
                None
            }
        };
        (*key, bytes)
    }))
    .await;
    let mut conn = state.db.acquire().await?;
    let mut images = HashMap::new();
    let mut placeholder = None;
    for (key, bytes) in downloads {
        let id = match (bytes, placeholder) {
            (Some(bytes), _) => storage::store(state, &mut conn, bytes, "image/jpeg", None).await?,
            (None, Some(id)) => id,
            (None, None) => {
                let bytes = Bytes::from_static(PLACEHOLDER_PNG);
                let id = storage::store(state, &mut conn, bytes, "image/png", None).await?;
                *placeholder.insert(id)
            }
        };
        images.insert(key, id);
    }
    Ok(images)
}

/// Inserts the demo data. Skips when the database is already seeded, because review
/// apps run it on every deploy; then it only moves the running demo bazaars to today.
pub async fn run(state: &AppState, options: Options) -> anyhow::Result<String> {
    let seeded: bool = sql_scalar!(
        fetch_one,
        &state.db,
        "SELECT EXISTS (SELECT 1 FROM users WHERE email = $1)",
        core::SEED_ADMIN_EMAIL
    );
    if seeded && !options.force {
        let mut ctx = Ctx::begin(state).await?;
        refresh_running(&mut ctx).await?;
        ctx.commit().await?;
        return Ok("Seed übersprungen: Datenbank enthält bereits Demo-Daten.".to_owned());
    }

    tracing::info!("downloading demo photos");
    let images = load_images(state, options.images).await?;
    let failed = |err: crate::error::AppError| anyhow::anyhow!("{err}");

    let mut ctx = Ctx::begin(state).await?;
    // The backend created the German default categories on its first start. Without users
    // nothing uses them yet, and `--locale en` would show them next to the English ones.
    sql_exec!(
        ctx.conn(),
        "DELETE FROM categories WHERE NOT EXISTS (SELECT 1 FROM users)"
    );
    ctx.call(None, "seed.seedFeatureFlags", json!({}))
        .await
        .map_err(failed)?;
    let seeder = Seeder::load(&mut ctx, options.locale, images, None)
        .await
        .map_err(failed)?;
    tracing::info!("inserting the test users and events");
    let users = core::insert_users(&seeder, &mut ctx)
        .await
        .map_err(failed)?;
    core::insert(&seeder, &mut ctx, &users)
        .await
        .map_err(failed)?;
    tracing::info!("playing through the demo bazaars");
    extended::insert(&seeder, &mut ctx, &users).await?;

    // Reminders are due by the dates; the demo bazaars count as reminded
    sql_exec!(
        ctx.conn(),
        "UPDATE events SET reminder_day_before_sent_for = start_date, reminder_pickup_sent_for = end_date"
    );
    // Emails the functions scheduled for the demo accounts
    sql_exec!(
        ctx.conn(),
        "DELETE FROM jobs WHERE created_at = now() AND kind = ANY($1)",
        [mail::NOTIFICATION_JOB, mail::VERIFICATION_JOB]
    );
    // Sales and sellers inserted directly get their snapshots like real ones
    crate::modules::seller_records::backfill_snapshots(ctx.conn()).await?;
    ctx.call(None, "moderation.refreshPlatformStats", json!({}))
        .await
        .map_err(failed)?;
    ctx.commit().await.map_err(failed)?;
    Ok(if options.images {
        "Seeding abgeschlossen! Bilder wurden geladen und zugeordnet."
    } else {
        "Seeding abgeschlossen (ohne Fotos)."
    }
    .to_owned())
}

/// Bazaars that should be running whenever someone looks at a review app.
const RUNNING_TITLES: [Text; 4] = [
    core::SHOWCASE_TITLE,
    extended::KIDS_TITLE,
    extended::BIKE_MARKET_TITLE,
    extended::EDGE_WORD_TITLE,
];

/// Review apps keep their database across deploys, so the bazaars seeded with the first
/// deploy would be over after a while: moves each one ending within a day to "started two
/// hours ago" (on the full hour), keeping its length. Hand-in and pickup move along by the
/// same span: left behind, they stood days before the sale.
pub async fn refresh_running(ctx: &mut Ctx) -> AppResult<()> {
    let titles: Vec<&str> = RUNNING_TITLES
        .iter()
        .flat_map(|title| [title.de, title.en])
        .collect();
    // First what refers to the old start: the volunteer plan and who was at the cash registers
    sql_exec!(
        ctx.conn(),
        "WITH moved AS (
           SELECT id, date_trunc('hour', now()) - interval '2 hours' - start_date AS by FROM events
           WHERE title = ANY($1) AND end_date < now() + interval '1 day'),
         tasks AS (
           UPDATE volunteer_tasks t SET starts = starts + (extract(epoch FROM m.by) * 1000)::bigint,
             ends = ends + (extract(epoch FROM m.by) * 1000)::bigint
           FROM moved m WHERE t.event_id = m.id)
         UPDATE cash_register_shifts s SET started_at = started_at + m.by, ended_at = ended_at + m.by
         FROM moved m JOIN cash_registers r ON r.event_id = m.id WHERE r.id = s.register_id",
        &titles
    );
    let moved: Vec<Uuid> = sql_scalar!(fetch_all, ctx.conn(), "UPDATE events SET
           dropoff_start = dropoff_start + (date_trunc('hour', now()) - interval '2 hours' - start_date),
           dropoff_end = dropoff_end + (date_trunc('hour', now()) - interval '2 hours' - start_date),
           pickup_start = pickup_start + (date_trunc('hour', now()) - interval '2 hours' - start_date),
           pickup_end = pickup_end + (date_trunc('hour', now()) - interval '2 hours' - start_date),
           end_date = date_trunc('hour', now()) - interval '2 hours' + (end_date - start_date),
           start_date = date_trunc('hour', now()) - interval '2 hours',
           features = CASE WHEN features ? 'discountStartsAt'
             THEN jsonb_set(features, '{discountStartsAt}',
               to_jsonb((extract(epoch FROM now() - interval '1 hour') * 1000)::bigint))
             ELSE features END
             || CASE WHEN features ? 'itemRegistrationEndsAt'
               THEN jsonb_build_object('itemRegistrationEndsAt', (extract(epoch FROM
                 date_trunc('hour', now()) - interval '2 hours' + (end_date - start_date)) * 1000)::bigint)
               ELSE '{}'::jsonb END
             || CASE WHEN features ? 'reservationsEndAt'
               THEN jsonb_build_object('reservationsEndAt', (extract(epoch FROM
                 date_trunc('hour', now()) - interval '2 hours' + (end_date - start_date)) * 1000)::bigint)
               ELSE '{}'::jsonb END,
           reminder_day_before_sent_for = date_trunc('hour', now()) - interval '2 hours'
         WHERE title = ANY($1) AND end_date < now() + interval '1 day'
         RETURNING id", &titles);
    sql_exec!(
        ctx.conn(),
        "UPDATE events SET reminder_pickup_sent_for = end_date WHERE id = ANY($1)",
        &moved
    );
    for id in moved {
        ctx.touch(crate::realtime::Topic::Event(id));
    }
    ctx.touch(crate::realtime::Topic::Events);
    Ok(())
}

/// `seed.createFeatureShowcase`: another showcase with its own title, so end-to-end tests
/// that change data (offers, sales, …) do not interfere with each other.
pub async fn create_feature_showcase(
    ctx: &mut Ctx,
    title: &str,
    locale: Locale,
) -> AppResult<core::Showcase> {
    let images: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT file_id FROM product_images GROUP BY file_id ORDER BY min(position), file_id"
    );
    let cover = images.first().copied();
    let seeder = Seeder::load(ctx, locale, HashMap::new(), Some(images)).await?;
    let mut user = async |email: &str| -> AppResult<Uuid> {
        let id: Option<Uuid> = sql_scalar!(
            fetch_optional,
            ctx.conn(),
            "SELECT id FROM users WHERE email = $1",
            email
        );
        id.ok_or_else(|| {
            crate::error::AppError::coded(
                axum::http::StatusCode::NOT_FOUND,
                "SEED_USER_MISSING",
                &[("email", email)],
            )
        })
    };
    let users = core::ShowcaseUsers {
        organizer: user("user1@bazarpro.de").await?,
        helper: user("user2@bazarpro.de").await?,
        sellers: [
            user("seller@bazarpro.de").await?,
            user("user3@bazarpro.de").await?,
            user("haendler@bazarpro.de").await?,
        ],
        buyers: [
            user("kaeufer1@bazarpro.de").await?,
            user("kaeufer2@bazarpro.de").await?,
        ],
    };
    let showcase = core::insert_feature_showcase(&seeder, ctx, title, &users, cover).await?;
    ctx.touch(crate::realtime::Topic::Events);
    Ok(showcase)
}
