//! Item limits per category and seller (#426).

use crate::common;

use common::TestApp;
use common::fixtures::{self, EventSpec};
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

use crate::events::edit_args;

/// Shoes with boots and sandals below them, and toys; a seller at a bazaar with `limits`.
struct Shop {
    app: TestApp,
    db: PgPool,
    event: Uuid,
    seller: Uuid,
    session: String,
    team: String,
    shoes: Uuid,
    boots: Uuid,
    sandals: Uuid,
    toys: Uuid,
}

impl Shop {
    /// `limits`: how many shoes, boots and items in total a seller may bring
    async fn new(db: PgPool, shoes: u32, boots: u32, total: u32) -> Self {
        let app = TestApp::new(db.clone());
        let organizer = fixtures::user(&db, "Orga").await;
        let seller = fixtures::user(&db, "Erika").await;
        let main = fixtures::category(&db, "Schuhe").await;
        let mut below = Vec::new();
        for label in ["Stiefel", "Sandalen"] {
            let id = fixtures::category(&db, label).await;
            exec!(
                &db,
                "UPDATE categories SET parent_id = $2 WHERE id = $1",
                id,
                main
            );
            below.push(id);
        }
        let event = fixtures::event(
            &db,
            EventSpec {
                features: json!({
                    "photosOptional": true, "maxItemsPerSeller": total,
                    "maxItemsPerCategory": { main.to_string(): shoes, below[0].to_string(): boots },
                }),
                ..EventSpec::new("Basar", organizer)
            },
        )
        .await;
        fixtures::role(&db, event, seller, "seller").await;
        Self {
            session: fixtures::session(&db, seller).await,
            team: fixtures::session(&db, organizer).await,
            toys: fixtures::category(&db, "Spielzeug").await,
            shoes: main,
            boots: below[0],
            sandals: below[1],
            app,
            db,
            event,
            seller,
        }
    }

    async fn item(&self, category: Uuid) -> Uuid {
        let id = fixtures::product(&self.db, self.seller, "Artikel", 5.0).await;
        exec!(
            &self.db,
            "UPDATE products SET category_id = $2 WHERE id = $1",
            id,
            category
        );
        id
    }

    async fn announce(&self, item: Uuid) -> common::Reply {
        self.app
            .mutation(
                "eventProducts.addProductToEvent",
                json!({ "eventId": self.event, "productId": item }),
                Some(&self.session),
            )
            .await
    }

    async fn announced(&self, category: Uuid) -> Uuid {
        let item = self.item(category).await;
        self.announce(item).await.ok();
        item
    }

    async fn move_to(&self, item: Uuid, category: Uuid) -> Value {
        self.app
            .mutation(
                "products.updateProduct",
                json!({ "productId": item, "title": "Artikel", "description": "", "condition": "good",
                        "productCategory": category, "images": [], "price": 5, "readyForSale": true }),
                Some(&self.session),
            )
            .await
            .body
    }

    async fn places(&self) -> Value {
        self.app
            .query(
                "sellerNumbers.getMyItemPlaces",
                json!({ "eventId": self.event }),
                Some(&self.session),
            )
            .await
            .body["value"]
            .clone()
    }

    async fn taken(&self, category: Uuid) -> Value {
        let places = self.places().await;
        places["categories"]
            .as_array()
            .unwrap()
            .iter()
            .find(|entry| entry["categoryId"] == json!(category))
            .unwrap()["taken"]
            .clone()
    }
}

