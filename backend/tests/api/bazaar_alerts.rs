//! Mails about newly opened registrations near a saved place (#445).

use crate::common;

use axum::http::StatusCode;
use bazarpro_backend::rpc;
use common::fixtures::{self, EventSpec};
use common::{Reply, TestApp};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

struct Setup {
    app: TestApp,
    db: PgPool,
    organizer: Uuid,
    anna: Uuid,
    session: String,
}

/// Anna waits for bazaars around Ulm; there is none yet.
async fn setup(db: PgPool) -> Setup {
    let organizer = fixtures::user(&db, "Orga").await;
    let anna = fixtures::user(&db, "Anna").await;
    let s = Setup {
        app: TestApp::new(db.clone()),
        organizer,
        anna,
        session: fixtures::session(&db, anna).await,
        db,
    };
    assert_eq!(s.save("Ulm", 25).await.status, StatusCode::OK);
    s
}

impl Setup {
    async fn save(&self, place: &str, radius: i32) -> Reply {
        self.app
            .mutation(
                "bazaarAlerts.save",
                json!({ "place": place, "radiusKm": radius }),
                Some(&self.session),
            )
            .await
    }

    async fn wait_for(&self, interest: &str) {
        let args = json!({ "place": "Ulm", "radiusKm": 25, "interest": interest });
        self.app
            .mutation("bazaarAlerts.save", args, Some(&self.session))
            .await
            .ok();
    }

    async fn set(&self, event: Uuid, features: Value) {
        exec!(
            &self.db,
            "UPDATE events SET features = $2 WHERE id = $1",
            event,
            features
        );
    }

    async fn subjects(&self) -> Vec<String> {
        self.announce().await;
        let mails = self.mails().await;
        let subjects = mails.iter().map(|mail| mail["subject"].as_str().unwrap());
        subjects.map(str::to_owned).collect()
    }

    async fn mine(&self) -> Value {
        self.app
            .query("bazaarAlerts.getMine", json!({}), Some(&self.session))
            .await
            .body["value"]
            .clone()
    }

    /// A public bazaar in a month, whose sellers can join.
    async fn bazaar(&self, title: &str, postal_code: &str) -> Uuid {
        let event = fixtures::event(
            &self.db,
            EventSpec {
                start_hours: 700,
                end_hours: 706,
                ..EventSpec::new(title, self.organizer)
            },
        )
        .await;
        exec!(
            &self.db,
            "UPDATE events SET postal_code = $2 WHERE id = $1",
            event,
            postal_code
        );
        event
    }

