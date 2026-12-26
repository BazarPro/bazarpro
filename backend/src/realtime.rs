//! Live updates for `useQuery`.
//!
//! Mutations name the data they changed as topics, e.g. `event:<id>`. `touch` sends them
//! with `pg_notify` inside the mutation's transaction, so Postgres delivers them only
//! after the commit and to every backend instance. Each instance forwards them to its
//! WebSocket clients that subscribed to the topic; the client then refetches its queries.

use std::collections::HashSet;

use axum::extract::State;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::response::Response;
use futures::{SinkExt, StreamExt};
use serde::{Deserialize, Serialize};
use sqlx::postgres::PgListener;
use sqlx::{PgConnection, PgPool};
use tokio::sync::broadcast;

use crate::AppState;
use crate::auth::AuthUser;
use crate::query_cache::QueryCache;

pub const CHANNEL: &str = "bazarpro_invalidate";

/// A changed piece of data that clients can subscribe to.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum Topic {
    /// Everything shown on an event page (details, products, sellers, sales)
    Event(uuid::Uuid),
    /// A sale or undo changes only the sold flags in this event.
    Sale(uuid::Uuid),
    Product(uuid::Uuid),
    /// Which items of an event are reserved for pickup: apart from the event, so a
    /// reservation does not reload the whole catalogue of every visitor (#430)
    Reservations(uuid::Uuid),
    /// Texts of the promo page of an event: only its team reads them, so saving does not
    /// reload the event page of every visitor
    Promo(uuid::Uuid),
    /// The bookings of time slots (`slots`): somebody books all the time, which does not
    /// reload the event page of every visitor
    Slots(uuid::Uuid),
    /// A pickup pass, for the person who holds its link: the topic must not name the seller
    PickupPass(uuid::Uuid),
    /// Data only this user sees: own products, sales, offers, notices
    User(uuid::Uuid),
    /// Lists across all events (overview, admin dashboard)
    Events,
    /// Admin views: reports, moderation log, messages, settings
    Admin,
    /// A whole small table read as a list (categories, feature flags, settings)
    Table(&'static str),
}

impl Topic {
    pub fn key(&self) -> String {
        match self {
            Self::Event(id) | Self::Sale(id) => format!("event:{id}"),
            Self::Product(id) => format!("product:{id}"),
            Self::Reservations(id) => format!("reservations:{id}"),
            Self::Promo(id) => format!("promo:{id}"),
            Self::Slots(id) => format!("slots:{id}"),
            Self::PickupPass(id) => format!("pickupPass:{id}"),
            Self::User(id) => format!("user:{id}"),
            Self::Events => "events".to_owned(),
            Self::Admin => "admin".to_owned(),
            Self::Table(name) => format!("table:{name}"),
        }
    }
}

/// Marks topics as changed. Call it in the transaction of the change; the notification is
/// sent when the transaction commits and dropped when it rolls back.
pub async fn touch(conn: &mut PgConnection, topics: &[Topic]) -> sqlx::Result<()> {
    if topics.is_empty() {
        return Ok(());
    }
    // Postgres limits a payload to 8000 bytes; a big change is sent in parts
    let mut payloads = vec![String::new()];
    for topic in topics {
        // Keep the marker and event together across payload splits. Older
        // listeners still receive the ordinary event and invalidate everything.
        let key = match topic {
            Topic::Sale(_) => format!("sale,{}", topic.key()),
            _ => topic.key(),
        };
        let current = payloads.last_mut().expect("one payload");
        if !current.is_empty() && current.len() + 1 + key.len() > MAX_PAYLOAD {
            payloads.push(key);
        } else {
            if !current.is_empty() {
                current.push(',');
            }
            current.push_str(&key);
        }
    }
    for payload in payloads {
        sql_exec!(&mut *conn, "SELECT pg_notify($1, $2)", CHANNEL, payload);
    }
    Ok(())
}

const MAX_PAYLOAD: usize = 7900;

/// Topics changed on any instance, received from Postgres.
#[derive(Clone)]
pub struct Hub {
    sender: broadcast::Sender<String>,
    pub(crate) catalogs: QueryCache<std::sync::Arc<crate::rpc::Catalog>>,
    pub cache: QueryCache<crate::rpc::Answer>,
}

