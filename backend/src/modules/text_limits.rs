//! How long what organizers and sellers type may be (src/shared/textLimits.json, which the
//! forms read too). Longer texts work, but look bad on cards, labels and phones. A text
//! saved before a limit existed stays allowed as long as it is not changed.

use std::sync::LazyLock;

use axum::http::StatusCode;
use serde_json::Value;

use crate::error::{AppError, AppResult};

static LIMITS: LazyLock<Value> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../../src/shared/textLimits.json"))
        .expect("textLimits.json is valid JSON")
});

/// The limit of a field in textLimits.json, e.g. `eventTitle`.
pub fn limit(field: &str) -> usize {
    LIMITS[field]
        .as_u64()
        .unwrap_or_else(|| panic!("no text limit for {field}")) as usize
}

/// Refuses `value` when it is longer than the field allows and differs from `previous`
/// (what is stored), with the error `text.tooLong.<field>` and the limit as `max`.
pub fn check(field: &'static str, value: &str, previous: Option<&str>) -> AppResult<()> {
    let max = limit(field);
    if value.trim().chars().count() <= max || previous.is_some_and(|p| p.trim() == value.trim()) {
        return Ok(());
    }
    let code: &'static str = match field {
        "eventTitle" => "text.tooLong.eventTitle",
        "eventLocation" => "text.tooLong.eventLocation",
        "eventDescription" => "text.tooLong.eventDescription",
        "eventContact" => "text.tooLong.eventContact",
        "eventWelcome" => "text.tooLong.eventWelcome",
        "itemTitle" => "text.tooLong.itemTitle",
        "itemDescription" => "text.tooLong.itemDescription",
        "personName" => "text.tooLong.personName",
        _ => "text.tooLong.other",
    };
    Err(AppError::coded(
        StatusCode::BAD_REQUEST,
        code,
        &[("max", &max.to_string())],
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_field_has_a_limit() {
        for field in [
            "eventTitle",
            "eventLocation",
            "eventDescription",
            "eventContact",
            "eventWelcome",
            "itemTitle",
            "itemDescription",
            "personName",
            "address",
        ] {
            assert!(limit(field) > 0, "{field}");
        }
    }

    #[test]
    fn longer_texts_only_when_unchanged() {
        let long = "x".repeat(limit("eventTitle") + 1);
        assert!(check("eventTitle", "Kinderbasar", None).is_ok());
        assert!(check("eventTitle", &long, None).is_err());
        assert!(check("eventTitle", &long, Some(&long)).is_ok());
        assert!(check("eventTitle", &long, Some("Kinderbasar")).is_err());
    }
}
