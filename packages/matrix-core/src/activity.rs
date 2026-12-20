//! Activity: what concerns the user across an account's rooms, newest first: messages that
//! mention them, replies in threads they take part in, reactions to their messages and calls
//! they missed. Invitations come with the room list ([`RoomList`](crate::RoomList)).
//!
//! It is worked out on this device, from the events the SDK's event cache keeps (so encrypted
//! rooms count too, once their messages are readable), and kept in the account's store: the
//! rooms' stored history is read through once, then only what their caches change. What the user
//! saw of it is a moment in the account's data, so seeing it on one session shows on the others.

use std::collections::{BTreeSet, HashMap, HashSet};
use std::ops::RangeInclusive;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use matrix_sdk::Room;
use matrix_sdk::config::RequestConfig;
use matrix_sdk::cross_process_lock::MappedCrossProcessLockState;
use matrix_sdk::deserialized_responses::TimelineEvent;
use matrix_sdk::event_cache::RedecryptorReport;
use matrix_sdk::room::PushContext;
use matrix_sdk::ruma::events::relation::RelationType;
use matrix_sdk::ruma::events::{
    AnyGlobalAccountDataEvent, AnySyncEphemeralRoomEvent, AnySyncTimelineEvent, GlobalAccountDataEventType,
};
use matrix_sdk::ruma::serde::Raw;
use matrix_sdk::ruma::{EventId, OwnedEventId, RoomId, UserId};
use matrix_sdk::sync::JoinedRoomUpdate;
use matrix_sdk_base::RoomInfoNotableUpdateReasons as Reasons;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::sync::broadcast::Receiver;
use tokio::sync::broadcast::error::{RecvError, TryRecvError};

use crate::account::Account;
use crate::engine::now_ms;
use crate::model::{NotificationKind, Person};
use crate::{Error, Event, EventSink};

/// Where the feed is kept on this device ([`Account::seal`]).
const STORED: &str = "chat.bettermatrix.activity";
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

/// The messages people write: what reactions, replies and edits are about.
const MESSAGES: [&str; 3] = ["m.room.message", "m.sticker", "org.matrix.msc3381.poll.start"];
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
const ANSWERS: [&str; 8] = [
    "m.call.answer",
    "m.call.reject",
    "org.matrix.msc4310.rtc.decline",
    "m.rtc.decline",
    "org.matrix.msc3401.call.member",
    "m.call.member",
    "org.matrix.msc4143.rtc.member",
    "m.rtc.member",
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
    handled: Mutex<Vec<Handled>>,
    /// The rooms whose call the user joined once its ring was over, with when.
    pub(crate) late: Mutex<Vec<(String, u64)>>,
    /// Whether the user takes part in a thread, by root, as found out this run: from what this
    /// device holds, or asked of the server.
    joined: Mutex<HashMap<String, bool>>,
    /// The threads this device holds nothing the user wrote in, by root, until something comes
    /// ([`Notes::wrote`]).
    foreign: Mutex<HashSet<String>>,
    /// The threads a page of older replies was loaded of, with their room.
    paged: Mutex<HashSet<(String, String)>>,
}

impl Notes {
    /// Reports the feed again, if it changed: what it leaves out may be different now.
    pub(crate) fn refresh(&self) {
        self.changed.notify_one();
    }

    /// The user answered or declined a call ringing in a room, on this device.
    #[cfg(any(test, feature = "native-media"))]
    pub(crate) fn call_handled(&self, room_id: &str) {
        self.handled_at(room_id, now_ms(), None);
        // Kept at once: a phone may end the app right after.
        self.refresh();
    }

    /// The user joins a call still under way in a room, and no ring of it is left.
    #[cfg(any(test, feature = "native-media"))]
    pub(crate) fn joined_late(&self, room_id: &str) {
        if let Ok(mut late) = self.late.lock() {
            late.push((room_id.to_owned(), now_ms()));
        }
        self.refresh();
    }

    /// The user wrote `event`: they take part in its thread, or one it starts.
    fn wrote(&self, event: &Value) {
        if let Ok(mut joined) = self.joined.lock() {
            let roots = event["event_id"].as_str().into_iter().chain(related(event, "m.thread"));
            joined.extend(roots.map(|root| (root.to_owned(), true)));
        }
    }

    /// A page of older replies in a thread was loaded: what a room's cache tells of doesn't say
    /// so.
    pub(crate) fn paged(&self, room_id: &str, root: &str) {
        if let Ok(mut paged) = self.paged.lock() {
            paged.insert((room_id.to_owned(), root.to_owned()));
        }
        self.refresh();
    }

    fn handled_at(&self, room_id: &str, at: u64, ring: Option<&str>) {
        if let Ok(mut handled) = self.handled.lock() {
            let oldest = now_ms().saturating_sub(REACH_MS);
            handled.retain(|known| known.at >= oldest);
            handled.push(Handled { room_id: room_id.to_owned(), at, ring: ring.map(str::to_owned) });
        }
    }

