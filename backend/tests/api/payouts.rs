//! Preparing the payouts (#421, #429): the sellers' choice between cash and a transfer, the
//! team's overview, and the file for the bank.

use crate::common;

use axum::http::StatusCode;
use bazarpro_backend::jobs;
use common::Reply;
use common::desk::Desk;
use common::fixtures;
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

const IBAN: &str = "DE89370400440532013000";
const OTHER_IBAN: &str = "AT611904300234573201";
const PAYER_IBAN: &str = "DE02120300000000202051";

async fn desk(db: &PgPool) -> Desk {
    let desk = Desk::new(db.clone(), json!({ "bankTransfer": true })).await;
    fixtures::event_seller(db, desk.event, desk.seller, 1, false).await;
    desk
}

/// Another seller with an item sold at this price; commission is 10 %.
async fn seller(desk: &Desk, name: &str, number: i32, price: f64) -> Uuid {
    let seller = fixtures::user(&desk.db, name).await;
    fixtures::role(&desk.db, desk.event, seller, "seller").await;
    fixtures::event_seller(&desk.db, desk.event, seller, number, false).await;
    sell(desk, seller, price).await;
    seller
}

async fn sell(desk: &Desk, seller: Uuid, price: f64) {
    let (_, item) = desk.item_of(seller, "Ski", price).await;
    desk.sell(json!({ "eventProductId": item })).await.ok();
}

async fn end(desk: &Desk, ago: &str) {
    exec!(
        &desk.db,
        sqlx::AssertSqlSafe(format!(
            "UPDATE events SET start_date = now() - interval '{ago}' - interval '5 hours',
           end_date = now() - interval '{ago}' WHERE id = $1"
        )),
        desk.event
    );
}

fn account(holder: &str, iban: &str) -> Value {
    json!({ "holder": holder, "iban": iban })
}

async fn choose(desk: &Desk, seller: Uuid, account: Option<Value>) -> Reply {
    let session = fixtures::session(&desk.db, seller).await;
    let mut args = json!({ "eventId": desk.event, "method": "cash" });
    if let Some(account) = account {
        args["method"] = json!("transfer");
        args["account"] = account;
    }
    desk.app
        .mutation("payouts.setMine", args, Some(&session))
        .await
}

async fn note(desk: &Desk, seller: Uuid, method: &str, account: Value) -> Reply {
    let mut args = json!({ "eventId": desk.event, "sellerId": seller, "method": method });
    if !account.is_null() {
        args["account"] = account;
    }
    desk.app
        .mutation("payouts.setForSeller", args, Some(&desk.team))
        .await
}

async fn mine(desk: &Desk, seller: Uuid) -> Value {
    let session = fixtures::session(&desk.db, seller).await;
    let args = json!({ "eventId": desk.event });
    let reply = desk
        .app
        .query("payouts.getMine", args, Some(&session))
        .await;
    reply.ok().body["value"].clone()
}

async fn overview(desk: &Desk) -> Value {
    let args = json!({ "eventId": desk.event });
    let reply = desk
        .app
        .query("payouts.getOverview", args, Some(&desk.team))
        .await;
    reply.ok().body["value"].clone()
}

/// "1 transfer 45, 2 cash 9" for every payout of the overview.
fn groups(overview: &Value) -> String {
    let rows = overview["payouts"].as_array().unwrap().iter();
    rows.map(|row| {
        format!(
            "{} {} {}",
            row["sellerNumber"],
            row["group"].as_str().unwrap(),
            row["amount"]
        )
    })
    .collect::<Vec<_>>()
    .join(", ")
}

async fn export(desk: &Desk, payments: usize, total: f64, more: Value) -> Reply {
    let mut args = json!({
        "eventId": desk.event,
        "payer": account("Förderverein Kita e. V.", PAYER_IBAN),
        "payments": payments,
        "total": total,
    });
    for (key, value) in more.as_object().unwrap() {
        args[key] = value.clone();
    }
    desk.app
        .mutation("payouts.exportTransfers", args, Some(&desk.team))
        .await
}

fn code(reply: &Reply) -> &str {
    reply.body["code"].as_str().unwrap_or_default()
}

