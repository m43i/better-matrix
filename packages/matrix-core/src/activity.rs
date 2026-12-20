//! Activity: what concerns the user across an account's rooms, newest first: messages that
//! mention them, replies in threads they take part in, reactions to their messages and calls
//! they missed. Invitations come with the room list ([`RoomList`](crate::RoomList)).
//!
//! It is worked out on this device, from the events the SDK's event cache keeps (so encrypted
//! rooms count too, once their messages are readable), and kept in the account's store: the
//! rooms' stored history is read through once, then only what their caches change. What the user
//! saw of it is a moment in the account's data, so seeing it on one session shows on the others.

use std::collections::{HashMap, HashSet};
use std::ops::RangeInclusive;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use matrix_sdk::Room;
use matrix_sdk::deserialized_responses::TimelineEvent;
use matrix_sdk::room::PushContext;
use matrix_sdk::ruma::events::relation::RelationType;
use matrix_sdk::ruma::events::{AnyGlobalAccountDataEvent, AnySyncTimelineEvent, GlobalAccountDataEventType};
use matrix_sdk::ruma::serde::Raw;
use matrix_sdk::ruma::{EventId, OwnedEventId, RoomId, UserId};
use matrix_sdk_base::RoomInfoNotableUpdateReasons as Reasons;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::sync::broadcast::Receiver;
use tokio::sync::broadcast::error::{RecvError, TryRecvError};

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
/// How long after telling the server what the user saw failed it is tried again.
const SEEN_RETRY: Duration = Duration::from_secs(30);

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
    /// The same as the server is known to have it: behind while telling it fails.
    told_ms: AtomicU64,
    /// Held while the server is told, so a later look never lands before an earlier one.
    telling: tokio::sync::Mutex<()>,
    /// Wakes the feed to report itself again.
    changed: tokio::sync::Notify,
    /// When the user answered or declined rings, with their room: a decline may send nothing.
    handled: Mutex<Vec<(String, u64)>>,
}

impl Notes {
    /// Reports the feed again, if it changed: what it leaves out may be different now.
    pub(crate) fn refresh(&self) {
        self.changed.notify_one();
    }

    /// The user answered or declined a call ringing in a room, on this device.
    pub(crate) fn call_handled(&self, room_id: &str) {
        self.handled_at(room_id, now_ms());
        // Kept at once: a phone may end the app right after.
        self.refresh();
    }

    fn handled_at(&self, room_id: &str, at: u64) {
        if let Ok(mut handled) = self.handled.lock() {
            let oldest = now_ms().saturating_sub(REACH_MS);
            handled.retain(|(_, at)| *at >= oldest);
            handled.push((room_id.to_owned(), at));
        }
    }

    fn handled_during(&self, room_id: &str, rang: &RangeInclusive<u64>) -> bool {
        self.handled.lock().is_ok_and(|handled| handled.iter().any(|(room, at)| room == room_id && rang.contains(at)))
    }

    fn saw(&self, up_to_ms: u64) {
        if self.seen_ms.fetch_max(up_to_ms, Ordering::Relaxed) < up_to_ms {
            self.refresh();
        }
    }

