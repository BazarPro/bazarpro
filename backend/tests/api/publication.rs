//! Publishing a bazaar later (#376): who sees it before, and what waits for it.

use crate::common;

use axum::http::StatusCode;
use bazarpro_backend::modules::events::events_crossing_time_boundaries;
use chrono::{Duration, Utc};
use common::fixtures::{self, EventSpec};
use common::{Reply, TestApp};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

const HOUR: f64 = 3_600_000.0;

struct Setup {
    app: TestApp,
    db: PgPool,
    event: Uuid,
    organizer: String,
    stranger: Uuid,
}

fn now_ms() -> f64 {
    Utc::now().timestamp_millis() as f64
}

/// An approved public bazaar that begins in 24 hours and is held back without a time.
async fn setup(db: PgPool) -> Setup {
    let organizer = fixtures::user(&db, "Orga").await;
    let event = fixtures::event(&db, EventSpec::new("Herbstbasar", organizer)).await;
    exec!(&db, "UPDATE events SET held_back = true");
    Setup {
        app: TestApp::new(db.clone()),
        event,
        organizer: fixtures::session(&db, organizer).await,
        stranger: fixtures::user(&db, "Fremd").await,
        db,
    }
}

impl Setup {
    async fn call(&self, name: &str, mut args: Value) -> Reply {
        args["eventId"] = json!(self.event);
        self.app.mutation(name, args, Some(&self.organizer)).await
    }

    async fn publication(&self, held_back: bool, at: Option<f64>) -> Reply {
        self.call(
            "events.setPublication",
            json!({ "heldBack": held_back, "publishAt": at }),
        )
        .await
    }

    /// Its time has come, as the clock would do it.
    async fn time_passes(&self) {
        exec!(
            &self.db,
            "UPDATE events SET held_back = true, publish_at = now() - interval '1 second'"
        );
    }

