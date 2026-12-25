//! What a helper may do at the bazaar, chosen by the organizer per helper (#47).

use crate::common;

use axum::http::StatusCode;
use common::fixtures::{self, EventSpec};
use common::{Reply, TestApp};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

const ALL: [&str; 6] = [
    "intake",
    "sale",
    "return",
    "payout",
    "cashSummary",
    "sellerData",
];

/// A running bazaar with an organizer, a seller and a helper.
struct Team {
    app: TestApp,
    db: PgPool,
    event: Uuid,
    seller: Uuid,
    helper: Uuid,
    as_organizer: String,
    as_helper: String,
}

impl Team {
    async fn new(db: PgPool) -> Self {
        let app = TestApp::new(db.clone());
        let organizer = fixtures::user(&db, "Orga").await;
        let seller = fixtures::user(&db, "Seller").await;
        let helper = fixtures::user(&db, "Helfer").await;
        let event = fixtures::event(
            &db,
            EventSpec {
                start_hours: -1,
                end_hours: 5,
                ..EventSpec::new("Basar", organizer)
            },
        )
        .await;
        fixtures::role(&db, event, seller, "seller").await;
        fixtures::role(&db, event, helper, "seller").await;
        fixtures::role(&db, event, helper, "coorganizer").await;
        Self {
            as_organizer: fixtures::session(&db, organizer).await,
            as_helper: fixtures::session(&db, helper).await,
            app,
            db,
            event,
            seller,
            helper,
        }
    }

    async fn allow(&self, permissions: &[&str]) {
        self.app
            .mutation(
                "eventRoles.setHelperPermissions",
                json!({ "eventId": self.event, "userId": self.helper, "permissions": permissions }),
                Some(&self.as_organizer),
            )
            .await
            .ok();
    }

    async fn item(&self, status: &str) -> Uuid {
        let product = fixtures::product(&self.db, self.seller, "Ski", 20.0).await;
        fixtures::event_product(&self.db, self.event, product, status).await
    }

    async fn my_permissions(&self, session: &str) -> Value {
        self.app
            .query(
                "eventRoles.getMyPermissionsForEvent",
                json!({ "eventId": self.event }),
                Some(session),
            )
            .await
            .body["value"]
            .clone()
    }

