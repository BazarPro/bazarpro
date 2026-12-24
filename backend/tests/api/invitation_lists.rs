//! The list of regular sellers: importing it, planning the mails, and what the invited get.

use crate::common;

use axum::http::StatusCode;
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
    organizer_id: Uuid,
    organizer: String,
}

fn now_ms() -> f64 {
    chrono::Utc::now().timestamp_millis() as f64
}

async fn setup(db: PgPool) -> Setup {
    let organizer = fixtures::user(&db, "Orga").await;
    let mut spec = EventSpec::new("Herbstbasar", organizer);
    // Only labels with the seller number need the numbers of a list
    spec.features = json!({ "labelMark": "sellerNumber", "feeGroups": [
        { "id": "team", "label": "Mitglieder", "commission": 5, "assignment": "manual" }
    ]});
    Setup {
        app: TestApp::new(db.clone()),
        event: fixtures::event(&db, spec).await,
        organizer: fixtures::session(&db, organizer).await,
        organizer_id: organizer,
        db,
    }
}

impl Setup {
    async fn call(&self, name: &str, mut args: Value) -> Reply {
        args["eventId"] = json!(self.event);
        self.app.mutation(name, args, Some(&self.organizer)).await
    }

    async fn import(&self, people: Value) -> Value {
        self.call(
            "invitationLists.importPeople",
            json!({ "people": people, "createWithoutEmail": true }),
        )
        .await
        .ok()
        .body["value"]
            .clone()
    }

    async fn list(&self) -> Value {
        self.app
            .query(
                "invitationLists.get",
                json!({ "eventId": self.event }),
                Some(&self.organizer),
            )
            .await
            .ok()
            .body["value"]
            .clone()
    }

    /// Runs the minutely job and all mails it queued, without waiting for their gaps.
    async fn send_due(&self) {
        exec!(
            &self.db,
            "INSERT INTO jobs (kind, payload) VALUES ('invitationLists.sendDue', '{}')"
        );
        self.app.run_jobs().await;
        exec!(&self.db, "UPDATE jobs SET run_at = now()");
        self.app.run_jobs().await;
    }

    async fn send_now(&self) {
        self.call("invitationLists.plan", json!({ "sendAt": now_ms() }))
            .await
            .ok();
        self.send_due().await;
    }

    /// The links in the mails to an address, oldest first.
    fn tokens(&self, email: &str) -> Vec<String> {
        let sent = self.app.sent.lock().unwrap();
        sent.iter()
            .filter(|mail| mail.to == email)
            .filter_map(|mail| {
                let rest = &mail.html[mail.html.find("/invite/")? + 8..];
                Some(rest[..rest.find('"')?].to_owned())
            })
            .collect()
    }

    async fn join(&self, user: Uuid, token: Option<&str>) -> Reply {
        let mut args = json!({ "eventId": self.event });
        if let Some(token) = token {
            args["invitation"] = json!(token);
        }
        let session = fixtures::session(&self.db, user).await;
        self.app
            .mutation("eventSeller.joinEvent", args, Some(&session))
            .await
    }

