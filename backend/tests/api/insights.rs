//! Figures of a bazaar: overview (#431), takings per cashier (#441), comparison with an
//! earlier bazaar (#448).

use crate::common;

use axum::http::StatusCode;
use common::Reply;
use common::desk::Desk;
use common::fixtures::{self, EventSpec};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

async fn ask(desk: &Desk, name: &str, args: Value, session: &str) -> Reply {
    desk.app
        .query(&format!("insights.{name}"), args, Some(session))
        .await
}

async fn figures(desk: &Desk, name: &str) -> Value {
    ask(desk, name, json!({ "eventId": desk.event }), &desk.team)
        .await
        .ok()
        .body["value"]
        .clone()
}

/// A helper of the desk's bazaar with these rights: user and session.
async fn helper(desk: &Desk, name: &str, permissions: &[&str]) -> (Uuid, String) {
    let user = fixtures::user(&desk.db, name).await;
    fixtures::role(&desk.db, desk.event, user, "coorganizer").await;
    exec!(
        &desk.db,
        "UPDATE event_roles SET permissions = $3
         WHERE event_id = $1 AND user_id = $2 AND role = 'coorganizer'",
        desk.event,
        user,
        permissions
            .iter()
            .map(|p| p.to_string())
            .collect::<Vec<_>>()
    );
    (user, fixtures::session(&desk.db, user).await)
}

async fn sell_as(desk: &Desk, session: &str, relations: &[Uuid], method: &str) {
    let items: Vec<Value> = relations
        .iter()
        .map(|id| json!({ "eventProductId": id }))
        .collect();
    desk.app
        .mutation(
            "purchases.sellProducts",
            json!({ "items": items, "deskSaleId": Uuid::new_v4(), "paymentMethod": method }),
            Some(session),
        )
        .await
        .ok();
}

