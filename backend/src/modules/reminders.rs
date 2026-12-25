//! Seller reminders: the info mail the evening before the bazaar and the pickup reminder
//! after it, and the volunteers' reminder the evening before their shift (#379). And the organizers' reminder to export the settlement (#173).

use std::sync::LazyLock;

use chrono::{DateTime, Datelike, Duration, Utc};
use futures::FutureExt;
use futures::future::BoxFuture;
use regex::Regex;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use uuid::Uuid;

use super::berlin_time::{evening_before, format_date, format_range};
use super::docs::{self, Event};
use super::event_roles::load_vendors_with_calculations;
use super::events::{is_event_approved, is_published};
use super::features::{item_registration_closes_at, item_registration_is_open};
use super::notifications::{self, Category, Content, T};
use super::payouts;
use super::sales::SETTLEMENT_DAYS;
use super::slots::{self, Purpose};
use crate::AppState;
use crate::config::Retention;
use crate::error::AppResult;
use crate::i18n::Locale;
use crate::mail::{Detail, DetailStyle};
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::Id;

pub const DUE_JOB: &str = "reminders.sendDueReminders";
/// Pickup reminders only shortly after they are due, not for long-gone bazaars
const PICKUP_WINDOW_HOURS: i64 = 12;
/// A pickup can be days after the end, e.g. the next weekend
const PICKUP_LOOKBACK_HOURS: i64 = 7 * 24;
/// Lead time before a pickup that starts later than the bazaar ends
const PICKUP_LEAD_HOURS: i64 = 2;
/// Gap between two mails, so the SMTP server does not throttle
const SEND_GAP_MS: i64 = 1000;
/// Before items can no longer be registered, sellers without any are reminded
const NO_ITEMS_LEAD_HOURS: i32 = 48;
/// Not to who joined only just: the confirmation says the same
const NO_ITEMS_JOINED_HOURS: i32 = 24;
const MAX_LISTED_ITEMS: usize = 10;
/// Days before a deadline the organizers are reminded to export the settlement
const EXPORT_LEAD_DAYS: i64 = 28;
static PARAGRAPHS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\n\s*\n").unwrap());

pub fn register(registry: &mut Registry) {
    register!(registry, InternalMutation "reminders.findDueReminders" => find_due_reminders);
    register!(registry, InternalMutation "reminders.sendDayBeforeInfo" => send_day_before_info);
    register!(registry, InternalMutation "reminders.sendPickupReminder" => send_pickup_reminder);
    register!(registry, InternalMutation "reminders.sendExportReminder" => send_export_reminder);
    register!(registry, InternalMutation "reminders.sendShiftReminders" => send_shift_reminders);
    register!(registry, InternalMutation "reminders.sendNoItemsReminder" => send_no_items_reminder);
}

/// When the pickup reminder goes out: at the end, or 2 hours before a pickup that starts
/// later (e.g. the next morning), so it does not arrive the evening before.
pub fn pickup_reminder_due(event: &Event) -> DateTime<Utc> {
    match event.seller_logistics.as_ref().and_then(|l| l.pickup_start) {
        Some(start) => event
            .end_date
            .max(start - Duration::hours(PICKUP_LEAD_HOURS)),
        None => event.end_date,
    }
}

/// Blocked bazaars and those not (yet) approved or published send nothing.
fn sends_reminders(event: &Event) -> bool {
    event.moderation.is_none() && is_event_approved(event) && is_published(event)
}

/// The deadline the organizers are reminded of now to export the settlement: the end of
/// the settlement period or of the public archive (#169), from EXPORT_LEAD_DAYS before it.
pub fn export_deadline(
    end: DateTime<Utc>,
    retention: &Retention,
    now: DateTime<Utc>,
) -> Option<DateTime<Utc>> {
    [
        end + Duration::days(SETTLEMENT_DAYS),
        end + Duration::days(retention.event_public_days.into()),
    ]
    .into_iter()
    .filter(|deadline| now >= *deadline - Duration::days(EXPORT_LEAD_DAYS) && now < *deadline)
    .max()
}

