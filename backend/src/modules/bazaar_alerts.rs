//! Mails about new bazaars near a place (#445, #487): somebody saves a postal code or town
//! with a radius and hears once when a bazaar there takes sellers, when it becomes visible to
//! everybody, or both.
//!
//! A job looks every few minutes for public bazaars that can be joined or seen now and could
//! not before. Each gets a row in `bazaar_openings` (sellers) or `bazaar_appearances`
//! (shoppers) in the same transaction as the mails about it, so it is announced once: not
//! again when the job repeats, when the bazaar is edited or when its registration closes and
//! opens again. Saving a place records what is there by then first, so only later bazaars
//! lead to a mail. Whoever waits for both gets one mail for a bazaar that opens right away
//! or at a set time; only when the team opens the registration by hand later, a second one.

use std::collections::{BTreeMap, HashSet};

use chrono::{DateTime, Duration, Utc};
use futures::FutureExt;
use futures::future::BoxFuture;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use uuid::Uuid;

use super::berlin_time::format_range;
use super::docs::{self, Event};
use super::events::is_live;
use super::features::{postal_code_refused, registration_unavailable};
use super::notifications::{self, Category, Content, T};
use super::places;
use crate::AppState;
use crate::error::{AppError, AppResult};
use crate::mail::{Detail, DetailStyle, Entry, Link};
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};

pub const OPENED_JOB: &str = "bazaarAlerts.sendOpened";
/// As in the bazaar search (RADII in src/lib/bazaarSearch.ts)
const RADII_KM: [i32; 4] = [10, 25, 50, 100];
/// Gap between two mails, so the SMTP server does not throttle
const SEND_GAP_MS: i64 = 1000;
/// Bazaars listed in one mail; the search shows the others
const MAX_LISTED: usize = 10;