fn limit(category: &str, limit: &str) -> Value {
    json!({ "event": "Basar", "category": category, "limit": limit })
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn main_and_sub_category_and_total_hold_together(db: PgPool) {
    let shop = Shop::new(db, 3, 1, 4).await;
    let boots = shop.announced(shop.boots).await;

    let refused = shop.announce(shop.item(shop.boots).await).await.body;
    assert_eq!(refused["code"], "seller.categoryLimit");
    assert_eq!(refused["params"], limit("Stiefel", "1"));

    // Sandals have no limit of their own but count as shoes
    shop.announced(shop.sandals).await;
    shop.announced(shop.sandals).await;
    let refused = shop.announce(shop.item(shop.sandals).await).await.body;
    assert_eq!(refused["params"], limit("Schuhe", "3"));

    // The total limit holds for categories without one
    shop.announced(shop.toys).await;
    let toy = shop.item(shop.toys).await;
    assert_eq!(shop.announce(toy).await.body["code"], "seller.itemLimit");
    let places = shop.places().await;
    assert_eq!((&places["limit"], &places["taken"]), (&json!(4), &json!(4)));
    assert_eq!(shop.taken(shop.shoes).await, 3);
    assert_eq!(shop.taken(shop.boots).await, 1);

    // Withdrawn: the places are free again, of the category, the main one and in total
    shop.app
        .mutation(
            "eventProducts.setProductEvents",
            json!({ "productId": boots, "eventIds": [] }),
            Some(&shop.session),
        )
        .await
        .ok();
    assert_eq!(shop.taken(shop.shoes).await, 2);
    assert_eq!(shop.taken(shop.boots).await, 0);
    shop.announced(shop.boots).await;
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn several_items_at_once_and_parallel_ones_keep_the_limit(db: PgPool) {
    let shop = Shop::new(db, 2, 2, 50).await;
    let mut items = Vec::new();
    for i in 0..6 {
        items.push(
            shop.item(if i % 2 == 0 { shop.boots } else { shop.sandals })
                .await,
        );
    }
    let replies = futures::future::join_all(items.iter().map(|item| shop.announce(*item))).await;
    let refused = replies
        .iter()
        .filter(|reply| reply.body["code"] == "seller.categoryLimit")
        .count();
    assert_eq!(refused, 4);
    assert_eq!(shop.taken(shop.shoes).await, 2);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_new_category_needs_a_place_there(db: PgPool) {
    let shop = Shop::new(db, 2, 1, 50).await;
    let boots = shop.announced(shop.boots).await;
    let sandals = shop.announced(shop.sandals).await;
    let toy = shop.announced(shop.toys).await;

    assert_eq!(
        shop.move_to(toy, shop.sandals).await["params"],
        limit("Schuhe", "2")
    );
    // Within the shoes it keeps its place there, the boots are full
    assert_eq!(
        shop.move_to(sandals, shop.boots).await["params"],
        limit("Stiefel", "1")
    );
    assert_eq!(
        shop.move_to(boots, shop.sandals).await["value"],
        Value::Null
    );
    assert_eq!(
        shop.move_to(sandals, shop.boots).await["value"],
        Value::Null
    );
    // Away from the shoes: a place for the toy
    assert_eq!(shop.move_to(boots, shop.toys).await["value"], Value::Null);
    assert_eq!(shop.move_to(toy, shop.sandals).await["value"], Value::Null);

    // Not at the bazaar: the category is free to choose
    let home = shop.item(shop.toys).await;
    assert_eq!(shop.move_to(home, shop.boots).await["value"], Value::Null);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn a_rejected_item_frees_its_place_and_needs_one_to_come_back(db: PgPool) {
    let shop = Shop::new(db, 1, 1, 50).await;
    let first = shop.announced(shop.boots).await;
    let relation: Uuid = sqlx::query_scalar(
        "UPDATE event_products SET status = 'rejected' WHERE product_id = $1 RETURNING id",
    )
    .bind(first)
    .fetch_one(&shop.db)
    .await
    .unwrap();
    let second = shop.announced(shop.sandals).await;
    let undo = || {
        shop.app.mutation(
            "eventProducts.undoRejection",
            json!({ "eventProductId": relation }),
            Some(&shop.team),
        )
    };
    assert_eq!(undo().await.body["code"], "seller.categoryLimit");
    shop.app
        .mutation(
            "eventProducts.removeProductFromEvent",
            json!({ "eventId": shop.event, "productId": second }),
            Some(&shop.session),
        )
        .await
        .ok();
    undo().await.ok();
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn the_team_decides_for_walk_in_sellers(db: PgPool) {
    let shop = Shop::new(db, 1, 1, 1).await;
    let reply = shop
        .app
        .mutation(
            "walkInSellers.createWalkInSeller",
            json!({ "eventId": shop.event, "firstName": "Max", "lastName": "Muster" }),
            Some(&shop.team),
        )
        .await
        .ok();
    for _ in 0..2 {
        shop.app
            .mutation(
                "walkInSellers.saveWalkInProduct",
                json!({ "eventId": shop.event, "sellerId": reply.body["value"], "title": "Stiefel",
                        "description": "", "condition": "ok", "productCategory": shop.boots, "price": 4 }),
                Some(&shop.team),
            )
            .await
            .ok();
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn limits_are_checked_cleaned_and_kept(db: PgPool) {
    let shop = Shop::new(db, 3, 2, 50).await;
    exec!(
        &shop.db,
        "DELETE FROM event_roles WHERE event_id = $1 AND role = 'seller'",
        shop.event
    );
    let args = edit_args(&shop.app, &shop.team, shop.event).await;
    let edit = |features: Value, categories: Vec<Uuid>| {
        let mut args = args.clone();
        args["features"] = features;
        args["categories"] = json!(categories);
        let shop = &shop;
        async move {
            shop.app
                .mutation("events.editEvent", args, Some(&shop.team))
                .await
                .body
        }
    };
    let stored = || async {
        sqlx::query_scalar::<_, Option<Value>>(
            "SELECT features->'maxItemsPerCategory' FROM events WHERE id = $1",
        )
        .bind(shop.event)
        .fetch_one(&shop.db)
        .await
        .unwrap()
    };
    let limits = |entries: &[(Uuid, f64)]| {
        let map: serde_json::Map<String, Value> = entries
            .iter()
            .map(|(id, limit)| (id.to_string(), json!(limit)))
            .collect();
        json!({ "maxItemsPerCategory": map })
    };
    for wrong in [0.0, 1.5, -1.0, 10_001.0] {
        assert_eq!(
            edit(limits(&[(shop.toys, wrong)]), vec![]).await["code"],
            "event.itemLimitInvalid"
        );
    }
    // An older app does not send them: they stay
    assert_eq!(edit(json!({}), vec![]).await["value"], Value::Null);
    assert_eq!(
        stored().await,
        Some(json!({ shop.shoes.to_string(): 3, shop.boots.to_string(): 2 }))
    );
    // Only of categories that exist and that the bazaar takes, at least in part
    let all = limits(&[
        (shop.shoes, 3.0),
        (shop.boots, 2.0),
        (shop.sandals, 2.0),
        (shop.toys, 5.0),
        (Uuid::new_v4(), 1.0),
    ]);
    edit(all.clone(), vec![shop.boots]).await;
    assert_eq!(
        stored().await,
        Some(json!({ shop.shoes.to_string(): 3.0, shop.boots.to_string(): 2.0 }))
    );
    edit(all, vec![]).await;
    assert_eq!(stored().await.unwrap().as_object().unwrap().len(), 4);
    edit(limits(&[]), vec![]).await;
    assert_eq!(stored().await, None);

    // Once somebody registered, sellers only get more places
    edit(limits(&[(shop.shoes, 3.0)]), vec![]).await;
    fixtures::role(&shop.db, shop.event, shop.seller, "seller").await;
    for stricter in [
        limits(&[(shop.shoes, 2.0)]),
        limits(&[(shop.shoes, 3.0), (shop.toys, 9.0)]),
    ] {
        assert_eq!(
            edit(stricter, vec![]).await["code"],
            "event.limitOnlyHigher"
        );
    }
    assert_eq!(
        edit(limits(&[(shop.shoes, 4.0)]), vec![]).await["value"],
        Value::Null
    );
    assert_eq!(edit(limits(&[]), vec![]).await["value"], Value::Null);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn others_see_no_places(db: PgPool) {
    let shop = Shop::new(db, 3, 2, 50).await;
    let stranger = fixtures::session(&shop.db, fixtures::user(&shop.db, "Max").await).await;
    for session in [None, Some(stranger.as_str())] {
        let reply = shop
            .app
            .query(
                "sellerNumbers.getMyItemPlaces",
                json!({ "eventId": shop.event }),
                session,
            )
            .await;
        assert_eq!(reply.body["value"], Value::Null);
    }
}