fn sent_for(event: &Event, kind: &str) -> Option<DateTime<Utc>> {
    let sent = event.reminders_sent.as_ref()?;
    if kind == "dayBefore" {
        sent.day_before
    } else {
        sent.pickup
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NoArgs {}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Due {
    day_before: Vec<Uuid>,
    pickup: Vec<Uuid>,
    export: Vec<Uuid>,
    shifts: Vec<Uuid>,
    /// Items can be registered only for a little longer
    #[serde(default)]
    no_items: Vec<Uuid>,
}

/// Bazaars with sales whose settlement export is due: (id, end, deadline reminded of).
async fn export_candidates(
    ctx: &mut Ctx,
) -> sqlx::Result<Vec<(Uuid, DateTime<Utc>, Option<DateTime<Utc>>)>> {
    let retention = &ctx.state.config.retention;
    let days = SETTLEMENT_DAYS.max(retention.event_public_days.into()) as i32;
    sqlx::query_as(
        "SELECT e.id, e.end_date, e.export_reminder_sent_for FROM events e
         WHERE e.end_date < now() AND e.end_date > now() - make_interval(days => $1)
           AND EXISTS (SELECT 1 FROM purchases pu WHERE pu.event_id = e.id)
         ORDER BY e.end_date, e.id",
    )
    .bind(days)
    .fetch_all(ctx.conn())
    .await
}

/// Bazaars whose items can only be registered for `NO_ITEMS_LEAD_HOURS` more, not reminded
/// of this deadline yet. The deadline as in `item_registration_closes_at`.
async fn no_items_candidates(ctx: &mut Ctx) -> sqlx::Result<Vec<Event>> {
    docs::events_where(
        ctx.conn(),
        "e.end_date > now() AND e.start_date < now() + interval '1 year'
           AND (SELECT d.closes > now() AND d.closes <= now() + make_interval(hours => $1)
                  AND e.reminder_items_sent_for IS DISTINCT FROM d.closes
                FROM (SELECT LEAST(COALESCE(
                        to_timestamp((e.features->>'itemRegistrationEndsAt')::float8 / 1000),
                        e.dropoff_end, e.start_date), e.end_date) AS closes) d)",
        NO_ITEMS_LEAD_HOURS,
    )
    .await
}

/// A shift or a supply list somebody signed up for and has not been reminded of.
#[derive(sqlx::FromRow)]
pub struct Shift {
    entry: Uuid,
    pub user_id: Option<Uuid>,
    /// Of who signed up through the link, without an account (`volunteer_guests`)
    guest_email: Option<String>,
    guest_locale: Option<Locale>,
    pub title: String,
    pub starts: DateTime<Utc>,
    pub ends: DateTime<Utc>,
    pub variant: Option<String>,
    pub instructions: String,
}

/// What the volunteers of a bazaar are reminded of now. Read anew at sending, so a
/// withdrawn or changed shift is never in a mail.
async fn due_shifts(ctx: &mut Ctx, event: Uuid) -> sqlx::Result<Vec<Shift>> {
    let now = Utc::now();
    let shifts: Vec<Shift> = sqlx::query_as(
        "SELECT v.id AS entry, v.user_id, g.email AS guest_email, g.locale AS guest_locale, t.title, to_timestamp(t.starts / 1000.0) AS starts,
                to_timestamp(t.ends / 1000.0) AS ends, v.variant, t.instructions
         FROM volunteer_entries v JOIN volunteer_tasks t ON t.id = v.task_id
         LEFT JOIN volunteer_guests g ON g.id = v.guest_id
         WHERE v.event_id = $1 AND (v.user_id IS NOT NULL OR g.id IS NOT NULL)
           AND v.reminded_for IS DISTINCT FROM t.starts AND t.starts > $2
           AND NOT EXISTS (SELECT 1 FROM event_exclusions x
                           WHERE x.event_id = v.event_id AND x.user_id = v.user_id)
         ORDER BY t.starts, t.title, v.id",
    )
    .bind(event)
    .bind(now.timestamp_millis())
    .fetch_all(ctx.conn())
    .await?;
    Ok(shifts
        .into_iter()
        .filter(|shift| now >= evening_before(shift.starts))
        .collect())
}

/// The bazaars whose reminders are due now.
async fn find_due_reminders(ctx: &mut Ctx, _: NoArgs) -> AppResult<Due> {
    let now = Utc::now();
    let starting = docs::events_where(
        ctx.conn(),
        "e.start_date > now() AND e.start_date <= now() + make_interval(hours => $1)",
        48i32,
    )
    .await?;
    let day_before = starting
        .into_iter()
        .filter(|e| {
            sends_reminders(e)
                && sent_for(e, "dayBefore") != Some(e.start_date)
                && now >= evening_before(e.start_date)
        })
        .map(|e| e.id)
        .collect();
    let ended = docs::events_where(
        ctx.conn(),
        "e.end_date <= now() AND e.end_date >= now() - make_interval(hours => $1)",
        PICKUP_LOOKBACK_HOURS as i32,
    )
    .await?;
    let pickup = ended
        .into_iter()
        .filter(|e| {
            let due = pickup_reminder_due(e);
            // Pickup already over: a reminder would only confuse
            let over = e
                .seller_logistics
                .as_ref()
                .and_then(|l| l.pickup_end)
                .is_some_and(|end| now >= end);
            sends_reminders(e)
                && sent_for(e, "pickup") != Some(e.end_date)
                && now >= due
                && now <= due + Duration::hours(PICKUP_WINDOW_HOURS)
                && !over
        })
        .map(|e| e.id)
        .collect();
    let retention = ctx.state.config.retention.clone();
    let export = export_candidates(ctx)
        .await?
        .into_iter()
        .filter(|(_, end, sent)| {
            export_deadline(*end, &retention, now).is_some_and(|deadline| *sent != Some(deadline))
        })
        .map(|(id, ..)| id)
        .collect();
    let staffed = docs::events_where(
        ctx.conn(),
        "EXISTS (SELECT 1 FROM volunteer_tasks t WHERE t.event_id = e.id
           AND t.starts > extract(epoch FROM now()) * 1000
           AND t.starts <= extract(epoch FROM now() + make_interval(hours => $1)) * 1000)",
        48i32,
    )
    .await?;
    let mut shifts = Vec::new();
    for event in staffed.iter().filter(|e| sends_reminders(e)) {
        if !due_shifts(ctx, event.id).await?.is_empty() {
            shifts.push(event.id);
        }
    }
    let no_items = no_items_candidates(ctx)
        .await?
        .into_iter()
        .filter(|event| sends_reminders(event) && item_registration_is_open(event, now))
        .map(|event| event.id)
        .collect();
    Ok(Due {
        day_before,
        pickup,
        export,
        shifts,
        no_items,
    })
}

/// Hourly cron: each due bazaar's mails in their own transaction.
pub fn due_job(state: AppState, _: Value) -> BoxFuture<'static, anyhow::Result<()>> {
    async move {
        let call = |name: &'static str, args: Value| {
            let state = state.clone();
            async move {
                crate::rpc::call(&state, None, name, args)
                    .await
                    .map_err(|err| anyhow::anyhow!("{err}"))
            }
        };
        let due: Due =
            serde_json::from_value(call("reminders.findDueReminders", json!({})).await?)?;
        for event in due.day_before {
            call("reminders.sendDayBeforeInfo", json!({ "eventId": event })).await?;
        }
        for event in due.pickup {
            call("reminders.sendPickupReminder", json!({ "eventId": event })).await?;
        }
        for event in due.export {
            call("reminders.sendExportReminder", json!({ "eventId": event })).await?;
        }
        for event in due.no_items {
            call("reminders.sendNoItemsReminder", json!({ "eventId": event })).await?;
        }
        for event in due.shifts {
            call("reminders.sendShiftReminders", json!({ "eventId": event })).await?;
        }
        Ok(())
    }
    .boxed()
}

