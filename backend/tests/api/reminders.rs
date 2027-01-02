//! Seller reminders and label data.

use crate::common;

use bazarpro_backend::modules::{docs, features::item_registration_is_open};
use bazarpro_backend::rpc;
use chrono::Utc;
use common::TestApp;
use common::fixtures::{self, EventSpec};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

struct Setup {
    app: TestApp,
    db: PgPool,
    event: Uuid,
    anna: Uuid,
}

/// Fahrradbörse starting in `start_hours` (6 hours long): Anna (number 7, two items,
/// one handed in), Ben (no items), Dora (one announced item).
async fn setup(db: PgPool, start_hours: i32) -> Setup {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let event = fixtures::event(
        &db,
        EventSpec {
            start_hours,
            end_hours: start_hours + 6,
            commission: 10,
            ..EventSpec::new("Fahrradbörse", organizer)
        },
    )
    .await;
    exec!(
        &db,
        "UPDATE events SET welcome_text = 'Bitte Räder mit Schloss abgeben.',
           welcome_in_reminders = true WHERE id = $1",
        event
    );
    let anna = fixtures::user(&db, "Anna").await;
    let ben = fixtures::user(&db, "Ben").await;
    let dora = fixtures::user(&db, "Dora").await;
    for seller in [anna, ben, dora] {
        fixtures::role(&db, event, seller, "seller").await;
    }
    fixtures::event_seller(&db, event, anna, 7, false).await;
    for (seller, title, status) in [
        (anna, "Kinderrad", "available"),
        (anna, "Helm", "announced"),
        (dora, "Roller", "announced"),
    ] {
        let product = fixtures::product(&db, seller, title, 50.0).await;
        fixtures::event_product(&db, event, product, status).await;
    }
    Setup {
        app,
        db,
        event,
        anna,
    }
}

impl Setup {
    async fn run(&self, name: &str) -> Value {
        rpc::call(
            &self.app.state,
            None,
            name,
            json!({ "eventId": self.event }),
        )
        .await
        .unwrap()
    }

    async fn mails(&self) -> Vec<Value> {
        let mails: Vec<Value> = sqlx::query_scalar(
            "SELECT payload FROM jobs WHERE kind = 'mail.notification' ORDER BY run_at",
        )
        .fetch_all(&self.db)
        .await
        .unwrap();
        exec!(
            &self.db,
            "DELETE FROM jobs WHERE kind = 'mail.notification'"
        );
        mails
    }

    async fn due(&self) -> Value {
        rpc::call(
            &self.app.state,
            None,
            "reminders.findDueReminders",
            json!({}),
        )
        .await
        .unwrap()
    }
}

