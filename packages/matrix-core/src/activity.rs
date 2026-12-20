//! Activity: what concerns the user across an account's rooms, newest first: messages that
//! mention them, replies in threads they take part in, reactions to their messages and calls
//! they missed. Invitations come with the room list ([`RoomList`](crate::RoomList)).
//!
//! It is worked out on this device, from the events the SDK's event cache keeps (so encrypted
//! rooms count too, once their messages are readable), and kept in the account's store: the
//! rooms' stored history is read through once, then only what their caches change. What the user
//! saw of it is a moment in the account's data, so seeing it on one session shows on the others.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use matrix_sdk::Room;
use matrix_sdk::deserialized_responses::TimelineEvent;
use matrix_sdk::ruma::events::receipt::{ReceiptThread, ReceiptType};
use matrix_sdk::ruma::events::relation::RelationType;
use matrix_sdk::ruma::events::{AnyGlobalAccountDataEvent, GlobalAccountDataEventType};
use matrix_sdk::ruma::serde::Raw;
use matrix_sdk::ruma::{EventId, OwnedEventId, RoomId, UserId};
use matrix_sdk_base::RoomInfoNotableUpdateReasons as Reasons;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::sync::broadcast::error::RecvError;

use crate::account::Account;
use crate::engine::now_ms;
use crate::model::{NotificationKind, Person};
use crate::{Error, Event, EventSink};

/// Where the feed is kept in the account's store.
const STORED: &[u8] = b"chat.bettermatrix.activity";
/// The account data event holding when the user last looked at the feed.
const SEEN_TYPE: &str = "chat.bettermatrix.activity_seen";
/// The most the feed holds.
const KEPT: usize = 100;
/// How far back it reaches.
const REACH_MS: u64 = 30 * 24 * 60 * 60 * 1000;
/// An event this young may ask the server for the message it is about; an older one, met while
/// catching up, counts only with what this device stores.
const FRESH_MS: u64 = 10 * 60 * 1000;
/// How long after a ring ran out it counts as missed: an answer given at its very end arrives.
const RING_GRACE_MS: u64 = 2_000;

/// The stored events looked through for activity, the messages the user wrote among them.
const SCANNED: [&str; 8] = [
    "m.room.message",
    "m.sticker",
    "org.matrix.msc3381.poll.start",
    "m.reaction",
    "m.room.redaction",
    "m.call.invite",
    "m.rtc.notification",
    "org.matrix.msc4075.rtc.notification",
];
/// What the user sends (or sets) by answering or declining a call, on any of their devices.
const ANSWERS: [&str; 6] = [
    "m.call.answer",
    "m.call.reject",
    "org.matrix.msc4310.rtc.decline",
    "m.rtc.decline",
    "org.matrix.msc3401.call.member",
    "m.call.member",
];

/// One thing that happened for the user.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(ts_rs::TS))]
pub struct Activity {
    /// What it is.
    pub kind: ActivityKind,
    /// The room it happened in.
    pub room_id: String,
    /// The event that made it, unique within the feed.
    pub event_id: String,
    /// The message it opens: the event itself, or the message reacted to.
    pub message_id: String,
    /// The root of the thread that message is in, if it is in one.
    pub thread: Option<String>,
    /// Who did it.
    pub person: Person,
    /// What that message is, for the apps to word media.
    pub message: NotificationKind,
    /// What it says, as a notification would; empty for media without a caption and for calls.
    pub body: String,
    /// When, in milliseconds since the Unix epoch.
    pub timestamp_ms: u64,
    /// The user neither saw it in the feed nor read that far in its room or thread.
    #[serde(default)]
    pub unseen: bool,
}

/// What kind of activity it is.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "ffi", derive(ts_rs::TS))]
pub enum ActivityKind {
    /// A message mentions the user: by name, `@room` or a keyword, as their push rules say.
    Mention,
    /// A reply in a thread the user started or wrote in.
    Thread,
    /// A reaction to one of the user's messages.
    Reaction {
        /// The emoji, or a custom emoji's `mxc://` address.
        key: String,
    },
    /// A call rang and nobody here answered.
    MissedCall {
        /// Video or voice.
        video: bool,
    },
}

/// What the rest of the engine tells an account's feed.
#[derive(Debug, Default)]
pub(crate) struct Notes {
    /// When the user last looked at the feed (the newest entry they saw).
    seen_ms: AtomicU64,
    /// Wakes the feed to report itself again.
    changed: tokio::sync::Notify,
    /// When a ring was last answered or declined here, by room: a decline may send nothing.
    handled: Mutex<HashMap<String, u64>>,
}

