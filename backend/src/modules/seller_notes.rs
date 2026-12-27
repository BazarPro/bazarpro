//! Notes of the team on a seller at one bazaar (#435): one only the team sees ("box is in
//! the side room") and one the seller sees as well ("please take the blue box along"). Two
//! rows of their own, written one at a time, so an internal note is never published by a
//! switch. `Audience::Team` is read in `list_for_event` only, which is for the team;
//! everything a seller gets (`get_mine`, the data export) asks for `Audience::Seller`.

use std::collections::BTreeMap;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_with::skip_serializing_none;
use uuid::Uuid;

use super::docs;
use super::event_roles::{Permission, require_any_permission, require_team};
use super::notifications::{self, Area};
use super::sales;
use crate::error::{AppError, AppResult};
use crate::realtime::Topic;
use crate::register;
use crate::rpc::{Ctx, Registry};
use crate::shape::{Id, ms};

/// Longest note, in characters
const MAX_LENGTH: usize = 500;
/// One of these rights is needed to write
const WRITERS: [Permission; 4] = [
    Permission::SellerData,
    Permission::Intake,
    Permission::Return,
    Permission::Payout,
];

pub fn register(registry: &mut Registry) {
    register!(registry, Query "sellerNotes.listForEvent" => list_for_event);
    register!(registry, Query "sellerNotes.getMine" => get_mine);
    register!(registry, Mutation "sellerNotes.save" => save);
}

/// Who reads a note
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Audience {
    /// Only the team
    Team,
    /// The seller and the team
    Seller,
}