    /// The server doesn't have all the user saw, and nobody is telling it.
    fn untold(&self) -> bool {
        self.told_ms.load(Ordering::Relaxed) < self.seen_ms.load(Ordering::Relaxed) && self.telling.try_lock().is_ok()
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
    /// The user saw the feed up to its entry of `up_to_ms`: on every session. Failing to tell the
    /// server, this session keeps it and tells it later ([`follow`]).
    pub async fn see_activity(&self, up_to_ms: u64) -> Result<(), Error> {
        self.activity.saw(up_to_ms);
        self.tell_seen().await
    }

    /// Tells the server the latest moment the user saw, unless it knows.
    async fn tell_seen(&self) -> Result<(), Error> {
        let _telling = self.activity.telling.lock().await;
        let seen_ms = self.activity.seen_ms.load(Ordering::Relaxed);
        if self.activity.told_ms.load(Ordering::Relaxed) >= seen_ms {
            return Ok(());
        }
        let raw = Raw::new(&Seen { seen_ms }).map_err(|e| Error::Storage(e.into()))?.cast_unchecked();
        self.client().account().set_account_data_raw(GlobalAccountDataEventType::from(SEEN_TYPE), raw).await?;
        self.activity.told_ms.store(seen_ms, Ordering::Relaxed);
        Ok(())
    }

    /// Takes over when the user last looked, from this device's copy of the account's data.
    pub(crate) async fn read_activity_seen(&self) {
        let kind = GlobalAccountDataEventType::from(SEEN_TYPE);
        if let Ok(Some(raw)) = self.client().account().account_data_raw(kind).await
            && let Ok(seen) = serde_json::from_str::<Seen>(raw.json().get())
        {
            // Another session may have written an earlier moment over a later one.
            self.activity.told_ms.store(seen.seen_ms, Ordering::Relaxed);
            self.activity.saw(seen.seen_ms);
        }
    }
}

/// An entry as the store keeps it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
struct Kept {
    #[serde(flatten)]
    entry: Activity,
    /// The edit its words are from, if its message was edited.
    edit: Option<String>,
}

/// The feed as the store keeps it, newest first.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
struct Feed {
    /// The history stored before the feed existed was read through.
    scanned: bool,
    /// When the user last looked, for a session that ends before it could tell the server.
    seen_ms: u64,
    /// When the user answered or declined rings ([`Notes::handled`]): their rings are met again
    /// after a restart.
    handled: Vec<(String, u64)>,
    entries: Vec<Kept>,
}

impl Feed {
    fn holds(&self, event_id: &str) -> bool {
        self.entries.iter().any(|known| known.entry.event_id == event_id)
    }

    /// Adds an entry, once. Whether it changed the feed.
    fn add(&mut self, kept: Kept) -> bool {
        if self.holds(&kept.entry.event_id) {
            return false;
        }
        let at = self.entries.partition_point(|known| known.entry.timestamp_ms >= kept.entry.timestamp_ms);
        if at >= KEPT {
            return false;
        }
        self.entries.insert(at, kept);
        self.entries.truncate(KEPT);
        true
    }

    /// Drops what a deleted event of a room made, or was about. Whether it changed the feed.
    fn forget(&mut self, room_id: &str, event_id: &str) -> bool {
        let before = self.entries.len();
        self.entries.retain(|Kept { entry, .. }| {
            entry.room_id != room_id || (entry.event_id != event_id && entry.message_id != event_id)
        });
        self.entries.len() != before
    }

    /// Takes over what a message says now. Whether it changed the feed.
    fn reword(&mut self, room_id: &str, message_id: &str, says: &Words) -> bool {
        let mut changed = false;
        for kept in &mut self.entries {
            let entry = &mut kept.entry;
            if entry.room_id != room_id
                || entry.message_id != message_id
                || (&entry.body, &kept.edit) == (&says.body, &says.edit)
            {
                continue;
            }
            entry.message = says.kind;
            entry.body.clone_from(&says.body);
            kept.edit.clone_from(&says.edit);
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

/// Whether `answer`, an event the user sent, answers or declines a call that `rang` then (a
/// one-to-one call's with its `call_id`).
fn answers(answer: &Value, me: &str, rang: &RangeInclusive<u64>, call_id: Option<&str>) -> bool {
    let sent = answer["origin_server_ts"].as_u64().unwrap_or_default();
    let same_call = match (answer["content"]["call_id"].as_str(), call_id) {
        (Some(answered), Some(rang)) => answered == rang,
        _ => true,
    };
    // Leaving a call empties the membership.
    let says_something = answer["content"].as_object().is_some_and(|content| !content.is_empty());
    answer["sender"] == me && says_something && same_call && rang.contains(&sent)
}

/// A call that rings, or just did: it becomes a missed one unless it was answered.
struct Ringing {
    room: Room,
    event: TimelineEvent,
    /// From when it was sent to when it counts as missed, in milliseconds since the epoch.
    rang: RangeInclusive<u64>,
}

/// What looking at an event came to.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Took {
    Nothing,
    /// The feed changed.
    Changed,
    /// It is about a message of the user's still encrypted here: to be looked at again.
    Unreadable,
}

impl From<bool> for Took {
    fn from(changed: bool) -> Self {
        if changed { Self::Changed } else { Self::Nothing }
    }
}

/// A room whose events are being looked at.
struct Place<'a> {
    room: &'a Room,
    /// The user's push rules there.
    push: Option<PushContext>,
    /// What the user wrote there, when all of it is at hand; looked up otherwise.
    own: Option<&'a Own>,
}

impl<'a> Place<'a> {
    async fn new(room: &'a Room, own: Option<&'a Own>) -> Self {
        Self { room, push: room.push_context().await.ok().flatten(), own }
    }

