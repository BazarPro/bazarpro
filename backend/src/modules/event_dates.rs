//! The drop-off and pickup dates of a bazaar. The first of each has its own columns, more of
//! them are among the further dates (`features.extraDates`, #422) with a kind. Deadlines count
//! until the last one, mails name them all.

use chrono::{DateTime, Utc};
use serde::Deserialize;
use serde_json::Value;

use super::berlin_time::format_range;
use super::docs::{Event, SellerLogistics};
use super::notifications::T;
use crate::shape::from_ms;

/// What a further date is; without one it is only announced under its own name.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum DateKind {
    Dropoff,
    Pickup,
    Entry,
}

impl DateKind {
    pub fn key(self) -> &'static str {
        match self {
            Self::Dropoff => "dropoff",
            Self::Pickup => "pickup",
            Self::Entry => "entry",
        }
    }
}

pub struct Date {
    pub start: DateTime<Utc>,
    pub end: Option<DateTime<Utc>>,
    /// Only when it is not where the bazaar is
    pub place: Option<String>,
}

impl Date {
    /// "Samstag, 17. Oktober 2026, 16:00–17:00 Uhr (Turnhalle)"
    pub fn text(&self, t: T) -> String {
        let range = format_range(self.start, self.end, t.0);
        match &self.place {
            Some(place) => format!("{range} ({place})"),
            None => range,
        }
    }
}

fn further<'a>(
    features: Option<&'a Value>,
    kind: DateKind,
) -> impl Iterator<Item = &'a Value> + 'a {
    let dates = features
        .and_then(|features| features.get("extraDates"))
        .and_then(Value::as_array);
    dates
        .into_iter()
        .flatten()
        .filter(move |date| date.get("kind").and_then(Value::as_str) == Some(kind.key()))
}

fn time(date: &Value, key: &str) -> Option<DateTime<Utc>> {
    date.get(key).and_then(Value::as_f64).and_then(from_ms)
}

/// The end of the last date of this kind; `first`: the end in its own column.
pub fn last_end(
    features: Option<&Value>,
    kind: DateKind,
    first: Option<DateTime<Utc>>,
) -> Option<DateTime<Utc>> {
    further(features, kind)
        .filter_map(|date| time(date, "end"))
        .chain(first)
        .max()
}

/// `last_end` in SQL, for `alias` of the table events.
pub fn last_end_sql(alias: &str, kind: DateKind) -> String {
    let kind = kind.key();
    format!(
        "GREATEST({alias}.{kind}_end, (SELECT max(to_timestamp((d->>'end')::float8 / 1000))
           FROM jsonb_array_elements(CASE jsonb_typeof({alias}.features->'extraDates')
             WHEN 'array' THEN {alias}.features->'extraDates' ELSE '[]' END) d
           WHERE d->>'kind' = '{kind}'))"
    )
}

impl Event {
    /// Every drop-off or pickup, the first one first.
    pub fn dates(&self, kind: DateKind) -> Vec<Date> {
        let (start, end) = self.first_date(kind);
        let mut dates: Vec<Date> = further(self.features.as_ref(), kind)
            .filter_map(|date| {
                Some(Date {
                    start: time(date, "start")?,
                    end: time(date, "end"),
                    place: date.get("place").and_then(Value::as_str).map(str::to_owned),
                })
            })
            .collect();
        dates.extend(start.map(|start| Date {
            start,
            end,
            place: None,
        }));
        dates.sort_by_key(|date| date.start);
        dates
    }

    pub fn last_end(&self, kind: DateKind) -> Option<DateTime<Utc>> {
        last_end(self.features.as_ref(), kind, self.first_date(kind).1)
    }

    fn first_date(&self, kind: DateKind) -> (Option<DateTime<Utc>>, Option<DateTime<Utc>>) {
        let SellerLogistics {
            dropoff_start,
            dropoff_end,
            pickup_start,
            pickup_end,
        } = self.seller_logistics.clone().unwrap_or_default();
        match kind {
            DateKind::Dropoff => (dropoff_start, dropoff_end),
            DateKind::Pickup => (pickup_start, pickup_end),
            DateKind::Entry => (None, None),
        }
    }
}