    fn was_handled(&self, ring: &Ringing) -> bool {
        let is_it = |known: &Handled| match &known.ring {
            Some(id) => ring.event["event_id"] == id.as_str(),
            None => known.room_id == ring.room.room_id().as_str() && ring.rang.contains(&known.at),
        };
        self.handled.lock().is_ok_and(|handled| handled.iter().any(is_it))
    }

    fn saw(&self, up_to_ms: u64) {
        // An earlier moment wakes the feed too: the server may hold it instead of the latest.
        if self.seen_ms.fetch_max(up_to_ms, Ordering::Relaxed) != up_to_ms {
            self.refresh();
        }
    }

    /// The server has `seen_ms`: another session may have written an earlier moment over a later.
    fn synced(&self, seen_ms: u64) {
        self.told_ms.store(seen_ms, Ordering::Relaxed);
        self.saw(seen_ms);
    }

    /// The server doesn't have all the user saw.
    fn untold(&self) -> bool {
        self.told_ms.load(Ordering::Relaxed) < self.seen_ms.load(Ordering::Relaxed)
    }
}

/// The user answered or declined a call.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
struct Handled {
    room_id: String,
    /// When, in milliseconds since the epoch.
    at: u64,
    /// The event it rang by, where known; else it is whichever rang there then.
    ring: Option<String>,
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
        if !self.activity.untold() {
            return Ok(());
        }
        let (seen_ms, had_ms) =
            (self.activity.seen_ms.load(Ordering::Relaxed), self.activity.told_ms.load(Ordering::Relaxed));
        let raw = Raw::new(&Seen { seen_ms }).map_err(|e| Error::Storage(e.into()))?.cast_unchecked();
        self.client().account().set_account_data_raw(GlobalAccountDataEventType::from(SEEN_TYPE), raw).await?;
        // A sync that came before this answer knows better what the server holds now.
        let _ = self.activity.told_ms.compare_exchange(had_ms, seen_ms, Ordering::Relaxed, Ordering::Relaxed);
        Ok(())
    }

    /// The user read a room, or the thread of a root in it, up to `read`, on this device.
    pub(crate) fn read(&self, room_id: &str, thread: Option<OwnedEventId>, read: OwnedEventId) {
        self.reads.note(room_id, thread, read);
        self.activity.refresh();
    }

    /// Takes over when the user last looked, from this device's copy of the account's data.
    pub(crate) async fn read_activity_seen(&self) {
        let kind = GlobalAccountDataEventType::from(SEEN_TYPE);
        if let Ok(Some(raw)) = self.client().account().account_data_raw(kind).await
            && let Ok(seen) = serde_json::from_str::<Seen>(raw.json().get())
        {
            self.activity.synced(seen.seen_ms);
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
    /// The user read that far in its room or thread, which nothing takes back. Kept, as the
    /// history that tells how far a receipt goes may be cleared.
    read: bool,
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
    handled: Vec<Handled>,
    /// The calls still ringing, by room and event: a session that starts later files them.
    ringing: Vec<(String, String)>,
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

/// Whether an event may be activity, or change what is: memberships and the like are none,
/// whatever push rules say of them, nor is what was sent before `oldest`.
fn counts(event: &Value, oldest: u64) -> bool {
    event["type"].as_str().is_some_and(|kind| SCANNED.contains(&kind) || ANSWERS.contains(&kind))
        && event["origin_server_ts"].as_u64().is_some_and(|sent| sent >= oldest)
}

/// The event `event` relates to as `relation`.
fn related<'a>(event: &'a Value, relation: &str) -> Option<&'a str> {
    let relates = &event["content"]["m.relates_to"];
    (relates["rel_type"] == relation).then(|| relates["event_id"].as_str()).flatten()
}

/// A call that rings, or just did: it becomes a missed one unless it was answered.
struct Ringing {
    room: Room,
    event: Value,
    video: bool,
    /// A one-to-one call's ID.
    call_id: Option<String>,
    /// From when it was sent to when it counts as missed, in milliseconds since the epoch.
    rang: RangeInclusive<u64>,
}

impl Ringing {
    fn of(room: &Room, event: &Value) -> Option<Self> {
        let ring = crate::calls::ring_of(event, room.own_user_id().as_str())?;
        // A one-to-one call to nobody in particular rings only in a direct chat (ADR 0009).
        if ring.call_id.is_some() && event["content"]["invitee"].is_null() && room.direct_targets().is_empty() {
            return None;
        }
        let sent = event["origin_server_ts"].as_u64().unwrap_or_default();
        let until = ring.until.min(sent.saturating_add(crate::calls::RING_CAP)).saturating_add(RING_GRACE_MS);
        let (room, event) = (room.clone(), event.clone());
        Some(Self { room, event, video: ring.video, call_id: ring.call_id, rang: sent..=until })
    }

