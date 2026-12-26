//! Applications instead of direct registration (#419) and the words of welcome (#447).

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
    event: Uuid,
    organizer_id: Uuid,
    organizer: String,
}

async fn setup(db: PgPool, limit: Option<i32>) -> Setup {
    let organizer = fixtures::user(&db, "Orga").await;
    let mut spec = EventSpec::new("Herbstbasar", organizer);
    (spec.start_hours, spec.end_hours) = (72, 78);
    spec.features = json!({ "applications": true, "labelMark": "sellerNumber" });
    let event = fixtures::event(&db, spec).await;
    exec!(
        &db,
        "UPDATE events SET vendor_limit = $2, welcome_text = $3 WHERE id = $1",
        event,
        limit,
        "Bringt Kleiderbügel mit.\n\nParken hinter der Halle."
    );
    Setup {
        app: TestApp::new(db.clone()),
        event,
        organizer: fixtures::session(&db, organizer).await,
        organizer_id: organizer,
        db,
    }
}

impl Setup {
    async fn seller(&self, name: &str) -> (Uuid, String) {
        let user = fixtures::user(&self.db, name).await;
        exec!(
            &self.db,
            "UPDATE users SET email_verified_at = now() WHERE id = $1",
            user
        );
        (user, fixtures::session(&self.db, user).await)
    }

    async fn call(&self, name: &str, mut args: Value, session: &str) -> Reply {
        args["eventId"] = json!(self.event);
        self.app.mutation(name, args, Some(session)).await
    }

    async fn apply(&self, session: &str) -> Reply {
        self.call("eventApplications.apply", json!({}), session)
            .await
    }

    /// Applies as a new user; returns their id, session and application.
    async fn applicant(&self, name: &str) -> (Uuid, String, Uuid) {
        let (user, session) = self.seller(name).await;
        self.apply(&session).await.ok();
        let id = sqlx::query_scalar(
            "SELECT id FROM event_applications WHERE event_id = $1 AND user_id = $2",
        )
        .bind(self.event)
        .bind(user)
        .fetch_one(&self.db)
        .await
        .unwrap();
        (user, session, id)
    }

    async fn decide(&self, ids: &[Uuid], decision: &str) -> Reply {
        self.call(
            "eventApplications.decide",
            json!({ "applicationIds": ids, "decision": decision }),
            &self.organizer,
        )
        .await
    }

    async fn query(&self, name: &str, session: &str) -> Value {
        self.app
            .query(name, json!({ "eventId": self.event }), Some(session))
            .await
            .ok()
            .body["value"]
            .clone()
    }

    async fn status(&self, session: &str) -> Value {
        self.query("eventApplications.getMine", session).await["status"].clone()
    }

    async fn sellers(&self) -> i64 {
        sqlx::query_scalar("SELECT count(*) FROM event_sellers WHERE event_id = $1")
            .bind(self.event)
            .fetch_one(&self.db)
            .await
            .unwrap()
    }

    /// Subject and text of the mails to an address, oldest first; also those queued with a gap.
    async fn mails(&self, email: &str) -> Vec<(String, String)> {
        exec!(&self.db, "UPDATE jobs SET run_at = now()");
        self.app.run_jobs().await;
        let sent = self.app.sent.lock().unwrap();
        sent.iter()
            .filter(|mail| mail.to == email)
            .map(|mail| (mail.subject.clone(), mail.text.clone()))
            .collect()
    }
}