impl Audience {
    fn as_str(self) -> &'static str {
        match self {
            Self::Team => "team",
            Self::Seller => "seller",
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct EventArgs {
    event_id: Id,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Note {
    text: String,
    /// Sent back when saving
    version: Uuid,
    #[serde(with = "ms")]
    updated_at: DateTime<Utc>,
    /// Who wrote it last; missing when the account is gone
    updated_by: Option<String>,
}

#[skip_serializing_none]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SellerNotes {
    seller_id: Uuid,
    /// Only for the team
    team: Option<Note>,
    /// The seller sees it as well
    seller: Option<Note>,
}

#[derive(sqlx::FromRow)]
struct NoteRow {
    user_id: Uuid,
    audience: String,
    text: String,
    version: Uuid,
    updated_at: DateTime<Utc>,
    updated_by: Option<String>,
}

/// The notes on all sellers of the event that have one, for the team.
async fn list_for_event(ctx: &mut Ctx, args: EventArgs) -> AppResult<Vec<SellerNotes>> {
    let event = args.event_id.0;
    require_team(ctx, event).await?;
    ctx.read(Topic::Event(event));
    let rows: Vec<NoteRow> = sql_as!(
        fetch_all,
        ctx.conn(),
        "SELECT n.user_id, n.audience, n.text, n.version, n.updated_at, u.name AS updated_by
         FROM seller_notes n LEFT JOIN users u ON u.id = n.updated_by
         WHERE n.event_id = $1",
        event
    );
    let mut sellers: BTreeMap<Uuid, SellerNotes> = BTreeMap::new();
    for row in rows {
        let notes = sellers.entry(row.user_id).or_insert(SellerNotes {
            seller_id: row.user_id,
            team: None,
            seller: None,
        });
        let note = Some(Note {
            text: row.text,
            version: row.version,
            updated_at: row.updated_at,
            updated_by: row.updated_by,
        });
        if row.audience == Audience::Seller.as_str() {
            notes.seller = note;
        } else {
            notes.team = note;
        }
    }
    Ok(sellers.into_values().collect())
}

#[derive(Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
struct MyNote {
    text: String,
    #[serde(with = "ms")]
    updated_at: DateTime<Utc>,
}

/// What the team wrote for the signed-in seller at the event; never the internal note.
async fn get_mine(ctx: &mut Ctx, args: EventArgs) -> AppResult<Option<MyNote>> {
    let Some(user) = ctx.user else {
        return Ok(None);
    };
    // Changes reach the seller by their own topic
    ctx.read(Topic::User(user));
    Ok(sql_as!(
        fetch_optional,
        ctx.conn(),
        "SELECT text, updated_at FROM seller_notes
         WHERE event_id = $1 AND user_id = $2 AND audience = $3",
        args.event_id.0,
        user,
        Audience::Seller.as_str()
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SaveArgs {
    event_id: Id,
    seller_id: Id,
    audience: Audience,
    /// Empty removes the note
    text: String,
    /// The version the writer saw; none: there was no note
    version: Option<Uuid>,
}

/// Writes or removes one of the two notes. Refused when somebody changed it since the
/// writer saw it. The transaction is serializable: of two at the same time, one is
/// repeated and sees the other.
async fn save(ctx: &mut Ctx, args: SaveArgs) -> AppResult<()> {
    let (event_id, seller) = (args.event_id.0, args.seller_id.0);
    // Those who have to do with the seller or the box; the cash desk only reads (#481)
    let writer = require_any_permission(ctx, event_id, &WRITERS, "sellerNote.notAllowed").await?;
    let event = docs::require_event(ctx, event_id).await?;
    if docs::event_seller(ctx.conn(), event_id, seller)
        .await?
        .is_none()
    {
        return Err(AppError::bad_request("seller.notSeller"));
    }
    let audience = args.audience.as_str();
    let current: Option<(Uuid, String)> = sql_as!(
        fetch_optional,
        ctx.conn(),
        "SELECT version, text FROM seller_notes
         WHERE event_id = $1 AND user_id = $2 AND audience = $3",
        event_id,
        seller,
        audience
    );
    let text = args.text.trim();
    // Written already, e.g. sent twice
    if current.as_ref().map_or("", |(_, text)| text) == text {
        return Ok(());
    }
    if current.map(|(version, _)| version) != args.version {
        return Err(AppError::coded(
            axum::http::StatusCode::CONFLICT,
            "sellerNote.changed",
            &[],
        ));
    }
    if text.chars().count() > MAX_LENGTH {
        return Err(AppError::coded(
            axum::http::StatusCode::BAD_REQUEST,
            "sellerNote.tooLong",
            &[("max", &MAX_LENGTH.to_string())],
        ));
    }
    if text.is_empty() {
        sql_exec!(
            ctx.conn(),
            "DELETE FROM seller_notes WHERE event_id = $1 AND user_id = $2 AND audience = $3",
            event_id,
            seller,
            audience
        );
    } else {
        // They go when the settlement is over (`retention`): nothing new after that
        sales::assert_settlement_open(&event)?;
        sql_exec!(
            ctx.conn(),
            "INSERT INTO seller_notes (event_id, user_id, audience, text, updated_by)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (event_id, user_id, audience) DO UPDATE
             SET text = EXCLUDED.text, version = gen_random_uuid(), updated_at = now(),
                 updated_by = EXCLUDED.updated_by",
            event_id,
            seller,
            audience,
            text,
            writer
        );
    }
    ctx.touch(Topic::Event(event_id));
    if args.audience == Audience::Seller {
        mark_unread(ctx, event_id, seller, !text.is_empty()).await?;
        ctx.touch(Topic::User(seller));
    }
    Ok(())
}

/// Tags the marker of a note among those of the messages
const NOTE_NOTICE: &str = "sellerNote";

/// One marker for the note at the seller's bazaar, however often it is rewritten; a note taken
/// back takes it along. Walk-in sellers cannot sign in and get none.
async fn mark_unread(ctx: &mut Ctx, event: Uuid, seller: Uuid, written: bool) -> AppResult<()> {
    sql_exec!(
        ctx.conn(),
        "DELETE FROM unread_notices
         WHERE user_id = $1 AND area = 'messages' AND event_id = $2 AND reason = $3",
        seller,
        event,
        NOTE_NOTICE
    );
    let has_account: bool = sql_scalar!(
        fetch_one,
        ctx.conn(),
        "SELECT managed_by_event_id IS NULL AND status IS DISTINCT FROM 'deleted'
                AND status IS DISTINCT FROM 'banned'
         FROM users WHERE id = $1",
        seller
    );
    if written && has_account {
        notifications::add_tagged_notice(
            ctx,
            seller,
            Area::Messages,
            Some(event),
            Some(NOTE_NOTICE),
        )
        .await?;
    }
    Ok(())
}