impl Notes {
    /// Reports the feed again, if it changed: what it leaves out may be different now.
    pub(crate) fn refresh(&self) {
        self.changed.notify_one();
    }

    /// The user answered or declined a call ringing in a room, on this device.
    pub(crate) fn call_handled(&self, room_id: &str) {
        if let Ok(mut handled) = self.handled.lock() {
            handled.insert(room_id.to_owned(), now_ms());
        }
    }

    fn handled_since(&self, room_id: &str, since: u64) -> bool {
        self.handled.lock().is_ok_and(|handled| handled.get(room_id).is_some_and(|at| *at >= since))
    }

    fn saw(&self, up_to_ms: u64) {
        if self.seen_ms.fetch_max(up_to_ms, Ordering::Relaxed) < up_to_ms {
            self.refresh();
        }
    }
}

/// When the user last looked, as the account's data holds it.
#[derive(Debug, Default, Serialize, Deserialize)]
struct Seen {
    #[serde(default)]
    seen_ms: u64,
}

/// Whether a sync's account data says the user looked at the feed.
pub(crate) fn changed_in(account_data: &[Raw<AnyGlobalAccountDataEvent>]) -> bool {
    account_data.iter().any(|raw| raw.get_field::<String>("type").ok().flatten().as_deref() == Some(SEEN_TYPE))
}

impl Account {
    /// The user saw the feed up to its entry of `up_to_ms`: on every session.
    pub async fn see_activity(&self, up_to_ms: u64) -> Result<(), Error> {
        if self.activity.seen_ms.load(Ordering::Relaxed) >= up_to_ms {
            return Ok(());
        }
        self.activity.saw(up_to_ms);
        let raw = Raw::new(&Seen { seen_ms: up_to_ms }).map_err(|e| Error::Storage(e.into()))?.cast_unchecked();
        self.client().account().set_account_data_raw(GlobalAccountDataEventType::from(SEEN_TYPE), raw).await?;
        Ok(())
    }

    /// Takes over when the user last looked, from this device's copy of the account's data.
    pub(crate) async fn read_activity_seen(&self) {
        let kind = GlobalAccountDataEventType::from(SEEN_TYPE);
        if let Ok(Some(raw)) = self.client().account().account_data_raw(kind).await
            && let Ok(seen) = serde_json::from_str::<Seen>(raw.json().get())
        {
            self.activity.saw(seen.seen_ms);
        }
    }
}

/// The feed as the store keeps it, newest first.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
struct Feed {
    /// The history stored before the feed existed was read through.
    scanned: bool,
    entries: Vec<Activity>,
}

impl Feed {
    /// Adds an entry, once. Whether it changed the feed.
    fn add(&mut self, entry: Activity) -> bool {
        if self.entries.iter().any(|known| known.event_id == entry.event_id) {
            return false;
        }
        let at = self.entries.partition_point(|known| known.timestamp_ms >= entry.timestamp_ms);
        if at >= KEPT {
            return false;
        }
        self.entries.insert(at, entry);
        self.entries.truncate(KEPT);
        true
    }

    /// Drops what a deleted event made, or was about. Whether it changed the feed.
    fn forget(&mut self, event_id: &str) -> bool {
        let before = self.entries.len();
        self.entries.retain(|entry| entry.event_id != event_id && entry.message_id != event_id);
        self.entries.len() != before
    }

    /// Takes over the new words of an edited message. Whether it changed the feed.
    fn reword(&mut self, message_id: &str, body: &str) -> bool {
        let mut changed = false;
        for entry in self.entries.iter_mut().filter(|entry| entry.message_id == message_id && entry.body != body) {
            entry.body = body.to_owned();
            changed = true;
        }
        changed
    }
}

/// The user's own messages an event may be about.
#[derive(Debug, Default)]
struct Own {
    /// What they wrote, by event ID, with the root of the thread each is in.
    messages: HashMap<String, Option<String>>,
    /// The threads they wrote in, by root.
    threads: HashSet<String>,
}

impl Own {
    fn wrote(&mut self, event: &Value) {
        let Some(id) = event["event_id"].as_str() else { return };
        let thread = related(event, "m.thread").map(str::to_owned);
        self.threads.extend(thread.clone());
        self.messages.insert(id.to_owned(), thread);
    }

    fn takes_part_in(&self, root: &str) -> bool {
        self.threads.contains(root) || self.messages.contains_key(root)
    }
}

