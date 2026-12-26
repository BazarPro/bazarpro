//! Sellers without account.

use crate::common;

use axum::http::StatusCode;
use common::TestApp;
use common::fixtures::{self, EventSpec};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

const PNG: &[u8] = b"\x89PNG\r\n\x1a\n-walkin";

struct Desk {
    app: TestApp,
    event: Uuid,
    category: Uuid,
    team: String,
}

impl Desk {
    async fn new(db: PgPool) -> Self {
        let app = TestApp::new(db.clone());
        let organizer = fixtures::user(&db, "Orga").await;
        let event = fixtures::event(
            &db,
            EventSpec {
                start_hours: -1,
                end_hours: 5,
                features: json!({ "questions": true, "priceOffers": true }),
                ..EventSpec::new("Basar", organizer)
            },
        )
        .await;
        Self {
            category: fixtures::category(&db, "Fahrräder").await,
            team: fixtures::session(&db, organizer).await,
            app,
            event,
        }
    }

    async fn walk_in(&self) -> Uuid {
        let reply = self
            .app
            .mutation(
                "walkInSellers.createWalkInSeller",
                json!({ "eventId": self.event, "firstName": " Erika ", "lastName": "Muster", "contactEmail": "erika@example.com" }),
                Some(&self.team),
            )
            .await.ok();
        reply.body["value"].as_str().unwrap().parse().unwrap()
    }