impl Hub {
    pub fn new() -> Self {
        let (sender, _) = broadcast::channel(1024);
        Self {
            sender,
            cache: QueryCache::default(),
            catalogs: QueryCache::default(),
        }
    }

    pub(crate) fn invalidate(&self, key: &str, sale: bool) {
        if !sale && key.starts_with("event:") {
            self.catalogs.invalidate(key);
        }
        self.cache.invalidate(key);
    }

    pub fn subscribe(&self) -> broadcast::Receiver<String> {
        self.sender.subscribe()
    }

    /// Forwards the Postgres notifications to the hub until the process ends. When the
    /// connection drops, notifications sent until it is back are lost: the cache starts
    /// over and clients get `resync` and refetch everything.
    pub async fn listen(self, pool: PgPool) -> anyhow::Result<()> {
        let mut reconnected = false;
        loop {
            let mut listener = PgListener::connect_with(&pool).await?;
            listener.listen(CHANNEL).await?;
            self.catalogs.start();
            self.cache.start();
            if reconnected {
                let _ = self.sender.send(RESYNC.to_owned());
            }
            while let Some(notification) = listener.try_recv().await? {
                let mut sale = false;
                for key in notification.payload().split(',') {
                    // Before the clients hear of it, so their refetch misses the cache
                    if key == "sale" {
                        sale = true;
                        continue;
                    }
                    self.invalidate(key, sale);
                    sale = false;
                    let _ = self.sender.send(key.to_owned());
                }
            }
            tracing::warn!("lost the connection for live updates, reconnecting");
            self.cache.stop();
            self.catalogs.stop();
            reconnected = true;
        }
    }
}

impl Default for Hub {
    fn default() -> Self {
        Self::new()
    }
}