    /// Whether `answer`, an event the user sent, answers or declines it.
    fn answered_by(&self, answer: &Value) -> bool {
        let sent = answer["origin_server_ts"].as_u64().unwrap_or_default();
        let same_call = match (answer["content"]["call_id"].as_str(), self.call_id.as_deref()) {
            (Some(answered), Some(rang)) => answered == rang,
            // Declining a group call names its ring.
            _ => related(answer, "m.reference").is_none_or(|ring| self.event["event_id"] == ring),
        };
        // Leaving a call empties the membership, or the list of them an older one holds, or says so.
        let content = &answer["content"];
        let says_something = content.as_object().is_some_and(|content| !content.is_empty())
            && content["memberships"].as_array().is_none_or(|memberships| !memberships.is_empty())
            && content["member"]["membership"] != "leave";
        answer["sender"] == self.room.own_user_id().as_str() && says_something && same_call && self.rang.contains(&sent)
    }
}

/// A room whose events are being looked at.
struct Place<'a> {
    notes: Arc<Notes>,
    room: &'a Room,
    /// The user's push rules there.
    push: Option<PushContext>,
    /// What the user wrote there, when all of it is at hand; looked up otherwise.
    own: Option<&'a Own>,
}

impl<'a> Place<'a> {
    async fn new(notes: &Arc<Notes>, room: &'a Room, own: Option<&'a Own>) -> Self {
        let notes = Arc::clone(notes);
        Self { notes, room, push: room.push_context().await.ok().flatten(), own }
    }

    /// Whether the user's push rules highlight an event, as for a mention.
    async fn highlights(&self, event: &TimelineEvent) -> bool {
        match &self.push {
            Some(push) => push.for_event(event.raw()).await.iter().any(|action| action.is_highlight()),
            None => false,
        }
    }

    /// Whether the user started the thread of `root`, which `reply` is in, or wrote in it.
    async fn takes_part_in(&self, root: &str, reply: &Value) -> bool {
        let joined = self.notes.joined.lock().ok().and_then(|joined| joined.get(root).copied());
        if joined == Some(true) {
            return true;
        }
        let here = match self.own {
            Some(own) => own.takes_part_in(root),
            None if self.notes.foreign.lock().is_ok_and(|foreign| foreign.contains(root)) => false,
            None => {
                let wrote = self.wrote_in(root).await;
                if !wrote && let Ok(mut foreign) = self.notes.foreign.lock() {
                    foreign.insert(root.to_owned());
                }
                wrote
            }
        };
        let found = if here {
            Some(true)
        } else if joined.is_none() && fresh(reply) {
            self.joined_elsewhere(root).await
        } else {
            None
        };
        if let Some(found) = found
            && let Ok(mut joined) = self.notes.joined.lock()
        {
            joined.insert(root.to_owned(), found);
        }
        found == Some(true)
    }

    /// Whether what this device holds says so.
    async fn wrote_in(&self, root: &str) -> bool {
        let me = Some(self.room.own_user_id());
        if stored(self.room, root).await.is_some_and(|message| message.sender().as_deref() == me) {
            return true;
        }
        let Ok(root) = EventId::parse(root) else { return false };
        let Ok((cache, _handles)) = self.room.event_cache().await else { return false };
        let replies = cache.find_event_relations(&root, Some(vec![RelationType::Thread])).await.unwrap_or_default();
        replies.iter().any(|reply| reply.sender().as_deref() == me)
    }

    /// Whether the server says so, if it answers: they may have written there before this device
    /// was signed in. What it says of a thread isn't kept with the stored message.
    async fn joined_elsewhere(&self, root: &str) -> Option<bool> {
        let message = fetch(self.room, root).await?;
        let says = message.raw().deserialize_as_unchecked::<Value>().unwrap_or_default();
        let wrote = says["unsigned"]["m.relations"]["m.thread"]["current_user_participated"] == true;
        Some(wrote || says["sender"] == self.room.own_user_id().as_str())
    }
}