fn note_paragraphs(event: &Event) -> Vec<String> {
    event
        .seller_logistics
        .as_ref()
        .and_then(|l| l.note.as_deref())
        .map(str::trim)
        .filter(|n| !n.is_empty())
        .map(split_paragraphs)
        .unwrap_or_default()
}

fn split_paragraphs(text: &str) -> Vec<String> {
    PARAGRAPHS
        .split(text)
        .map(|p| p.trim().to_owned())
        .collect()
}

fn contact_paragraph(event: &Event, t: T) -> Vec<String> {
    let contact = event.contact_info.trim();
    if contact.is_empty() {
        Vec::new()
    } else {
        vec![t.t("reminder.contact", &[("contact", contact)])]
    }
}

fn range(t: T, start: Option<DateTime<Utc>>, end: Option<DateTime<Utc>>) -> Option<String> {
    start.map(|start| format_range(start, end, t.0))
}

/// The info mail on the evening before the bazaar.
pub fn day_before_info(
    event: &Event,
    item_count: i64,
    seller_number: Option<i32>,
    t: T,
) -> Content {
    let logistics = event.seller_logistics.clone().unwrap_or_default();
    let dropoff = range(t, logistics.dropoff_start, logistics.dropoff_end);
    // Direct sale: sellers stand at their items, so it is setup, not hand-in (#299)
    let direct = event.resolved_features().direct_sale;
    let mut details = vec![
        Detail {
            label: t.t("reminder.bazaar", &[]),
            value: format_range(event.start_date, Some(event.end_date), t.0),
        },
        Detail {
            label: t.t("reminder.location", &[]),
            value: event.place(),
        },
    ];
    if let Some(dropoff) = dropoff {
        details.push(Detail {
            label: t.t(
                if direct {
                    "reminder.setup"
                } else {
                    "reminder.dropoff"
                },
                &[],
            ),
            value: dropoff,
        });
    }
    if let Some(number) = seller_number {
        details.push(Detail {
            label: t.t("reminder.yourNumber", &[]),
            value: number.to_string(),
        });
    }
    details.push(Detail {
        label: t.t("reminder.yourItems", &[]),
        value: item_count.to_string(),
    });
    // When and where stands in the table above the text
    let mut paragraphs = vec![t.t("reminder.dayBefore.labels", &[])];
    paragraphs.push(t.t(
        if direct {
            "reminder.dayBefore.digitalIdSetup"
        } else {
            "reminder.dayBefore.digitalId"
        },
        &[],
    ));
    paragraphs.extend(note_paragraphs(event));
    paragraphs.extend(contact_paragraph(event, t));
    Content {
        subject: t.t("reminder.dayBefore.subject", &[("event", &event.title)]),
        heading: t.t("reminder.dayBefore.heading", &[("event", &event.title)]),
        paragraphs,
        details,
        detail_style: DetailStyle::First,
        link: t.link("reminder.dayBefore.link", "/my-products"),
        category: Some(Category::Reminders),
        ..Content::default()
    }
}