/// Sent to all clients when changes may have been missed.
const RESYNC: &str = "*";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", tag = "type")]
enum ClientMessage {
    /// The mobile app signs in with its token first: it cannot send the cookie, and
    /// browsers allow no headers on WebSockets
    Auth {
        token: String,
    },
    Subscribe {
        topics: Vec<String>,
    },
    Unsubscribe {
        topics: Vec<String>,
    },
    /// The client checks that the connection still carries: without internet a quiet
    /// socket stays open for minutes, and the offline cash desk has to know right away
    Ping,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase", tag = "type")]
enum ServerMessage<'a> {
    Invalidate { topics: Vec<&'a str> },
    Resync,
    Pong,
}

pub async fn ws_handler(
    ws: WebSocketUpgrade,
    State(state): State<AppState>,
    current: Option<AuthUser>,
) -> Response {
    let user = current.map(|current| current.user_id);
    let changes = state.hub.subscribe();
    ws.max_message_size(MAX_MESSAGE_BYTES)
        .max_frame_size(MAX_MESSAGE_BYTES)
        .on_upgrade(move |socket| serve_socket(socket, state, changes, user))
}

/// What one socket may hold, so a client cannot fill the memory with subscriptions. Far
/// above what the app needs: a seller with thousands of items follows one topic each.
const MAX_TOPICS: usize = 10_000;
/// The longest real key is `product:<uuid>` with 44 bytes
const MAX_TOPIC_BYTES: usize = 64;
/// A subscription of `MAX_TOPICS` keys fits; axum's default is 64 MiB
const MAX_MESSAGE_BYTES: usize = 1024 * 1024;

/// Adds the keys the client may follow, up to the limits of a socket.
fn subscribe(topics: &mut HashSet<String>, keys: Vec<String>, user: Option<uuid::Uuid>) {
    for key in keys {
        if topics.len() >= MAX_TOPICS {
            tracing::debug!("websocket reached its topic limit");
            break;
        }
        if key.len() <= MAX_TOPIC_BYTES && may_subscribe(&key, user) {
            topics.insert(key);
        }
    }
}

/// Whether the client may follow the topic: `user:<id>` only for the own user, so nobody
/// learns when someone else gets sales or offers.
pub fn may_subscribe(key: &str, user: Option<uuid::Uuid>) -> bool {
    match key.strip_prefix("user:") {
        Some(id) => user.is_some_and(|user| user.to_string() == id),
        None => true,
    }
}

async fn serve_socket(
    socket: WebSocket,
    state: AppState,
    mut changes: broadcast::Receiver<String>,
    mut user: Option<uuid::Uuid>,
) {
    let (mut tx, mut rx) = socket.split();
    let mut topics: HashSet<String> = HashSet::new();
    let mut pending = HashSet::new();
    let mut deadline = tokio::time::Instant::now();

    loop {
        tokio::select! {
            incoming = rx.next() => {
                let Some(Ok(message)) = incoming else { break };
                let Message::Text(text) = message else { continue };
                match serde_json::from_str::<ClientMessage>(&text) {
                    Ok(ClientMessage::Auth { token }) => {
                        user = match state.db.acquire().await {
                            Ok(mut conn) => AuthUser::from_token(&mut conn, &token)
                                .await
                                .ok()
                                .flatten()
                                .map(|current| current.user_id),
                            Err(err) => {
                                tracing::warn!(%err, "websocket sign-in failed");
                                None
                            }
                        };
                    }
                    Ok(ClientMessage::Subscribe { topics: keys }) => {
                        subscribe(&mut topics, keys, user);
                    }
                    Ok(ClientMessage::Unsubscribe { topics: keys }) => {
                        for key in keys {
                            topics.remove(&key);
                            pending.remove(&key);
                        }
                    }
                    Ok(ClientMessage::Ping) => {
                        let text = serde_json::to_string(&ServerMessage::Pong).expect("serializable");
                        if tx.send(Message::Text(text.into())).await.is_err() {
                            break;
                        }
                    }
                    Err(err) => tracing::debug!(%err, "ignored websocket message"),
                }
            }
            change = changes.recv() => {
                let key = match change {
                    Ok(key) => key,
                    // This client fell behind; it cannot know what it missed
                    Err(broadcast::error::RecvError::Lagged(_)) => RESYNC.to_owned(),
                    Err(broadcast::error::RecvError::Closed) => break,
                };
                if key == RESYNC {
                    pending.clear();
                    let text = serde_json::to_string(&ServerMessage::Resync).expect("serializable");
                    if tx.send(Message::Text(text.into())).await.is_err() { break; }
                } else if topics.contains(&key) {
                    if pending.is_empty() {
                        deadline = tokio::time::Instant::now() + std::time::Duration::from_millis(250);
                    }
                    pending.insert(key);
                }
            }
            _ = tokio::time::sleep_until(deadline), if !pending.is_empty() => {
                let reply = ServerMessage::Invalidate {
                    topics: pending.iter().map(String::as_str).collect(),
                };
                let text = serde_json::to_string(&reply).expect("serializable");
                pending.clear();
                if tx.send(Message::Text(text.into())).await.is_err() {
                    break;
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn user_topics_are_private() {
        let me = uuid::Uuid::new_v4();
        assert!(may_subscribe(&format!("user:{me}"), Some(me)));
        assert!(!may_subscribe(
            &format!("user:{}", uuid::Uuid::new_v4()),
            Some(me)
        ));
        assert!(!may_subscribe(&format!("user:{me}"), None));
        assert!(may_subscribe("events", None));
    }

    #[test]
    fn a_socket_holds_a_limited_number_of_short_topics() {
        let mut topics = HashSet::new();
        subscribe(
            &mut topics,
            vec!["x".repeat(MAX_TOPIC_BYTES + 1), "events".to_owned()],
            None,
        );
        assert_eq!(topics, HashSet::from(["events".to_owned()]));

        let many = (0..MAX_TOPICS + 5).map(|n| format!("event:{n}")).collect();
        subscribe(&mut topics, many, None);
        assert_eq!(topics.len(), MAX_TOPICS);
        // Known topics stay, and room freed by unsubscribing can be used again
        topics.remove("events");
        subscribe(
            &mut topics,
            vec!["admin".to_owned(), "table:x".to_owned()],
            None,
        );
        assert_eq!(topics.len(), MAX_TOPICS);
        assert!(topics.contains("admin") && !topics.contains("table:x"));
    }

    #[test]
    fn a_ping_is_answered_with_a_pong() {
        assert!(matches!(
            serde_json::from_str::<ClientMessage>(r#"{"type":"ping"}"#),
            Ok(ClientMessage::Ping)
        ));
        assert_eq!(
            serde_json::to_string(&ServerMessage::Pong).unwrap(),
            r#"{"type":"pong"}"#
        );
    }
}
