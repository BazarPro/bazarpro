//! Edge cases for the layout (`src/tests/layout`): what real organizers and sellers type
//! and upload, pushed to the limits the forms allow (src/shared/textLimits.json). Long
//! titles with long compound words, an address over three lines, a whole list of postal
//! codes, fee groups with long names, a registration that opens later (a long button
//! text) and pictures in odd shapes: a panorama, a tower, a tiny transparent icon. The
//! pictures are drawn here, so they exist without downloads too (end-to-end tests seed
//! `--no-images`).
use std::io::Write;

use bytes::Bytes;
use chrono::Duration;
use flate2::{Compression, Crc, write::ZlibEncoder};
use serde_json::json;
use uuid::Uuid;

use super::{Demo, EventPlan, Logistics, People, Venue, berlin, millis};
use crate::demo::UserSpec;
use crate::demo::catalog::{Cat, Item, Text, t};
use crate::storage;

/// Organizer of the edge-case bazaars; password 123456 like every demo account.
const EDGE_ORGANIZER: &str = "grenzfall.veranstalterin@example.org";
/// Seller with long names and items, registered at the running edge-case bazaar.
const EDGE_SELLER: &str = "grenzfall.verkaeufer@example.org";

/// Upcoming, registration not open yet; a title as long as allowed (textLimits.json).
const EDGE_TITLE: Text = t(
    "Großer Kinderkleider-, Spielzeug- und Fahrradbasar der Feuerwehr Wattenbek e. V.",
    "Big children's clothes, toys and bicycles bazaar of the Wattenbek fire brigade",
);
/// Running, with items; one word longer than a phone is wide.
pub const EDGE_WORD_TITLE: Text = t(
    "Kinderkleidungsundspielzeugsecondhandbasarderelterninitiative",
    "Childrensclothingandtoyssecondhandbazaaroftheparentsinitiative",
);

/// Pictures of the edge cases, as (width, height): odd shapes the cards have to crop.
const PANORAMA: (u32, u32) = (2400, 200);
const TOWER: (u32, u32) = (200, 2400);
const ICON: (u32, u32) = (12, 12);

/// A PNG of stripes and a checkerboard, so cropping and stretching both show.
/// `alpha`: how opaque it is (the icon is almost transparent).
fn png(width: u32, height: u32, alpha: u8) -> Vec<u8> {
    let mut raw = Vec::with_capacity(((width * 4 + 1) * height) as usize);
    for y in 0..height {
        raw.push(0); // filter: none
        for x in 0..width {
            let checker = ((x / 40) + (y / 40)) % 2 == 0;
            let stripe = (x * 7 / width.max(1)) as u8;
            let (r, g, b) = if checker {
                (40 + stripe * 30, 90, 200 - stripe * 20)
            } else {
                (240, 200 - stripe * 15, 60 + stripe * 25)
            };
            raw.extend_from_slice(&[r, g, b, alpha]);
        }
    }
    let mut zlib = ZlibEncoder::new(Vec::new(), Compression::fast());
    zlib.write_all(&raw).expect("in memory");
    let data = zlib.finish().expect("in memory");

    let mut out = b"\x89PNG\r\n\x1a\n".to_vec();
    let mut chunk = |kind: &[u8; 4], body: &[u8]| {
        out.extend_from_slice(&(body.len() as u32).to_be_bytes());
        let mut crc = Crc::new();
        crc.update(kind);
        crc.update(body);
        out.extend_from_slice(kind);
        out.extend_from_slice(body);
        out.extend_from_slice(&crc.sum().to_be_bytes());
    };
    let mut header = Vec::new();
    header.extend_from_slice(&width.to_be_bytes());
    header.extend_from_slice(&height.to_be_bytes());
    header.extend_from_slice(&[8, 6, 0, 0, 0]); // 8 bit RGBA
    chunk(b"IHDR", &header);
    chunk(b"IDAT", &data);
    chunk(b"IEND", &[]);
    out
}

const fn edge_item(cat: Cat, price: f64, title: Text, description: Text) -> Item {
    Item {
        title,
        description,
        price,
        minimum_price: None,
        condition: "good",
        cat,
        attrs: &[],
        image: None,
    }
}