/// Until when items can be registered, while they can.
fn item_deadline(event: &Event, now: DateTime<Utc>, t: T) -> Option<Detail> {
    item_registration_is_open(event, now).then(|| Detail {
        label: t.t("reminder.itemsUntil", &[]),
        value: format_range(item_registration_closes_at(event), None, t.0),
    })
}

/// The confirmation to a new seller: when and where, their number and what comes next, with
/// the organizer's own words to them (#447). `accepted`: the team chose them (#419), so the
/// mail is an answer and not a reminder.
pub fn joined_info(
    event: &Event,
    seller_number: i32,
    welcome: Option<&str>,
    accepted: bool,
    now: DateTime<Utc>,
    t: T,
) -> Content {
    let logistics = event.seller_logistics.clone().unwrap_or_default();
    let direct = event.resolved_features().direct_sale;
    let mut details = vec![
        Detail {
            label: t.t("reminder.bazaar", &[]),
            value: format_range(event.start_date, Some(event.end_date), t.0),
        },
        Detail {
            label: t.t("reminder.location", &[]),
            value: event.place(),
        },
    ];
    details.extend(
        range(t, logistics.dropoff_start, logistics.dropoff_end).map(|value| Detail {
            label: t.t(
                if direct {
                    "reminder.setup"
                } else {
                    "reminder.dropoff"
                },
                &[],
            ),
            value,
        }),
    );
    details.push(Detail {
        label: t.t("reminder.yourNumber", &[]),
        value: seller_number.to_string(),
    });
    let deadline = item_deadline(event, now, t);
    let open = deadline.is_some();
    details.extend(deadline);
    let mut paragraphs = vec![t.t(
        if open {
            "participation.joined.text"
        } else {
            "participation.joined.textClosed"
        },
        &[],
    )];
    if accepted {
        paragraphs.insert(0, t.t("participation.joined.accepted", &[]));
    }
    paragraphs.extend(welcome.into_iter().flat_map(split_paragraphs));
    paragraphs.extend(note_paragraphs(event));
    paragraphs.extend(contact_paragraph(event, t));
    let subject = if accepted {
        "participation.joined.acceptedSubject"
    } else {
        "participation.joined.subject"
    };
    Content {
        subject: t.t(subject, &[("event", &event.title)]),
        heading: t.t("participation.joined.heading", &[("event", &event.title)]),
        paragraphs,
        details,
        detail_style: DetailStyle::First,
        link: if open {
            t.link("participation.joined.link", "/products/new")
        } else {
            t.link(
                "participation.openEvent",
                format!("/public-events/{}", event.id),
            )
        },
        category: (!accepted).then_some(Category::Reminders),
        ..Content::default()
    }
}