/// The texts of all elements with this name, in order.
fn texts<'a>(xml: &'a str, tag: &str) -> Vec<&'a str> {
    let open = format!("<{tag}");
    xml.split(&open)
        .skip(1)
        .filter_map(|rest| {
            // `<Cd` is not `<CdtTrf…`
            let rest = rest.strip_prefix(['>', ' '])?;
            let rest = rest.split_once('>').map_or(rest, |(attributes, inner)| {
                if attributes.starts_with("Ccy") {
                    inner
                } else {
                    rest
                }
            });
            rest.split('<').next()
        })
        .collect()
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_seller_chooses_and_sees_the_own_account(db: PgPool) {
    let desk = desk(&db).await;
    let start = mine(&desk, desk.seller).await;
    assert_eq!(start, json!({ "name": "Seller" }));

    let reply = choose(&desk, desk.seller, Some(account("Seller", "DE00 1234"))).await;
    assert_eq!(code(&reply), "payout.iban");
    let reply = choose(&desk, desk.seller, Some(account("  ", IBAN))).await;
    assert_eq!(code(&reply), "payout.holder");

    let typed = account("Zoë  Müller", "de89 3704 0044 0532 0130 00");
    choose(&desk, desk.seller, Some(typed)).await.ok();
    assert_eq!(
        mine(&desk, desk.seller).await,
        json!({ "name": "Seller", "method": "transfer", "account": account("Zoë Müller", IBAN) })
    );
    // Not readable in the database
    let stored: Vec<u8> = scalar!(&db, "SELECT bank_details FROM payout_choices");
    let stored = String::from_utf8_lossy(&stored).into_owned();
    assert!(!stored.contains("DE89") && !stored.contains("ller"));

    // Back to cash: the account is gone
    choose(&desk, desk.seller, None).await.ok();
    let stored: Option<Vec<u8>> = scalar!(&db, "SELECT bank_details FROM payout_choices");
    assert_eq!(stored, None);

    // Not for others, and not where the bazaar pays in cash only
    let stranger = fixtures::user(&db, "Fremd").await;
    assert_eq!(mine(&desk, stranger).await, Value::Null);
    let reply = choose(&desk, stranger, None).await;
    assert_eq!(code(&reply), "payout.notOffered");
    exec!(&db, "UPDATE events SET features = '{}'");
    let reply = choose(&desk, desk.seller, None).await;
    assert_eq!(code(&reply), "payout.notOffered");
    assert_eq!(
        note(&desk, desk.seller, "cash", Value::Null).await.body["code"],
        "payout.notOffered"
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_overview_keeps_every_kind_of_payout_apart(db: PgPool) {
    let desk = desk(&db).await;
    sell(&desk, desk.seller, 50.0).await;
    let cash = seller(&desk, "Bar", 2, 10.0).await;
    seller(&desk, "Offen", 3, 20.0).await;
    let paid = seller(&desk, "Fertig", 4, 30.0).await;
    let broken = seller(&desk, "Kaputt", 5, 40.0).await;
    // Nothing sold: no payout
    let nothing = fixtures::user(&db, "Nichts").await;
    fixtures::role(&db, desk.event, nothing, "seller").await;
    fixtures::event_seller(&db, desk.event, nothing, 6, false).await;

    choose(&desk, desk.seller, Some(account("Seller", IBAN)))
        .await
        .ok();
    choose(&desk, cash, None).await.ok();
    choose(&desk, broken, Some(account("Kaputt", IBAN)))
        .await
        .ok();
    // Sealed with another key, or copied from another row
    exec!(
        &db,
        "UPDATE payout_choices SET bank_details = (SELECT bank_details FROM payout_choices WHERE user_id = $2)
         WHERE user_id = $1",
        broken,
        desk.seller
    );
    let settle = json!({ "eventId": desk.event, "vendorUserId": paid });
    desk.app
        .mutation("eventSeller.settleVendor", settle, Some(&desk.team))
        .await
        .ok();

    let view = overview(&desk).await;
    assert_eq!(
        groups(&view),
        "1 transfer 45.0, 2 cash 9.0, 3 missing 18.0, 4 paid 27.0, 5 invalid 36.0"
    );
    assert_eq!(view["payouts"][0]["iban"], "DE•• •••• 3000");
    assert!(!view.to_string().contains(IBAN));

    // Who did not choose gets cash, whoever did meanwhile keeps the choice
    let ids: Vec<Value> = view["payouts"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row["sellerId"].clone())
        .collect();
    let args = json!({ "eventId": desk.event, "sellerIds": ids });
    let reply = desk
        .app
        .mutation("payouts.payMissingInCash", args, Some(&desk.team))
        .await
        .ok();
    assert_eq!(reply.body["value"]["changed"], 2);
    assert_eq!(
        groups(&overview(&desk).await),
        "1 transfer 45.0, 2 cash 9.0, 3 cash 18.0, 4 paid 27.0, 5 cash 36.0"
    );

    // Without transfers everything open is cash
    exec!(&db, "UPDATE events SET features = '{}'");
    assert_eq!(
        groups(&overview(&desk).await),
        "1 cash 45.0, 2 cash 9.0, 3 cash 18.0, 4 paid 27.0, 5 cash 36.0"
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_file_matches_the_settlement_and_pays_nobody(db: PgPool) {
    let desk = desk(&db).await;
    sell(&desk, desk.seller, 50.0).await;
    let second = seller(&desk, "Zwei", 2, 12.35).await;
    let cash = seller(&desk, "Bar", 3, 99.0).await;
    choose(
        &desk,
        desk.seller,
        Some(account("Jörg & Söhne <Test>", IBAN)),
    )
    .await
    .ok();
    choose(&desk, second, Some(account("Zwei", OTHER_IBAN)))
        .await
        .ok();
    choose(&desk, cash, None).await.ok();
    exec!(&db, "UPDATE events SET title = 'Kinderbasar „Süd“ & mehr'");

    let reply = export(&desk, 2, 56.11, json!({})).await;
    assert_eq!(code(&reply), "payout.notOver");
    end(&desk, "1 hour").await;
    // The preview was out of date
    let reply = export(&desk, 2, 56.12, json!({})).await;
    assert_eq!(reply.status, StatusCode::CONFLICT);
    assert_eq!(code(&reply), "payout.changed");
    let reply = export(&desk, 2, 56.11, json!({ "payer": Value::Null })).await;
    assert_eq!(code(&reply), "payout.payer");

    let reply = export(&desk, 2, 56.11, json!({})).await.ok();
    let file = &reply.body["value"];
    let xml = file["xml"].as_str().unwrap();
    // Position by position what the settlement says
    let settlement = desk
        .app
        .query(
            "settlement.getExport",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await
        .ok();
    let due: Vec<String> = settlement.body["value"]["sellers"]
        .as_array()
        .unwrap()
        .iter()
        .take(2)
        .map(|seller| format!("{:.2}", seller["payout"].as_f64().unwrap()))
        .collect();
    assert_eq!(due, ["45.00", "11.11"]);
    assert_eq!(texts(xml, "InstdAmt"), due);
    assert_eq!(texts(xml, "CtrlSum"), ["56.11", "56.11"]);
    assert_eq!(texts(xml, "NbOfTxs"), ["2", "2"]);
    assert_eq!(texts(xml, "IBAN"), [PAYER_IBAN, IBAN, OTHER_IBAN]);
    assert_eq!(
        texts(xml, "Nm"),
        [
            "Foerderverein Kita e. V.",
            "Foerderverein Kita e. V.",
            "Joerg + Soehne Test",
            "Zwei"
        ]
    );
    assert_eq!(
        texts(xml, "Ustrd")[0],
        "Auszahlung Verkaeufer Nr. 1, Kinderbasar Sued + mehr"
    );
    assert_eq!(texts(xml, "MsgId"), [file["messageId"].as_str().unwrap()]);
    for id in texts(xml, "EndToEndId").iter().chain(&texts(xml, "MsgId")) {
        assert!(id.len() <= 35, "{id}");
    }
    assert!(xml.contains("urn:iso:std:iso:20022:tech:xsd:pain.001.001.09"));

    // Nobody is settled by it, and the next file leaves them out unless asked
    let view = overview(&desk).await;
    assert_eq!(
        groups(&view),
        "1 transfer 45.0, 2 transfer 11.11, 3 cash 89.1"
    );
    assert_eq!(view["payouts"][0]["inFile"], true);
    assert_eq!(view["payouts"][0]["exportedAmount"], 45.0);
    let args = json!({ "eventId": desk.event, "sellerId": second });
    let choice = desk
        .app
        .query("payouts.getForSeller", args, Some(&desk.team))
        .await;
    let choice = &choice.ok().body["value"];
    assert_eq!(choice["method"], "transfer");
    assert_eq!(choice["iban"], "AT•• •••• 3201");
    assert_eq!(choice["exportedAmount"], 11.11);
    assert_eq!(view["exports"][0]["payments"], 2);
    assert_eq!(view["exports"][0]["total"], 56.11);
    assert_eq!(view["exports"][0]["createdBy"], "Orga");
    assert_eq!(view["payer"]["iban"], "DE•• •••• 2051");
    let reply = export(&desk, 2, 56.11, json!({})).await;
    assert_eq!(code(&reply), "payout.nothing");
    let reply = export(
        &desk,
        2,
        56.11,
        json!({ "again": true, "payer": Value::Null }),
    )
    .await;
    assert_ne!(reply.ok().body["value"]["messageId"], file["messageId"]);

    // In a file: the seller cannot switch to cash and be paid twice; the team corrects
    // details when it knows that the file does not pay them, and then the seller is in the
    // next file
    let reply = choose(&desk, second, None).await;
    assert_eq!(code(&reply), "payout.exported");
    assert_eq!(mine(&desk, second).await["locked"], "exported");
    let reply = note(&desk, second, "transfer", account("Zwei", IBAN)).await;
    assert_eq!(code(&reply), "payout.inFile");
    desk.app
        .mutation(
            "payouts.setForSeller",
            json!({
                "eventId": desk.event, "sellerId": second, "method": "transfer",
                "account": account("Zwei", IBAN), "notTransferred": true,
            }),
            Some(&desk.team),
        )
        .await
        .ok();
    export(&desk, 1, 11.11, json!({})).await.ok();
}

async fn files(desk: &Desk) -> Value {
    let args = json!({ "eventId": desk.event });
    let reply = desk
        .app
        .query("payouts.getFiles", args, Some(&desk.team))
        .await;
    reply.ok().body["value"]["files"].clone()
}

/// "1 open 45, 2 booked 9" for everyone in the file
fn payments(file: &Value) -> String {
    file["payments"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| {
            format!(
                "{} {} {}",
                p["sellerNumber"],
                p["state"].as_str().unwrap(),
                p["amount"]
            )
        })
        .collect::<Vec<_>>()
        .join(", ")
}

async fn on_file(desk: &Desk, action: &str, file: &Value, more: Value) -> Reply {
    let mut args = json!({ "eventId": desk.event, "fileId": file["_id"] });
    for (key, value) in more.as_object().unwrap() {
        args[key] = value.clone();
    }
    desk.app
        .mutation(&format!("payouts.{action}"), args, Some(&desk.team))
        .await
}

async fn vendor(desk: &Desk, seller: Uuid) -> Value {
    let args = json!({ "eventId": desk.event });
    let name = "eventRoles.getVendorsForEvent";
    let reply = desk.app.query(name, args, Some(&desk.team)).await.ok();
    let vendors = reply.body["value"].as_array().unwrap().clone();
    vendors
        .into_iter()
        .find(|vendor| vendor["_id"] == json!(seller))
        .unwrap()
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn booking_a_file_settles_everyone_the_bank_paid(db: PgPool) {
    let desk = desk(&db).await;
    sell(&desk, desk.seller, 50.0).await;
    let failed = seller(&desk, "Falsche IBAN", 2, 10.0).await;
    let later = seller(&desk, "Nachgebucht", 3, 20.0).await;
    let cash = seller(&desk, "Bar", 4, 30.0).await;
    for who in [desk.seller, failed, later] {
        choose(&desk, who, Some(account("Wer", IBAN))).await.ok();
    }
    choose(&desk, cash, None).await.ok();
    desk.item_of(desk.seller, "Rest", 5.0).await;
    let (_, late) = desk.item_of(later, "Spät", 10.0).await;
    let (_, item) = desk.item_of(later, "Weg", 10.0).await;
    end(&desk, "1 hour").await;
    export(&desk, 3, 72.0, json!({})).await.ok();

    // On its way: open for the team, but not to be paid again
    let row = vendor(&desk, desk.seller).await;
    assert_eq!(row["paid"], false);
    assert_eq!(row["payoutMethod"], "transfer");
    assert_eq!(row["pendingTransfer"]["amount"], 45.0);
    assert_eq!(row["itemsLeft"], 1);
    assert!(vendor(&desk, cash).await["pendingTransfer"].is_null());

    // An offline sale arrived after the file was made
    exec!(
        &db,
        "UPDATE events SET end_date = now() + interval '1 hour'"
    );
    desk.sell(json!({ "eventProductId": late })).await.ok();
    end(&desk, "1 hour").await;
    let file = files(&desk).await[0].clone();
    assert_eq!(payments(&file), "1 open 45.0, 2 open 9.0, 3 open 18.0");
    assert_eq!(file["payments"][2]["payoutNow"], 27.0);

    let reply = on_file(
        &desk,
        "bookFile",
        &file,
        json!({ "notTransferred": [failed] }),
    )
    .await;
    assert_eq!(
        reply.ok().body["value"],
        json!({ "booked": 1, "changed": 1 })
    );
    let booked = files(&desk).await[0].clone();
    assert_eq!(
        payments(&booked),
        "1 booked 45.0, 2 released 9.0, 3 open 18.0"
    );
    let row = vendor(&desk, desk.seller).await;
    assert_eq!(
        (&row["paid"], &row["paidByTransfer"]),
        (&json!(true), &json!(true))
    );
    // The money says nothing about the items: they can still be handed over
    assert_eq!(row["itemsLeft"], 1);
    desk.app
        .mutation(
            "eventProducts.returnToSeller",
            json!({ "eventId": desk.event, "sellerId": desk.seller }),
            Some(&desk.team),
        )
        .await
        .ok();
    assert_eq!(vendor(&desk, desk.seller).await["itemsLeft"], 0);
    let subjects: Vec<String> = desk.mails().await.into_iter().map(|(_, s)| s).collect();
    assert!(
        subjects.contains(&"Deine Abrechnung: Basar".to_owned()),
        "{subjects:?}"
    );
    // Whom the bank did not pay goes into the next file, whose payout changed not yet
    assert!(vendor(&desk, failed).await["pendingTransfer"].is_null());
    export(&desk, 1, 9.0, json!({})).await.ok();
    // Settling by hand closes it as well
    let args = json!({ "eventId": desk.event, "vendorUserId": later, "keepItems": true });
    desk.app
        .mutation("eventSeller.settleVendor", args, Some(&desk.team))
        .await
        .ok();
    assert_eq!(
        payments(&files(&desk).await[1]),
        "1 booked 45.0, 2 released 9.0, 3 booked 18.0"
    );
    let kept: String = scalar!(
        &db,
        "SELECT status::text FROM event_products WHERE id = $1",
        item
    );
    assert_eq!(kept, "available");

    // Booked by mistake
    on_file(&desk, "reopenFile", &booked, json!({})).await.ok();
    assert_eq!(
        payments(&files(&desk).await[1]),
        "1 open 45.0, 2 released 9.0, 3 open 18.0"
    );
    let row = vendor(&desk, desk.seller).await;
    assert_eq!(row["paid"], false);
    assert_eq!(row["pendingTransfer"]["amount"], 45.0);
    // ... or never handed in at the bank
    on_file(&desk, "discardFile", &booked, json!({})).await.ok();
    assert!(vendor(&desk, desk.seller).await["pendingTransfer"].is_null());
    assert_eq!(
        payments(&files(&desk).await[1]),
        "1 released 45.0, 2 released 9.0, 3 released 18.0"
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn only_the_organizer_books_and_only_own_files(db: PgPool) {
    let desk = desk(&db).await;
    sell(&desk, desk.seller, 50.0).await;
    choose(&desk, desk.seller, Some(account("Wer", IBAN)))
        .await
        .ok();
    end(&desk, "1 hour").await;
    export(&desk, 1, 45.0, json!({})).await.ok();
    let file = files(&desk).await[0]["_id"].clone();
    let helper = fixtures::user(&db, "Hilfe").await;
    fixtures::role(&db, desk.event, helper, "coorganizer").await;
    let args = json!({ "eventId": desk.event, "fileId": file });
    let session = fixtures::session(&db, helper).await;
    let reply = desk
        .app
        .mutation("payouts.bookFile", args, Some(&session))
        .await;
    assert_eq!(code(&reply), "payout.bookOrganizerOnly");
    let gone = json!({ "eventId": desk.event, "fileId": Uuid::new_v4() });
    let reply = desk
        .app
        .mutation("payouts.bookFile", gone, Some(&desk.team))
        .await;
    assert_eq!(code(&reply), "payout.fileGone");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn cash_is_rounded_and_transfers_are_exact(db: PgPool) {
    let desk = desk(&db).await;
    exec!(
        &db,
        "UPDATE events SET features = features || '{\"payoutRounding\": {\"step\": 0.5, \"mode\": \"down\"}}'"
    );
    sell(&desk, desk.seller, 10.99).await;
    let cash = seller(&desk, "Bar", 2, 10.99).await;
    choose(&desk, desk.seller, Some(account("Wer", IBAN)))
        .await
        .ok();
    choose(&desk, cash, None).await.ok();
    // 10.99 € less 10 %: 9.89 €
    assert_eq!(vendor(&desk, desk.seller).await["payout"], 9.89);
    let row = vendor(&desk, cash).await;
    assert_eq!(
        (&row["payout"], &row["payoutRounding"]),
        (&json!(9.5), &json!(-0.39))
    );
    let args = json!({ "eventId": desk.event, "vendorUserId": cash });
    desk.app
        .mutation("eventSeller.settleVendor", args, Some(&desk.team))
        .await
        .ok();
    // Kept as settled, whatever the setting says later
    exec!(
        &db,
        "UPDATE events SET features = features - 'payoutRounding'"
    );
    let row = vendor(&desk, cash).await;
    assert_eq!(
        (&row["payout"], &row["payoutRounding"]),
        (&json!(9.5), &json!(-0.39))
    );
    let args = json!({ "eventId": desk.event });
    let name = "events.getEventFinancialSummary";
    let summary = desk.app.query(name, args, Some(&desk.team)).await.ok();
    let summary = &summary.body["value"];
    // 21.98 € taken, 9.50 € handed out
    assert_eq!(summary["cashInHandSoll"], 12.48);
    assert_eq!(summary["totalPayoutRounding"], -0.39);
    assert_eq!(summary["totalPendingTransfer"], 9.89);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn two_files_at_once_never_hold_the_same_seller(db: PgPool) {
    let desk = desk(&db).await;
    sell(&desk, desk.seller, 50.0).await;
    choose(&desk, desk.seller, Some(account("Seller", IBAN)))
        .await
        .ok();
    end(&desk, "1 hour").await;
    let replies =
        futures::future::join_all((0..4).map(|_| export(&desk, 1, 45.0, json!({})))).await;
    let made = replies
        .iter()
        .filter(|reply| reply.status == StatusCode::OK)
        .count();
    assert_eq!(made, 1);
    let items: i64 = scalar!(&db, "SELECT count(*) FROM payout_export_items");
    assert_eq!(items, 1);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn only_who_may_settle_sees_and_makes_it(db: PgPool) {
    let desk = desk(&db).await;
    sell(&desk, desk.seller, 50.0).await;
    choose(&desk, desk.seller, Some(account("Seller", IBAN)))
        .await
        .ok();
    end(&desk, "1 hour").await;
    let helper = fixtures::user(&db, "Hilfe").await;
    fixtures::role(&db, desk.event, helper, "coorganizer").await;
    exec!(
        &db,
        "UPDATE event_roles SET permissions = '{intake,sale,return,cashSummary,sellerData}' WHERE user_id = $1",
        helper
    );
    // The organizer of another bazaar
    let other = fixtures::user(&db, "Andere").await;
    fixtures::event(&db, fixtures::EventSpec::new("Anderswo", other)).await;
    let mut sessions = vec![];
    for user in [helper, other, desk.seller] {
        sessions.push(fixtures::session(&db, user).await);
    }
    let event = desk.event;
    let calls = [
        (
            "payouts.exportTransfers",
            json!({ "eventId": event, "payments": 1, "total": 45, "payer": account("V", PAYER_IBAN) }),
        ),
        (
            "payouts.setForSeller",
            json!({ "eventId": event, "sellerId": desk.seller, "method": "cash" }),
        ),
        (
            "payouts.payMissingInCash",
            json!({ "eventId": event, "sellerIds": [desk.seller] }),
        ),
    ];
    for session in &sessions {
        for (name, args) in [
            ("payouts.getOverview", json!({ "eventId": event })),
            (
                "payouts.getForSeller",
                json!({ "eventId": event, "sellerId": desk.seller }),
            ),
        ] {
            let reply = desk.app.query(name, args, Some(session)).await;
            assert_eq!(reply.status, StatusCode::FORBIDDEN, "{name}");
        }
        for (name, args) in &calls {
            let reply = desk.app.mutation(name, args.clone(), Some(session)).await;
            assert_eq!(reply.status, StatusCode::FORBIDDEN, "{name}");
        }
    }
    // The right to pay out is enough to see and note, but the file with every IBAN and the
    // account the money goes to are the organizer's
    exec!(
        &db,
        "UPDATE event_roles SET permissions = '{payout}' WHERE user_id = $1",
        helper
    );
    let (name, args) = &calls[0];
    let reply = desk
        .app
        .mutation(name, args.clone(), Some(&sessions[0]))
        .await;
    assert_eq!(code(&reply), "payout.organizerOnly");
    let seen = async |session: &str| {
        let args = json!({ "eventId": event });
        let reply = desk.app.query("payouts.getOverview", args, Some(session));
        reply.await.ok().body["value"]["mayExport"].clone()
    };
    assert_eq!(seen(&sessions[0]).await, false);
    assert_eq!(seen(&desk.team).await, true);

    // Whose account the team changes hears of it, and it says who did
    desk.mails().await;
    let args = json!({ "eventId": event, "sellerId": desk.seller, "method": "transfer",
                       "account": account("Seller", PAYER_IBAN) });
    for _ in 0..2 {
        desk.app
            .mutation("payouts.setForSeller", args.clone(), Some(&sessions[0]))
            .await
            .ok();
    }
    let args = json!({ "eventId": event, "sellerId": desk.seller });
    let choice = desk
        .app
        .query("payouts.getForSeller", args, Some(&desk.team));
    assert_eq!(choice.await.ok().body["value"]["notedBy"], "Hilfe");
    let mails: Vec<Value> = sqlx::query_scalar(
        "SELECT payload FROM jobs WHERE kind = 'mail.notification' AND payload::text LIKE '%Auszahlung bei%'",
    )
    .fetch_all(&db)
    .await
    .unwrap();
    assert_eq!(mails.len(), 1, "the same account again is no news");
    assert!(!mails[0].to_string().contains(PAYER_IBAN), "{}", mails[0]);

    // The seller finds the own account in the download
    let session = &sessions[2];
    let export = desk
        .app
        .query("users.getExportData", json!({}), Some(session));
    let export = export.await.ok().body["value"].clone();
    assert_eq!(export["payoutChoices"][0]["iban"], PAYER_IBAN);
    // A seller of another bazaar cannot be noted here
    let reply = note(&desk, other, "cash", Value::Null).await;
    assert_eq!(code(&reply), "seller.notSeller");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn money_transferred_stays_in_the_cash_box(db: PgPool) {
    let desk = desk(&db).await;
    sell(&desk, desk.seller, 50.0).await;
    let cash = seller(&desk, "Bar", 2, 10.0).await;
    choose(&desk, desk.seller, Some(account("Seller", IBAN)))
        .await
        .ok();
    choose(&desk, cash, None).await.ok();
    let args = |vendor: Uuid| json!({ "eventId": desk.event, "vendorUserId": vendor });
    for vendor in [desk.seller, cash] {
        desk.app
            .mutation("eventSeller.settleVendor", args(vendor), Some(&desk.team))
            .await
            .ok();
    }
    let summary = async || {
        let event = json!({ "eventId": desk.event });
        let name = "events.getEventFinancialSummary";
        let reply = desk.app.query(name, event, Some(&desk.team)).await.ok();
        reply.body["value"].clone()
    };
    let view = summary().await;
    assert_eq!(view["totalPaidOut"], 54.0);
    assert_eq!(view["totalTransferred"], 45.0);
    // 60 € taken, 9 € handed out in cash
    assert_eq!(view["cashInHandSoll"], 51.0);
    assert_eq!(overview(&desk).await["payouts"][0]["paidByTransfer"], true);
    let reply = note(&desk, desk.seller, "cash", Value::Null).await;
    assert_eq!(code(&reply), "seller.paidOut");

    desk.app
        .mutation(
            "eventSeller.unmarkVendorPayoutReceived",
            args(desk.seller),
            Some(&desk.team),
        )
        .await
        .ok();
    let view = summary().await;
    assert_eq!(view["totalTransferred"], 0.0);
    assert_eq!(view["cashInHandSoll"], 51.0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn after_the_bazaar_cash_is_only_changed_by_the_team(db: PgPool) {
    let desk = desk(&db).await;
    choose(&desk, desk.seller, None).await.ok();
    let late = seller(&desk, "Spät", 2, 10.0).await;
    end(&desk, "1 hour").await;
    // The envelope may be packed already
    let reply = choose(&desk, desk.seller, Some(account("Seller", IBAN))).await;
    assert_eq!(code(&reply), "payout.cashFixed");
    note(&desk, desk.seller, "transfer", account("Seller", IBAN))
        .await
        .ok();
    // Who had not chosen still can
    choose(&desk, late, Some(account("Spät", IBAN))).await.ok();
    end(&desk, "91 days").await;
    let reply = choose(&desk, late, None).await;
    assert_eq!(code(&reply), "event.settlementClosed");
    let reply = note(&desk, late, "transfer", account("Spät", IBAN)).await;
    assert_eq!(code(&reply), "event.settlementClosed");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_choice_is_fixed_with_the_first_item_taken_in(db: PgPool) {
    let desk = desk(&db).await;
    let transfer = || Some(account("Seller", IBAN));
    // Announced or turned down: nothing of theirs is at the bazaar
    let (_, item) = desk.item_of(desk.seller, "Ski", 10.0).await;
    for status in ["announced", "rejected"] {
        exec!(
            &db,
            "UPDATE event_products SET status = $2::text::event_product_status WHERE id = $1",
            item,
            status
        );
        choose(&desk, desk.seller, transfer()).await.ok();
        assert_eq!(mine(&desk, desk.seller).await["locked"], Value::Null);
    }

    for status in ["available", "returned"] {
        exec!(
            &db,
            "UPDATE event_products SET status = $2::text::event_product_status WHERE id = $1",
            item,
            status
        );
        assert_eq!(mine(&desk, desk.seller).await["locked"], "handedIn");
        let reply = choose(&desk, desk.seller, None).await;
        assert_eq!(code(&reply), "payout.handedIn");
    }
    // The team helps with a mistyped IBAN
    note(
        &desk,
        desk.seller,
        "transfer",
        account("Seller", OTHER_IBAN),
    )
    .await
    .ok();

    // Who has not chosen yet still can, but only once
    let late = seller(&desk, "Spät", 2, 10.0).await;
    assert_eq!(mine(&desk, late).await["locked"], Value::Null);
    choose(&desk, late, Some(account("Spät", IBAN))).await.ok();
    let reply = choose(&desk, late, None).await;
    assert_eq!(code(&reply), "payout.handedIn");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn bank_details_are_deleted_in_time(db: PgPool) {
    let desk = desk(&db).await;
    sell(&desk, desk.seller, 50.0).await;
    let cash = seller(&desk, "Bar", 2, 10.0).await;
    choose(&desk, cash, None).await.ok();
    let kept = async || -> (i64, i64) {
        let mut conn = db.acquire().await.unwrap();
        jobs::enqueue(&mut conn, "retention.run", &json!({}), chrono::Utc::now())
            .await
            .unwrap();
        desk.app.run_jobs().await;
        row!(
            &db,
            "SELECT (SELECT count(*) FROM payout_choices WHERE bank_details IS NOT NULL),
                    (SELECT count(*) FROM payout_payers)"
        )
    };
    choose(&desk, desk.seller, Some(account("Seller", IBAN)))
        .await
        .ok();
    end(&desk, "1 day").await;
    export(&desk, 1, 45.0, json!({})).await.ok();
    assert_eq!(kept().await, (1, 1));
    end(&desk, "91 days").await;
    assert_eq!(kept().await, (0, 0));
    // The wish for cash and the record of the file stay
    let left: (i64, i64) = row!(
        &db,
        "SELECT (SELECT count(*) FROM payout_choices), (SELECT count(*) FROM payout_exports)"
    );
    assert_eq!(left, (1, 1));

    // Switched off by the organizer: gone the same night
    end(&desk, "1 day").await;
    // The money is in a file already: only with the word that the bank did not carry it out
    desk.app
        .mutation(
            "payouts.setForSeller",
            json!({
                "eventId": desk.event, "sellerId": desk.seller, "method": "transfer",
                "account": account("Seller", IBAN), "notTransferred": true
            }),
            Some(&desk.team),
        )
        .await
        .ok();
    exec!(
        &db,
        "UPDATE events SET features = '{\"bankTransfer\": false}'"
    );
    assert_eq!(kept().await, (0, 0));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn bank_details_go_with_the_participation_and_the_account(db: PgPool) {
    let desk = desk(&db).await;
    let count = async || -> i64 { scalar!(&db, "SELECT count(*) FROM payout_choices") };
    choose(&desk, desk.seller, Some(account("Seller", IBAN)))
        .await
        .ok();
    exec!(
        &db,
        "UPDATE events SET start_date = now() + interval '1 day', end_date = now() + interval '2 days'"
    );
    let session = fixtures::session(&db, desk.seller).await;
    desk.app
        .mutation(
            "events.leaveEvent",
            json!({ "eventId": desk.event }),
            Some(&session),
        )
        .await
        .ok();
    assert_eq!(count().await, 0);

    let past = seller(&desk, "Alt", 7, 10.0).await;
    choose(&desk, past, Some(account("Alt", IBAN))).await.ok();
    end(&desk, "80 days").await;
    exec!(&db, "UPDATE event_sellers SET payout_received = true");
    let admin = fixtures::admin(&db, "Admin").await;
    let admin = fixtures::session(&db, admin).await;
    desk.app
        .mutation(
            "users.deleteUserForAdmin",
            json!({ "userId": past }),
            Some(&admin),
        )
        .await
        .ok();
    assert_eq!(count().await, 0);
}
