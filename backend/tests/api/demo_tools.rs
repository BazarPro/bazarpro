//! The tools of demo and review instances: who may use them, and what they change.

use crate::common;

use axum::http::StatusCode;
use bazarpro_backend::config::Config;
use bazarpro_backend::demo::{self, Options};
use bazarpro_backend::i18n::Locale;
use chrono::{DateTime, Duration, Utc};
use common::{Reply, TestApp, fixtures};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

/// A review app: demo data, and the tools on
async fn review(db: &PgPool) -> TestApp {
    let config = Config {
        demo_tools: true,
        ..Config::for_tests("")
    };
    let app = TestApp::with_config(db.clone(), config);
    let options = Options {
        force: false,
        locale: Locale::De,
        images: false,
    };
    demo::run(&app.state, options).await.unwrap();
    app
}

/// The administrator gets another password, as on the public demo.
async fn close_admin(db: &PgPool) {
    bazarpro_backend::auth::password_flows::set_password(
        db,
        "admin@bazarpro.de",
        "ein-geheimes-passwort".to_owned(),
    )
    .await
    .unwrap();
}

async fn user_id(db: &PgPool, email: &str) -> Uuid {
    scalar!(
        db,
        sqlx::AssertSqlSafe(format!("SELECT id FROM users WHERE email = '{email}'"))
    )
}

async fn event_id(db: &PgPool, title: &str) -> Uuid {
    sqlx::query_scalar("SELECT id FROM events WHERE title = $1")
        .bind(title)
        .fetch_one(db)
        .await
        .unwrap()
}

async fn switch(app: &TestApp, user: Uuid, session: Option<&str>) -> Reply {
    app.post("/api/auth/demo-switch", json!({ "userId": user }), session)
        .await
}

async fn overview(app: &TestApp, event: Option<Uuid>, session: Option<&str>) -> Value {
    app.query("demoTools.get", json!({ "eventId": event }), session)
        .await
        .ok()
        .body["value"]
        .clone()
}

/// Every mutation of the tools, with arguments that would work
fn mutations(event: Uuid) -> Vec<(&'static str, Value)> {
    vec![
        (
            "demoTools.shiftEvent",
            json!({ "eventId": event, "minutes": 60 }),
        ),
        (
            "demoTools.addSellers",
            json!({ "eventId": event, "sellers": 1, "items": 1 }),
        ),
        ("demoTools.handInItems", json!({ "eventId": event })),
        ("demoTools.sellItems", json!({ "eventId": event })),
        ("demoTools.fillShifts", json!({ "eventId": event })),
        (
            "demoTools.setEvent",
            json!({ "eventId": event, "registrationOpen": false }),
        ),
        (
            "demoTools.setFlag",
            json!({ "key": "is_event_creation_enabled", "value": false }),
        ),
        ("demoTools.runDueJobs", json!({})),
    ]
}