/// Keeps one account's feed, reporting it as it changes ([`Event::Activity`]).
struct Follower {
    account: Account,
    sink: Arc<dyn EventSink>,
    feed: Feed,
    /// The events already looked at: of each room's cache, and of each thread paged in (by root).
    looked_at: HashMap<String, HashSet<OwnedEventId>>,
    ringing: Vec<Ringing>,
    /// Whom the user ignores, as last read.
    ignored: Vec<String>,
    /// The events met as deleted this run: a message may still tell of its edit that was.
    gone: HashSet<String>,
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
    let client = account.client().clone();
    // Heard from before the stored history is read, so nothing falls between the two.
    let mut cached = client.event_cache().subscribe_to_room_generic_updates();
    let mut readable = std::pin::pin!(client.event_cache().subscribe_to_decryption_reports());
    let mut synced = client.subscribe_to_all_room_updates();
    let mut rooms = client.room_info_notable_update_receiver();
    let mut services = account.rtc_answers();
    account.read_activity_seen().await;
    let notes = Arc::clone(&account.activity);
    let mut follower = Follower::new(account, sink).await;
    let mut news = true;
    // When the server was last told again, and what it had then.
    let mut retried: Option<(Instant, u64)> = None;
    loop {
        if std::mem::replace(&mut news, true) {
            follower.report().await;
        }
        let told_ms = notes.told_ms.load(Ordering::Relaxed);
        if notes.untold() && retried.is_none_or(|(at, told)| told != told_ms || at.elapsed() >= SEEN_RETRY) {
            retried = Some((Instant::now(), told_ms));
            let account = follower.account.clone();
            tokio::spawn(async move { account.tell_seen().await });
        }
        let retry = retried.map_or(SEEN_RETRY, |(at, _)| SEEN_RETRY.saturating_sub(at.elapsed()));
        let lapse = follower.ringing.iter().filter(|ring| follower.may_end(ring)).map(|ring| *ring.rang.end()).min();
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
                    // What the user read may be known only now, as may what it made unseen.
                    news |= follower.look_at(&room_id).await || follower.may_see(&room_id);
                }
                // The stored history has what was missed.
                if missed {
                    news |= follower.scan().await.0;
                }
            }
            // A message's key came, perhaps long after the message: its room's cache tells of
            // those it holds in memory only.
            report = readable.next() => match report {
                Some(Ok(RedecryptorReport::ResolvedUtds { room_id, events })) => {
                    news = follower.read_at_last(&room_id, &events).await;
                }
                Some(Ok(RedecryptorReport::Lagging | RedecryptorReport::BackupAvailable)) => news = false,
                Some(Err(_)) => news = follower.scan().await.0,
                None => return,
            },
            // Reading a room or thread, on any session, sees its activity.
            update = synced.recv() => {
                let Some((updates, missed)) = waiting(update, &mut synced) else { return };
                let mut joined = updates.iter().flat_map(|update| &update.joined);
                news = missed || joined.any(|(room_id, update)| follower.may_see(room_id) && follower.read_in(update));
            }
            // Leaving a room takes its activity along.
            update = rooms.recv() => {
                let Some((updates, missed)) = waiting(update, &mut rooms) else { return };
                news = missed || updates.iter().any(|update| {
                    update.reasons.contains(Reasons::MEMBERSHIP)
                        && follower.feed.entries.iter().any(|kept| kept.entry.room_id == update.room_id.as_str())
                });
            }
            () = notes.changed.notified() => {
                follower.join_late();
                let paged = notes.paged.lock().map(|mut paged| std::mem::take(&mut *paged)).unwrap_or_default();
                for (room_id, root) in paged {
                    follower.look_at_thread(&room_id, &root).await;
                }
            }
            () = lapsed => follower.end_rings().await,
            // Rings that waited to know whether this account can answer such calls may end.
            Ok(()) = services.changed() => news = false,
            // Time to tell the server again what it missed.
            () = tokio::time::sleep(retry), if notes.untold() => news = false,
        }
    }
}

