//! Answers of queries without a signed-in user, shared by all visitors. On a bazaar day every sale tells all open event pages to
//! refetch; without the cache each of them would run the same query again.
//!
//! An answer is kept until a mutation touches one of its topics: `realtime::Hub` drops it
//! before it forwards the change to the WebSockets, so the refetch of the clients already
//! misses. Parallel misses of the same query wait for one computation. The cache only
//! works while the hub listens to Postgres; without it nobody would hear of changes.
//!
//! The keys contain arguments the client chooses, so anybody can make new entries. A full
//! cache drops the entry that was asked for longest ago: the pages many visitors have open
//! are asked for all the time and stay, made-up arguments push out each other.

use std::collections::{HashMap, HashSet};
use std::future::Future;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use bytes::Bytes;
use tokio::sync::OnceCell;

use crate::error::AppResult;

/// Also bounds answers that depend on the time (e.g. upcoming events) or read something
/// without naming its topic.
const MAX_AGE: Duration = Duration::from_secs(10);
/// Arguments come from the client: beyond this, the entry not used for longest goes.
const MAX_ENTRIES: usize = 1000;
/// Longer keys are not kept, so the keys alone cannot fill the memory; the shared queries
/// take an ID or a few filters.
const MAX_KEY_BYTES: usize = 4096;

/// `T` is the answer as it is sent, e.g. the JSON with a compressed copy.
pub struct QueryCache<T = Bytes> {
    inner: Arc<Inner<T>>,
}

struct Inner<T> {
    live: AtomicBool,
    entries: Mutex<HashMap<String, Entry<T>>>,
}

type Cell<T> = Arc<OnceCell<T>>;

// Bound the history of slow or cancelled queries. On overflow, discard the entry.
const MAX_PENDING_CHANGES: usize = 256;

enum Dependencies {
    Computing(HashSet<Arc<str>>),
    Ready(Vec<String>),
}

struct Entry<T> {
    cell: Cell<T>,
    dependencies: Dependencies,
    created: Instant,
    /// When it was last asked for
    used: Instant,
}

impl<T> Clone for QueryCache<T> {
    fn clone(&self) -> Self {
        Self {
            inner: self.inner.clone(),
        }
    }
}

impl<T> Default for QueryCache<T> {
    fn default() -> Self {
        Self {
            inner: Arc::new(Inner {
                live: AtomicBool::new(false),
                entries: Mutex::default(),
            }),
        }
    }
}

impl<T: Clone> QueryCache<T> {
    /// The cached answer for `key`, or the one `compute` returns with the topics it read.
    pub async fn get_or_compute<F, Fut>(&self, key: String, compute: F) -> AppResult<T>
    where
        F: FnOnce() -> Fut,
        Fut: Future<Output = AppResult<(T, Vec<String>)>>,
    {
        let mut compute = Some(compute);
        loop {
            let Some((cell, recheck)) = self.cell(&key) else {
                return Ok(compute.take().expect("unused computation")().await?.0);
            };
            let answer = cell
                .get_or_try_init(|| async {
                    let run = compute.take().expect("one computation per caller");
                    let (answer, topics) = run().await?;
                    self.set_topics(&key, &cell, topics);
                    AppResult::Ok(answer)
                })
                .await;
            match answer {
                Ok(answer) => {
                    // A caller joining after an invalidation must wait for the dependencies
                    // to be known. If the change mattered, join the replacement instead.
                    if recheck && compute.is_some() && !self.is_current(&key, &cell) {
                        continue;
                    }
                    return Ok(answer.clone());
                }
                Err(err) => {
                    self.forget_failed(&key, &cell);
                    return Err(err);
                }
            }
        }
    }

    fn is_current(&self, key: &str, cell: &Cell<T>) -> bool {
        self.inner
            .entries
            .lock()
            .unwrap()
            .get(key)
            .is_some_and(|entry| Arc::ptr_eq(&entry.cell, cell))
    }

    /// A query that failed (e.g. for an ID that does not exist) keeps no place.
    fn forget_failed(&self, key: &str, cell: &Cell<T>) {
        let mut entries = self.inner.entries.lock().unwrap();
        if let Some(entry) = entries.get(key)
            && Arc::ptr_eq(&entry.cell, cell)
            && !cell.initialized()
        {
            entries.remove(key);
        }
    }