async fn assert_all_refused(app: &TestApp, event: Uuid, session: Option<&str>) {
    for (name, args) in mutations(event) {
        let reply = app.mutation(name, args, session).await;
        assert_eq!(
            reply.status,
            StatusCode::FORBIDDEN,
            "{name}: {}",
            reply.body
        );
        assert_eq!(reply.body["code"], "demoTools.unavailable", "{name}");
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn without_the_environment_or_the_demo_mode_there_are_no_tools(db: PgPool) {
    let review = review(&db).await;
    let production = TestApp::new(db.clone());
    let event = event_id(&db, "Fahrrad Flohmarkt Ulm").await;
    let admin = user_id(&db, "admin@bazarpro.de").await;
    let admin_session = fixtures::session(&db, admin).await;

    // The demo mode alone, which an admin can switch on, is not enough
    assert_eq!(
        overview(&production, None, Some(&admin_session)).await,
        Value::Null
    );
    assert_eq!(
        switch(&production, admin, None).await.status,
        StatusCode::FORBIDDEN
    );
    assert_all_refused(&production, event, Some(&admin_session)).await;

    // Nor is the environment alone
    sqlx::query("UPDATE feature_flags SET value = false WHERE key = 'is_demo_mode'")
        .execute(&db)
        .await
        .unwrap();
    assert_eq!(
        overview(&review, None, Some(&admin_session)).await,
        Value::Null
    );
    assert_eq!(
        switch(&review, admin, None).await.status,
        StatusCode::FORBIDDEN
    );
    assert_all_refused(&review, event, Some(&admin_session)).await;
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_review_app_switches_between_all_demo_accounts(db: PgPool) {
    let app = review(&db).await;
    let event = event_id(&db, "Kinderbasar Kita Sonnenschein").await;
    let tools = overview(&app, Some(event), None).await;
    assert_eq!(tools["control"], true);
    let role = |role: &str| {
        let accounts = tools["accounts"].as_array().unwrap();
        let account = accounts.iter().find(|account| account["role"] == role);
        account.unwrap_or_else(|| panic!("no {role}"))["_id"]
            .as_str()
            .unwrap()
            .parse::<Uuid>()
            .unwrap()
    };
    let mut session: Option<String> = None;
    for user in [
        role("admin"),
        role("organizer"),
        role("helper"),
        role("seller"),
    ] {
        let reply = switch(&app, user, session.as_deref()).await.ok();
        assert_eq!(reply.body, json!({ "signingIn": true }));
        let next = reply.session.expect("session cookie");
        let me = app.get("/api/auth/session", Some(&next)).await;
        assert_eq!(me.body["userId"], json!(user));
        // The session before is over
        if let Some(before) = session {
            let gone = app.get("/api/auth/session", Some(&before)).await;
            assert_eq!(gone.body["userId"], Value::Null);
        }
        session = Some(next);
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_account_with_its_own_password_cannot_be_switched_to(db: PgPool) {
    let app = review(&db).await;
    close_admin(&db).await;
    let event = event_id(&db, "Kinderbasar Kita Sonnenschein").await;
    let admin = user_id(&db, "admin@bazarpro.de").await;
    let organizer = user_id(&db, "sabine.krause@example.org").await;
    // No password at all, e.g. signed up with Google
    let google = fixtures::user(&db, "Gerda").await;

    let session = switch(&app, organizer, None).await.ok().session.unwrap();
    for user in [admin, google, Uuid::new_v4()] {
        let reply = switch(&app, user, Some(&session)).await;
        assert_eq!(reply.status, StatusCode::FORBIDDEN);
        assert!(reply.session.is_none());
    }
    // A refused switch keeps the session
    let me = app.get("/api/auth/session", Some(&session)).await;
    assert_eq!(me.body["userId"], json!(organizer));

    // On such an instance the tools only switch accounts, also for organizers
    let tools = overview(&app, Some(event), Some(&session)).await;
    assert_eq!(
        (&tools["control"], &tools["event"], &tools["flags"]),
        (&json!(false), &Value::Null, &json!([]))
    );
    let accounts = tools["accounts"].to_string();
    assert!(accounts.contains("sabine.krause@example.org"));
    assert!(!accounts.contains("admin@bazarpro.de"));
    assert_all_refused(&app, event, Some(&session)).await;
    assert_all_refused(&app, event, None).await;

    // Whoever signs in as administrator with the password has all of them
    let session = app
        .password(json!({
            "flow": "signIn", "email": "admin@bazarpro.de", "password": "ein-geheimes-passwort",
        }))
        .await
        .session
        .unwrap();
    assert_eq!(overview(&app, None, Some(&session)).await["control"], true);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn banned_accounts_and_a_closed_login_hold(db: PgPool) {
    let app = review(&db).await;
    let seller = user_id(&db, "seller@bazarpro.de").await;
    let admin = user_id(&db, "admin@bazarpro.de").await;
    app.mutation(
        "demoTools.setFlag",
        json!({ "key": "is_login_enabled", "value": false }),
        None,
    )
    .await
    .ok();
    assert_eq!(
        switch(&app, seller, None).await.body["code"],
        "LOGIN_DISABLED"
    );
    // The administrator gets in and can switch it on again
    switch(&app, admin, None).await.ok();
    app.mutation(
        "demoTools.setFlag",
        json!({ "key": "is_login_enabled", "value": true }),
        None,
    )
    .await
    .ok();
    sqlx::query("UPDATE users SET status = 'banned' WHERE id = $1")
        .bind(seller)
        .execute(&db)
        .await
        .unwrap();
    assert_eq!(
        switch(&app, seller, None).await.status,
        StatusCode::FORBIDDEN
    );
    // The tools cannot switch themselves off, nor set flags outside of the admin area
    for key in ["is_demo_mode", "is_e2e_auth_skip_email"] {
        let reply = app
            .mutation(
                "demoTools.setFlag",
                json!({ "key": key, "value": false }),
                None,
            )
            .await;
        assert_eq!(reply.status, StatusCode::BAD_REQUEST, "{key}");
    }
}

type Dates = (
    DateTime<Utc>,
    DateTime<Utc>,
    Option<DateTime<Utc>>,
    Option<DateTime<Utc>>,
    Value,
    Option<DateTime<Utc>>,
);

async fn dates(db: &PgPool, event: Uuid) -> Dates {
    sqlx::query_as(
        "SELECT start_date, end_date, dropoff_start, pickup_end, features,
           reminder_day_before_sent_for FROM events WHERE id = $1",
    )
    .bind(event)
    .fetch_one(db)
    .await
    .unwrap()
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn moving_a_bazaar_moves_all_its_dates(db: PgPool) {
    let app = review(&db).await;
    let event = event_id(&db, "Fahrrad Flohmarkt Ulm").await;
    let start: DateTime<Utc> = dates(&db, event).await.0;
    let ms = |time: DateTime<Utc>| time.timestamp_millis();
    sqlx::query(
        "UPDATE events SET dropoff_start = start_date - interval '3 hours',
           pickup_end = end_date + interval '1 hour', reminder_day_before_sent_for = start_date,
           features = jsonb_build_object('questions', true, 'registrationEndsAt', $2::bigint,
             'sellerNumbersUntil', $2::bigint,
             'extraDates', jsonb_build_array(
               jsonb_build_object('label', 'Kuchen', 'start', $2::bigint, 'end', $2::bigint + 1000)),
             'reservationsEndAt', $2::bigint)
         WHERE id = $1",
    )
    .bind(event)
    .bind(ms(start - Duration::days(1)))
    .execute(&db)
    .await
    .unwrap();
    sqlx::query(
        "WITH task AS (INSERT INTO volunteer_tasks
           (event_id, title, starts, ends, capacity, supplies, variants, instructions)
           VALUES ($1, 'Kasse', $2, $2 + 3600000, 5, false, '{}', '') RETURNING id)
         INSERT INTO volunteer_entries (event_id, task_id, guest, reminded_for)
         SELECT $1, id, 'Gast', $2 FROM task",
    )
    .bind(event)
    .bind(ms(start))
    .execute(&db)
    .await
    .unwrap();
    exec!(
        &db,
        "INSERT INTO time_slots (event_id, purpose, starts, ends, capacity)
         SELECT id, 'entry', start_date, end_date, 5 FROM events WHERE id = $1",
        event
    );
    // Published and inviting its regulars ahead of the registration; one was asked already
    exec!(
        &db,
        "UPDATE events SET held_back = true, publish_at = start_date - interval '2 days'
         WHERE id = $1",
        event
    );
    exec!(
        &db,
        "INSERT INTO event_invitations (event_id, email, helper, from_list, send_at, sent_at)
         SELECT $1, email, false, from_list, start_date - before,
                CASE WHEN sent THEN now() END
         FROM events, (VALUES ('waits@test.example', true, interval '1 day', false),
                              ('sent@test.example', true, interval '9 days', true),
                              ('single@test.example', false, interval '1 day', false))
                        AS t(email, from_list, before, sent) WHERE id = $1",
        event
    );
    let published = async || -> DateTime<Utc> {
        sqlx::query_scalar("SELECT publish_at FROM events WHERE id = $1")
            .bind(event)
            .fetch_one(&db)
            .await
            .unwrap()
    };
    let mail = async |email: &str| -> (DateTime<Utc>, Option<DateTime<Utc>>) {
        sqlx::query_as("SELECT send_at, sent_at FROM event_invitations WHERE email = $1")
            .bind(email)
            .fetch_one(&db)
            .await
            .unwrap()
    };
    let before = dates(&db, event).await;
    let shift = |minutes: i64| json!({ "eventId": event, "minutes": minutes });

    // Time goes on: the bazaar comes closer and is over
    app.mutation("demoTools.shiftEvent", shift(-5 * 24 * 60), None)
        .await
        .ok();
    let by = Duration::days(-5);
    let after = dates(&db, event).await;
    assert_eq!((after.0, after.1), (before.0 + by, before.1 + by));
    assert_eq!(after.2, before.2.map(|time| time + by));
    assert_eq!(after.3, before.3.map(|time| time + by));
    assert_eq!(after.4["questions"], true);
    for key in ["registrationEndsAt", "sellerNumbersUntil"] {
        assert_eq!(
            after.4[key].as_f64().unwrap() as i64,
            ms(start - Duration::days(6)),
            "{key}"
        );
    }
    let extra = &after.4["extraDates"][0];
    assert_eq!(
        extra["start"].as_f64().unwrap() as i64,
        ms(start - Duration::days(6))
    );
    assert_eq!(
        extra["end"].as_f64().unwrap() as i64,
        ms(start - Duration::days(6)) + 1000
    );
    let slot: (DateTime<Utc>, DateTime<Utc>) =
        sqlx::query_as("SELECT starts, ends FROM time_slots WHERE event_id = $1")
            .bind(event)
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(slot, (after.0, after.1));
    assert_eq!(after.4["reservationsEndAt"], after.4["registrationEndsAt"]);
    assert_eq!(after.5, Some(after.0), "the reminder still counts as sent");
    assert_eq!(published().await, start + by - Duration::days(2));
    assert_eq!(
        mail("waits@test.example").await.0,
        start + by - Duration::days(1)
    );
    let (planned, sent) = mail("sent@test.example").await;
    assert_eq!(planned, start - Duration::days(9));
    assert!(sent.unwrap() < Utc::now() - Duration::days(4));
    // Has no plan, waits for the publication only
    assert_eq!(
        mail("single@test.example").await.0,
        start - Duration::days(1)
    );
    let shifts = "SELECT t.starts, e.reminded_for FROM volunteer_tasks t
                  JOIN volunteer_entries e ON e.task_id = t.id WHERE e.guest = 'Gast'";
    let row: (i64, Option<i64>) = sqlx::query_as(shifts).fetch_one(&db).await.unwrap();
    assert_eq!(row, (ms(start + by), Some(ms(start + by))));
    let past = app
        .mutation(
            "eventSeller.joinEvent",
            json!({ "eventId": event }),
            Some(&fixtures::session(&db, user_id(&db, "seller@bazarpro.de").await).await),
        )
        .await;
    assert_eq!(past.body["code"], "join.past");

    exec!(
        &db,
        "INSERT INTO bazaar_openings (event_id) VALUES ($1)",
        event
    );
    // And back again: the reminders are due once more
    app.mutation("demoTools.shiftEvent", shift(5 * 24 * 60), None)
        .await
        .ok();
    let after = dates(&db, event).await;
    assert_eq!((after.0, after.1, after.5), (before.0, before.1, None));
    let announced: i64 = sqlx::query_scalar("SELECT count(*) FROM bazaar_openings")
        .fetch_one(&db)
        .await
        .unwrap();
    assert_eq!(announced, 0, "its opening is news again");
    assert_eq!(published().await, start - Duration::days(2));
    let row: (i64, Option<i64>) = sqlx::query_as(shifts).fetch_one(&db).await.unwrap();
    assert_eq!(row, (ms(start), None));

    for minutes in [400 * 24 * 60, -400 * 24 * 60, i64::MAX, i64::MIN] {
        let reply = app
            .mutation("demoTools.shiftEvent", shift(minutes), None)
            .await;
        assert_eq!(reply.body["code"], "demoTools.tooFar", "{minutes}");
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_bazaar_fills_up_and_sells(db: PgPool) {
    let app = review(&db).await;
    let event = event_id(&db, "Fahrrad Flohmarkt Ulm").await;
    let this = json!({ "eventId": event });
    let before = overview(&app, Some(event), None).await["event"].clone();
    let number = |state: &Value, key: &str| state[key].as_i64().unwrap();

    let add = json!({ "eventId": event, "sellers": 4, "items": 5, "locale": "de" });
    let reply = app
        .mutation("demoTools.addSellers", add.clone(), None)
        .await
        .ok();
    assert_eq!(reply.body["value"], json!({ "count": 4 }));
    let state = overview(&app, Some(event), None).await["event"].clone();
    assert_eq!(number(&state, "sellers"), number(&before, "sellers") + 4);
    assert_eq!(
        number(&state, "announced"),
        number(&before, "announced") + 20
    );
    // They sign in like the others, and other bazaars take the same ones
    switch(&app, user_id(&db, "testverkauf1@example.org").await, None)
        .await
        .ok();
    let other = event_id(&db, "Kinderbasar Kita Sonnenschein").await;
    app.mutation(
        "demoTools.addSellers",
        json!({ "eventId": other, "sellers": 3, "items": 1 }),
        None,
    )
    .await
    .ok();
    let users: i64 = scalar!(
        &db,
        "SELECT count(*) FROM users WHERE email LIKE 'testverkauf%'"
    );
    assert_eq!(users, 4);

    // Volunteers for the free places
    sqlx::query(
        "INSERT INTO volunteer_tasks
           (event_id, title, starts, ends, capacity, supplies, variants, instructions)
         SELECT id, 'Kasse', (extract(epoch FROM start_date) * 1000)::bigint,
           (extract(epoch FROM end_date) * 1000)::bigint, 2, false, '{}', ''
         FROM events WHERE id = $1",
    )
    .bind(event)
    .execute(&db)
    .await
    .unwrap();
    sqlx::query(
        "UPDATE events SET features = features || '{\"volunteerPlan\": true}' WHERE id = $1",
    )
    .bind(event)
    .execute(&db)
    .await
    .unwrap();
    let reply = app
        .mutation("demoTools.fillShifts", this.clone(), None)
        .await
        .ok();
    assert_eq!(reply.body["value"], json!({ "count": 2 }));

    let reply = app
        .mutation("demoTools.handInItems", this.clone(), None)
        .await
        .ok();
    assert!(reply.body["value"]["count"].as_i64().unwrap() >= 20);
    let state = overview(&app, Some(event), None).await["event"].clone();
    assert_eq!(number(&state, "announced"), 0);
    assert_eq!(
        (
            number(&state, "shiftPlaces"),
            number(&state, "shiftEntries")
        ),
        (2, 2)
    );

    // Moved to its first hour, the desk sells half of it
    let start = dates(&db, event).await.0;
    let minutes = (Utc::now() - start).num_minutes() - 60;
    app.mutation(
        "demoTools.shiftEvent",
        json!({ "eventId": event, "minutes": minutes }),
        None,
    )
    .await
    .ok();
    let sold = app
        .mutation("demoTools.sellItems", this.clone(), None)
        .await
        .ok();
    assert!(sold.body["value"]["count"].as_i64().unwrap() >= 10);
    let after = overview(&app, Some(event), None).await["event"].clone();
    assert_eq!(
        number(&after, "sold"),
        number(&state, "sold") + sold.body["value"]["count"].as_i64().unwrap()
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_full_bazaar_takes_no_more_sellers(db: PgPool) {
    let app = review(&db).await;
    let event = event_id(&db, "Fahrrad Flohmarkt Ulm").await;
    sqlx::query(
        "UPDATE events SET vendor_limit = 2 + (SELECT count(*) FROM event_sellers
           WHERE event_id = $1), features = '{\"maxItemsPerSeller\": 1}' WHERE id = $1",
    )
    .bind(event)
    .execute(&db)
    .await
    .unwrap();
    let args = json!({ "eventId": event, "sellers": 9, "items": 9 });
    let first = app
        .mutation("demoTools.addSellers", args.clone(), None)
        .await
        .ok();
    assert_eq!(first.body["value"], json!({ "count": 2 }));
    let items: i64 = scalar!(
        &db,
        "SELECT count(*) FROM products p JOIN users u ON u.id = p.vendor_id
         WHERE u.email LIKE 'testverkauf%'"
    );
    assert_eq!(items, 2);
    let second = app.mutation("demoTools.addSellers", args, None).await.ok();
    assert_eq!(second.body["value"], json!({ "count": 0 }));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_switches_of_a_bazaar_and_the_jobs(db: PgPool) {
    let app = review(&db).await;
    let event = event_id(&db, "Fahrrad Flohmarkt Ulm").await;
    app.mutation(
        "demoTools.setEvent",
        json!({ "eventId": event, "registrationOpen": false, "approved": false }),
        None,
    )
    .await
    .ok();
    let state = overview(&app, Some(event), None).await["event"].clone();
    assert_eq!(
        (&state["registrationOpen"], &state["approved"]),
        (&json!(false), &json!(false))
    );
    app.mutation(
        "demoTools.setEvent",
        json!({ "eventId": event, "registrationOpen": true, "approved": true }),
        None,
    )
    .await
    .ok();
    let state = overview(&app, Some(event), None).await["event"].clone();
    assert_eq!(
        (&state["registrationOpen"], &state["approved"]),
        (&json!(true), &json!(true))
    );

    // Two hours before the start the reminder of the evening before is due
    let start = dates(&db, event).await.0;
    app.mutation(
        "demoTools.addSellers",
        json!({ "eventId": event, "sellers": 1, "items": 1 }),
        None,
    )
    .await
    .ok();
    let minutes = (Utc::now() - start).num_minutes() + 120;
    app.mutation(
        "demoTools.shiftEvent",
        json!({ "eventId": event, "minutes": minutes }),
        None,
    )
    .await
    .ok();
    app.mutation("demoTools.runDueJobs", json!({}), None)
        .await
        .ok();
    app.run_jobs().await;
    let sent = dates(&db, event).await;
    assert_eq!(sent.5, Some(sent.0));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn signing_in_with_the_password_keeps_a_demo_account_switchable(db: PgPool) {
    let app = review(&db).await;
    // Rehashed by a sign-in before, as on a review app that was already running
    let rehashed = bazarpro_backend::auth::password::hash("123456".to_owned())
        .await
        .unwrap();
    sqlx::query("UPDATE auth_accounts SET secret = $1 WHERE provider_account_id = $2")
        .bind(rehashed)
        .bind("user1@bazarpro.de")
        .execute(&db)
        .await
        .unwrap();
    assert_eq!(
        switch(&app, user_id(&db, "user1@bazarpro.de").await, None)
            .await
            .status,
        StatusCode::FORBIDDEN
    );
    for email in ["admin@bazarpro.de", "user1@bazarpro.de"] {
        let sign_in = json!({ "flow": "signIn", "email": email, "password": "123456" });
        app.post("/api/auth/password", sign_in, None).await.ok();
        switch(&app, user_id(&db, email).await, None).await.ok();
    }
    assert_eq!(overview(&app, None, None).await["control"], true);
}