/// To sellers without any item, shortly before items can no longer be registered.
fn no_items_reminder(event: &Event, now: DateTime<Utc>, t: T) -> Content {
    let mut details = vec![Detail {
        label: t.t("reminder.bazaar", &[]),
        value: format_range(event.start_date, Some(event.end_date), t.0),
    }];
    details.extend(item_deadline(event, now, t));
    Content {
        subject: t.t("reminder.noItems.subject", &[("event", &event.title)]),
        heading: t.t("reminder.noItems.heading", &[]),
        paragraphs: vec![
            t.t("reminder.noItems.text", &[("event", &event.title)]),
            t.t("reminder.noItems.leave", &[]),
        ],
        details,
        detail_style: DetailStyle::First,
        link: t.link("participation.joined.link", "/products/new"),
        category: Some(Category::Reminders),
        ..Content::default()
    }
}

/// Neither items nor money wait for the seller at the bazaar. Fees are paid on site, also by
/// who chose a transfer.
fn nothing_left(event: &Event, payout: Decimal, transfer: bool, unsold: &[String]) -> bool {
    transfer
        && payout > Decimal::ZERO
        && unsold.is_empty()
        && !event.resolved_features().direct_sale
}

/// The reminder after the bazaar to pick up unsold items and the money. `unsold` without
/// what stays as a donation; `transfer`: the money goes to the seller's account.
pub fn pickup_reminder(
    event: &Event,
    sold: i64,
    payout: Decimal,
    transfer: bool,
    unsold: &[String],
    t: T,
) -> Content {
    let transfer = transfer && payout > Decimal::ZERO;
    let logistics = event.seller_logistics.clone().unwrap_or_default();
    let pickup = range(t, logistics.pickup_start, logistics.pickup_end);
    // Direct sale: sellers take down their stand and take the rest back (#299)
    let direct = event.resolved_features().direct_sale;
    let mut listed = unsold
        .iter()
        .take(MAX_LISTED_ITEMS)
        .cloned()
        .collect::<Vec<_>>()
        .join(", ");
    if unsold.len() > MAX_LISTED_ITEMS {
        listed.push_str(&t.count(
            "reminder.pickup.more",
            (unsold.len() - MAX_LISTED_ITEMS) as i64,
            &[],
        ));
    }
    let euro = notifications::format_euro(payout.abs());
    let mut paragraphs = vec![t.count("reminder.pickup.over", sold, &[("event", &event.title)])];
    if !unsold.is_empty() {
        paragraphs.push(t.t(
            if direct {
                "reminder.pickup.toTakeBack"
            } else {
                "reminder.pickup.toPickUp"
            },
            &[("items", &listed)],
        ));
    }
    if transfer {
        paragraphs.push(t.t("reminder.pickup.byTransfer", &[]));
    }
    let place = event.place();
    let nothing_left = nothing_left(event, payout, transfer, unsold);
    if nothing_left {
        paragraphs.push(t.t("reminder.pickup.nothingLeft", &[]));
    } else {
        paragraphs.push(match &pickup {
            Some(pickup) => t.t(
                if direct {
                    "reminder.pickup.whenTeardown"
                } else {
                    "reminder.pickup.when"
                },
                &[("pickup", pickup), ("location", &place)],
            ),
            None => t.t("reminder.pickup.where", &[("location", &place)]),
        });
    }
    paragraphs.extend(note_paragraphs(event));
    paragraphs.extend(contact_paragraph(event, t));
    Content {
        subject: t.t(
            if direct {
                "reminder.pickup.subjectTeardown"
            } else if nothing_left {
                "reminder.pickup.subjectTransfer"
            } else {
                "reminder.pickup.subject"
            },
            &[("event", &event.title)],
        ),
        heading: t.t(
            if direct {
                "reminder.pickup.headingTeardown"
            } else if nothing_left {
                "reminder.pickup.headingTransfer"
            } else if transfer {
                "reminder.pickup.headingItems"
            } else {
                "reminder.pickup.heading"
            },
            &[],
        ),
        paragraphs,
        details: vec![
            Detail {
                label: t.t("reminder.pickup.sold", &[]),
                value: t.count("common.items", sold, &[]),
            },
            Detail {
                label: t.t(
                    if payout < Decimal::ZERO {
                        "reminder.pickup.feeDue"
                    } else if transfer {
                        "reminder.pickup.payoutTransfer"
                    } else {
                        "reminder.pickup.payout"
                    },
                    &[],
                ),
                value: euro,
            },
            Detail {
                label: t.t(
                    if direct {
                        "reminder.pickup.unsoldTeardown"
                    } else {
                        "reminder.pickup.unsold"
                    },
                    &[],
                ),
                value: t.count("common.items", unsold.len() as i64, &[]),
            },
        ],
        link: t.link("reminder.pickup.link", "/my-sales"),
        category: Some(Category::Reminders),
        ..Content::default()
    }
}