fn refused(reply: &Reply, code: &str) {
    assert!(reply.status.is_client_error(), "{}", reply.body);
    assert!(reply.body.to_string().contains(code), "{}", reply.body);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_application_is_no_place_until_it_is_accepted(db: PgPool) {
    let s = setup(db, Some(5)).await;
    let (user, session) = s.seller("Anna").await;
    // Joining directly is not possible any more
    let direct = s.call("eventSeller.joinEvent", json!({}), &session).await;
    refused(&direct, "join.applicationNeeded");

    s.call(
        "eventApplications.apply",
        json!({ "message": "  Ich verkaufe Kinderkleidung.  " }),
        &session,
    )
    .await
    .ok();
    refused(&s.apply(&session).await, "application.already");
    assert_eq!(s.status(&session).await, "open");
    assert_eq!(s.sellers().await, 0);
    // No item, no welcome
    let product = fixtures::product(&s.db, user, "Jacke", 10.0).await;
    let item = s
        .call(
            "eventProducts.addProductToEvent",
            json!({ "productId": product }),
            &session,
        )
        .await;
    assert!(item.status.is_client_error(), "{}", item.body);
    assert_eq!(
        s.query("eventSeller.getWelcome", &session).await,
        json!(null)
    );
    let mine = s
        .app
        .query(
            "eventApplications.getMyApplications",
            json!({}),
            Some(&session),
        )
        .await
        .ok();
    assert_eq!(mine.body["value"][0]["status"], "open");
    assert!(!mine.body.to_string().contains("Kleiderbügel"));

    let list = s.query("eventApplications.list", &s.organizer).await;
    assert_eq!(list[0]["message"], "Ich verkaufe Kinderkleidung.");
    // It is part of their own data for download
    let export = s
        .app
        .query("users.getExportData", json!({}), Some(&session))
        .await
        .ok();
    let exported = &export.body["value"]["applications"][0];
    assert_eq!(exported["message"], "Ich verkaufe Kinderkleidung.");
    assert_eq!(exported["event"], "Herbstbasar");
    assert_eq!(list[0]["email"], "anna@test.example");
    let id: Uuid = list[0]["_id"].as_str().unwrap().parse().unwrap();

    // The waiting list is no promise, and says nothing of the welcome
    s.decide(&[id], "wait").await.ok();
    assert_eq!(s.status(&session).await, "waiting");
    assert_eq!(
        s.query("eventSeller.getWelcome", &session).await,
        json!(null)
    );
    s.decide(&[id], "accept").await.ok();
    assert_eq!(s.status(&session).await, "accepted");
    assert_eq!(s.sellers().await, 1);
    let welcome = s.query("eventSeller.getWelcome", &session).await;
    assert!(welcome.as_str().unwrap().starts_with("Bringt"));

    let mails = s.mails("anna@test.example").await;
    let subjects: Vec<&str> = mails.iter().map(|(subject, _)| subject.as_str()).collect();
    assert_eq!(
        subjects,
        [
            "Deine Bewerbung ist angekommen: Herbstbasar",
            "Du stehst auf der Warteliste: Herbstbasar",
            "Du hast einen Platz: Herbstbasar"
        ]
    );
    assert!(mails[0].1.contains("Noch hast du keinen Platz"));
    assert!(!mails[1].1.contains("Kleiderbügel"));
    assert!(mails[2].1.contains("Bringt Kleiderbügel mit."));
    assert!(mails[2].1.contains("Parken hinter der Halle."));
    assert!(mails[2].1.contains("Deine Nummer: 1"));
    // Nothing left to decide
    refused(&s.decide(&[id], "decline").await, "application.changed");
}

/// The personal words of the team are not only in the mail (#486), and go with the decision.
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_applicant_reads_the_answer_of_the_team_in_the_app(db: PgPool) {
    let s = setup(db, None).await;
    let (_, session, id) = s.applicant("Anna").await;
    let decide = async |decision: &str, message: Option<&str>| {
        let mut args = json!({ "applicationIds": [id], "decision": decision });
        if let Some(message) = message {
            args["message"] = json!(message);
        }
        s.call("eventApplications.decide", args, &s.organizer)
            .await
            .ok();
    };
    let answer = async || s.query("eventApplications.getMine", &session).await["answer"].clone();

    assert!(answer().await.is_null());
    decide("wait", Some("Ab März wissen wir mehr.")).await;
    assert_eq!(answer().await, "Ab März wissen wir mehr.");
    // The next decision without words does not keep the ones before
    decide("decline", None).await;
    assert!(answer().await.is_null());
    decide("wait", None).await;
    decide("decline", Some(" Diesmal waren es zu viele. ")).await;
    let mine = s
        .app
        .query(
            "eventApplications.getMyApplications",
            json!({}),
            Some(&session),
        )
        .await
        .ok();
    assert_eq!(
        mine.body["value"][0]["answer"],
        "Diesmal waren es zu viele."
    );
    let export = s
        .app
        .query("users.getExportData", json!({}), Some(&session))
        .await
        .ok();
    assert_eq!(
        export.body["value"]["applications"][0]["answerFromTeam"],
        "Diesmal waren es zu viele."
    );
    decide("accept", None).await;
    assert!(answer().await.is_null());
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn withdrawn_applications_go_and_may_come_again(db: PgPool) {
    let s = setup(db, None).await;
    let (_, session, id) = s.applicant("Anna").await;
    s.call("eventApplications.withdraw", json!({}), &session)
        .await
        .ok();
    assert_eq!(s.status(&session).await, "withdrawn");
    assert_eq!(
        s.query("eventApplications.list", &s.organizer).await,
        json!([])
    );
    refused(&s.decide(&[id], "accept").await, "application.changed");
    s.apply(&session).await.ok();
    s.decide(&[id], "decline").await.ok();
    assert_eq!(s.status(&session).await, "declined");
    // Turned down stays turned down; only the team changes that
    refused(&s.apply(&session).await, "application.already");
    s.decide(&[id], "accept").await.ok();
    // Leaving the bazaar frees the place and allows to apply anew
    refused(
        &s.call("eventApplications.withdraw", json!({}), &session)
            .await,
        "application.sellsAlready",
    );
    s.call("events.leaveEvent", json!({}), &session).await.ok();
    assert_eq!(s.status(&session).await, "withdrawn");
    s.apply(&session).await.ok();
    assert_eq!(s.status(&session).await, "open");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn only_the_organizer_decides_and_only_about_their_bazaar(db: PgPool) {
    let s = setup(db, None).await;
    let (_, session, id) = s.applicant("Anna").await;
    let (helper, helper_session) = s.seller("Helfer").await;
    fixtures::role(&s.db, s.event, helper, "coorganizer").await;
    let (_, stranger) = s.seller("Fremd").await;
    for who in [&session, &helper_session, &stranger] {
        let args = json!({ "applicationIds": [id], "decision": "accept" });
        let reply = s.call("eventApplications.decide", args, who).await;
        assert_eq!(reply.status, StatusCode::FORBIDDEN, "{}", reply.body);
        let list = s
            .app
            .query(
                "eventApplications.list",
                json!({ "eventId": s.event }),
                Some(who),
            )
            .await;
        assert_eq!(list.status, StatusCode::FORBIDDEN);
    }
    // The application of another bazaar, and nobody at all
    let other = fixtures::event(&s.db, EventSpec::new("Anderer", s.organizer_id)).await;
    let reply = s
        .app
        .mutation(
            "eventApplications.decide",
            json!({ "eventId": other, "applicationIds": [id], "decision": "accept" }),
            Some(&s.organizer),
        )
        .await;
    refused(&reply, "application.changed");
    refused(&s.decide(&[], "accept").await, "application.count");
    // Applying where nobody has to
    let reply = s
        .app
        .mutation(
            "eventApplications.apply",
            json!({ "eventId": other }),
            Some(&stranger),
        )
        .await;
    refused(&reply, "application.notHere");
    let anonymous = s
        .app
        .mutation(
            "eventApplications.apply",
            json!({ "eventId": s.event }),
            None,
        )
        .await;
    assert_eq!(anonymous.status, StatusCode::UNAUTHORIZED);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn parallel_acceptances_never_exceed_the_limit(db: PgPool) {
    let s = setup(db, Some(3)).await;
    let mut ids = Vec::new();
    for i in 0..8 {
        ids.push(s.applicant(&format!("S{i}")).await.2);
    }
    // More than there is room for: nobody gets in, rather than some
    refused(&s.decide(&ids[..4], "accept").await, "application.tooMany");
    assert_eq!(s.sellers().await, 0);

    let pairs = ids.chunks(2).map(|pair| s.decide(pair, "accept"));
    let singles = ids
        .iter()
        .map(|id| s.decide(std::slice::from_ref(id), "accept"));
    let (pairs, singles) = futures::future::join(
        futures::future::join_all(pairs),
        futures::future::join_all(singles),
    )
    .await;
    for reply in pairs.iter().chain(&singles) {
        assert!(
            reply.status == StatusCode::OK || reply.status == StatusCode::BAD_REQUEST,
            "{}",
            reply.body
        );
    }
    assert_eq!(s.sellers().await, 3);
    let numbers: Vec<i32> =
        sqlx::query_scalar("SELECT number FROM event_sellers WHERE event_id = $1 ORDER BY number")
            .bind(s.event)
            .fetch_all(&s.db)
            .await
            .unwrap();
    assert_eq!(numbers, [1, 2, 3]);
    let open = ids
        .iter()
        .map(|id| s.decide(std::slice::from_ref(id), "accept"));
    for reply in futures::future::join_all(open).await {
        assert!(reply.status.is_client_error());
    }
    // Everybody who got in has exactly one answer, next to the confirmation all of them got
    let mut answered = 0;
    for i in 0..8 {
        answered += s.mails(&format!("s{i}@test.example")).await.len() - 1;
    }
    assert_eq!(answered, 3);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_free_place_is_filled_from_the_waiting_list(db: PgPool) {
    let s = setup(db, Some(1)).await;
    let (_, anna, first) = s.applicant("Anna").await;
    let (_, bea, second) = s.applicant("Bea").await;
    s.decide(&[first], "accept").await.ok();
    refused(&s.decide(&[second], "accept").await, "application.full");
    s.decide(&[second], "wait").await.ok();
    s.mails("orga@test.example").await;
    s.call("events.leaveEvent", json!({}), &anna).await.ok();
    let mails = s.mails("orga@test.example").await;
    let (subject, text) = mails.last().unwrap();
    assert_eq!(subject, "Ein Platz ist frei: Herbstbasar");
    assert!(text.contains(&format!("/events/view/{}/applications", s.event)));
    // Nobody moves up by themselves
    assert_eq!(s.status(&bea).await, "waiting");
    s.decide(&[second], "accept").await.ok();
    assert_eq!(s.status(&bea).await, "accepted");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn invited_people_skip_the_application(db: PgPool) {
    let s = setup(db, None).await;
    let (_, anna) = s.seller("Anna").await;
    let (_, unconfirmed) = s.seller("Bea").await;
    exec!(
        &s.db,
        "UPDATE users SET email_verified_at = NULL WHERE email = 'bea@test.example'"
    );
    // Applied before the invitation came: joining settles that too
    s.apply(&anna).await.ok();
    let (_, cem) = s.seller("Cem").await;
    for (email, helper) in [
        ("anna@test.example", false),
        ("bea@test.example", false),
        ("cem@test.example", true),
    ] {
        exec!(
            &s.db,
            "INSERT INTO event_invitations (event_id, email, token_hash, helper, invited_by, sent_at)
             VALUES ($1, $2, convert_to($2, 'UTF8'), $4, $3, now())",
            s.event,
            email,
            s.organizer_id,
            helper
        );
    }
    assert_eq!(
        s.query("eventApplications.getMine", &anna).await["invited"],
        true
    );
    s.call("eventSeller.joinEvent", json!({}), &anna).await.ok();
    assert_eq!(s.status(&anna).await, "accepted");
    let list = s.query("eventApplications.list", &s.organizer).await;
    assert_eq!(list[0]["status"], "accepted");
    // Anybody can type in somebody's address; asked to help is not chosen as a seller
    for session in [&unconfirmed, &cem] {
        let reply = s.call("eventSeller.joinEvent", json!({}), session).await;
        refused(&reply, "join.applicationNeeded");
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn code_region_and_exclusion_hold_for_applying(db: PgPool) {
    let s = setup(db, None).await;
    let (user, session) = s.seller("Anna").await;
    exec!(
        &s.db,
        "UPDATE events SET features = features || '{\"allowedPostalCodes\": {\"DE\": [\"89\"]}}'"
    );
    exec!(
        &s.db,
        "UPDATE users SET zip_code = '10115', country = 'DE' WHERE id = $1",
        user
    );
    let outside = s.apply(&session).await;
    assert!(outside.status.is_client_error(), "{}", outside.body);
    exec!(
        &s.db,
        "UPDATE events SET features = features - 'allowedPostalCodes'"
    );
    exec!(
        &s.db,
        "INSERT INTO event_exclusions (event_id, user_id) VALUES ($1, $2)",
        s.event,
        user
    );
    refused(&s.apply(&session).await, "join.excluded");
    exec!(&s.db, "DELETE FROM event_exclusions");
    s.apply(&session).await.ok();
    // Excluded with an open application: neither listed nor accepted
    let id: Uuid = sqlx::query_scalar("SELECT id FROM event_applications")
        .fetch_one(&s.db)
        .await
        .unwrap();
    exec!(
        &s.db,
        "INSERT INTO event_exclusions (event_id, user_id) VALUES ($1, $2)",
        s.event,
        user
    );
    assert_eq!(
        s.query("eventApplications.list", &s.organizer).await,
        json!([])
    );
    refused(&s.decide(&[id], "accept").await, "join.excluded");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_welcome_is_only_for_who_is_in(db: PgPool) {
    let s = setup(db, None).await;
    exec!(&s.db, "UPDATE events SET features = '{}'");
    let (user, session) = s.seller("Anna").await;
    assert_eq!(
        s.query("eventSeller.getWelcome", &session).await,
        json!(null)
    );
    s.call("eventSeller.joinEvent", json!({}), &session)
        .await
        .ok();
    let welcome = s.query("eventSeller.getWelcome", &session).await;
    assert!(welcome.as_str().unwrap().contains("Parken"));
    // The one mail there was before carries it, no second one
    let mails = s.mails("anna@test.example").await;
    assert_eq!(mails.len(), 1);
    assert_eq!(mails[0].0, "Du bist dabei: Herbstbasar");
    assert!(mails[0].1.contains("Bringt Kleiderbügel mit."));
    // What everybody can load does not mention it
    let public = s
        .app
        .query("events.getEvent", json!({ "id": s.event }), None)
        .await
        .ok();
    assert_eq!(public.body["value"]["title"], "Herbstbasar");
    assert!(!public.body.to_string().contains("Kleiderbügel"));
    exec!(
        &s.db,
        "INSERT INTO event_exclusions (event_id, user_id) VALUES ($1, $2)",
        s.event,
        user
    );
    assert_eq!(
        s.query("eventSeller.getWelcome", &session).await,
        json!(null)
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn applications_go_when_the_bazaar_is_over(db: PgPool) {
    let s = setup(db, None).await;
    s.applicant("Anna").await;
    let count = async |db: &PgPool| -> i64 {
        sqlx::query_scalar("SELECT count(*) FROM event_applications")
            .fetch_one(db)
            .await
            .unwrap()
    };
    exec!(
        &s.db,
        "INSERT INTO jobs (kind, payload) VALUES ('retention.run', '{}')"
    );
    s.app.run_jobs().await;
    assert_eq!(count(&s.db).await, 1);
    exec!(
        &s.db,
        "UPDATE events SET start_date = now() - interval '9 days', end_date = now() - interval '8 days'"
    );
    exec!(
        &s.db,
        "INSERT INTO jobs (kind, payload) VALUES ('retention.run', '{}')"
    );
    s.app.run_jobs().await;
    assert_eq!(count(&s.db).await, 0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_deleted_account_leaves_no_application(db: PgPool) {
    let s = setup(db, None).await;
    let (anna, _, application) = s.applicant("Anna").await;
    s.applicant("Bea").await;
    exec!(
        &s.db,
        "UPDATE users SET status = 'deleted', deletion_requested_at = now() - interval '31 days'
         WHERE id = $1",
        anna
    );
    // Before that already nobody decides about it any more
    let list = s.query("eventApplications.list", &s.organizer).await;
    assert_eq!(list.as_array().unwrap().len(), 1);
    refused(
        &s.decide(&[application], "accept").await,
        "application.changed",
    );
    let done = rpc::call(&s.app.state, None, "users.anonymizeDueAccounts", json!({}))
        .await
        .unwrap();
    assert_eq!(done["anonymized"], 1);
    let left: Vec<Uuid> = sqlx::query_scalar("SELECT user_id FROM event_applications")
        .fetch_all(&s.db)
        .await
        .unwrap();
    assert_eq!(left.len(), 1);
    assert_ne!(left[0], anna);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_welcome_text_is_kept_by_older_apps_and_cleared(db: PgPool) {
    let s = setup(db, None).await;
    let now = chrono::Utc::now().timestamp_millis() as f64;
    let args = |id: Option<Uuid>, welcome: Option<String>| {
        let mut args = json!({
            "title": "Neuer Basar", "description": "D", "location": "Halle",
            "startDate": now + 72.0 * 3_600_000.0, "endDate": now + 78.0 * 3_600_000.0,
            "contactInfo": "orga@test.de", "categories": [], "services": [],
            "visibility": "logged-in", "commission": 10,
        });
        if let Some(id) = id {
            args["id"] = json!(id);
        }
        if let Some(welcome) = welcome {
            args["welcomeText"] = json!(welcome);
        }
        args
    };
    let send = async |name: &str, args: Value| -> Reply {
        s.app.mutation(name, args, Some(&s.organizer)).await
    };
    let created = send(
        "events.createEvent",
        args(None, Some("  Bis bald!  ".to_owned())),
    )
    .await
    .ok();
    let id: Uuid = created.body["value"].as_str().unwrap().parse().unwrap();
    let stored = async || -> Option<String> {
        sqlx::query_scalar("SELECT welcome_text FROM events WHERE id = $1")
            .bind(id)
            .fetch_one(&s.db)
            .await
            .unwrap()
    };
    assert_eq!(stored().await.as_deref(), Some("Bis bald!"));
    // An app from before the text sends none: it stays
    send("events.editEvent", args(Some(id), None)).await.ok();
    assert_eq!(stored().await.as_deref(), Some("Bis bald!"));
    // Older ones have a note for the reminders instead: it goes below the text they do not show
    let in_reminders = async || -> bool {
        sqlx::query_scalar("SELECT welcome_in_reminders FROM events WHERE id = $1")
            .bind(id)
            .fetch_one(&s.db)
            .await
            .unwrap()
    };
    assert!(!in_reminders().await);
    let mut older = args(Some(id), None);
    older["sellerLogistics"] = json!({ "note": " Eingang im Hof " });
    send("events.editEvent", older.clone()).await.ok();
    let joined = Some("Bis bald!\n\nEingang im Hof");
    assert_eq!(stored().await.as_deref(), joined);
    // Sent once more, it is not added twice
    send("events.editEvent", older.clone()).await.ok();
    assert_eq!(stored().await.as_deref(), joined);
    assert!(in_reminders().await);
    older["sellerLogistics"] = json!({});
    send("events.editEvent", older).await.ok();
    assert_eq!(stored().await.as_deref(), joined);
    let mut off = args(Some(id), Some("Bis bald!".to_owned()));
    off["welcomeInReminders"] = json!(false);
    send("events.editEvent", off).await.ok();
    assert!(!in_reminders().await);
    let long = send("events.editEvent", args(Some(id), Some("a".repeat(5000)))).await;
    refused(&long, "text.tooLong");
    send("events.editEvent", args(Some(id), Some(" ".to_owned())))
        .await
        .ok();
    assert_eq!(stored().await, None);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn answers_are_limited_but_accepting_is_not(db: PgPool) {
    let s = setup(db, None).await;
    let (eva, session, application) = s.applicant("Eva").await;
    for round in 0..5 {
        let decision = if round % 2 == 0 { "wait" } else { "decline" };
        s.decide(&[application], decision).await.ok();
    }
    refused(
        &s.decide(&[application], "decline").await,
        "application.answeredOften",
    );
    assert_eq!(s.status(&session).await, "waiting");
    // Asked for the statement only after she applied: nothing is recorded she never said
    exec!(
        &s.db,
        "UPDATE events SET features = features || '{\"privateSellersOnly\": true}'"
    );
    s.decide(&[application], "accept").await.ok();
    let recorded: bool = scalar!(
        &s.db,
        "SELECT private_seller_confirmed_at IS NOT NULL FROM event_sellers WHERE user_id = $1",
        eva
    );
    assert!(!recorded);
}