    /// Whether the user's push rules highlight an event, as for a mention.
    async fn highlights(&self, event: &TimelineEvent) -> bool {
        match &self.push {
            Some(push) => push.for_event(event.raw()).await.iter().any(|action| action.is_highlight()),
            None => false,
        }
    }
}

/// Keeps one account's feed, reporting it as it changes ([`Event::Activity`]).
struct Follower {
    account: Account,
    sink: Arc<dyn EventSink>,
    feed: Feed,
    /// The events of each room's cache already looked at.
    looked_at: HashMap<String, HashSet<OwnedEventId>>,
    ringing: Vec<Ringing>,
    /// Whom the user ignores, as last read.
    ignored: Vec<String>,
    reported: Option<Vec<Activity>>,
}

/// What waits on a channel after `first`, and whether some of it was missed; `None` once closed.
fn waiting<T: Clone>(first: Result<T, RecvError>, updates: &mut Receiver<T>) -> Option<(Vec<T>, bool)> {
    let (mut all, mut missed) = (Vec::new(), false);
    match first {
        Ok(update) => all.push(update),
        Err(RecvError::Lagged(_)) => missed = true,
        Err(RecvError::Closed) => return None,
    }
    loop {
        match updates.try_recv() {
            Ok(update) => all.push(update),
            Err(TryRecvError::Lagged(_)) => missed = true,
            Err(TryRecvError::Empty | TryRecvError::Closed) => return Some((all, missed)),
        }
    }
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
    let mut told_at: Option<Instant> = None;
    loop {
        if std::mem::replace(&mut news, true) {
            follower.report().await;
        }
        // Sync brings news: the server can be told again what it missed.
        if notes.untold() && told_at.is_none_or(|at| at.elapsed() >= SEEN_RETRY) {
            told_at = Some(Instant::now());
            let account = follower.account.clone();
            tokio::spawn(async move { account.tell_seen().await });
        }
        let lapse = follower.ringing.iter().map(|ring| *ring.rang.end()).min();
        let lapsed = async {
            match lapse {
                Some(at) => tokio::time::sleep(Duration::from_millis(at.saturating_sub(now_ms()))).await,
                None => std::future::pending().await,
            }
        };
        tokio::select! {
            update = cached.recv() => {
                let Some((updates, missed)) = waiting(update, &mut cached) else { return };
                let rooms: HashSet<_> = updates.into_iter().map(|update| update.room_id).collect();
                news = false;
                for room_id in rooms {
                    news |= follower.look_at(&room_id).await;
                }
                // The stored history has what was missed.
                if missed {
                    news |= follower.scan().await.0;
                }
            }
            // Reading a room sees its activity; leaving it takes its activity along.
            update = rooms.recv() => {
                let Some((updates, missed)) = waiting(update, &mut rooms) else { return };
                news = missed
                    || updates.iter().any(|update| update.reasons.intersects(Reasons::READ_RECEIPT | Reasons::MEMBERSHIP));
            }
            () = notes.changed.notified() => {}
            () = lapsed => follower.end_rings().await,
        }
    }
}

impl Follower {
    async fn new(account: Account, sink: Arc<dyn EventSink>) -> Self {
        let stored = account.client().state_store().get_custom_value(STORED).await.ok().flatten();
        // A feed this version can't read is worked out afresh.
        let feed: Feed = stored.and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default();
        account.activity.saw(feed.seen_ms);
        if let Ok(mut handled) = account.activity.handled.lock() {
            handled.extend(feed.handled.iter().cloned());
        }
        let mut follower = Self {
            account,
            sink,
            feed,
            looked_at: HashMap::new(),
            ringing: Vec::new(),
            ignored: Vec::new(),
            reported: None,
        };
        if !follower.feed.scanned {
            follower.feed.scanned = follower.scan().await.1;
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

    /// Reads through every joined room's stored history. Whether that changed the feed, and
    /// whether every room could be read.
    async fn scan(&mut self) -> (bool, bool) {
        let oldest = now_ms().saturating_sub(REACH_MS);
        let (mut changed, mut whole) = (false, true);
        for room in self.account.client().joined_rooms().into_iter().filter(|room| !room.is_space()) {
            let Ok(events) = self.account.stored_events(room.room_id(), &SCANNED).await else {
                whole = false;
                continue;
            };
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
                // A deletion must find what it deletes.
                recent.sort_by_key(|(_, value)| value["origin_server_ts"].as_u64());
                (own, recent)
            });
            let Ok((own, recent)) = read.await else {
                whole = false;
                continue;
            };
            let place = Place::new(&room, Some(&own)).await;
            let mut news = false;
            for (event, value) in recent {
                news |= self.take(&place, &event, &value).await == Took::Changed;
            }
            if news {
                self.keep().await;
            }
            changed |= news;
        }
        (changed, whole)
    }