pub fn register(registry: &mut Registry) {
    register!(registry, Query "bazaarAlerts.getMine" => get_mine);
    register!(registry, Mutation "bazaarAlerts.save" => save);
    register!(registry, Mutation "bazaarAlerts.setEnabled" => set_enabled);
    register!(registry, Mutation "bazaarAlerts.remove" => remove);
    register!(registry, InternalMutation "bazaarAlerts.announceOpened" => announce_opened);
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NoArgs {}

/// What a new bazaar is good for to the person.
#[derive(Clone, Copy, PartialEq, Eq, Serialize, Deserialize, sqlx::Type)]
#[serde(rename_all = "lowercase")]
#[sqlx(type_name = "text", rename_all = "lowercase")]
enum Interest {
    Sell,
    Shop,
    Both,
}

impl Interest {
    fn sells(self) -> bool {
        self != Self::Shop
    }

    fn shops(self) -> bool {
        self != Self::Sell
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Alert {
    place: String,
    radius_km: i32,
    interest: Interest,
    /// The mails are on
    enabled: bool,
}

/// The place the current user saved, if any.
async fn get_mine(ctx: &mut Ctx, _: NoArgs) -> AppResult<Option<Alert>> {
    let Some(user) = ctx.user else {
        return Ok(None);
    };
    ctx.read(Topic::User(user));
    let row: Option<(String, i32, Interest, Value)> = sql_as!(
        fetch_optional,
        ctx.conn(),
        "SELECT a.place, a.radius_km, a.interest, u.notification_prefs
         FROM bazaar_alerts a JOIN users u ON u.id = a.user_id WHERE a.user_id = $1",
        user
    );
    Ok(row.map(|(place, radius_km, interest, prefs)| Alert {
        place,
        radius_km,
        interest,
        enabled: notifications::wants_email(&prefs, Some(Category::Nearby)),
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SaveArgs {
    place: String,
    radius_km: i32,
    /// Missing from an app loaded before there was a choice: stays as it is, else selling
    interest: Option<Interest>,
}

/// Saves the place and switches the mails on.
async fn save(ctx: &mut Ctx, args: SaveArgs) -> AppResult<()> {
    let user = ctx.require_user()?;
    if !RADII_KM.contains(&args.radius_km) {
        return Err(AppError::bad_request("bazaarAlert.radius"));
    }
    let (place, (latitude, longitude)) = places::locate(&args.place)
        .ok_or_else(|| AppError::bad_request("bazaarAlert.unknownPlace"))?;
    announce(ctx).await?;
    sql_exec!(
        ctx.conn(),
        "INSERT INTO bazaar_alerts (user_id, place, latitude, longitude, radius_km, interest)
         VALUES ($1, $2, $3, $4, $5, COALESCE($6, 'sell'))
         ON CONFLICT (user_id) DO UPDATE SET place = EXCLUDED.place,
           latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude,
           radius_km = EXCLUDED.radius_km,
           interest = COALESCE($6, bazaar_alerts.interest), updated_at = now()",
        user,
        place,
        latitude,
        longitude,
        args.radius_km,
        args.interest
    );
    switch(ctx, user, true).await
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct EnabledArgs {
    enabled: bool,
}

async fn set_enabled(ctx: &mut Ctx, args: EnabledArgs) -> AppResult<()> {
    let user = ctx.require_user()?;
    if args.enabled {
        // What opened while the mails were off is no news
        announce(ctx).await?;
    }
    switch(ctx, user, args.enabled).await
}

/// The switch is a notification setting, so the unsubscribe link of the mail turns it off.
async fn switch(ctx: &mut Ctx, user: Uuid, on: bool) -> AppResult<()> {
    sql_exec!(
        ctx.conn(),
        "UPDATE users SET notification_prefs = notification_prefs || $2 WHERE id = $1",
        user,
        json!({ Category::Nearby.as_str(): on })
    );
    ctx.touch(Topic::User(user));
    Ok(())
}

/// Forgets the place.
async fn remove(ctx: &mut Ctx, _: NoArgs) -> AppResult<()> {
    let user = ctx.require_user()?;
    sql_exec!(
        ctx.conn(),
        "DELETE FROM bazaar_alerts WHERE user_id = $1",
        user
    );
    ctx.touch(Topic::User(user));
    Ok(())
}

/// Whether everybody finds the bazaar in the search.
fn is_visible(event: &Event, now: DateTime<Utc>) -> bool {
    is_live(event) && event.visibility == "public" && event.end_date > now
}

/// Whether anybody who finds the bazaar can join it now: registration open, no access code
/// and a place left.
fn takes_sellers(event: &Event, now: DateTime<Utc>) -> bool {
    is_visible(event, now)
        && registration_unavailable(event, now).is_none()
        && event.access_code.as_deref().is_none_or(str::is_empty)
        && event
            .vendor_limit
            .filter(|limit| *limit > 0)
            .is_none_or(|limit| event.seller_count.unwrap_or(0) < i64::from(limit))
}

/// Whether the registration opens by itself at a time still to come.
fn takes_sellers_later(event: &Event, now: DateTime<Utc>) -> bool {
    let opens = event.resolved_features().registration_starts_at;
    opens.is_some_and(|at| {
        at > now && registration_unavailable(event, at).is_none() && at < event.end_date
    }) && event.access_code.as_deref().is_none_or(str::is_empty)
}

/// An alert that a new bazaar lies in.
#[derive(sqlx::FromRow)]
struct Match {
    user_id: Uuid,
    place: String,
    radius_km: i32,
    interest: Interest,
    event_id: Uuid,
    zip_code: Option<String>,
    country: Option<String>,
}

/// A bazaar to tell somebody of.
struct NewBazaar<'a> {
    event: &'a Event,
    /// It takes sellers now, and the person wants to sell; else only that it takes place
    sell: bool,
}

/// What one person hears of, and the way to their search.
struct News<'a> {
    bazaars: Vec<NewBazaar<'a>>,
    search: String,
}

/// Records the bazaars in one of the two tables and returns those that were not in it. Only
/// one of two jobs at the same time gets the row; the other waits for it here. Ordered, so
/// they cannot wait for each other.
async fn record(ctx: &mut Ctx, table: &str, events: Vec<Uuid>) -> AppResult<HashSet<Uuid>> {
    if events.is_empty() {
        return Ok(HashSet::new());
    }
    let new: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        sqlx::AssertSqlSafe(format!(
            "INSERT INTO {table} (event_id)
             SELECT id FROM events WHERE id = ANY($1) ORDER BY id
             ON CONFLICT DO NOTHING RETURNING event_id"
        )),
        events
    );
    Ok(new.into_iter().collect())
}

/// Records the bazaars that appeared or opened since the last time and mails who waits for
/// them, one mail per person. Returns how many people get one.
async fn announce(ctx: &mut Ctx) -> AppResult<usize> {
    let now = Utc::now();
    let mut found: Vec<Event> = docs::events_where(
        ctx.conn(),
        "$1 AND e.visibility = 'public' AND e.end_date > now()
           AND NOT (EXISTS (SELECT 1 FROM bazaar_openings o WHERE o.event_id = e.id)
                AND EXISTS (SELECT 1 FROM bazaar_appearances a WHERE a.event_id = e.id))",
        true,
    )
    .await?
    .into_iter()
    .filter(|event| is_visible(event, now))
    .collect();
    let ids = found.iter().map(|event| event.id).collect();
    let appeared = record(ctx, "bazaar_appearances", ids).await?;
    let ids = found
        .iter()
        .filter(|event| takes_sellers(event, now))
        .map(|event| event.id)
        .collect();
    let opened = record(ctx, "bazaar_openings", ids).await?;
    found.retain(|event| appeared.contains(&event.id) || opened.contains(&event.id));
    if found.is_empty() {
        return Ok(0);
    }

    // A bazaar whose address nobody knows is near nobody
    let (mut ids, mut latitudes, mut longitudes) = (Vec::new(), Vec::new(), Vec::new());
    for event in &found {
        if let Some((latitude, longitude)) = places::event_position(event) {
            ids.push(event.id);
            latitudes.push(latitude);
            longitudes.push(longitude);
        }
    }
    // Distance on the ground as `distanceKm` in src/lib/bazaarSearch.ts. Not to the team, to
    // who sells there already and to who was excluded
    let matches: Vec<Match> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT a.user_id, a.place, a.radius_km, a.interest, b.event_id, u.zip_code, u.country
         FROM UNNEST($1::uuid[], $2::float8[], $3::float8[]) AS b(event_id, latitude, longitude)
         JOIN bazaar_alerts a ON 2 * 6371 * asin(sqrt(LEAST(1,
             sind((a.latitude - b.latitude) / 2) ^ 2
             + cosd(a.latitude) * cosd(b.latitude) * sind((a.longitude - b.longitude) / 2) ^ 2
           ))) <= a.radius_km
         JOIN users u ON u.id = a.user_id
         WHERE NOT EXISTS (SELECT 1 FROM event_roles r
                           WHERE r.event_id = b.event_id AND r.user_id = a.user_id)
           AND NOT EXISTS (SELECT 1 FROM event_exclusions x
                           WHERE x.event_id = b.event_id AND x.user_id = a.user_id)",
        ids,
        latitudes,
        longitudes
    );
    let events: BTreeMap<Uuid, &Event> = found.iter().map(|event| (event.id, event)).collect();
    let mut news: BTreeMap<Uuid, News> = BTreeMap::new();
    for found in matches {
        let event = events[&found.event_id];
        // A bazaar for its region (#304) that would turn them away as a seller
        let refused = postal_code_refused(
            &event.resolved_features(),
            found.zip_code.as_deref(),
            found.country.as_deref(),
        ) == Some("join.postalCode");
        let may_sell = found.interest.sells() && !refused;
        let sell = may_sell && opened.contains(&event.id);
        // For both, the mail about the registration follows by itself and says it all
        let shop = found.interest.shops()
            && appeared.contains(&event.id)
            && !(may_sell && takes_sellers_later(event, now));
        if !sell && !shop {
            continue;
        }
        let entry = news.entry(found.user_id).or_insert_with(|| News {
            search: format!(
                "/browse-events?q={}&km={}",
                urlencoding::encode(&found.place),
                found.radius_km
            ),
            bazaars: Vec::new(),
        });
        entry.bazaars.push(NewBazaar { event, sell });
    }
    let (users, mut news): (Vec<Uuid>, Vec<News>) = news.into_iter().unzip();
    for News { bazaars, .. } in &mut news {
        bazaars.sort_by_key(|bazaar| (bazaar.event.start_date, bazaar.event.id));
    }
    notifications::notify_each(
        ctx,
        &users,
        |index, t| news_mail(&news[index], t),
        Duration::milliseconds(SEND_GAP_MS),
    )
    .await?;
    Ok(users.len())
}

async fn announce_opened(ctx: &mut Ctx, _: NoArgs) -> AppResult<usize> {
    announce(ctx).await
}

fn page(event: &Event) -> String {
    format!("/public-events/{}", event.id)
}

/// One new bazaar with its details, or several with a link each. "The registration is open"
/// as long as that holds for all of them.
fn news_mail(News { bazaars, search }: &News, t: T) -> Content {
    if let [NewBazaar { event, sell }] = bazaars.as_slice() {
        let (kind, text) = match (sell, event.resolved_features().applications) {
            (false, _) => ("shop.one", "text"),
            // The team chooses there who gets a place (#419)
            (true, true) => ("one", "apply"),
            (true, false) => ("one", "text"),
        };
        let part = |key: &str| {
            t.t(
                &format!("nearby.{kind}.{key}"),
                &[("event", event.title.as_str())],
            )
        };
        return Content {
            subject: part("subject"),
            heading: t.t("nearby.one.heading", &[]),
            paragraphs: vec![part(text)],
            details: vec![
                Detail {
                    label: t.t("reminder.bazaar", &[]),
                    value: format_range(event.start_date, Some(event.end_date), t.0),
                },
                Detail {
                    label: t.t("reminder.location", &[]),
                    value: event.place(),
                },
            ],
            detail_style: DetailStyle::Plain,
            link: t.link("nearby.one.link", page(event)),
            category: Some(Category::Nearby),
            ..Content::default()
        };
    }
    let count = bazaars.len().to_string();
    let all_sell = bazaars.iter().all(|bazaar| bazaar.sell);
    let kind = if all_sell { "many" } else { "shop.many" };
    Content {
        subject: t.t(&format!("nearby.{kind}.subject"), &[("count", &count)]),
        heading: t.t("nearby.many.heading", &[]),
        paragraphs: vec![t.t(&format!("nearby.{kind}.text"), &[("count", &count)])],
        entries: bazaars
            .iter()
            .take(MAX_LISTED)
            .map(|NewBazaar { event, sell }| {
                let mut text = format!(
                    "{} · {}",
                    format_range(event.start_date, Some(event.end_date), t.0),
                    event.place()
                );
                if *sell && !all_sell {
                    text = format!("{text} · {}", t.t("nearby.shop.many.sell", &[]));
                }
                Entry {
                    link: Link {
                        label: event.title.clone(),
                        path: page(event),
                    },
                    text,
                }
            })
            .collect(),
        link: t.link("nearby.many.link", search.as_str()),
        category: Some(Category::Nearby),
        ..Content::default()
    }
}

/// Cron: announces new bazaars and opened registrations.
pub fn opened_job(state: AppState, _: Value) -> BoxFuture<'static, anyhow::Result<()>> {
    async move {
        crate::rpc::call(&state, None, "bazaarAlerts.announceOpened", json!({}))
            .await
            .map_err(|err| anyhow::anyhow!("{err}"))?;
        Ok(())
    }
    .boxed()
}