    /// Whether list, page and details show it to the viewer.
    async fn seen_by(&self, user: Option<Uuid>) -> [bool; 4] {
        let session = match user {
            Some(user) => Some(fixtures::session(&self.db, user).await),
            None => None,
        };
        let ask = |name: &'static str, args: Value| {
            let session = session.clone();
            async move {
                let reply = self.app.query(name, args, session.as_deref()).await.ok();
                let value = &reply.body["value"];
                !value.is_null() && value.as_array().is_none_or(|list| !list.is_empty())
            }
        };
        [
            ask("events.get", json!({})).await,
            ask("events.getEvent", json!({ "id": self.event })).await,
            ask(
                "events.getPublicEventForViewer",
                json!({ "id": self.event }),
            )
            .await,
            ask("events.getEvents", json!({ "ids": [self.event] })).await,
        ]
    }

    async fn join(&self, user: Uuid) -> Reply {
        let session = fixtures::session(&self.db, user).await;
        self.app
            .mutation(
                "eventSeller.joinEvent",
                json!({ "eventId": self.event }),
                Some(&session),
            )
            .await
    }

    async fn invite_list(&self, email: &str) {
        self.call(
            "invitationLists.importPeople",
            json!({ "people": [{ "email": email }], "createWithoutEmail": false }),
        )
        .await
        .ok();
        self.call("invitationLists.plan", json!({ "sendAt": now_ms() }))
            .await
            .ok();
    }

    async fn run_due(&self) {
        exec!(
            &self.db,
            "INSERT INTO jobs (kind, payload) VALUES ('invitationLists.sendDue', '{}')"
        );
        self.run_queued().await;
    }

    /// Only what is queued already
    async fn run_queued(&self) {
        self.app.run_jobs().await;
        exec!(&self.db, "UPDATE jobs SET run_at = now()");
        self.app.run_jobs().await;
    }

    fn mails(&self, email: &str) -> usize {
        let sent = self.app.sent.lock().unwrap();
        sent.iter().filter(|mail| mail.to == email).count()
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn only_team_and_sellers_see_it_before(db: PgPool) {
    let s = setup(db).await;
    let helper = fixtures::user(&s.db, "Helfer").await;
    fixtures::role(&s.db, s.event, helper, "coorganizer").await;
    for visibility in ["public", "logged-in", "approved"] {
        exec!(
            &s.db,
            "UPDATE events SET held_back = true, publish_at = NULL, access_code = 'geheim',
               visibility = $1::event_visibility",
            visibility
        );
        assert_eq!(s.seen_by(None).await, [false; 4], "{visibility}");
        assert_eq!(
            s.seen_by(Some(s.stranger)).await,
            [false; 4],
            "{visibility}"
        );
        assert!(s.seen_by(Some(helper)).await[1..].iter().all(|seen| *seen));
        assert_eq!(s.join(s.stranger).await.status, StatusCode::BAD_REQUEST);

        s.time_passes().await;
        assert!(s.seen_by(Some(s.stranger)).await[2], "{visibility}");
        assert_eq!(s.seen_by(None).await[0], visibility == "public");
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_time_is_set_moved_and_taken_back(db: PgPool) {
    let s = setup(db).await;
    let stored = async || -> (bool, bool) {
        sqlx::query_as("SELECT held_back, publish_at IS NOT NULL FROM events")
            .fetch_one(&s.db)
            .await
            .unwrap()
    };
    for hours in [2.0, 5.0] {
        s.publication(true, Some(now_ms() + hours * HOUR))
            .await
            .ok();
        assert_eq!(stored().await, (true, true));
    }
    s.publication(true, None).await.ok();
    assert_eq!(stored().await, (true, false));

    // Gone by, after the start, or a time without holding it back
    for (held, at) in [(true, -1.0), (true, 25.0), (false, 2.0)] {
        let reply = s.publication(held, Some(now_ms() + at * HOUR)).await;
        assert_eq!(reply.status, StatusCode::BAD_REQUEST);
    }
    let stranger = fixtures::session(&s.db, s.stranger).await;
    let reply = s
        .app
        .mutation(
            "events.setPublication",
            json!({ "eventId": s.event, "heldBack": false }),
            Some(&stranger),
        )
        .await;
    assert_eq!(reply.status, StatusCode::FORBIDDEN);

    s.publication(false, None).await.ok();
    assert_eq!(stored().await, (false, false));
    s.join(s.stranger).await.ok();
    // Others know it now
    let back = s.publication(true, None).await;
    assert_eq!(back.status, StatusCode::BAD_REQUEST);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_bazaar_waiting_for_its_approval_can_still_be_held_back(db: PgPool) {
    let s = setup(db).await;
    exec!(
        &s.db,
        "UPDATE events SET held_back = false, approval_status = 'pending'"
    );
    s.publication(true, Some(now_ms() + HOUR)).await.ok();
    // Approved before its time: stays closed until then
    exec!(&s.db, "UPDATE events SET approval_status = 'approved'");
    assert_eq!(s.seen_by(None).await, [false; 4]);
    // Its time before the approval: stays closed too
    exec!(&s.db, "UPDATE events SET approval_status = 'pending'");
    s.time_passes().await;
    assert_eq!(s.seen_by(None).await, [false; 4]);
    exec!(&s.db, "UPDATE events SET approval_status = 'approved'");
    assert_eq!(s.seen_by(None).await, [true; 4]);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn invitations_go_out_once_with_publication_and_approval(db: PgPool) {
    let s = setup(db).await;
    exec!(&s.db, "UPDATE events SET approval_status = 'pending'");
    s.invite_list("anna@test.example").await;
    s.run_due().await;
    assert_eq!(s.mails("anna@test.example"), 0);
    s.time_passes().await;
    s.run_due().await;
    assert_eq!(s.mails("anna@test.example"), 0);
    exec!(&s.db, "UPDATE events SET approval_status = 'approved'");
    for _ in 0..3 {
        s.run_due().await;
    }
    assert_eq!(s.mails("anna@test.example"), 1);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn publishing_now_sends_what_waited_for_it(db: PgPool) {
    let s = setup(db).await;
    s.invite_list("anna@test.example").await;
    s.run_queued().await;
    assert_eq!(s.mails("anna@test.example"), 0);
    s.publication(false, None).await.ok();
    s.run_queued().await;
    assert_eq!(s.mails("anna@test.example"), 1);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn single_invitations_of_sellers_wait_those_of_helpers_do_not(db: PgPool) {
    let s = setup(db).await;
    for (email, helper) in [("anna@test.example", false), ("bea@test.example", true)] {
        let reply = s
            .call(
                "eventInvitations.send",
                json!({ "email": email, "helper": helper }),
            )
            .await
            .ok();
        assert_eq!(reply.body["value"]["waits"], json!(!helper));
    }
    s.run_due().await;
    assert_eq!(s.mails("anna@test.example"), 0);
    assert_eq!(s.mails("bea@test.example"), 1);

    // Among the open invitations, not on the list of regulars: she was never here before
    let query = async |name: &str| {
        s.app
            .query(name, json!({ "eventId": s.event }), Some(&s.organizer))
            .await
            .ok()
            .body["value"]
            .clone()
    };
    assert_eq!(
        query("invitationLists.get").await["entries"],
        json!([]),
        "no regular"
    );
    let open = query("eventInvitations.listOpen").await;
    let waits = |email: &str| {
        let found = open
            .as_array()
            .unwrap()
            .iter()
            .find(|i| i["email"] == email);
        found.unwrap()["waits"].clone()
    };
    assert_eq!(waits("anna@test.example"), json!(true));
    assert_eq!(waits("bea@test.example"), json!(false));

    s.publication(false, None).await.ok();
    s.run_due().await;
    s.run_due().await;
    assert_eq!(s.mails("anna@test.example"), 1);
    let sent = s.app.sent.lock().unwrap();
    let mail = sent.iter().find(|m| m.to == "anna@test.example").unwrap();
    assert!(!mail.html.contains("wieder"), "{}", mail.html);
    assert!(mail.html.contains("/invite/"), "{}", mail.html);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_waiting_single_invitation_can_be_taken_back(db: PgPool) {
    let s = setup(db).await;
    let args = json!({ "email": "anna@test.example", "helper": false });
    // Written twice, still one mail
    for _ in 0..2 {
        s.call("eventInvitations.send", args.clone()).await.ok();
    }
    let open: Vec<Uuid> =
        sqlx::query_scalar("SELECT id FROM event_invitations WHERE closed_at IS NULL")
            .fetch_all(&s.db)
            .await
            .unwrap();
    assert_eq!(open.len(), 1);
    s.call(
        "eventInvitations.revoke",
        json!({ "invitationId": open[0] }),
    )
    .await
    .ok();
    s.publication(false, None).await.ok();
    s.run_due().await;
    assert_eq!(s.mails("anna@test.example"), 0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn creating_and_moving_a_bazaar_keep_the_time_before_its_start(db: PgPool) {
    let s = setup(db).await;
    let args = |publish_in: f64| {
        json!({
            "title": "Frühling", "description": "", "location": "Halle",
            "startDate": now_ms() + 48.0 * HOUR, "endDate": now_ms() + 50.0 * HOUR,
            "contactInfo": "orga@test.example", "categories": [], "services": [],
            "visibility": "logged-in", "commission": 10,
            "heldBack": true, "publishAt": now_ms() + publish_in * HOUR,
        })
    };
    let create = async |publish_in: f64| {
        s.app
            .mutation("events.createEvent", args(publish_in), Some(&s.organizer))
            .await
    };
    assert_eq!(create(49.0).await.status, StatusCode::BAD_REQUEST);
    let id: Uuid = create(24.0).await.ok().body["value"]
        .as_str()
        .unwrap()
        .parse()
        .unwrap();
    let mut edit = crate::events::edit_args(&s.app, &s.organizer, id).await;
    edit["startDate"] = json!(now_ms() + 12.0 * HOUR);
    let moved = s
        .app
        .mutation("events.editEvent", edit.clone(), Some(&s.organizer))
        .await;
    assert_eq!(moved.status, StatusCode::BAD_REQUEST);
    edit["startDate"] = json!(now_ms() + 30.0 * HOUR);
    s.app
        .mutation("events.editEvent", edit, Some(&s.organizer))
        .await
        .ok();

    // Open pages hear of it when its time comes
    let at = Utc::now() + Duration::hours(24);
    let mut conn = s.db.acquire().await.unwrap();
    let crossing = events_crossing_time_boundaries(
        &mut conn,
        at - Duration::minutes(5),
        at + Duration::minutes(5),
    )
    .await
    .unwrap();
    assert!(crossing.contains(&id));
}
