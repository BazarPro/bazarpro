//! Fee groups (#302): own fees for club members, helpers and other groups.

use crate::common;

use axum::http::StatusCode;
use common::desk::Desk;
use common::fixtures::{self, EventSpec};
use common::{Reply, TestApp};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

/// 10 % commission, 1 € per item; members 5 % without intake fee, helpers 0 % and up to
/// 40 items instead of 2, bakers (only by the team) 3 %.
fn groups() -> Value {
    json!({
        "intakeFee": 1,
        "maxItemsPerSeller": 2,
        "photosOptional": true,
        "volunteerPlan": true,
        "itemRegistrationEndsAt": fixtures::ITEMS_UNTIL_THE_END,
        "feeGroups": [
            { "id": "members", "label": "Vereinsmitglieder", "commission": 5,
              "assignment": "selfDeclared", "proofHint": "Ausweis zeigen" },
            { "id": "helpers", "label": "Helfer", "commission": 0,
              "maxItemsPerSeller": 40, "assignment": "helpers" },
            { "id": "bakers", "label": "Kuchenspender", "commission": 3,
              "assignment": "manual" }
        ]
    })
}

struct Market {
    app: TestApp,
    db: PgPool,
    event: Uuid,
    organizer: String,
}

impl Market {
    async fn new(db: PgPool) -> Self {
        let app = TestApp::new(db.clone());
        let organizer = fixtures::user(&db, "Orga").await;
        let event = fixtures::event(
            &db,
            EventSpec {
                start_hours: -1,
                end_hours: 5,
                commission: 10,
                features: groups(),
                ..EventSpec::new("Fahrradbörse", organizer)
            },
        )
        .await;
        Self {
            organizer: fixtures::session(&db, organizer).await,
            app,
            db,
            event,
        }
    }

    async fn join(&self, name: &str, group: Option<&str>) -> (Uuid, String) {
        let user = fixtures::user(&self.db, name).await;
        let session = fixtures::session(&self.db, user).await;
        self.app
            .mutation(
                "eventSeller.joinEvent",
                json!({ "eventId": self.event, "feeGroupId": group }),
                Some(&session),
            )
            .await
            .ok();
        (user, session)
    }

    async fn announced(&self, seller: Uuid, title: &str, price: f64) -> (Uuid, Uuid) {
        let product = fixtures::product(&self.db, seller, title, price).await;
        let relation = fixtures::event_product(&self.db, self.event, product, "announced").await;
        (product, relation)
    }

    async fn accept(&self, relation: Uuid, session: &str) -> Reply {
        self.app
            .mutation(
                "eventProducts.updateProductStatus",
                json!({ "eventProductId": relation, "status": "available" }),
                Some(session),
            )
            .await
    }

    async fn team(&self, name: &str, seller: Uuid, session: &str) -> Reply {
        self.app
            .mutation(
                name,
                json!({ "eventId": self.event, "sellerId": seller }),
                Some(session),
            )
            .await
    }

    async fn vendor(&self, seller: Uuid) -> Value {
        let vendors = self
            .app
            .query(
                "eventRoles.getVendorsForEvent",
                json!({ "eventId": self.event }),
                Some(&self.organizer),
            )
            .await
            .ok();
        vendors.body["value"]
            .as_array()
            .unwrap()
            .iter()
            .find(|vendor| vendor["_id"] == json!(seller))
            .cloned()
            .unwrap()
    }

    async fn my_group(&self, session: &str) -> Value {
        self.app
            .query(
                "feeGroups.getMyFeeGroup",
                json!({ "eventId": self.event }),
                Some(session),
            )
            .await
            .body["value"]
            .clone()
    }

    async fn sell(&self, relation: Uuid) {
        self.app
            .sell(json!({ "eventProductId": relation }), &self.organizer)
            .await
            .ok();
    }