/// The reminder of everything a volunteer signed up for the next day. Without an account
/// (`guest`) there is nothing to open but the link in the mail they got when they signed up.
pub fn shift_reminder(event: &Event, shifts: &[Shift], guest: bool, t: T) -> Content {
    let values = [("event", event.title.as_str())];
    let mut details: Vec<Detail> = shifts
        .iter()
        .map(|shift| Detail {
            label: match &shift.variant {
                Some(variant) => format!("{} ({variant})", shift.title),
                None => shift.title.clone(),
            },
            value: format_range(shift.starts, Some(shift.ends), t.0),
        })
        .collect();
    details.push(Detail {
        label: t.t("reminder.location", &[]),
        value: event.place(),
    });
    let mut paragraphs = vec![t.t("reminder.shift.text", &values)];
    // The same note on several shifts of a task is told once
    for shift in shifts {
        let note = shift.instructions.trim();
        let line = format!("{}: {note}", shift.title);
        if !note.is_empty() && !paragraphs.contains(&line) {
            paragraphs.push(line);
        }
    }
    paragraphs.push(t.t(
        if guest {
            "reminder.shift.cannotGuest"
        } else {
            "reminder.shift.cannot"
        },
        &[],
    ));
    paragraphs.extend(contact_paragraph(event, t));
    Content {
        subject: t.t("reminder.shift.subject", &values),
        heading: t.t("reminder.shift.heading", &[]),
        paragraphs,
        details,
        link: t
            .link(
                "reminder.shift.link",
                format!("/public-events/{}#mithelfen", event.id),
            )
            .filter(|_| !guest),
        category: (!guest).then_some(Category::Reminders),
        ..Content::default()
    }
}