/// The event `event` relates to as `relation`.
fn related<'a>(event: &'a Value, relation: &str) -> Option<&'a str> {
    let relates = &event["content"]["m.relates_to"];
    (relates["rel_type"] == relation).then(|| relates["event_id"].as_str()).flatten()
}

/// What an event someone else sent means for the user: its kind, the message it opens, and the
/// root of that message's thread. `None` when it doesn't concern them.
fn meaning(event: &Value, highlighted: bool, own: &Own) -> Option<(ActivityKind, String, Option<String>)> {
    if event["type"] == "m.reaction" {
        let target = related(event, "m.annotation")?;
        let key = event["content"]["m.relates_to"]["key"].as_str()?.to_owned();
        return Some((ActivityKind::Reaction { key }, target.to_owned(), own.messages.get(target)?.clone()));
    }
    let id = event["event_id"].as_str()?.to_owned();
    let thread = related(event, "m.thread");
    let kind = match thread {
        _ if highlighted => ActivityKind::Mention,
        Some(root) if own.takes_part_in(root) => ActivityKind::Thread,
        _ => return None,
    };
    Some((kind, id, thread.map(str::to_owned)))
}

/// Whether `answer`, an event the user sent, answers or declines a ring sent at `rang_ms` (a
/// one-to-one call's with its `call_id`).
fn answers(answer: &Value, me: &str, rang_ms: u64, call_id: Option<&str>) -> bool {
    let sent = answer["origin_server_ts"].as_u64().unwrap_or_default();
    let same_call = match (answer["content"]["call_id"].as_str(), call_id) {
        (Some(answered), Some(rang)) => answered == rang,
        _ => true,
    };
    // Leaving a call empties the membership.
    let says_something = answer["content"].as_object().is_some_and(|content| !content.is_empty());
    answer["sender"] == me
        && says_something
        && same_call
        && (rang_ms..=rang_ms.saturating_add(crate::calls::RING_CAP)).contains(&sent)
}

/// A call that rings, or just did: it becomes a missed one unless it was answered.
struct Ringing {
    room: Room,
    event: TimelineEvent,
    /// When to look, in milliseconds since the epoch.
    at: u64,
}

/// Keeps one account's feed, reporting it as it changes ([`Event::Activity`]).
struct Follower {
    account: Account,
    sink: Arc<dyn EventSink>,
    feed: Feed,
    /// The events of each room's cache already looked at.
    looked_at: HashMap<String, HashSet<OwnedEventId>>,
    ringing: Vec<Ringing>,
    reported: Option<Vec<Activity>>,
}

/// Follows an account's activity until it is aborted.
pub(crate) async fn follow(account: Account, sink: Arc<dyn EventSink>) {
    // Heard from before the stored history is read, so nothing falls between the two.
    let mut cached = account.client().event_cache().subscribe_to_room_generic_updates();
    let mut rooms = account.client().room_info_notable_update_receiver();
    account.read_activity_seen().await;
    let notes = Arc::clone(&account.activity);
    let mut follower = Follower::new(account, sink).await;
    let mut news = true;
    loop {
        if std::mem::replace(&mut news, true) {
            follower.report().await;
        }
        let lapse = follower.ringing.iter().map(|ring| ring.at).min();
        let lapsed = async {
            match lapse {
                Some(at) => tokio::time::sleep(Duration::from_millis(at.saturating_sub(now_ms()))).await,
                None => std::future::pending().await,
            }
        };
        tokio::select! {
            update = cached.recv() => match update {
                Ok(update) => {
                    let mut changed = HashSet::from([update.room_id]);
                    while let Ok(update) = cached.try_recv() {
                        changed.insert(update.room_id);
                    }
                    for room_id in changed {
                        follower.look_at(&room_id).await;
                    }
                }
                // Missed some: the stored history has them.
                Err(RecvError::Lagged(_)) => follower.scan().await,
                Err(RecvError::Closed) => return,
            },
            // Reading a room sees its activity; leaving it takes its activity along.
            update = rooms.recv() => match update {
                Ok(update) => news = update.reasons.intersects(Reasons::READ_RECEIPT | Reasons::MEMBERSHIP),
                Err(RecvError::Lagged(_)) => {}
                Err(RecvError::Closed) => return,
            },
            () = notes.changed.notified() => {}
            () = lapsed => follower.end_rings().await,
        }
    }
}