    async fn announce(&self) -> i64 {
        rpc::call(
            &self.app.state,
            None,
            "bazaarAlerts.announceOpened",
            json!({}),
        )
        .await
        .unwrap()
        .as_i64()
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
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn one_mail_when_a_registration_nearby_opens(db: PgPool) {
    let s = setup(db).await;
    let event = s.bazaar("Herbstbasar", "89231").await;
    s.bazaar("Weit weg", "20095").await;
    assert_eq!(s.announce().await, 1);
    let mails = s.mails().await;
    assert_eq!(mails.len(), 1);
    let mail = &mails[0];
    assert_eq!(mail["to"], "anna@test.example");
    assert_eq!(mail["subject"], "Anmeldung offen: Herbstbasar");
    assert_eq!(mail["link"]["path"], format!("/public-events/{event}"));
    let one_click = mail["unsubscribe"]["oneClickPath"].as_str().unwrap();
    assert!(one_click.ends_with("&k=nearby"), "{one_click}");

    // Not again: the job repeats, the bazaar is edited, closes and opens
    assert_eq!(s.announce().await, 0);
    exec!(
        &s.db,
        "UPDATE events SET title = 'Neu', start_date = start_date + interval '1 day',
           features = '{\"registrationOpen\": false}' WHERE id = $1",
        event
    );
    assert_eq!(s.announce().await, 0);
    exec!(
        &s.db,
        "UPDATE events SET features = '{}' WHERE id = $1",
        event
    );
    assert_eq!(s.announce().await, 0);
    assert!(s.mails().await.is_empty());

    // Where the team chooses, nobody is promised a place
    let chosen = s.bazaar("Auswahl", "89231").await;
    exec!(
        &s.db,
        "UPDATE events SET features = '{\"applications\": true}' WHERE id = $1",
        chosen
    );
    assert_eq!(s.announce().await, 1);
    let mail = s.mails().await.remove(0);
    assert!(mail.to_string().contains("bewerben"), "{mail}");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn only_bazaars_that_anybody_can_join_now(db: PgPool) {
    let s = setup(db).await;
    let event = s.bazaar("Herbstbasar", "89073").await;
    let seller = fixtures::user(&s.db, "Ben").await;
    // Each of these keeps it quiet; the next step takes it back
    for (blocked, open) in [
        ("visibility = 'logged-in'", "visibility = 'public'"),
        ("visibility = 'approved'", "visibility = 'public'"),
        (
            "approval_status = 'pending'",
            "approval_status = 'approved'",
        ),
        (
            "approval_status = 'rejected'",
            "approval_status = 'approved'",
        ),
        ("held_back = true", "held_back = false"),
        (
            "held_back = true, publish_at = now() + interval '1 day'",
            "held_back = false, publish_at = NULL",
        ),
        ("access_code = 'geheim'", "access_code = NULL"),
        // Invited people only
        (
            "features = '{\"registrationOpen\": false}'",
            "features = '{}'",
        ),
        (
            "features = jsonb_build_object('registrationStartsAt',
               extract(epoch FROM now() + interval '1 day') * 1000)",
            "features = '{}'",
        ),
        (
            "features = jsonb_build_object('registrationEndsAt',
               extract(epoch FROM now() - interval '1 day') * 1000)",
            "features = '{}'",
        ),
        (
            "hidden_at = now(), hidden_by = organizer_id, hidden_reason = 'x'",
            "hidden_at = NULL, hidden_by = NULL, hidden_reason = NULL",
        ),
    ] {
        let set = async |change: &str| {
            sqlx::query(sqlx::AssertSqlSafe(format!("UPDATE events SET {change}")))
                .execute(&s.db)
                .await
                .unwrap()
        };
        set(blocked).await;
        assert_eq!(s.announce().await, 0, "{blocked}");
        set(open).await;
    }
    // Full
    fixtures::role(&s.db, event, seller, "seller").await;
    exec!(&s.db, "UPDATE events SET vendor_limit = 1");
    assert_eq!(s.announce().await, 0);
    // A place got free
    exec!(&s.db, "UPDATE events SET vendor_limit = 2");
    assert_eq!(s.announce().await, 1);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn what_is_open_already_is_no_news(db: PgPool) {
    let s = setup(db).await;
    s.bazaar("Schon offen", "80331").await;
    // Anna looks around Munich now
    assert_eq!(s.save("80331", 50).await.status, StatusCode::OK);
    assert_eq!(s.announce().await, 0);
    assert_eq!(
        s.mine().await,
        json!({ "place": "80331", "radiusKm": 50, "interest": "sell", "enabled": true })
    );

    // Off for a while: what opened then does not come later
    let switch = async |on: bool| {
        s.app
            .mutation(
                "bazaarAlerts.setEnabled",
                json!({ "enabled": on }),
                Some(&s.session),
            )
            .await
            .status
    };
    assert_eq!(switch(false).await, StatusCode::OK);
    assert_eq!(s.mine().await["enabled"], false);
    s.bazaar("Verpasst", "80331").await;
    assert_eq!(switch(true).await, StatusCode::OK);
    s.announce().await;
    assert!(s.mails().await.is_empty());

    s.bazaar("Neu", "80331").await;
    assert_eq!(s.announce().await, 1);
    assert_eq!(s.mails().await.len(), 1);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn several_bazaars_come_in_one_mail(db: PgPool) {
    let s = setup(db).await;
    let first = s.bazaar("Erster", "89073").await;
    let second = s.bazaar("Zweiter", "89231").await;
    exec!(
        &s.db,
        "UPDATE events SET start_date = start_date - interval '1 day' WHERE id = $1",
        first
    );
    assert_eq!(s.announce().await, 1);
    let mails = s.mails().await;
    assert_eq!(mails.len(), 1);
    assert_eq!(
        mails[0]["subject"],
        "2 Basare in deiner Nähe: Anmeldung offen"
    );
    let paths: Vec<&Value> = mails[0]["entries"]
        .as_array()
        .unwrap()
        .iter()
        .map(|entry| &entry["link"]["path"])
        .collect();
    assert_eq!(
        paths,
        [
            &json!(format!("/public-events/{first}")),
            &json!(format!("/public-events/{second}"))
        ]
    );
    assert_eq!(mails[0]["link"]["path"], "/browse-events?q=Ulm&km=25");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn not_about_bazaars_one_belongs_to_or_cannot_join(db: PgPool) {
    let s = setup(db).await;
    for role in ["seller", "coorganizer"] {
        let event = s.bazaar("Eigener", "89073").await;
        fixtures::role(&s.db, event, s.anna, role).await;
    }
    let excluded = s.bazaar("Ausgeschlossen", "89073").await;
    exec!(
        &s.db,
        "INSERT INTO event_exclusions (event_id, user_id) VALUES ($1, $2)",
        excluded,
        s.anna
    );
    // Only for sellers from 88…, and Anna lives in 89…
    let region = s.bazaar("Nur Region", "89073").await;
    exec!(
        &s.db,
        "UPDATE events SET features = '{\"allowedPostalCodes\": {\"DE\": [\"88\"]}}' WHERE id = $1",
        region
    );
    exec!(
        &s.db,
        "UPDATE users SET zip_code = '89073' WHERE id = $1",
        s.anna
    );
    assert_eq!(s.announce().await, 0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn two_jobs_at_once_send_one_mail(db: PgPool) {
    let s = setup(db).await;
    for index in 0..5 {
        s.bazaar(&format!("Basar {index}"), "89073").await;
    }
    let sent = futures::future::join_all((0..6).map(|_| s.announce())).await;
    assert_eq!(sent.iter().sum::<i64>(), 1, "{sent:?}");
    assert_eq!(s.mails().await.len(), 1);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_link_in_the_mail_switches_only_these_mails_off(db: PgPool) {
    let s = setup(db).await;
    let token: String = scalar!(
        &s.db,
        "SELECT unsubscribe_token FROM users WHERE id = $1",
        s.anna
    );
    let reply = s
        .app
        .mutation(
            "notifications.unsubscribe",
            json!({ "token": token, "category": "nearby" }),
            None,
        )
        .await;
    assert_eq!(reply.status, StatusCode::OK);
    s.bazaar("Herbstbasar", "89073").await;
    s.announce().await;
    assert!(s.mails().await.is_empty());
    assert_eq!(
        s.mine().await,
        json!({ "place": "Ulm", "radiusKm": 25, "interest": "sell", "enabled": false })
    );
    let prefs: Value = scalar!(
        &s.db,
        "SELECT notification_prefs FROM users WHERE id = $1",
        s.anna
    );
    assert_eq!(prefs, json!({ "nearby": false }));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn places_are_checked_and_can_be_removed(db: PgPool) {
    let s = setup(db).await;
    let unknown = s.save("Nirgendwo", 25).await;
    assert_eq!(unknown.status, StatusCode::BAD_REQUEST);
    assert_eq!(s.save("Ulm", 26).await.status, StatusCode::BAD_REQUEST);
    let visitor = s
        .app
        .mutation(
            "bazaarAlerts.save",
            json!({ "place": "Ulm", "radiusKm": 25 }),
            None,
        )
        .await;
    assert_eq!(visitor.status, StatusCode::UNAUTHORIZED);
    s.app
        .mutation("bazaarAlerts.remove", json!({}), Some(&s.session))
        .await;
    assert_eq!(s.mine().await, Value::Null);
    s.bazaar("Herbstbasar", "89073").await;
    assert_eq!(s.announce().await, 0);
}

fn in_days(days: i64) -> i64 {
    (chrono::Utc::now() + chrono::Duration::days(days)).timestamp_millis()
}

/// Whoever wants to shop hears of a bazaar once everybody can see it (#487).
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn shoppers_hear_of_a_bazaar_when_it_becomes_visible(db: PgPool) {
    let s = setup(db).await;
    s.wait_for("shop").await;
    assert_eq!(s.mine().await["interest"], "shop");
    let event = s.bazaar("Herbstbasar", "89231").await;
    s.set(event, json!({ "registrationOpen": false })).await;
    exec!(&s.db, "UPDATE events SET held_back = true");
    assert!(s.subjects().await.is_empty());
    exec!(&s.db, "UPDATE events SET held_back = false");
    s.announce().await;
    let mails = s.mails().await;
    assert_eq!(mails.len(), 1);
    assert_eq!(mails[0]["subject"], "Neuer Basar: Herbstbasar");
    assert_eq!(mails[0]["link"]["path"], format!("/public-events/{event}"));
    let one_click = mails[0]["unsubscribe"]["oneClickPath"].as_str().unwrap();
    assert!(one_click.ends_with("&k=nearby"), "{one_click}");

    // Neither the registration nor hiding and showing it again is news to shoppers
    s.set(event, json!({})).await;
    assert!(s.subjects().await.is_empty());
    exec!(&s.db, "UPDATE events SET held_back = true");
    assert!(s.subjects().await.is_empty());
    exec!(&s.db, "UPDATE events SET held_back = false");
    assert!(s.subjects().await.is_empty());
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_older_app_keeps_the_choice(db: PgPool) {
    let s = setup(db).await;
    assert_eq!(s.mine().await["interest"], "sell");
    s.wait_for("both").await;
    assert_eq!(s.save("Ulm", 50).await.status, StatusCode::OK);
    assert_eq!(s.mine().await["interest"], "both");
    let args = json!({ "place": "Ulm", "radiusKm": 25, "interest": "steal" });
    let wrong = s
        .app
        .mutation("bazaarAlerts.save", args, Some(&s.session))
        .await;
    assert!(wrong.status.is_client_error());
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn both_in_one_mail_where_possible(db: PgPool) {
    let s = setup(db).await;
    s.wait_for("both").await;
    // Visible and open at once
    s.bazaar("Sofort", "89073").await;
    assert_eq!(s.subjects().await, ["Anmeldung offen: Sofort"]);
    assert!(s.subjects().await.is_empty());

    // The registration opens at a set time: the mail about it says both
    let later = s.bazaar("Später", "89073").await;
    s.set(later, json!({ "registrationStartsAt": in_days(1) }))
        .await;
    assert!(s.subjects().await.is_empty());
    s.set(later, json!({ "registrationStartsAt": in_days(-1) }))
        .await;
    assert_eq!(s.subjects().await, ["Anmeldung offen: Später"]);

    // Invited sellers only: still a bazaar to shop at
    let closed = s.bazaar("Nur geladen", "89073").await;
    s.set(closed, json!({ "registrationOpen": false })).await;
    assert_eq!(s.subjects().await, ["Neuer Basar: Nur geladen"]);

    // Not for them as a seller, whenever it opens
    exec!(
        &s.db,
        "UPDATE users SET zip_code = '89073' WHERE id = $1",
        s.anna
    );
    let region = s.bazaar("Region", "89073").await;
    s.set(
        region,
        json!({ "registrationStartsAt": in_days(1), "allowedPostalCodes": { "DE": ["88"] } }),
    )
    .await;
    assert_eq!(s.subjects().await, ["Neuer Basar: Region"]);

    // One mail for several, saying where they can sell
    s.bazaar("Offen", "89073").await;
    let closed = s.bazaar("Zu", "89073").await;
    s.set(closed, json!({ "registrationOpen": false })).await;
    s.announce().await;
    let mails = s.mails().await;
    assert_eq!(mails.len(), 1);
    assert_eq!(mails[0]["subject"], "2 neue Basare in deiner Nähe");
    let open = mails[0]["entries"].as_array().unwrap().iter();
    let open: Vec<bool> = open
        .map(|entry| {
            entry["text"]
                .as_str()
                .unwrap()
                .contains("Anmeldung für Verkäufer offen")
        })
        .collect();
    assert_eq!(open.iter().filter(|open| **open).count(), 1, "{mails:?}");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn what_is_visible_already_is_no_news_to_shoppers(db: PgPool) {
    let s = setup(db).await;
    let there = s.bazaar("Schon da", "89073").await;
    s.set(there, json!({ "registrationOpen": false })).await;
    s.wait_for("shop").await;
    assert!(s.subjects().await.is_empty());
    let own = s.bazaar("Eigener", "89073").await;
    fixtures::role(&s.db, own, s.anna, "seller").await;
    assert!(s.subjects().await.is_empty());
    s.bazaar("Neu", "89073").await;
    let sent = futures::future::join_all((0..4).map(|_| s.announce())).await;
    assert_eq!(sent.iter().sum::<i64>(), 1, "{sent:?}");
}