/// The reminder to the organizers to export the settlement before `deadline`.
pub fn export_reminder(
    event: &Event,
    deadline: DateTime<Utc>,
    retention: &Retention,
    t: T,
) -> Content {
    let date = format_date(deadline, t.0);
    let settlement_ends = deadline == event.end_date + Duration::days(SETTLEMENT_DAYS);
    let first = if settlement_ends {
        t.t("reminder.export.settlementEnds", &[("date", &date)])
    } else {
        let year = event
            .end_date
            .with_timezone(&chrono_tz::Europe::Berlin)
            .year()
            + retention.records_years;
        t.t(
            "reminder.export.archiveEnds",
            &[("date", &date), ("year", &year.to_string())],
        )
    };
    Content {
        subject: t.t("reminder.export.subject", &[("event", &event.title)]),
        heading: t.t("reminder.export.heading", &[("event", &event.title)]),
        paragraphs: vec![first, t.t("reminder.export.duty", &[])],
        details: vec![
            Detail {
                label: t.t("reminder.bazaar", &[]),
                value: format_range(event.start_date, Some(event.end_date), t.0),
            },
            Detail {
                label: t.t("reminder.export.deadline", &[]),
                value: date,
            },
        ],
        link: t.link(
            "reminder.export.link",
            format!("/events/view/{}/cash", event.id),
        ),
        // The organizers have to keep the settlement; they cannot switch this off
        category: None,
        ..Content::default()
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventArgs {
    event_id: Id,
}

/// Items of the event per seller: (seller, status, title). One left to the bazaar as a
/// donation (#423) has the status "donated": nobody comes back for it.
async fn items(ctx: &mut Ctx, event: Uuid) -> sqlx::Result<Vec<(Uuid, String, String)>> {
    sqlx::query_as(
        "SELECT p.vendor_id,
                CASE WHEN ep.status = 'available' AND ep.donation_released_at IS NOT NULL
                     THEN 'donated' ELSE ep.status::text END,
                p.title FROM event_products ep JOIN products p ON p.id = ep.product_id
         WHERE ep.event_id = $1 ORDER BY ep.created_at, ep.id",
    )
    .bind(event)
    .fetch_all(ctx.conn())
    .await
}

/// To the sellers who registered nothing yet, before it is too late; once per deadline.
async fn send_no_items_reminder(ctx: &mut Ctx, args: EventArgs) -> AppResult<i64> {
    let due = no_items_candidates(ctx).await?;
    let Some(event) = due.into_iter().find(|event| event.id == args.event_id.0) else {
        return Ok(0);
    };
    let now = Utc::now();
    sql_exec!(
        ctx.conn(),
        "UPDATE events SET reminder_items_sent_for = $2 WHERE id = $1",
        event.id,
        item_registration_closes_at(&event)
    );
    // Organizer and helpers are sellers for their own items only, if at all
    let sellers: Vec<Uuid> = sqlx::query_scalar(
        "SELECT r.user_id FROM event_roles r
         WHERE r.event_id = $1 AND r.role = 'seller'
           AND r.created_at < now() - make_interval(hours => $2)
           AND NOT EXISTS (SELECT 1 FROM event_roles team WHERE team.event_id = r.event_id
                             AND team.user_id = r.user_id AND team.role <> 'seller')
           AND NOT EXISTS (SELECT 1 FROM event_exclusions x WHERE x.event_id = r.event_id
                             AND x.user_id = r.user_id)
           AND NOT EXISTS (SELECT 1 FROM event_products ep JOIN products p ON p.id = ep.product_id
                           WHERE ep.event_id = r.event_id AND p.vendor_id = r.user_id)
         ORDER BY r.created_at, r.user_id",
    )
    .bind(event.id)
    .bind(NO_ITEMS_JOINED_HOURS)
    .fetch_all(ctx.conn())
    .await?;
    notifications::notify_users(
        ctx,
        &sellers,
        |t: T| no_items_reminder(&event, now, t),
        Duration::milliseconds(SEND_GAP_MS),
    )
    .await?;
    Ok(sellers.len() as i64)
}

/// Evening before: everything sellers need, only to those with registered items; once
/// per start date (a moved bazaar gets it again).
async fn send_day_before_info(ctx: &mut Ctx, args: EventArgs) -> AppResult<i64> {
    let Some(event) = docs::event(ctx.conn(), args.event_id.0).await? else {
        return Ok(0);
    };
    if sent_for(&event, "dayBefore") == Some(event.start_date) {
        return Ok(0);
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE events SET reminder_day_before_sent_for = start_date WHERE id = $1",
        event.id
    );
    let items = items(ctx, event.id).await?;
    let sellers: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT user_id FROM event_roles WHERE event_id = $1 AND role = 'seller' ORDER BY created_at",
        event.id
    );
    let slots = slots::booked_times(ctx, &event, Purpose::Dropoff).await?;
    let mut sent = 0;
    for seller in sellers {
        let count = items
            .iter()
            .filter(|(s, status, _)| {
                *s == seller && (status == "announced" || status == "available")
            })
            .count() as i64;
        if count == 0 {
            continue;
        }
        let number = docs::event_seller(ctx.conn(), event.id, seller)
            .await?
            .and_then(|row| row.number);
        notifications::notify_user(
            ctx,
            seller,
            |t: T| {
                let mut mail = day_before_info(&event, count, number, t);
                let slot = slots.get(&seller);
                mail.details
                    .extend(slot.map(|time| slots::reminder_detail(*time, t)));
                mail
            },
            None,
            Duration::milliseconds(sent * SEND_GAP_MS),
        )
        .await?;
        sent += 1;
    }
    Ok(sent)
}

/// After the end: sellers not yet paid out who handed something in pick up their unsold
/// items and money; once per end date.
async fn send_pickup_reminder(ctx: &mut Ctx, args: EventArgs) -> AppResult<i64> {
    let Some(event) = docs::event(ctx.conn(), args.event_id.0).await? else {
        return Ok(0);
    };
    if sent_for(&event, "pickup") == Some(event.end_date) {
        return Ok(0);
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE events SET reminder_pickup_sent_for = end_date WHERE id = $1",
        event.id
    );
    let items = items(ctx, event.id).await?;
    let slots = slots::booked_times(ctx, &event, Purpose::Pickup).await?;
    let mut sent = 0;
    for vendor in load_vendors_with_calculations(ctx, event.id).await? {
        if vendor.paid {
            continue;
        }
        let own: Vec<&(Uuid, String, String)> = items
            .iter()
            .filter(|(s, ..)| *s == vendor.user.id)
            .collect();
        // Never handed anything in: nothing to pick up
        if !own
            .iter()
            .any(|(_, status, _)| status != "announced" && status != "rejected")
        {
            continue;
        }
        let sold = own.iter().filter(|(_, status, _)| status == "sold").count() as i64;
        let unsold: Vec<String> = own
            .iter()
            .filter(|(_, status, _)| status == "available")
            .map(|(.., title)| title.clone())
            .collect();
        let transfer = payouts::paid_by_transfer(ctx.conn(), &event, vendor.user.id).await?;
        // Gave everything away and gets no money: nothing to come back for
        if unsold.is_empty() && sold == 0 && vendor.payout == Decimal::ZERO {
            continue;
        }
        notifications::notify_user(
            ctx,
            vendor.user.id,
            |t: T| {
                let mut mail = pickup_reminder(&event, sold, vendor.payout, transfer, &unsold, t);
                // Next to "nothing to pick up" a booked time would only confuse
                let slot = slots
                    .get(&vendor.user.id)
                    .filter(|_| !nothing_left(&event, vendor.payout, transfer, &unsold));
                mail.details
                    .extend(slot.map(|time| slots::reminder_detail(*time, t)));
                mail
            },
            None,
            Duration::milliseconds(sent * SEND_GAP_MS),
        )
        .await?;
        sent += 1;
    }
    Ok(sent)
}

/// Before the settlement period and the public archive end: the organizer and the
/// co-organizers export the settlement; once per deadline, only for bazaars with sales.
async fn send_export_reminder(ctx: &mut Ctx, args: EventArgs) -> AppResult<i64> {
    let Some(event) = docs::event(ctx.conn(), args.event_id.0).await? else {
        return Ok(0);
    };
    let retention = ctx.state.config.retention.clone();
    let Some(deadline) = export_deadline(event.end_date, &retention, Utc::now()) else {
        return Ok(0);
    };
    let marked = sql_exec!(
        ctx.conn(),
        "UPDATE events SET export_reminder_sent_for = $2
         WHERE id = $1 AND export_reminder_sent_for IS DISTINCT FROM $2
           AND EXISTS (SELECT 1 FROM purchases WHERE event_id = $1)",
        event.id,
        deadline
    )
    .rows_affected();
    if marked == 0 {
        return Ok(0);
    }
    let mut organizers = vec![event.organizer_id];
    let helpers: Vec<Uuid> = sql_scalar!(
        fetch_all,
        ctx.conn(),
        "SELECT user_id FROM event_roles WHERE event_id = $1 AND role = 'coorganizer'
         ORDER BY created_at",
        event.id
    );
    for helper in helpers {
        if !organizers.contains(&helper) {
            organizers.push(helper);
        }
    }
    let mut sent = 0;
    for user in organizers {
        notifications::notify_user(
            ctx,
            user,
            |t: T| export_reminder(&event, deadline, &retention, t),
            None,
            Duration::milliseconds(sent * SEND_GAP_MS),
        )
        .await?;
        sent += 1;
    }
    Ok(sent)
}

/// Evening before a shift or a drop-off: one mail per volunteer with everything due then,
/// once per start time. Who the team wrote down without an account is on its list only.
async fn send_shift_reminders(ctx: &mut Ctx, args: EventArgs) -> AppResult<i64> {
    let Some(event) = docs::event(ctx.conn(), args.event_id.0).await? else {
        return Ok(0);
    };
    let mut by_user: Vec<Vec<Shift>> = Vec::new();
    let mut entries = Vec::new();
    for shift in due_shifts(ctx, event.id).await? {
        entries.push(shift.entry);
        let same =
            |own: &Shift| (own.user_id, &own.guest_email) == (shift.user_id, &shift.guest_email);
        match by_user.iter_mut().find(|shifts| same(&shifts[0])) {
            Some(shifts) => shifts.push(shift),
            None => by_user.push(vec![shift]),
        }
    }
    sql_exec!(
        ctx.conn(),
        "UPDATE volunteer_entries v SET reminded_for = t.starts
         FROM volunteer_tasks t WHERE t.id = v.task_id AND v.id = ANY($1)",
        &entries
    );
    let mut sent = 0;
    for shifts in &by_user {
        let delay = Duration::milliseconds(sent * SEND_GAP_MS);
        let person = &shifts[0];
        if let Some(user) = person.user_id {
            let mail = |t: T| shift_reminder(&event, shifts, false, t);
            notifications::notify_user(ctx, user, mail, None, delay).await?;
        } else if let Some(email) = &person.guest_email {
            let mail = |t: T| shift_reminder(&event, shifts, true, t);
            let locale = person.guest_locale.unwrap_or_default();
            notifications::notify_address_later(ctx, email.clone(), locale, mail, delay).await?;
        }
        sent += 1;
    }
    Ok(sent)
}