impl Follower {
    async fn new(account: Account, sink: Arc<dyn EventSink>) -> Self {
        let stored = account.client().state_store().get_custom_value(STORED).await.ok().flatten();
        // A feed this version can't read is worked out afresh.
        let feed = stored.and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default();
        let mut follower = Self { account, sink, feed, looked_at: HashMap::new(), ringing: Vec::new(), reported: None };
        if !follower.feed.scanned {
            follower.scan().await;
            follower.feed.scanned = true;
            follower.keep().await;
        }
        follower
    }

    async fn keep(&self) {
        if let Ok(bytes) = serde_json::to_vec(&self.feed)
            && let Err(error) = self.account.client().state_store().set_custom_value_no_read(STORED, bytes).await
        {
            eprintln!("matrix-engine: could not keep the activity feed: {error}");
        }
    }

    /// Reads through every joined room's stored history.
    async fn scan(&mut self) {
        let oldest = now_ms().saturating_sub(REACH_MS);
        for room in self.account.client().joined_rooms().into_iter().filter(|room| !room.is_space()) {
            let Ok(events) = self.account.stored_events(room.room_id(), &SCANNED).await else { continue };
            let me = room.own_user_id().to_string();
            // Parsing a large history must not occupy a runtime worker.
            let read = tokio::task::spawn_blocking(move || {
                let mut own = Own::default();
                let mut recent = Vec::new();
                for event in events {
                    let Ok(value) = event.raw().deserialize_as_unchecked::<Value>() else { continue };
                    if value["sender"] == me.as_str() && value["type"] != "m.reaction" {
                        own.wrote(&value);
                    }
                    if value["origin_server_ts"].as_u64().is_some_and(|sent| sent >= oldest) {
                        recent.push((event, value));
                    }
                }
                // A deletion or an edit must find what it changes.
                recent.sort_by_key(|(_, value)| value["origin_server_ts"].as_u64());
                (own, recent)
            });
            let Ok((own, recent)) = read.await else { continue };
            let mut changed = false;
            for (event, value) in recent {
                changed |= self.take(&room, &event, &value, Some(&own)).await;
            }
            if changed {
                self.keep().await;
            }
        }
    }

    /// Looks at what a room's cache gained: new messages, older ones paged in, ones that became
    /// readable.
    async fn look_at(&mut self, room_id: &RoomId) {
        let Some(room) = self.account.client().get_room(room_id).filter(|room| !room.is_space()) else { return };
        let Ok((cache, _handles)) = room.event_cache().await else { return };
        let Ok(events) = cache.events().await else { return };
        let looked_at = self.looked_at.remove(room_id.as_str()).unwrap_or_default();
        let oldest = now_ms().saturating_sub(REACH_MS);
        let mut now_looked_at = HashSet::with_capacity(events.len());
        let mut changed = false;
        for event in &events {
            let Some(id) = event.event_id() else { continue };
            // One still encrypted is looked at again once it is readable.
            if event.raw().get_field::<String>("type").ok().flatten().as_deref() == Some("m.room.encrypted") {
                continue;
            }
            now_looked_at.insert(id.to_owned());
            if looked_at.contains(id) {
                continue;
            }
            let Ok(value) = event.raw().deserialize_as_unchecked::<Value>() else { continue };
            if value["origin_server_ts"].as_u64().is_some_and(|sent| sent >= oldest) {
                changed |= self.take(&room, event, &value, None).await;
            }
        }
        self.looked_at.insert(room_id.to_string(), now_looked_at);
        if changed {
            self.keep().await;
        }
    }