    /// Looks at what a room's cache gained: new messages, older ones paged in, ones that became
    /// readable. Whether it changed the feed.
    async fn look_at(&mut self, room_id: &RoomId) -> bool {
        let Some(room) = self.account.client().get_room(room_id).filter(|room| !room.is_space()) else { return false };
        let Ok((cache, _handles)) = room.event_cache().await else { return false };
        let Ok(events) = cache.events().await else { return false };
        let looked_at = self.looked_at.remove(room_id.as_str()).unwrap_or_default();
        let oldest = now_ms().saturating_sub(REACH_MS);
        let mut now_looked_at = HashSet::with_capacity(events.len());
        let mut place = None;
        let mut changed = false;
        for event in &events {
            let Some(id) = event.event_id() else { continue };
            if looked_at.contains(id) {
                now_looked_at.insert(id.to_owned());
                continue;
            }
            // One still encrypted is looked at again once it is readable.
            if encrypted(event) {
                continue;
            }
            let Ok(value) = event.raw().deserialize_as_unchecked::<Value>() else { continue };
            let mut took = Took::Nothing;
            if value["origin_server_ts"].as_u64().is_some_and(|sent| sent >= oldest) {
                let place = match &place {
                    Some(place) => place,
                    None => place.insert(Place::new(&room, None).await),
                };
                took = self.take(place, event, &value).await;
            }
            changed |= took == Took::Changed;
            if took != Took::Unreadable {
                now_looked_at.insert(id.to_owned());
            }
        }
        self.looked_at.insert(room_id.to_string(), now_looked_at);
        if changed {
            self.keep().await;
        }
        changed
    }

