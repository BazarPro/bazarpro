//! Bookable time slots (#427) and the further dates of a bazaar (#422).

use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use bazarpro_backend::rpc;
use chrono::{DateTime, Duration, Utc};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

use crate::common::fixtures::{self, EventSpec};
use crate::common::{Reply, TestApp};
use crate::events::edit_args;

/// A public bazaar in two days with time slots, and its organizer.
struct Bazaar {
    app: TestApp,
    db: PgPool,
    event: Uuid,
    organizer: String,
}

impl Bazaar {
    async fn new(db: &PgPool) -> Self {
        let organizer = fixtures::user(db, "Orga").await;
        let event = fixtures::event(
            db,
            EventSpec {
                start_hours: 48,
                end_hours: 54,
                features: json!({ "timeSlots": true }),
                ..EventSpec::new("Kinderbasar", organizer)
            },
        )
        .await;
        Self {
            app: TestApp::new(db.clone()),
            db: db.clone(),
            event,
            organizer: fixtures::session(db, organizer).await,
        }
    }

    async fn seller(&self, name: &str, number: i32) -> (Uuid, String) {
        let user = fixtures::user(&self.db, name).await;
        fixtures::role(&self.db, self.event, user, "seller").await;
        fixtures::event_seller(&self.db, self.event, user, number, false).await;
        (user, fixtures::session(&self.db, user).await)
    }

    async fn helper(&self, name: &str, permissions: &[&str]) -> String {
        let user = fixtures::user(&self.db, name).await;
        fixtures::role(&self.db, self.event, user, "coorganizer").await;
        exec!(
            &self.db,
            "UPDATE event_roles SET permissions = $2 WHERE user_id = $1",
            user,
            permissions
        );
        fixtures::session(&self.db, user).await
    }

    /// Slots of 30 minutes, one after the other, the first one `hours` from now.
    async fn add(&self, purpose: &str, hours: i64, count: i64, capacity: i32) -> Vec<Value> {
        let first = Utc::now() + Duration::hours(hours);
        let slots: Vec<Value> = (0..count)
            .map(|index| {
                let start = first + Duration::minutes(30 * index);
                json!({ "start": ms(start), "end": ms(start + Duration::minutes(30)) })
            })
            .collect();
        self.organizer(
            "slots.add",
            json!({ "purpose": purpose, "slots": slots, "capacity": capacity }),
        )
        .await
        .ok();
        let all = self.overview().await;
        all.into_iter()
            .filter(|slot| slot["purpose"] == purpose)
            .collect()
    }

    async fn mutation(&self, name: &str, mut args: Value, session: Option<&str>) -> Reply {
        args["eventId"] = json!(self.event);
        self.app.mutation(name, args, session).await
    }

    async fn organizer(&self, name: &str, args: Value) -> Reply {
        self.mutation(name, args, Some(&self.organizer)).await
    }

    async fn query(&self, name: &str, mut args: Value, session: Option<&str>) -> Reply {
        args["eventId"] = json!(self.event);
        self.app.query(name, args, session).await
    }

    async fn overview(&self) -> Vec<Value> {
        let reply = self
            .query("slots.overview", json!({}), Some(&self.organizer))
            .await
            .ok();
        reply.body["value"].as_array().unwrap().clone()
    }

    async fn page(&self, session: Option<&str>) -> Value {
        self.query("slots.forEvent", json!({}), session)
            .await
            .ok()
            .body["value"]
            .clone()
    }

    async fn reserve(&self, slot: &Value, email: &str, places: i32) -> Reply {
        let args = json!({
            "eventId": self.event, "slotId": slot["_id"], "name": "Familie Kurz", "email": email,
            "places": places, "locale": "de",
        });
        self.app.mutation("slots.reserve", args, None).await
    }

    /// Reserved and confirmed by the link in the mail; the mail with the code comes next.
    async fn confirmed(&self, slot: &Value, email: &str, places: i32) -> String {
        self.reserve(slot, email, places).await.ok();
        let mails = self.mails().await;
        let mail = mails.iter().rev().find(|(to, ..)| to == email).unwrap();
        let secret = token(&mail.2);
        self.confirm(&secret).await.ok();
        secret
    }

    async fn confirm(&self, token: &str) -> Reply {
        let args = json!({ "token": token });
        self.app.mutation("slots.confirm", args, None).await
    }

    /// The mails since the last call.
    async fn mails(&self) -> Vec<(String, String, String)> {
        self.app.run_jobs().await;
        // Mails after the first one of many wait for their turn
        exec!(
            &self.db,
            "UPDATE jobs SET run_at = now() WHERE run_at > now()"
        );
        self.app.run_jobs().await;
        self.app
            .sent
            .lock()
            .unwrap()
            .drain(..)
            .map(|mail| (mail.to, mail.subject, mail.text))
            .collect()
    }
}

fn ms(time: DateTime<Utc>) -> i64 {
    time.timestamp_millis()
}

fn code(reply: &Reply) -> &str {
    reply.body["code"].as_str().unwrap_or_default()
}