    async fn save(&self, seller: Uuid, changes: Value, session: &str) -> common::Reply {
        let mut args = json!({
            "eventId": self.event, "sellerId": seller, "title": "Kinderrad", "description": "",
            "condition": "ok", "productCategory": self.category, "price": 40, "acceptsOffers": true,
        });
        for (key, value) in changes.as_object().unwrap() {
            args[key] = value.clone();
        }
        self.app
            .mutation("walkInSellers.saveWalkInProduct", args, Some(session))
            .await
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_organizer_creates_a_seller_without_login_and_lists_items(db: PgPool) {
    let desk = Desk::new(db.clone()).await;
    let seller = desk.walk_in().await;
    let vendors = desk
        .app
        .query(
            "eventRoles.getVendorsForEvent",
            json!({ "eventId": desk.event }),
            Some(&desk.team),
        )
        .await
        .body["value"]
        .clone();
    let entry = vendors
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["_id"] == json!(seller))
        .unwrap()
        .clone();
    assert_eq!(
        (
            entry["managedByEventId"].clone(),
            entry["name"].clone(),
            entry["sellerNumber"].clone()
        ),
        (json!(desk.event), json!("Erika Muster"), json!(1))
    );

    let product: Uuid = serde_json::from_value(
        desk.save(seller, json!({}), &desk.team).await.body["value"].clone(),
    )
    .unwrap();
    let (status, accepts): (String, Option<bool>) = row!(
        &db,
        "SELECT ep.status::text, p.accepts_offers FROM event_products ep JOIN products p ON p.id = ep.product_id WHERE p.id = $1",
        product
    );
    // Announced like any item; never online offers, nobody could answer them
    assert_eq!((status.as_str(), accepts), ("announced", Some(false)));

    // Walk-ins cannot sign in: no account, no password
    let accounts: i64 = scalar!(
        &db,
        "SELECT count(*) FROM auth_accounts WHERE user_id = $1",
        seller
    );
    assert_eq!(accounts, 0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn others_cannot_create_walk_ins_or_edit_regular_sellers(db: PgPool) {
    let desk = Desk::new(db.clone()).await;
    let stranger = fixtures::session(&db, fixtures::user(&db, "Fremd").await).await;
    let reply = desk
        .app
        .mutation(
            "walkInSellers.createWalkInSeller",
            json!({ "eventId": desk.event, "firstName": "A", "lastName": "B" }),
            Some(&stranger),
        )
        .await;
    assert_eq!(reply.body["code"], "auth.forbidden");
    let regular = fixtures::user(&db, "Regular").await;
    fixtures::role(&db, desk.event, regular, "seller").await;
    assert_eq!(
        desk.save(regular, json!({}), &desk.team).await.body["code"],
        "product.walkInOnly"
    );
    let walk_in = desk.walk_in().await;
    assert_eq!(
        desk.save(walk_in, json!({}), &stranger).await.body["code"],
        "auth.forbidden"
    );
    let no_name = desk
        .app
        .mutation(
            "walkInSellers.createWalkInSeller",
            json!({ "eventId": desk.event, "firstName": " ", "lastName": "B" }),
            Some(&desk.team),
        )
        .await;
    assert_eq!(no_name.body["code"], "profile.nameRequired");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn no_new_or_changed_items_once_settled(db: PgPool) {
    let desk = Desk::new(db.clone()).await;
    let seller = desk.walk_in().await;
    let product = desk.save(seller, json!({}), &desk.team).await.body["value"].clone();
    exec!(
        &db,
        "UPDATE event_sellers SET payout_received = true WHERE user_id = $1",
        seller
    );
    assert_eq!(
        desk.save(seller, json!({}), &desk.team).await.body["code"],
        "seller.paidOut"
    );
    assert_eq!(
        desk.save(
            seller,
            json!({ "productId": product, "price": 30 }),
            &desk.team
        )
        .await
        .body["code"],
        "seller.paidOut"
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn up_to_three_photos_replaced_on_update(db: PgPool) {
    let desk = Desk::new(db.clone()).await;
    let seller = desk.walk_in().await;
    let mut photos = Vec::new();
    for _ in 0..4 {
        photos.push(
            desk.app
                .upload(PNG.to_vec(), "image/png", Some(&desk.team))
                .await
                .body["storageId"]
                .clone(),
        );
    }
    let too_many = desk
        .save(seller, json!({ "images": photos }), &desk.team)
        .await;
    assert_eq!(too_many.body["code"], "product.tooManyImages");
    let product = desk
        .save(
            seller,
            json!({ "images": [photos[0], photos[1]] }),
            &desk.team,
        )
        .await
        .body["value"]
        .clone();
    desk.save(
        seller,
        json!({ "productId": product, "images": [photos[2]], "title": "Laufrad" }),
        &desk.team,
    )
    .await;
    let item = desk
        .app
        .query("products.getProduct", json!({ "productId": product }), None)
        .await
        .body["value"]
        .clone();
    assert_eq!(
        (item["images"].clone(), item["title"].clone()),
        (json!([photos[2]]), json!("Laufrad"))
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn deleting_a_walk_in_item_with_its_photos(db: PgPool) {
    let desk = Desk::new(db.clone()).await;
    let seller = desk.walk_in().await;
    let photo = desk
        .app
        .upload(PNG.to_vec(), "image/png", Some(&desk.team))
        .await
        .body["storageId"]
        .clone();
    let product = desk
        .save(seller, json!({ "images": [photo] }), &desk.team)
        .await
        .body["value"]
        .clone();
    let sold = desk
        .save(seller, json!({ "title": "Verkauft" }), &desk.team)
        .await
        .body["value"]
        .clone();
    exec!(
        &db,
        "UPDATE products SET sold = true WHERE id = $1",
        serde_json::from_value::<Uuid>(sold.clone()).unwrap()
    );
    let delete = |product: &Value| {
        let (app, args, team) = (
            &desk.app,
            json!({ "eventId": desk.event, "productId": product }),
            desk.team.clone(),
        );
        async move {
            app.mutation("walkInSellers.deleteWalkInProduct", args, Some(&team))
                .await
        }
    };
    assert_eq!(delete(&sold).await.body["code"], "product.soldNoDelete");
    let regular = fixtures::user(&db, "Regular").await;
    let other = fixtures::product(&db, regular, "Fremd", 10.0).await;
    assert_eq!(
        delete(&json!(other)).await.body["code"],
        "product.walkInOnly"
    );

    assert_eq!(delete(&product).await.status, StatusCode::OK);
    assert_eq!(
        desk.app
            .query("products.getProduct", json!({ "productId": product }), None)
            .await
            .body["value"],
        Value::Null
    );
    desk.app.run_jobs().await;
    let file = desk
        .app
        .get(&format!("/api/files/{}", photo.as_str().unwrap()), None)
        .await;
    assert_eq!(file.status, StatusCode::NOT_FOUND);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn organizers_answer_for_walk_ins_and_sale_mail_goes_to_the_contact(db: PgPool) {
    let desk = Desk::new(db.clone()).await;
    let seller = desk.walk_in().await;
    let product = desk.save(seller, json!({}), &desk.team).await.body["value"].clone();
    let relation: Uuid = scalar!(
        &db,
        "SELECT id FROM event_products WHERE product_id = $1",
        serde_json::from_value::<Uuid>(product.clone()).unwrap()
    );
    let buyer = fixtures::session(&db, fixtures::user(&db, "Buyer").await).await;
    let question = desk
        .app
        .mutation(
            "productQuestions.ask",
            json!({ "productId": product, "question": "Wie groß ist es?" }),
            Some(&buyer),
        )
        .await
        .body["value"]
        .clone();
    let answer = desk
        .app
        .mutation(
            "productQuestions.answer",
            json!({ "questionId": question, "answer": "20 Zoll" }),
            Some(&desk.team),
        )
        .await;
    assert_eq!(answer.status, StatusCode::OK);

    exec!(
        &db,
        "UPDATE event_products SET status = 'available' WHERE id = $1",
        relation
    );
    desk.app
        .mutation(
            "purchases.sellProduct",
            json!({ "eventProductId": relation }),
            Some(&desk.team),
        )
        .await;
    desk.app.run_jobs().await;
    let to: Vec<String> = desk
        .app
        .sent
        .lock()
        .unwrap()
        .iter()
        .map(|m| m.to.clone())
        .collect();
    assert!(to.contains(&"erika@example.com".to_owned()));
    // No marker: walk-ins cannot sign in
    let markers: i64 = scalar!(
        &db,
        "SELECT count(*) FROM unread_notices WHERE user_id = $1",
        seller
    );
    assert_eq!(markers, 0);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn importing_the_list_of_a_shop_all_or_nothing(db: PgPool) {
    let desk = Desk::new(db.clone()).await;
    // Sport has a short size field, stored under "size" like all sizes
    let shoes = fixtures::category(&db, "Sport").await;
    let seller = desk.walk_in().await;
    let import = |items: Value| {
        desk.app.mutation(
            "walkInSellers.importWalkInProducts",
            json!({ "eventId": desk.event, "sellerId": seller, "items": items }),
            Some(&desk.team),
        )
    };
    let item = |title: &str, size: Option<&str>| {
        json!({
            "title": title, "description": "Farbe: schwarz", "condition": "new",
            "productCategory": shoes, "price": 145,
            "attributes": size.map(|s| json!({ "size": s })),
        })
    };

    // One size too long for the labels: nothing is created
    let reply = import(json!([
        item("Skisch. D Neu", Some("39")),
        item("Skisch. H", Some("viel zu lang"))
    ]))
    .await;
    assert_eq!(reply.status, StatusCode::BAD_REQUEST, "{}", reply.body);
    let count = || async {
        sqlx::query_scalar::<_, i64>(
            "SELECT count(*) FROM products p JOIN event_products ep ON ep.product_id = p.id
             WHERE p.vendor_id = $1 AND ep.status = 'announced'",
        )
        .bind(seller)
        .fetch_one(&db)
        .await
        .unwrap()
    };
    assert_eq!(count().await, 0);

    // Without a size is fine: required fields do not stop an import
    let reply = import(json!([
        item("Skisch. D Neu", Some("39")),
        item("Skisch. H", None)
    ]))
    .await
    .ok();
    assert_eq!(reply.body["value"], json!(2));
    assert_eq!(count().await, 2);
    let size: Value = scalar!(
        &db,
        "SELECT attributes FROM products WHERE vendor_id = $1 AND title = 'Skisch. D Neu'",
        seller
    );
    assert_eq!(size, json!({ "size": "39" }));

    // Only for walk-in sellers
    let other = fixtures::user(&db, "Konto").await;
    let reply = desk
        .app
        .mutation(
            "walkInSellers.importWalkInProducts",
            json!({ "eventId": desk.event, "sellerId": other, "items": [item("Skisch. D Neu", None)] }),
            Some(&desk.team),
        )
        .await;
    assert_eq!(reply.status, StatusCode::BAD_REQUEST);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn walk_in_items_count_towards_the_limit_of_the_whole_market(db: PgPool) {
    let desk = Desk::new(db.clone()).await;
    exec!(
        &db,
        "UPDATE events SET features = '{\"maxItemsTotal\": 2}' WHERE id = $1",
        desk.event
    );
    let seller = desk.walk_in().await;
    for _ in 0..2 {
        desk.save(seller, json!({}), &desk.team).await.ok();
    }
    // The hall is full: the desk cannot take a third item either
    let reply = desk.save(seller, json!({}), &desk.team).await;
    assert_eq!(reply.body["code"], "event.full", "{}", reply.body);
    let items: i64 = scalar!(
        &db,
        "SELECT count(*) FROM event_products WHERE event_id = $1",
        desk.event
    );
    assert_eq!(items, 2);

    // Nor a list of a shop
    let category = fixtures::category(&db, "Sport").await;
    let reply = desk
        .app
        .mutation(
            "walkInSellers.importWalkInProducts",
            json!({ "eventId": desk.event, "sellerId": seller, "items": [{
                "title": "Skischuhe", "description": "", "condition": "new",
                "productCategory": category, "price": 20,
            }] }),
            Some(&desk.team),
        )
        .await;
    assert_eq!(reply.body["code"], "event.full", "{}", reply.body);
}

/// A bazaar that keeps a record of its sellers.
async fn desk_with_record(db: PgPool) -> Desk {
    let desk = Desk::new(db.clone()).await;
    exec!(
        &db,
        r#"UPDATE events SET features = features || '{"fixedSellerData": true}' WHERE id = $1"#,
        desk.event
    );
    desk
}

const ADDRESS: [(&str, &str); 4] = [
    ("street", "Gasse 1"),
    ("zipCode", "89073"),
    ("city", "Ulm"),
    ("country", "DE"),
];

impl Desk {
    async fn with_address(&self, function: &str, mut args: Value) -> common::Reply {
        args["eventId"] = json!(self.event);
        for (key, value) in ADDRESS {
            args[key] = json!(value);
        }
        self.app.mutation(function, args, Some(&self.team)).await
    }

    async fn accept_all(&self, seller: Uuid) -> common::Reply {
        self.app
            .mutation(
                "eventProducts.markAllVendorProductsAvailable",
                json!({ "eventId": self.event, "vendorId": seller }),
                Some(&self.team),
            )
            .await
    }

    async fn proof(&self) -> Value {
        self.app
            .query(
                "sellerRecords.getProofOfOffers",
                json!({ "eventId": self.event }),
                Some(&self.team),
            )
            .await
            .ok()
            .body["value"]["items"]
            .clone()
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_proof_has_name_and_address_of_a_seller_without_account(db: PgPool) {
    let desk = desk_with_record(db.clone()).await;
    let create = "walkInSellers.createWalkInSeller";
    let person = json!({ "firstName": "Uwe", "lastName": "Muster" });
    let mut without = person.clone();
    without["eventId"] = json!(desk.event);
    without["street"] = json!("Gasse 1");
    let reply = desk.app.mutation(create, without, Some(&desk.team)).await;
    assert_eq!(reply.body["code"], "seller.addressMissing");

    let reply = desk.with_address(create, person).await.ok();
    let seller: Uuid = reply.body["value"].as_str().unwrap().parse().unwrap();
    desk.save(seller, json!({}), &desk.team).await.ok();
    desk.accept_all(seller).await.ok();
    let proof = desk.proof().await;
    assert_eq!(proof.as_array().unwrap().len(), 1);
    assert_eq!(proof[0]["seller"]["firstName"], "Uwe");
    assert_eq!(proof[0]["seller"]["lastName"], "Muster");
    for (key, value) in ADDRESS {
        assert_eq!(proof[0]["seller"][key], value, "{key}");
    }

    // Recorded: it stays, the phone number may change
    let update = "walkInSellers.updateWalkInSeller";
    let change = |field: &str, value: &str| json!({ "eventId": desk.event, "sellerId": seller, field: value });
    for args in [change("street", "Gasse 2"), change("lastName", "Anders")] {
        let reply = desk.app.mutation(update, args, Some(&desk.team)).await;
        assert_eq!(reply.body["code"], "seller.detailsRecorded");
    }
    let phone = change("phone", "0731 1");
    desk.app
        .mutation(update, phone, Some(&desk.team))
        .await
        .ok();
    // What is left out stays
    let kept: (Option<String>, Option<String>) =
        row!(&db, "SELECT street, phone FROM users WHERE id = $1", seller);
    assert_eq!(kept, (Some("Gasse 1".into()), Some("0731 1".into())));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn an_address_missing_on_the_list_is_added_before_the_first_item(db: PgPool) {
    let desk = desk_with_record(db.clone()).await;
    // From a list of regular sellers: only the name
    let seller = fixtures::user(&db, "Uwe").await;
    exec!(
        &db,
        "UPDATE users SET managed_by_event_id = $2, first_name = 'Uwe', last_name = 'Muster',
           street = NULL, zip_code = NULL, city = NULL WHERE id = $1",
        seller,
        desk.event
    );
    fixtures::role(&db, desk.event, seller, "seller").await;
    fixtures::event_seller(&db, desk.event, seller, 5, false).await;
    let product = desk.save(seller, json!({}), &desk.team).await.ok().body["value"].clone();
    let relation: Uuid = scalar!(
        &db,
        "SELECT id FROM event_products WHERE product_id = $1",
        serde_json::from_value::<Uuid>(product).unwrap()
    );
    let accept = || {
        desk.app.mutation(
            "eventProducts.updateProductStatus",
            json!({ "eventProductId": relation, "status": "available" }),
            Some(&desk.team),
        )
    };
    assert_eq!(accept().await.body["code"], "seller.addressMissing");
    assert_eq!(
        desk.accept_all(seller).await.body["code"],
        "seller.addressMissing"
    );

    let update = "walkInSellers.updateWalkInSeller";
    let args = json!({ "sellerId": seller });
    let stranger = fixtures::session(&db, fixtures::user(&db, "Fremd").await).await;
    let reply = desk
        .app
        .mutation(
            update,
            json!({ "eventId": desk.event, "sellerId": seller, "street": "X" }),
            Some(&stranger),
        )
        .await;
    assert_eq!(reply.status, StatusCode::FORBIDDEN);
    desk.with_address(update, args.clone()).await.ok();
    accept().await.ok();
    assert_eq!(desk.proof().await[0]["seller"]["city"], "Ulm");

    // Accepted before the address was asked for: it can still be added, once
    exec!(
        &db,
        "UPDATE event_sellers SET seller_snapshot = seller_snapshot - ARRAY['street', 'city']
         WHERE user_id = $1",
        seller
    );
    exec!(&db, "UPDATE users SET street = NULL WHERE id = $1", seller);
    desk.with_address(update, args).await.ok();
    assert_eq!(desk.proof().await[0]["seller"]["street"], "Gasse 1");

    // Somebody with an account changes their profile themselves
    let regular = fixtures::user(&db, "Regular").await;
    fixtures::role(&db, desk.event, regular, "seller").await;
    let reply = desk
        .with_address(update, json!({ "sellerId": regular }))
        .await;
    assert_eq!(reply.body["code"], "product.walkInOnly");
}