impl Follower {
    async fn new(account: Account, sink: Arc<dyn EventSink>) -> Self {
        // A feed this version can't read is worked out afresh.
        let feed: Feed = account.sealed(STORED).await.unwrap_or_default();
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
            gone: HashSet::new(),
            reported: None,
        };
        if !follower.feed.scanned {
            follower.feed.scanned = follower.scan().await.1;
            follower.keep().await;
        }
        for (room_id, event_id) in std::mem::take(&mut follower.feed.ringing) {
            let room = RoomId::parse(&room_id).ok().and_then(|id| follower.account.client().get_room(&id));
            if let Some(room) = room
                && let Some(event) = stored(&room, &event_id).await
                && let Ok(event) = event.raw().deserialize_as_unchecked::<Value>()
            {
                follower.rings(&room, &event);
            }
        }
        follower
    }

    /// Notes a call that rings, or rang while nobody here heard it. Whether `event` is one.
    fn rings(&mut self, room: &Room, event: &Value) -> bool {
        let Some(ring) = Ringing::of(room, event) else { return false };
        self.ringing.retain(|known| known.event["event_id"] != event["event_id"]);
        self.ringing.push(ring);
        true
    }

    async fn keep(&mut self) {
        let ringing = self.ringing.iter();
        self.feed.ringing = ringing
            .filter_map(|ring| Some((ring.room.room_id().to_string(), ring.event["event_id"].as_str()?.to_owned())))
            .collect();
        if let Err(error) = self.account.seal(STORED, &self.feed).await {
            eprintln!("matrix-engine: could not keep the activity feed: {error}");
        }
    }

    /// Reads through every joined room's stored history. Whether that changed the feed, and
    /// whether every room could be read.
    async fn scan(&mut self) -> (bool, bool) {
        let oldest = now_ms().saturating_sub(REACH_MS);
        let (mut changed, mut whole) = (false, true);
        for room in self.account.client().joined_rooms().into_iter().filter(|room| !room.is_space()) {
            let Ok(events) = self.account.stored_events(room.room_id(), &[&SCANNED[..], &ANSWERS].concat()).await
            else {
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
                    if counts(&value, oldest) {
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
            if recent.is_empty() {
                continue;
            }
            let place = Place::new(&self.account.activity, &room, Some(&own)).await;
            let mut news = false;
            for (event, value) in recent {
                news |= self.take(&place, &event, &value).await;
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
        let gained = self.gained(room_id.as_str(), events);
        self.take_in(&room, gained, false).await
    }

    /// Looks at what a thread gained, which its room's cache doesn't hold. Whether it changed the
    /// feed.
    async fn look_at_thread(&mut self, room_id: &str, root: &str) -> bool {
        let (Ok(room_id), Ok(root)) = (RoomId::parse(room_id), EventId::parse(root)) else { return false };
        let Some(room) = self.account.client().get_room(&room_id) else { return false };
        let Ok((cache, _handles)) = room.event_cache().await else { return false };
        // A later page may hold only what is about replies of an earlier one.
        let about_it = vec![RelationType::Thread, RelationType::Annotation, RelationType::Replacement];
        let replies = cache.find_event_relations(&root, Some(about_it)).await;
        let events = replies.unwrap_or_default().into_iter().chain(stored(&room, root.as_str()).await).collect();
        let gained = self.gained(root.as_str(), events);
        self.take_in(&room, gained, false).await
    }

    /// Those of a room's or thread's `events` not looked at yet.
    fn gained(&mut self, of: &str, events: Vec<TimelineEvent>) -> Vec<TimelineEvent> {
        let looked_at = self.looked_at.remove(of).unwrap_or_default();
        let mut now_looked_at = HashSet::with_capacity(events.len());
        let mut gained = Vec::new();
        for event in events {
            let Some(id) = event.event_id().map(ToOwned::to_owned) else { continue };
            // One still encrypted is looked at again once it is readable.
            if !looked_at.contains(&id) {
                if encrypted(&event) {
                    continue;
                }
                gained.push(event);
            }
            now_looked_at.insert(id);
        }
        self.looked_at.insert(of.to_owned(), now_looked_at);
        gained
    }

    /// Looks at events that became readable. Whether it changed the feed.
    async fn read_at_last(&mut self, room_id: &RoomId, event_ids: &BTreeSet<OwnedEventId>) -> bool {
        let Some(room) = self.account.client().get_room(room_id).filter(|room| !room.is_space()) else { return false };
        let mut readable = Vec::new();
        for id in event_ids {
            readable.extend(stored(&room, id.as_str()).await);
        }
        self.take_in(&room, readable, true).await
    }

    /// Takes in events of a room, with what was about them and is here already: the user's own
    /// message may be paged in or become readable after the reactions and replies to it, another
    /// one after its edit. `late` when they became readable. Whether it changed the feed.
    async fn take_in(&mut self, room: &Room, events: Vec<TimelineEvent>, late: bool) -> bool {
        let Ok((cache, _handles)) = room.event_cache().await else { return false };
        let me = room.own_user_id().as_str();
        let parsed = |event: TimelineEvent| {
            let value = event.raw().deserialize_as_unchecked::<Value>().ok()?;
            Some((event, value))
        };
        let old = now_ms().saturating_sub(FRESH_MS);
        let mut threads = HashSet::new();
        let mut all: Vec<_> = events.into_iter().filter_map(parsed).collect();
        let mut waited = Vec::new();
        for (event, value) in &all {
            if value["sender"] == me && value["type"] != "m.reaction" {
                self.account.activity.wrote(value);
            }
            if !value["type"].as_str().is_some_and(|kind| MESSAGES.contains(&kind)) {
                continue;
            }
            let mine = value["sender"] == me;
            let old = value["origin_server_ts"].as_u64().is_some_and(|sent| sent < old);
            let about_it = if mine {
                vec![RelationType::Annotation, RelationType::Thread]
            } else if late || old {
                // A fresh edit asks for what it edits itself.
                vec![RelationType::Replacement]
            } else {
                continue;
            };
            let Some(id) = event.event_id() else { continue };
            waited.extend(cache.find_event_relations(id, Some(about_it)).await.unwrap_or_default());
            // The user turns out to take part in a thread: its replies count.
            if mine
                && let Some(root) = related(value, "m.thread").and_then(|root| EventId::parse(root).ok())
                && threads.insert(root.clone())
            {
                let replies = cache.find_event_relations(&root, Some(vec![RelationType::Thread])).await;
                waited.extend(replies.unwrap_or_default());
            }
        }
        all.extend(waited.into_iter().filter_map(parsed));
        let oldest = now_ms().saturating_sub(REACH_MS);
        all.retain(|(event, value)| !encrypted(event) && counts(value, oldest));
        if all.is_empty() {
            return false;
        }
        // An edit comes after what it edits.
        all.sort_by_key(|(_, value)| value["origin_server_ts"].as_u64());
        let place = Place::new(&self.account.activity, room, None).await;
        let mut changed = false;
        for (event, value) in &all {
            changed |= self.take(&place, event, value).await;
        }
        if changed {
            self.keep().await;
        }
        changed
    }

    /// Whether a room has activity the user may not have seen, for a read there to see.
    fn may_see(&self, room_id: &RoomId) -> bool {
        let mut unseen = self.feed.entries.iter().take_while(|kept| kept.entry.timestamp_ms > self.feed.seen_ms);
        unseen.any(|kept| !kept.read && kept.entry.room_id == room_id.as_str())
    }

    /// Whether a sync brought a read of the user's in a room.
    fn read_in(&self, update: &JoinedRoomUpdate) -> bool {
        let Some(me) = self.account.client().user_id() else { return false };
        update.ephemeral.iter().filter_map(|event| event.deserialize().ok()).any(|event| match event {
            AnySyncEphemeralRoomEvent::Receipt(event) => {
                event.content.values().flat_map(|kinds| kinds.values()).any(|readers| readers.contains_key(me))
            }
            _ => false,
        })
    }

    /// Takes in one event of a room. Whether it changed the feed.
    async fn take(&mut self, place: &Place<'_>, event: &TimelineEvent, value: &Value) -> bool {
        let room = place.room;
        let (me, Some(id), Some(kind)) = (room.own_user_id(), value["event_id"].as_str(), value["type"].as_str())
        else {
            return false;
        };
        if ANSWERS.contains(&kind) {
            return self.answered_late(room, value).await;
        }
        if kind == "m.room.redaction" {
            let redacts = value["content"]["redacts"].as_str().or_else(|| value["redacts"].as_str());
            return match redacts {
                Some(id) => self.deleted(room, id).await,
                None => false,
            };
        }
        if !value["unsigned"]["redacted_because"].is_null() {
            return self.deleted(room, id).await;
        }
        if let Some(edited) = related(value, "m.replace") {
            return self.reword(room, edited, value).await | self.take_edit(place, edited, event, value).await;
        }
        if value["sender"] == me.as_str() || self.feed.holds(id) {
            return false;
        }
        if self.rings(room, value) {
            self.keep().await;
            return false;
        }
        if kind == "m.reaction" {
            return self.take_reaction(place, value).await;
        }
        let thread = related(value, "m.thread");
        let kind = if place.highlights(event).await {
            ActivityKind::Mention
        } else if let Some(root) = thread
            && place.takes_part_in(root, value).await
        {
            ActivityKind::Thread
        } else {
            return false;
        };
        let Some(says) = words(room, event, &self.gone).await else { return false };
        let told = Told { kind, message_id: id.to_owned(), thread: thread.map(str::to_owned), says };
        self.add(room, value, told).await
    }

    /// Takes in an edit that mentions the user, unless its message did already.
    async fn take_edit(&mut self, place: &Place<'_>, edited: &str, event: &TimelineEvent, edit: &Value) -> bool {
        let (room, mut entries) = (place.room, self.feed.entries.iter().map(|kept| &kept.entry));
        if edit["sender"] == room.own_user_id().as_str()
            || entries.any(|entry| {
                entry.kind == ActivityKind::Mention
                    && (entry.room_id.as_str(), entry.message_id.as_str()) == (room.room_id().as_str(), edited)
            })
            || !place.highlights(event).await
        {
            return false;
        }
        let Some(message) = find(room, edited, edit).await else { return false };
        let Ok(value) = message.raw().deserialize_as_unchecked::<Value>() else { return false };
        // Only who wrote a message can edit it.
        if (&value["sender"], &value["type"]) != (&edit["sender"], &edit["type"]) {
            return false;
        }
        let Some(says) = words(room, &message, &self.gone).await else { return false };
        let thread = related(&value, "m.thread").map(str::to_owned);
        let told = Told { kind: ActivityKind::Mention, message_id: edited.to_owned(), thread, says };
        // The message may have mentioned them before, and is only met now.
        let mentions = if place.highlights(&message).await { &value } else { edit };
        self.add(room, mentions, told).await
    }

    /// Takes in someone's reaction, if it is to a message of the user's.
    async fn take_reaction(&mut self, place: &Place<'_>, value: &Value) -> bool {
        let room = place.room;
        let (Some(message_id), Some(key)) =
            (related(value, "m.annotation"), value["content"]["m.relates_to"]["key"].as_str())
        else {
            return false;
        };
        if place.own.is_some_and(|own| !own.messages.contains_key(message_id)) && !fresh(value) {
            return false;
        }
        let Some(message) = find(room, message_id, value).await else { return false };
        if message.sender().as_deref() != Some(room.own_user_id()) {
            return false;
        }
        // One still encrypted has the reaction looked at again once readable ([`Self::read_at_last`]).
        let Some(says) = words(room, &message, &self.gone).await else { return false };
        let reacted_to = message.raw().deserialize_as_unchecked::<Value>().ok();
        if let Some(message) = &reacted_to {
            place.notes.wrote(message);
        }
        let told = Told {
            kind: ActivityKind::Reaction { key: key.to_owned() },
            message_id: message_id.to_owned(),
            thread: reacted_to.as_ref().and_then(|message| related(message, "m.thread")).map(str::to_owned),
            says,
        };
        self.add(room, value, told).await
    }

    /// An event of a room was deleted: what it made goes, and a message whose edit it was says
    /// what it said before. Whether it changed the feed.
    async fn deleted(&mut self, room: &Room, event_id: &str) -> bool {
        self.ringing.retain(|ring| ring.event["event_id"] != event_id);
        self.gone.insert(event_id.to_owned());
        let mut changed = self.feed.forget(room.room_id().as_str(), event_id);
        let edited = self.feed.entries.iter().find(|kept| kept.edit.as_deref() == Some(event_id));
        if let Some(message_id) = edited.map(|kept| kept.entry.message_id.clone()) {
            // The server's copy of the message may be all that told of the edit: the next run
            // needs one without it.
            let message = stored(room, &message_id).await;
            let value = message.and_then(|message| message.raw().deserialize_as_unchecked::<Value>().ok());
            if value.is_some_and(|value| value["unsigned"]["m.relations"]["m.replace"]["event_id"] == event_id) {
                fetch(room, &message_id).await;
            }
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
        let Some(says) = words(room, &message, &self.gone).await else { return false };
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
            // Seeing one from a server whose clock runs ahead must not see what comes after it.
            timestamp_ms: event["origin_server_ts"].as_u64().unwrap_or_default().min(now_ms()),
            unseen: false,
        };
        self.feed.add(Kept { entry, edit: told.says.edit, read: false })
    }

    /// Whether what became of a ring can be told once it is over: for a group call, not before it
    /// is known whether the homeserver offers such calls.
    fn may_end(&self, ring: &Ringing) -> bool {
        ring.call_id.is_some() || self.account.rtc_looked_up()
    }

    /// Adds the calls that rang out unanswered.
    async fn end_rings(&mut self) {
        self.join_late();
        let now = now_ms();
        let ringing = std::mem::take(&mut self.ringing);
        let (over, ringing) = ringing.into_iter().partition(|ring| self.may_end(ring) && *ring.rang.end() <= now);
        self.ringing = ringing;
        for ring in over {
            // No call service: it didn't ring here, and couldn't be answered.
            let rang = ring.call_id.is_some() || self.account.rtc_service().is_some();
            if !rang || self.answered(&ring).await {
                self.handled(&ring);
                continue;
            }
            let Some(message_id) = ring.event["event_id"].as_str().map(str::to_owned) else { continue };
            let told = Told {
                kind: ActivityKind::MissedCall { video: ring.video },
                message_id,
                thread: None,
                says: Words { kind: NotificationKind::Text, body: String::new(), edit: None },
            };
            self.add(&ring.room, &ring.event, told).await;
        }
        self.keep().await;
    }

    /// Counts the calls the user joined once their ring was over as answered: the newest that rang
    /// in the room just before. One this device hasn't heard of yet waits for it.
    fn join_late(&mut self) {
        let notes = Arc::clone(&self.account.activity);
        let late = notes.late.lock().map(|mut late| std::mem::take(&mut *late)).unwrap_or_default();
        for (room_id, at) in late.into_iter().filter(|(_, at)| now_ms().saturating_sub(*at) < FRESH_MS) {
            let just_before = at.saturating_sub(FRESH_MS)..=at;
            let ringing = self.ringing.iter().filter(|ring| ring.room.room_id().as_str() == room_id);
            let ringing = ringing.filter_map(|ring| Some((*ring.rang.start(), ring.event["event_id"].as_str()?)));
            let missed = self
                .feed
                .entries
                .iter()
                .map(|kept| &kept.entry)
                .filter(|entry| matches!(entry.kind, ActivityKind::MissedCall { .. }) && entry.room_id == room_id);
            let missed = missed.map(|entry| (entry.timestamp_ms, entry.event_id.as_str()));
            // Joined before, and again now.
            let handled = notes.handled.lock().map(|handled| handled.clone()).unwrap_or_default();
            let joined = handled.iter().filter(|known| known.room_id == room_id);
            let joined = joined.filter_map(|known| Some((known.at, known.ring.as_deref()?)));
            let newest = ringing.chain(missed).chain(joined).filter(|(rang, _)| just_before.contains(rang)).max();
            if let Some(id) = newest.map(|(_, id)| id.to_owned()) {
                notes.handled_at(&room_id, at, Some(&id));
                self.feed.forget(&room_id, &id);
            } else if let Ok(mut late) = notes.late.lock() {
                late.push((room_id, at));
            }
        }
    }

    /// Remembers that a call was answered or declined: nothing may tell later, as when being in
    /// the call did.
    fn handled(&self, ring: &Ringing) {
        let notes = &self.account.activity;
        if !notes.was_handled(ring) {
            notes.handled_at(ring.room.room_id().as_str(), *ring.rang.start(), ring.event["event_id"].as_str());
        }
    }

    /// Whether the user answered or declined a call, here or elsewhere.
    async fn answered(&self, ring: &Ringing) -> bool {
        let Ringing { room, rang, .. } = ring;
        let me = room.own_user_id();
        if self.account.activity.was_handled(ring) {
            return true;
        }
        // In the call the ring was for, if that was just now.
        if now_ms().saturating_sub(*rang.start()) < FRESH_MS {
            let there = room.active_room_call_participants().iter().any(|user| user == me);
            #[cfg(feature = "native-media")]
            let there = there
                || self
                    .account
                    .sticky
                    .members(room.room_id().as_str(), now_ms())
                    .iter()
                    .any(|member| member.user_id == me.as_str());
            if there {
                return true;
            }
        }
        let stored = self.account.stored_events(room.room_id(), &ANSWERS).await.unwrap_or_default();
        stored
            .iter()
            .filter_map(|event| event.raw().deserialize_as_unchecked::<Value>().ok())
            .any(|answer| ring.answered_by(&answer))
    }

    /// Drops the missed calls the user answered or declined on another device after all, heard of
    /// only now. Whether it changed the feed.
    async fn answered_late(&mut self, room: &Room, answer: &Value) -> bool {
        let missed: Vec<_> = self
            .feed
            .entries
            .iter()
            .map(|kept| &kept.entry)
            .filter(|entry| {
                matches!(entry.kind, ActivityKind::MissedCall { .. }) && entry.room_id == room.room_id().as_str()
            })
            .map(|entry| entry.event_id.clone())
            .collect();
        let mut changed = false;
        for id in missed {
            let Some(event) = stored(room, &id).await else { continue };
            let Ok(event) = event.raw().deserialize_as_unchecked::<Value>() else { continue };
            if let Some(ring) = Ringing::of(room, &event).filter(|ring| ring.answered_by(answer)) {
                self.handled(&ring);
                changed |= self.feed.forget(room.room_id().as_str(), &id);
            }
        }
        changed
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
        let mut places: HashMap<(String, Option<String>), Option<u64>> = HashMap::new();
        let mut shown = Vec::with_capacity(self.feed.entries.len());
        let mut newly_read = false;
        for Kept { entry, read, .. } in &mut self.feed.entries {
            let room = RoomId::parse(&entry.room_id).ok().and_then(|id| self.account.client().get_room(&id));
            let Some(room) = room.filter(|room| room.state() == matrix_sdk::RoomState::Joined) else { continue };
            if self.ignored.contains(&entry.person.id) {
                continue;
            }
            let newer = entry.timestamp_ms > seen_ms;
            if newer && !*read {
                let place = (entry.room_id.clone(), entry.thread.clone());
                let read_ms = match places.get(&place) {
                    Some(read_ms) => *read_ms,
                    None => {
                        let reads = self.account.reads.of(&place.0);
                        let root = place.1.as_deref().and_then(|root| EventId::parse(root).ok());
                        let read_ms = crate::timeline::read_up_to(&room, &reads, root.as_ref()).await;
                        places.insert(place, read_ms);
                        read_ms
                    }
                };
                *read = read_ms.is_some_and(|read_ms| entry.timestamp_ms <= read_ms);
                newly_read |= *read;
            }
            shown.push(Activity { unseen: newer && !*read, ..entry.clone() });
        }
        if newly_read {
            self.keep().await;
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

/// What a message says now: as it was last edited, by who wrote it, by an edit that isn't `gone`.
/// `None` for one that can't be read, or is none.
async fn words(room: &Room, message: &TimelineEvent, gone: &HashSet<String>) -> Option<Words> {
    let says = |event: &Raw<AnySyncTimelineEvent>| crate::push::preview_of(&event.deserialize().ok()?);
    let (kind, body, _) = says(message.raw())?;
    let (id, mut value) = (message.event_id()?, message.raw().deserialize_as_unchecked::<Value>().ok()?);
    // A message asked of the server tells of its newest edit, which this device may not have.
    let told = value["unsigned"]["m.relations"]["m.replace"].take();
    let edits = match room.event_cache().await {
        Ok((cache, _handles)) => {
            cache.find_event_relations(id, Some(vec![RelationType::Replacement])).await.unwrap_or_default()
        }
        Err(_) => Vec::new(),
    };
    let edits = edits.iter().filter_map(|edit| edit.raw().deserialize_as_unchecked::<Value>().ok());
    let newest = edits.chain([told]).filter_map(|mut edit| {
        let valid = related(&edit, "m.replace") == Some(id.as_str())
            && (&edit["sender"], &edit["type"]) == (&value["sender"], &value["type"])
            && edit["unsigned"]["redacted_because"].is_null()
            && edit["event_id"].as_str().is_some_and(|id| !gone.contains(id));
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

/// The message `id` as this device has it.
async fn stored(room: &Room, id: &str) -> Option<TimelineEvent> {
    let (cache, _handles) = room.event_cache().await.ok()?;
    cache.find_event(&EventId::parse(id).ok()?).await.ok().flatten()
}

/// Whether an event is young enough to ask the server for what it is about.
fn fresh(event: &Value) -> bool {
    now_ms().saturating_sub(event["origin_server_ts"].as_u64().unwrap_or_default()) < FRESH_MS
}

/// The message `id` that `event` is about: from this device, or the server for a fresh event.
async fn find(room: &Room, id: &str, event: &Value) -> Option<TimelineEvent> {
    match stored(room, id).await {
        None if fresh(event) => fetch(room, id).await,
        known => known,
    }
}

/// The message `id` as the server has it.
async fn fetch(room: &Room, id: &str) -> Option<TimelineEvent> {
    let found = room.event(&EventId::parse(id).ok()?, Some(RequestConfig::short_retry())).await.ok()?;
    // Stored, so it isn't asked for again, and its key coming is heard of ([`Follower::read_at_last`]).
    if let Ok(lock) = room.client().event_cache_store().lock().await {
        let (MappedCrossProcessLockState::Clean(store) | MappedCrossProcessLockState::Dirty(store)) = lock;
        if let Err(error) = store.save_event(room.room_id(), found.clone()).await {
            tracing::warn!(%error, "could not store a message activity is about");
        }
    }
    Some(found)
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