/// Items with long titles and descriptions, a long word and a high price.
static ITEMS: [Item; 5] = [
    edge_item(
        Cat::Clothing,
        14.5,
        t(
            "Gefütterter Schneeanzug mit abnehmbarer Kapuze und Handschuhen, Größe 122/128",
            "Lined winter snowsuit with detachable hood, reflective stripes and gloves, 7-8 y",
        ),
        t(
            "Zweimal getragen. Die Jacke hat innen ein Namensschild (abtrennbar). Die Handschuhe sind noch originalverpackt. Abholung auch vorab möglich, bitte über die Fragen melden. Siehe auch https://example.org/ein/sehr/langer/link/zu/den/pflegehinweisen/des/herstellers/ohne/leerzeichen",
            "Worn twice. There is a name tag inside the jacket (removable). The gloves are still in their packaging. Pickup in advance possible, please ask via the questions. See also https://example.org/a/very/long/link/to/the/care/instructions/of/the/maker/without/spaces",
        ),
    ),
    edge_item(
        Cat::Toys,
        2.0,
        t(
            "Holzeisenbahnschienenergänzungsset",
            "Woodenrailwaytrackextensionset",
        ),
        t("Ein Wort, kein Leerzeichen.", "One word, no space."),
    ),
    edge_item(
        Cat::Bikes,
        9999.0,
        t(
            "Kinder-Lastenrad mit Elektromotor, zwei Akkus, Regenverdeck und Kindersitzen",
            "Kids' cargo e-bike with two batteries, rain cover and child seats",
        ),
        t(
            "Ein Rad zum höchsten Preis, den das Formular erlaubt.",
            "A bike at the highest price the form allows.",
        ),
    ),
    edge_item(Cat::Toys, 0.5, t("Ball", "Ball"), t("Kurz.", "Short.")),
    edge_item(
        Cat::Clothing,
        4.0,
        t(
            "Body-Paket 🐻🦊🦉 (7 Stück) – „Lieblingsstücke“ & Co.",
            "Baby body bundle 🐻🦊🦉 (7 pieces) – \"favourites\" & co.",
        ),
        t(
            "Emojis, Anführungszeichen und Sonderzeichen: & < > / \\ €",
            "Emojis, quotes and special characters: & < > / \\ £",
        ),
    ),
];

