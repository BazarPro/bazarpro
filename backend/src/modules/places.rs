//! Where postal codes and towns are, from the same file as the bazaar search in the app
//! (src/lib/bazaarSearch.ts), so a saved search finds what the search shows.

use std::collections::HashMap;
use std::sync::LazyLock;

use serde::Deserialize;
use unicode_normalization::UnicodeNormalization;
use unicode_normalization::char::is_combining_mark;

/// Latitude and longitude
pub type LatLon = (f64, f64);

#[derive(Deserialize)]
struct CountryPlaces {
    /// Middle of every area (first three digits) and region (first two)
    codes: HashMap<String, LatLon>,
    places: HashMap<String, LatLon>,
}

struct Country {
    codes: HashMap<String, LatLon>,
    /// By lower-case name, and by the name without accents ("munster")
    exact: HashMap<String, (String, LatLon)>,
    folded: HashMap<String, (String, LatLon)>,
}

/// Germany first; four digits are Austria, Switzerland, Luxembourg or Liechtenstein.
const COUNTRY_ORDER: [&str; 5] = ["DE", "AT", "CH", "LU", "LI"];

static PLACES: LazyLock<HashMap<String, Country>> = LazyLock::new(|| {
    let file: HashMap<String, CountryPlaces> =
        serde_json::from_str(include_str!("../../../src/assets/postal-centroids.json"))
            .expect("postal-centroids.json");
    file.into_iter()
        .map(|(code, country)| {
            let mut names: Vec<(String, LatLon)> = country.places.into_iter().collect();
            // "Munster" and "Münster" are the same without accents: always the same one wins
            names.sort_by(|a, b| b.0.cmp(&a.0));
            let entry = |key: fn(&str) -> String| {
                let mut map = HashMap::new();
                for (name, position) in &names {
                    map.entry(key(name))
                        .or_insert_with(|| (name.clone(), *position));
                }
                map
            };
            let country = Country {
                exact: entry(str::to_lowercase),
                folded: entry(fold),
                codes: country.codes,
            };
            (code, country)
        })
        .collect()
});

fn fold(text: &str) -> String {
    text.trim()
        .to_lowercase()
        .nfd()
        .filter(|c| !is_combining_mark(*c))
        .collect::<String>()
        .replace('ß', "ss")
}

fn digits(code: &str) -> String {
    code.chars().filter(char::is_ascii_digit).collect()
}

fn code_position(digits: &str, country: &str) -> Option<LatLon> {
    let codes = &PLACES.get(country)?.codes;
    codes
        .get(digits.get(..3).unwrap_or(digits))
        .or_else(|| codes.get(digits.get(..2)?))
        .copied()
}

/// A postal code ("89073", "890") or a town ("Ulm") with its position and the name to show;
/// None when it is not known.
pub fn locate(query: &str) -> Option<(String, LatLon)> {
    let text = query.trim();
    if text.starts_with(|c: char| c.is_ascii_digit()) {
        let digits = digits(text);
        return COUNTRY_ORDER
            .into_iter()
            .filter(|country| match digits.len() {
                2 | 3 => true,
                4 => *country != "DE",
                5 => *country == "DE",
                _ => false,
            })
            .find_map(|country| {
                let position = code_position(&digits, country)?;
                let label = if country == "DE" {
                    digits.clone()
                } else {
                    format!("{digits} ({country})")
                };
                Some((label, position))
            });
    }
    let (exact, folded) = (text.to_lowercase(), fold(text));
    COUNTRY_ORDER.into_iter().find_map(|country| {
        let country = PLACES.get(country)?;
        country
            .exact
            .get(&exact)
            .or_else(|| country.folded.get(&folded))
            .cloned()
    })
}

/// Where a bazaar takes place: its postal code, else its town.
pub fn event_position(event: &super::docs::Event) -> Option<LatLon> {
    let by_code = event.postal_code.as_deref().and_then(|code| {
        let country = event
            .country
            .as_deref()
            .filter(|country| !country.is_empty())
            .unwrap_or("DE")
            .to_uppercase();
        code_position(&digits(code), &country)
    });
    by_code.or_else(|| Some(locate(event.city.as_deref()?)?.1))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn label(query: &str) -> Option<String> {
        locate(query).map(|(label, _)| label)
    }

    #[test]
    fn postal_codes_and_towns_as_in_the_search() {
        assert_eq!(label(" 89073 ").as_deref(), Some("89073"));
        assert_eq!(label("890").as_deref(), Some("890"));
        assert_eq!(label("6900").as_deref(), Some("6900 (AT)"));
        // What was saved is found again
        assert_eq!(label("6900 (AT)").as_deref(), Some("6900 (AT)"));
        assert_eq!(label("ulm").as_deref(), Some("Ulm"));
        assert_eq!(label("GÜNZBURG").as_deref(), Some("Günzburg"));
        assert_eq!(label("gunzburg").as_deref(), Some("Günzburg"));
        assert_eq!(label("Munster").as_deref(), Some("Munster"));
        assert_eq!(label("Münster").as_deref(), Some("Münster"));
        for unknown in ["", "8", "890731", "Nirgendwo", "ä"] {
            assert_eq!(label(unknown), None, "{unknown}");
        }
        let (_, (latitude, longitude)) = locate("Ulm").unwrap();
        assert!((latitude - 48.4).abs() < 0.1 && (longitude - 9.99).abs() < 0.1);
    }
}