async fn undo(desk: &Desk, relation: Uuid) {
    exec!(
        &desk.db,
        "INSERT INTO feature_flags (key, value) VALUES ('allow_undo_inventory_actions', true)
         ON CONFLICT (key) DO UPDATE SET value = true"
    );
    desk.app
        .mutation(
            "purchases.undoSale",
            json!({ "eventProductId": relation }),
            Some(&desk.team),
        )
        .await
        .ok();
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_overview_counts_like_the_lists(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (_, a) = desk.item("Ski", 20.0).await;
    let (_, b) = desk.item("Helm", 10.0).await;
    let (_, c) = desk.item("Stöcke", 5.0).await;
    desk.item("Schlitten", 15.0).await;
    let waiting = fixtures::product(&db, desk.seller, "Schal", 3.0).await;
    fixtures::event_product(&db, desk.event, waiting, "announced").await;

    // Three items in one cart are one purchase; one of them is undone afterwards
    sell_as(&desk, &desk.team, &[a, b, c], "cash").await;
    undo(&desk, c).await;

    let value = figures(&desk, "getOverview").await;
    assert_eq!(
        value["items"],
        json!({
            "total": 5, "announced": 1, "available": 2, "released": 0, "sold": 2, "returned": 0,
            "donated": 0
        })
    );
    assert_eq!(value["purchases"], 1);
    assert_eq!(value["itemsSold"], 2);
    assert_eq!(value["revenue"], 30.0);
    assert_eq!(
        (&value["toSettle"], &value["settled"]),
        (&json!(1), &json!(0))
    );
    // No seller limit: no places
    assert!(value.get("places").is_none() && value.get("placesTaken").is_none());

    exec!(
        &db,
        "UPDATE events SET vendor_limit = 40 WHERE id = $1",
        desk.event
    );
    let value = figures(&desk, "getOverview").await;
    assert_eq!(
        (&value["placesTaken"], &value["places"]),
        (&json!(1), &json!(40))
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_figures_follow_the_rights(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (_, relation) = desk.item("Ski", 20.0).await;
    desk.sell(json!({ "eventProductId": relation })).await.ok();
    let args = json!({ "eventId": desk.event });

    let (_, seller_only) = helper(&desk, "Kasse", &["sale"]).await;
    let overview = ask(&desk, "getOverview", args.clone(), &seller_only)
        .await
        .ok();
    assert_eq!(overview.body["value"]["purchases"], 1);
    assert!(overview.body["value"].get("revenue").is_none());
    for name in ["getCashiers", "getEarlierEvents"] {
        let refused = ask(&desk, name, args.clone(), &seller_only).await;
        assert_eq!(refused.body["code"], "helper.cashSummary", "{name}");
    }

    let (_, books) = helper(&desk, "Buch", &["cashSummary"]).await;
    let overview = ask(&desk, "getOverview", args.clone(), &books).await.ok();
    assert_eq!(overview.body["value"]["revenue"], 20.0);
    ask(&desk, "getCashiers", args.clone(), &books).await.ok();

    let seller = fixtures::session(&db, desk.seller).await;
    for name in ["getOverview", "getCashiers", "getEarlierEvents"] {
        let refused = ask(&desk, name, args.clone(), &seller).await;
        assert_eq!(refused.status, StatusCode::FORBIDDEN, "{name}");
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn takings_per_cashier_add_up_to_the_cash_summary(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let (anna, as_anna) = helper(&desk, "Anna", &["sale"]).await;
    let (ben, as_ben) = helper(&desk, "Ben", &["sale"]).await;
    let mut relations = Vec::new();
    for (title, price) in [("A", 10.0), ("B", 20.0), ("C", 5.0), ("D", 7.5), ("E", 2.0)] {
        relations.push(desk.item(title, price).await.1);
    }
    sell_as(&desk, &as_anna, &relations[..2], "cash").await;
    sell_as(&desk, &as_anna, &relations[2..3], "card").await;
    sell_as(&desk, &as_ben, &relations[3..4], "cash").await;
    // Everything Ben sold is undone: he stays with his last booking
    undo(&desk, relations[3]).await;
    // From before desk sales: nobody knows who sold it
    let old = fixtures::product(&db, desk.seller, "Alt", 4.0).await;
    fixtures::event_product(&db, desk.event, old, "sold").await;
    fixtures::purchase(&db, desk.event, old, desk.seller, (4.0, 0.4, 3.6)).await;
    // Sold offline an hour ago, booked just now, one item in conflict
    let (offline, offline_relation) = desk.item("F", 8.0).await;
    let sold_at = chrono::Utc::now().timestamp_millis() - 3_600_000;
    let item = |product: Uuid, relation: Uuid| {
        json!({ "eventProductId": relation, "productId": product, "title": "F", "paid": 8,
                "priceSource": "list" })
    };
    desk.app
        .mutation(
            "purchases.syncOfflineSales",
            json!({ "eventId": desk.event, "sales": [{
                "deskSaleId": Uuid::new_v4(), "soldAt": sold_at,
                "items": [item(offline, offline_relation), item(Uuid::new_v4(), Uuid::new_v4())],
            }] }),
            Some(&as_ben),
        )
        .await
        .ok();

    let value = figures(&desk, "getCashiers").await;
    let rows = value["cashiers"].as_array().unwrap();
    assert_eq!(rows.len(), 2);
    assert_eq!(rows[0]["userId"], json!(anna));
    assert_eq!(rows[0]["name"], "Anna");
    assert_eq!(rows[0]["deleted"], false);
    assert_eq!(
        (&rows[0]["purchases"], &rows[0]["cash"], &rows[0]["card"]),
        (&json!(2), &json!(30.0), &json!(5.0))
    );
    assert_eq!(rows[1]["userId"], json!(ben));
    assert_eq!(
        (&rows[1]["purchases"], &rows[1]["cash"], &rows[1]["card"]),
        (&json!(1), &json!(8.0), &json!(0.0))
    );
    // The time the booking arrived, not when the buyer paid
    assert!(rows[1]["lastBookingAt"].as_f64().unwrap() > sold_at as f64 + 3_000_000.0);
    assert_eq!(value["unassigned"]["cash"], 4.0);
    assert_eq!(value["unassigned"]["unassignedItems"], 1);
    assert_eq!(value["unassigned"]["purchases"], 0);
    assert_eq!(value["openConflicts"], 1);

    let summary = desk
        .app
        .query(
            "events.getEventFinancialSummary",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await
        .ok()
        .body["value"]
        .clone();
    assert_eq!(value["totalCard"], summary["totalCardRevenue"]);
    assert_eq!(value["totalCash"], summary["cashInHandSoll"]);
    assert_eq!(value["totalCash"], 42.0);

    // Without a name, and once the account is deleted
    exec!(&db, "UPDATE users SET name = NULL WHERE id = $1", anna);
    exec!(
        &db,
        "UPDATE users SET name = NULL, anonymized_at = now() WHERE id = $1",
        ben
    );
    let value = figures(&desk, "getCashiers").await;
    for row in value["cashiers"].as_array().unwrap() {
        assert!(row.get("name").is_none());
        assert_eq!(row["deleted"], json!(row["userId"] == json!(ben)));
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_direct_sale_counts_its_commission_per_cashier(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({ "directSale": true })).await;
    let (_, relation) = desk.item("Rad", 200.0).await;
    sell_as(&desk, &desk.team, &[relation], "card").await;
    let value = figures(&desk, "getCashiers").await;
    assert_eq!(value["cashiers"][0]["card"], 20.0);
    assert_eq!(value["totalCard"], 20.0);
    // The overview shows what the buyers paid
    assert_eq!(figures(&desk, "getOverview").await["revenue"], 200.0);
}

/// An earlier bazaar of the desk's organizer that began `days` ago and took 4 hours, with
/// sales (minutes after its start, amount).
async fn earlier_bazaar(desk: &Desk, title: &str, days: i32, sales: &[(i32, f64)]) -> Uuid {
    let db = &desk.db;
    let organizer: Uuid = scalar!(
        db,
        "SELECT organizer_id FROM events WHERE id = $1",
        desk.event
    );
    let event = fixtures::event(
        db,
        EventSpec {
            start_hours: -24 * days,
            end_hours: -24 * days + 4,
            ..EventSpec::new(title, organizer)
        },
    )
    .await;
    for (minutes, amount) in sales {
        let product = fixtures::product(db, desk.seller, "Alt", *amount).await;
        fixtures::purchase(db, event, product, desk.seller, (*amount, 0.0, *amount)).await;
        exec!(
            db,
            "WITH sale AS (INSERT INTO desk_sales (id, event_id, user_id, sold_at)
               SELECT gen_random_uuid(), id, $3, start_date + make_interval(mins => $4)
               FROM events WHERE id = $1 RETURNING id, sold_at)
             UPDATE purchases SET desk_sale_id = sale.id, created_at = sale.sold_at FROM sale
             WHERE product_id = $2",
            event,
            product,
            organizer,
            *minutes
        );
    }
    event
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_running_bazaar_is_compared_at_the_same_minute(db: PgPool) {
    // Began an hour ago
    let desk = Desk::new(db.clone(), json!({})).await;
    let (_, relation) = desk.item("Ski", 30.0).await;
    desk.sell(json!({ "eventProductId": relation })).await.ok();
    // Set up before the doors opened, within the first hour, and later
    let earlier = earlier_bazaar(
        &desk,
        "Frühjahr",
        180,
        &[(-10, 1.0), (30, 10.0), (55, 9.0), (90, 100.0)],
    )
    .await;
    let empty = earlier_bazaar(&desk, "Leer", 360, &[]).await;
    let args =
        |other: Uuid| json!({ "eventId": desk.event, "earlierEventId": other, "minute": 60 });

    let list = figures(&desk, "getEarlierEvents").await;
    let titles: Vec<&str> = list
        .as_array()
        .unwrap()
        .iter()
        .map(|event| event["title"].as_str().unwrap())
        .collect();
    assert_eq!(titles, ["Frühjahr", "Leer"]);

    let value = ask(&desk, "compare", args(earlier), &desk.team)
        .await
        .ok()
        .body["value"]
        .clone();
    assert_eq!(
        value["current"]["sales"],
        json!({ "revenue": 30.0, "items": 1, "purchases": 1, "unassignedItems": 0 })
    );
    assert_eq!(
        value["earlier"]["sales"],
        json!({ "revenue": 20.0, "items": 3, "purchases": 3, "unassignedItems": 0 })
    );
    assert_eq!(value["earlierFinal"]["revenue"], 120.0);
    let elapsed =
        |event: &Value| event["until"].as_f64().unwrap() - event["startDate"].as_f64().unwrap();
    assert!((elapsed(&value["current"]) - elapsed(&value["earlier"])).abs() < 2.0);

    let nothing = ask(&desk, "compare", args(empty), &desk.team).await.ok();
    assert_eq!(nothing.body["value"]["earlier"]["sales"]["revenue"], 0.0);

    // Over: the final figures of both
    exec!(
        &db,
        "UPDATE events SET start_date = now() - interval '3 hours', end_date = now() - interval '1 minute'
         WHERE id = $1",
        desk.event
    );
    let value = ask(&desk, "compare", args(earlier), &desk.team)
        .await
        .ok()
        .body["value"]
        .clone();
    assert_eq!(value["earlier"]["sales"]["revenue"], 120.0);
    assert!(value["earlier"].get("until").is_none() && value.get("earlierFinal").is_none());
}

/// What the desk rang up after the official end belongs to the final figures (#495).
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn sales_after_the_end_of_the_earlier_bazaar_count(db: PgPool) {
    // Began an hour ago; the earlier one was over after 40 minutes and sold on until minute 70
    let desk = Desk::new(db.clone(), json!({})).await;
    let earlier = earlier_bazaar(&desk, "Kurz", 30, &[(30, 10.0), (70, 5.0)]).await;
    exec!(
        &db,
        "UPDATE events SET end_date = start_date + interval '40 minutes' WHERE id = $1",
        earlier
    );
    let value = ask(
        &desk,
        "compare",
        json!({ "eventId": desk.event, "earlierEventId": earlier, "minute": 60 }),
        &desk.team,
    )
    .await
    .ok()
    .body["value"]
        .clone();
    assert_eq!(value["earlier"]["sales"]["revenue"], 15.0);
    assert!(value["earlier"].get("until").is_none());
    assert!(value["current"].get("until").is_some());
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_offline_sale_booked_later_counts_when_it_was_sold(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let earlier = earlier_bazaar(&desk, "Frühjahr", 180, &[]).await;
    let product = fixtures::product(&db, desk.seller, "Offline", 12.0).await;
    let relation = fixtures::event_product(&db, earlier, product, "available").await;
    // Sold 20 minutes after the start, sent in today
    let sold_at: f64 = scalar!(
        &db,
        "SELECT (extract(epoch FROM start_date + interval '20 minutes') * 1000)::float8
         FROM events WHERE id = $1",
        earlier
    );
    desk.app
        .mutation(
            "purchases.syncOfflineSales",
            json!({ "eventId": earlier, "sales": [{
                "deskSaleId": Uuid::new_v4(), "soldAt": sold_at,
                "items": [{ "eventProductId": relation, "productId": product, "title": "Offline",
                            "paid": 12, "priceSource": "list" }],
            }] }),
            Some(&desk.team),
        )
        .await
        .ok();
    let value = ask(
        &desk,
        "compare",
        json!({ "eventId": desk.event, "earlierEventId": earlier }),
        &desk.team,
    )
    .await
    .ok();
    assert_eq!(value.body["value"]["earlier"]["sales"]["revenue"], 12.0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn only_bazaars_with_the_right_to_the_figures_are_compared(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    let open = earlier_bazaar(&desk, "Darf ich", 100, &[(5, 1.0)]).await;
    let closed = earlier_bazaar(&desk, "Darf ich nicht", 200, &[(5, 1.0)]).await;
    let by_shift = earlier_bazaar(&desk, "Über die Schicht", 250, &[(5, 1.0)]).await;
    let foreign = earlier_bazaar(&desk, "Fremd", 300, &[(5, 1.0)]).await;
    let (user, session) = helper(&desk, "Buch", &["cashSummary"]).await;
    for (event, own, shift) in [
        (open, Some(vec!["cashSummary"]), vec![]),
        (closed, Some(vec!["sale"]), vec![]),
        (by_shift, Some(vec![]), vec!["cashSummary"]),
    ] {
        exec!(
            &db,
            "INSERT INTO event_roles (event_id, user_id, role, permissions, shift_permissions)
             VALUES ($1, $2, 'coorganizer', $3, $4)",
            event,
            user,
            own,
            shift
        );
    }
    let list = ask(
        &desk,
        "getEarlierEvents",
        json!({ "eventId": desk.event }),
        &session,
    )
    .await
    .ok();
    let ids: Vec<Value> = list.body["value"]
        .as_array()
        .unwrap()
        .iter()
        .map(|event| event["_id"].clone())
        .collect();
    assert_eq!(ids, [json!(open), json!(by_shift)]);

    let compare = async |event: Uuid, other: Uuid| {
        ask(
            &desk,
            "compare",
            json!({ "eventId": event, "earlierEventId": other }),
            &session,
        )
        .await
    };
    compare(desk.event, open).await.ok();
    compare(desk.event, by_shift).await.ok();
    assert_eq!(
        compare(desk.event, closed).await.body["code"],
        "helper.cashSummary"
    );
    assert_eq!(
        compare(desk.event, foreign).await.status,
        StatusCode::FORBIDDEN
    );
    // Not the other way round
    assert_eq!(
        compare(open, desk.event).await.body["code"],
        "insights.notEarlier"
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_takings_come_by_half_hour(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({})).await;
    for (minutes, price) in [(5, 10.), (25, 5.), (31, 20.), (95, 1.)] {
        let (_, relation) = desk.item("Ball", price).await;
        desk.sell(json!({ "eventProductId": relation })).await.ok();
        exec!(
            &db,
            "UPDATE purchases SET created_at = '2026-03-01T09:00:00Z'::timestamptz
               + make_interval(mins => $1) WHERE total_amount = $2",
            minutes,
            rust_decimal::Decimal::try_from(price).unwrap()
        );
    }
    let start = 1_772_355_600_000_i64;
    let step = |half_hours: i64, revenue: f64, items: i64| json!({ "at": (start + half_hours * 1_800_000) as f64, "revenue": revenue, "items": items });
    assert_eq!(
        figures(&desk, "getTimeline").await,
        json!([step(0, 15., 2), step(1, 20., 1), step(3, 1., 1)])
    );
    let (_, seller) = helper(&desk, "Kasse", &["sale"]).await;
    let args = json!({ "eventId": desk.event });
    let reply = ask(&desk, "getTimeline", args, &seller).await;
    assert_eq!(reply.status, StatusCode::FORBIDDEN);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_overview_says_what_waits_for_the_team(db: PgPool) {
    let desk = Desk::new(db.clone(), json!({ "volunteerPlan": true })).await;
    let now = chrono::Utc::now().timestamp_millis();
    let hour = 3_600_000;
    let tasks: Vec<Value> = [
        ("Kasse", 1, 2),
        ("Kasse", 2, 3),
        ("Abbau", 3, 1),
        ("Aufbau", -5, 4),
    ]
    .iter()
    .map(|(title, start, capacity)| {
        json!({ "title": title, "starts": now + start * hour, "ends": now + (start + 1) * hour,
                    "capacity": capacity, "instructions": "", "supplies": false, "variants": {} })
    })
    .collect();
    let change = async |action: Value| {
        let args = json!({ "eventId": desk.event, "action": action });
        desk.app
            .mutation("volunteers.change", args, Some(&desk.team))
            .await
            .ok()
    };
    change(json!({ "type": "add", "tasks": tasks })).await;
    let first: Uuid = scalar!(
        &db,
        "SELECT id FROM volunteer_tasks WHERE title = 'Kasse' ORDER BY starts LIMIT 1"
    );
    let seller = fixtures::session(&db, desk.seller).await;
    let args = json!({ "eventId": desk.event, "action": { "type": "join", "id": first } });
    desk.app
        .mutation("volunteers.change", args, Some(&seller))
        .await
        .ok();
    let applicant = fixtures::user(&db, "Applicant").await;
    exec!(
        &db,
        "INSERT INTO event_applications (event_id, user_id) VALUES ($1, $2)",
        desk.event,
        applicant
    );
    let overview = figures(&desk, "getOverview").await;
    // The set-up is over: nobody is missing there any more
    assert_eq!(
        overview["missingHelpers"],
        json!([{ "title": "Kasse", "missing": 4, "supplies": false },
               { "title": "Abbau", "missing": 1, "supplies": false }])
    );
    assert_eq!(overview["helpersToConfirm"], 1);
    assert_eq!(overview["applications"], 1);
    assert_eq!(overview["sellersWithoutItems"], 1);
    assert_eq!(overview["helpersToCheck"], 0);
}