fn token(mail: &str) -> String {
    let start = mail.find("/slot#").expect("a link to the reservation") + "/slot#".len();
    mail[start..start + 43].to_owned()
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_seller_books_moves_and_cancels_the_dropoff(db: PgPool) {
    let bazaar = Bazaar::new(&db).await;
    let (_, anna) = bazaar.seller("Anna Müller", 7).await;
    let (_, ben) = bazaar.seller("Ben", 8).await;
    let slots = bazaar.add("dropoff", 24, 2, 1).await;
    let book = |slot: &Value| json!({ "slotId": slot["_id"] });

    bazaar
        .mutation("slots.book", book(&slots[0]), Some(&anna))
        .await
        .ok();
    let mails = bazaar.mails().await;
    assert_eq!(mails.len(), 1);
    assert_eq!(mails[0].0, "anna.müller@test.example");
    assert_eq!(mails[0].1, "Dein Zeitfenster (Abgabe): Kinderbasar");
    assert!(mails[0].2.contains("#zeitfenster"), "{}", mails[0].2);
    // Not to be read as losing the place as a seller
    assert!(!mails[0].2.contains("Platz"), "{}", mails[0].2);

    // Full for the next one, who sees that but not by whom
    let refused = bazaar
        .mutation("slots.book", book(&slots[0]), Some(&ben))
        .await;
    assert_eq!(code(&refused), "slots.full");
    let page = bazaar.page(Some(&ben)).await;
    assert_eq!(page["slots"][0]["free"], 0);
    assert_eq!(page["mine"], json!([]));
    assert!(!page.to_string().contains("Anna"));

    // Another slot instead: one booking, and the first place is free again
    bazaar
        .mutation("slots.book", book(&slots[1]), Some(&anna))
        .await
        .ok();
    // The mail says that the time before no longer holds, and nothing about losing a place
    let changed = bazaar.mails().await.remove(0);
    assert_eq!(changed.1, "Zeitfenster geändert (Abgabe): Kinderbasar");
    assert!(changed.2.contains("Bisher"), "{}", changed.2);
    let page = bazaar.page(Some(&anna)).await;
    assert_eq!(page["mine"].as_array().unwrap().len(), 1);
    assert_eq!(page["mine"][0]["slotId"], slots[1]["_id"]);
    assert_eq!(page["slots"][0]["free"], 1);
    bazaar
        .mutation("slots.book", book(&slots[0]), Some(&ben))
        .await
        .ok();

    // Nobody cancels for somebody else
    let booking = json!({ "bookingId": page["mine"][0]["_id"] });
    let refused = bazaar
        .mutation("slots.cancel", booking.clone(), Some(&ben))
        .await;
    assert_eq!(code(&refused), "slots.notCancellable");
    bazaar.mails().await;
    bazaar
        .mutation("slots.cancel", booking, Some(&anna))
        .await
        .ok();
    let mails = bazaar.mails().await;
    assert_eq!(mails.len(), 1);
    assert_eq!(mails[0].0, "anna.müller@test.example");
    assert_eq!(mails[0].1, "Zeitfenster abgesagt (Abgabe): Kinderbasar");
    let kept = "Du bleibst als Verkäufer angemeldet";
    assert!(mails[0].2.contains(kept), "{}", mails[0].2);
    let page = bazaar.page(Some(&anna)).await;
    assert_eq!(page["mine"], json!([]));
    assert_eq!(page["slots"][1]["free"], 1);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn parallel_bookings_never_exceed_the_places(db: PgPool) {
    let bazaar = Bazaar::new(&db).await;
    let slot = bazaar.add("pickup", 60, 1, 3).await.remove(0);
    let entry = bazaar.add("entry", 48, 1, 5).await.remove(0);
    let mut sessions = Vec::new();
    for number in 1..=12 {
        sessions.push(bazaar.seller(&format!("Seller {number}"), number).await.1);
    }
    let args = json!({ "slotId": slot["_id"] });
    let booked = futures::future::join_all(
        sessions
            .iter()
            .map(|session| bazaar.mutation("slots.book", args.clone(), Some(session))),
    );
    let emails: Vec<String> = (0..8).map(|n| format!("visitor{n}@test.example")).collect();
    let reserved =
        futures::future::join_all(emails.iter().map(|email| bazaar.reserve(&entry, email, 2)));
    let (booked, reserved) = futures::join!(booked, reserved);
    let ok = |replies: &[Reply]| {
        replies
            .iter()
            .filter(|reply| reply.status == StatusCode::OK)
            .count()
    };
    assert_eq!(ok(&booked), 3);
    assert!(
        booked
            .iter()
            .all(|r| r.status == StatusCode::OK || code(r) == "slots.full")
    );
    // Two persons each: two reservations fit into five places, a third one does not
    assert_eq!(ok(&reserved), 2);
    let taken: Vec<Value> = bazaar.overview().await;
    assert_eq!(taken[0]["taken"], 4);
    assert_eq!(taken[1]["taken"], 3);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_visitor_reserves_an_entry_and_cancels_by_the_link(db: PgPool) {
    let bazaar = Bazaar::new(&db).await;
    let slots = bazaar.add("entry", 48, 2, 4).await;
    let link = bazaar.query("slots.entry", json!({}), None).await.ok().body["value"].clone();
    assert_eq!(link["event"]["title"], "Kinderbasar");
    assert_eq!(link["slots"].as_array().unwrap().len(), 2);

    let reply = bazaar
        .reserve(&slots[0], " Kurz@Test.example ", 3)
        .await
        .ok();
    assert_eq!(
        reply.body["value"],
        Value::Null,
        "says nothing about the reservation"
    );
    let ask = bazaar.mails().await.remove(0);
    assert_eq!(ask.0, "kurz@test.example");
    assert_eq!(ask.1, "Bitte bestätigen: Dein Platz bei „Kinderbasar“");
    assert!(!ask.2.contains("Familie Kurz"), "{}", ask.2);
    let secret = token(&ask.2);
    let by_token = async |token: &str| {
        bazaar
            .app
            .query("slots.byToken", json!({ "token": token }), None)
            .await
            .ok()
            .body["value"]
            .clone()
    };
    let held = by_token(&secret).await;
    assert!(
        held["confirmBy"].is_number() && held["code"].is_null(),
        "{held}"
    );
    // The places are held, and the team sees for whom and how long
    let first_slot = bazaar.overview().await.remove(0);
    assert_eq!(
        (&first_slot["taken"], &first_slot["bookings"]),
        (&json!(3), &json!(0))
    );
    let listed = async || {
        let args = json!({ "slotId": slots[0]["_id"] });
        bazaar
            .query("slots.bookings", args, Some(&bazaar.organizer))
            .await
            .ok()
            .body["value"]
            .clone()
    };
    let unconfirmed = listed().await;
    assert_eq!(unconfirmed[0]["name"], "Familie Kurz");
    assert_eq!(unconfirmed[0]["confirmBy"], held["confirmBy"]);
    // Nobody is checked in with a place that is free again in a moment
    let here = json!({ "bookingId": unconfirmed[0]["_id"], "arrived": true });
    let refused = bazaar.organizer("slots.setArrived", here).await;
    assert_eq!(code(&refused), "slots.bookingGone");
    for _ in 0..2 {
        bazaar.confirm(&secret).await.ok();
    }
    let mut mails = bazaar.mails().await;
    assert_eq!(mails.len(), 1, "confirming twice sends one mail");
    let first = mails.remove(0);
    assert_eq!(first.1, "Dein Zeitfenster (Einlass): Kinderbasar");
    assert!(listed().await[0]["confirmBy"].is_null());
    let reservation = by_token(&secret).await;
    assert_eq!(reservation["places"], 3);
    assert_eq!(reservation["name"], "Familie Kurz");
    let shown = reservation["code"].as_str().unwrap();
    assert!(first.2.contains(shown), "{}", first.2);
    let stored: i64 = scalar!(
        &db,
        "SELECT count(*) FROM slot_bookings b WHERE b::text LIKE '%' || $1 || '%'",
        &secret
    );
    assert_eq!(stored, 0, "only the hash of the link is stored");

    // The same answer for the same address, but no second reservation. The mail repeats
    // the first one, and both links work
    let again = bazaar.reserve(&slots[1], "kurz@test.example", 1).await.ok();
    assert_eq!(again.body, reply.body);
    let second = bazaar.mails().await.remove(0);
    assert_eq!(second.1, "Deine Reservierung (Einlass): Kinderbasar");
    let other = token(&second.2);
    assert_ne!(other, secret);
    assert_eq!(by_token(&other).await, by_token(&secret).await);
    assert_eq!(bazaar.overview().await[1]["taken"], 0);

    let few = bazaar.reserve(&slots[0], "next@test.example", 2).await;
    assert_eq!(code(&few), "slots.tooFewPlaces");

    let cancel = async || {
        let args = json!({ "token": secret });
        bazaar.app.mutation("slots.cancelByToken", args, None).await
    };
    cancel().await.ok();
    let mails = bazaar.mails().await;
    assert_eq!(mails.len(), 1);
    assert_eq!(mails[0].1, "Zeitfenster abgesagt (Einlass): Kinderbasar");
    assert_eq!(by_token(&other).await, Value::Null);
    assert_eq!(code(&cancel().await), "slots.notCancellable");
    bazaar.reserve(&slots[0], "next@test.example", 4).await.ok();
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn reservations_are_checked_and_limited(db: PgPool) {
    let bazaar = Bazaar::new(&db).await;
    let entry = bazaar.add("entry", 48, 1, 500).await.remove(0);
    let dropoff = bazaar.add("dropoff", 24, 1, 500).await.remove(0);
    assert_eq!(
        code(&bazaar.reserve(&entry, "no address", 1).await),
        "guest.email"
    );
    assert_eq!(
        code(&bazaar.reserve(&entry, "a@test.example", 6).await),
        "slots.persons"
    );
    assert_eq!(
        code(&bazaar.reserve(&dropoff, "a@test.example", 1).await),
        "slots.gone"
    );
    // Five mails an hour to one address
    for _ in 0..5 {
        bazaar.reserve(&entry, "b@test.example", 1).await.ok();
    }
    let sixth = bazaar.reserve(&entry, "b@test.example", 1).await;
    assert_eq!(sixth.status, StatusCode::TOO_MANY_REQUESTS);

    // One client with many addresses
    let mut refused = 0;
    for n in 0..25 {
        let args = json!({
            "eventId": bazaar.event, "slotId": entry["_id"], "name": "X",
            "email": format!("many{n}@test.example"), "places": 1, "locale": "en",
        });
        let request = Request::post("/api/mutation/slots.reserve")
            .header(header::CONTENT_TYPE, "application/json")
            .header("x-forwarded-for", "203.0.113.7")
            .body(Body::from(args.to_string()))
            .unwrap();
        if bazaar.app.request(request).await.status == StatusCode::TOO_MANY_REQUESTS {
            refused += 1;
        }
    }
    assert_eq!(refused, 15);

    // Off, unpublished or over: nothing to book, nothing to see
    exec!(
        &db,
        "UPDATE events SET held_back = true WHERE id = $1",
        bazaar.event
    );
    assert_eq!(
        code(&bazaar.reserve(&entry, "c@test.example", 1).await),
        "slots.notOpen"
    );
    let link = bazaar.query("slots.entry", json!({}), None).await.ok();
    assert_eq!(link.body["value"], Value::Null);
    assert_eq!(bazaar.page(None).await["slots"], json!([]));
    exec!(
        &db,
        "UPDATE events SET held_back = false WHERE id = $1",
        bazaar.event
    );
    exec!(
        &db,
        "UPDATE time_slots SET starts = now() - interval '2 hours', ends = now() - interval '1 hour'"
    );
    assert_eq!(
        code(&bazaar.reserve(&entry, "c@test.example", 1).await),
        "slots.over"
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn places_nobody_confirms_are_free_again(db: PgPool) {
    let bazaar = Bazaar::new(&db).await;
    let slots = bazaar.add("entry", 48, 2, 4).await;
    let taken = async || {
        let all = bazaar.overview().await;
        all.iter()
            .map(|slot| slot["taken"].as_i64().unwrap())
            .collect::<Vec<_>>()
    };
    // Given back before it was confirmed: no mail, the address may be somebody else's
    bazaar.reserve(&slots[0], "z@test.example", 4).await.ok();
    let args = json!({ "token": token(&bazaar.mails().await.remove(0).2) });
    bazaar
        .app
        .mutation("slots.cancelByToken", args, None)
        .await
        .ok();
    assert_eq!(bazaar.mails().await.len(), 0);

    // The organizer frees a place held for an address as well
    bazaar.reserve(&slots[0], "y@test.example", 4).await.ok();
    bazaar.mails().await;
    let args = json!({ "slotId": slots[0]["_id"] });
    let held = bazaar
        .query("slots.bookings", args, Some(&bazaar.organizer))
        .await
        .ok()
        .body["value"][0]
        .clone();
    bazaar
        .organizer("slots.removeBooking", json!({ "bookingId": held["_id"] }))
        .await
        .ok();
    assert_eq!(bazaar.mails().await.len(), 0);
    assert_eq!(taken().await, [0, 0]);

    // Another choice before confirming replaces the first, and both links lead to it
    bazaar.reserve(&slots[0], "a@test.example", 4).await.ok();
    let secret = token(&bazaar.mails().await.remove(0).2);
    bazaar.reserve(&slots[1], "a@test.example", 2).await.ok();
    assert_eq!(taken().await, [0, 2]);

    // Nobody is written to about a slot they never confirmed
    bazaar.mails().await;
    bazaar
        .organizer("slots.remove", json!({ "slotId": slots[1]["_id"] }))
        .await
        .ok();
    assert_eq!(bazaar.mails().await.len(), 0);

    bazaar.reserve(&slots[0], "b@test.example", 4).await.ok();
    let late = token(&bazaar.mails().await.remove(0).2);
    assert_eq!(
        code(&bazaar.reserve(&slots[0], "c@test.example", 1).await),
        "slots.full"
    );
    exec!(&db, "UPDATE slot_bookings SET confirm_by = now()");
    for link in [&secret, &late] {
        assert_eq!(code(&bazaar.confirm(link).await), "slots.confirmLate");
    }
    // Free for the next one at once, on open pages after the cron
    bazaar.reserve(&slots[0], "c@test.example", 1).await.ok();
    assert_eq!(taken().await, [1]);
    exec!(&db, "UPDATE slot_bookings SET confirm_by = now()");
    rpc::call(&bazaar.app.state, None, "slots.sweep", json!({}))
        .await
        .unwrap();
    assert_eq!(taken().await, [0]);

    // They do not keep the slots switched on, and cannot be confirmed afterwards
    bazaar.mails().await;
    bazaar.reserve(&slots[0], "e@test.example", 1).await.ok();
    let open = token(&bazaar.mails().await.remove(0).2);
    for (on, code) in [(false, Some("slots.off")), (true, None)] {
        let mut args = edit_args(&bazaar.app, &bazaar.organizer, bazaar.event).await;
        args["features"] = json!({ "timeSlots": on });
        bazaar
            .app
            .mutation("events.editEvent", args, Some(&bazaar.organizer))
            .await
            .ok();
        assert_eq!(bazaar.confirm(&open).await.body["code"].as_str(), code);
    }
    exec!(&db, "DELETE FROM slot_bookings");

    // Not more than ten mails a day to one address, however slowly
    let mut refused = 0;
    for _ in 0..12 {
        exec!(
            &db,
            "DELETE FROM auth_rate_limits WHERE identifier LIKE 'slotMail:%'"
        );
        let reply = bazaar.reserve(&slots[0], "d@test.example", 1).await;
        refused += i32::from(reply.status == StatusCode::TOO_MANY_REQUESTS);
    }
    assert_eq!(refused, 2);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn helpers_see_and_check_what_they_have_rights_for(db: PgPool) {
    let bazaar = Bazaar::new(&db).await;
    let (anna_id, anna) = bazaar.seller("Anna", 7).await;
    let dropoff = bazaar.add("dropoff", 24, 1, 5).await.remove(0);
    let pickup = bazaar.add("pickup", 60, 1, 5).await.remove(0);
    let entry = bazaar.add("entry", 48, 1, 5).await.remove(0);
    for slot in [&dropoff, &pickup] {
        let args = json!({ "slotId": slot["_id"] });
        bazaar.mutation("slots.book", args, Some(&anna)).await.ok();
    }
    bazaar.confirmed(&entry, "kurz@test.example", 2).await;
    bazaar.mails().await;
    let intake = bazaar.helper("Ina", &["intake"]).await;

    let find = async |args: Value, session: &str| -> Vec<Value> {
        let reply = bazaar.query("slots.find", args, Some(session)).await.ok();
        reply.body["value"].as_array().unwrap().clone()
    };
    // By number, part of the name, scanned seller ID and code
    assert_eq!(
        find(json!({ "text": "7" }), &bazaar.organizer).await.len(),
        2
    );
    let found = find(json!({ "sellerId": anna_id }), &intake).await;
    assert_eq!(found.len(), 1, "the intake does not see the pickup");
    assert_eq!(found[0]["purpose"], "dropoff");
    assert_eq!(found[0]["sellerNumber"], 7);
    let family = find(json!({ "text": "kurz" }), &intake).await.remove(0);
    assert!(!family.to_string().contains("@"), "{family}");
    let entry_code: String = scalar!(&db, "SELECT code FROM slot_bookings WHERE code IS NOT NULL");
    let spaced = format!("{} {}", &entry_code[..3], entry_code[3..].to_lowercase());
    assert_eq!(
        find(json!({ "text": spaced }), &intake).await,
        std::slice::from_ref(&family)
    );
    assert_eq!(find(json!({ "text": "a" }), &intake).await.len(), 0);

    let arrive =
        |booking: &Value, arrived: bool| json!({ "bookingId": booking["_id"], "arrived": arrived });
    for booking in [&found[0], &family] {
        bazaar
            .mutation("slots.setArrived", arrive(booking, true), Some(&intake))
            .await
            .ok();
    }
    let overview = bazaar.overview().await;
    assert_eq!(
        (&overview[0]["arrived"], &overview[1]["arrived"]),
        (&json!(1), &json!(2))
    );
    let pickup_booking = find(json!({ "text": "7" }), &bazaar.organizer)
        .await
        .remove(1);
    let refused = bazaar
        .mutation(
            "slots.setArrived",
            arrive(&pickup_booking, true),
            Some(&intake),
        )
        .await;
    assert_eq!(code(&refused), "slots.bookingGone");
    let list = json!({ "slotId": pickup["_id"] });
    let hidden = bazaar
        .query("slots.bookings", list, Some(&intake))
        .await
        .ok();
    assert_eq!(hidden.body["value"], json!([]));

    // Who was there cannot move or cancel any more
    let mine = &bazaar.page(Some(&anna)).await["mine"];
    let own = mine
        .as_array()
        .unwrap()
        .iter()
        .find(|b| b["purpose"] == "dropoff")
        .unwrap();
    let cancel = json!({ "bookingId": own["_id"] });
    let refused = bazaar.mutation("slots.cancel", cancel, Some(&anna)).await;
    assert_eq!(code(&refused), "slots.notCancellable");

    // Neither sellers nor strangers nor visitors see bookings, and helpers change no slots
    let stranger = fixtures::user(&db, "Stranger").await;
    let stranger = fixtures::session(&db, stranger).await;
    for session in [Some(anna.as_str()), Some(stranger.as_str()), None] {
        for (name, args) in [
            ("slots.overview", json!({})),
            ("slots.bookings", json!({ "slotId": dropoff["_id"] })),
            ("slots.find", json!({ "text": "Anna" })),
        ] {
            let reply = bazaar.query(name, args, session).await;
            assert_ne!(reply.status, StatusCode::OK, "{name}");
        }
        let reply = bazaar
            .mutation("slots.setArrived", arrive(&family, false), session)
            .await;
        assert_ne!(reply.status, StatusCode::OK);
    }
    for (name, args) in [
        (
            "slots.add",
            json!({ "purpose": "entry", "slots": [], "capacity": 1 }),
        ),
        (
            "slots.edit",
            json!({ "slotId": entry["_id"], "start": 0, "end": 1, "capacity": 1 }),
        ),
        ("slots.remove", json!({ "slotId": entry["_id"] })),
        (
            "slots.addGuest",
            json!({ "slotId": entry["_id"], "name": "X" }),
        ),
        ("slots.removeBooking", json!({ "bookingId": family["_id"] })),
    ] {
        for session in [&intake, &anna] {
            let reply = bazaar.mutation(name, args.clone(), Some(session)).await;
            assert_eq!(reply.status, StatusCode::FORBIDDEN, "{name}");
        }
    }
    let stranger_books = bazaar
        .mutation(
            "slots.book",
            json!({ "slotId": dropoff["_id"] }),
            Some(&stranger),
        )
        .await;
    assert_eq!(code(&stranger_books), "slots.sellersOnly");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn slots_of_another_bazaar_are_refused(db: PgPool) {
    let bazaar = Bazaar::new(&db).await;
    let slot = bazaar.add("dropoff", 24, 1, 5).await.remove(0);
    let guest = json!({ "slotId": slot["_id"], "name": "Frau Alt" });
    bazaar.organizer("slots.addGuest", guest).await.ok();
    let booking: Uuid = scalar!(&db, "SELECT id FROM slot_bookings");

    let other = fixtures::user(&db, "Other").await;
    let features = json!({ "timeSlots": true });
    let spec = EventSpec {
        features,
        ..EventSpec::new("Anderer Basar", other)
    };
    let foreign = Bazaar {
        app: TestApp::new(db.clone()),
        db: db.clone(),
        event: fixtures::event(&db, spec).await,
        organizer: fixtures::session(&db, other).await,
    };
    let (_, seller) = foreign.seller("Sam", 1).await;
    let start = ms(Utc::now() + Duration::hours(5));
    for (name, args) in [
        (
            "slots.edit",
            json!({ "slotId": slot["_id"], "start": start, "end": start + 1000, "capacity": 9 }),
        ),
        ("slots.remove", json!({ "slotId": slot["_id"] })),
        (
            "slots.addGuest",
            json!({ "slotId": slot["_id"], "name": "X" }),
        ),
        ("slots.removeBooking", json!({ "bookingId": booking })),
        (
            "slots.setArrived",
            json!({ "bookingId": booking, "arrived": true }),
        ),
    ] {
        let reply = foreign.organizer(name, args).await;
        assert_eq!(reply.status, StatusCode::NOT_FOUND, "{name}");
    }
    let book = json!({ "slotId": slot["_id"] });
    let reply = foreign.mutation("slots.book", book, Some(&seller)).await;
    assert_eq!(code(&reply), "slots.gone");
    let list = json!({ "slotId": slot["_id"] });
    let reply = foreign
        .query("slots.bookings", list, Some(&foreign.organizer))
        .await;
    assert_eq!(reply.body["value"], json!([]));
    assert_eq!(bazaar.overview().await[0]["taken"], 1);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn changing_a_slot_tells_who_booked(db: PgPool) {
    let bazaar = Bazaar::new(&db).await;
    let (_, anna) = bazaar.seller("Anna", 7).await;
    let slots = bazaar.add("dropoff", 24, 2, 3).await;
    let entry = bazaar.add("entry", 48, 1, 5).await.remove(0);
    let book = json!({ "slotId": slots[0]["_id"] });
    bazaar.mutation("slots.book", book, Some(&anna)).await.ok();
    let guest = json!({ "slotId": slots[0]["_id"], "name": "Frau Alt" });
    bazaar.organizer("slots.addGuest", guest).await.ok();
    bazaar.confirmed(&entry, "kurz@test.example", 1).await;
    bazaar.mails().await;
    let first = bazaar.overview().await.remove(0);
    assert_eq!(
        (&first["bookings"], &first["unreachable"]),
        (&json!(2), &json!(1))
    );

    let edit = |slot: &Value, by_minutes: i64, capacity: i32| {
        let by = by_minutes * 60_000;
        json!({
            "slotId": slot["_id"], "capacity": capacity,
            "start": slot["start"].as_f64().unwrap() as i64 + by,
            "end": slot["end"].as_f64().unwrap() as i64 + by,
        })
    };
    let refused = bazaar.organizer("slots.edit", edit(&first, 0, 1)).await;
    assert_eq!(code(&refused), "slots.capacityTaken");
    let refused = bazaar.organizer("slots.edit", edit(&first, 10, 3)).await;
    assert_eq!(code(&refused), "slots.overlap");
    bazaar
        .organizer("slots.edit", edit(&first, 0, 2))
        .await
        .ok();
    assert_eq!(
        bazaar.mails().await.len(),
        0,
        "more or fewer places tell nobody"
    );
    bazaar
        .organizer("slots.edit", edit(&first, -30, 2))
        .await
        .ok();
    let mails = bazaar.mails().await;
    assert_eq!(mails.len(), 1, "somebody put down by name has no address");
    assert_eq!(mails[0].1, "Neue Uhrzeit (Abgabe): Kinderbasar");
    assert!(mails[0].2.contains("Bisher"), "{}", mails[0].2);

    // The visitor's new link works too
    bazaar
        .organizer("slots.edit", edit(&entry, 60, 5))
        .await
        .ok();
    let mail = bazaar.mails().await.remove(0);
    let args = json!({ "token": token(&mail.2) });
    let reservation = bazaar.app.query("slots.byToken", args, None).await.ok();
    assert_eq!(
        reservation.body["value"]["start"].as_f64().unwrap() as i64,
        entry["start"].as_f64().unwrap() as i64 + 3_600_000
    );

    let remove = |slot: &Value| json!({ "slotId": slot["_id"] });
    bazaar.organizer("slots.remove", remove(&entry)).await.ok();
    let mail = bazaar.mails().await.remove(0);
    assert_eq!(mail.1, "Zeitfenster abgesagt (Einlass): Kinderbasar");
    assert!(
        mail.2
            .contains(&format!("/public-events/{}/entry", bazaar.event))
    );

    // In use: the switch stays on until the booked slot is gone
    let mut args = edit_args(&bazaar.app, &bazaar.organizer, bazaar.event).await;
    args["features"] = json!({ "timeSlots": false });
    let off = |args: &Value| {
        bazaar
            .app
            .mutation("events.editEvent", args.clone(), Some(&bazaar.organizer))
    };
    assert_eq!(code(&off(&args).await), "slots.inUse");
    bazaar.organizer("slots.remove", remove(&first)).await.ok();
    assert_eq!(bazaar.mails().await.len(), 1);
    off(&args).await.ok();
    assert_eq!(bazaar.page(None).await["slots"], json!([]));
    let start = ms(Utc::now() + Duration::hours(5));
    let add = json!({ "purpose": "entry", "capacity": 1, "slots": [{ "start": start, "end": start + 1000 }] });
    assert_eq!(code(&bazaar.organizer("slots.add", add).await), "slots.off");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_moved_or_deleted_bazaar_tells_who_booked(db: PgPool) {
    let bazaar = Bazaar::new(&db).await;
    let slot = bazaar.add("entry", 48, 1, 5).await.remove(0);
    bazaar.confirmed(&slot, "kurz@test.example", 1).await;
    bazaar.mails().await;
    let mut args = edit_args(&bazaar.app, &bazaar.organizer, bazaar.event).await;
    let day = 24 * 3_600_000;
    for key in ["startDate", "endDate"] {
        args[key] = json!(args[key].as_f64().unwrap() as i64 + 7 * day);
    }
    bazaar
        .app
        .mutation("events.editEvent", args, Some(&bazaar.organizer))
        .await
        .ok();
    let moved = bazaar.overview().await.remove(0);
    let by = moved["start"].as_f64().unwrap() as i64 - slot["start"].as_f64().unwrap() as i64;
    // The same time of day, also across a change of the clocks
    assert!((by - 7 * day).abs() <= 3_600_000, "{by}");
    let mails = bazaar.mails().await;
    assert_eq!(mails[0].1, "Neue Uhrzeit (Einlass): Kinderbasar");

    let delete = json!({ "id": bazaar.event });
    bazaar
        .app
        .mutation("events.deleteEvent", delete, Some(&bazaar.organizer))
        .await
        .ok();
    let mails = bazaar.mails().await;
    assert_eq!(mails.len(), 1);
    assert_eq!(mails[0].1, "Abgesagt: Kinderbasar");
    let left: i64 = scalar!(&db, "SELECT count(*) FROM slot_bookings");
    assert_eq!(left, 0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn slots_are_checked(db: PgPool) {
    let bazaar = Bazaar::new(&db).await;
    let now = Utc::now();
    let add = async |slots: Vec<(i64, i64)>, capacity: i32| {
        let slots: Vec<Value> = slots
            .into_iter()
            .map(|(start, end)| {
                json!({ "start": ms(now + Duration::minutes(start)), "end": ms(now + Duration::minutes(end)) })
            })
            .collect();
        let args = json!({ "purpose": "entry", "slots": slots, "capacity": capacity });
        code(&bazaar.organizer("slots.add", args).await).to_owned()
    };
    assert_eq!(add(vec![(60, 60)], 1).await, "slots.endBeforeStart");
    assert_eq!(add(vec![(-60, -30)], 1).await, "slots.inPast");
    assert_eq!(add(vec![(60, 3000)], 1).await, "slots.tooLong");
    assert_eq!(add(vec![(60, 90)], 0).await, "slots.capacity");
    assert_eq!(add(vec![], 1).await, "slots.count");
    assert_eq!(add(vec![(60, 90), (89, 120)], 1).await, "slots.overlap");
    let many = (0..201).map(|n| (60 + n, 61 + n)).collect();
    assert_eq!(add(many, 1).await, "slots.count");
    assert_eq!(add(vec![(60, 90), (90, 120)], 1).await, "");
    assert_eq!(add(vec![(60, 90)], 1).await, "slots.overlap");
    // Another purpose may have the same time
    bazaar.add("dropoff", 1, 1, 1).await;
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn who_leaves_or_is_excluded_frees_the_place(db: PgPool) {
    let bazaar = Bazaar::new(&db).await;
    let (_, anna) = bazaar.seller("Anna", 7).await;
    let (ben_id, ben) = bazaar.seller("Ben", 8).await;
    let dropoff = bazaar.add("dropoff", 24, 1, 2).await.remove(0);
    let pickup = bazaar.add("pickup", 60, 1, 2).await.remove(0);
    for session in [&anna, &ben] {
        for slot in [&dropoff, &pickup] {
            let args = json!({ "slotId": slot["_id"] });
            bazaar
                .mutation("slots.book", args, Some(session))
                .await
                .ok();
        }
    }
    bazaar
        .mutation("events.leaveEvent", json!({}), Some(&anna))
        .await
        .ok();
    let taken = async || {
        let slots = bazaar.overview().await;
        (slots[0]["taken"].clone(), slots[1]["taken"].clone())
    };
    assert_eq!(taken().await, (json!(1), json!(1)));
    let exclude = json!({ "userId": ben_id });
    bazaar
        .organizer("eventExclusions.exclude", exclude)
        .await
        .ok();
    assert_eq!(taken().await, (json!(0), json!(1)));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn bookings_are_exported_and_deleted(db: PgPool) {
    let bazaar = Bazaar::new(&db).await;
    let (anna_id, anna) = bazaar.seller("Anna", 7).await;
    let dropoff = bazaar.add("dropoff", 24, 1, 5).await.remove(0);
    let entry = bazaar.add("entry", 48, 1, 5).await.remove(0);
    let book = json!({ "slotId": dropoff["_id"] });
    bazaar.mutation("slots.book", book, Some(&anna)).await.ok();
    // Without signing in, but with the address of the account
    bazaar.reserve(&entry, "anna@test.example", 2).await.ok();
    bazaar.reserve(&entry, "kurz@test.example", 1).await.ok();
    let export = bazaar
        .app
        .query("users.getExportData", json!({}), Some(&anna))
        .await
        .ok();
    let exported = export.body["value"]["timeSlots"]
        .as_array()
        .unwrap()
        .clone();
    assert_eq!(exported.len(), 2);
    assert_eq!(exported[0]["purpose"], "dropoff");
    assert_eq!(exported[1]["places"], 2);

    exec!(
        &db,
        "UPDATE users SET status = 'deleted', deletion_requested_at = now() - interval '31 days'
         WHERE id = $1",
        anna_id
    );
    let run = async |name: &str| {
        rpc::call(&bazaar.app.state, None, name, json!({}))
            .await
            .unwrap();
        let left: i64 = scalar!(&db, "SELECT count(*) FROM slot_bookings");
        left
    };
    assert_eq!(run("users.anonymizeDueAccounts").await, 1);

    // Kept while the bazaar or the slot is ahead
    assert_eq!(run("retention.cleanUpOldData").await, 1);
    exec!(
        &db,
        "UPDATE events SET start_date = now() - interval '2 days', end_date = now() - interval '1 day'"
    );
    assert_eq!(run("retention.cleanUpOldData").await, 1);
    exec!(
        &db,
        "UPDATE time_slots SET starts = now() - interval '2 hours', ends = now() - interval '1 hour'"
    );
    assert_eq!(run("retention.cleanUpOldData").await, 0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn further_dates_are_checked_sorted_and_kept(db: PgPool) {
    let bazaar = Bazaar::new(&db).await;
    let args = edit_args(&bazaar.app, &bazaar.organizer, bazaar.event).await;
    let before = bazaar
        .app
        .query("events.getEvent", json!({ "id": bazaar.event }), None)
        .await;
    let save = async |features: Value| {
        let mut args = args.clone();
        args["features"] = features;
        bazaar
            .app
            .mutation("events.editEvent", args, Some(&bazaar.organizer))
            .await
    };
    let hour = 3_600_000;
    let start = ms(Utc::now() + Duration::hours(20));
    let date = |label: &str, from: i64, to: i64| json!({ "label": label, "start": start + from * hour, "end": start + to * hour });
    let refused = save(json!({ "extraDates": [date("Kuchen", 2, 1)] })).await;
    assert_eq!(code(&refused), "event.extraDateEnd");
    let refused = save(json!({ "extraDates": [date(" ", 1, 2)] })).await;
    assert_eq!(code(&refused), "event.extraDateText");
    let many: Vec<Value> = (0..21).map(|n| date("Termin", n, n + 1)).collect();
    let refused = save(json!({ "extraDates": many })).await;
    assert_eq!(code(&refused), "event.extraDatesTooMany");

    // Also at the same time, for different tasks
    let mut cake = date("Kuchen abholen", 30, 31);
    cake["place"] = json!(" Foyer ");
    save(json!({ "extraDates": [cake, date("Zweiter Annahmetag", 0, 3), date("Aufbau", 0, 2)] }))
        .await
        .ok();
    let stored = async || {
        let event = bazaar
            .app
            .query("events.getEvent", json!({ "id": bazaar.event }), None)
            .await;
        event.body["value"].clone()
    };
    let event = stored().await;
    let dates = event["features"]["extraDates"].as_array().unwrap().clone();
    let labels: Vec<&str> = dates.iter().map(|d| d["label"].as_str().unwrap()).collect();
    assert_eq!(labels, ["Zweiter Annahmetag", "Aufbau", "Kuchen abholen"]);
    assert_eq!(dates[2]["place"], "Foyer");
    for key in ["startDate", "endDate", "sellerLogistics", "remindersSent"] {
        assert_eq!(event[key], before.body["value"][key], "{key}");
    }
    // An older app does not know them
    save(json!({ "questions": true })).await.ok();
    assert_eq!(stored().await["features"]["extraDates"], json!(dates));
    // With a kind it needs no name of its own
    let mut second = date("", 0, 3);
    second["kind"] = json!("dropoff");
    save(json!({ "extraDates": [second] })).await.ok();
    assert_eq!(
        stored().await["features"]["extraDates"][0]["kind"],
        "dropoff"
    );
    second["kind"] = json!("party");
    let refused = save(json!({ "extraDates": [second] })).await;
    assert_ne!(refused.status, axum::http::StatusCode::OK);
    save(json!({ "extraDates": [] })).await.ok();
    assert_eq!(stored().await["features"]["extraDates"], Value::Null);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn reminders_name_the_booked_slot(db: PgPool) {
    let bazaar = Bazaar::new(&db).await;
    let (anna_id, anna) = bazaar.seller("Anna", 7).await;
    let (ben_id, _) = bazaar.seller("Ben", 8).await;
    for seller in [anna_id, ben_id] {
        let product = fixtures::product(&db, seller, "Jacke", 5.0).await;
        fixtures::event_product(&db, bazaar.event, product, "announced").await;
    }
    let slot = bazaar.add("dropoff", 24, 1, 5).await.remove(0);
    let book = json!({ "slotId": slot["_id"] });
    bazaar.mutation("slots.book", book, Some(&anna)).await.ok();
    bazaar.mails().await;
    let args = json!({ "eventId": bazaar.event });
    rpc::call(&bazaar.app.state, None, "reminders.sendDayBeforeInfo", args)
        .await
        .unwrap();
    let mails = bazaar.mails().await;
    let text = |to: &str| &mails.iter().find(|mail| mail.0 == to).unwrap().2;
    assert!(text("anna@test.example").contains("Dein Zeitfenster"));
    assert!(!text("ben@test.example").contains("Dein Zeitfenster"));
}