fn detail(mail: &Value, label: &str) -> Value {
    mail["details"]
        .as_array()
        .unwrap()
        .iter()
        .find(|d| d["label"] == label)
        .map(|d| d["value"].clone())
        .unwrap_or(Value::Null)
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_evening_before_only_sellers_with_items_once(db: PgPool) {
    let s = setup(db.clone(), 1).await;
    assert_eq!(s.run("reminders.sendDayBeforeInfo").await, 2);
    let mails = s.mails().await;
    let mut to: Vec<&str> = mails.iter().map(|m| m["to"].as_str().unwrap()).collect();
    to.sort();
    assert_eq!(to, vec!["anna@test.example", "dora@test.example"]);
    let anna = mails
        .iter()
        .find(|m| m["to"] == "anna@test.example")
        .unwrap();
    assert_eq!(anna["subject"], "Bald ist es so weit: Fahrradbörse");
    assert_eq!(
        (detail(anna, "Deine Nummer"), detail(anna, "Deine Artikel")),
        (json!("7"), json!("2"))
    );
    assert!(
        anna["paragraphs"]
            .as_array()
            .unwrap()
            .contains(&json!("Bitte Räder mit Schloss abgeben."))
    );

    // Not twice, but again when the bazaar is moved
    assert_eq!(s.run("reminders.sendDayBeforeInfo").await, 0);
    exec!(
        &db,
        "UPDATE events SET start_date = now() + interval '2 hours' WHERE id = $1",
        s.event
    );
    assert_eq!(s.run("reminders.sendDayBeforeInfo").await, 2);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn after_the_end_sellers_not_paid_out_who_handed_in(db: PgPool) {
    let s = setup(db.clone(), -7).await;
    let sold = fixtures::product(&db, s.anna, "Fahrradanhänger", 50.0).await;
    fixtures::event_product(&db, s.event, sold, "sold").await;
    fixtures::purchase(&db, s.event, sold, s.anna, (50.0, 5.0, 45.0)).await;
    assert_eq!(s.run("reminders.sendPickupReminder").await, 1);
    let mails = s.mails().await;
    assert_eq!(mails[0]["to"], "anna@test.example");
    assert!(
        mails[0]["paragraphs"]
            .as_array()
            .unwrap()
            .contains(&json!("Abzuholen: Kinderrad."))
    );
    assert_eq!(
        mails[0]["details"],
        json!([
            { "label": "Verkauft", "value": "1 Artikel" },
            { "label": "Auszahlung", "value": "45,00 €" },
            { "label": "Abzuholen", "value": "1 Artikel" },
        ])
    );
    assert_eq!(s.run("reminders.sendPickupReminder").await, 0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_hourly_job_picks_due_bazaars_only(db: PgPool) {
    let soon = setup(db.clone(), 1).await;
    assert_eq!(soon.due().await["dayBefore"], json!([soon.event]));

    // Starts in two days: the evening before has not come yet
    exec!(
        &db,
        "UPDATE events SET start_date = now() + interval '47 hours', end_date = now() + interval '53 hours'"
    );
    // Only the reminder for sellers without items, whose deadline is closer than two days
    assert_eq!(
        soon.due().await,
        json!({ "dayBefore": [], "pickup": [], "export": [], "shifts": [], "noItems": [soon.event] })
    );

    // Ended an hour ago: pickup reminder; once sent: nothing
    exec!(
        &db,
        "UPDATE events SET start_date = now() - interval '7 hours', end_date = now() - interval '1 hour'"
    );
    assert_eq!(soon.due().await["pickup"], json!([soon.event]));
    let mut conn = db.acquire().await.unwrap();
    bazarpro_backend::jobs::enqueue(
        &mut conn,
        "reminders.sendDueReminders",
        &json!({}),
        Utc::now(),
    )
    .await
    .unwrap();
    soon.app.run_jobs().await;
    assert_eq!(soon.due().await["pickup"], json!([]));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn nothing_for_bazaars_that_are_not_approved(db: PgPool) {
    let s = setup(db.clone(), 1).await;
    for status in ["pending", "rejected"] {
        exec!(
            &db,
            "UPDATE events SET approval_status = $1::approval_status",
            status
        );
        assert_eq!(
            s.due().await,
            json!({ "dayBefore": [], "pickup": [], "export": [], "shifts": [], "noItems": [] })
        );
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_later_pickup_gets_its_reminder_two_hours_before(db: PgPool) {
    let s = setup(db.clone(), -7).await;
    exec!(
        &db,
        "UPDATE events SET pickup_start = now() + interval '20 hours', pickup_end = now() + interval '22 hours'"
    );
    assert_eq!(s.due().await["pickup"], json!([]));
    exec!(
        &db,
        "UPDATE events SET end_date = now() - interval '24 hours', pickup_start = now() + interval '90 minutes', pickup_end = now() + interval '4 hours'"
    );
    assert_eq!(s.due().await["pickup"], json!([s.event]));
    // Pickup over: nothing
    exec!(
        &db,
        "UPDATE events SET end_date = now() - interval '5 hours', pickup_start = now() - interval '3 hours', pickup_end = now() - interval '1 hour'"
    );
    assert_eq!(s.due().await["pickup"], json!([]));
}

/// A second drop-off tomorrow and a second pickup the day after the bazaar.
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn further_drop_offs_and_pickups_count_like_the_first(db: PgPool) {
    let s = setup(db.clone(), 48).await;
    let further = async |kind: &str, from: i32, to: i32| {
        exec!(
            &db,
            "UPDATE events SET features = jsonb_build_object('extraDates', jsonb_build_array(
               jsonb_build_object('kind', $1::text, 'label', '', 'place', 'Pfarrheim',
                 'start', extract(epoch FROM now() + make_interval(hours => $2)) * 1000,
                 'end', extract(epoch FROM now() + make_interval(hours => $3)) * 1000)))",
            kind,
            from,
            to
        );
    };
    // The first drop-off is over; items can be registered until the second one ends
    exec!(
        &db,
        "UPDATE events SET dropoff_start = now() - interval '3 hours', dropoff_end = now() - interval '1 hour',
           welcome_in_reminders = false"
    );
    assert_eq!(s.due().await["noItems"], json!([]));
    further("dropoff", 20, 22).await;
    let event = docs::event(&mut db.acquire().await.unwrap(), s.event)
        .await
        .unwrap()
        .unwrap();
    assert!(item_registration_is_open(&event, Utc::now()));
    assert_eq!(s.due().await["noItems"], json!([s.event]));
    s.run("reminders.sendDayBeforeInfo").await;
    let mails = s.mails().await;
    let dropoffs: Vec<&str> = mails[0]["details"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|detail| detail["label"] == "Abgabe")
        .map(|detail| detail["value"].as_str().unwrap())
        .collect();
    assert_eq!(dropoffs.len(), 2);
    assert!(dropoffs[1].ends_with(" (Pfarrheim)"));
    // The text is only for the welcome here
    assert!(!mails[0].to_string().contains("Bitte Räder"));

    // The first pickup is over, the second one is not
    exec!(
        &db,
        "UPDATE events SET start_date = now() - interval '12 hours', end_date = now() - interval '5 hours',
           pickup_start = now() - interval '4 hours', pickup_end = now() - interval '3 hours'"
    );
    further("pickup", 15, 17).await;
    assert_eq!(s.due().await["pickup"], json!([s.event]));
    further("pickup", -2, -1).await;
    assert_eq!(s.due().await["pickup"], json!([]));
}

#[test]
fn pickup_text_with_a_fee_to_pay_and_a_long_item_list() {
    use bazarpro_backend::i18n::Locale;
    use bazarpro_backend::modules::{docs::Event, notifications::T, reminders::pickup_reminder};
    let time = |s: &str| s.parse::<chrono::DateTime<Utc>>().unwrap();
    let event = Event {
        id: Uuid::nil(),
        created_at: time("2026-10-01T00:00:00Z"),
        title: "Kinderbasar".into(),
        description: String::new(),
        cover_image: None,
        event_map_image: None,
        region_map_image: None,
        location: "Halle".into(),
        street: None,
        postal_code: None,
        city: None,
        country: None,
        start_date: time("2026-10-17T08:00:00Z"),
        end_date: time("2026-10-17T12:00:00Z"),
        contact_info: String::new(),
        categories: vec![],
        services: vec![],
        visibility: "public".into(),
        is_approved: None,
        approval_status: None,
        approved_at: None,
        approved_by: None,
        rejected_at: None,
        rejected_by: None,
        rejection_reason: None,
        access_code: None,
        vendor_limit: None,
        seller_count: None,
        last_seller_number: None,
        commission: Default::default(),
        sale_fee_fixed: None,
        sale_fee_percentage: None,
        features: None,
        seller_logistics: Some(bazarpro_backend::modules::docs::SellerLogistics {
            pickup_start: Some(time("2026-10-17T14:00:00Z")),
            pickup_end: Some(time("2026-10-17T15:00:00Z")),
            ..Default::default()
        }),
        reminders_sent: None,
        moderation: None,
        organizer_id: Uuid::nil(),
        leftovers_returned_at: None,
        held_back: false,
        publish_at: None,
    };
    let unsold: Vec<String> = (1..=12).map(|i| format!("Teil {i}")).collect();
    let content = pickup_reminder(
        &event,
        0,
        rust_decimal::Decimal::new(-6, 0),
        true,
        &unsold,
        None,
        T(Locale::De),
    );
    assert!(
        content
            .details
            .iter()
            .any(|d| d.label == "Artikelgebühr zu zahlen" && d.value == "6,00 €")
    );
    assert!(content.paragraphs.contains(&"Abzuholen: Teil 1, Teil 2, Teil 3, Teil 4, Teil 5, Teil 6, Teil 7, Teil 8, Teil 9, Teil 10 und 2 weitere.".to_owned()));
    assert!(
        content
            .paragraphs
            .contains(&"Abholung: Samstag, 17. Oktober 2026, 16:00–17:00 Uhr, Halle.".to_owned())
    );

    // By bank transfer nobody is sent for money, and with nothing left not at all
    let paid = |unsold: &[String]| {
        let payout = rust_decimal::Decimal::new(72, 0);
        pickup_reminder(&event, 1, payout, true, unsold, None, T(Locale::De))
    };
    let some = paid(&unsold[..1]);
    assert_eq!(some.heading, "Hol deine Artikel ab");
    assert!(some.paragraphs.iter().any(|p| p.starts_with("Abholung:")));
    assert!(some.details.iter().any(|d| d.label == "Überweisung"));
    let none = paid(&[]);
    assert_eq!(none.heading, "Dein Geld wird überwiesen");
    assert!(!none.paragraphs.iter().any(|p| p.starts_with("Abholung:")));
    assert!(
        none.paragraphs
            .contains(&"Du musst nichts abholen.".to_owned())
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn label_data_for_sellers_and_the_team(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let seller = fixtures::user(&db, "Seller").await;
    let event = fixtures::event(
        &db,
        EventSpec {
            features: json!({ "labelFormat": "small", "priceOnLabel": true, "discounts": false }),
            ..EventSpec::new("Basar", organizer)
        },
    )
    .await;
    fixtures::role(&db, event, seller, "seller").await;
    fixtures::event_seller(&db, event, seller, 12, false).await;
    let jacket = fixtures::product(&db, seller, "Jacke", 15.0).await;
    exec!(
        &db,
        "UPDATE products SET attributes = '{\"size\": \"128\"}' WHERE id = $1",
        jacket
    );
    fixtures::event_product(&db, event, jacket, "announced").await;
    let loose = fixtures::product(&db, seller, "Ohne Basar", 5.0).await;

    let code: i32 = scalar!(&db, "SELECT sort_code FROM users WHERE id = $1", seller);

    let as_seller = fixtures::session(&db, seller).await;
    let data = app
        .query(
            "labels.getLabelData",
            json!({ "productIds": [jacket, loose] }),
            Some(&as_seller),
        )
        .await
        .body["value"]
        .clone();
    assert_eq!(data["format"], "small");
    assert_eq!(
        data["labels"][0],
        json!({ "format": "small", "productId": jacket, "title": "Jacke", "sortCode": code, "size": "128", "price": 15.0, "missing": true })
    );
    assert_eq!(
        data["labels"][1],
        json!({ "format": "small", "productId": loose, "title": "Ohne Basar", "sortCode": code, "missing": true })
    );

    // A bazaar with large labels as well: each item keeps the sheet of its own
    let bikes = fixtures::event(
        &db,
        EventSpec {
            features: json!({ "labelFormat": "standard" }),
            ..EventSpec::new("Fahrradbörse", organizer)
        },
    )
    .await;
    let bike = fixtures::product(&db, seller, "Rad", 90.0).await;
    fixtures::event_product(&db, bikes, bike, "announced").await;
    let mixed = app
        .query(
            "labels.getLabelData",
            json!({ "productIds": [jacket, bike, loose] }),
            Some(&as_seller),
        )
        .await
        .body["value"]
        .clone();
    assert_eq!(mixed["format"], "standard");
    let formats: Vec<_> = (0..3).map(|i| &mixed["labels"][i]["format"]).collect();
    assert_eq!(formats, ["small", "standard", "standard"]);

    let team = fixtures::session(&db, organizer).await;
    let for_event = app
        .query(
            "labels.getLabelData",
            json!({ "productIds": [jacket], "eventId": event }),
            Some(&team),
        )
        .await;
    assert_eq!(for_event.body["value"]["labels"][0]["sortCode"], code);
    assert_eq!(
        app.query(
            "labels.getLabelData",
            json!({ "productIds": [loose], "eventId": event }),
            Some(&team)
        )
        .await
        .body["code"],
        "auth.forbidden"
    );
    let stranger = fixtures::session(&db, fixtures::user(&db, "Fremd").await).await;
    assert_eq!(
        app.query(
            "labels.getLabelData",
            json!({ "productIds": [jacket] }),
            Some(&stranger)
        )
        .await
        .body["code"],
        "auth.forbidden"
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_bazaar_decides_what_marks_the_seller_on_labels(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let seller = fixtures::user(&db, "Seller").await;
    let as_seller = fixtures::session(&db, seller).await;
    let jacket = fixtures::product(&db, seller, "Jacke", 15.0).await;
    // The first item brings the seller's code
    let code: i32 = scalar!(&db, "SELECT sort_code FROM users WHERE id = $1", seller);
    let label_for = async |features: serde_json::Value| {
        let event = fixtures::event(
            &db,
            EventSpec {
                features,
                ..EventSpec::new("Basar", organizer)
            },
        )
        .await;
        fixtures::role(&db, event, seller, "seller").await;
        fixtures::event_seller(&db, event, seller, 12, false).await;
        fixtures::event_product(&db, event, jacket, "announced").await;
        app.query(
            "labels.getLabelData",
            json!({ "productIds": [jacket], "eventId": event }),
            Some(&as_seller),
        )
        .await
        .body["value"]["labels"][0]
            .clone()
    };

    let none = label_for(json!({ "labelMark": "none" })).await;
    assert!(none.get("sellerNumber").is_none() && none.get("sortCode").is_none());

    let numbered = label_for(json!({ "labelMark": "sellerNumber" })).await;
    assert_eq!(numbered["sellerNumber"], 12);
    assert!(numbered.get("sortCode").is_none());

    // Universal in both formats, also where a bazaar still has the seller number stored
    for features in [
        json!({ "labelMark": "universal", "labelFormat": "small" }),
        json!({ "labelMark": "universal", "labelFormat": "standard" }),
        json!({ "labelMark": "number" }),
        json!({}),
    ] {
        let label = label_for(features).await;
        assert_eq!(label["sortCode"], code);
        assert!(label.get("sellerNumber").is_none());
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn only_sellers_get_a_sort_code_and_never_the_same(db: PgPool) {
    let buyer = fixtures::user(&db, "Buyer").await;
    let seller = fixtures::user(&db, "Seller").await;
    let walk_in = fixtures::user(&db, "Walk-in").await;
    let code_of = async |user: Uuid| -> Option<i32> {
        scalar!(&db, "SELECT sort_code FROM users WHERE id = $1", user)
    };
    assert_eq!(code_of(seller).await, None);

    fixtures::product(&db, seller, "Jacke", 15.0).await;
    let first = code_of(seller).await.unwrap();
    fixtures::product(&db, seller, "Hose", 5.0).await;
    assert_eq!(code_of(seller).await, Some(first));

    let organizer = fixtures::user(&db, "Orga").await;
    let event = fixtures::event(&db, EventSpec::new("Basar", organizer)).await;
    fixtures::event_seller(&db, event, walk_in, 1, false).await;
    assert_ne!(code_of(walk_in).await, Some(first));
    assert_eq!(code_of(buyer).await, None);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_team_exports_the_labels_of_all_sellers(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let first = fixtures::user(&db, "First").await;
    let second = fixtures::user(&db, "Second").await;
    let event = fixtures::event(&db, EventSpec::new("Basar", organizer)).await;
    let other_event = fixtures::event(&db, EventSpec::new("Anderer", organizer)).await;
    let item = async |seller: Uuid, target: Uuid, status: &str| {
        let product = fixtures::product(&db, seller, "Teil", 5.0).await;
        fixtures::event_product(&db, target, product, status).await;
        product
    };
    let announced = item(first, event, "announced").await;
    let available = item(second, event, "available").await;
    let also_first = item(first, event, "available").await;
    item(first, event, "sold").await;
    item(second, event, "returned").await;
    item(second, other_event, "available").await;
    for (seller, code) in [(first, 10), (second, 20)] {
        exec!(
            &db,
            "UPDATE users SET sort_code = $2 WHERE id = $1",
            seller,
            code
        );
    }

    let team = fixtures::session(&db, organizer).await;
    let ids = app
        .query(
            "labels.getEventLabelIds",
            json!({ "eventId": event }),
            Some(&team),
        )
        .await;
    // Only open items of this bazaar, seller by seller
    assert_eq!(ids.body["value"], json!([announced, also_first, available]));

    let as_seller = fixtures::session(&db, first).await;
    let forbidden = app
        .query(
            "labels.getEventLabelIds",
            json!({ "eventId": event }),
            Some(&as_seller),
        )
        .await;
    assert_eq!(forbidden.body["code"], "auth.forbidden");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn sellers_get_their_own_basket_label(db: PgPool) {
    let app = TestApp::new(db.clone());
    let seller = fixtures::user(&db, "Seller").await;
    let as_seller = fixtures::session(&db, seller).await;
    let label = async || {
        app.query("labels.getMyBasketLabel", json!({}), Some(&as_seller))
            .await
            .body["value"]
            .clone()
    };
    // No code before the first item
    assert_eq!(label().await, Value::Null);

    fixtures::product(&db, seller, "Jacke", 15.0).await;
    let code: i32 = scalar!(&db, "SELECT sort_code FROM users WHERE id = $1", seller);
    let body = label().await;
    assert_eq!(body["sortCode"], code);
    assert_eq!(body["name"], "Seller");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn sort_codes_are_random_and_tell_nothing_about_the_order(db: PgPool) {
    let mut codes: Vec<i32> = Vec::new();
    for i in 0..30 {
        let seller = fixtures::user(&db, &format!("Seller {i}")).await;
        fixtures::product(&db, seller, "Jacke", 15.0).await;
        codes.push(scalar!(
            &db,
            "SELECT sort_code FROM users WHERE id = $1",
            seller
        ));
    }
    assert!(codes.iter().all(|code| (0..9_956_000).contains(code)));
    // 30 draws from 9,956,000 are neither sorted nor all small
    assert!(codes.windows(2).any(|pair| pair[0] > pair[1]));
    assert!(codes.iter().any(|code| *code >= 1_000));
    let distinct: std::collections::HashSet<_> = codes.iter().collect();
    assert_eq!(distinct.len(), codes.len());
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_new_letter_starts_when_the_codes_without_one_are_taken(db: PgPool) {
    // 100 codes per letter instead of 9,956,000, all taken by users who sell nothing
    exec!(
        &db,
        "CREATE OR REPLACE FUNCTION sort_code_patterns() RETURNS integer LANGUAGE sql STABLE AS 'SELECT 100'"
    );
    exec!(
        &db,
        "INSERT INTO users (name, email, sort_code)
         SELECT 'Filled', 'filled' || n || '@example.org', n FROM generate_series(0, 99) n",
    );
    let seller = fixtures::user(&db, "Seller").await;
    fixtures::product(&db, seller, "Jacke", 15.0).await;
    let code: i32 = scalar!(&db, "SELECT sort_code FROM users WHERE id = $1", seller);
    assert!((100..200).contains(&code));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn sellers_are_warned_about_the_same_pattern_at_a_bazaar(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let seller = fixtures::user(&db, "Seller").await;
    let twin = fixtures::user(&db, "Twin").await;
    let other = fixtures::user(&db, "Other").await;
    let as_seller = fixtures::session(&db, seller).await;
    for (user, code) in [(seller, 247), (twin, 9_956_247), (other, 248)] {
        exec!(
            &db,
            "UPDATE users SET sort_code = $2 WHERE id = $1",
            user,
            code
        );
    }
    let bazaar = async |features: serde_json::Value, sellers: &[Uuid]| {
        let event = fixtures::event(
            &db,
            EventSpec {
                features,
                ..EventSpec::new("Basar", organizer)
            },
        )
        .await;
        for (i, user) in sellers.iter().enumerate() {
            fixtures::event_seller(&db, event, *user, i as i32 + 1, false).await;
        }
        event
    };
    let clash = bazaar(json!({}), &[seller, twin]).await;
    let fine = bazaar(json!({}), &[seller, other]).await;
    let qr_only = bazaar(json!({ "labelMark": "none" }), &[seller, twin]).await;
    // Same code rest, but not the viewer's bazaar
    let foreign = bazaar(json!({}), &[twin, other]).await;

    let response = app
        .query(
            "labels.getSortMarkClashes",
            json!({ "eventIds": [clash, fine, qr_only, foreign] }),
            Some(&as_seller),
        )
        .await;
    assert_eq!(response.body["value"], json!([clash]));
}

async fn end_days_ago(db: &PgPool, event: Uuid, days: i32) {
    exec!(
        db,
        "UPDATE events SET start_date = now() - make_interval(days => $2, hours => 6),
           end_date = now() - make_interval(days => $2) WHERE id = $1",
        event,
        days
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn organizers_are_reminded_to_export_the_settlement_once_per_deadline(db: PgPool) {
    let desk = common::desk::Desk::new(db.clone(), json!({})).await;
    let helper = fixtures::user(&db, "Helfer").await;
    fixtures::role(&db, desk.event, helper, "coorganizer").await;
    let (_, relation) = desk.item("Ski", 50.0).await;
    assert_eq!(
        desk.sell(json!({ "eventProductId": relation }))
            .await
            .status,
        axum::http::StatusCode::OK
    );
    // No sales, nothing to keep
    let organizer = fixtures::user(&db, "Leer").await;
    let empty = fixtures::event(&db, EventSpec::new("Leer", organizer)).await;
    let s = Setup {
        app: desk.app,
        db: db.clone(),
        event: desk.event,
        anna: desk.seller,
    };
    s.mails().await;
    let export = |due: Value| due["export"].clone();

    for event in [s.event, empty] {
        end_days_ago(&db, event, 30).await;
    }
    assert_eq!(export(s.due().await), json!([]));

    // Four weeks before the settlement period ends
    for event in [s.event, empty] {
        end_days_ago(&db, event, 70).await;
    }
    assert_eq!(export(s.due().await), json!([s.event]));
    assert_eq!(s.run("reminders.sendExportReminder").await, 2);
    let mails = s.mails().await;
    let mut to: Vec<&str> = mails.iter().map(|m| m["to"].as_str().unwrap()).collect();
    to.sort();
    assert_eq!(to, vec!["helfer@test.example", "orga@test.example"]);
    assert_eq!(mails[0]["subject"], "Abrechnung sichern: Basar");
    assert!(
        mails[0]["paragraphs"][0]
            .as_str()
            .unwrap()
            .contains("endet die Abwicklung")
    );
    assert_eq!(export(s.due().await), json!([]));
    assert_eq!(s.run("reminders.sendExportReminder").await, 0);

    // Four weeks before the public archive ends, and once more
    end_days_ago(&db, s.event, 350).await;
    assert_eq!(export(s.due().await), json!([s.event]));
    assert_eq!(s.run("reminders.sendExportReminder").await, 2);
    let year = chrono::Datelike::year(
        &(chrono::Utc::now() - chrono::Duration::days(350))
            .with_timezone(&chrono_tz::Europe::Berlin),
    ) + 8;
    let text = s.mails().await[0]["paragraphs"][0].clone();
    assert!(
        text.as_str()
            .unwrap()
            .contains(&format!("bis Ende {year} erhalten")),
        "{text}"
    );
    assert_eq!(s.run("reminders.sendExportReminder").await, 0);

    // After the deadline it is too late for a reminder
    end_days_ago(&db, s.event, 370).await;
    exec!(&db, "UPDATE events SET export_reminder_sent_for = NULL");
    assert_eq!(export(s.due().await), json!([]));
}

/// 12:00 in Berlin, `days` from today: far enough from midnight for every test below.
fn noon_in(days: i64) -> i64 {
    let day = Utc::now()
        .with_timezone(&chrono_tz::Europe::Berlin)
        .date_naive()
        + chrono::Duration::days(days);
    day.and_hms_opt(12, 0, 0)
        .unwrap()
        .and_local_timezone(chrono_tz::Europe::Berlin)
        .unwrap()
        .timestamp_millis()
}

async fn shift(db: &PgPool, event: Uuid, title: &str, starts: i64, note: &str) -> Uuid {
    sqlx::query_scalar(
        "INSERT INTO volunteer_tasks
           (event_id, title, starts, ends, capacity, supplies, variants, instructions)
         VALUES ($1, $2, $3, $3 + 7200000, 5, false, '{}', $4) RETURNING id",
    )
    .bind(event)
    .bind(title)
    .bind(starts)
    .bind(note)
    .fetch_one(db)
    .await
    .unwrap()
}

async fn sign_up(db: &PgPool, event: Uuid, task: Uuid, user: Uuid) {
    exec!(
        db,
        "INSERT INTO volunteer_entries (event_id, task_id, user_id) VALUES ($1, $2, $3)",
        event,
        task,
        user
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn volunteers_get_one_mail_with_everything_due_and_none_twice(db: PgPool) {
    let s = setup(db.clone(), 60).await;
    let soon = Utc::now().timestamp_millis() + 600_000;
    let desk = shift(&db, s.event, "Kasse", soon, "Treffpunkt am Eingang").await;
    let cafe = shift(&db, s.event, "Kuchentheke", soon + 60_000, "").await;
    let later = shift(&db, s.event, "Abbau", noon_in(5), "").await;
    let past = shift(&db, s.event, "Aufbau", soon - 9_000_000, "").await;
    assert_eq!(s.due().await["shifts"], json!([]));
    for task in [desk, cafe, later, past] {
        sign_up(&db, s.event, task, s.anna).await;
    }
    exec!(
        &db,
        "INSERT INTO volunteer_entries (event_id, task_id, guest) VALUES ($1, $2, 'Eva')",
        s.event,
        desk
    );
    assert_eq!(s.due().await["shifts"], json!([s.event]));
    assert_eq!(s.run("reminders.sendShiftReminders").await, 1);
    let mails = s.mails().await;
    assert_eq!(mails[0]["to"], "anna@test.example");
    assert_eq!(
        mails[0]["subject"],
        "Erinnerung: Du hilfst bei „Fahrradbörse“ mit"
    );
    let labels: Vec<&Value> = mails[0]["details"]
        .as_array()
        .unwrap()
        .iter()
        .map(|d| &d["label"])
        .collect();
    assert_eq!(labels, ["Kasse", "Kuchentheke", "Ort"]);
    assert!(
        mails[0]["paragraphs"]
            .as_array()
            .unwrap()
            .contains(&json!("Kasse: Treffpunkt am Eingang"))
    );
    // The guest without account leaves nothing due
    assert_eq!(s.due().await["shifts"], json!([]));
    assert_eq!(s.run("reminders.sendShiftReminders").await, 0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn no_shift_reminder_after_withdrawal_exclusion_or_when_switched_off(db: PgPool) {
    let s = setup(db.clone(), 60).await;
    let soon = Utc::now().timestamp_millis() + 600_000;
    let desk = shift(&db, s.event, "Kasse", soon, "").await;
    sign_up(&db, s.event, desk, s.anna).await;
    exec!(
        &db,
        "INSERT INTO event_exclusions (event_id, user_id) VALUES ($1, $2)",
        s.event,
        s.anna
    );
    assert_eq!(s.due().await["shifts"], json!([]));
    exec!(&db, "DELETE FROM event_exclusions");
    assert_eq!(s.due().await["shifts"], json!([s.event]));
    exec!(&db, "UPDATE events SET approval_status = 'pending'");
    assert_eq!(s.due().await["shifts"], json!([]));

    exec!(
        &db,
        "UPDATE users SET notification_prefs = '{\"reminders\": false}' WHERE id = $1",
        s.anna
    );
    s.run("reminders.sendShiftReminders").await;
    assert_eq!(s.mails().await.len(), 0);

    exec!(&db, "UPDATE users SET notification_prefs = '{}'");
    exec!(&db, "DELETE FROM volunteer_entries");
    assert_eq!(s.run("reminders.sendShiftReminders").await, 0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn only_who_was_put_down_by_the_organizer_is_reminded_of_a_shift_starting_soon(db: PgPool) {
    let s = setup(db.clone(), 60).await;
    exec!(
        &db,
        "UPDATE events SET features = '{\"volunteerPlan\": true}'"
    );
    let soon = Utc::now().timestamp_millis() + 600_000;
    let desk = shift(&db, s.event, "Kasse", soon, "").await;
    let (organizer, dora): (Uuid, Uuid) = sqlx::query_as(
        "SELECT e.organizer_id, u.id FROM events e, users u WHERE e.id = $1 AND u.email = 'dora@test.example'",
    )
    .bind(s.event)
    .fetch_one(&db)
    .await
    .unwrap();
    fixtures::event_seller(&db, s.event, dora, 8, false).await;
    for (user, seller) in [(s.anna, None), (organizer, Some(dora))] {
        let session = fixtures::session(&db, user).await;
        s.app
            .mutation(
                "volunteers.change",
                json!({ "eventId": s.event, "action": { "type": "join", "id": desk, "seller": seller } }),
                Some(&session),
            )
            .await
            .ok();
    }
    assert_eq!(s.run("reminders.sendShiftReminders").await, 1);
    assert_eq!(s.mails().await[0]["to"], "dora@test.example");
}

/// The organizer moves the bazaar, which starts at `from`.
async fn rpc_move(s: &Setup, from: chrono::DateTime<Utc>, to: chrono::DateTime<Utc>) {
    exec!(
        &s.db,
        "UPDATE events SET start_date = $2, end_date = $2 + interval '6 hours' WHERE id = $1",
        s.event,
        from
    );
    let organizer: Uuid = sqlx::query_scalar("SELECT organizer_id FROM events WHERE id = $1")
        .bind(s.event)
        .fetch_one(&s.db)
        .await
        .unwrap();
    let session = fixtures::session(&s.db, organizer).await;
    let mut args = crate::events::edit_args(&s.app, &session, s.event).await;
    args["startDate"] = json!(to.timestamp_millis());
    args["endDate"] = json!((to + chrono::Duration::hours(6)).timestamp_millis());
    s.app
        .mutation("events.editEvent", args, Some(&session))
        .await
        .ok();
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_plan_moves_with_the_bazaar_to_another_day(db: PgPool) {
    let s = setup(db.clone(), 60).await;
    let desk = shift(&db, s.event, "Kasse", noon_in(3), "").await;
    let day = |days| chrono::DateTime::from_timestamp_millis(noon_in(days)).unwrap();
    // Over both clock changes of a year the shift stays at noon
    for (from, to, expected) in [(3, 203, 203), (203, 103, 103)] {
        rpc_move(&s, day(from), day(to)).await;
        let starts: i64 = sqlx::query_scalar("SELECT starts FROM volunteer_tasks WHERE id = $1")
            .bind(desk)
            .fetch_one(&db)
            .await
            .unwrap();
        assert_eq!(starts, noon_in(expected));
    }
    // Only the time of day changed: the plan stays
    rpc_move(&s, day(103), day(103) + chrono::Duration::hours(1)).await;
    let starts: i64 = sqlx::query_scalar("SELECT starts FROM volunteer_tasks WHERE id = $1")
        .bind(desk)
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(starts, noon_in(103));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn sellers_without_items_hear_of_the_deadline_once(db: PgPool) {
    let s = setup(db.clone(), 72).await;
    let deadline = async |hours: i32| {
        exec!(
            &db,
            "UPDATE events SET features = jsonb_build_object('itemRegistrationEndsAt',
               extract(epoch FROM date_trunc('second', now()) + make_interval(hours => $2)) * 1000)
             WHERE id = $1",
            s.event,
            hours
        );
    };
    exec!(
        &db,
        "UPDATE event_roles SET created_at = now() - interval '3 days'"
    );
    deadline(60).await;
    assert_eq!(s.due().await["noItems"], json!([]));
    deadline(40).await;
    assert_eq!(s.due().await["noItems"], json!([s.event]));
    // Only Ben has nothing registered
    assert_eq!(s.run("reminders.sendNoItemsReminder").await, 1);
    let mails = s.mails().await;
    assert_eq!(mails[0]["to"], "ben@test.example");
    assert_eq!(mails[0]["subject"], "Noch keine Artikel für „Fahrradbörse“");
    assert_eq!(s.due().await["noItems"], json!([]));
    assert_eq!(s.run("reminders.sendNoItemsReminder").await, 0);

    // Moved: a new deadline. Who joined just now has read it in the confirmation
    deadline(30).await;
    assert_eq!(s.due().await["noItems"], json!([s.event]));
    exec!(&db, "UPDATE event_roles SET created_at = now()");
    assert_eq!(s.run("reminders.sendNoItemsReminder").await, 0);

    // Registration switched off: nothing to remind of
    deadline(20).await;
    exec!(
        &db,
        "UPDATE events SET features = features || '{\"itemRegistrationOpen\": false}'"
    );
    assert_eq!(s.due().await["noItems"], json!([]));
}