    /// Takes in one event of a room, with the user's messages there when they are at hand
    /// (looked up otherwise). Whether it changed the feed.
    async fn take(&mut self, room: &Room, event: &TimelineEvent, value: &Value, own: Option<&Own>) -> bool {
        let (me, sender) = (room.own_user_id(), value["sender"].as_str().unwrap_or_default());
        if value["type"] == "m.room.redaction" {
            let redacts = value["content"]["redacts"].as_str().or_else(|| value["redacts"].as_str());
            return redacts.is_some_and(|id| self.feed.forget(id));
        }
        if !value["unsigned"]["redacted_because"].is_null() {
            return value["event_id"].as_str().is_some_and(|id| self.feed.forget(id));
        }
        if let Some(edited) = related(value, "m.replace") {
            let content = &value["content"]["m.new_content"];
            let Some(body) = content["body"].as_str() else { return false };
            return self.feed.reword(edited, &crate::html::shown_text(body, content["formatted_body"].as_str()));
        }
        if sender == me || self.feed.entries.iter().any(|entry| value["event_id"] == entry.event_id.as_str()) {
            return false;
        }
        if let Some(ring) = crate::calls::ring_of(value, me.as_str()) {
            let sent = value["origin_server_ts"].as_u64().unwrap_or_default();
            let at = ring.until.min(sent.saturating_add(crate::calls::RING_CAP)).saturating_add(RING_GRACE_MS);
            self.ringing.retain(|known| known.event.event_id() != event.event_id());
            self.ringing.push(Ringing { room: room.clone(), event: event.clone(), at });
            return false;
        }
        let looked_up;
        let own = match own {
            Some(own) => own,
            None => {
                looked_up = own_of(room, value).await;
                &looked_up
            }
        };
        // Only a message can mention: push rules say nothing about who a reaction is for.
        let highlighted = value["type"] != "m.reaction" && highlights(room, event).await;
        let Some((kind, message_id, thread)) = meaning(value, highlighted, own) else { return false };
        let message = match &kind {
            ActivityKind::Reaction { .. } => match find(room, &message_id, value).await {
                Some(target) => target,
                None => return false,
            },
            _ => event.clone(),
        };
        let Some((message, body, _)) =
            message.raw().deserialize().ok().and_then(|event| crate::push::preview_of(&event))
        else {
            return false;
        };
        self.add(room, value, Told { kind, message_id, thread, message, body }).await
    }

    async fn add(&mut self, room: &Room, event: &Value, told: Told) -> bool {
        let (Some(event_id), Some(sender)) = (event["event_id"].as_str(), event["sender"].as_str()) else {
            return false;
        };
        self.feed.add(Activity {
            kind: told.kind,
            room_id: room.room_id().to_string(),
            event_id: event_id.to_owned(),
            message_id: told.message_id,
            thread: told.thread,
            person: person(room, sender).await,
            message: told.message,
            body: told.body,
            timestamp_ms: event["origin_server_ts"].as_u64().unwrap_or_default(),
            unseen: false,
        })
    }

    /// Adds the calls that rang out unanswered.
    async fn end_rings(&mut self) {
        let now = now_ms();
        let (over, ringing) = std::mem::take(&mut self.ringing).into_iter().partition(|ring| ring.at <= now);
        self.ringing = ringing;
        let mut changed = false;
        for Ringing { room, event, .. } in over {
            let Ok(value) = event.raw().deserialize_as_unchecked::<Value>() else { continue };
            let Some(ring) = crate::calls::ring_of(&value, room.own_user_id().as_str()) else { continue };
            let sent = value["origin_server_ts"].as_u64().unwrap_or_default();
            if self.answered(&room, sent, ring.call_id.as_deref()).await {
                continue;
            }
            let Some(message_id) = value["event_id"].as_str().map(str::to_owned) else { continue };
            let told = Told {
                kind: ActivityKind::MissedCall { video: ring.video },
                message_id,
                thread: None,
                message: NotificationKind::Text,
                body: String::new(),
            };
            changed |= self.add(&room, &value, told).await;
        }
        if changed {
            self.keep().await;
        }
    }

    /// Whether the user answered or declined a call that rang at `rang_ms`, here or elsewhere.
    async fn answered(&self, room: &Room, rang_ms: u64, call_id: Option<&str>) -> bool {
        let me = room.own_user_id();
        if self.account.activity.handled_since(room.room_id().as_str(), rang_ms) {
            return true;
        }
        // In the call the ring was for, if that was just now.
        if now_ms().saturating_sub(rang_ms) < FRESH_MS
            && room.active_room_call_participants().iter().any(|user| user == me)
        {
            return true;
        }
        let stored = self.account.stored_events(room.room_id(), &ANSWERS).await.unwrap_or_default();
        stored
            .iter()
            .filter_map(|event| event.raw().deserialize_as_unchecked::<Value>().ok())
            .any(|answer| answers(&answer, me.as_str(), rang_ms, call_id))
    }

