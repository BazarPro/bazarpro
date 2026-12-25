//! Sellers import their own items from a file (#417).

use crate::common;

use common::TestApp;
use common::fixtures;
use serde_json::{Value, json};
use sqlx::PgPool;
use uuid::Uuid;

struct Import {
    app: TestApp,
    db: PgPool,
    category: Uuid,
    seller: Uuid,
    session: String,
}

impl Import {
    async fn new(db: PgPool) -> Self {
        let seller = fixtures::user(&db, "Erika").await;
        Self {
            app: TestApp::new(db.clone()),
            category: fixtures::category(&db, "Kleidung").await,
            session: fixtures::session(&db, seller).await,
            seller,
            db,
        }
    }

    fn item(&self, changes: Value) -> Value {
        let mut item = json!({ "title": " Jacke ", "description": "", "condition": "good",
            "productCategory": self.category, "price": 12.5, "attributes": { "size": "104", "other": "x" } });
        for (key, value) in changes.as_object().unwrap() {
            item[key] = value.clone();
        }
        item
    }

    async fn run(&self, request: Uuid, items: Vec<Value>, session: Option<&str>) -> Value {
        self.app
            .mutation(
                "products.importMyProducts",
                json!({ "requestId": request, "items": items }),
                session,
            )
            .await
            .body
    }

    async fn count(&self) -> i64 {
        sqlx::query_scalar("SELECT count(*) FROM products")
            .fetch_one(&self.db)
            .await
            .unwrap()
    }
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn items_land_in_the_own_stock_once(db: PgPool) {
    let import = Import::new(db).await;
    let request = Uuid::new_v4();
    let items = vec![import.item(json!({})), import.item(json!({}))];
    // A double click: both answer the same, the items are there once
    let session = Some(import.session.as_str());
    let (first, second) = tokio::join!(
        import.run(request, items.clone(), session),
        import.run(request, items.clone(), session)
    );
    assert_eq!((&first["value"], &second["value"]), (&json!(2), &json!(2)));
    assert_eq!(
        import.run(request, items.clone(), session).await["value"],
        2
    );
    assert_eq!(import.count().await, 2);

    let stock = import
        .app
        .query("products.getMyProducts", json!({}), session)
        .await
        .body["value"]
        .clone();
    let item = &stock[0];
    assert_eq!(item["title"], "Jacke");
    assert_eq!(item["price"], 12.5);
    assert_eq!(item["attributes"], json!({ "size": "104" }));
    assert_eq!(item["eventIds"], json!([]));

    // The same file on purpose, and the same id from somebody else: items of their own
    import.run(Uuid::new_v4(), items.clone(), session).await;
    let other = fixtures::session(&import.db, fixtures::user(&import.db, "Max").await).await;
    assert_eq!(import.run(request, items, Some(&other)).await["value"], 2);
    assert_eq!(import.count().await, 6);
    let own: i64 = sqlx::query_scalar("SELECT count(*) FROM products WHERE vendor_id = $1")
        .bind(import.seller)
        .fetch_one(&import.db)
        .await
        .unwrap();
    assert_eq!(own, 4);
}

#[sqlx::test(migrator = "bazarpro_backend::MIGRATOR")]
async fn one_wrong_item_stops_all(db: PgPool) {
    let import = Import::new(db).await;
    let main = fixtures::category(&import.db, "Oberkategorie").await;
    exec!(
        &import.db,
        "INSERT INTO categories (label, parent_id) VALUES ('Darunter', $1)",
        main
    );
    let session = Some(import.session.as_str());
    let good = import.item(json!({}));
    for (changes, code) in [
        (json!({ "title": " ab " }), "product.titleTooShort"),
        (json!({ "price": -1 }), "product.priceNegative"),
        (json!({ "price": 100_000 }), "product.priceTooHigh"),
        (
            json!({ "productCategory": Uuid::new_v4() }),
            "notFound.category",
        ),
        (
            json!({ "productCategory": main }),
            "product.chooseSubcategory",
        ),
        (
            json!({ "attributes": { "size": "viel zu lang" } }),
            "product.sizeTooLong",
        ),
        (json!({ "condition": "kaputt" }), "INVALID_ARGUMENTS"),
    ] {
        let reply = import
            .run(
                Uuid::new_v4(),
                vec![good.clone(), import.item(changes)],
                session,
            )
            .await;
        assert_eq!(reply["code"], code);
    }
    let run = |items, session| import.run(Uuid::new_v4(), items, session);
    assert_eq!(run(vec![], session).await["code"], "product.importEmpty");
    let many = run(vec![good.clone(); 501], session).await;
    assert_eq!(many["code"], "product.importTooMany");
    assert_eq!(many["params"], json!({ "max": "500" }));
    assert!(run(vec![good], None).await["code"].is_string());
    assert_eq!(import.count().await, 0);
}