    /// The helper does what needs the permission, on fresh data each time.
    async fn act(&self, permission: &str) -> Reply {
        let session = Some(self.as_helper.as_str());
        match permission {
            "intake" => {
                let relation = self.item("announced").await;
                self.app
                    .mutation(
                        "eventProducts.updateProductStatus",
                        json!({ "eventProductId": relation, "status": "available" }),
                        session,
                    )
                    .await
            }
            "sale" => {
                let relation = self.item("available").await;
                self.app
                    .mutation(
                        "purchases.sellProduct",
                        json!({ "eventProductId": relation }),
                        session,
                    )
                    .await
            }
            "return" => {
                self.item("available").await;
                self.app
                    .mutation(
                        "eventProducts.markAllVendorProductsReturned",
                        json!({ "eventId": self.event, "vendorId": self.seller }),
                        session,
                    )
                    .await
            }
            "payout" => {
                let reply = self
                    .app
                    .mutation(
                        "eventSeller.markVendorPayoutReceived",
                        json!({ "eventId": self.event, "vendorUserId": self.seller }),
                        session,
                    )
                    .await;
                // Paid out again for the next round
                exec!(&self.db, "UPDATE event_sellers SET payout_received = false");
                reply
            }
            "cashSummary" => {
                self.app
                    .query(
                        "events.getEventFinancialSummary",
                        json!({ "eventId": self.event }),
                        session,
                    )
                    .await
            }
            "sellerData" => {
                self.app
                    .query(
                        "sellerRecords.getProofOfOffers",
                        json!({ "eventId": self.event }),
                        session,
                    )
                    .await
            }
            other => panic!("unknown permission {other}"),
        }
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn helpers_without_a_choice_may_do_everything(db: PgPool) {
    let team = Team::new(db).await;
    assert_eq!(team.my_permissions(&team.as_helper).await, json!(ALL));
    assert_eq!(team.my_permissions(&team.as_organizer).await, json!(ALL));
    for permission in ALL {
        let reply = team.act(permission).await;
        assert_eq!(reply.status, StatusCode::OK, "{permission}: {}", reply.body);
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn each_permission_allows_and_refuses(db: PgPool) {
    let team = Team::new(db).await;
    for permission in ALL {
        let others: Vec<&str> = ALL.into_iter().filter(|p| *p != permission).collect();
        team.allow(&others).await;
        let refused = team.act(permission).await;
        assert_eq!(refused.status, StatusCode::FORBIDDEN, "{permission}");
        assert_eq!(refused.body["code"], format!("helper.{permission}"));

        team.allow(&[permission]).await;
        let allowed = team.act(permission).await;
        assert_eq!(
            allowed.status,
            StatusCode::OK,
            "{permission}: {}",
            allowed.body
        );
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_organizer_chooses_and_sees_the_permissions(db: PgPool) {
    let team = Team::new(db.clone()).await;
    let newcomer = fixtures::user(&db, "Neu").await;
    fixtures::role(&db, team.event, newcomer, "seller").await;
    team.app
        .mutation(
            "eventRoles.addCoOrganizerForEvent",
            json!({ "eventId": team.event, "userId": newcomer, "permissions": ["sale", "intake"] }),
            Some(&team.as_organizer),
        )
        .await
        .ok();
    let as_newcomer = fixtures::session(&db, newcomer).await;
    // Stored in a fixed order, each once
    assert_eq!(
        team.my_permissions(&as_newcomer).await,
        json!(["intake", "sale"])
    );

    let vendors = team
        .app
        .query(
            "eventRoles.getVendorsForEvent",
            json!({ "eventId": team.event }),
            Some(&team.as_organizer),
        )
        .await
        .body["value"]
        .clone();
    let of = |user: Uuid| {
        vendors
            .as_array()
            .unwrap()
            .iter()
            .find(|v| v["_id"] == json!(user))
            .unwrap()["helperPermissions"]
            .clone()
    };
    assert_eq!(of(newcomer), json!(["intake", "sale"]));
    assert_eq!(of(team.helper), json!(ALL));
    assert_eq!(of(team.seller), Value::Null);

    // Only the organizer chooses, and only for helpers
    let set = |user: Uuid, session: String| {
        let app = &team.app;
        let event = team.event;
        async move {
            app.mutation(
                "eventRoles.setHelperPermissions",
                json!({ "eventId": event, "userId": user, "permissions": [] }),
                Some(&session),
            )
            .await
            .body["code"]
                .clone()
        }
    };
    assert_eq!(
        set(newcomer, team.as_helper.clone()).await,
        "auth.forbidden"
    );
    assert_eq!(
        set(team.seller, team.as_organizer.clone()).await,
        "seller.notHelper"
    );

    // Without any permission the helper still belongs to the team, but may do nothing
    team.allow(&[]).await;
    assert_eq!(team.my_permissions(&team.as_helper).await, json!([]));
    let roles = team
        .app
        .query(
            "eventRoles.getMyRolesForEvent",
            json!({ "eventId": team.event }),
            Some(&team.as_helper),
        )
        .await;
    assert_eq!(roles.body["value"], json!(["seller", "coorganizer"]));
    // Outside the team: nothing
    let stranger = fixtures::user(&db, "Fremd").await;
    let as_stranger = fixtures::session(&db, stranger).await;
    assert_eq!(team.my_permissions(&as_stranger).await, json!([]));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn taking_a_returned_item_back_belongs_to_the_return(db: PgPool) {
    let team = Team::new(db).await;
    team.allow(&["intake"]).await;
    let returned = team.item("returned").await;
    let back = |relation: Uuid| {
        let team = &team;
        async move {
            team.app
                .mutation(
                    "eventProducts.updateProductStatus",
                    json!({ "eventProductId": relation, "status": "available" }),
                    Some(&team.as_helper),
                )
                .await
        }
    };
    assert_eq!(back(returned).await.body["code"], "helper.return");
    team.allow(&["return"]).await;
    assert_eq!(back(returned).await.status, StatusCode::OK);
}

/// Sold items stay sold: put back to available without undoing the purchase, they could be
/// sold and paid out twice.
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_status_change_neither_takes_a_sale_back_nor_makes_one(db: PgPool) {
    let team = Team::new(db.clone()).await;
    team.allow(&["intake", "return"]).await;
    let relation = team.item("available").await;
    let sell = || {
        team.app.mutation(
            "purchases.sellProduct",
            json!({ "eventProductId": relation }),
            Some(&team.as_organizer),
        )
    };
    sell().await.ok();
    for session in [&team.as_helper, &team.as_organizer] {
        for status in ["announced", "available", "returned"] {
            let reply = team
                .app
                .mutation(
                    "eventProducts.updateProductStatus",
                    json!({ "eventProductId": relation, "status": status }),
                    Some(session),
                )
                .await;
            assert_eq!(reply.body["code"], "product.alreadySold", "{status}");
        }
    }
    // Nor as an offline action
    let replayed = team
        .app
        .mutation(
            "offline.replay",
            json!({ "eventId": team.event, "actions": [{
                "id": Uuid::new_v4(),
                "name": "eventProducts.updateProductStatus",
                "args": { "eventProductId": relation, "status": "available" },
                "label": "Ski",
                "doneAt": 1_700_000_000_000_i64,
            }] }),
            Some(&team.as_helper),
        )
        .await
        .ok();
    assert_eq!(replayed.body["value"][0]["error"], "product.alreadySold");
    assert_eq!(sell().await.body["code"], "product.notForSale");
    let purchases: i64 = scalar!(&db, "SELECT count(*) FROM purchases");
    assert_eq!(purchases, 1);

    // Sold without a purchase
    let unsold = team.item("available").await;
    let reply = team
        .app
        .mutation(
            "eventProducts.updateProductStatus",
            json!({ "eventProductId": unsold, "status": "sold" }),
            Some(&team.as_organizer),
        )
        .await;
    assert_eq!(reply.body["code"], "product.sellAtCheckout");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_item_sold_at_another_bazaar_is_not_sold_again(db: PgPool) {
    let team = Team::new(db.clone()).await;
    let relation = team.item("available").await;
    exec!(
        &db,
        "UPDATE products SET sold = true WHERE id = (SELECT product_id FROM event_products WHERE id = $1)",
        relation
    );
    let reply = team
        .app
        .mutation(
            "purchases.sellProduct",
            json!({ "eventProductId": relation }),
            Some(&team.as_organizer),
        )
        .await;
    assert_eq!(reply.body["code"], "product.alreadySold");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn offline_intake_of_a_helper_without_the_right_is_refused(db: PgPool) {
    let team = Team::new(db.clone()).await;
    team.allow(&["sale"]).await;
    let relation = team.item("announced").await;
    let action = Uuid::new_v4();
    let reply = team
        .app
        .mutation(
            "offline.replay",
            json!({ "eventId": team.event, "actions": [{
                "id": action,
                "name": "eventProducts.updateProductStatus",
                "args": { "eventProductId": relation, "status": "available" },
                "label": "Ski",
                "doneAt": 1_700_000_000_000_i64,
            }] }),
            Some(&team.as_helper),
        )
        .await
        .ok();
    assert_eq!(reply.body["value"][0]["error"], "helper.intake");
    let status: String = scalar!(
        &db,
        "SELECT status::text FROM event_products WHERE id = $1",
        relation
    );
    assert_eq!(status, "announced");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn settling_a_seller_with_unsold_items_also_needs_the_return(db: PgPool) {
    let team = Team::new(db.clone()).await;
    team.allow(&["payout"]).await;
    let unsold = team.item("available").await;
    let settle = || {
        team.app.mutation(
            "eventSeller.settleVendor",
            json!({ "eventId": team.event, "vendorUserId": team.seller }),
            Some(&team.as_helper),
        )
    };
    let refused = settle().await;
    assert_eq!(refused.body["code"], "helper.return", "{}", refused.body);
    let status: String = scalar!(
        &db,
        "SELECT status::text FROM event_products WHERE id = $1",
        unsold
    );
    assert_eq!(status, "available");

    // Nothing left to give back: the payout right is enough
    exec!(
        &db,
        "UPDATE event_products SET status = 'returned' WHERE id = $1",
        unsold
    );
    settle().await.ok();
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn appointing_a_helper_again_sets_the_permissions_anew(db: PgPool) {
    let team = Team::new(db).await;
    team.allow(&["intake"]).await;
    team.app
        .mutation(
            "eventRoles.addCoOrganizerForEvent",
            json!({ "eventId": team.event, "userId": team.helper }),
            Some(&team.as_organizer),
        )
        .await
        .ok();
    assert_eq!(team.my_permissions(&team.as_helper).await, json!(ALL));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_stale_intake_is_told_the_item_changed(db: PgPool) {
    let team = Team::new(db).await;
    team.allow(&["intake"]).await;
    // Accepted offline while announced; meanwhile returned at another device
    let relation = team.item("returned").await;
    let reply = team
        .app
        .mutation(
            "eventProducts.updateProductStatus",
            json!({ "eventProductId": relation, "status": "available", "fromStatus": "announced" }),
            Some(&team.as_helper),
        )
        .await;
    assert_eq!(
        reply.body["code"], "product.statusChanged",
        "{}",
        reply.body
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_cart_without_the_cash_desk_names_the_missing_right(db: PgPool) {
    let team = Team::new(db).await;
    team.allow(&["intake"]).await;
    let first = team.item("available").await;
    let second = team.item("available").await;
    let reply = team
        .app
        .mutation(
            "purchases.sellProducts",
            json!({ "items": [{ "eventProductId": first }, { "eventProductId": second }] }),
            Some(&team.as_helper),
        )
        .await;
    assert_eq!(reply.status, StatusCode::FORBIDDEN, "{}", reply.body);
    assert_eq!(reply.body["code"], "helper.sale");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn only_the_right_to_seller_data_shows_contact_address_and_revenue(db: PgPool) {
    let team = Team::new(db).await;
    exec!(
        &team.db,
        "UPDATE users SET phone = '0731 123', street = 'Münsterplatz 1', city = 'Ulm'
         WHERE id = $1",
        team.seller
    );
    let product = fixtures::product(&team.db, team.seller, "Rad", 100.0).await;
    let relation = fixtures::event_product(&team.db, team.event, product, "available").await;
    team.app
        .mutation(
            "purchases.sellProduct",
            json!({ "eventProductId": relation }),
            Some(&team.as_organizer),
        )
        .await
        .ok();
    exec!(
        &team.db,
        "UPDATE users SET check_in_token = 'scanned',
           check_in_token_expires_at = now() + interval '1 hour' WHERE id = $1",
        team.seller
    );
    let query = async |name: &str, args: Value, session: &str| {
        let reply = team.app.query(name, args, Some(session)).await;
        reply.body["value"].clone()
    };
    let event = json!(team.event);
    let list = async |session: &str| {
        query(
            "eventRoles.getVendorsForEvent",
            json!({ "eventId": event }),
            session,
        )
        .await
        .as_array()
        .unwrap()
        .iter()
        .find(|vendor| vendor["_id"] == json!(team.seller))
        .cloned()
        .unwrap()
    };
    // Every way a helper gets to a seller
    let users = async |session: &str| {
        [
            list(session).await,
            query(
                "eventProducts.getEventProduct",
                json!({ "eventId": event, "productId": product }),
                session,
            )
            .await["vendor"]
                .clone(),
            query(
                "users.getUserById",
                json!({ "eventId": event, "userId": team.seller }),
                session,
            )
            .await,
            query(
                "users.getUserByCheckInToken",
                json!({ "eventId": event, "token": "scanned" }),
                session,
            )
            .await,
        ]
    };
    let hidden = async |fields: &[&str]| {
        for user in users(&team.as_helper).await {
            assert_eq!(user["name"], "Seller", "{user}");
            for field in fields {
                assert_eq!(user[*field], Value::Null, "{field}: {user}");
            }
        }
    };

    for user in users(&team.as_organizer).await {
        assert_eq!(user["phone"], "0731 123", "{user}");
        assert_eq!(user["street"], "Münsterplatz 1");
    }
    let seen = list(&team.as_organizer).await;
    assert_eq!(seen["totalRevenue"], json!(100.0));
    assert_eq!(seen["amountsHidden"], Value::Null);

    team.allow(&["intake", "sale", "return", "cashSummary"])
        .await;
    hidden(&["email", "phone", "street", "city", "lastLoginAt"]).await;
    let seen = list(&team.as_helper).await;
    for amount in ["totalRevenue", "grossRevenue", "commission", "payout"] {
        assert_eq!(seen[amount], json!(0.0), "{amount}");
    }
    assert_eq!(seen["amountsHidden"], true);
    // What the work needs stays: whether the seller is still to be settled
    assert_eq!(seen["settlement"], "due");
    for (name, right) in [
        ("settlement.getExport", "helper.sellerData"),
        ("purchases.getPurchasesForEvent", "helper.sellerData"),
        ("sellerRecords.getProofOfOffers", "helper.sellerData"),
    ] {
        let args = json!({ "eventId": event });
        let reply = team.app.query(name, args, Some(&team.as_helper)).await;
        assert_eq!(reply.body["code"], right, "{name}");
    }

    // Who pays out sees the amounts, not the contact details
    team.allow(&["payout"]).await;
    hidden(&["email", "phone", "street", "city"]).await;
    let seen = list(&team.as_helper).await;
    assert_eq!(seen["totalRevenue"], json!(100.0));
    assert_eq!(seen["amountsHidden"], Value::Null);

    // The intake compares the address with the ID card where the bazaar records it
    exec!(
        &team.db,
        "UPDATE events SET features = COALESCE(features, '{}') || '{\"fixedSellerData\": true}'"
    );
    team.allow(&["intake"]).await;
    hidden(&["email", "phone"]).await;
    assert_eq!(list(&team.as_helper).await["street"], "Münsterplatz 1");
    team.allow(&["sale"]).await;
    hidden(&["email", "phone", "street"]).await;

    team.allow(&["sellerData"]).await;
    for user in users(&team.as_helper).await {
        assert_eq!(user["phone"], "0731 123", "{user}");
    }
    assert_eq!(list(&team.as_helper).await["totalRevenue"], json!(100.0));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn helpers_from_before_keep_the_seller_data(db: PgPool) {
    let team = Team::new(db).await;
    team.allow(&["sale"]).await;
    let features = json!({ "intakeFee": 1, "minCommission": 0.5, "feeGroups": [
        { "id": "m", "label": "M", "commission": 5, "assignment": "manual" },
        { "id": "a", "label": "A", "commission": 5, "assignment": "shifts", "minimum": 1 },
        { "id": "b", "label": "B", "commission": 0, "assignment": "shifts", "minimum": 2 }
    ]});
    sqlx::query("UPDATE events SET features = $1")
        .bind(features)
        .execute(&team.db)
        .await
        .unwrap();
    let migration = include_str!("../../migrations/0057_seller_data_right.sql");
    for _ in 0..2 {
        sqlx::raw_sql(migration).execute(&team.db).await.unwrap();
    }
    assert_eq!(
        team.my_permissions(&team.as_helper).await,
        json!(["sale", "sellerData"])
    );
    // Steps by shifts keep what they took from the bazaar, other groups stay
    let groups: Value =
        sqlx::query_scalar("SELECT features->'feeGroups' FROM events WHERE id = $1")
            .bind(team.event)
            .fetch_one(&team.db)
            .await
            .unwrap();
    assert_eq!(groups[0].get("intakeFee"), None);
    assert_eq!(
        (&groups[1]["intakeFee"], &groups[1]["minCommission"]),
        (&json!(1), &json!(0.5))
    );
    assert_eq!(groups[2]["intakeFee"], json!(1));
    assert_eq!(groups[2].get("minCommission"), None);
}

/// Notes need something to do with the seller, settling a conflict the settlement (#481).
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn notes_and_conflicts_need_a_right_that_fits(db: PgPool) {
    let team = Team::new(db.clone()).await;
    fixtures::event_seller(&db, team.event, team.seller, 1, false).await;
    let cashier = fixtures::user(&db, "Kasse").await;
    for right in ALL {
        team.allow(&[right]).await;
        for session in [&team.as_helper, &team.as_organizer] {
            let organizer = *session == team.as_organizer;
            let seen: Option<Uuid> = sqlx::query_scalar("SELECT version FROM seller_notes")
                .fetch_optional(&db)
                .await
                .unwrap();
            let text = format!("Kiste {right} {organizer}");
            let note = team
                .app
                .mutation(
                    "sellerNotes.save",
                    json!({ "eventId": team.event, "sellerId": team.seller, "audience": "team",
                            "text": text, "version": seen }),
                    Some(session),
                )
                .await;
            if organizer || ["intake", "return", "payout", "sellerData"].contains(&right) {
                note.ok();
            } else {
                assert_eq!(note.body["code"], "sellerNote.notAllowed", "{right}");
            }

            let conflict: Uuid = scalar!(
                &db,
                "WITH sale AS (INSERT INTO desk_sales (id, event_id, user_id, sold_at)
                   VALUES (gen_random_uuid(), $1, $2, now()) RETURNING id)
                 INSERT INTO sale_conflicts (desk_sale_id, event_id, title, amount, reason)
                 SELECT id, $1, 'Ski', 5, 'product.notForSale' FROM sale RETURNING id",
                team.event,
                cashier
            );
            let action: Uuid = scalar!(
                &db,
                "INSERT INTO offline_actions (id, event_id, user_id, name, args, label, error, done_at)
                 VALUES (gen_random_uuid(), $1, $2, 'x', '{}', 'Ski', 'product.notForSale', now()) RETURNING id",
                team.event,
                cashier
            );
            for (name, args) in [
                (
                    "purchases.resolveSaleConflict",
                    json!({ "conflictId": conflict }),
                ),
                ("offline.resolveFailedAction", json!({ "actionId": action })),
            ] {
                let reply = team.app.mutation(name, args, Some(session)).await;
                if organizer || right == "payout" {
                    reply.ok();
                } else {
                    assert_eq!(reply.body["code"], "helper.payout", "{name} with {right}");
                }
            }
        }
    }
}