    /// Takes in one event of a room.
    async fn take(&mut self, place: &Place<'_>, event: &TimelineEvent, value: &Value) -> Took {
        let room = place.room;
        let (me, Some(id)) = (room.own_user_id(), value["event_id"].as_str()) else { return Took::Nothing };
        // Memberships and the like are no activity, whatever push rules say of them.
        if !value["type"].as_str().is_some_and(|kind| SCANNED.contains(&kind)) {
            return Took::Nothing;
        }
        if value["type"] == "m.room.redaction" {
            let redacts = value["content"]["redacts"].as_str().or_else(|| value["redacts"].as_str());
            return match redacts {
                Some(id) => self.deleted(room, id).await.into(),
                None => Took::Nothing,
            };
        }
        if !value["unsigned"]["redacted_because"].is_null() {
            return self.deleted(room, id).await.into();
        }
        if let Some(edited) = related(value, "m.replace") {
            return self.reword(room, edited, value).await.into();
        }
        if value["sender"] == me.as_str() || self.feed.holds(id) {
            return Took::Nothing;
        }
        if let Some(ring) = crate::calls::ring_of(value, me.as_str()) {
            let sent = value["origin_server_ts"].as_u64().unwrap_or_default();
            let until = ring.until.min(sent.saturating_add(crate::calls::RING_CAP)).saturating_add(RING_GRACE_MS);
            self.ringing.retain(|known| known.event.event_id() != event.event_id());
            self.ringing.push(Ringing { room: room.clone(), event: event.clone(), rang: sent..=until });
            return Took::Nothing;
        }
        if value["type"] == "m.reaction" {
            return self.take_reaction(place, value).await;
        }
        let thread = related(value, "m.thread");
        let kind = if place.highlights(event).await {
            ActivityKind::Mention
        } else if let Some(root) = thread
            && takes_part_in(place, root, value).await
        {
            ActivityKind::Thread
        } else {
            return Took::Nothing;
        };
        let Some(says) = words(room, event).await else { return Took::Nothing };
        let told = Told { kind, message_id: id.to_owned(), thread: thread.map(str::to_owned), says };
        self.add(room, value, told).await.into()
    }

    /// Takes in someone's reaction, if it is to a message of the user's.
    async fn take_reaction(&mut self, place: &Place<'_>, value: &Value) -> Took {
        let room = place.room;
        let (Some(message_id), Some(key)) =
            (related(value, "m.annotation"), value["content"]["m.relates_to"]["key"].as_str())
        else {
            return Took::Nothing;
        };
        if place.own.is_some_and(|own| !own.messages.contains_key(message_id)) {
            return Took::Nothing;
        }
        let Some(message) = find(room, message_id, value).await else { return Took::Nothing };
        if message.sender().as_deref() != Some(room.own_user_id()) {
            return Took::Nothing;
        }
        let Some(says) = words(room, &message).await else {
            // Its key may still come; one only the server has wouldn't be noticed then.
            return match encrypted(&message) && stored(room, message_id).await.is_some() {
                true => Took::Unreadable,
                false => Took::Nothing,
            };
        };
        let reacted_to = message.raw().deserialize_as_unchecked::<Value>().ok();
        let told = Told {
            kind: ActivityKind::Reaction { key: key.to_owned() },
            message_id: message_id.to_owned(),
            thread: reacted_to.as_ref().and_then(|message| related(message, "m.thread")).map(str::to_owned),
            says,
        };
        self.add(room, value, told).await.into()
    }

    /// An event of a room was deleted: what it made goes, and a message whose edit it was says
    /// what it said before. Whether it changed the feed.
    async fn deleted(&mut self, room: &Room, event_id: &str) -> bool {
        self.ringing.retain(|ring| ring.event.event_id().is_none_or(|id| id != event_id));
        let mut changed = self.feed.forget(room.room_id().as_str(), event_id);
        let edited = self.feed.entries.iter().find(|kept| kept.edit.as_deref() == Some(event_id));
        if let Some(message_id) = edited.map(|kept| kept.entry.message_id.clone()) {
            changed |= self.reword(room, &message_id, &Value::Null).await;
        }
        changed
    }

    /// Reads again what a message in the feed says, as `because` edited it. Whether it changed
    /// the feed.
    async fn reword(&mut self, room: &Room, message_id: &str, because: &Value) -> bool {
        if !self.feed.entries.iter().any(|kept| kept.entry.message_id == message_id) {
            return false;
        }
        let Some(message) = find(room, message_id, because).await else { return false };
        let Some(says) = words(room, &message).await else { return false };
        self.feed.reword(room.room_id().as_str(), message_id, &says)
    }