    async fn commission(&self, product: Uuid) -> f64 {
        scalar!(
            &self.db,
            "SELECT commission_amount::float8 FROM purchases WHERE product_id = $1",
            product
        )
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_self_declared_group_is_checked_before_the_first_item(db: PgPool) {
    let m = Market::new(db.clone()).await;
    let (seller, session) = m.join("Mitglied", Some("members")).await;
    assert_eq!(
        m.my_group(&session).await,
        json!({ "chosen": "members", "applied": "members", "pending": true, "locked": false })
    );
    let (product, relation) = m.announced(seller, "Rennrad", 200.0).await;

    // The intake asks for the proof first, for one item and for all at once
    let refused = m.accept(relation, &m.organizer).await;
    assert_eq!(
        refused.body["code"], "feeGroup.unconfirmed",
        "{}",
        refused.body
    );
    let all = m
        .app
        .mutation(
            "eventProducts.markAllVendorProductsAvailable",
            json!({ "eventId": m.event, "vendorId": seller }),
            Some(&m.organizer),
        )
        .await;
    assert_eq!(all.body["code"], "feeGroup.unconfirmed");
    let vendor = m.vendor(seller).await;
    assert_eq!(vendor["feeGroup"]["label"], "Vereinsmitglieder");
    assert_eq!(vendor["feeGroup"]["pending"], true);

    // A helper with the intake right confirms
    let helper = fixtures::user(&db, "Helferin").await;
    fixtures::role(&db, m.event, helper, "seller").await;
    fixtures::role(&db, m.event, helper, "coorganizer").await;
    let helper_session = fixtures::session(&db, helper).await;
    m.team("feeGroups.confirmFeeGroup", seller, &helper_session)
        .await
        .ok();
    assert_eq!(m.vendor(seller).await["feeGroup"]["pending"], false);
    m.accept(relation, &helper_session).await.ok();

    // The seller can no longer change it
    let changed = m
        .app
        .mutation(
            "feeGroups.chooseFeeGroup",
            json!({ "eventId": m.event, "groupId": null }),
            Some(&session),
        )
        .await;
    assert_eq!(changed.body["code"], "feeGroup.decided");

    // 5 % of 200 €, no intake fee
    m.sell(relation).await;
    assert_eq!(m.commission(product).await, 10.0);
    let vendor = m.vendor(seller).await;
    assert_eq!(vendor["intakeFee"]["total"], json!(0.0), "{vendor}");
    assert_eq!(vendor["payout"], json!(190.0));
    let sales = m
        .app
        .query("purchases.getMySales", json!({}), Some(&session))
        .await;
    let event = &sales.body["value"][0]["event"];
    assert_eq!(event["commissionPercent"], json!(5.0), "{event}");
    assert_eq!(event["feeGroup"], "Vereinsmitglieder");

    // The payout keeps the group
    m.app
        .mutation(
            "eventSeller.settleVendor",
            json!({ "eventId": m.event, "vendorUserId": seller }),
            Some(&m.organizer),
        )
        .await
        .ok();
    let label: Option<String> = scalar!(
        &db,
        "SELECT fee_group_label FROM event_sellers WHERE event_id = $1 AND user_id = $2",
        m.event,
        seller
    );
    assert_eq!(label.as_deref(), Some("Vereinsmitglieder"));
    // The rate as settled, even when the group changes afterwards
    exec!(
        &db,
        "UPDATE events SET features = jsonb_set(features, '{feeGroups,0,commission}', '7')
         WHERE id = $1",
        m.event
    );
    assert_eq!(m.vendor(seller).await["commissionPercent"], json!(5.0));
    let sales = m
        .app
        .query("purchases.getMySales", json!({}), Some(&session))
        .await;
    assert_eq!(
        sales.body["value"][0]["event"]["commissionPercent"],
        json!(5.0)
    );
    let export = m
        .app
        .query(
            "settlement.getExport",
            json!({ "eventId": m.event }),
            Some(&m.organizer),
        )
        .await;
    assert_eq!(export.body["value"]["event"]["feeGroups"], true);
    assert_eq!(
        export.body["value"]["sellers"][0]["feeGroup"],
        "Vereinsmitglieder"
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn without_proof_the_bazaars_fees_apply(db: PgPool) {
    let m = Market::new(db.clone()).await;
    let (seller, session) = m.join("Kein Mitglied", Some("members")).await;
    let (product, relation) = m.announced(seller, "Kinderrad", 50.0).await;
    // Only the event team decides
    let by_seller = m.team("feeGroups.removeFeeGroup", seller, &session).await;
    assert_eq!(by_seller.status, StatusCode::FORBIDDEN);
    m.team("feeGroups.removeFeeGroup", seller, &m.organizer)
        .await
        .ok();
    assert_eq!(m.vendor(seller).await["feeGroup"], Value::Null);
    let group = m.my_group(&session).await;
    assert_eq!(group["chosen"], Value::Null, "{group}");
    assert_eq!(group["locked"], true);
    // Choosing again is not possible after the team decided
    let again = m
        .app
        .mutation(
            "feeGroups.chooseFeeGroup",
            json!({ "eventId": m.event, "groupId": "members" }),
            Some(&session),
        )
        .await;
    assert_eq!(again.body["code"], "feeGroup.decided");
    assert_eq!(
        m.accept(relation, &m.organizer).await.status,
        StatusCode::OK
    );
    m.sell(relation).await;
    assert_eq!(m.commission(product).await, 5.0);
    assert_eq!(m.vendor(seller).await["intakeFee"]["total"], json!(1.0));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn sellers_choose_only_self_declared_groups_until_the_intake(db: PgPool) {
    let m = Market::new(db.clone()).await;
    let user = fixtures::user(&db, "Schlau").await;
    let session = fixtures::session(&db, user).await;
    let helpers = m
        .app
        .mutation(
            "eventSeller.joinEvent",
            json!({ "eventId": m.event, "feeGroupId": "helpers" }),
            Some(&session),
        )
        .await;
    assert_eq!(helpers.body["code"], "feeGroup.unknown");
    // Groups only the team hands out cannot be chosen either
    let bakers = m
        .app
        .mutation(
            "eventSeller.joinEvent",
            json!({ "eventId": m.event, "feeGroupId": "bakers" }),
            Some(&session),
        )
        .await;
    assert_eq!(bakers.body["code"], "feeGroup.unknown");

    let (seller, session) = m.join("Später", None).await;
    let choose = |group: Value| {
        let (app, session) = (&m.app, session.clone());
        async move {
            app.mutation(
                "feeGroups.chooseFeeGroup",
                json!({ "eventId": m.event, "groupId": group }),
                Some(&session),
            )
            .await
        }
    };
    assert_eq!(choose(json!("members")).await.status, StatusCode::OK);
    assert_eq!(m.my_group(&session).await["pending"], true);
    assert_eq!(choose(Value::Null).await.status, StatusCode::OK);
    assert_eq!(m.my_group(&session).await["chosen"], Value::Null);
    // Without a group nothing stops the intake; afterwards the choice is fixed
    let (_, relation) = m.announced(seller, "Laufrad", 20.0).await;
    assert_eq!(
        m.accept(relation, &m.organizer).await.status,
        StatusCode::OK
    );
    assert_eq!(
        choose(json!("members")).await.body["code"],
        "feeGroup.locked"
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_group_only_the_team_hands_out(db: PgPool) {
    let m = Market::new(db.clone()).await;
    let (seller, session) = m.join("Bäcker", None).await;
    let chosen = m
        .app
        .mutation(
            "feeGroups.chooseFeeGroup",
            json!({ "eventId": m.event, "groupId": "bakers" }),
            Some(&session),
        )
        .await;
    assert_eq!(chosen.body["code"], "feeGroup.unknown");
    m.app
        .mutation(
            "feeGroups.assignFeeGroup",
            json!({ "eventId": m.event, "sellerId": seller, "groupId": "bakers" }),
            Some(&m.organizer),
        )
        .await
        .ok();
    // Put in by the team: nothing left to check at the intake
    let group = &m.vendor(seller).await["feeGroup"];
    assert_eq!(group["label"], "Kuchenspender", "{group}");
    assert_eq!(group["pending"], false);
    assert_eq!(m.my_group(&session).await["applied"], "bakers");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn helpers_are_in_their_group_while_they_have_the_role(db: PgPool) {
    let desk = Desk::new(db.clone(), groups()).await;
    fixtures::event_seller(&db, desk.event, desk.seller, 1, false).await;
    let (product, relation) = desk.item("Mountainbike", 300.0).await;
    desk.sell(json!({ "eventProductId": relation })).await;
    assert_eq!(desk.purchase(product).await.unwrap().1, 30.0);

    // Made a helper after the sale: the sale is booked anew at 0 %
    desk.app
        .mutation(
            "eventRoles.addCoOrganizerForEvent",
            json!({ "eventId": desk.event, "userId": desk.seller, "permissions": [] }),
            Some(&desk.team),
        )
        .await
        .ok();
    assert_eq!(desk.purchase(product).await.unwrap().1, 0.0);
    let vendors = desk
        .app
        .query(
            "eventRoles.getVendorsForEvent",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await;
    let vendor = &vendors.body["value"][0];
    assert_eq!(vendor["feeGroup"]["label"], "Helfer", "{vendor}");
    assert_eq!(vendor["feeGroup"]["byRole"], true);
    // No commission, and the helper group has no intake fee
    assert_eq!(vendor["payout"], json!(300.0));

    // Without the role again: the bazaar's fees
    desk.app
        .mutation(
            "eventRoles.removeCoOrganizerForEvent",
            json!({ "eventId": desk.event, "userId": desk.seller }),
            Some(&desk.team),
        )
        .await
        .ok();
    assert_eq!(desk.purchase(product).await.unwrap().1, 30.0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_least_commission_follows_the_group(db: PgPool) {
    let mut features = groups();
    features["minCommission"] = json!(0.5);
    let desk = Desk::new(db.clone(), features).await;
    fixtures::event_seller(&db, desk.event, desk.seller, 1, false).await;
    let (product, relation) = desk.item("Fahrradklingel", 2.0).await;
    desk.sell(json!({ "eventProductId": relation })).await;
    assert_eq!(desk.purchase(product).await.unwrap().1, 0.5);
    let applied = || async {
        let applied: bool = scalar!(
            &db,
            "SELECT min_commission_applied FROM purchases WHERE product_id = $1",
            product
        );
        applied
    };
    assert!(applied().await);

    // Helpers pay 0 % and have no least commission of their own
    for (mutation, args, commission) in [
        (
            "eventRoles.addCoOrganizerForEvent",
            json!({ "eventId": desk.event, "userId": desk.seller, "permissions": [] }),
            0.0,
        ),
        (
            "eventRoles.removeCoOrganizerForEvent",
            json!({ "eventId": desk.event, "userId": desk.seller }),
            0.5,
        ),
    ] {
        desk.app
            .mutation(mutation, args, Some(&desk.team))
            .await
            .ok();
        assert_eq!(desk.purchase(product).await.unwrap().1, commission);
        assert_eq!(applied().await, commission > 0.0);
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_organizer_puts_sellers_in_a_group_by_hand(db: PgPool) {
    let m = Market::new(db.clone()).await;
    let (seller, session) = m.join("Kuchenbäckerin", None).await;
    let assign = |group: Value, session: String| {
        let app = &m.app;
        async move {
            app.mutation(
                "feeGroups.assignFeeGroup",
                json!({ "eventId": m.event, "sellerId": seller, "groupId": group }),
                Some(&session),
            )
            .await
        }
    };
    // Helpers may confirm at the intake, but not hand out groups
    let helper = fixtures::user(&db, "Helfer").await;
    fixtures::role(&db, m.event, helper, "seller").await;
    fixtures::role(&db, m.event, helper, "coorganizer").await;
    let helper = fixtures::session(&db, helper).await;
    assert_eq!(
        assign(json!("helpers"), helper).await.body["code"],
        "feeGroup.organizerOnly"
    );
    assert_eq!(
        assign(json!("unknown"), m.organizer.clone()).await.body["code"],
        "feeGroup.unknown"
    );
    assign(json!("helpers"), m.organizer.clone()).await.ok();
    let group = &m.vendor(seller).await["feeGroup"];
    assert_eq!(group["label"], "Helfer", "{group}");
    assert_eq!(group["byRole"], false);
    assert_eq!(group["pending"], false);
    assert_eq!(m.my_group(&session).await["applied"], "helpers");

    // The group's item limit: 40 instead of 2
    for n in 0..3 {
        let product = fixtures::product(&db, seller, &format!("Rad {n}"), 10.0).await;
        m.app
            .mutation(
                "eventProducts.addProductToEvent",
                json!({ "eventId": m.event, "productId": product }),
                Some(&session),
            )
            .await
            .ok();
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn groups_are_checked_when_saved(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let session = fixtures::session(&db, organizer).await;
    let id = fixtures::event(&db, EventSpec::new("Basar", organizer)).await;
    let args = crate::events::edit_args(&app, &session, id).await;
    let save = |groups: Value| {
        let mut args = args.clone();
        args["features"] = json!({ "feeGroups": groups });
        let (app, session) = (&app, session.clone());
        async move {
            app.mutation("events.editEvent", args, Some(&session))
                .await
                .body
        }
    };
    let group = |label: &str, commission: f64| {
        json!({ "id": label.trim().to_lowercase().replace(' ', "-") + "x", "label": label, "commission": commission,
                "assignment": "selfDeclared" })
    };
    assert_eq!(
        save(json!([group(" ", 5.0)])).await["code"],
        "event.feeGroupLabel"
    );
    assert_eq!(
        save(json!([group("Mitglieder", 120.0)])).await["code"],
        "event.feeGroupCommission"
    );
    // Helpers are in their group by role: one such group only
    let mut helpers = group("Helfer", 0.0);
    helpers["assignment"] = json!("helpers");
    let mut more_helpers = group("Aufbauhelfer", 2.0);
    more_helpers["assignment"] = json!("helpers");
    assert_eq!(
        save(json!([helpers.clone(), more_helpers])).await["code"],
        "event.feeGroupHelpersTwice"
    );
    // At most 8 groups per bazaar, the one for helpers not counted
    let many: Vec<Value> = ["A", "B", "C", "D", "E", "F", "G", "H", "I"]
        .iter()
        .map(|label| group(label, 5.0))
        .collect();
    assert_eq!(save(json!(many)).await["code"], "event.feeGroupsTooMany");
    let mut eight = many[..8].to_vec();
    eight.push(helpers.clone());
    assert_eq!(save(json!(eight)).await["value"], Value::Null);
    let mut twice = group("mitglieder", 5.0);
    twice["id"] = json!("other");
    assert_eq!(
        save(json!([group("Mitglieder", 5.0), twice])).await["code"],
        "event.feeGroupLabelTwice"
    );
    let mut fine = group("Mitglieder", 4.999);
    fine["proofHint"] = json!("  Ausweis zeigen ");
    fine["intakeFee"] = json!(0);
    assert_eq!(save(json!([fine])).await["value"], Value::Null);
    let event = app
        .query("events.getEvent", json!({ "id": id }), Some(&session))
        .await
        .body["value"]
        .clone();
    assert_eq!(
        event["features"]["feeGroups"],
        json!([{ "id": "mitgliederx", "label": "Mitglieder", "commission": 5.0,
                 "assignment": "selfDeclared", "proofHint": "Ausweis zeigen" }])
    );
    // An older app leaves them out: they stay
    let mut older = args.clone();
    older["features"] = json!({});
    let kept = app
        .mutation("events.editEvent", older, Some(&session))
        .await;
    assert_eq!(kept.body["value"], Value::Null, "{}", kept.body);
    let event = app
        .query("events.getEvent", json!({ "id": id }), Some(&session))
        .await
        .body["value"]
        .clone();
    assert_eq!(event["features"]["feeGroups"][0]["id"], "mitgliederx");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn after_the_first_seller_groups_only_get_cheaper(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let session = fixtures::session(&db, organizer).await;
    let members = |commission: f64| {
        json!({ "id": "members", "label": "Mitglieder", "commission": commission,
                "assignment": "selfDeclared" })
    };
    let id = fixtures::event(
        &db,
        EventSpec {
            features: json!({ "feeGroups": [members(5.0)] }),
            ..EventSpec::new("Basar", organizer)
        },
    )
    .await;
    fixtures::role(&db, id, fixtures::user(&db, "Seller").await, "seller").await;
    let args = crate::events::edit_args(&app, &session, id).await;
    let save = |groups: Value| {
        let mut args = args.clone();
        args["features"] = json!({ "feeGroups": groups });
        let (app, session) = (&app, session.clone());
        async move {
            app.mutation("events.editEvent", args, Some(&session))
                .await
                .body
        }
    };
    assert_eq!(
        save(json!([members(6.0)])).await["code"],
        "event.feeGroupsOnlyLower"
    );
    assert_eq!(save(json!([])).await["code"], "event.feeGroupsOnlyLower");
    let mut helpers = members(5.0);
    helpers["assignment"] = json!("helpers");
    assert_eq!(
        save(json!([helpers])).await["code"],
        "event.feeGroupsOnlyLower"
    );
    // Cheaper, renamed and a new group are fine
    let mut cheaper = members(3.0);
    cheaper["label"] = json!("Vereinsmitglieder");
    let new = json!({ "id": "kids", "label": "Schüler", "commission": 0,
                      "assignment": "selfDeclared" });
    assert_eq!(save(json!([cheaper, new])).await["value"], Value::Null);
    // A new helper group applies to the registered helpers at once: not dearer than the
    // bazaar's 10 %
    let helpers = |commission: f64| {
        json!({ "id": "helpers", "label": "Helfer", "commission": commission,
                "assignment": "helpers" })
    };
    assert_eq!(
        save(json!([members(3.0), helpers(20.0)])).await["code"],
        "event.helperGroupDearer"
    );
    assert_eq!(
        save(json!([members(3.0), helpers(0.0)])).await["value"],
        Value::Null
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_unchecked_group_does_not_count_when_the_helper_role_goes(db: PgPool) {
    let m = Market::new(db.clone()).await;
    let (seller, _) = m.join("Helfendes Mitglied", Some("members")).await;
    m.app
        .mutation(
            "eventRoles.addCoOrganizerForEvent",
            json!({ "eventId": m.event, "userId": seller, "permissions": [] }),
            Some(&m.organizer),
        )
        .await
        .ok();
    // As helper the helper group applies: nothing to check at the intake
    let (product, relation) = m.announced(seller, "Tandem", 100.0).await;
    m.accept(relation, &m.organizer).await.ok();
    m.sell(relation).await;
    assert_eq!(m.commission(product).await, 0.0);

    // Without the role: the bazaar's 10 %, not the 5 % of the group nobody checked
    m.app
        .mutation(
            "eventRoles.removeCoOrganizerForEvent",
            json!({ "eventId": m.event, "userId": seller }),
            Some(&m.organizer),
        )
        .await
        .ok();
    assert_eq!(m.commission(product).await, 10.0);
    let vendor = m.vendor(seller).await;
    assert_eq!(vendor["feeGroup"]["pending"], true, "{vendor}");
    assert_eq!(vendor["commissionPercent"], json!(10.0));
    // Once the team saw the proof
    m.team("feeGroups.confirmFeeGroup", seller, &m.organizer)
        .await
        .ok();
    assert_eq!(m.commission(product).await, 5.0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_intake_only_decides_on_groups_still_to_be_checked(db: PgPool) {
    let m = Market::new(db.clone()).await;
    let helper = fixtures::user(&db, "Helfer").await;
    fixtures::role(&db, m.event, helper, "seller").await;
    fixtures::role(&db, m.event, helper, "coorganizer").await;
    let helper = fixtures::session(&db, helper).await;

    // Put in by the organizer: helpers cannot take it away or confirm it
    let (baker, _) = m.join("Bäcker", None).await;
    m.app
        .mutation(
            "feeGroups.assignFeeGroup",
            json!({ "eventId": m.event, "sellerId": baker, "groupId": "bakers" }),
            Some(&m.organizer),
        )
        .await
        .ok();
    for action in ["feeGroups.removeFeeGroup", "feeGroups.confirmFeeGroup"] {
        let refused = m.team(action, baker, &helper).await;
        assert_eq!(refused.status, StatusCode::FORBIDDEN, "{}", refused.body);
        assert_eq!(refused.body["code"], "feeGroup.decidedOrganizerOnly");
    }
    assert_eq!(m.vendor(baker).await["feeGroup"]["label"], "Kuchenspender");
    // The organizer may
    m.team("feeGroups.removeFeeGroup", baker, &m.organizer)
        .await
        .ok();

    // Without a group there is nothing to take away, and the seller may still choose one
    let (seller, session) = m.join("Ohne", None).await;
    let none = m.team("feeGroups.removeFeeGroup", seller, &helper).await;
    assert_eq!(none.body["code"], "feeGroup.none", "{}", none.body);
    m.app
        .mutation(
            "feeGroups.chooseFeeGroup",
            json!({ "eventId": m.event, "groupId": "members" }),
            Some(&session),
        )
        .await
        .ok();
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn excluding_a_helper_books_their_sales_anew(db: PgPool) {
    let desk = Desk::new(db.clone(), groups()).await;
    fixtures::event_seller(&db, desk.event, desk.seller, 1, false).await;
    fixtures::role(&db, desk.event, desk.seller, "coorganizer").await;
    let (product, relation) = desk.item("Lastenrad", 300.0).await;
    desk.sell(json!({ "eventProductId": relation })).await;
    assert_eq!(desk.purchase(product).await.unwrap().1, 0.0);
    desk.app
        .mutation(
            "eventExclusions.exclude",
            json!({ "eventId": desk.event, "userId": desk.seller }),
            Some(&desk.team),
        )
        .await
        .ok();
    assert_eq!(desk.purchase(product).await.unwrap().1, 30.0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_cheaper_group_gives_back_what_the_desk_took_for_a_direct_sale(db: PgPool) {
    let mut features = groups();
    features["directSale"] = json!(true);
    let desk = Desk::new(db.clone(), features).await;
    fixtures::event_seller(&db, desk.event, desk.seller, 1, false).await;
    let (product, relation) = desk.item("Faltrad", 100.0).await;
    let sold = desk
        .cart(json!([{ "eventProductId": relation }]), None)
        .await
        .ok();
    assert_eq!(sold.body["value"]["taken"], json!(10.0));
    // Made a helper: 0 %, the 10 € the desk took come back with the payout
    desk.app
        .mutation(
            "eventRoles.addCoOrganizerForEvent",
            json!({ "eventId": desk.event, "userId": desk.seller, "permissions": [] }),
            Some(&desk.team),
        )
        .await
        .ok();
    let (_, commission, payout, _, _) = desk.purchase(product).await.unwrap();
    assert_eq!((commission, payout), (0.0, 10.0));
    let vendors = desk
        .app
        .query(
            "eventRoles.getVendorsForEvent",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await;
    let vendor = &vendors.body["value"][0];
    // 100 € sales − 0 € commission − 90 € kept from the buyer = 10 € payout
    assert_eq!(vendor["receivedDirectly"], json!(90.0), "{vendor}");
    assert_eq!(vendor["payout"], json!(10.0));
}

impl Market {
    async fn volunteer(&self, session: &str, action: Value) -> Reply {
        self.app
            .mutation(
                "volunteers.change",
                json!({"eventId":self.event,"action":action}),
                Some(session),
            )
            .await
    }
    /// Replaces the helper group by steps for finished shifts
    async fn steps(&self, steps: Value) {
        sqlx::query(
            "UPDATE events SET features = jsonb_set(features, '{feeGroups}',
               (SELECT COALESCE(jsonb_agg(g), '[]') FROM jsonb_array_elements(features->'feeGroups') g
                WHERE g->>'assignment' <> 'helpers') || $2) WHERE id = $1",
        )
        .bind(self.event)
        .bind(steps)
        .execute(&self.db)
        .await
        .unwrap();
    }
    async fn rights(&self, session: &str) -> Value {
        self.app
            .query(
                "eventRoles.getMyPermissionsForEvent",
                json!({"eventId":self.event}),
                Some(session),
            )
            .await
            .ok()
            .body["value"]
            .clone()
    }
    async fn set_helper(&self, name: &str, user: Uuid, permissions: Option<Value>) {
        let mut args = json!({"eventId":self.event,"userId":user});
        if let Some(permissions) = permissions {
            args["permissions"] = permissions;
        }
        self.app
            .mutation(&format!("eventRoles.{name}"), args, Some(&self.organizer))
            .await
            .ok();
    }
    async fn plan(&self, session: &str) -> Value {
        self.app
            .query(
                "volunteers.plan",
                json!({"eventId":self.event,"roster":true}),
                Some(session),
            )
            .await
            .ok()
            .body["value"]
            .clone()
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn volunteer_privacy_capacity_and_earned_fees(db: PgPool) {
    let m = Market::new(db.clone()).await;
    let (seller, a) = m.join("Anna", None).await;
    let (_, b) = m.join("Ben", None).await;
    let start = chrono::Utc::now().timestamp_millis() + 3600000;
    let task = json!({"starts":start,"ends":start+3600000,"title":"Kasse","capacity":2,"instructions":"","supplies":false,"variants":{}});
    let mut cake = task.clone();
    cake["supplies"] = json!(true);
    cake["title"] = json!("Torte");
    cake["variants"] = json!({"Apfel":1,"Birne":2});
    let add = json!({"type":"add","tasks":[task,task,cake]});
    assert_eq!(
        m.volunteer(&a, add.clone()).await.body["code"],
        "auth.forbidden"
    );
    m.volunteer(&m.organizer, add).await.ok();
    let plan = m.plan(&a).await;
    let tasks = &plan["tasks"];
    let join = |i: usize| json!({"type":"join","id":tasks[i]["id"]});
    m.volunteer(&a, join(0)).await.ok();
    assert_eq!(
        m.volunteer(&a, join(1)).await.body["code"],
        "volunteers.conflict"
    );
    let mut guest = join(0);
    guest["guest"] = json!("Gast");
    m.volunteer(&m.organizer, guest).await.ok();
    assert_eq!(
        m.volunteer(&b, join(0)).await.body["code"],
        "volunteers.conflict"
    );
    let mut supply = join(2);
    supply["variant"] = json!("Apfel");
    m.volunteer(&a, supply.clone()).await.ok();
    assert_eq!(
        m.volunteer(&b, supply).await.body["code"],
        "volunteers.conflict"
    );
    assert_eq!(m.plan(&b).await["entries"], json!([]));
    assert_eq!(
        m.plan(&m.organizer).await["entries"]
            .as_array()
            .unwrap()
            .len(),
        3
    );
    // A message to the volunteers reaches Anna; Ben did not sign up, the guest has no account
    let preview = json!({"eventId":m.event,"audience":"volunteers"});
    let preview = m
        .app
        .query(
            "broadcasts.getBroadcastPreview",
            preview,
            Some(&m.organizer),
        )
        .await
        .ok();
    assert_eq!(preview.body["value"]["recipients"], 1);
    m.steps(json!([
        step("cakes", 1, true, 3.),
        step("shifts", 1, false, 0.)
    ]))
    .await;
    let (product, relation) = m.announced(seller, "Rad", 100.).await;
    m.accept(relation, &m.organizer).await.ok();
    m.sell(relation).await;
    assert_eq!(m.commission(product).await, 10.);
    let mine = m.plan(&a).await;
    // Nobody can be put into a step by hand
    let assign = json!({"eventId":m.event,"sellerId":seller,"groupId":"shifts"});
    let assigned = m
        .app
        .mutation("feeGroups.assignFeeGroup", assign, Some(&m.organizer))
        .await;
    assert_eq!(assigned.body["code"], "feeGroup.unknown");
    for (i, fee) in [(2usize, 3.), (0, 0.)] {
        let entry = mine["entries"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["taskId"] == tasks[i]["id"])
            .unwrap();
        // A promise the team counts on changes nothing yet, being there does
        let before = m.commission(product).await;
        let confirm = json!({"type":"confirm","id":entry["id"],"confirmed":true});
        m.volunteer(&m.organizer, confirm).await.ok();
        assert_eq!(m.commission(product).await, before);
        let attend = json!({"type":"attend","id":entry["id"],"attended":true});
        assert_eq!(
            m.volunteer(&a, attend.clone()).await.body["code"],
            "auth.forbidden"
        );
        let early = m.volunteer(&m.organizer, attend.clone()).await;
        assert_eq!(early.body["code"], "volunteers.notStarted");
        exec!(
            &db,
            "UPDATE volunteer_tasks SET starts = 0 WHERE id = $1::uuid",
            entry["taskId"].as_str().unwrap()
        );
        m.volunteer(&m.organizer, attend).await.ok();
        assert_eq!(m.commission(product).await, fee);
    }
    assert_eq!(m.my_group(&a).await["applied"], "shifts");
    let vendor = m.vendor(seller).await;
    assert_eq!(vendor["feeGroup"]["label"], "shifts");
    // A step has all fees of its own, like any other group: here no intake fee of 1 €
    assert_eq!(vendor["payout"], json!(100.));
}

fn step(id: &str, minimum: u32, supplies: bool, commission: f64) -> Value {
    json!({"id":id,"label":id,"commission":commission,"assignment":"shifts",
           "minimum":minimum,"supplies":supplies})
}

fn shift(title: &str, starts: i64, permissions: Value) -> Value {
    json!({"starts":starts,"ends":starts+3_600_000,"title":title,"capacity":3,
           "instructions":"","supplies":false,"variants":{},"permissions":permissions})
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn rights_of_a_shift_need_the_release_of_the_organizer(db: PgPool) {
    let m = Market::new(db).await;
    let (anna, a) = m.join("Anna", None).await;
    let (ben, b) = m.join("Ben", None).await;
    let start = chrono::Utc::now().timestamp_millis() + 3_600_000;
    let desk = shift("Kasse", start, json!(["sale"]));
    let intake = shift("Annahme", start + 7_200_000, json!(["intake"]));
    m.volunteer(&m.organizer, json!({"type":"add","tasks":[desk, intake]}))
        .await
        .ok();
    let tasks = m.plan(&a).await["tasks"].clone();
    let join =
        |i: usize, seller: Option<Uuid>| json!({"type":"join","id":tasks[i]["id"],"seller":seller});
    let entry_of = async |user: Uuid, i: usize| -> Value {
        m.plan(&m.organizer).await["entries"]
            .as_array()
            .unwrap()
            .iter()
            .find(|e| e["userId"] == json!(user) && e["taskId"] == tasks[i]["id"])
            .cloned()
            .unwrap()
    };

    // Signing up alone gives no rights, and nobody releases themselves
    m.volunteer(&a, join(0, None)).await.ok();
    assert_eq!(m.rights(&a).await, json!([]));
    let mine = entry_of(anna, 0).await;
    let release = |released: bool| json!({"type":"release","id":mine["id"],"released":released});
    assert_eq!(
        m.volunteer(&a, release(true)).await.body["code"],
        "auth.forbidden"
    );
    m.volunteer(&m.organizer, release(true)).await.ok();
    assert_eq!(m.rights(&a).await, json!(["sale"]));
    // Such a helper pays the usual fees and has no rights in person
    let vendor = m.vendor(anna).await;
    assert_eq!(vendor["feeGroup"], Value::Null, "{vendor}");
    assert_eq!(vendor["ownPermissions"], Value::Null);
    assert_eq!(vendor["shiftPermissions"], json!(["sale"]));

    // Put down by the organizer: at once, and in addition to the rights in person
    m.set_helper("addCoOrganizerForEvent", anna, Some(json!(["return"])))
        .await;
    m.volunteer(&m.organizer, join(1, Some(anna))).await.ok();
    assert_eq!(m.rights(&a).await, json!(["intake", "sale", "return"]));
    m.set_helper("setHelperPermissions", anna, Some(json!(["payout"])))
        .await;
    assert_eq!(m.rights(&a).await, json!(["intake", "sale", "payout"]));

    // Off the shift: only its rights go. Revoked in person: those of the shift stay
    let second = entry_of(anna, 1).await["id"].clone();
    m.volunteer(&m.organizer, json!({"type":"leave","id":second}))
        .await
        .ok();
    assert_eq!(m.rights(&a).await, json!(["sale", "payout"]));
    m.set_helper("removeCoOrganizerForEvent", anna, None).await;
    assert_eq!(m.rights(&a).await, json!(["sale"]));

    // Changed rights of the shift reach who is released, not who only signed up
    m.volunteer(&b, join(0, None)).await.ok();
    let edit = |permissions: Value| json!({"type":"edit","id":tasks[0]["id"],"task":shift("Kasse", start, permissions)});
    m.volunteer(&m.organizer, edit(json!(["cashSummary"])))
        .await
        .ok();
    assert_eq!(m.rights(&a).await, json!(["cashSummary"]));
    assert_eq!(m.rights(&b).await, json!([]));

    // Taken back, and the role goes with the last right
    m.volunteer(&m.organizer, release(false)).await.ok();
    assert_eq!(m.rights(&a).await, json!([]));
    assert_eq!(m.vendor(anna).await["isHelper"], false);

    // Excluded: no rights, and the shift gives none any more
    m.volunteer(
        &m.organizer,
        json!({"type":"release","id":entry_of(ben, 0).await["id"],"released":true}),
    )
    .await
    .ok();
    assert_eq!(m.rights(&b).await, json!(["cashSummary"]));
    m.app
        .mutation(
            "eventExclusions.exclude",
            json!({"eventId":m.event,"userId":ben}),
            Some(&m.organizer),
        )
        .await
        .ok();
    m.volunteer(&m.organizer, edit(json!(["sale"]))).await.ok();
    assert_eq!(m.rights(&b).await, json!([]));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_invited_helper_with_a_shift_has_all_rights(db: PgPool) {
    let m = Market::new(db.clone()).await;
    let (anna, a) = m.join("Anna", None).await;
    let start = chrono::Utc::now().timestamp_millis() + 3_600_000;
    let tasks = [shift("Kasse", start, json!(["sale"]))];
    m.volunteer(&m.organizer, json!({"type":"add","tasks":tasks}))
        .await
        .ok();
    let id = m.plan(&a).await["tasks"][0]["id"].clone();
    m.volunteer(&m.organizer, json!({"type":"join","id":id,"seller":anna}))
        .await
        .ok();
    // Without a choice an appointment gives everything
    m.set_helper("addCoOrganizerForEvent", anna, None).await;
    assert_eq!(m.rights(&a).await.as_array().unwrap().len(), 6);
    // Who no longer sells still helps: the appointment and the shift stay (#471)
    m.app
        .mutation("events.leaveEvent", json!({"eventId":m.event}), Some(&a))
        .await
        .ok();
    let shifts: Vec<Vec<String>> = sqlx::query_scalar(
        "SELECT shift_permissions FROM event_roles WHERE event_id = $1 AND user_id = $2",
    )
    .bind(m.event)
    .bind(anna)
    .fetch_all(&db)
    .await
    .unwrap();
    assert_eq!(shifts, vec![vec!["sale".to_string()]]);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_plan_is_a_switch_and_helpers_pay_less_in_one_way_only(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let session = fixtures::session(&db, organizer).await;
    let id = fixtures::event(&db, EventSpec::new("Basar", organizer)).await;
    let args = crate::events::edit_args(&app, &session, id).await;
    let save = async |features: Value| {
        let mut args = args.clone();
        args["features"] = features;
        app.mutation("events.editEvent", args, Some(&session))
            .await
            .body
    };
    let change = async |action: Value| {
        app.mutation(
            "volunteers.change",
            json!({"eventId":id,"action":action}),
            Some(&session),
        )
        .await
        .body
    };
    let start = chrono::Utc::now().timestamp_millis() + 3_600_000;
    let add = json!({"type":"add","tasks":[shift("Kasse", start, json!([]))]});
    assert_eq!(change(add.clone()).await["code"], "volunteers.off");
    let steps = json!([step("one", 1, false, 5.), step("three", 3, false, 0.)]);
    assert_eq!(
        save(json!({"feeGroups":steps})).await["code"],
        "event.shiftFeesNeedPlan"
    );
    let both = json!([step("one", 1, false, 5.),
        {"id":"helpers","label":"Helfer","commission":0,"assignment":"helpers"}]);
    assert_eq!(
        save(json!({"volunteerPlan":true,"feeGroups":both})).await["code"],
        "event.helperFeesTwice"
    );
    for wrong in [
        json!([step("a", 0, false, 5.)]),
        json!([step("a", 2, false, 5.), step("b", 2, false, 3.)]),
    ] {
        assert_eq!(
            save(json!({"volunteerPlan":true,"feeGroups":wrong})).await["code"],
            "event.shiftStep"
        );
    }
    assert_eq!(
        save(json!({"volunteerPlan":true,"feeGroups":steps})).await["value"],
        Value::Null
    );
    assert_eq!(change(add).await["value"], Value::Null);
    let plan = async || {
        app.query(
            "volunteers.plan",
            json!({"eventId":id,"roster":true}),
            Some(&session),
        )
        .await
        .body["value"]
            .clone()
    };
    let task = plan().await["tasks"][0]["id"].clone();
    assert_eq!(
        change(json!({"type":"join","id":task,"guest":"Eva"})).await["value"],
        Value::Null
    );
    // Somebody relies on it now
    let off = json!({"volunteerPlan":false,"feeGroups":[]});
    assert_eq!(save(off.clone()).await["code"], "volunteers.inUse");
    // An older app does not know the switch: it stays on
    assert_eq!(save(json!({})).await["value"], Value::Null);
    let entry = plan().await["entries"][0]["id"].clone();
    change(json!({"type":"leave","id":entry})).await;
    assert_eq!(save(off).await["value"], Value::Null);
    assert_eq!(plan().await["tasks"], json!([]));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn steps_an_admin_adds_later_lower_the_sales_booked(db: PgPool) {
    let m = Market::new(db.clone()).await;
    let (seller, _) = m.join("Anna", None).await;
    let start = chrono::Utc::now().timestamp_millis() + 3_600_000;
    let tasks = [shift("Kasse", start, json!([]))];
    m.volunteer(&m.organizer, json!({"type":"add","tasks":tasks}))
        .await
        .ok();
    let id = m.plan(&m.organizer).await["tasks"][0]["id"].clone();
    m.volunteer(&m.organizer, json!({"type":"join","id":id,"seller":seller}))
        .await
        .ok();
    let entry = m.plan(&m.organizer).await["entries"][0]["id"].clone();
    exec!(&db, "UPDATE volunteer_tasks SET starts = 0");
    m.volunteer(
        &m.organizer,
        json!({"type":"attend","id":entry,"attended":true}),
    )
    .await
    .ok();
    let (product, relation) = m.announced(seller, "Rad", 100.).await;
    m.accept(relation, &m.organizer).await.ok();
    m.sell(relation).await;
    assert_eq!(m.commission(product).await, 10.);
    let mut features = groups();
    let list = features["feeGroups"].as_array_mut().unwrap();
    list.retain(|group| group["id"] != "helpers");
    list.push(step("shifts", 1, false, 2.));
    m.steps(json!([])).await;
    let admin = fixtures::admin(&db, "Admin").await;
    let admin = fixtures::session(&db, admin).await;
    let mut args = crate::events::edit_args(&m.app, &m.organizer, m.event).await;
    args["features"] = features;
    m.app
        .mutation("events.editEvent", args, Some(&admin))
        .await
        .ok();
    assert_eq!(m.commission(product).await, 2.);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn volunteer_last_place_and_withdrawal(db: PgPool) {
    let m = Market::new(db).await;
    let (_, a) = m.join("Anna", None).await;
    let (_, b) = m.join("Ben", None).await;
    let start = chrono::Utc::now().timestamp_millis() + 3600000;
    let mut task = json!({"starts":start,"ends":start+3600000,"title":"Abbau","capacity":1,"instructions":"","supplies":false,"variants":{}});
    m.volunteer(&m.organizer, json!({"type":"add","tasks":[task]}))
        .await
        .ok();
    let id = m.plan(&a).await["tasks"][0]["id"].clone();
    let join = json!({"type":"join","id":id});
    let (one, two) = tokio::join!(m.volunteer(&a, join.clone()), m.volunteer(&b, join));
    let (winner, other) = if one.status == StatusCode::OK {
        assert_eq!(two.body["code"], "volunteers.conflict");
        (&a, &b)
    } else {
        two.ok();
        assert_eq!(one.body["code"], "volunteers.conflict");
        (&b, &a)
    };
    let plan = m.plan(winner).await;
    assert_eq!(plan["tasks"][0]["taken"], 1);
    let leave = json!({"type":"leave","id":plan["entries"][0]["id"]});
    assert_eq!(
        m.volunteer(other, leave.clone()).await.body["code"],
        "volunteers.conflict"
    );
    task["capacity"] = json!(2);
    m.volunteer(&m.organizer, json!({"type":"edit","id":id,"task":task}))
        .await
        .ok();
    task["starts"] = json!(start + 60000);
    assert_eq!(
        m.volunteer(&m.organizer, json!({"type":"edit","id":id,"task":task}))
            .await
            .body["code"],
        "volunteers.conflict"
    );
    m.volunteer(winner, leave).await.ok();
    m.volunteer(&m.organizer, json!({"type":"delete","id":id}))
        .await
        .ok();
    assert_eq!(m.plan(winner).await["tasks"], json!([]));
}

impl Market {
    /// `name` for several sellers at once
    async fn many(&self, name: &str, sellers: &[Uuid], group: Value, session: &str) -> Reply {
        let args = json!({ "eventId": self.event, "sellerIds": sellers, "groupId": group });
        if name == "feeGroups.previewAssignment" {
            self.app.query(name, args, Some(session)).await
        } else {
            self.app.mutation(name, args, Some(session)).await
        }
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn several_sellers_get_a_group_at_once_with_the_same_checks(db: PgPool) {
    let m = Market::new(db.clone()).await;
    let (plain, _) = m.join("Neu", None).await;
    let (sold, _) = m.join("Mit Verkauf", None).await;
    let (waiting, _) = m.join("Ungeprüft", Some("members")).await;
    let (member, _) = m.join("Mitglied", None).await;
    let (paid, _) = m.join("Abgerechnet", None).await;
    let (helper, _) = m.join("Helferin", None).await;
    let stranger = fixtures::user(&db, "Fremd").await;
    fixtures::role(&db, m.event, helper, "coorganizer").await;
    m.app
        .mutation(
            "feeGroups.assignFeeGroup",
            json!({ "eventId": m.event, "sellerId": member, "groupId": "members" }),
            Some(&m.organizer),
        )
        .await
        .ok();
    let (product, relation) = m.announced(sold, "Rad", 100.0).await;
    m.accept(relation, &m.organizer).await.ok();
    m.sell(relation).await;
    let (paid_product, relation) = m.announced(paid, "Roller", 100.0).await;
    m.accept(relation, &m.organizer).await.ok();
    m.sell(relation).await;
    m.app
        .mutation(
            "eventSeller.settleVendor",
            json!({ "eventId": m.event, "vendorUserId": paid }),
            Some(&m.organizer),
        )
        .await
        .ok();

    // The same seller twice counts once
    let all = [
        plain, sold, waiting, member, paid, helper, stranger, plain, paid,
    ];
    let expected = json!({
        "changed": [
            { "sellerId": plain },
            { "sellerId": sold },
            // Cheaper by the role: stays in effect
            { "sellerId": helper, "applies": "Helfer" },
        ],
        "skipped": [
            { "sellerId": waiting, "reason": "proofPending" },
            { "sellerId": member, "reason": "unchanged" },
            { "sellerId": paid, "reason": "paidOut" },
            { "sellerId": stranger, "reason": "notSeller" },
        ],
    });
    let preview = m
        .many(
            "feeGroups.previewAssignment",
            &all,
            json!("members"),
            &m.organizer,
        )
        .await
        .ok();
    assert_eq!(preview.body["value"], expected);
    // Looking changes nothing
    assert_eq!(m.vendor(plain).await.get("feeGroup"), None);
    assert_eq!(m.commission(product).await, 10.0);

    let done = m
        .many(
            "feeGroups.assignFeeGroupToSellers",
            &all,
            json!("members"),
            &m.organizer,
        )
        .await
        .ok();
    assert_eq!(done.body["value"], expected);
    assert_eq!(m.vendor(plain).await["feeGroup"]["pending"], false);
    // Booked anew at 5 %, the settled one not
    assert_eq!(m.commission(product).await, 5.0);
    assert_eq!(m.commission(paid_product).await, 10.0);
    // The proof is still to be seen, the helper keeps the helpers' fees
    assert_eq!(m.vendor(waiting).await["feeGroup"]["pending"], true);
    let group = m.vendor(helper).await["feeGroup"].clone();
    assert_eq!(group["label"], "Helfer", "{group}");

    // Once more there is nothing left to change
    let again = m
        .many(
            "feeGroups.assignFeeGroupToSellers",
            &[plain, sold],
            json!("members"),
            &m.organizer,
        )
        .await
        .ok();
    assert_eq!(again.body["value"]["changed"], json!([]));
    // Out of the group again
    m.many(
        "feeGroups.assignFeeGroupToSellers",
        &[sold],
        Value::Null,
        &m.organizer,
    )
    .await
    .ok();
    assert_eq!(m.commission(product).await, 10.0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn assigning_several_sellers_is_for_organizers_and_real_groups(db: PgPool) {
    let m = Market::new(db.clone()).await;
    let (seller, _) = m.join("Neu", None).await;
    let helper = fixtures::user(&db, "Helfer").await;
    fixtures::role(&db, m.event, helper, "coorganizer").await;
    let helper = fixtures::session(&db, helper).await;
    m.steps(json!([step("shifts", 1, false, 0.)])).await;
    for name in [
        "feeGroups.previewAssignment",
        "feeGroups.assignFeeGroupToSellers",
    ] {
        for (session, group, code) in [
            (&helper, "shifts", "feeGroup.organizerOnly"),
            (&m.organizer, "unknown", "feeGroup.unknown"),
            // Earned by helping, never handed out
            (&m.organizer, "shifts", "feeGroup.unknown"),
        ] {
            let refused = m.many(name, &[seller], json!(group), session).await;
            assert_eq!(refused.body["code"], code, "{name} {group}");
        }
        let many: Vec<Uuid> = (0..1001).map(|_| Uuid::new_v4()).collect();
        let refused = m.many(name, &many, Value::Null, &m.organizer).await;
        assert_eq!(refused.body["code"], "feeGroup.tooMany", "{name}");
    }
}

/// Settling and assigning at the same moment: whichever is first, the group kept with a
/// settlement is the one its amounts were computed with.
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn assigning_several_sellers_while_one_is_settled(db: PgPool) {
    let m = Market::new(db.clone()).await;
    let mut sellers = Vec::new();
    let mut products = Vec::new();
    for n in 0..4 {
        let (seller, _) = m.join(&format!("Verkäufer {n}"), None).await;
        let (product, relation) = m.announced(seller, "Rad", 100.0).await;
        m.accept(relation, &m.organizer).await.ok();
        m.sell(relation).await;
        sellers.push(seller);
        products.push(product);
    }
    let settle = |seller: Uuid| {
        m.app.mutation(
            "eventSeller.settleVendor",
            json!({ "eventId": m.event, "vendorUserId": seller }),
            Some(&m.organizer),
        )
    };
    let assign = m.many(
        "feeGroups.assignFeeGroupToSellers",
        &sellers,
        json!("bakers"),
        &m.organizer,
    );
    let (assigned, a, b) = tokio::join!(assign, settle(sellers[0]), settle(sellers[1]));
    let assigned = assigned.ok();
    a.ok();
    b.ok();
    for (seller, product) in sellers.iter().zip(products) {
        let changed = assigned.body["value"]["changed"]
            .as_array()
            .unwrap()
            .iter()
            .any(|entry| entry["sellerId"] == json!(seller));
        let expected = if changed { 3.0 } else { 10.0 };
        assert_eq!(m.commission(product).await, expected);
        let vendor = m.vendor(*seller).await;
        assert_eq!(vendor["commissionPercent"], json!(expected), "{vendor}");
    }
}
