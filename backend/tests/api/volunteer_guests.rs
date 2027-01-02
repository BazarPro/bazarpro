//! Signing up for the volunteer plan without an account, and messages to single shifts.

use crate::common;

use axum::http::StatusCode;
use common::fixtures::{self, EventSpec};
use common::{Reply, TestApp};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

const HOUR: i64 = 3_600_000;

struct Plan {
    app: TestApp,
    db: PgPool,
    event: Uuid,
    organizer: String,
    link: String,
}

fn task(title: &str, starts_in: i64, capacity: i32, external: bool) -> Value {
    let starts = chrono::Utc::now().timestamp_millis() + starts_in * HOUR;
    json!({ "title": title, "starts": starts, "ends": starts + HOUR, "capacity": capacity,
            "supplies": false, "variants": {}, "instructions": format!("Notiz {title}"),
            "permissions": ["sale"], "external": external })
}

impl Plan {
    /// A bazaar with these tasks and the open link of its plan
    async fn new(db: PgPool, tasks: &[Value]) -> Self {
        let app = TestApp::new(db.clone());
        let organizer = fixtures::user(&db, "Orga").await;
        let event = fixtures::event(&db, EventSpec::new("Basar", organizer)).await;
        exec!(
            &db,
            "UPDATE events SET features = '{\"volunteerPlan\": true}' WHERE id = $1",
            event
        );
        let mut plan = Self {
            organizer: fixtures::session(&db, organizer).await,
            app,
            db,
            event,
            link: String::new(),
        };
        plan.change(&plan.organizer, json!({ "type": "add", "tasks": tasks }))
            .await
            .ok();
        plan.set_open(true).await;
        plan.link = plan.get("getLink", json!({ "eventId": event })).await["token"]
            .as_str()
            .unwrap()
            .to_owned();
        plan
    }
    async fn change(&self, session: &str, action: Value) -> Reply {
        let args = json!({ "eventId": self.event, "action": action });
        self.app
            .mutation("volunteers.change", args, Some(session))
            .await
    }
    async fn set_open(&self, open: bool) {
        let args = json!({ "eventId": self.event, "open": open });
        self.run("setLink", args, Some(&self.organizer)).await.ok();
    }
    async fn run(&self, name: &str, args: Value, session: Option<&str>) -> Reply {
        self.app
            .mutation(&format!("volunteerGuests.{name}"), args, session)
            .await
    }
    async fn get(&self, name: &str, args: Value) -> Value {
        let name = format!("volunteerGuests.{name}");
        let reply = self.app.query(&name, args, Some(&self.organizer)).await;
        reply.ok().body["value"].clone()
    }
    async fn plan(&self, session: &str) -> Value {
        let args = json!({ "eventId": self.event, "roster": true });
        let reply = self.app.query("volunteers.plan", args, Some(session)).await;
        reply.ok().body["value"].clone()
    }
    async fn task_id(&self, title: &str) -> Value {
        let plan = self.plan(&self.organizer).await;
        let tasks = plan["tasks"].as_array().unwrap();
        tasks.iter().find(|t| t["title"] == title).unwrap()["id"].clone()
    }
    async fn seller(&self, name: &str) -> (Uuid, String) {
        let user = fixtures::user(&self.db, name).await;
        fixtures::role(&self.db, self.event, user, "seller").await;
        fixtures::event_seller(
            &self.db,
            self.event,
            user,
            user.as_u128() as i32 & 0xffff,
            false,
        )
        .await;
        (user, fixtures::session(&self.db, user).await)
    }
    async fn sign_up(&self, name: &str, email: &str, wishes: Value) -> Reply {
        let args = json!({ "token": self.link, "name": name, "email": email, "wishes": wishes });
        self.run("signUp", args, None).await
    }
    /// The personal link from the last mail to this address
    async fn mailed(&self, email: &str) -> String {
        let path: String = scalar!(
            &self.db,
            "SELECT payload->'link'->>'path' FROM jobs
             WHERE kind = 'mail.notification' AND payload->>'to' = $1
             ORDER BY created_at DESC, id DESC LIMIT 1",
            email
        );
        let token = path.strip_prefix("/volunteer/confirm#").unwrap();
        token.to_owned()
    }
    /// Signs up for tasks and confirms them, returns the personal token
    async fn helps(&self, name: &str, email: &str, titles: &[&str]) -> String {
        let mut wishes = Vec::new();
        for title in titles {
            wishes.push(json!({ "task": self.task_id(title).await }));
        }
        self.sign_up(name, email, json!(wishes)).await.ok();
        let token = self.mailed(email).await;
        let reply = self
            .run("confirm", json!({ "token": token }), None)
            .await
            .ok();
        assert_eq!(reply.body["value"]["joined"], titles.len());
        token
    }
    async fn count(&self, sql: &'static str) -> i64 {
        scalar!(&self.db, sql)
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_link_shows_released_tasks_and_free_places_but_no_names(db: PgPool) {
    let p = Plan::new(
        db,
        &[
            task("Kasse", 30, 2, true),
            task("Intern", 30, 2, false),
            task("Vorbei", -3, 2, true),
        ],
    )
    .await;
    let kasse = p.task_id("Kasse").await;
    p.change(
        &p.organizer,
        json!({ "type": "join", "id": kasse, "guest": "Erna Geheim" }),
    )
    .await
    .ok();

    let args = json!({ "token": p.link });
    let reply = p
        .app
        .query("volunteerGuests.getByLink", args, None)
        .await
        .ok();
    let shown = &reply.body["value"];
    assert_eq!(shown["event"]["title"], "Basar");
    assert_eq!(shown["open"], true);
    let tasks = shown["tasks"].as_array().unwrap();
    assert_eq!(tasks.len(), 1);
    assert_eq!(tasks[0]["title"], "Kasse");
    assert_eq!(tasks[0]["free"], 1);
    let text = shown.to_string();
    for secret in ["Erna", "Notiz", "sale", "Intern", "taken"] {
        assert!(!text.contains(secret), "{secret} in {text}");
    }

    // Closed: nothing to see and no way in; who guesses a token gets nothing
    p.set_open(false).await;
    let closed = p.get("getByLink", json!({ "token": p.link })).await;
    assert_eq!(
        (&closed["open"], &closed["tasks"]),
        (&json!(false), &json!([]))
    );
    let refused = p
        .sign_up("Eva", "eva@example.org", json!([{ "task": kasse }]))
        .await;
    assert_eq!(refused.body["code"], "volunteers.linkClosed");
    assert_eq!(
        p.get("getByLink", json!({ "token": "x" })).await,
        Value::Null
    );
    // The same link works again
    p.set_open(true).await;
    let link = p.get("getLink", json!({ "eventId": p.event })).await;
    assert_eq!(link, json!({ "token": p.link, "open": true, "live": true }));

    // Only the organizer has the link
    let (_, seller) = p.seller("Anna").await;
    for (name, args) in [
        ("getLink", json!({ "eventId": p.event })),
        ("setLink", json!({ "eventId": p.event, "open": false })),
    ] {
        let name = format!("volunteerGuests.{name}");
        let reply = if name.ends_with("getLink") {
            p.app.query(&name, args, Some(&seller)).await
        } else {
            p.app.mutation(&name, args, Some(&seller)).await
        };
        assert_eq!(reply.body["code"], "auth.forbidden");
    }
    // Blocked bazaars and those that are over show nothing
    exec!(
        &p.db,
        "UPDATE events SET start_date = now() - interval '2 days', end_date = now() - interval '1 day'"
    );
    let args = json!({ "token": format!(" {}", p.link) });
    assert_eq!(p.get("getByLink", args).await, Value::Null);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_guest_confirms_by_mail_gets_no_rights_and_withdraws(db: PgPool) {
    let p = Plan::new(
        db,
        &[task("Kasse", 30, 2, true), task("Abbau", 40, 1, true)],
    )
    .await;
    let (kasse, abbau) = (p.task_id("Kasse").await, p.task_id("Abbau").await);
    let wishes = json!([{ "task": abbau }, { "task": kasse }]);
    p.sign_up(" Eva Extern ", " Eva@Example.org", wishes)
        .await
        .ok();
    // No place is taken before the address is proven
    assert_eq!(p.plan(&p.organizer).await["entries"], json!([]));
    let mail: Value = scalar!(
        &p.db,
        "SELECT payload FROM jobs WHERE kind = 'mail.notification'"
    );
    assert_eq!(mail["to"], "eva@example.org");
    assert_eq!(
        mail["subject"],
        "Bitte bestätige: Du hilfst bei „Basar“ mit"
    );
    assert_eq!(mail["details"][0]["label"], "Kasse");
    // The address may be a stranger's: what was typed as a name is not sent to them
    assert!(!mail.to_string().contains("Extern"));
    // Only the hash of the link is stored
    let token = p.mailed("eva@example.org").await;
    let stored: Vec<u8> = scalar!(&p.db, "SELECT token_hash FROM volunteer_guests");
    assert_ne!(stored, token.as_bytes());

    let args = json!({ "token": token });
    let before = p.get("getMine", args.clone()).await;
    assert_eq!(before["wishes"][0]["possible"], true);
    assert_eq!(before["entries"], json!([]));
    let confirmed = p.run("confirm", args.clone(), None).await.ok();
    assert_eq!(
        confirmed.body["value"],
        json!({ "joined": 2, "missed": [] })
    );
    // A second click changes nothing
    let again = p.run("confirm", args.clone(), None).await.ok();
    assert_eq!(again.body["value"], json!({ "joined": 0, "missed": [] }));

    // The team sees them in the plan, with the address
    let plan = p.plan(&p.organizer).await;
    let entries = plan["entries"].as_array().unwrap();
    assert_eq!(entries.len(), 2);
    for entry in entries {
        assert_eq!(entry["guest"], "Eva Extern");
        assert_eq!(entry["guestEmail"], "eva@example.org");
        assert_eq!(entry["userId"], Value::Null);
        assert_eq!(entry["released"], false);
    }
    // The shift gives the right to use the cash desk: not to a guest, also not released
    let desk = entries.iter().find(|entry| entry["taskId"] == json!(kasse));
    let entry = desk.unwrap()["id"].clone();
    let release = json!({ "type": "release", "id": entry, "released": true });
    let release = p.change(&p.organizer, release).await;
    assert_eq!(release.body["code"], "volunteers.invalid");
    // Also not when somebody has an account with this address, and no lower fees either
    let account = fixtures::user(&p.db, "Eva").await;
    exec!(
        &p.db,
        "UPDATE users SET email = 'eva@example.org' WHERE id = $1",
        account
    );
    exec!(
        &p.db,
        "UPDATE volunteer_tasks SET starts = 0 WHERE id = $1::uuid",
        kasse.as_str().unwrap()
    );
    let attend = json!({ "type": "attend", "id": entry, "attended": true });
    p.change(&p.organizer, attend).await.ok();
    assert_eq!(
        p.count("SELECT count(*) FROM event_roles WHERE role <> 'organizer'")
            .await,
        0
    );
    assert_eq!(p.count("SELECT count(*) FROM event_sellers").await, 0);
    assert_eq!(p.count("SELECT count(*) FROM volunteer_bonuses").await, 0);

    // The notes are for who helps. Withdrawing works while the sign-up is closed, but not
    // once the team noted that they were there
    p.set_open(false).await;
    let mine = p.get("getMine", args.clone()).await;
    assert_eq!(mine["link"], Value::Null);
    assert_eq!(mine["entries"][0]["instructions"], "Notiz Kasse");
    for (own, code) in [(0, Some("volunteers.conflict")), (1, None)] {
        let entry = mine["entries"].as_array().unwrap()[own].clone();
        assert_eq!(entry["attended"] == true, own == 0);
        let args = json!({ "token": token, "entryId": entry["id"] });
        let reply = p.run("withdraw", args, None).await;
        match code {
            Some(code) => assert_eq!(reply.body["code"], code),
            None => assert_eq!(reply.ok().status, StatusCode::OK),
        }
    }
    let left = p.plan(&p.organizer).await["entries"].clone();
    assert_eq!(left.as_array().unwrap().len(), 1);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn nobody_reaches_the_sign_up_of_another_address(db: PgPool) {
    let p = Plan::new(db, &[task("Kasse", 30, 5, true)]).await;
    p.helps("Eva", "eva@example.org", &["Kasse"]).await;
    let other = p.helps("Udo", "udo@example.org", &["Kasse"]).await;
    let mine = p.get("getMine", json!({ "token": other })).await;
    assert_eq!(mine["entries"].as_array().unwrap().len(), 1);
    assert!(!mine.to_string().contains("eva"));
    let evas: Uuid = scalar!(
        &p.db,
        "SELECT id FROM volunteer_entries WHERE guest = 'Eva'"
    );
    let args = json!({ "token": other, "entryId": evas });
    let reply = p.run("withdraw", args, None).await;
    assert_eq!(reply.body["code"], "volunteers.conflict");
    // The same address again: no second place in the task, both links show what there is
    let task = p.task_id("Kasse").await;
    p.sign_up("Eva", "eva@example.org", json!([{ "task": task }]))
        .await
        .ok();
    let token = p.mailed("eva@example.org").await;
    let again = p.run("confirm", json!({ "token": token }), None).await.ok();
    assert_eq!(
        again.body["value"],
        json!({ "joined": 0, "missed": ["Kasse"] })
    );
    let mine = p.get("getMine", json!({ "token": token })).await;
    assert_eq!(mine["entries"].as_array().unwrap().len(), 1);
    // Another person of the same name is somebody else
    p.helps("Eva", "eva2@example.org", &["Kasse"]).await;
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn places_hold_for_sellers_team_and_guests_at_the_same_time(db: PgPool) {
    let mut cake = task("Kuchen", 30, 10, true);
    cake["supplies"] = json!(true);
    cake["permissions"] = json!([]);
    cake["variants"] = json!({ "Apfel": 2, "Birne": 9 });
    let p = Plan::new(db, &[task("Kasse", 30, 3, true), cake]).await;
    let (kasse, cake) = (p.task_id("Kasse").await, p.task_id("Kuchen").await);
    let both = json!([{ "task": kasse }, { "task": cake, "variant": "Apfel" }]);
    let mut tokens = Vec::new();
    let mut sellers = Vec::new();
    for i in 0..4 {
        let email = format!("gast{i}@example.org");
        p.sign_up("Gast", &email, both.clone()).await.ok();
        tokens.push(p.mailed(&email).await);
        sellers.push(p.seller(&format!("Seller{i}")).await.1);
    }
    let confirms = futures::future::join_all(
        tokens
            .iter()
            .map(|token| p.run("confirm", json!({ "token": token }), None)),
    );
    let join = |session: &str, action: Value| {
        let (session, p) = (session.to_owned(), &p);
        async move { p.change(&session, action).await }
    };
    let joins = futures::future::join_all(
        sellers
            .iter()
            .map(|s| join(s, json!({ "type": "join", "id": cake, "variant": "Apfel" }))),
    );
    let shifts = futures::future::join_all(
        sellers
            .iter()
            .map(|s| join(s, json!({ "type": "join", "id": kasse }))),
    );
    let by_hand = futures::future::join_all((0..4).map(|i| {
        let name = format!("Hand {i}");
        join(
            &p.organizer,
            json!({ "type": "join", "id": kasse, "guest": name }),
        )
    }));
    let (confirms, ..) = tokio::join!(confirms, joins, shifts, by_hand);
    for reply in confirms {
        assert_eq!(reply.status, StatusCode::OK, "{:?}", reply.body);
    }
    let plan = p.plan(&p.organizer).await;
    let taken = |title: &str| {
        let tasks = plan["tasks"].as_array().unwrap();
        tasks.iter().find(|t| t["title"] == title).unwrap()["taken"].clone()
    };
    assert_eq!(taken("Kasse"), 3);
    assert_eq!(taken("Kuchen"), 2);
    // The form says so before a mail goes out
    let late = json!([{ "task": cake, "variant": "Apfel" }]);
    let late = p.sign_up("Spät", "spaet@example.org", late).await;
    assert_eq!(late.body["code"], "volunteers.guestTaken");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_task_can_be_kept_from_the_sellers(db: PgPool) {
    let mut hidden = task("Nur Team", 30, 3, false);
    hidden["sellers"] = json!(false);
    let p = Plan::new(db, &[task("Kasse", 40, 3, false), hidden]).await;
    let (anna, session) = p.seller("Anna").await;
    // Existing tasks: for the sellers, not for others
    let titles = |plan: &Value| -> Vec<String> {
        let tasks = plan["tasks"].as_array().unwrap();
        tasks
            .iter()
            .map(|t| t["title"].as_str().unwrap().to_owned())
            .collect()
    };
    assert_eq!(titles(&p.plan(&session).await), ["Kasse"]);
    assert_eq!(titles(&p.plan(&p.organizer).await), ["Nur Team", "Kasse"]);
    let id = p.task_id("Nur Team").await;
    let reply = p
        .change(&session, json!({ "type": "join", "id": id }))
        .await;
    assert_eq!(reply.body["code"], "volunteers.conflict");
    // Not released for guests either
    let reply = p
        .sign_up("Eva", "eva@example.org", json!([{ "task": id }]))
        .await;
    assert_eq!(reply.body["code"], "volunteers.guestTaken");
    // Put down by the team, the seller sees it and can still withdraw
    let join = json!({ "type": "join", "id": id, "seller": anna });
    p.change(&p.organizer, join).await.ok();
    assert_eq!(titles(&p.plan(&session).await), ["Nur Team", "Kasse"]);

    // Opened for several at once; an app from before does not close them when it edits one
    let ids = json!([id, p.task_id("Kasse").await]);
    let open = json!({ "type": "external", "ids": ids, "external": true });
    assert_eq!(
        p.change(&session, open.clone()).await.body["code"],
        "auth.forbidden"
    );
    p.change(&p.organizer, open).await.ok();
    let mut edit = p.plan(&p.organizer).await["tasks"][0].clone();
    for key in ["sellers", "external", "id", "taken", "counts"] {
        edit.as_object_mut().unwrap().remove(key);
    }
    edit["capacity"] = json!(5);
    let edit = json!({ "type": "edit", "id": id, "task": edit });
    p.change(&p.organizer, edit).await.ok();
    let edited = &p.plan(&p.organizer).await["tasks"][0];
    assert_eq!(
        (&edited["capacity"], &edited["sellers"], &edited["external"]),
        (&json!(5), &json!(false), &json!(true))
    );
    // Tasks of another bazaar are refused
    let foreign = json!({ "type": "external", "ids": [Uuid::new_v4()], "external": true });
    let foreign = p.change(&p.organizer, foreign).await;
    assert_eq!(foreign.body["code"], "volunteers.invalid");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn mails_to_strangers_are_limited(db: PgPool) {
    let p = Plan::new(db, &[task("Kasse", 30, 9, true)]).await;
    let wish = json!([{ "task": p.task_id("Kasse").await }]);
    for _ in 0..5 {
        p.sign_up("Eva", "eva@example.org", wish.clone()).await.ok();
    }
    let sixth = p.sign_up("Eva", "EVA@example.org", wish.clone()).await;
    assert_eq!(sixth.status, StatusCode::TOO_MANY_REQUESTS);
    exec!(
        &p.db,
        "INSERT INTO volunteer_guests (event_id, name, email, locale, token_hash, wishes)
         SELECT $1, 'X', n || '@example.org', 'de', n::text::bytea, '[]' FROM generate_series(1, 195) n",
        p.event
    );
    let more = p.sign_up("Udo", "udo@example.org", wish.clone()).await;
    assert_eq!(more.body["code"], "volunteers.guestLimit");
    for (name, email, code) in [
        ("", "udo@example.org", "guest.name"),
        ("Udo", "udo", "guest.email"),
    ] {
        let reply = p.sign_up(name, email, wish.clone()).await;
        assert_eq!(reply.body["code"], code);
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn addresses_go_after_the_bazaar_and_with_the_account(db: PgPool) {
    let p = Plan::new(db, &[task("Kasse", 30, 9, true)]).await;
    p.helps("Eva", "eva@example.org", &["Kasse"]).await;
    let wish = json!([{ "task": p.task_id("Kasse").await }]);
    p.sign_up("Udo", "udo@example.org", wish).await.ok();
    let addresses = "SELECT count(*) FROM volunteer_guests";
    let clean_up = || p.app.mutation("retention.cleanUpOldData", json!({}), None);
    // Internal: run as the job does
    let run = async || {
        bazarpro_backend::rpc::call(&p.app.state, None, "retention.cleanUpOldData", json!({}))
            .await
            .unwrap()
    };
    assert_eq!(clean_up().await.status, StatusCode::NOT_FOUND);
    run().await;
    assert_eq!(p.count(addresses).await, 2);
    // Never confirmed: gone after two days, who helps stays
    exec!(
        &p.db,
        "UPDATE volunteer_guests SET created_at = now() - interval '3 days'"
    );
    run().await;
    assert_eq!(p.count(addresses).await, 1);
    // An account with the address of a helper is deleted: what they promised without it goes
    p.helps("Ida", "ida@test.example", &["Kasse"]).await;
    let ida = fixtures::user(&p.db, "Ida").await;
    exec!(
        &p.db,
        "UPDATE users SET email = 'ida@test.example', status = 'deleted',
           deletion_requested_at = now() - interval '31 days' WHERE id = $1",
        ida
    );
    let name = "users.anonymizeDueAccounts";
    bazarpro_backend::rpc::call(&p.app.state, None, name, json!({}))
        .await
        .unwrap();
    assert_eq!(p.count(addresses).await, 1);
    let helpers = "SELECT count(*) FROM volunteer_entries";
    assert_eq!(p.count(helpers).await, 1);
    // After the bazaar the address goes, the name stays in the plan for a while
    exec!(
        &p.db,
        "UPDATE events SET start_date = now() - interval '92 days', end_date = now() - interval '91 days'"
    );
    run().await;
    assert_eq!(p.count(addresses).await, 0);
    assert_eq!(
        p.count("SELECT count(*) FROM volunteer_entries WHERE guest = 'Eva' AND guest_id IS NULL")
            .await,
        1
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn guests_are_reminded_with_everything_due(db: PgPool) {
    let p = Plan::new(
        db,
        &[task("Kasse", 30, 9, true), task("Abbau", 40, 9, true)],
    )
    .await;
    p.helps("Eva", "eva@example.org", &["Kasse", "Abbau"]).await;
    p.helps("Udo", "udo@example.org", &["Kasse"]).await;
    let soon = chrono::Utc::now().timestamp_millis() + HOUR / 2;
    exec!(
        &p.db,
        "UPDATE volunteer_tasks SET ends = $1 + ends - starts, starts = $1",
        soon
    );
    exec!(&p.db, "DELETE FROM jobs");
    let args = json!({ "eventId": p.event });
    let sent =
        bazarpro_backend::rpc::call(&p.app.state, None, "reminders.sendShiftReminders", args)
            .await
            .unwrap();
    assert_eq!(sent, 2);
    let mail: Value = scalar!(
        &p.db,
        "SELECT payload FROM jobs WHERE payload->>'to' = 'eva@example.org'"
    );
    assert_eq!(mail["details"].as_array().unwrap().len(), 3);
    assert_eq!(mail["link"], Value::Null);
    assert!(
        mail.to_string()
            .contains("Sag bis zum Beginn über den Link")
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_message_reaches_the_chosen_shifts_and_the_cash_desk_team_once(db: PgPool) {
    let p = Plan::new(
        db,
        &[
            task("Früh", 30, 9, true),
            task("Spät", 32, 9, true),
            task("Abbau", 40, 9, true),
        ],
    )
    .await;
    let (early, late) = (p.task_id("Früh").await, p.task_id("Spät").await);
    let (anna, _) = p.seller("Anna").await;
    let (ben, _) = p.seller("Ben").await;
    let (cara, _) = p.seller("Cara").await;
    let join = |task: &Value, who: Value| {
        let mut action = json!({ "type": "join", "id": task });
        action
            .as_object_mut()
            .unwrap()
            .extend(who.as_object().unwrap().clone());
        p.change(&p.organizer, action)
    };
    // Anna does both shifts, and Hans, whom the team wrote down, too
    for task in [&early, &late] {
        join(task, json!({ "seller": anna })).await.ok();
        join(task, json!({ "guest": "Hans" })).await.ok();
    }
    let abbau = p.task_id("Abbau").await;
    join(&abbau, json!({ "seller": cara })).await.ok();
    let eva = p.helps("Eva", "eva@example.org", &["Früh", "Spät"]).await;
    // Ben was appointed for the cash desk, Dora for the intake
    let dora = fixtures::user(&p.db, "Dora").await;
    for (user, rights) in [(ben, "{sale}"), (dora, "{intake}")] {
        fixtures::role(&p.db, p.event, user, "coorganizer").await;
        exec!(
            &p.db,
            "UPDATE event_roles SET permissions = $2::text[] WHERE user_id = $1 AND role = 'coorganizer'",
            user,
            rights
        );
    }
    exec!(&p.db, "DELETE FROM jobs");

    let preview = async |chosen: Value| -> Value {
        let args = json!({ "eventId": p.event, "audience": "helpers", "chosen": chosen });
        let name = "broadcasts.getBroadcastPreview";
        let reply = p.app.query(name, args, Some(&p.organizer)).await.ok();
        let value = &reply.body["value"];
        json!([value["recipients"], value["withoutAddress"]])
    };
    // Anna and Eva once each; Hans promised two shifts and has no address
    let both = json!({ "tasks": [early, late] });
    assert_eq!(preview(both.clone()).await, json!([2, 2]));
    assert_eq!(preview(json!({ "tasks": [early] })).await, json!([2, 1]));
    // The shifts bring the right to sell: Anna and Cara were put down by the organizer
    assert_eq!(
        preview(json!({ "checkoutTeam": true })).await,
        json!([3, 0])
    );
    let all = json!({ "tasks": [early, late], "checkoutTeam": true });
    assert_eq!(preview(all.clone()).await, json!([4, 2]));
    assert_eq!(preview(json!({})).await, json!([0, 0]));

    let send = |chosen: Value, session: &str| {
        let args = json!({ "eventId": p.event, "audience": "helpers", "chosen": chosen,
            "subject": "Neuer Treffpunkt", "body": "Wir treffen uns am Hintereingang.",
            "important": false });
        let (app, session) = (&p.app, session.to_owned());
        async move {
            app.mutation("broadcasts.sendSellerBroadcast", args, Some(&session))
                .await
        }
    };
    // Looked up anew at sending: Cara's right is gone, Ben is excluded
    exec!(
        &p.db,
        "UPDATE event_roles SET shift_permissions = '{}' WHERE user_id = $1",
        cara
    );
    exec!(
        &p.db,
        "INSERT INTO event_exclusions (event_id, user_id) VALUES ($1, $2)",
        p.event,
        ben
    );
    let as_dora = fixtures::session(&p.db, dora).await;
    let refused = send(all.clone(), &as_dora).await;
    assert_eq!(refused.body["code"], "auth.forbidden");
    assert_eq!(send(all, &p.organizer).await.ok().body["value"], 2);
    let mails: Vec<(String, Value)> = sqlx::query_as(
        "SELECT payload->>'to', payload FROM jobs WHERE kind = 'mail.notification' ORDER BY run_at",
    )
    .fetch_all(&p.db)
    .await
    .unwrap();
    let to: Vec<&str> = mails.iter().map(|(to, _)| to.as_str()).collect();
    assert_eq!(to, ["anna@test.example", "eva@example.org"]);
    assert_eq!(mails[1].1["link"], Value::Null);
    // Anna finds it in the app too, the log of the team names the shifts
    let markers = "SELECT count(*) FROM unread_notices WHERE area = 'messages'";
    assert_eq!(p.count(markers).await, 1);
    let name = "broadcasts.listEventBroadcasts";
    let log = p
        .app
        .query(name, json!({ "eventId": p.event }), Some(&p.organizer))
        .await;
    let sent = &log.body["value"][0];
    assert_eq!(sent["recipientCount"], 2);
    assert_eq!(sent["tasks"], json!(["Früh", "Spät"]));
    assert_eq!(sent["checkoutTeam"], true);

    // Eva withdraws from one shift, then from both
    for (rest, expected) in [(1, json!([2, 2])), (0, json!([1, 2]))] {
        let mine = p.get("getMine", json!({ "token": eva })).await;
        let args = json!({ "token": eva, "entryId": mine["entries"][0]["id"] });
        p.run("withdraw", args, None).await.ok();
        assert_eq!(preview(both.clone()).await, expected, "{rest} left");
    }
    // An account with the address of a guest is one person
    p.helps("Anna", "anna@test.example", &["Abbau"]).await;
    let abbau = json!({ "tasks": [early, abbau] });
    assert_eq!(preview(abbau).await, json!([2, 1]));

    // Shifts of other bazaars are refused, and the limits per day are the same for all
    let foreign = send(json!({ "tasks": [Uuid::new_v4()] }), &p.organizer).await;
    assert_eq!(foreign.body["code"], "broadcast.taskGone");
    let nobody = send(json!({}), &p.organizer).await;
    assert_eq!(nobody.body["code"], "broadcast.noRecipients");
    for _ in 0..4 {
        send(both.clone(), &p.organizer).await.ok();
    }
    let sixth = send(both, &p.organizer).await;
    assert_eq!(sixth.status, StatusCode::TOO_MANY_REQUESTS);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn one_client_cannot_use_up_the_day_and_a_hidden_bazaar_sends_nothing(db: PgPool) {
    use axum::body::Body;
    use axum::http::{Request, header};
    let p = Plan::new(db, &[task("Kasse", 30, 900, true)]).await;
    let wish = json!([{ "task": p.task_id("Kasse").await }]);
    let mut refused = 0;
    for n in 0..12 {
        let args = json!({ "token": p.link, "name": "X", "email": format!("n{n}@example.org"),
                           "wishes": wish });
        let request = Request::post("/api/mutation/volunteerGuests.signUp")
            .header(header::CONTENT_TYPE, "application/json")
            .header("x-forwarded-for", "203.0.113.7")
            .body(Body::from(args.to_string()))
            .unwrap();
        let status = p.app.request(request).await.status;
        refused += i32::from(status == StatusCode::TOO_MANY_REQUESTS);
    }
    assert_eq!(refused, 2);
    p.sign_up("Eva", "eva@example.org", wish.clone()).await.ok();

    // The export of an account with this address has the promise
    let user = fixtures::user(&p.db, "Eva").await;
    exec!(
        &p.db,
        "UPDATE users SET email = 'eva@example.org' WHERE id = $1",
        user
    );
    let session = fixtures::session(&p.db, user).await;
    let export = p
        .app
        .query("users.getExportData", json!({}), Some(&session));
    let shift = export.await.ok().body["value"]["volunteerShifts"][0].clone();
    assert_eq!(
        (&shift["task"], &shift["confirmed"]),
        (&json!("Kasse"), &json!(false))
    );

    let event = json!({ "eventId": p.event });
    assert_eq!(p.get("getLink", event.clone()).await["live"], true);
    exec!(
        &p.db,
        "UPDATE events SET held_back = true WHERE id = $1",
        p.event
    );
    let reply = p.sign_up("Udo", "udo@example.org", wish).await;
    assert_eq!(reply.body["code"], "volunteers.linkGone");
    assert_eq!(p.get("getLink", event).await["live"], false);
}
