//! Items and items in events.

use crate::common;

use axum::http::StatusCode;
use common::TestApp;
use common::fixtures::{self, EventSpec};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

const PNG: &[u8] = b"\x89PNG\r\n\x1a\n-item";

struct Seller {
    id: Uuid,
    session: String,
}

async fn seller(db: &PgPool, name: &str) -> Seller {
    let id = fixtures::user(db, name).await;
    Seller {
        id,
        session: fixtures::session(db, id).await,
    }
}

async fn photo(app: &TestApp, seller: &Seller) -> Value {
    app.upload(PNG.to_vec(), "image/png", Some(&seller.session))
        .await
        .body["storageId"]
        .clone()
}

fn product_args(seller: &Seller, category: Uuid, images: Vec<Value>) -> Value {
    json!({
        "title": "Kinderfahrrad",
        "vendorId": seller.id,
        "description": "Gut erhalten",
        "condition": "good",
        "images": images,
        "productCategory": category,
        "price": 40,
        "readyForSale": true,
        "sold": false,
    })
}

async fn add(app: &TestApp, seller: &Seller, args: Value) -> Uuid {
    let reply = app
        .mutation("products.addProduct", args, Some(&seller.session))
        .await
        .ok();
    reply.body["value"].as_str().unwrap().parse().unwrap()
}

/// The seller takes part in the event, as after joining (tested in event_seller.rs).
async fn takes_part(app: &TestApp, event: Uuid, seller: &Seller) {
    exec!(
        &app.state.db,
        "INSERT INTO event_roles (event_id, user_id, role) VALUES ($1, $2, 'seller')
         ON CONFLICT DO NOTHING",
        event,
        seller.id
    );
}

async fn announce(app: &TestApp, seller: &Seller, event: Uuid, product: Uuid) -> common::Reply {
    takes_part(app, event, seller).await;
    app.mutation(
        "eventProducts.addProductToEvent",
        json!({ "eventId": event, "productId": product }),
        Some(&seller.session),
    )
    .await
}

async fn status_of(db: &PgPool, event: Uuid, product: Uuid) -> Option<String> {
    sqlx::query_scalar(
        "SELECT status::text FROM event_products WHERE event_id = $1 AND product_id = $2",
    )
    .bind(event)
    .bind(product)
    .fetch_optional(db)
    .await
    .unwrap()
}