    fn cell(&self, key: &str) -> Option<(Cell<T>, bool)> {
        if !self.inner.live.load(Ordering::Acquire) {
            return None;
        }
        if key.len() > MAX_KEY_BYTES {
            return None;
        }
        let now = Instant::now();
        let mut entries = self.inner.entries.lock().unwrap();
        if let Some(entry) = entries.get_mut(key)
            && entry.created.elapsed() < MAX_AGE
        {
            entry.used = now;
            let recheck = matches!(&entry.dependencies, Dependencies::Computing(changes) if !changes.is_empty());
            return Some((entry.cell.clone(), recheck));
        }
        if entries.len() >= MAX_ENTRIES && !entries.contains_key(key) {
            entries.retain(|_, entry| entry.created.elapsed() < MAX_AGE);
            if entries.len() >= MAX_ENTRIES {
                // Whoever still waits for the dropped answer gets it; it is just not kept
                let oldest = entries
                    .iter()
                    .min_by_key(|(_, entry)| entry.used)
                    .map(|(key, _)| key.clone());
                if let Some(oldest) = oldest {
                    entries.remove(&oldest);
                }
            }
        }
        let cell = Cell::<T>::default();
        entries.insert(
            key.to_owned(),
            Entry {
                cell: cell.clone(),
                dependencies: Dependencies::Computing(HashSet::new()),
                created: now,
                used: now,
            },
        );
        Some((cell, false))
    }

    fn set_topics(&self, key: &str, cell: &Cell<T>, topics: Vec<String>) {
        let mut entries = self.inner.entries.lock().unwrap();
        if let Some(entry) = entries.get_mut(key)
            && Arc::ptr_eq(&entry.cell, cell)
        {
            if let Dependencies::Computing(changes) = &entry.dependencies
                && topics.iter().any(|topic| changes.contains(topic.as_str()))
            {
                entries.remove(key);
            } else {
                entry.dependencies = Dependencies::Ready(topics);
            }
        }
    }

    /// The read set of a running query is unknown until it finishes. Remember
    /// invalidations until then, sharing the topic allocation across pending entries.
    pub fn invalidate(&self, topic: &str) {
        let mut shared = None;
        self.inner
            .entries
            .lock()
            .unwrap()
            .retain(|_, entry| match &mut entry.dependencies {
                Dependencies::Ready(topics) => !topics.iter().any(|t| t == topic),
                Dependencies::Computing(changes) => {
                    changes.insert(Arc::clone(shared.get_or_insert_with(|| Arc::from(topic))));
                    changes.len() <= MAX_PENDING_CHANGES
                }
            });
    }

    /// The hub listens (again): everything cached before may have missed changes.
    pub fn start(&self) {
        self.inner.entries.lock().unwrap().clear();
        self.inner.live.store(true, Ordering::Release);
    }

    /// The hub lost Postgres; until it listens again, queries run uncached.
    pub fn stop(&self) {
        self.inner.live.store(false, Ordering::Release);
        self.inner.entries.lock().unwrap().clear();
    }

    pub fn is_live(&self) -> bool {
        self.inner.live.load(Ordering::Acquire)
    }