    async fn seller(&self, event: Uuid, user: Uuid) -> (Option<i32>, Option<String>) {
        sqlx::query_as(
            "SELECT number, fee_group_id FROM event_sellers WHERE event_id = $1 AND user_id = $2",
        )
        .bind(event)
        .bind(user)
        .fetch_one(&self.db)
        .await
        .unwrap()
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn importing_sends_nothing_and_reports_every_row(db: PgPool) {
    let s = setup(db).await;
    let taken = fixtures::user(&s.db, "Schon Da").await;
    s.join(taken, None).await.ok(); // Number 1
    s.send_due().await;
    s.app.sent.lock().unwrap().clear();
    let added = s
        .import(json!([
            { "firstName": "Anna", "email": " Anna@Test.Example ", "number": 17 },
            { "firstName": "Bea", "email": "bea@test.example", "number": 17 },
            { "firstName": "Cem", "email": "cem@test.example", "number": 1 },
            { "firstName": "Anna", "email": "anna@test.example", "number": 18 },
            { "email": "schon.da@test.example" },
            { "firstName": "Ohne", "lastName": "Mail", "number": 40 },
            { "firstName": "Nur Vorname" },
        ]))
        .await;
    assert_eq!(
        added,
        json!({ "invited": 3, "withoutAccount": 1, "known": 2, "excluded": 0,
                "withoutEmail": 1, "renumbered": 2 })
    );
    s.send_due().await;
    assert!(s.app.sent.lock().unwrap().is_empty());
    let list = s.list().await;
    assert_eq!(list["entries"].as_array().unwrap().len(), 3);
    assert_eq!(list["entries"][0]["email"], json!("anna@test.example"));
    assert_eq!(list["entries"][0]["status"], json!("waiting"));

    // The same file again changes nothing, and new sellers get numbers above the list
    let again = s
        .import(json!([{ "email": "anna@test.example", "number": 17 }]))
        .await;
    assert_eq!(again["known"], json!(1));
    let new = fixtures::user(&s.db, "Neu").await;
    s.join(new, None).await.ok();
    assert_eq!(s.seller(s.event, new).await.0, Some(41));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn planned_invitations_go_out_once_and_keep_number_and_group(db: PgPool) {
    let s = setup(db).await;
    s.import(json!([
        { "firstName": "Anna", "email": "anna@test.example", "number": 17, "feeGroupId": "team" },
        { "firstName": "Bea", "email": "bea@test.example", "number": 18, "feeGroupId": "gone" },
    ]))
    .await;
    // Registration opens for everyone only later
    s.call(
        "events.setRegistrationStart",
        json!({ "startsAt": now_ms() + 5.0 * HOUR }),
    )
    .await
    .ok();
    s.call("invitationLists.plan", json!({ "sendAt": now_ms() + HOUR }))
        .await
        .ok();
    s.send_due().await;
    assert!(s.tokens("anna@test.example").is_empty(), "sent too early");

    exec!(&s.db, "UPDATE event_invitations SET send_at = now()");
    s.send_due().await;
    s.send_due().await;
    let tokens = s.tokens("anna@test.example");
    assert_eq!(tokens.len(), 1);
    {
        let sent = s.app.sent.lock().unwrap();
        let mail = sent
            .iter()
            .find(|mail| mail.to == "anna@test.example")
            .unwrap();
        assert!(mail.html.contains("Hallo Anna"), "{}", mail.html);
        assert!(mail.html.contains("Verkäufernummer 17"), "{}", mail.html);
        assert!(
            mail.html.contains("Für alle anderen öffnet"),
            "{}",
            mail.html
        );
    }

    let view = s
        .app
        .query(
            "eventInvitations.getByToken",
            json!({ "token": tokens[0] }),
            None,
        )
        .await
        .ok();
    assert_eq!(view.body["value"]["sellerNumber"], json!(17));
    assert_eq!(view.body["value"]["feeGroup"], json!("Mitglieder"));

    let anna = fixtures::user(&s.db, "Anna").await;
    s.join(anna, Some(&tokens[0])).await.ok();
    assert_eq!(
        s.seller(s.event, anna).await,
        (Some(17), Some("team".to_owned()))
    );
    let list = s.list().await;
    assert_eq!(list["entries"][0]["status"], json!("joined"));
    assert_eq!(list["entries"][1]["status"], json!("invited"));

    // Everyone else waits
    let stranger = fixtures::user(&s.db, "Fremd").await;
    assert_ne!(s.join(stranger, None).await.status, StatusCode::OK);
}

/// Universal labels carry the sorting mark: numbers of a list would mean nothing there.
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn numbers_are_left_out_where_labels_do_not_show_them(db: PgPool) {
    let s = setup(db).await;
    let set_mark = async |mark: &str| {
        exec!(
            &s.db,
            "UPDATE events SET features = features || jsonb_build_object('labelMark', $1::text)",
            mark
        );
    };
    set_mark("universal").await;
    let added = s
        .import(json!([
            { "firstName": "Anna", "email": "anna@test.example", "number": 17 },
            { "firstName": "Bea", "email": "bea@test.example", "number": 17 },
            { "firstName": "Ohne", "lastName": "Mail", "number": 40 },
        ]))
        .await;
    assert_eq!(added["renumbered"], json!(0));
    let stored: Vec<Option<i32>> =
        sqlx::query_scalar("SELECT seller_number FROM event_invitations")
            .fetch_all(&s.db)
            .await
            .unwrap();
    assert_eq!(stored, [None, None]);
    s.send_now().await;
    let token = s.tokens("anna@test.example")[0].clone();
    {
        let sent = s.app.sent.lock().unwrap();
        assert!(sent.iter().all(|mail| !mail.html.contains("ummer")));
    }
    // The next free ones: the seller without an account has 1
    let anna = fixtures::user(&s.db, "Anna").await;
    s.join(anna, Some(&token)).await.ok();
    assert_eq!(s.seller(s.event, anna).await.0, Some(2));
    assert!(s.list().await["entries"][0].get("sellerNumber").is_none());

    // Imported for labels with numbers, then switched: nothing is promised any more
    set_mark("sellerNumber").await;
    s.import(json!([{ "email": "cem@test.example", "number": 90 }]))
        .await;
    set_mark("none").await;
    s.send_now().await;
    let token = s.tokens("cem@test.example")[0].clone();
    let view = s
        .app
        .query(
            "eventInvitations.getByToken",
            json!({ "token": token }),
            None,
        )
        .await
        .ok();
    assert!(view.body["value"].get("sellerNumber").is_none());
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn joining_without_the_link_keeps_the_number_too(db: PgPool) {
    let s = setup(db).await;
    s.import(json!([{ "email": "anna@test.example", "number": 17 }]))
        .await;
    let anna = fixtures::user(&s.db, "Anna").await;
    s.join(anna, None).await.ok();
    assert_eq!(s.seller(s.event, anna).await.0, Some(17));
    assert_eq!(s.list().await["entries"][0]["status"], json!("joined"));
    // No invitation for someone who is in already
    s.send_now().await;
    assert!(s.tokens("anna@test.example").is_empty());
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn invitations_wait_for_the_approval(db: PgPool) {
    let s = setup(db).await;
    exec!(&s.db, "UPDATE events SET approval_status = 'pending'");
    s.import(json!([{ "email": "anna@test.example" }])).await;
    s.send_now().await;
    assert!(s.tokens("anna@test.example").is_empty());
    assert_eq!(s.list().await["canSend"], json!(false));
    exec!(&s.db, "UPDATE events SET approval_status = 'approved'");
    s.send_due().await;
    assert_eq!(s.tokens("anna@test.example").len(), 1);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_reminder_goes_once_to_who_has_not_answered(db: PgPool) {
    let s = setup(db).await;
    s.import(json!([{ "email": "anna@test.example" }, { "email": "bea@test.example" }]))
        .await;
    s.send_now().await;
    let bea = s.tokens("bea@test.example")[0].clone();
    s.app
        .mutation("eventInvitations.decline", json!({ "token": bea }), None)
        .await
        .ok();
    let early = s.call("invitationLists.remind", json!({})).await;
    assert_eq!(early.status, StatusCode::BAD_REQUEST);

    exec!(
        &s.db,
        "UPDATE event_invitations SET sent_at = now() - interval '4 days'"
    );
    assert_eq!(s.list().await["remindable"], json!(1));
    s.call("invitationLists.remind", json!({})).await.ok();
    s.send_due().await;
    let anna = s.tokens("anna@test.example");
    assert_eq!(anna.len(), 2);
    assert_eq!(s.tokens("bea@test.example").len(), 1);
    let twice = s.call("invitationLists.remind", json!({})).await;
    assert_eq!(twice.status, StatusCode::BAD_REQUEST);

    // Both links work, and whoever declined may change their mind
    for token in [&anna[0], &anna[1], &bea] {
        let view = s
            .app
            .query(
                "eventInvitations.getByToken",
                json!({ "token": token }),
                None,
            )
            .await;
        assert!(view.body["value"].is_object(), "{}", view.body);
    }
    let user = fixtures::user(&s.db, "Bea").await;
    s.join(user, Some(&bea)).await.ok();
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn removed_people_are_not_invited(db: PgPool) {
    let s = setup(db).await;
    s.import(json!([{ "email": "anna@test.example" }])).await;
    let id = s.list().await["entries"][0]["_id"].clone();
    s.call("invitationLists.remove", json!({ "invitationIds": [id] }))
        .await
        .ok();
    s.send_now().await;
    assert!(s.tokens("anna@test.example").is_empty());
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn helpers_and_strangers_may_not_use_the_list(db: PgPool) {
    let s = setup(db).await;
    let helper = fixtures::user(&s.db, "Helfer").await;
    fixtures::role(&s.db, s.event, helper, "coorganizer").await;
    let session = fixtures::session(&s.db, helper).await;
    let get = s
        .app
        .query(
            "invitationLists.get",
            json!({ "eventId": s.event }),
            Some(&session),
        )
        .await;
    assert_eq!(get.status, StatusCode::FORBIDDEN);

    // Nor take people from a bazaar of somebody else
    let own = fixtures::event(&s.db, EventSpec::new("Eigener", helper)).await;
    let take = s
        .app
        .mutation(
            "invitationLists.addFromEvent",
            json!({ "eventId": own, "fromEventId": s.event, "onlyActive": false }),
            Some(&session),
        )
        .await;
    assert_eq!(take.status, StatusCode::FORBIDDEN);
    let source = s
        .app
        .query(
            "invitationLists.getSource",
            json!({ "eventId": s.event }),
            Some(&session),
        )
        .await
        .ok();
    assert_eq!(source.body["value"], Value::Null);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_start_for_everyone_stays_before_the_deadline_for_items(db: PgPool) {
    let s = setup(db).await;
    // The bazaar starts in 24 hours, items are announced until then
    let late = s
        .call(
            "events.setRegistrationStart",
            json!({ "startsAt": now_ms() + 25.0 * HOUR }),
        )
        .await;
    assert_eq!(late.status, StatusCode::BAD_REQUEST);
    s.call(
        "events.setRegistrationStart",
        json!({ "startsAt": now_ms() + 5.0 * HOUR }),
    )
    .await
    .ok();
    let user = fixtures::user(&s.db, "Neu").await;
    assert_eq!(s.join(user, None).await.status, StatusCode::BAD_REQUEST);
    s.call("events.setRegistrationStart", json!({ "startsAt": null }))
        .await
        .ok();
    s.join(user, None).await.ok();
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn people_added_later_go_out_with_the_planned_ones(db: PgPool) {
    let s = setup(db).await;
    s.import(json!([{ "email": "anna@test.example" }])).await;
    s.call("invitationLists.plan", json!({ "sendAt": now_ms() + HOUR }))
        .await
        .ok();
    s.import(json!([{ "email": "bea@test.example" }])).await;
    let list = s.list().await;
    assert_eq!(list["entries"][0]["sendAt"], list["entries"][1]["sendAt"]);
    assert!(list["entries"][1]["sendAt"].is_number());
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_new_bazaar_takes_team_and_sellers_along(db: PgPool) {
    let s = setup(db).await;
    let anna = fixtures::user(&s.db, "Anna").await;
    let bea = fixtures::user(&s.db, "Bea").await;
    let helper = fixtures::user(&s.db, "Helfer").await;
    for user in [anna, bea, helper] {
        s.join(user, None).await.ok();
    }
    fixtures::role(&s.db, s.event, helper, "coorganizer").await;
    exec!(
        &s.db,
        "UPDATE event_roles SET permissions = '{sale}' WHERE user_id = $1 AND role = 'coorganizer'",
        helper
    );
    exec!(
        &s.db,
        "INSERT INTO event_exclusions (event_id, user_id) VALUES ($1, $2)",
        s.event,
        bea
    );
    exec!(
        &s.db,
        "UPDATE events SET start_date = now() - interval '9 days', end_date = now() - interval '8 days'"
    );
    let source = s
        .app
        .query(
            "invitationLists.getSource",
            json!({ "eventId": s.event }),
            Some(&s.organizer),
        )
        .await
        .ok();
    assert_eq!(
        source.body["value"],
        json!({ "sellers": 1, "active": 0, "withoutEmail": 0, "helpers": 1 })
    );

    let created = s
        .app
        .mutation(
            "events.createEvent",
            json!({
                "title": "Frühjahrsbasar", "description": "D", "location": "Halle",
                "startDate": now_ms() + 24.0 * HOUR, "endDate": now_ms() + 30.0 * HOUR,
                "contactInfo": "orga@test.de", "categories": [], "services": [],
                "visibility": "public", "commission": 10,
                "features": { "labelMark": "sellerNumber" },
                "takeOver": { "eventId": s.event, "team": true, "sellers": true },
            }),
            Some(&s.organizer),
        )
        .await
        .ok();
    let new: Uuid = created.body["value"].as_str().unwrap().parse().unwrap();
    assert_eq!(
        s.seller(new, helper).await.0,
        s.seller(s.event, helper).await.0
    );
    let permissions: Option<Vec<String>> = sqlx::query_scalar(
        "SELECT permissions FROM event_roles
         WHERE event_id = $1 AND user_id = $2 AND role = 'coorganizer'",
    )
    .bind(new)
    .bind(helper)
    .fetch_one(&s.db)
    .await
    .unwrap();
    assert_eq!(permissions, Some(vec!["sale".to_owned()]));
    let listed: Vec<(String, Option<i32>)> =
        sqlx::query_as("SELECT email, seller_number FROM event_invitations WHERE event_id = $1")
            .bind(new)
            .fetch_all(&s.db)
            .await
            .unwrap();
    assert_eq!(listed, [("anna@test.example".to_owned(), Some(1))]);
    assert_ne!(s.organizer_id, anna);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_list_is_limited(db: PgPool) {
    let s = setup(db).await;
    let people: Vec<Value> = (0..1001)
        .map(|n| json!({ "email": format!("p{n}@test.example") }))
        .collect();
    let args = |people: &[Value]| json!({ "people": people, "createWithoutEmail": false });
    let too_many = s.call("invitationLists.importPeople", args(&people)).await;
    assert_eq!(too_many.status, StatusCode::BAD_REQUEST);
    s.call("invitationLists.importPeople", args(&people[..1000]))
        .await
        .ok();
    let one_more = s
        .call("invitationLists.importPeople", args(&people[1000..]))
        .await;
    assert_eq!(one_more.status, StatusCode::BAD_REQUEST);
}

impl Setup {
    async fn remove_all(&self) {
        let list = self.list().await;
        let ids: Vec<Value> = list["entries"]
            .as_array()
            .unwrap()
            .iter()
            .map(|entry| entry["_id"].clone())
            .collect();
        self.call("invitationLists.remove", json!({ "invitationIds": ids }))
            .await
            .ok();
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn removed_and_added_again_nobody_gets_a_second_mail(db: PgPool) {
    let s = setup(db).await;
    let anna = json!([{ "firstName": "Anna", "email": "anna@test.example", "number": 17 }]);
    s.import(anna.clone()).await;
    s.send_now().await;
    let token = s.tokens("anna@test.example")[0].clone();
    let view = async || {
        s.app
            .query(
                "eventInvitations.getByToken",
                json!({ "token": token }),
                None,
            )
            .await
            .ok()
            .body["value"]
            .clone()
    };

    s.remove_all().await;
    assert_eq!(s.list().await["entries"], json!([]));
    assert_eq!(view().await, Value::Null);
    let kept: (Option<String>, Option<i32>) =
        sqlx::query_as("SELECT first_name, seller_number FROM event_invitations")
            .fetch_one(&s.db)
            .await
            .unwrap();
    assert_eq!(kept, (None, None), "only the address stays");

    let added = s.import(anna).await;
    assert_eq!(added["invited"], json!(1));
    assert_eq!(added["renumbered"], json!(0));
    s.send_now().await;
    assert_eq!(s.tokens("anna@test.example").len(), 1);
    let list = s.list().await;
    assert_eq!(list["entries"][0]["status"], json!("invited"));
    assert_eq!(list["entries"][0]["sellerNumber"], json!(17));
    assert_eq!(view().await["firstName"], json!("Anna"));
}

/// Neither taking people off the list nor deleting the bazaar makes room for more mails.
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn sent_mails_count_for_the_day_even_if_the_list_is_gone(db: PgPool) {
    let s = setup(db).await;
    let import = async |event: Uuid, from: usize, count: usize| {
        let people: Vec<Value> = (from..from + count)
            .map(|n| json!({ "email": format!("p{n}@test.example") }))
            .collect();
        s.app
            .mutation(
                "invitationLists.importPeople",
                json!({ "eventId": event, "people": people, "createWithoutEmail": false }),
                Some(&s.organizer),
            )
            .await
    };
    import(s.event, 0, 900).await.ok();
    // Not sent yet: taken off again they cost nothing
    s.remove_all().await;
    import(s.event, 0, 900).await.ok();
    s.send_now().await;
    s.remove_all().await;
    import(s.event, 1000, 1000).await.ok();
    s.send_now().await;
    exec!(&s.db, "DELETE FROM events WHERE id = $1", s.event);

    let next = fixtures::event(&s.db, EventSpec::new("Nächster", s.organizer_id)).await;
    assert_eq!(
        import(next, 3000, 101).await.status,
        StatusCode::TOO_MANY_REQUESTS
    );
    import(next, 3000, 100).await.ok();
    exec!(
        &s.db,
        "UPDATE invitation_mails SET sent_at = now() - interval '25 hours'"
    );
    import(next, 4000, 900).await.ok();
}

/// A corrected file is imported again: whoever has no address is known by name.
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn people_without_an_address_are_not_created_twice(db: PgPool) {
    let s = setup(db).await;
    let file = json!([
        { "firstName": "Franziska", "lastName": "Lang", "phone": "0731 555", "number": 1 },
        { "firstName": "Eva", "lastName": "Roth", "number": 5 },
        { "firstName": "Eva", "lastName": "Roth", "number": 7 },
        { "firstName": "Jan", "lastName": "Kurz", "phone": "0731 1" },
    ]);
    let first = s.import(file.clone()).await;
    assert_eq!(first["withoutAccount"], json!(4));
    let again = s.import(file).await;
    assert_eq!(
        (
            &again["withoutAccount"],
            &again["known"],
            &again["renumbered"]
        ),
        (&json!(0), &json!(4), &json!(0))
    );

    let other = s
        .import(json!([
            // Known: written differently, a new phone with the old number, no phone any more
            { "firstName": " franziska ", "lastName": "LANG", "phone": "+49 731/555" },
            { "firstName": "Jan", "lastName": "Kurz" },
            // A third one and a namesake with another phone are new
            { "firstName": "Eva", "lastName": "Roth", "number": 9 },
            { "firstName": "Eva", "lastName": "Roth", "number": 5 },
            { "firstName": "Eva", "lastName": "Roth", "number": 7 },
            { "firstName": "Jan", "lastName": "Kurz", "phone": "0731 2" },
        ]))
        .await;
    assert_eq!(
        (&other["withoutAccount"], &other["known"]),
        (&json!(2), &json!(4))
    );
    let numbers: Vec<i32> = sqlx::query_scalar(
        "SELECT number FROM event_sellers s JOIN users u ON u.id = s.user_id
         WHERE u.last_name = 'Roth' ORDER BY number",
    )
    .fetch_all(&s.db)
    .await
    .unwrap();
    assert_eq!(numbers, [5, 7, 9]);
}