async fn set_status(db: &PgPool, event: Uuid, product: Uuid, status: &str) {
    exec!(
        db,
        "UPDATE event_products SET status = $3::event_product_status WHERE event_id = $1 AND product_id = $2",
        event,
        product,
        status
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn adding_updating_and_deleting_items(db: PgPool) {
    let app = TestApp::new(db.clone());
    let erika = seller(&db, "Erika").await;
    let other = seller(&db, "Other").await;
    let category = fixtures::category(&db, "Fahrräder").await;
    let image = photo(&app, &erika).await;

    let foreign = app
        .mutation(
            "products.addProduct",
            product_args(&erika, category, vec![]),
            Some(&other.session),
        )
        .await;
    assert_eq!(foreign.body["code"], "auth.forbidden");
    assert_eq!(
        app.mutation(
            "products.addProduct",
            product_args(&erika, category, vec![]),
            None
        )
        .await
        .body["code"],
        "auth.required"
    );
    let mut args = product_args(&erika, category, vec![image.clone()]);
    args["attributes"] = json!({ "frameNumber": " WBK123 ", "unknown": "weg" });
    args["minimumPrice"] = json!(30);
    let id = add(&app, &erika, args).await;

    let product = app
        .query(
            "products.getProduct",
            json!({ "productId": id }),
            Some(&erika.session),
        )
        .await
        .body["value"]
        .clone();
    assert_eq!(product["title"], "Kinderfahrrad");
    assert_eq!(product["images"], json!([image]));
    assert_eq!(product["attributes"], json!({ "frameNumber": "WBK123" }));
    assert_eq!(
        product["attributeList"],
        json!([{
            "label": "Rahmennummer",
            "labelEn": "Frame number",
            "text": "frameNumber",
            "value": "WBK123"
        }])
    );
    assert_eq!(product["minimumPrice"], 30.0);
    assert_eq!(product["categoryName"], "Fahrräder");
    assert_eq!(
        (
            product["isLocked"].clone(),
            product["activeListing"].clone()
        ),
        (json!(false), Value::Null)
    );
    // The minimum price stays private
    let public = app
        .query("products.getProduct", json!({ "productId": id }), None)
        .await
        .body["value"]
        .clone();
    assert!(public.get("minimumPrice").is_none());

    let mut too_high = product_args(&erika, category, vec![]);
    too_high["minimumPrice"] = json!(40);
    assert_eq!(
        app.mutation("products.addProduct", too_high, Some(&erika.session))
            .await
            .body["code"],
        "product.minimumAbovePrice"
    );

    let mut update = product_args(&erika, category, vec![image.clone()]);
    update["productId"] = json!(id);
    update.as_object_mut().unwrap().remove("vendorId");
    update.as_object_mut().unwrap().remove("sold");
    update["title"] = json!("Laufrad");
    assert_eq!(
        app.mutation(
            "products.updateProduct",
            update.clone(),
            Some(&other.session)
        )
        .await
        .body["code"],
        "auth.forbidden"
    );
    app.mutation(
        "products.updateProduct",
        update.clone(),
        Some(&erika.session),
    )
    .await;
    let product = app
        .query(
            "products.getProduct",
            json!({ "productId": id }),
            Some(&erika.session),
        )
        .await
        .body["value"]
        .clone();
    assert_eq!(product["title"], "Laufrad");
    assert!(product.get("attributes").is_none());
    let mut missing = update.clone();
    missing["productId"] = json!(Uuid::new_v4());
    assert_eq!(
        app.mutation("products.updateProduct", missing, Some(&erika.session))
            .await
            .body["code"],
        "notFound.product"
    );

    app.mutation(
        "products.setProductReadyForSale",
        json!({ "productId": id, "readyForSale": false }),
        Some(&erika.session),
    )
    .await;
    assert_eq!(
        app.query("products.getProduct", json!({ "productId": id }), None)
            .await
            .body["value"]["readyForSale"],
        false
    );
    assert_eq!(
        app.mutation(
            "products.setProductReadyForSale",
            json!({ "productId": id, "readyForSale": true }),
            Some(&other.session)
        )
        .await
        .body["code"],
        "auth.forbidden"
    );

    assert_eq!(
        app.mutation(
            "products.deleteProduct",
            json!({ "id": id }),
            Some(&other.session)
        )
        .await
        .body["code"],
        "auth.forbidden"
    );
    assert_eq!(
        app.query(
            "products.canDeleteProduct",
            json!({ "productId": id }),
            Some(&erika.session)
        )
        .await
        .body["value"],
        true
    );
    app.mutation(
        "products.deleteProduct",
        json!({ "id": id }),
        Some(&erika.session),
    )
    .await;
    assert_eq!(
        app.query("products.getProduct", json!({ "productId": id }), None)
            .await
            .body["value"],
        Value::Null
    );
    assert_eq!(
        app.mutation(
            "products.deleteProduct",
            json!({ "id": id }),
            Some(&erika.session)
        )
        .await
        .body["code"],
        "notFound.product"
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn announcing_needs_a_photo_where_the_event_requires_one(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let erika = seller(&db, "Erika").await;
    let category = fixtures::category(&db, "Spielzeug").await;
    let strict = fixtures::event(&db, EventSpec::new("Mit Fotos", organizer)).await;
    let relaxed = fixtures::event(
        &db,
        EventSpec {
            features: json!({ "photosOptional": true }),
            ..EventSpec::new("Ohne", organizer)
        },
    )
    .await;
    let item = add(&app, &erika, product_args(&erika, category, vec![])).await;

    assert_eq!(
        announce(&app, &erika, relaxed, item).await.status,
        StatusCode::OK
    );
    let rejected = announce(&app, &erika, strict, item).await;
    assert_eq!(rejected.body["code"], "product.incomplete");
    assert!(rejected.body["message"].as_str().unwrap().contains("Foto"));

    let other = seller(&db, "Other").await;
    let image = photo(&app, &erika).await;
    assert_eq!(
        app.mutation(
            "products.addProductImages",
            json!({ "productId": item, "images": [image] }),
            Some(&other.session)
        )
        .await
        .body["code"],
        "auth.forbidden"
    );
    app.mutation(
        "products.addProductImages",
        json!({ "productId": item, "images": [image] }),
        Some(&erika.session),
    )
    .await;
    assert_eq!(
        announce(&app, &erika, strict, item).await.status,
        StatusCode::OK
    );

    // The last photo stays while the event needs it
    let mut update = product_args(&erika, category, vec![]);
    update["productId"] = json!(item);
    update.as_object_mut().unwrap().remove("vendorId");
    update.as_object_mut().unwrap().remove("sold");
    let reply = app
        .mutation("products.updateProduct", update, Some(&erika.session))
        .await;
    assert_eq!(reply.body["code"], "product.photoRequired");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn required_fields_apply_where_the_category_has_them(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let erika = seller(&db, "Erika").await;
    let bikes = fixtures::category(&db, "Fahrräder").await;
    let toys = fixtures::category(&db, "Spielzeug").await;
    let event = fixtures::event(
        &db,
        EventSpec {
            features: json!({ "photosOptional": true, "requiredFields": ["frameNumber"] }),
            ..EventSpec::new("Radmarkt", organizer)
        },
    )
    .await;
    let bike = add(&app, &erika, product_args(&erika, bikes, vec![])).await;
    let toy = add(&app, &erika, product_args(&erika, toys, vec![])).await;

    assert_eq!(
        announce(&app, &erika, event, toy).await.status,
        StatusCode::OK
    );
    let rejected = announce(&app, &erika, event, bike).await;
    assert!(
        rejected.body["message"]
            .as_str()
            .unwrap()
            .contains("Rahmennummer")
    );
    let other = seller(&db, "Other").await;
    let attrs = json!({ "productId": bike, "attributes": { "frameNumber": "WBK1" } });
    assert_eq!(
        app.mutation(
            "products.addProductAttributes",
            attrs.clone(),
            Some(&other.session)
        )
        .await
        .body["code"],
        "auth.forbidden"
    );
    app.mutation("products.addProductAttributes", attrs, Some(&erika.session))
        .await;
    assert_eq!(
        announce(&app, &erika, event, bike).await.status,
        StatusCode::OK
    );

    let mut update = product_args(&erika, bikes, vec![]);
    update["productId"] = json!(bike);
    update.as_object_mut().unwrap().remove("vendorId");
    update.as_object_mut().unwrap().remove("sold");
    let reply = app
        .mutation("products.updateProduct", update, Some(&erika.session))
        .await;
    assert_eq!(reply.body["code"], "product.fieldRequired");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn sellers_only_announce_and_never_set_another_status(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let erika = seller(&db, "Erika").await;
    let category = fixtures::category(&db, "Spielzeug").await;
    let event = fixtures::event(
        &db,
        EventSpec {
            features: json!({ "photosOptional": true }),
            ..EventSpec::new("Basar", organizer)
        },
    )
    .await;
    let item = add(&app, &erika, product_args(&erika, category, vec![])).await;
    takes_part(&app, event, &erika).await;
    let sold = app
        .mutation(
            "eventProducts.addProductToEvent",
            json!({ "eventId": event, "productId": item, "status": "sold" }),
            Some(&erika.session),
        )
        .await;
    assert_eq!(sold.body["code"], "auth.forbidden");
    let announced = app
        .mutation(
            "eventProducts.addProductToEvent",
            json!({ "eventId": event, "productId": item, "status": "announced" }),
            Some(&erika.session),
        )
        .await;
    assert_eq!(announced.status, StatusCode::OK);
    // Again: the same relation
    assert_eq!(
        announce(&app, &erika, event, item).await.body["value"],
        announced.body["value"]
    );
    assert_eq!(
        status_of(&db, event, item).await.as_deref(),
        Some("announced")
    );

    let past = fixtures::event(
        &db,
        EventSpec {
            start_hours: -10,
            end_hours: -5,
            ..EventSpec::new("Vorbei", organizer)
        },
    )
    .await;
    assert_eq!(
        announce(&app, &erika, past, item).await.body["code"],
        "product.pastNoAdd"
    );
    let other = seller(&db, "Other").await;
    assert_eq!(
        announce(&app, &other, event, item).await.body["code"],
        "auth.forbidden"
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_item_limit_of_an_event(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let erika = seller(&db, "Erika").await;
    let category = fixtures::category(&db, "Spielzeug").await;
    let event = fixtures::event(
        &db,
        EventSpec {
            features: json!({ "photosOptional": true, "maxItemsPerSeller": 2 }),
            ..EventSpec::new("Basar", organizer)
        },
    )
    .await;
    for _ in 0..2 {
        let item = add(&app, &erika, product_args(&erika, category, vec![])).await;
        assert_eq!(
            announce(&app, &erika, event, item).await.status,
            StatusCode::OK
        );
    }
    let third = add(&app, &erika, product_args(&erika, category, vec![])).await;
    let reply = announce(&app, &erika, event, third).await;
    assert_eq!(reply.body["code"], "seller.itemLimit");
    assert_eq!(
        reply.body["params"],
        json!({ "event": "Basar", "limit": "2", "left": "0" })
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_item_limit_of_the_whole_market(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let erika = seller(&db, "Erika").await;
    let max = seller(&db, "Max").await;
    let category = fixtures::category(&db, "Fahrräder").await;
    let event = fixtures::event(
        &db,
        EventSpec {
            features: json!({ "photosOptional": true, "maxItemsTotal": 3 }),
            ..EventSpec::new("Fahrradmarkt", organizer)
        },
    )
    .await;
    let places = || async {
        app.query(
            "events.getEvent",
            json!({ "id": event }),
            Some(&max.session),
        )
        .await
        .body["value"]["itemPlacesLeft"]
            .clone()
    };
    assert_eq!(places().await, json!(3));
    let mut erikas = Vec::new();
    for _ in 0..2 {
        let item = add(&app, &erika, product_args(&erika, category, vec![])).await;
        assert_eq!(
            announce(&app, &erika, event, item).await.status,
            StatusCode::OK
        );
        erikas.push(item);
    }
    let item = add(&app, &max, product_args(&max, category, vec![])).await;
    assert_eq!(
        announce(&app, &max, event, item).await.status,
        StatusCode::OK
    );
    assert_eq!(places().await, json!(0));

    // The market is full, for every seller
    let late = add(&app, &max, product_args(&max, category, vec![])).await;
    let reply = announce(&app, &max, event, late).await;
    assert_eq!(reply.body["code"], "event.full", "{}", reply.body);
    assert_eq!(
        reply.body["params"],
        json!({ "event": "Fahrradmarkt", "limit": "3" })
    );

    // A rejected item frees its place
    exec!(
        &db,
        "UPDATE event_products SET status = 'rejected' WHERE product_id = $1",
        erikas[0]
    );
    assert_eq!(places().await, json!(1));
    assert_eq!(
        announce(&app, &max, event, late).await.status,
        StatusCode::OK
    );

    // Lowering the limit keeps the items that are in
    exec!(
        &db,
        "UPDATE events SET features = '{\"photosOptional\": true, \"maxItemsTotal\": 1}' WHERE id = $1",
        event
    );
    assert_eq!(
        status_of(&db, event, late).await.as_deref(),
        Some("announced")
    );
    assert_eq!(places().await, json!(0));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn handed_in_items_are_locked_until_returned_or_the_bazaar_ends(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let erika = seller(&db, "Erika").await;
    let category = fixtures::category(&db, "Spielzeug").await;
    let event = fixtures::event(
        &db,
        EventSpec {
            start_hours: -1,
            end_hours: 5,
            features: json!({ "itemRegistrationEndsAt": fixtures::ITEMS_UNTIL_THE_END, "photosOptional": true }),
            ..EventSpec::new("Läuft", organizer)
        },
    )
    .await;
    let item = add(&app, &erika, product_args(&erika, category, vec![])).await;
    announce(&app, &erika, event, item).await;
    set_status(&db, event, item, "available").await;

    let locked = || {
        app.query(
            "eventProducts.isProductLockedForSeller",
            json!({ "productId": item }),
            None,
        )
    };
    assert_eq!(locked().await.body["value"], true);
    let mut update = product_args(&erika, category, vec![]);
    update["productId"] = json!(item);
    update.as_object_mut().unwrap().remove("vendorId");
    update.as_object_mut().unwrap().remove("sold");
    update["price"] = json!(35);
    assert_eq!(
        app.mutation(
            "products.updateProduct",
            update.clone(),
            Some(&erika.session)
        )
        .await
        .body["code"],
        "product.handedInFixed"
    );
    assert_eq!(
        app.query(
            "products.canDeleteProduct",
            json!({ "productId": item }),
            Some(&erika.session)
        )
        .await
        .body["value"],
        false
    );
    let delete = app
        .mutation(
            "products.deleteProduct",
            json!({ "id": item }),
            Some(&erika.session),
        )
        .await;
    assert_eq!(delete.body["code"], "product.acceptedNoDelete");
    // Handed in items cannot be withdrawn by the seller
    let remove = app
        .mutation(
            "eventProducts.removeProductFromEvent",
            json!({ "eventId": event, "productId": item }),
            Some(&erika.session),
        )
        .await;
    assert_eq!(remove.body["code"], "product.acceptedNoRemove");

    // Returned: back with the seller, editable and deletable
    set_status(&db, event, item, "returned").await;
    assert_eq!(locked().await.body["value"], false);
    assert_eq!(
        app.mutation("products.updateProduct", update, Some(&erika.session))
            .await
            .status,
        StatusCode::OK
    );
    app.mutation(
        "products.deleteProduct",
        json!({ "id": item }),
        Some(&erika.session),
    )
    .await;
    let left: i64 = scalar!(&db, "SELECT count(*) FROM products WHERE id = $1", item);
    assert_eq!(left, 0);
    let mine = app
        .query("products.getMyProducts", json!({}), Some(&erika.session))
        .await;
    assert_eq!(mine.body["value"], json!([]));
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn set_product_events_replaces_announcements_only(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let erika = seller(&db, "Erika").await;
    let category = fixtures::category(&db, "Spielzeug").await;
    let spec = |title| EventSpec {
        features: json!({ "photosOptional": true }),
        ..EventSpec::new(title, organizer)
    };
    let (a, b, c) = (
        fixtures::event(&db, spec("A")).await,
        fixtures::event(&db, spec("B")).await,
        fixtures::event(&db, spec("C")).await,
    );
    let item = add(&app, &erika, product_args(&erika, category, vec![])).await;
    for event in [a, b, c] {
        takes_part(&app, event, &erika).await;
    }
    let set = |events: Vec<Uuid>| {
        let (app, session, args) = (
            &app,
            erika.session.clone(),
            json!({ "productId": item, "eventIds": events }),
        );
        async move {
            app.mutation("eventProducts.setProductEvents", args, Some(&session))
                .await
        }
    };
    set(vec![a, b]).await;
    set_status(&db, b, item, "available").await;
    // Deselecting B keeps its intake, A goes, C is new
    set(vec![c]).await.ok();
    assert_eq!(status_of(&db, a, item).await, None);
    assert_eq!(status_of(&db, b, item).await.as_deref(), Some("available"));
    assert_eq!(status_of(&db, c, item).await.as_deref(), Some("announced"));
    let ids = app
        .query(
            "eventProducts.getEventIdsForProduct",
            json!({ "productId": item }),
            None,
        )
        .await;
    assert_eq!(ids.body["value"], json!([b, c]));

    let past = fixtures::event(
        &db,
        EventSpec {
            start_hours: -10,
            end_hours: -5,
            ..spec("Vorbei")
        },
    )
    .await;
    assert_eq!(set(vec![c, past]).await.body["code"], "product.pastNoLink");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn who_sees_which_items_of_an_event(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let erika = seller(&db, "Erika").await;
    let category = fixtures::category(&db, "Spielzeug").await;
    let event = fixtures::event(
        &db,
        EventSpec {
            features: json!({ "photosOptional": true }),
            ..EventSpec::new("Basar", organizer)
        },
    )
    .await;
    let ready = add(&app, &erika, product_args(&erika, category, vec![])).await;
    let mut draft_args = product_args(&erika, category, vec![]);
    draft_args["readyForSale"] = json!(false);
    draft_args["minimumPrice"] = json!(10);
    let draft = add(&app, &erika, draft_args).await;
    announce(&app, &erika, event, ready).await;
    announce(&app, &erika, event, draft).await;
    let ids = |reply: common::Reply| -> Vec<Value> {
        reply.body["value"]
            .as_array()
            .unwrap()
            .iter()
            .map(|p| p["_id"].clone())
            .collect()
    };

    assert_eq!(
        ids(app
            .query(
                "eventProducts.getProductsForEvent",
                json!({ "eventId": event }),
                None
            )
            .await),
        vec![json!(ready)]
    );
    let own = app
        .query(
            "eventProducts.getProductsForEvent",
            json!({ "eventId": event }),
            Some(&erika.session),
        )
        .await;
    assert_eq!(own.body["value"].as_array().unwrap().len(), 2);
    assert!(own.body["value"][1].get("minimumPrice").is_none());
    assert_eq!(own.body["value"][0]["status"], "announced");

    let manage = |session: Option<String>| {
        let app = &app;
        async move {
            app.query(
                "eventProducts.getProductsForEventManagement",
                json!({ "eventId": event }),
                session.as_deref(),
            )
            .await
        }
    };
    assert_eq!(
        manage(Some(erika.session.clone())).await.body["code"],
        "auth.forbidden"
    );
    let team = manage(Some(fixtures::session(&db, organizer).await)).await;
    assert_eq!(team.body["value"][1]["minimumPrice"], 10.0);
    let detail = app
        .query(
            "eventProducts.getEventProduct",
            json!({ "eventId": event, "productId": ready }),
            Some(&fixtures::session(&db, organizer).await),
        )
        .await;
    assert_eq!(detail.body["value"]["vendor"]["name"], "Erika");
    assert_eq!(detail.body["value"]["product"]["title"], "Kinderfahrrad");
    assert_eq!(detail.body["value"]["status"], "announced");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn without_the_online_list_items_open_by_their_label_only(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let erika = seller(&db, "Erika").await;
    let category = fixtures::category(&db, "Spielzeug").await;
    let event = fixtures::event(
        &db,
        EventSpec {
            features: json!({ "photosOptional": true, "publicCatalog": false }),
            ..EventSpec::new("Basar", organizer)
        },
    )
    .await;
    let item = add(&app, &erika, product_args(&erika, category, vec![])).await;
    announce(&app, &erika, event, item).await;
    let list = |session: Option<String>| {
        let app = &app;
        async move {
            app.query(
                "eventProducts.getProductsForEvent",
                json!({ "eventId": event }),
                session.as_deref(),
            )
            .await
            .body["value"]
                .as_array()
                .unwrap()
                .len()
        }
    };
    // Visitors get no list, the seller still sees the own item, the team all
    assert_eq!(list(None).await, 0);
    assert_eq!(list(Some(erika.session.clone())).await, 1);
    assert_eq!(list(Some(fixtures::session(&db, organizer).await)).await, 1);
    // The label's QR code still opens the price page, but search engines stay out
    let page = app
        .query("products.getProduct", json!({ "productId": item }), None)
        .await;
    assert_eq!(page.body["value"]["title"], "Kinderfahrrad");
    assert_eq!(page.body["value"]["indexable"], false);
    assert_eq!(
        page.body["value"]["activeListing"]["features"]["publicCatalog"],
        false
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn intake_return_and_undo_by_the_team(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let team = fixtures::session(&db, organizer).await;
    let erika = seller(&db, "Erika").await;
    let category = fixtures::category(&db, "Spielzeug").await;
    let event = fixtures::event(
        &db,
        EventSpec {
            features: json!({ "photosOptional": true }),
            ..EventSpec::new("Basar", organizer)
        },
    )
    .await;
    fixtures::role(&db, event, erika.id, "seller").await;
    let (a, b) = (
        add(&app, &erika, product_args(&erika, category, vec![])).await,
        add(&app, &erika, product_args(&erika, category, vec![])).await,
    );
    announce(&app, &erika, event, a).await;
    announce(&app, &erika, event, b).await;
    let args = json!({ "eventId": event, "vendorId": erika.id });
    assert_eq!(
        app.mutation(
            "eventProducts.markAllVendorProductsAvailable",
            args.clone(),
            Some(&erika.session)
        )
        .await
        .body["code"],
        "auth.forbidden"
    );
    assert_eq!(
        app.mutation(
            "eventProducts.markAllVendorProductsAvailable",
            args.clone(),
            Some(&team)
        )
        .await
        .body["value"],
        json!({ "updatedCount": 2 })
    );
    assert_eq!(
        app.mutation(
            "eventProducts.markAllVendorProductsReturned",
            args.clone(),
            Some(&team)
        )
        .await
        .body["value"],
        json!({ "updatedCount": 2 })
    );

    let relation: Uuid = scalar!(
        &db,
        "SELECT id FROM event_products WHERE product_id = $1",
        a
    );
    assert_eq!(
        app.mutation(
            "eventProducts.undoReturn",
            json!({ "eventProductId": relation }),
            Some(&team)
        )
        .await
        .body["code"],
        "feature.disabled"
    );
    exec!(
        &db,
        "INSERT INTO feature_flags (key, value) VALUES ('allow_undo_inventory_actions', true)",
    );
    assert_eq!(
        app.mutation(
            "eventProducts.undoReturn",
            json!({ "eventProductId": relation }),
            Some(&team)
        )
        .await
        .body["value"],
        json!({ "success": true })
    );
    assert_eq!(status_of(&db, event, a).await.as_deref(), Some("available"));
    assert_eq!(
        app.mutation(
            "eventProducts.undoReturn",
            json!({ "eventProductId": relation }),
            Some(&team)
        )
        .await
        .body["code"],
        "product.notReturned"
    );

    // A location only with the intake, and only one of the event
    let location: Uuid = scalar!(
        &db,
        "INSERT INTO event_location_categories (event_id, label) VALUES ($1, 'Halle') RETURNING id",
        event
    );
    let with_location = |status: &str, location: Uuid| json!({ "eventProductId": relation, "status": status, "locationCategoryId": location });
    assert_eq!(
        app.mutation(
            "eventProducts.updateProductStatus",
            with_location("returned", location),
            Some(&team)
        )
        .await
        .body["code"],
        "event.locationOnlyOnAccept"
    );
    assert_eq!(
        app.mutation(
            "eventProducts.updateProductStatus",
            with_location("available", Uuid::new_v4()),
            Some(&team)
        )
        .await
        .body["code"],
        "event.invalidLocationCategory"
    );
    app.mutation(
        "eventProducts.updateProductStatus",
        with_location("available", location),
        Some(&team),
    )
    .await;
    let locations = app
        .query(
            "eventProducts.getEventLocationsForProduct",
            json!({ "productId": a }),
            None,
        )
        .await;
    assert_eq!(
        locations.body["value"],
        json!([{ "eventId": event, "locationLabel": "Halle" }])
    );

    app.mutation(
        "eventProducts.setEventProductNote",
        json!({ "eventProductId": relation, "note": " Haken 12 " }),
        Some(&team),
    )
    .await;
    let note: Option<String> = scalar!(
        &db,
        "SELECT internal_note FROM event_products WHERE id = $1",
        relation
    );
    assert_eq!(note.as_deref(), Some("Haken 12"));
    assert_eq!(
        app.mutation(
            "eventProducts.setEventProductNote",
            json!({ "eventProductId": relation, "note": "x" }),
            Some(&erika.session)
        )
        .await
        .body["code"],
        "auth.forbidden"
    );

    // Paid out: no more changes to the seller's items
    exec!(
        &db,
        "INSERT INTO event_sellers (event_id, user_id, total_fee, commission_fee, payout_amount, payout_received) VALUES ($1, $2, 0, 0, 0, true)",
        event,
        erika.id
    );
    let reply = app
        .mutation(
            "eventProducts.updateProductStatus",
            json!({ "eventProductId": relation, "status": "returned" }),
            Some(&team),
        )
        .await;
    assert_eq!(reply.body["code"], "seller.paidOutUndoFirst");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn discounts_during_the_running_event(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let erika = seller(&db, "Erika").await;
    let category = fixtures::category(&db, "Spielzeug").await;
    let running = fixtures::event(
        &db,
        EventSpec {
            start_hours: -1,
            end_hours: 5,
            features: json!({ "itemRegistrationEndsAt": fixtures::ITEMS_UNTIL_THE_END, "photosOptional": true, "maxDiscountPercent": 30 }),
            ..EventSpec::new("Läuft", organizer)
        },
    )
    .await;
    let item = add(&app, &erika, product_args(&erika, category, vec![])).await;
    announce(&app, &erika, running, item).await;
    let discount = |percent: f64| {
        let (app, session, args) = (
            &app,
            erika.session.clone(),
            json!({ "eventId": running, "productId": item, "discountPercent": percent }),
        );
        async move {
            app.mutation("eventProducts.updateProductDiscount", args, Some(&session))
                .await
                .body
        }
    };
    assert_eq!(discount(10.0).await["code"], "discount.onlyAvailable");
    set_status(&db, running, item, "available").await;
    assert_eq!(discount(40.0).await["code"], "discount.max");
    assert_eq!(discount(20.0).await["value"], Value::Null);
    assert_eq!(discount(10.0).await["code"], "discount.onlyIncrease");
    let product = app
        .query(
            "products.getProduct",
            json!({ "productId": item }),
            Some(&erika.session),
        )
        .await
        .body["value"]
        .clone();
    assert_eq!(product["discountPercent"], 20.0);
    assert_eq!(
        product["discountRules"],
        json!({ "allowed": true, "maxDiscountPercent": 30 })
    );
    assert_eq!(
        (
            product["eventStatuses"][0]["status"].clone(),
            product["isAvailable"].clone(),
            product["isLocked"].clone()
        ),
        (json!("available"), json!(true), json!(true))
    );

    let upcoming = fixtures::event(
        &db,
        EventSpec {
            features: json!({ "photosOptional": true }),
            ..EventSpec::new("Bald", organizer)
        },
    )
    .await;
    let other = add(&app, &erika, product_args(&erika, category, vec![])).await;
    announce(&app, &erika, upcoming, other).await;
    let reply = app
        .mutation(
            "eventProducts.updateProductDiscount",
            json!({ "eventId": upcoming, "productId": other, "discountPercent": 10 }),
            Some(&erika.session),
        )
        .await;
    assert_eq!(reply.body["code"], "discount.notRunning");
    let none = fixtures::event(
        &db,
        EventSpec {
            start_hours: -1,
            end_hours: 5,
            features: json!({ "discounts": false }),
            ..EventSpec::new("Ohne", organizer)
        },
    )
    .await;
    let reply = app
        .mutation(
            "eventProducts.updateProductDiscount",
            json!({ "eventId": none, "productId": other, "discountPercent": 10 }),
            Some(&erika.session),
        )
        .await;
    assert_eq!(reply.body["code"], "discount.none");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn my_products_with_offers_questions_and_sales(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let erika = seller(&db, "Erika").await;
    let buyer = fixtures::user(&db, "Buyer").await;
    let category = fixtures::category(&db, "Spielzeug").await;
    let event = fixtures::event(
        &db,
        EventSpec {
            features: json!({ "photosOptional": true }),
            ..EventSpec::new("Basar", organizer)
        },
    )
    .await;
    let open = add(&app, &erika, product_args(&erika, category, vec![])).await;
    let relation: Uuid =
        serde_json::from_value(announce(&app, &erika, event, open).await.body["value"].clone())
            .unwrap();
    exec!(
        &db,
        "INSERT INTO product_offers (event_id, product_id, event_product_id, buyer_id, amount, status) VALUES ($1, $2, $3, $4, 30, 'pending')",
        event,
        open,
        relation,
        buyer
    );
    exec!(
        &db,
        "INSERT INTO product_questions (event_id, product_id, asker_id, question) VALUES ($1, $2, $3, 'Größe?')",
        event,
        open,
        buyer
    );
    let sold = add(&app, &erika, product_args(&erika, category, vec![])).await;
    exec!(&db, "UPDATE products SET sold = true WHERE id = $1", sold);
    fixtures::purchase(&db, event, sold, erika.id, (40.0, 4.0, 36.0)).await;

    let mine = app
        .query("products.getMyProducts", json!({}), Some(&erika.session))
        .await
        .body["value"]
        .clone();
    let open = mine
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["_id"] == json!(open))
        .unwrap();
    assert_eq!(
        (
            open["pendingOfferCount"].clone(),
            open["unansweredQuestionCount"].clone()
        ),
        (json!(1), json!(1))
    );
    assert_eq!(open["eventIds"], json!([event]));
    assert_eq!(
        (open["isLocked"].clone(), open["canDelete"].clone()),
        (json!(false), json!(true))
    );
    let sold = mine
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["_id"] == json!(sold))
        .unwrap();
    assert_eq!(sold["isLocked"], true);
    assert_eq!(sold["sale"]["totalAmount"], 40.0);
    assert_eq!(sold["sale"]["payout"], 36.0);
    assert_eq!(sold["sale"]["priceSource"], "list");
    assert_eq!(
        app.query("products.getMyProducts", json!({}), None)
            .await
            .body["code"],
        "auth.required"
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn organizers_see_the_seller_and_hidden_items_are_hidden(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let erika = seller(&db, "Erika").await;
    let category = fixtures::category(&db, "Spielzeug").await;
    let event = fixtures::event(
        &db,
        EventSpec {
            features: json!({ "photosOptional": true }),
            ..EventSpec::new("Basar", organizer)
        },
    )
    .await;
    let item = add(&app, &erika, product_args(&erika, category, vec![])).await;
    announce(&app, &erika, event, item).await;
    exec!(
        &db,
        "UPDATE users SET first_name = 'Erika', last_name = 'Muster', phone = '0731' WHERE id = $1",
        erika.id
    );

    let public = app
        .query("products.getProduct", json!({ "productId": item }), None)
        .await
        .body["value"]
        .clone();
    assert!(public.get("vendorFirstName").is_none());
    assert_eq!(public["isOrganizer"], false);
    assert_eq!(public["activeListing"]["eventTitle"], "Basar");
    assert_eq!(public["activeListing"]["features"]["photosOptional"], true);
    let as_organizer = fixtures::session(&db, organizer).await;
    let team = app
        .query(
            "products.getProduct",
            json!({ "productId": item }),
            Some(&as_organizer),
        )
        .await
        .body["value"]
        .clone();
    assert_eq!(
        (
            team["vendorFirstName"].clone(),
            team["vendorLastName"].clone(),
            team["vendorPhone"].clone()
        ),
        (json!("Erika"), json!("Muster"), json!("0731"))
    );
    assert_eq!(team["organizerEventId"], json!(event));

    exec!(
        &db,
        "UPDATE products SET hidden_at = now(), hidden_by = $2, hidden_reason = 'x' WHERE id = $1",
        item,
        organizer
    );
    assert_eq!(
        app.query("products.getProduct", json!({ "productId": item }), None)
            .await
            .body["value"],
        Value::Null
    );
    assert_eq!(
        app.query(
            "products.getProduct",
            json!({ "productId": item }),
            Some(&erika.session)
        )
        .await
        .body["value"]["moderation"]["reason"],
        "x"
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_bazaar_keeping_a_record_fixes_seller_and_item_data(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let as_organizer = fixtures::session(&db, organizer).await;
    let anna = seller(&db, "Anna Rad").await;
    exec!(&db, "UPDATE users SET first_name = 'Anna', last_name = 'Rad', phone = '0731 123', street = 'Münsterplatz 1',
           zip_code = '89073', city = 'Ulm', country = 'Deutschland' WHERE id = $1", anna.id);
    let bikes = fixtures::category(&db, "Fahrräder").await;
    let now = chrono::Utc::now().timestamp_millis() as f64;
    let event: Uuid = app
        .mutation(
            "events.createEvent",
            json!({
                "title": "Fahrradmarkt", "description": "", "location": "Münsterplatz",
                "startDate": now + 24.0 * 3_600_000.0, "endDate": now + 30.0 * 3_600_000.0,
                "categories": [bikes], "services": [], "contactInfo": "orga@test.de", "commission": 20,
                "visibility": "logged-in",
                "features": { "photosOptional": true, "privateSellersOnly": true, "fixedSellerData": true }
            }),
            Some(&as_organizer),
        )
        .await
        .body["value"]
        .as_str()
        .unwrap()
        .parse()
        .unwrap();
    app.mutation(
        "eventSeller.joinEvent",
        json!({ "eventId": event, "privateSeller": true }),
        Some(&anna.session),
    )
    .await;
    let mut args = product_args(&anna, bikes, vec![]);
    args["title"] = json!("Trekkingrad");
    args["price"] = json!(150);
    args["attributes"] = json!({ "frameNumber": "WBK123" });
    let bike = add(&app, &anna, args).await;
    let announced = announce(&app, &anna, event, bike).await;
    assert_eq!(announced.status, StatusCode::OK);
    let relation = announced.body["value"].clone();
    let fixed_profile = || app.query("users.isMyProfileFixed", json!({}), Some(&anna.session));
    let recorded = || async {
        app.query(
            "eventRoles.getVendorsForEvent",
            json!({ "eventId": event }),
            Some(&as_organizer),
        )
        .await
        .body["value"][0]["detailsRecorded"]
            .clone()
    };

    // Announced only: the organizer checks the details against the ID card, the seller may
    // still correct them and the item
    assert_eq!(fixed_profile().await.body["value"], false);
    assert_eq!(recorded().await, false);
    assert_eq!(
        app.mutation(
            "users.update",
            json!({ "street": "Münsterplatz 1a" }),
            Some(&anna.session)
        )
        .await
        .status,
        StatusCode::OK
    );
    let mut update = product_args(&anna, bikes, vec![]);
    update["productId"] = json!(bike);
    update.as_object_mut().unwrap().remove("vendorId");
    update.as_object_mut().unwrap().remove("sold");
    update["title"] = json!("Trekkingrad");
    update["price"] = json!(150);
    update["attributes"] = json!({ "frameNumber": "WBK123" });
    assert_eq!(
        app.mutation(
            "products.updateProduct",
            update.clone(),
            Some(&anna.session)
        )
        .await
        .status,
        StatusCode::OK
    );

    // Accepted on site: seller and item are recorded and fixed
    app.mutation(
        "eventProducts.updateProductStatus",
        json!({ "eventProductId": relation, "status": "available" }),
        Some(&as_organizer),
    )
    .await
    .ok();
    let snapshot: Value = scalar!(
        &db,
        "SELECT seller_snapshot FROM event_sellers WHERE event_id = $1",
        event
    );
    assert_eq!(
        (
            snapshot["lastName"].clone(),
            snapshot["street"].clone(),
            snapshot["email"].clone()
        ),
        (
            json!("Rad"),
            json!("Münsterplatz 1a"),
            json!("anna.rad@test.example")
        )
    );
    assert_eq!(fixed_profile().await.body["value"], true);
    assert_eq!(recorded().await, true);

    // Handed in, the item is locked anyway. Returned during the bazaar, title, price and
    // required fields stay fixed; the description does not
    app.mutation(
        "eventProducts.updateProductStatus",
        json!({ "eventProductId": relation, "status": "returned" }),
        Some(&as_organizer),
    )
    .await
    .ok();
    update["description"] = json!("Neu: mit Licht");
    app.mutation(
        "products.updateProduct",
        update.clone(),
        Some(&anna.session),
    )
    .await
    .ok();
    update["price"] = json!(140);
    assert_eq!(
        app.mutation(
            "products.updateProduct",
            update.clone(),
            Some(&anna.session)
        )
        .await
        .body["code"],
        "product.dataFixed"
    );
    let fixed = app
        .query(
            "eventProducts.getFixedItemData",
            json!({ "productId": bike }),
            None,
        )
        .await;
    assert_eq!(
        fixed.body["value"],
        json!({ "fixed": true, "fieldKeys": [] })
    );

    // Taken in again and sold: later profile changes do not reach the record, the sale is
    // linked to it
    app.mutation(
        "eventProducts.updateProductStatus",
        json!({ "eventProductId": relation, "status": "available" }),
        Some(&as_organizer),
    )
    .await
    .ok();
    exec!(
        &db,
        "UPDATE users SET street = 'Später 9' WHERE id = $1",
        anna.id
    );
    exec!(
        &db,
        "UPDATE events SET start_date = now() - interval '1 hour' WHERE id = $1",
        event
    );
    app.mutation(
        "purchases.sellProduct",
        json!({ "eventProductId": relation }),
        Some(&as_organizer),
    )
    .await
    .ok();
    assert_eq!(
        app.query(
            "sellerRecords.getProofOfOffers",
            json!({ "eventId": event }),
            Some(&anna.session)
        )
        .await
        .body["code"],
        "auth.forbidden"
    );
    let proof = app
        .query(
            "sellerRecords.getProofOfOffers",
            json!({ "eventId": event }),
            Some(&as_organizer),
        )
        .await
        .body["value"]
        .clone();
    assert_eq!(proof["items"].as_array().unwrap().len(), 1);
    let item = &proof["items"][0];
    assert_eq!(
        (
            item["title"].clone(),
            item["category"].clone(),
            item["price"].clone(),
            item["status"].clone(),
            item["soldFor"].clone()
        ),
        (
            json!("Trekkingrad"),
            json!("Fahrräder"),
            json!(150.0),
            json!("sold"),
            json!(150.0)
        )
    );
    assert_eq!(item["attributes"][0]["value"], "WBK123");
    assert_eq!(
        (
            item["seller"]["sellerNumber"].clone(),
            item["seller"]["street"].clone(),
            item["seller"]["fromRecord"].clone()
        ),
        (json!(1), json!("Münsterplatz 1a"), json!(true))
    );
    assert!(item["seller"]["privateSellerConfirmedAt"].is_f64());
    assert_eq!(proof["event"]["title"], "Fahrradmarkt");
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_proof_lists_accepted_items_also_after_the_seller_deleted_them(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let team = fixtures::session(&db, organizer).await;
    let erika = seller(&db, "Erika").await;
    let category = fixtures::category(&db, "Spielzeug").await;
    let event = fixtures::event(
        &db,
        EventSpec {
            start_hours: -1,
            end_hours: 5,
            features: json!({ "itemRegistrationEndsAt": fixtures::ITEMS_UNTIL_THE_END, "photosOptional": true, "fixedSellerData": true }),
            ..EventSpec::new("Nachweis", organizer)
        },
    )
    .await;
    fixtures::role(&db, event, erika.id, "seller").await;
    fixtures::event_seller(&db, event, erika.id, 4, false).await;
    let mut args = product_args(&erika, category, vec![]);
    args["title"] = json!("Roller");
    let accepted = add(&app, &erika, args).await;
    let mut args = product_args(&erika, category, vec![]);
    args["title"] = json!("Nie gebracht");
    let missing = add(&app, &erika, args).await;
    let relation = announce(&app, &erika, event, accepted).await.body["value"].clone();
    announce(&app, &erika, event, missing).await;
    let status = |status: &str| {
        app.mutation(
            "eventProducts.updateProductStatus",
            json!({ "eventProductId": relation, "status": status }),
            Some(&team),
        )
    };
    assert_eq!(status("available").await.status, StatusCode::OK);

    // Not handed in: the seller may still withdraw it after the start
    app.mutation(
        "eventProducts.removeProductFromEvent",
        json!({ "eventId": event, "productId": missing }),
        Some(&erika.session),
    )
    .await
    .ok();

    // Returned and deleted: the record stays
    assert_eq!(status("returned").await.status, StatusCode::OK);
    app.mutation(
        "products.deleteProduct",
        json!({ "id": accepted }),
        Some(&erika.session),
    )
    .await
    .ok();
    assert_eq!(status_of(&db, event, accepted).await, None);
    let proof = app
        .query(
            "sellerRecords.getProofOfOffers",
            json!({ "eventId": event }),
            Some(&team),
        )
        .await
        .body["value"]["items"]
        .clone();
    assert_eq!(proof.as_array().unwrap().len(), 1, "{proof}");
    assert_eq!(
        (
            proof[0]["title"].clone(),
            proof[0]["status"].clone(),
            proof[0]["productId"].clone(),
            proof[0]["seller"]["sellerNumber"].clone()
        ),
        (json!("Roller"), json!("returned"), Value::Null, json!(4))
    );
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn upload_url_and_image_urls(db: PgPool) {
    let app = TestApp::new(db.clone());
    let erika = seller(&db, "Erika").await;
    assert_eq!(
        app.mutation("products.generateUploadUrl", json!({}), None)
            .await
            .body["code"],
        "auth.loginToUpload"
    );
    let url = app
        .mutation(
            "products.generateUploadUrl",
            json!({}),
            Some(&erika.session),
        )
        .await;
    assert_eq!(url.body["value"], "https://bazarpro.test/api/files");
    let image = photo(&app, &erika).await;
    let urls = app
        .query(
            "products.getImageUrls",
            json!({ "storageIds": [image, Uuid::new_v4()] }),
            None,
        )
        .await;
    assert_eq!(
        urls.body["value"],
        json!([format!(
            "https://bazarpro.test/api/files/{}",
            image.as_str().unwrap()
        )])
    );
    let refused = app
        .query(
            "products.getImageUrls",
            json!({ "storageIds": vec![image; 201] }),
            None,
        )
        .await;
    assert_eq!(refused.body["code"], "INVALID_ARGUMENTS");
}

/// It listed every item to anyone, also drafts and those of closed bazaars.
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn there_is_no_list_of_all_items(db: PgPool) {
    let app = TestApp::new(db);
    let reply = app
        .query("products.getProductsWithEvents", json!({}), None)
        .await;
    assert_eq!(reply.body["code"], "FUNCTION_NOT_FOUND");
}

/// A category below another one, as an admin arranges them.
async fn sub_category(db: &PgPool, label: &str, parent: Uuid) -> Uuid {
    scalar!(
        db,
        "INSERT INTO categories (label, parent_id) VALUES ($1, $2) RETURNING id",
        label,
        parent
    )
}

async fn allow(db: &PgPool, event: Uuid, categories: &[Uuid]) {
    for (position, category) in categories.iter().enumerate() {
        exec!(
            db,
            "INSERT INTO event_categories (event_id, position, category_id) VALUES ($1, $2, $3)",
            event,
            position as i32,
            category
        );
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn items_go_into_sub_categories_a_bazaar_allows(db: PgPool) {
    let app = TestApp::new(db.clone());
    let erika = seller(&db, "Erika").await;
    let bikes = fixtures::category(&db, "Fahrräder").await;
    let trekking = sub_category(&db, "Trekkingräder", bikes).await;
    let trailers = sub_category(&db, "Fahrradanhänger", bikes).await;
    let books = fixtures::category(&db, "Bücher").await;
    let image = photo(&app, &erika).await;

    // A main category with sub-categories only groups them
    let main = app
        .mutation(
            "products.addProduct",
            product_args(&erika, bikes, vec![image.clone()]),
            Some(&erika.session),
        )
        .await;
    assert_eq!(main.body["code"], "product.chooseSubcategory");
    let bike = add(
        &app,
        &erika,
        product_args(&erika, trekking, vec![image.clone()]),
    )
    .await;
    let book = add(
        &app,
        &erika,
        product_args(&erika, books, vec![image.clone()]),
    )
    .await;

    // A bazaar that allows "Fahrräder" takes its sub-categories, nothing else
    let organizer = fixtures::user(&db, "Olga").await;
    let market = fixtures::event(&db, EventSpec::new("Radmarkt", organizer)).await;
    allow(&db, market, &[bikes]).await;
    assert_eq!(
        announce(&app, &erika, market, bike).await.status,
        StatusCode::OK
    );
    let refused = announce(&app, &erika, market, book).await;
    assert_eq!(refused.body["code"], "product.categoryNotAllowed");
    assert_eq!(
        refused.body["message"],
        "Diese Kategorie ist bei „Radmarkt“ nicht erlaubt."
    );

    // One that allows single sub-categories takes only those
    let picky = fixtures::event(&db, EventSpec::new("Nur Trekking", organizer)).await;
    allow(&db, picky, &[trekking]).await;
    assert_eq!(
        announce(&app, &erika, picky, bike).await.status,
        StatusCode::OK
    );

    // An announced item cannot move to a category one of its bazaars does not take
    let args = json!({
        "productId": bike,
        "title": "Kinderfahrrad",
        "description": "Gut erhalten",
        "condition": "good",
        "productCategory": trailers,
        "images": [image],
        "price": 40,
        "readyForSale": true,
    });
    let moved = app
        .mutation("products.updateProduct", args, Some(&erika.session))
        .await;
    assert_eq!(moved.body["code"], "product.categoryNotAllowed");
}

/// `products.updateProduct` of a whole item, as the form sends it, with its bazaars.
async fn update(
    app: &TestApp,
    seller: &Seller,
    product: Uuid,
    mut args: Value,
    events: &[Uuid],
) -> common::Reply {
    let object = args.as_object_mut().unwrap();
    object.remove("vendorId");
    object.remove("sold");
    object.insert("productId".into(), json!(product));
    object.insert("eventIds".into(), json!(events));
    app.mutation("products.updateProduct", args, Some(&seller.session))
        .await
}

/// #464: a field the bazaar asks for and the bazaar itself are saved in one step. Before,
/// one of the two was always checked against the state without the other.
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn required_field_and_bazaar_are_saved_in_one_step(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let erika = seller(&db, "Erika").await;
    let bikes = fixtures::category(&db, "Fahrräder").await;
    let bazaar = async |photos_optional: bool| {
        let event = fixtures::event(
            &db,
            EventSpec {
                features: json!({
                    "photosOptional": photos_optional, "requiredFields": ["frameNumber"]
                }),
                ..EventSpec::new("Radmarkt", organizer)
            },
        )
        .await;
        takes_part(&app, event, &erika).await;
        event
    };
    let image = photo(&app, &erika).await;
    for with_photo in [false, true] {
        let event = bazaar(!with_photo).await;
        let id = add(&app, &erika, product_args(&erika, bikes, vec![])).await;
        let bare = product_args(&erika, bikes, vec![]);
        let mut complete = product_args(
            &erika,
            bikes,
            if with_photo {
                vec![image.clone()]
            } else {
                vec![]
            },
        );
        complete["attributes"] = json!({ "frameNumber": "WBK1" });

        // All or nothing: without the field neither the text nor the bazaar is saved
        let mut renamed = bare.clone();
        renamed["title"] = json!("Anderes Rad");
        assert_eq!(
            update(&app, &erika, id, renamed, &[event]).await.body["code"],
            "product.incomplete"
        );
        assert_eq!(status_of(&db, event, id).await, None);
        let title: String = scalar!(&db, "SELECT title FROM products WHERE id = $1", id);
        assert_eq!(title, "Kinderfahrrad");

        // Joining: field (and photo) with the bazaar
        update(&app, &erika, id, complete.clone(), &[event])
            .await
            .ok();
        assert_eq!(
            status_of(&db, event, id).await.as_deref(),
            Some("announced")
        );
        // Emptied while it stays there: refused
        assert!(update(&app, &erika, id, bare.clone(), &[event]).await.body["code"].is_string());
        // Leaving: field (and photo) emptied with the bazaar
        update(&app, &erika, id, bare, &[]).await.ok();
        assert_eq!(status_of(&db, event, id).await, None);
    }
}

/// #482: after the hand-in the seller still edits what neither the label nor the sale
/// depends on.
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_handed_in_item_keeps_description_photos_and_offers_open(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let erika = seller(&db, "Erika").await;
    let bikes = fixtures::category(&db, "Fahrräder").await;
    let toys = fixtures::category(&db, "Spielzeug").await;
    let running = EventSpec {
        start_hours: -1,
        end_hours: 5,
        features: json!({ "itemRegistrationEndsAt": fixtures::ITEMS_UNTIL_THE_END }),
        ..EventSpec::new("Läuft", organizer)
    };
    let event = fixtures::event(&db, running).await;
    let (first, second) = (photo(&app, &erika).await, photo(&app, &erika).await);
    let mut args = product_args(&erika, bikes, vec![first]);
    args["attributes"] = json!({ "frameNumber": "WBK1" });
    let id = add(&app, &erika, args.clone()).await;
    announce(&app, &erika, event, id).await.ok();
    set_status(&db, event, id, "available").await;

    let save = async |change: Value| {
        let mut args = args.clone();
        args.as_object_mut()
            .unwrap()
            .extend(change.as_object().unwrap().clone());
        update(&app, &erika, id, args, &[event]).await
    };
    save(json!({
        "description": "Neue Klingel", "images": [second], "acceptsOffers": true, "minimumPrice": 30
    }))
    .await
    .ok();
    let stored: (String, bool, f64) = row!(
        &db,
        "SELECT description, accepts_offers, minimum_price::float8 FROM products WHERE id = $1",
        id
    );
    assert_eq!(stored, ("Neue Klingel".into(), true, 30.0));
    for fixed in [
        json!({ "title": "Rennrad" }),
        json!({ "price": 41 }),
        json!({ "condition": "new" }),
        json!({ "productCategory": toys }),
        json!({ "attributes": { "frameNumber": "WBK2" } }),
    ] {
        assert_eq!(
            save(fixed.clone()).await.body["code"],
            "product.handedInFixed",
            "{fixed}"
        );
    }
    // The bazaar asks for a photo: the last one stays
    assert_eq!(
        save(json!({ "images": [] })).await.body["code"],
        "product.photoRequired"
    );
    // Untouched bazaar or not in the list: the team has it, it stays there
    update(&app, &erika, id, args.clone(), &[]).await.ok();
    assert_eq!(
        status_of(&db, event, id).await.as_deref(),
        Some("available")
    );
    // Only the owner
    let other = seller(&db, "Other").await;
    assert_eq!(
        update(&app, &other, id, args.clone(), &[event]).await.body["code"],
        "auth.forbidden"
    );
    // Sold or donated: gone, nothing changes any more
    for status in ["sold", "donated"] {
        set_status(&db, event, id, status).await;
        assert_eq!(save(json!({})).await.body["code"], "product.locked");
    }
}

/// #494: a category only has to fit the bazaars still to come.
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_finished_bazaar_does_not_restrict_the_category(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let erika = seller(&db, "Erika").await;
    let bikes = fixtures::category(&db, "Fahrräder").await;
    let toys = fixtures::category(&db, "Spielzeug").await;
    let mut events = Vec::new();
    for (start_hours, end_hours) in [(-48, -40), (24, 30)] {
        let event = fixtures::event(
            &db,
            EventSpec {
                start_hours,
                end_hours,
                features: json!({ "photosOptional": true }),
                ..EventSpec::new("Radmarkt", organizer)
            },
        )
        .await;
        allow(&db, event, &[bikes]).await;
        events.push(event);
    }
    let id = add(&app, &erika, product_args(&erika, bikes, vec![])).await;
    fixtures::event_product(&db, events[0], id, "returned").await;
    let toy = product_args(&erika, toys, vec![]);
    update(&app, &erika, id, toy, &[events[0]]).await.ok();

    let bike = add(&app, &erika, product_args(&erika, bikes, vec![])).await;
    announce(&app, &erika, events[1], bike).await.ok();
    let refused = update(
        &app,
        &erika,
        bike,
        product_args(&erika, toys, vec![]),
        &[events[1]],
    )
    .await;
    assert_eq!(refused.body["code"], "product.categoryNotAllowed");
}

/// #472: where the item is, for its seller; #475: which bazaar the team manages it at.
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_seller_sees_the_state_at_each_bazaar_and_the_team_the_running_one(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = fixtures::user(&db, "Orga").await;
    let team = fixtures::session(&db, organizer).await;
    let admin = fixtures::session(&db, fixtures::admin(&db, "Admin").await).await;
    let erika = seller(&db, "Erika").await;
    let id = fixtures::product(&db, erika.id, "Ski", 50.0).await;
    let mut events = Vec::new();
    for (title, start_hours, end_hours, status) in [
        ("Später", 100, 110, "announced"),
        ("Vorbei", -100, -90, "returned"),
        ("Nie dort", -200, -190, "announced"),
        ("Läuft", -1, 5, "available"),
        ("Bald", 24, 30, "announced"),
    ] {
        let event = fixtures::event(
            &db,
            EventSpec {
                start_hours,
                end_hours,
                ..EventSpec::new(title, organizer)
            },
        )
        .await;
        events.push((event, fixtures::event_product(&db, event, id, status).await));
    }
    let (running, running_relation) = events[3];
    let details = async |session: &str| {
        app.query(
            "products.getProduct",
            json!({ "productId": id }),
            Some(session),
        )
        .await
        .body["value"]
            .clone()
    };
    let statuses = async || -> Vec<(String, String)> {
        details(&erika.session).await["eventStatuses"]
            .as_array()
            .unwrap()
            .iter()
            .map(|at| {
                (
                    at["eventTitle"].as_str().unwrap().to_owned(),
                    at["status"].as_str().unwrap().to_owned(),
                )
            })
            .collect()
    };
    let mine = async || {
        app.query("products.getMyProducts", json!({}), Some(&erika.session))
            .await
            .body["value"][0]["eventStatus"]
            .clone()
    };
    let expected = |running: &str| {
        [
            ("Läuft", running),
            ("Bald", "announced"),
            ("Später", "announced"),
            ("Vorbei", "returned"),
        ]
        .map(|(title, status)| (title.to_owned(), status.to_owned()))
        .to_vec()
    };
    assert_eq!(statuses().await, expected("available"));
    assert_eq!(mine().await, "available");
    // Nobody else learns the states
    assert_eq!(details(&team).await["eventStatuses"], Value::Null);
    for session in [&team, &admin] {
        assert_eq!(
            details(session).await["organizerEventId"],
            json!(running),
            "the running bazaar comes first"
        );
    }

    // An agreed price reserves it
    exec!(
        &db,
        "INSERT INTO product_offers (event_id, product_id, event_product_id, buyer_id, amount, status)
         VALUES ($1, $2, $3, $4, 40, 'accepted')",
        running,
        id,
        running_relation,
        organizer
    );
    let app = TestApp::new(db.clone());
    let at_event = app
        .query(
            "eventProducts.getMyEventProductStatuses",
            json!({ "eventId": running }),
            Some(&erika.session),
        )
        .await;
    assert_eq!(at_event.body["value"][0]["status"], "reserved");
    let own = app
        .query("products.getMyProducts", json!({}), Some(&erika.session))
        .await;
    assert_eq!(own.body["value"][0]["eventStatus"], "reserved");
    let managed = app
        .query(
            "eventProducts.getEventProduct",
            json!({ "eventId": running, "productId": id }),
            Some(&team),
        )
        .await;
    assert_eq!(managed.body["value"]["reserved"], true);
    // The team reads it in its list and when scanning
    let list = app
        .query(
            "eventProducts.getProductsForEventManagement",
            json!({ "eventId": running }),
            Some(&team),
        )
        .await;
    assert_eq!(list.body["value"][0]["status"], "available");
    assert_eq!(list.body["value"][0]["reserved"], true);
    exec!(&db, "UPDATE product_offers SET status = 'rejected'");
    let list = app
        .query(
            "eventProducts.getProductsForEventManagement",
            json!({ "eventId": running }),
            Some(&team),
        )
        .await;
    assert!(list.body["value"][0].get("reserved").is_none());
}

/// Whether the seller's only item has a printed label (products.getMyProducts).
async fn label_printed(app: &TestApp, seller: &Seller) -> bool {
    let reply = app
        .query("products.getMyProducts", json!({}), Some(&seller.session))
        .await
        .ok();
    reply.body["value"][0]["labelPrintedAt"].is_number()
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn labels_are_missing_until_printed_and_again_after_a_change(db: PgPool) {
    let app = TestApp::new(db.clone());
    let erika = seller(&db, "Erika").await;
    let other = seller(&db, "Other").await;
    let category = fixtures::category(&db, "Fahrräder").await;
    let image = photo(&app, &erika).await;
    let id = add(&app, &erika, product_args(&erika, category, vec![image])).await;
    assert!(!label_printed(&app, &erika).await);

    // Only who may print the labels marks them printed
    let foreign = app
        .mutation(
            "labels.markPrinted",
            json!({ "productIds": [id] }),
            Some(&other.session),
        )
        .await;
    assert_eq!(foreign.body["code"], "auth.forbidden");
    assert!(!label_printed(&app, &erika).await);

    app.mutation(
        "labels.markPrinted",
        json!({ "productIds": [id] }),
        Some(&erika.session),
    )
    .await
    .ok();
    assert!(label_printed(&app, &erika).await);

    // Something that is not on the label keeps it
    exec!(
        &db,
        "UPDATE products SET description = 'Neu' WHERE id = $1",
        id
    );
    assert!(label_printed(&app, &erika).await);
    // Category fields other than the size are not printed either
    exec!(
        &db,
        "UPDATE products SET attributes = coalesce(attributes, '{}') || '{\"brand\": \"Puky\"}'
         WHERE id = $1",
        id
    );
    assert!(label_printed(&app, &erika).await);
    // The size is
    exec!(
        &db,
        "UPDATE products SET attributes = attributes || '{\"size\": \"128\"}' WHERE id = $1",
        id
    );
    assert!(!label_printed(&app, &erika).await);
    exec!(
        &db,
        "UPDATE products SET label_printed_at = now() WHERE id = $1",
        id
    );
    // A new price makes the printed label out of date
    exec!(&db, "UPDATE products SET price = 41 WHERE id = $1", id);
    assert!(!label_printed(&app, &erika).await);
    // Back to the printed one: the label fits again (#482)
    exec!(&db, "UPDATE products SET price = 40 WHERE id = $1", id);
    assert!(label_printed(&app, &erika).await);
    // Not when it is out of date for another reason, e.g. a new seller number
    exec!(&db, "UPDATE products SET price = 41 WHERE id = $1", id);
    exec!(
        &db,
        "UPDATE products SET label_printed_at = NULL WHERE id = $1",
        id
    );
    exec!(&db, "UPDATE products SET price = 40 WHERE id = $1", id);
    assert!(!label_printed(&app, &erika).await);
}

/// A number printed for one bazaar means nothing at another one.
#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn labels_with_a_seller_number_fit_their_bazaar_only(db: PgPool) {
    let app = TestApp::new(db.clone());
    let organizer = seller(&db, "Orga").await;
    let erika = seller(&db, "Erika").await;
    let bazaar = async |title: &str, mark: &str| {
        let event = fixtures::event(
            &db,
            EventSpec {
                features: json!({ "labelMark": mark, "photosOptional": true }),
                ..EventSpec::new(title, organizer.id)
            },
        )
        .await;
        takes_part(&app, event, &erika).await;
        event
    };
    let numbered = bazaar("Nummern", "sellerNumber").await;
    let other = bazaar("Andere Nummern", "sellerNumber").await;
    let universal = bazaar("Universal", "universal").await;
    let second = bazaar("Universal zwei", "universal").await;
    for (event, number) in [(numbered, 7), (other, 8), (universal, 9), (second, 10)] {
        exec!(
            &db,
            "DELETE FROM event_sellers WHERE event_id = $1 AND user_id = $2",
            event,
            erika.id
        );
        fixtures::event_seller(&db, event, erika.id, number, false).await;
    }
    let id = fixtures::product(&db, erika.id, "Jacke", 15.0).await;
    let bring = async |event: Uuid| {
        exec!(&db, "DELETE FROM event_products WHERE product_id = $1", id);
        app.mutation(
            "eventProducts.addProductToEvent",
            json!({ "eventId": event, "productId": id, "status": "announced" }),
            Some(&erika.session),
        )
        .await
        .ok();
    };
    let print = async |event: Uuid| {
        app.mutation(
            "labels.markPrinted",
            json!({ "productIds": [id], "eventId": event }),
            Some(&erika.session),
        )
        .await
        .ok();
        assert!(label_printed(&app, &erika).await);
    };

    bring(numbered).await;
    print(numbered).await;
    // Taken back and announced again: still the same number
    bring(numbered).await;
    assert!(label_printed(&app, &erika).await);
    bring(other).await;
    assert!(!label_printed(&app, &erika).await);
    print(other).await;
    bring(universal).await;
    assert!(!label_printed(&app, &erika).await);
    print(universal).await;
    bring(second).await;
    assert!(label_printed(&app, &erika).await, "universal labels last");
    bring(numbered).await;
    assert!(!label_printed(&app, &erika).await);
}