/// The edge-case bazaars; their own organizer and seller, so other demos stay as they are.
pub(super) async fn edge_cases(demo: &mut Demo<'_>, people: &People) -> anyhow::Result<()> {
    let now = demo.seeder.now;
    let state = demo.ctx.state.clone();
    let picture = async |demo: &mut Demo<'_>, (width, height): (u32, u32), alpha: u8| {
        let bytes = Bytes::from(png(width, height, alpha));
        storage::store(&state, demo.ctx.conn(), bytes, "image/png", None).await
    };
    let panorama = picture(demo, PANORAMA, 255).await?;
    let tower = picture(demo, TOWER, 255).await?;
    let icon = picture(demo, ICON, 40).await?;

    let organizer = demo
        .seeder
        .ensure_user(
            demo.ctx,
            &UserSpec {
                first_name: Some("Maximiliane-Friederike"),
                last_name: Some("Schleswig-Holstein-Sonderburg-Glücksburg"),
                street: Some("Am Langen Kamp gegenüber dem Feuerwehrgerätehaus 117a".to_owned()),
                zip_code: Some("24582"),
                city: Some("Wattenbek"),
                country: Some("DE"),
                locale: Some(demo.seeder.locale),
                phone: Some("+49 (0) 4322 123 456 789 – nur abends".to_owned()),
                ..UserSpec::simple(
                    EDGE_ORGANIZER,
                    "Maximiliane-Friederike Schleswig-Holstein-Sonderburg-Glücksburg",
                )
            },
        )
        .await?;
    let seller = demo
        .seeder
        .ensure_user(
            demo.ctx,
            &UserSpec {
                first_name: Some("Bartholomäus-Konstantin"),
                last_name: Some("Oberhausen-Rheinhausen-Müller-Lüdenscheidt"),
                zip_code: Some("24582"),
                city: Some("Bordesholm"),
                country: Some("DE"),
                locale: Some(demo.seeder.locale),
                ..UserSpec::simple(
                    EDGE_SELLER,
                    "Bartholomäus-Konstantin Oberhausen-Rheinhausen-Müller-Lüdenscheidt",
                )
            },
        )
        .await?;
    let address = || Venue {
        street: t(
            "Schulstraße 6-8 (Zugang über Holstenstraße, Hintereingang neben der Turnhalle)",
            "Schulstraße 6-8 (entrance via Holstenstraße, back door next to the gym)",
        ),
        postal_code: t("24582", "24582"),
        city: t("Bordesholm", "Bordesholm"),
        country: "DE",
    };
    let location = t(
        "Lindenschule Bordesholm (Sporthallen 1 und 2 sowie Aula im Obergeschoss)",
        "Lindenschule Bordesholm (sports halls 1 and 2 and the assembly hall upstairs)",
    );

    // Upcoming in five weeks: the panorama as cover, registration opens in ten days
    let upcoming = demo
        .create_event(
            &EventPlan {
                organizer,
                title: EDGE_TITLE,
                description: t(
                    "Unser großer Basar mit allem, was Kinder brauchen.\n\nWichtig: Bitte bringt eure Sachen in Wäschekörben oder Kisten, nicht in Tüten. Jede Verkäuferin und jeder Verkäufer bekommt eine Nummer; die Etiketten druckt ihr selbst.\n\nMehr unter https://example.org/feuerwehr-wattenbek-bordesholm/veranstaltungen/kinderbasar-herbst-winter-anmeldung-und-regeln",
                    "Our big bazaar with everything children need.\n\nImportant: please bring your things in laundry baskets or boxes, not in bags. Every seller gets a number; you print the labels yourselves.\n\nMore at https://example.org/fire-brigade-wattenbek-bordesholm/events/kids-bazaar-autumn-winter-registration-and-rules",
                ),
                location,
                address: Some(address()),
                contact: "kinderbasar-anmeldung-und-rueckfragen@feuerwehr-wattenbek-bordesholm.example.org",
                services: &["Parkplatz", "Gastronomie", "Imbiss", "Getränke", "Fahrradcodierung"],
                visibility: "public",
                access_code: None,
                vendor_limit: Some(250),
                commission: 12.5,
                categories: &[
                    Cat::Clothing,
                    Cat::Shoes,
                    Cat::Toys,
                    Cat::Books,
                    Cat::BabyKids,
                    Cat::Bikes,
                    Cat::Sports,
                    Cat::Furniture,
                    Cat::Electronics,
                    Cat::Household,
                    Cat::Accessories,
                    Cat::Other,
                ],
                cover: "",
                features: json!({
                    "eventType": "kidsBazaar",
                    "discounts": true,
                    "priceOffers": true,
                    "minimumPrice": true,
                    "questions": true,
                    "intakeFee": 2.5,
                    "maxItemsPerSeller": 120,
                    "feeGroups": [
                        {
                            "id": "helfer", "label": "Helferinnen und Helfer am Auf- und Abbautag",
                            "commission": 0, "assignment": "helpers",
                        },
                        {
                            "id": "mitglieder", "label": "Mitglieder der Freiwilligen Feuerwehr und Jugendfeuerwehr",
                            "commission": 5, "assignment": "selfDeclared",
                            "proofHint": "Bitte bringt euren Mitgliedsausweis oder eine Bestätigung der Wehrführung zur Abgabe mit, sonst gilt die normale Provision.",
                        },
                    ],
                }),
            },
            true,
        )
        .await?;
    demo.finish(
        upcoming,
        berlin(now, 35, 10, 0),
        berlin(now, 35, 17, 0),
        Some(Logistics {
            dropoff: (berlin(now, 34, 15, 0), berlin(now, 34, 19, 30)),
            pickup: (berlin(now, 35, 18, 30), berlin(now, 35, 20, 0)),
            note: t(
                "Abgabe nur mit Nummer am Hintereingang. Nicht abgeholte Sachen spenden wir an die Kleiderkammer der Kirchengemeinde.",
                "Drop-off only with your number at the back door. Items not picked up go to the parish clothes store.",
            ),
        }),
    )
    .await?;
    // Set after the play-through, as joining would be refused before
    let opens = millis(berlin(now, 10, 20, 8));
    // Many postal codes and no map: the whole list shows
    let codes = json!([
        "24582", "24589", "24598", "24113", "24114", "24116", "24118", "24119", "24601", "24610",
        "24613", "24619", "24620", "24622", "24623", "24625",
    ]);
    sqlx::query(
        "UPDATE events SET cover_image_id = $2,
           features = features || jsonb_build_object('registrationStartsAt', $3::bigint,
             'allowedPostalCodes', $4::jsonb)
         WHERE id = $1",
    )
    .bind(upcoming)
    .bind(panorama)
    .bind(opens)
    .bind(codes)
    .execute(demo.ctx.conn())
    .await?;

    // Running: the tower as cover, the long-named seller with odd items and pictures
    let running = demo
        .create_event(
            &EventPlan {
                organizer,
                title: EDGE_WORD_TITLE,
                description: t("", ""),
                location,
                address: Some(address()),
                contact: "basar@example.org",
                services: &[],
                visibility: "public",
                access_code: None,
                vendor_limit: None,
                commission: 0.0,
                categories: &[Cat::Clothing, Cat::Toys, Cat::Bikes],
                cover: "",
                features: json!({ "discounts": true, "priceOffers": true, "questions": true }),
            },
            true,
        )
        .await?;
    sqlx::query("UPDATE events SET cover_image_id = $2 WHERE id = $1")
        .bind(running)
        .bind(tower)
        .execute(demo.ctx.conn())
        .await?;
    demo.join(seller, running, None).await?;
    let items: Vec<&'static Item> = ITEMS.iter().collect();
    let listed = demo.bring(seller, running, &items, true).await?;
    // Odd pictures: a panorama, a tower, an almost invisible icon, several, none
    let pictures: [&[Uuid]; 5] = [
        &[panorama, tower, icon],
        &[tower],
        &[panorama],
        &[icon],
        &[],
    ];
    for (listed, images) in listed.iter().zip(pictures) {
        sqlx::query("DELETE FROM product_images WHERE product_id = $1")
            .bind(listed.product)
            .execute(demo.ctx.conn())
            .await?;
        crate::demo::Seeder::set_images(demo.ctx, listed.product, images).await?;
    }
    for item in &listed[..4] {
        demo.check_in(organizer, item, None).await?;
    }
    // The snowsuit and the 9.999 € bike: five-digit sums in the cash summary
    demo.sell(
        organizer,
        &[
            json!({ "eventProductId": listed[0].relation }),
            json!({ "eventProductId": listed[2].relation }),
        ],
        people.emails.get(&people.buyers[0]).map(String::as_str),
    )
    .await?;
    demo.finish(
        running,
        now - Duration::hours(2),
        now + Duration::hours(5),
        None,
    )
    .await?;
    Ok(())
}