    pub fn len(&self) -> usize {
        self.inner.entries.lock().unwrap().len()
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::AtomicUsize;

    use super::*;

    fn answer(text: &'static str, topics: &[&str]) -> AppResult<(Bytes, Vec<String>)> {
        Ok((
            Bytes::from_static(text.as_bytes()),
            topics.iter().map(|t| t.to_string()).collect(),
        ))
    }

    #[tokio::test]
    async fn computes_every_time_while_not_listening() {
        let cache = QueryCache::default();
        let runs = AtomicUsize::new(0);
        for _ in 0..2 {
            cache
                .get_or_compute("q".into(), || async {
                    runs.fetch_add(1, Ordering::SeqCst);
                    answer("a", &["event:1"])
                })
                .await
                .unwrap();
        }
        assert_eq!(runs.load(Ordering::SeqCst), 2);
        assert!(cache.is_empty());
    }

    #[tokio::test]
    async fn keeps_an_answer_until_its_topic_changes() {
        let cache = QueryCache::default();
        cache.start();
        let first = cache
            .get_or_compute("q".into(), || async { answer("old", &["event:1"]) })
            .await
            .unwrap();
        let cached = cache
            .get_or_compute("q".into(), || async { answer("new", &["event:1"]) })
            .await
            .unwrap();
        assert_eq!((&first[..], &cached[..]), (&b"old"[..], &b"old"[..]));

        cache.invalidate("event:2");
        let unrelated = cache
            .get_or_compute("q".into(), || async { answer("new", &["event:1"]) })
            .await
            .unwrap();
        assert_eq!(&unrelated[..], b"old");

        cache.invalidate("event:1");
        let fresh = cache
            .get_or_compute("q".into(), || async { answer("new", &["event:1"]) })
            .await
            .unwrap();
        assert_eq!(&fresh[..], b"new");
    }

    #[tokio::test]
    async fn parallel_misses_compute_once() {
        let cache = QueryCache::default();
        cache.start();
        let runs = AtomicUsize::new(0);
        let calls = (0..20).map(|_| {
            cache.get_or_compute("q".into(), || async {
                runs.fetch_add(1, Ordering::SeqCst);
                tokio::time::sleep(Duration::from_millis(20)).await;
                answer("a", &["events"])
            })
        });
        for result in futures::future::join_all(calls).await {
            assert_eq!(&result.unwrap()[..], b"a");
        }
        assert_eq!(runs.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn a_change_during_the_computation_is_not_cached_over() {
        let cache = QueryCache::default();
        cache.start();
        let stale = cache.get_or_compute("q".into(), || async {
            // A mutation commits while the query still reads the old data
            cache.invalidate("event:1");
            answer("old", &["event:1"])
        });
        assert_eq!(&stale.await.unwrap()[..], b"old");
        let fresh = cache
            .get_or_compute("q".into(), || async { answer("new", &["event:1"]) })
            .await
            .unwrap();
        assert_eq!(&fresh[..], b"new");
    }

    #[tokio::test]
    async fn errors_are_not_cached() {
        let cache = QueryCache::default();
        cache.start();
        let failed = cache
            .get_or_compute("q".into(), || async {
                Err(crate::error::AppError::bad_request("x"))
            })
            .await;
        assert!(failed.is_err());
        let ok = cache
            .get_or_compute("q".into(), || async { answer("a", &[]) })
            .await
            .unwrap();
        assert_eq!(&ok[..], b"a");
    }

    #[tokio::test]
    async fn failed_queries_keep_no_entry() {
        let cache = QueryCache::<Bytes>::default();
        cache.start();
        for id in 0..10 {
            let failed = cache
                .get_or_compute(format!("q\n{id}"), || async {
                    Err(crate::error::AppError::not_found("x"))
                })
                .await;
            assert!(failed.is_err());
        }
        assert!(cache.is_empty());
    }

    #[tokio::test]
    async fn made_up_arguments_do_not_turn_the_cache_off() {
        let cache = QueryCache::default();
        cache.start();
        let runs = AtomicUsize::new(0);
        let real = || {
            cache.get_or_compute("event".into(), || async {
                runs.fetch_add(1, Ordering::SeqCst);
                answer("real", &["event:1"])
            })
        };
        real().await.unwrap();
        // Far more than fit, with the page of the bazaar asked for in between
        for junk in 0..3 * MAX_ENTRIES {
            cache
                .get_or_compute(format!("search\n{junk}"), || async { answer("junk", &[]) })
                .await
                .unwrap();
            if junk % 100 == 0 {
                real().await.unwrap();
            }
        }
        assert_eq!(cache.len(), MAX_ENTRIES);
        assert_eq!(runs.load(Ordering::SeqCst), 1);

        // A query nobody asked for before is cached too
        let fresh = AtomicUsize::new(0);
        for _ in 0..2 {
            cache
                .get_or_compute("other event".into(), || async {
                    fresh.fetch_add(1, Ordering::SeqCst);
                    answer("new", &["event:2"])
                })
                .await
                .unwrap();
        }
        assert_eq!(fresh.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn huge_arguments_are_not_kept() {
        let cache = QueryCache::default();
        cache.start();
        let key = "x".repeat(MAX_KEY_BYTES + 1);
        let answered = cache
            .get_or_compute(key, || async { answer("a", &[]) })
            .await
            .unwrap();
        assert_eq!(&answered[..], b"a");
        assert!(cache.is_empty());
    }

    #[tokio::test]
    async fn stop_turns_the_cache_off() {
        let cache = QueryCache::default();
        cache.start();
        cache
            .get_or_compute("q".into(), || async { answer("a", &[]) })
            .await
            .unwrap();
        cache.stop();
        assert!(cache.is_empty());
        let after = cache
            .get_or_compute("q".into(), || async { answer("b", &[]) })
            .await
            .unwrap();
        assert_eq!(&after[..], b"b");
    }
}
