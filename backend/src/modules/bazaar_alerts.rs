//! Mails about newly opened registrations near a place (#445): a seller saves a postal code
//! or town with a radius, and hears once when a bazaar there takes sellers.
//!
//! A job looks every few minutes for public bazaars that can be joined now and could not
//! before. Each gets a row in `bazaar_openings` in the same transaction as the mails about
//! it, so it is announced once: not again when the job repeats, when the bazaar is edited or
//! when its registration closes and opens again. Saving a place records what is open by then
//! first, so only later openings lead to a mail.

use std::collections::BTreeMap;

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

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Alert {
    place: String,
    radius_km: i32,
    /// The mails are on
    enabled: bool,
}

/// The place the current user saved, if any.
async fn get_mine(ctx: &mut Ctx, _: NoArgs) -> AppResult<Option<Alert>> {
    let Some(user) = ctx.user else {
        return Ok(None);
    };
    ctx.read(Topic::User(user));
    let row: Option<(String, i32, Value)> = sql_as!(
        fetch_optional,
        ctx.conn(),
        "SELECT a.place, a.radius_km, u.notification_prefs
         FROM bazaar_alerts a JOIN users u ON u.id = a.user_id WHERE a.user_id = $1",
        user
    );
    Ok(row.map(|(place, radius_km, prefs)| Alert {
        place,
        radius_km,
        enabled: notifications::wants_email(&prefs, Some(Category::Nearby)),
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SaveArgs {
    place: String,
    radius_km: i32,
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
        "INSERT INTO bazaar_alerts (user_id, place, latitude, longitude, radius_km)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (user_id) DO UPDATE SET place = EXCLUDED.place,
           latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude,
           radius_km = EXCLUDED.radius_km, updated_at = now()",
        user,
        place,
        latitude,
        longitude,
        args.radius_km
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

/// Whether anybody who finds the bazaar can join it now: public, registration open, no
/// access code and a place left.
fn takes_sellers(event: &Event, now: DateTime<Utc>) -> bool {
    is_live(event)
        && event.visibility == "public"
        && event.end_date > now
        && registration_unavailable(event, now).is_none()
        && event.access_code.as_deref().is_none_or(str::is_empty)
        && event
            .vendor_limit
            .filter(|limit| *limit > 0)
            .is_none_or(|limit| event.seller_count.unwrap_or(0) < i64::from(limit))
}

/// An alert that a newly opened bazaar lies in.
#[derive(sqlx::FromRow)]
struct Match {
    user_id: Uuid,
    place: String,
    radius_km: i32,
    event_id: Uuid,
    zip_code: Option<String>,
    country: Option<String>,
}

/// What one person hears of, and the way to their search.
struct News<'a> {
    events: Vec<&'a Event>,
    search: String,
}

/// Records the bazaars that opened since the last time and mails who waits for them, one
/// mail per person. Returns how many people get one.
async fn announce(ctx: &mut Ctx) -> AppResult<usize> {
    let now = Utc::now();
    let mut opened: Vec<Event> = docs::events_where(
        ctx.conn(),
        "$1 AND e.visibility = 'public' AND e.end_date > now()
           AND NOT EXISTS (SELECT 1 FROM bazaar_openings o WHERE o.event_id = e.id)",
        true,
    )
    .await?
    .into_iter()
    .filter(|event| takes_sellers(event, now))
    .collect();
    if opened.is_empty() {
        return Ok(0);
    }
    // Only one of two jobs at the same time gets the row; the other waits for it here.
    // Ordered, so they cannot wait for each other
    let ids: Vec<Uuid> = opened.iter().map(|event| event.id).collect();
    let new: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "INSERT INTO bazaar_openings (event_id)
         SELECT id FROM events WHERE id = ANY($1) ORDER BY id
         ON CONFLICT DO NOTHING RETURNING event_id",
        ids
    );
    opened.retain(|event| new.contains(&event.id));

    // A bazaar whose address nobody knows is near nobody
    let (mut ids, mut latitudes, mut longitudes) = (Vec::new(), Vec::new(), Vec::new());
    for event in &opened {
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
        "SELECT a.user_id, a.place, a.radius_km, b.event_id, u.zip_code, u.country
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
    let events: BTreeMap<Uuid, &Event> = opened.iter().map(|event| (event.id, event)).collect();
    let mut news: BTreeMap<Uuid, News> = BTreeMap::new();
    for found in matches {
        let event = events[&found.event_id];
        // A bazaar for its region (#304) that would turn them away
        let refused = postal_code_refused(
            &event.resolved_features(),
            found.zip_code.as_deref(),
            found.country.as_deref(),
        );
        if refused == Some("join.postalCode") {
            continue;
        }
        let entry = news.entry(found.user_id).or_insert_with(|| News {
            search: format!(
                "/browse-events?q={}&km={}",
                urlencoding::encode(&found.place),
                found.radius_km
            ),
            events: Vec::new(),
        });
        entry.events.push(event);
    }
    let (users, mut news): (Vec<Uuid>, Vec<News>) = news.into_iter().unzip();
    for News { events, .. } in &mut news {
        events.sort_by_key(|event| (event.start_date, event.id));
    }
    notifications::notify_each(
        ctx,
        &users,
        |index, t| opened_mail(&news[index], t),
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

/// "The registration is open": one bazaar with its details, or several with a link each.
fn opened_mail(News { events, search }: &News, t: T) -> Content {
    if let [event] = events.as_slice() {
        // The team chooses there who gets a place (#419)
        let text = match event.resolved_features().applications {
            true => "nearby.one.apply",
            false => "nearby.one.text",
        };
        return Content {
            subject: t.t("nearby.one.subject", &[("event", &event.title)]),
            heading: t.t("nearby.one.heading", &[]),
            paragraphs: vec![t.t(text, &[("event", &event.title)])],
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
    let count = events.len().to_string();
    Content {
        subject: t.t("nearby.many.subject", &[("count", &count)]),
        heading: t.t("nearby.many.heading", &[]),
        paragraphs: vec![t.t("nearby.many.text", &[("count", &count)])],
        entries: events
            .iter()
            .take(MAX_LISTED)
            .map(|event| Entry {
                link: Link {
                    label: event.title.clone(),
                    path: page(event),
                },
                text: format!(
                    "{} · {}",
                    format_range(event.start_date, Some(event.end_date), t.0),
                    event.place()
                ),
            })
            .collect(),
        link: t.link("nearby.many.link", search.as_str()),
        category: Some(Category::Nearby),
        ..Content::default()
    }
}

/// Cron: announces the bazaars whose registration opened.
pub fn opened_job(state: AppState, _: Value) -> BoxFuture<'static, anyhow::Result<()>> {
    async move {
        crate::rpc::call(&state, None, "bazaarAlerts.announceOpened", json!({}))
            .await
            .map_err(|err| anyhow::anyhow!("{err}"))?;
        Ok(())
    }
    .boxed()
}