    /// Reports the feed if it reads differently than last reported: without the rooms the user
    /// left and the people they ignore.
    async fn report(&mut self) {
        let ignored = self.account.safety().await.map(|safety| safety.ignored).unwrap_or_default();
        let seen_ms = self.account.activity.seen_ms.load(Ordering::Relaxed);
        let mut read_ms: HashMap<(&str, Option<&str>), u64> = HashMap::new();
        let mut shown = Vec::with_capacity(self.feed.entries.len());
        for entry in &self.feed.entries {
            let room = RoomId::parse(&entry.room_id).ok().and_then(|id| self.account.client().get_room(&id));
            let Some(room) = room.filter(|room| room.state() == matrix_sdk::RoomState::Joined) else { continue };
            if ignored.contains(&entry.person.id) {
                continue;
            }
            let mut unseen = entry.timestamp_ms > seen_ms;
            if unseen {
                let place = (entry.room_id.as_str(), entry.thread.as_deref());
                let read = match read_ms.get(&place) {
                    Some(read) => *read,
                    None => {
                        let read = read_up_to(&room, place.1).await;
                        read_ms.insert(place, read);
                        read
                    }
                };
                unseen = entry.timestamp_ms > read;
            }
            shown.push(Activity { unseen, ..entry.clone() });
        }
        if self.reported.as_ref() != Some(&shown) {
            self.sink.emit(Event::Activity { account: self.account.id().clone(), entries: shown.clone() });
            self.reported = Some(shown);
        }
    }
}

/// What an event told the feed, before who did it and when.
struct Told {
    kind: ActivityKind,
    message_id: String,
    thread: Option<String>,
    message: NotificationKind,
    body: String,
}

/// When the user last read in a room, or in a thread of it, in milliseconds since the epoch.
async fn read_up_to(room: &Room, thread: Option<&str>) -> u64 {
    let along = match thread.map(EventId::parse) {
        Some(Ok(root)) => ReceiptThread::Thread(root),
        _ => ReceiptThread::Main,
    };
    let mut latest = 0;
    for along in [along, ReceiptThread::Unthreaded] {
        for kind in [ReceiptType::Read, ReceiptType::ReadPrivate] {
            if let Ok(Some((_, receipt))) = room.load_user_receipt(kind, &along, room.own_user_id()).await {
                latest = latest.max(receipt.ts.map_or(0, |at| at.get().into()));
            }
        }
    }
    latest
}

/// Whether the user's push rules highlight an event, as for a mention.
async fn highlights(room: &Room, event: &TimelineEvent) -> bool {
    match room.push_context().await {
        Ok(Some(context)) => context.for_event(event.raw()).await.iter().any(|action| action.is_highlight()),
        _ => false,
    }
}

/// The messages of the user's that `event` (a reply in a thread, a reaction) may be about.
async fn own_of(room: &Room, event: &Value) -> Own {
    let mut own = Own::default();
    let me = room.own_user_id();
    let by_me = |event: &TimelineEvent| event.sender().as_deref() == Some(me);
    let wrote = |own: &mut Own, event: &TimelineEvent| {
        if let Ok(value) = event.raw().deserialize_as_unchecked::<Value>() {
            own.wrote(&value);
        }
    };
    let Some(about) = related(event, "m.thread").or_else(|| related(event, "m.annotation")) else { return own };
    if let Some(message) = find(room, about, event).await.filter(by_me) {
        wrote(&mut own, &message);
        return own;
    }
    // Someone else's thread: the user may have written in it.
    if related(event, "m.thread").is_some()
        && let Ok(root) = EventId::parse(about)
        && let Ok((cache, _handles)) = room.event_cache().await
        && let Ok(replies) = cache.find_event_relations(&root, Some(vec![RelationType::Thread])).await
        && let Some(reply) = replies.iter().find(|reply| by_me(reply))
    {
        wrote(&mut own, reply);
    }
    own
}

/// The message `id` that `event` is about: from this device, or the server for a fresh event.
async fn find(room: &Room, id: &str, event: &Value) -> Option<TimelineEvent> {
    let id = EventId::parse(id).ok()?;
    let sent = event["origin_server_ts"].as_u64().unwrap_or_default();
    if now_ms().saturating_sub(sent) < FRESH_MS {
        return room.load_or_fetch_event(&id, None).await.ok();
    }
    let (cache, _handles) = room.event_cache().await.ok()?;
    cache.find_event(&id).await.ok().flatten()
}

async fn person(room: &Room, id: &str) -> Person {
    let member = match UserId::parse(id) {
        Ok(user) => room.get_member_no_sync(&user).await.ok().flatten(),
        Err(_) => None,
    };
    Person {
        id: id.to_owned(),
        name: member.as_ref().map_or_else(|| id.to_owned(), |member| member.name().to_owned()),
        avatar: member.and_then(|member| member.avatar_url().map(ToOwned::to_owned)).and_then(crate::convert::avatar),
    }
}

#[cfg(test)]
mod tests;