    async fn add(&mut self, room: &Room, event: &Value, told: Told) -> bool {
        let (Some(event_id), Some(sender)) = (event["event_id"].as_str(), event["sender"].as_str()) else {
            return false;
        };
        let entry = Activity {
            kind: told.kind,
            room_id: room.room_id().to_string(),
            event_id: event_id.to_owned(),
            message_id: told.message_id,
            thread: told.thread,
            person: person(room, sender).await,
            message: told.says.kind,
            body: told.says.body,
            timestamp_ms: event["origin_server_ts"].as_u64().unwrap_or_default(),
            unseen: false,
        };
        self.feed.add(Kept { entry, edit: told.says.edit })
    }

    /// Adds the calls that rang out unanswered.
    async fn end_rings(&mut self) {
        let now = now_ms();
        let (over, ringing) = std::mem::take(&mut self.ringing).into_iter().partition(|ring| *ring.rang.end() <= now);
        self.ringing = ringing;
        let mut changed = false;
        for Ringing { room, event, rang } in over {
            let Ok(value) = event.raw().deserialize_as_unchecked::<Value>() else { continue };
            let Some(ring) = crate::calls::ring_of(&value, room.own_user_id().as_str()) else { continue };
            if self.answered(&room, &rang, ring.call_id.as_deref()).await {
                // Nothing may tell later: being in the call did.
                if !self.account.activity.handled_during(room.room_id().as_str(), &rang) {
                    self.account.activity.handled_at(room.room_id().as_str(), *rang.start());
                }
                continue;
            }
            let Some(message_id) = value["event_id"].as_str().map(str::to_owned) else { continue };
            let told = Told {
                kind: ActivityKind::MissedCall { video: ring.video },
                message_id,
                thread: None,
                says: Words { kind: NotificationKind::Text, body: String::new(), edit: None },
            };
            changed |= self.add(&room, &value, told).await;
        }
        if changed {
            self.keep().await;
        }
    }

    /// Whether the user answered or declined a call that `rang` then, here or elsewhere.
    async fn answered(&self, room: &Room, rang: &RangeInclusive<u64>, call_id: Option<&str>) -> bool {
        let me = room.own_user_id();
        if self.account.activity.handled_during(room.room_id().as_str(), rang) {
            return true;
        }
        // In the call the ring was for, if that was just now.
        if now_ms().saturating_sub(*rang.start()) < FRESH_MS
            && room.active_room_call_participants().iter().any(|user| user == me)
        {
            return true;
        }
        let stored = self.account.stored_events(room.room_id(), &ANSWERS).await.unwrap_or_default();
        stored
            .iter()
            .filter_map(|event| event.raw().deserialize_as_unchecked::<Value>().ok())
            .any(|answer| answers(&answer, me.as_str(), rang, call_id))
    }

    /// Reports the feed if it reads differently than last reported: without the rooms the user
    /// left and the people they ignore.
    async fn report(&mut self) {
        if let Ok(safety) = self.account.safety().await {
            self.ignored = safety.ignored;
        }
        let seen_ms = self.account.activity.seen_ms.load(Ordering::Relaxed);
        let handled = self.account.activity.handled.lock().map(|handled| handled.clone()).unwrap_or_default();
        if (self.feed.seen_ms, &self.feed.handled) != (seen_ms, &handled) {
            self.feed.seen_ms = seen_ms;
            self.feed.handled = handled;
            self.keep().await;
        }
        let mut read: HashMap<(&str, Option<&str>), Option<u64>> = HashMap::new();
        let mut shown = Vec::with_capacity(self.feed.entries.len());
        for Kept { entry, .. } in &self.feed.entries {
            let room = RoomId::parse(&entry.room_id).ok().and_then(|id| self.account.client().get_room(&id));
            let Some(room) = room.filter(|room| room.state() == matrix_sdk::RoomState::Joined) else { continue };
            if self.ignored.contains(&entry.person.id) {
                continue;
            }
            let mut unseen = entry.timestamp_ms > seen_ms;
            if unseen {
                let place = (entry.room_id.as_str(), entry.thread.as_deref());
                let read_ms = match read.get(&place) {
                    Some(read_ms) => *read_ms,
                    None => {
                        let reads = self.account.reads.of(place.0);
                        let root = place.1.and_then(|root| EventId::parse(root).ok());
                        let read_ms = crate::timeline::read_up_to(&room, &reads, root.as_ref()).await;
                        read.insert(place, read_ms);
                        read_ms
                    }
                };
                unseen = read_ms.is_none_or(|read_ms| entry.timestamp_ms > read_ms);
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
    says: Words,
}

/// What a message says, as a notification would.
struct Words {
    kind: NotificationKind,
    body: String,
    /// The edit it is from, if the message was edited.
    edit: Option<String>,
}

/// What a message says now: as it was last edited, by who wrote it. `None` for one that can't be
/// read, or is none.
async fn words(room: &Room, message: &TimelineEvent) -> Option<Words> {
    let says = |event: &Raw<AnySyncTimelineEvent>| crate::push::preview_of(&event.deserialize().ok()?);
    let (kind, body, _) = says(message.raw())?;
    let (id, value) = (message.event_id()?, message.raw().deserialize_as_unchecked::<Value>().ok()?);
    let edits = match room.event_cache().await {
        Ok((cache, _handles)) => {
            cache.find_event_relations(id, Some(vec![RelationType::Replacement])).await.unwrap_or_default()
        }
        Err(_) => Vec::new(),
    };
    let newest = edits.iter().filter_map(|edit| {
        let mut edit = edit.raw().deserialize_as_unchecked::<Value>().ok()?;
        let valid = related(&edit, "m.replace") == Some(id.as_str())
            && (&edit["sender"], &edit["type"]) == (&value["sender"], &value["type"])
            && edit["unsigned"]["redacted_because"].is_null();
        let (sent, edit_id) = (edit["origin_server_ts"].as_u64()?, edit["event_id"].as_str()?.to_owned());
        edit["content"] = edit["content"]["m.new_content"].take();
        let (kind, body, _) = valid.then(|| says(&Raw::new(&edit).ok()?.cast_unchecked())).flatten()?;
        Some(((sent, edit_id.clone()), Words { kind, body, edit: Some(edit_id) }))
    });
    let newest = newest.max_by(|(a, _), (b, _)| a.cmp(b)).map(|(_, words)| words);
    Some(newest.unwrap_or(Words { kind, body, edit: None }))
}

/// Whether an event can't be read here (yet).
fn encrypted(event: &TimelineEvent) -> bool {
    event.raw().get_field::<String>("type").ok().flatten().as_deref() == Some("m.room.encrypted")
}

/// Whether the user started the thread of `root`, which `reply` is in, or wrote in it.
async fn takes_part_in(place: &Place<'_>, root: &str, reply: &Value) -> bool {
    if let Some(own) = place.own {
        return own.takes_part_in(root);
    }
    let me = place.room.own_user_id();
    if find(place.room, root, reply).await.is_some_and(|message| message.sender().as_deref() == Some(me)) {
        return true;
    }
    let Ok(root) = EventId::parse(root) else { return false };
    let Ok((cache, _handles)) = place.room.event_cache().await else { return false };
    let replies = cache.find_event_relations(&root, Some(vec![RelationType::Thread])).await.unwrap_or_default();
    replies.iter().any(|reply| reply.sender().as_deref() == Some(me))
}

/// The message `id` as this device has it.
async fn stored(room: &Room, id: &str) -> Option<TimelineEvent> {
    let (cache, _handles) = room.event_cache().await.ok()?;
    cache.find_event(&EventId::parse(id).ok()?).await.ok().flatten()
}

/// The message `id` that `event` is about: from this device, or the server for a fresh event.
async fn find(room: &Room, id: &str, event: &Value) -> Option<TimelineEvent> {
    let sent = event["origin_server_ts"].as_u64().unwrap_or_default();
    if now_ms().saturating_sub(sent) < FRESH_MS {
        return room.load_or_fetch_event(&EventId::parse(id).ok()?, None).await.ok();
    }
    stored(room, id).await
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
