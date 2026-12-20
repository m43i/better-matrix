use std::sync::Mutex;
use std::sync::atomic::AtomicBool;

use matrix_sdk::deserialized_responses::{UnableToDecryptInfo, UnableToDecryptReason};
use serde_json::json;

use super::*;

const ROOM: &str = "!room:example.org";

/// An event of the room, sent `age_ms` ago by the user called `who` on example.org.
fn event(id: &str, who: &str, age_ms: u64, kind: &str, content: Value) -> Value {
    json!({
        "type": kind, "event_id": id, "sender": format!("@{who}:example.org"),
        "origin_server_ts": now_ms() - age_ms, "content": content,
    })
}

fn text(id: &str, who: &str, age_ms: u64, body: &str) -> Value {
    event(id, who, age_ms, "m.room.message", json!({ "msgtype": "m.text", "body": body, "m.mentions": {} }))
}

/// `message` naming the user.
fn mentioning(mut message: Value) -> Value {
    message["content"]["m.mentions"] = json!({ "user_ids": ["@a:example.org"] });
    message
}

/// `message` as a reply in the thread of `root`.
fn in_thread(mut message: Value, root: &str) -> Value {
    message["content"]["m.relates_to"] = json!({ "rel_type": "m.thread", "event_id": root });
    message
}

fn reaction(id: &str, who: &str, age_ms: u64, to: &str) -> Value {
    let relates = json!({ "rel_type": "m.annotation", "event_id": to, "key": "👍" });
    event(id, who, age_ms, "m.reaction", json!({ "m.relates_to": relates }))
}

fn invite(id: &str, who: &str, age_ms: u64, lifetime: u64) -> Value {
    let content = json!({
        "call_id": "call", "party_id": "P", "version": "1", "lifetime": lifetime,
        "offer": { "type": "offer", "sdp": "v=0" },
    });
    event(id, who, age_ms, "m.call.invite", content)
}

/// `who` editing the message `id` to say `body`.
fn edit(edit: &str, who: &str, age_ms: u64, id: &str, body: &str) -> Value {
    let mut event = text(edit, who, age_ms, &format!("* {body}"));
    event["content"]["m.new_content"] = json!({ "msgtype": "m.text", "body": body });
    event["content"]["m.relates_to"] = json!({ "rel_type": "m.replace", "event_id": id });
    event
}

fn deletion(id: &str, who: &str, of: &str) -> Value {
    let mut redaction = event(id, who, 500, "m.room.redaction", json!({ "redacts": of }));
    redaction["redacts"] = json!(of);
    redaction
}

/// The user having read `thread` (a root, or "main") up to `id`, just now.
fn receipt(id: &str, thread: &str) -> Value {
    json!({ "type": "m.receipt", "content": { id: {
        "m.read": { "@a:example.org": { "ts": now_ms(), "thread_id": thread } }
    } } })
}

/// A group call rings.
fn ring(id: &str, age_ms: u64, lifetime: u64) -> Value {
    let content = json!({
        "sender_ts": now_ms() - age_ms, "lifetime": lifetime, "notification_type": "ring", "m.mentions": { "room": true },
    });
    event(id, "b", age_ms, "org.matrix.msc4075.rtc.notification", content)
}

fn answer(age_ms: u64) -> Value {
    let content =
        json!({ "call_id": "call", "party_id": "Q", "version": "1", "answer": { "type": "answer", "sdp": "v=0" } });
    event("$answer", "a", age_ms, "m.call.answer", content)
}

/// `message` as it arrives without its key, and the file of keys to it.
async fn locked(message: &Value) -> (Value, tempfile::NamedTempFile) {
    use matrix_sdk_base::crypto::{EncryptionSettings, OlmMachine, encrypt_room_key_export};
    let (user, room) = (UserId::parse("@b:example.org").unwrap(), RoomId::parse(ROOM).unwrap());
    let machine = OlmMachine::new(&user, "THEIRS".into()).await;
    machine.share_room_key(&room, std::iter::empty(), EncryptionSettings::default()).await.unwrap();
    let content = Raw::new(&message["content"]).unwrap().cast_unchecked();
    let encrypted = machine.encrypt_room_event_raw(&room, "m.room.message", &content).await.unwrap();
    let mut event = message.clone();
    event["type"] = json!("m.room.encrypted");
    event["content"] = serde_json::from_str(encrypted.content.json().get()).unwrap();
    // Not every client says in the clear what its message is about.
    event["content"].as_object_mut().unwrap().remove("m.relates_to");
    let keys = machine.store().export_room_keys(|_| true).await.unwrap();
    let file = tempfile::NamedTempFile::new().unwrap();
    std::fs::write(file.path(), encrypt_room_key_export(&keys, "secret", 1).unwrap()).unwrap();
    (event, file)
}

/// A homeserver whose one room holds what [`Home::happens`] adds, and what goes to its account data.
struct Home {
    _server: crate::test_server::Server,
    account: Account,
    next: Arc<Mutex<Vec<Value>>>,
    written: Arc<Mutex<Vec<Value>>>,
    /// Whether it refuses to store account data.
    refuses: Arc<AtomicBool>,
    /// What happens once it stored account data, before it says so.
    meanwhile: Arc<Mutex<Option<Meanwhile>>>,
    /// Events from before this device that it hands out one by one, and as a thread's replies.
    older: Arc<Mutex<Vec<Value>>>,
}

type Meanwhile = Box<dyn FnOnce() + Send>;

impl Home {
    async fn new() -> Self {
        let next: Arc<Mutex<Vec<Value>>> = Arc::default();
        let written: Arc<Mutex<Vec<Value>>> = Arc::default();
        let refuses: Arc<AtomicBool> = Arc::default();
        let meanwhile: Arc<Mutex<Option<Meanwhile>>> = Arc::default();
        let older: Arc<Mutex<Vec<Value>>> = Arc::default();
        let (bringing, writing, refusing) = (Arc::clone(&next), Arc::clone(&written), Arc::clone(&refuses));
        let (interrupting, holding) = (Arc::clone(&meanwhile), Arc::clone(&older));
        let syncs = AtomicU64::new(0);
        let server = crate::test_server::Server::new(move |request| {
            if request.contains(SEEN_TYPE) && request.starts_with("PUT") {
                if refusing.load(Ordering::Relaxed) {
                    return json!({ "errcode": "M_FORBIDDEN", "error": "no" });
                }
                let body = request.split("\r\n\r\n").nth(1).unwrap_or_default();
                writing.lock().unwrap().push(serde_json::from_str(body).unwrap());
                let meanwhile = interrupting.lock().unwrap().take();
                meanwhile.into_iter().for_each(|happens| happens());
                return json!({});
            }
            let asked = holding
                .lock()
                .unwrap()
                .iter()
                .find(|event| {
                    let id = event["event_id"].as_str().unwrap().trim_start_matches('$');
                    request.lines().next().is_some_and(|line| line.contains("/event/") && line.contains(id))
                })
                .cloned();
            if let Some(event) = asked {
                return event;
            }
            if let Some((_, asked)) = request.lines().next().and_then(|line| line.split_once("/relations/")) {
                let older = holding.lock().unwrap();
                // The replies first, then a page of the reactions.
                if asked.contains("from=reactions") {
                    let reactions = older.iter().filter(|event| event["type"] == "m.reaction");
                    return json!({ "chunk": reactions.collect::<Vec<_>>() });
                }
                let replies =
                    older.iter().filter(|event| related(event, "m.thread").is_some_and(|root| asked.starts_with(root)));
                return json!({ "chunk": replies.collect::<Vec<_>>(), "next_batch": "reactions" });
            }
            if !request.contains("/sync?") {
                return json!({ crate::test_server::NOT_FOUND_STATUS: true, "errcode": "M_NOT_FOUND", "error": "none" });
            }
            let mut reply = crate::test_server::thread_response(request);
            // Receipts and a leave travel beside the timeline.
            let brought = std::mem::take(&mut *bringing.lock().unwrap());
            let (receipts, brought): (Vec<_>, Vec<_>) =
                brought.into_iter().partition(|event| event["type"] == "m.receipt");
            let (account_data, events): (Vec<_>, Vec<_>) = brought.into_iter().partition(|event| {
                ["m.ignored_user_list", "m.direct", SEEN_TYPE].iter().any(|kind| event["type"] == *kind)
            });
            // A sync that repeats the last one's token is skipped.
            let token = syncs.fetch_add(1, Ordering::Relaxed);
            reply["next_batch"] = json!(format!("sync-{token}"));
            reply["account_data"] = json!({ "events": account_data });
            let room = &mut reply["rooms"]["join"][ROOM];
            room["timeline"] = json!({ "events": events, "limited": false, "prev_batch": "before" });
            room["ephemeral"] = json!({ "events": receipts });
            reply
        });
        let account = Account::for_test(&server.url()).await;
        let home = Self { _server: server, account, next, written, refuses, meanwhile, older };
        // Its room is a direct chat, where calls ring.
        home.happens(vec![json!({ "type": "m.direct", "content": { "@b:example.org": [ROOM] } })]).await;
        home
    }

    /// The next sync brings `events`.
    async fn happens(&self, events: Vec<Value>) {
        *self.next.lock().unwrap() = events;
        let settings = matrix_sdk::config::SyncSettings::default().timeout(Duration::ZERO);
        self.account.client().sync_once(settings).await.unwrap();
    }

    /// An event stored, but no longer in the part of its room held in memory.
    async fn stores(&self, event: &Value) {
        let raw = Raw::new(event).unwrap().cast_unchecked();
        let missing = UnableToDecryptInfo {
            session_id: event["content"]["session_id"].as_str().map(str::to_owned),
            reason: UnableToDecryptReason::MissingMegolmSession { withheld_code: None },
        };
        let store = self.account.client().event_cache_store().lock().await.unwrap();
        let store = store.as_clean().unwrap();
        store.save_event(&RoomId::parse(ROOM).unwrap(), TimelineEvent::from_utd(raw, missing)).await.unwrap();
    }

    /// The keys in `file` arrive.
    async fn unlocks(&self, file: &tempfile::NamedTempFile) {
        let encryption = self.account.client().encryption();
        let found = encryption.import_room_keys(file.path().to_owned(), "secret").await.unwrap();
        assert_eq!(found.imported_count, 1);
    }

    fn follow(&self) -> Reports {
        let (sink, reports) = tokio::sync::mpsc::unbounded_channel();
        let sink = Arc::new(move |event| {
            if let Event::Activity { entries, .. } = event {
                let _ = sink.send(entries);
            }
        });
        let task = tokio::spawn(follow(self.account.clone(), sink));
        Reports { reports, last: Vec::new(), task }
    }
}

struct Reports {
    reports: tokio::sync::mpsc::UnboundedReceiver<Vec<Activity>>,
    last: Vec<Activity>,
    task: tokio::task::JoinHandle<()>,
}

impl Drop for Reports {
    fn drop(&mut self) {
        self.task.abort();
    }
}

impl Reports {
    /// The feed once no report came for a moment.
    async fn settled(&mut self) -> &[Activity] {
        while let Ok(Some(entries)) = tokio::time::timeout(Duration::from_millis(400), self.reports.recv()).await {
            self.last = entries;
        }
        &self.last
    }

    async fn bodies(&mut self) -> Vec<String> {
        self.settled().await.iter().map(|entry| entry.body.clone()).collect()
    }

    async fn events(&mut self) -> Vec<String> {
        self.settled().await.iter().map(|entry| entry.event_id.clone()).collect()
    }
}

#[tokio::test]
async fn a_mention_should_be_activity_and_another_message_should_not() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![text("$1", "b", 2_000, "hello"), mentioning(text("$2", "b", 1_000, "hi Ada"))]).await;
    let entries = feed.settled().await;
    let [entry] = entries else { panic!("{entries:?}") };
    assert_eq!(
        (&entry.kind, entry.message_id.as_str(), entry.body.as_str(), entry.person.id.as_str(), entry.unseen),
        (&ActivityKind::Mention, "$2", "hi Ada", "@b:example.org", true)
    );
}

#[tokio::test]
async fn a_reply_should_be_activity_in_threads_the_user_is_in_only() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![
        text("$mine", "a", 9_000, "a thread of mine"),
        text("$theirs", "b", 8_000, "theirs, which I wrote in"),
        in_thread(text("$wrote", "a", 7_000, "me too"), "$theirs"),
        text("$other", "b", 6_000, "not for me"),
    ])
    .await;
    home.happens(vec![
        in_thread(text("$1", "b", 3_000, "one"), "$mine"),
        in_thread(text("$2", "b", 2_000, "two"), "$theirs"),
        in_thread(text("$3", "b", 1_000, "three"), "$other"),
    ])
    .await;
    let threads: Vec<_> =
        feed.settled().await.iter().map(|entry| (entry.event_id.clone(), entry.thread.clone())).collect();
    assert_eq!(threads, [("$2".into(), Some("$theirs".into())), ("$1".into(), Some("$mine".into()))]);
}

#[tokio::test]
async fn a_reaction_should_show_the_message_of_the_user_it_is_to() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![text("$mine", "a", 9_000, "shipped!"), text("$theirs", "b", 8_000, "nice")]).await;
    home.happens(vec![reaction("$1", "b", 2_000, "$mine"), reaction("$2", "c", 1_000, "$theirs")]).await;
    let entries = feed.settled().await;
    let [entry] = entries else { panic!("{entries:?}") };
    assert_eq!(
        (&entry.kind, entry.message_id.as_str(), entry.body.as_str()),
        (&ActivityKind::Reaction { key: "👍".into() }, "$mine", "shipped!")
    );
}

#[tokio::test]
async fn what_the_user_does_should_be_no_activity() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![text("$mine", "a", 9_000, "hi"), reaction("$1", "a", 2_000, "$mine")]).await;
    assert_eq!(feed.events().await, Vec::<String>::new());
}

#[tokio::test]
async fn a_deleted_message_should_leave_the_feed() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![mentioning(text("$1", "b", 2_000, "hi Ada"))]).await;
    assert_eq!(feed.events().await, ["$1"]);
    home.happens(vec![deletion("$gone", "b", "$1")]).await;
    assert_eq!(feed.events().await, Vec::<String>::new());
}

#[tokio::test]
async fn an_edited_message_should_show_its_new_words() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![mentioning(text("$1", "b", 2_000, "hi Ada"))]).await;
    home.happens(vec![edit("$edit", "b", 1_000, "$1", "hello Ada")]).await;
    assert_eq!(feed.bodies().await, ["hello Ada"]);
    // Deleting the edit brings back what it replaced.
    home.happens(vec![deletion("$gone", "b", "$edit")]).await;
    assert_eq!(feed.bodies().await, ["hi Ada"]);
}

#[tokio::test]
async fn nobody_else_should_reword_a_message() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![mentioning(text("$1", "b", 2_000, "hi Ada"))]).await;
    home.happens(vec![edit("$edit", "c", 1_000, "$1", "forged")]).await;
    assert_eq!(feed.bodies().await, ["hi Ada"]);
}

#[tokio::test]
async fn a_reaction_to_an_edited_message_should_show_its_new_words() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![text("$mine", "a", 9_000, "shiped"), edit("$edit", "a", 8_000, "$mine", "shipped")]).await;
    home.happens(vec![reaction("$1", "b", 2_000, "$mine")]).await;
    assert_eq!(feed.bodies().await, ["shipped"]);
}

#[tokio::test]
async fn a_message_asked_of_the_server_should_say_what_its_edit_does_until_that_is_deleted() {
    let home = Home::new().await;
    let mine = text("$mine", "a", 9_000, "shiped");
    let mut edited = mine.clone();
    edited["unsigned"] = json!({ "m.relations": { "m.replace": edit("$edit", "a", 8_000, "$mine", "shipped") } });
    home.older.lock().unwrap().push(edited);
    let mut feed = home.follow();
    home.happens(vec![reaction("$1", "b", 2_000, "$mine")]).await;
    assert_eq!(feed.bodies().await, ["shipped"]);
    // Another finds the message stored.
    home.happens(vec![reaction("$2", "c", 1_000, "$mine")]).await;
    assert_eq!(feed.bodies().await, ["shipped", "shipped"]);
    *home.older.lock().unwrap() = vec![mine];
    home.happens(vec![deletion("$gone", "a", "$edit")]).await;
    assert_eq!(feed.bodies().await, ["shiped", "shiped"]);
}

#[cfg(feature = "native-media")]
#[tokio::test]
async fn a_call_joined_on_a_device_only_the_servers_snapshot_tells_of_should_not_be_missed() {
    let home = Home::new().await;
    home.account.rtc_answered(Some("https://livekit.example.org".into()));
    let content = json!({
        "slot_id": "m.call#ROOM", "application": { "type": "m.call" }, "msc4354_sticky_key": "laptop",
        "transports": { "published": [
            { "type": "livekit", "livekit_service_url": "https://jwt.example.org", "livekit_alias": "!room" },
        ] },
        "member": { "id": "laptop", "device_id": "LAPTOP", "user_id": "@a:example.org", "membership": "join" },
    });
    let mut laptop = event("$laptop", "a", 50_000, "org.matrix.msc4143.rtc.member", content);
    laptop["msc4354_sticky"] = json!({ "duration_ms": 3_600_000 });
    assert!(home.account.sticky.heard(ROOM, &laptop, true, now_ms()).is_some());
    let mut feed = home.follow();
    home.happens(vec![ring("$ring", 60_000, 30_000)]).await;
    assert_eq!(feed.events().await, Vec::<String>::new());
}

#[tokio::test]
async fn a_deleted_edit_a_loaded_message_still_tells_of_should_not_be_shown() {
    let home = Home::new().await;
    let mine = text("$mine", "a", 9_000, "shiped");
    let mut edited = mine.clone();
    edited["unsigned"] = json!({ "m.relations": { "m.replace": edit("$edit", "a", 8_000, "$mine", "secret") } });
    let mut feed = home.follow();
    home.happens(vec![edited, reaction("$1", "b", 2_000, "$mine")]).await;
    assert_eq!(feed.bodies().await, ["secret"]);
    home.older.lock().unwrap().push(mine);
    home.happens(vec![deletion("$gone", "a", "$edit"), reaction("$2", "c", 1_000, "$mine")]).await;
    assert_eq!(feed.bodies().await, ["shiped", "shiped"]);
}

#[tokio::test]
async fn a_mention_should_come_once_it_is_readable() {
    let home = Home::new().await;
    let mut feed = home.follow();
    let (event, keys) = locked(&mentioning(text("$1", "b", 2_000, "hi Ada"))).await;
    home.stores(&event).await;
    assert_eq!(feed.events().await, Vec::<String>::new());
    home.unlocks(&keys).await;
    assert_eq!(feed.bodies().await, ["hi Ada"]);
}

#[tokio::test]
async fn a_reaction_should_come_once_its_message_is_readable() {
    let home = Home::new().await;
    let mut feed = home.follow();
    let (event, keys) = locked(&text("$mine", "a", 9_000, "shipped!")).await;
    home.stores(&event).await;
    home.happens(vec![reaction("$1", "b", 2_000, "$mine")]).await;
    assert_eq!(feed.events().await, Vec::<String>::new());
    home.unlocks(&keys).await;
    assert_eq!(feed.bodies().await, ["shipped!"]);
}

#[tokio::test]
async fn a_reply_should_come_once_the_users_own_in_its_thread_is_readable() {
    let home = Home::new().await;
    let mut feed = home.follow();
    let (event, keys) = locked(&in_thread(text("$mine", "a", 9_000, "me too"), "$root")).await;
    home.stores(&event).await;
    home.happens(vec![text("$root", "b", 10_000, "theirs"), in_thread(text("$1", "b", 2_000, "a reply"), "$root")])
        .await;
    assert_eq!(feed.events().await, Vec::<String>::new());
    home.unlocks(&keys).await;
    assert_eq!(feed.bodies().await, ["a reply"]);
}

#[tokio::test]
async fn what_came_before_the_users_message_was_loaded_should_come_with_it() {
    let home = Home::new().await;
    let mut feed = home.follow();
    // Too old to ask the server for what they are about.
    let minutes = |minutes: u64| minutes * 60_000;
    home.happens(vec![
        reaction("$1", "b", minutes(20), "$mine"),
        in_thread(text("$2", "b", minutes(18), "to the user's thread"), "$mine"),
        in_thread(text("$3", "b", minutes(16), "to one they wrote in"), "$root"),
        in_thread(text("$4", "b", minutes(15), "to another"), "$other"),
    ])
    .await;
    assert_eq!(feed.events().await, Vec::<String>::new());
    home.happens(vec![text("$mine", "a", minutes(40), "shipped!")]).await;
    assert_eq!(feed.events().await, ["$2", "$1"]);
    home.happens(vec![in_thread(text("$wrote", "a", minutes(30), "me too"), "$root")]).await;
    assert_eq!(feed.events().await, ["$3", "$2", "$1"]);
}

#[tokio::test]
async fn a_page_of_a_threads_older_replies_should_bring_what_was_about_the_users() {
    let home = Home::new().await;
    let mut feed = home.follow();
    // Too old to ask the server for what they are about.
    let minutes = |minutes: u64| minutes * 60_000;
    let root = text("$root", "b", minutes(50), "theirs");
    home.happens(vec![
        reaction("$1", "c", minutes(20), "$wrote"),
        in_thread(text("$2", "b", minutes(18), "a reply"), "$root"),
    ])
    .await;
    assert_eq!(feed.events().await, Vec::<String>::new());
    let wrote = in_thread(text("$wrote", "a", minutes(40), "me too"), "$root");
    *home.older.lock().unwrap() = vec![wrote, root, reaction("$3", "d", minutes(15), "$wrote")];
    let key = crate::TimelineKey::thread(ROOM, "$root");
    let timeline = Arc::new(home.account.timeline(&key).await.unwrap());
    let (_done, done) = tokio::sync::watch::channel(crate::timeline_bootstrap::Progress::Complete);
    let page = || {
        let (timeline, done, sink) = (Arc::clone(&timeline), done.clone(), Arc::new(|_| {}));
        let id = home.account.id().clone();
        crate::engine::load_history(timeline, done, 20, sink, id, key.clone(), &home.account.activity)
    };
    page().await.unwrap();
    assert_eq!(feed.events().await, ["$2", "$1"]);
    page().await.unwrap();
    assert_eq!(feed.events().await, ["$3", "$2", "$1"]);
}

#[tokio::test]
async fn a_reply_should_count_in_a_thread_the_user_wrote_in_before_this_device() {
    let root = |id: &str, joined: bool| {
        let mut root = text(id, "c", 40 * 60_000, "what do you think?");
        root["unsigned"] = json!({ "m.relations": { "m.thread": {
            "count": 2, "current_user_participated": joined, "latest_event": text("$last", "b", 60_000, "yes"),
        } } });
        root
    };
    let replies = || {
        vec![
            // Too old to ask the server about its thread.
            in_thread(text("$1", "b", 20 * 60_000, "one"), "$joined"),
            in_thread(text("$2", "b", 2_000, "two"), "$joined"),
            in_thread(text("$3", "b", 1_000, "three"), "$other"),
        ]
    };
    for stored_first in [false, true] {
        let home = Home::new().await;
        *home.older.lock().unwrap() = vec![root("$joined", true), root("$other", false)];
        if stored_first {
            home.happens([vec![root("$joined", true), root("$other", false)], replies()].concat()).await;
            assert_eq!(home.follow().events().await, ["$2"]);
        } else {
            let mut feed = home.follow();
            home.happens(replies()).await;
            assert_eq!(feed.events().await, ["$2"]);
        }
    }
}

#[tokio::test]
async fn a_mention_met_by_its_edit_first_should_be_one_entry() {
    let home = Home::new().await;
    let message = mentioning(text("$1", "b", 2_000, "hi Ada"));
    home.older.lock().unwrap().push(message.clone());
    let mut feed = home.follow();
    home.happens(vec![mentioning(edit("$edit", "b", 1_000, "$1", "hi there Ada"))]).await;
    assert_eq!(feed.bodies().await, ["hi there Ada"]);
    home.happens(vec![message]).await;
    assert_eq!(feed.events().await, ["$1"]);
}

#[tokio::test]
async fn an_old_edit_that_mentions_should_count_once_its_message_is_loaded() {
    let home = Home::new().await;
    let mut feed = home.follow();
    let edited = mentioning(edit("$edit", "b", 20 * 60_000, "$1", "hi Ada"));
    home.happens(vec![edited]).await;
    assert_eq!(feed.events().await, Vec::<String>::new());
    home.happens(vec![text("$1", "b", 40 * 60_000, "hi")]).await;
    assert_eq!(feed.bodies().await, ["hi Ada"]);
}

#[tokio::test]
async fn a_message_readable_together_with_its_edit_should_be_one_mention() {
    let home = Home::new().await;
    let mut feed = home.follow();
    let (event, keys) = locked(&mentioning(text("$z", "b", 9_000, "hi Ada"))).await;
    home.stores(&event).await;
    // Its ID sorts before the message's.
    home.happens(vec![mentioning(edit("$a", "b", 2_000, "$z", "hello Ada"))]).await;
    home.unlocks(&keys).await;
    let entries: Vec<_> =
        feed.settled().await.iter().map(|entry| (entry.event_id.clone(), entry.body.clone())).collect();
    assert_eq!(entries, [("$z".to_owned(), "hello Ada".to_owned())]);
}

#[tokio::test]
async fn a_reaction_to_a_message_only_the_server_has_should_come_once_it_is_readable() {
    let home = Home::new().await;
    let mut feed = home.follow();
    let (event, keys) = locked(&text("$mine", "a", 9_000, "shipped!")).await;
    home.older.lock().unwrap().push(event);
    home.happens(vec![reaction("$1", "b", 2_000, "$mine")]).await;
    assert_eq!(feed.events().await, Vec::<String>::new());
    home.unlocks(&keys).await;
    assert_eq!(feed.bodies().await, ["shipped!"]);
}

#[tokio::test]
async fn an_edit_that_mentions_the_user_should_be_activity_until_deleted() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![text("$root", "c", 9_000, "a thread"), in_thread(text("$1", "b", 3_000, "hi"), "$root")]).await;
    home.happens(vec![mentioning(edit("$edit", "b", 2_000, "$1", "hi Ada"))]).await;
    // Edited again, it stays one mention.
    home.happens(vec![mentioning(edit("$again", "b", 1_000, "$1", "hello Ada"))]).await;
    let entries: Vec<_> = feed.settled().await.to_vec();
    let [entry] = &entries[..] else { panic!("{entries:?}") };
    assert_eq!(
        (&entry.kind, entry.event_id.as_str(), entry.message_id.as_str(), entry.thread.as_deref(), &*entry.body),
        (&ActivityKind::Mention, "$edit", "$1", Some("$root"), "hello Ada")
    );
    home.happens(vec![deletion("$gone", "b", "$edit")]).await;
    assert_eq!(feed.events().await, Vec::<String>::new());
}

#[tokio::test]
async fn an_edit_of_someone_elses_message_should_be_no_activity() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![text("$1", "b", 3_000, "hi")]).await;
    home.happens(vec![mentioning(edit("$edit", "c", 2_000, "$1", "hi Ada"))]).await;
    assert_eq!(feed.events().await, Vec::<String>::new());
}

#[tokio::test]
async fn a_call_that_rang_out_should_be_missed() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![invite("$ring", "b", 60_000, 30_000)]).await;
    let kinds: Vec<_> = feed.settled().await.iter().map(|entry| entry.kind.clone()).collect();
    assert_eq!(kinds, [ActivityKind::MissedCall { video: false }]);
}

#[tokio::test]
async fn a_call_answered_on_another_device_should_not_be_missed() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![invite("$ring", "b", 60_000, 30_000), answer(50_000)]).await;
    assert_eq!(feed.events().await, Vec::<String>::new());
}

#[tokio::test]
async fn an_answer_heard_of_late_should_take_the_missed_call_back() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![invite("$ring", "b", 60_000, 30_000)]).await;
    assert_eq!(feed.events().await, ["$ring"]);
    home.happens(vec![answer(50_000)]).await;
    assert_eq!(feed.events().await, Vec::<String>::new());
    // For good: after a restart its room's cache brings the ring again.
    drop(feed);
    home.account.activity.handled.lock().unwrap().clear();
    let mut feed = home.follow();
    home.happens(vec![text("$1", "b", 1_000, "hello")]).await;
    assert_eq!(feed.events().await, Vec::<String>::new());
}

#[tokio::test]
async fn leaving_an_earlier_call_while_another_rings_should_not_answer_it() {
    let home = Home::new().await;
    let mut feed = home.follow();
    let left = event("$left", "a", 50_000, "org.matrix.msc3401.call.member", json!({ "memberships": [] }));
    home.happens(vec![invite("$ring", "b", 60_000, 30_000), left]).await;
    assert_eq!(feed.events().await, ["$ring"]);
}

#[tokio::test]
async fn a_call_joined_in_element_call_should_not_be_missed_although_the_user_left_it() {
    let home = Home::new().await;
    let mut feed = home.follow();
    let member = |id: &str, age_ms: u64, membership: &str| {
        let member =
            json!({ "id": "laptop", "device_id": "LAPTOP", "user_id": "@a:example.org", "membership": membership });
        let content = json!({ "slot_id": "m.call#ROOM", "application": { "type": "m.call" }, "member": member });
        event(id, "a", age_ms, "org.matrix.msc4143.rtc.member", content)
    };
    home.happens(vec![
        invite("$ring", "b", 90_000, 30_000),
        member("$joined", 80_000, "join"),
        member("$left", 70_000, "leave"),
        // Leaving while the next one rings doesn't answer that one.
        invite("$next", "b", 40_000, 30_000),
        member("$again", 35_000, "leave"),
    ])
    .await;
    assert_eq!(feed.events().await, ["$next"]);
}

#[tokio::test]
async fn declining_a_group_call_should_leave_the_other_one_missed() {
    let home = Home::new().await;
    home.account.rtc_answered(Some("https://livekit.example.org".into()));
    let mut feed = home.follow();
    let relates = json!({ "rel_type": "m.reference", "event_id": "$second" });
    let decline = event("$no", "a", 50_000, "org.matrix.msc4310.rtc.decline", json!({ "m.relates_to": relates }));
    home.happens(vec![ring("$first", 60_000, 30_000), ring("$second", 55_000, 10_000), decline]).await;
    assert_eq!(feed.events().await, ["$first"]);
}

#[tokio::test]
async fn seeing_a_message_from_a_clock_running_ahead_should_not_see_later_ones() {
    let home = Home::new().await;
    let mut feed = home.follow();
    let mut ahead = mentioning(text("$1", "b", 0, "hi Ada"));
    ahead["origin_server_ts"] = json!(now_ms() + 24 * 60 * 60 * 1000);
    home.happens(vec![ahead]).await;
    let newest = feed.settled().await[0].timestamp_ms;
    home.account.see_activity(newest).await.unwrap();
    tokio::time::sleep(Duration::from_millis(5)).await;
    home.happens(vec![mentioning(text("$2", "b", 0, "hi again"))]).await;
    let unseen: Vec<_> = feed.settled().await.iter().map(|entry| (entry.event_id.clone(), entry.unseen)).collect();
    assert_eq!(unseen, [("$2".to_owned(), true), ("$1".to_owned(), false)]);
}

#[tokio::test]
async fn a_call_joined_after_it_rang_out_should_not_be_missed() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![invite("$earlier", "b", 300_000, 30_000), invite("$ring", "b", 60_000, 30_000)]).await;
    assert_eq!(feed.events().await, ["$ring", "$earlier"]);
    home.account.activity.joined_late(ROOM);
    assert_eq!(feed.events().await, ["$earlier"]);
    // For good: after a restart its room's cache brings the ring again.
    drop(feed);
    home.account.activity.handled.lock().unwrap().clear();
    let mut feed = home.follow();
    home.happens(vec![text("$1", "b", 1_000, "hello")]).await;
    assert_eq!(feed.events().await, ["$earlier"]);
}

#[tokio::test]
async fn joining_a_call_again_should_not_answer_an_earlier_one() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![invite("$earlier", "b", 300_000, 30_000), invite("$ring", "b", 60_000, 30_000)]).await;
    assert_eq!(feed.events().await, ["$ring", "$earlier"]);
    home.account.activity.joined_late(ROOM);
    assert_eq!(feed.events().await, ["$earlier"]);
    home.account.activity.joined_late(ROOM);
    assert_eq!(feed.events().await, ["$earlier"]);
}

#[tokio::test]
async fn a_call_joined_late_before_its_ring_is_heard_of_should_not_be_missed() {
    let home = Home::new().await;
    let mut feed = home.follow();
    assert_eq!(feed.events().await, Vec::<String>::new());
    home.account.activity.joined_late(ROOM);
    home.happens(vec![invite("$earlier", "b", 300_000, 30_000), invite("$ring", "b", 60_000, 30_000)]).await;
    assert_eq!(feed.events().await, ["$earlier"]);
}

#[tokio::test]
async fn a_group_call_should_wait_for_the_call_service_to_be_missed() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![ring("$ring", 60_000, 30_000), invite("$invite", "b", 70_000, 30_000)]).await;
    assert_eq!(feed.events().await, ["$invite"]);
    home.account.rtc_answered(Some("https://livekit.example.org".into()));
    assert_eq!(feed.events().await, ["$ring", "$invite"]);
}

#[tokio::test]
async fn a_group_call_the_homeserver_offers_no_service_for_should_not_be_missed() {
    let home = Home::new().await;
    home.account.rtc_answered(None);
    let mut feed = home.follow();
    home.happens(vec![ring("$ring", 60_000, 30_000), invite("$invite", "b", 70_000, 30_000)]).await;
    assert_eq!(feed.events().await, ["$invite"]);
}

#[tokio::test]
async fn a_call_to_nobody_in_particular_should_not_be_missed_in_a_group() {
    let home = Home::new().await;
    home.happens(vec![json!({ "type": "m.direct", "content": {} })]).await;
    let mut feed = home.follow();
    let mut to_the_user = invite("$2", "b", 50_000, 30_000);
    to_the_user["content"]["invitee"] = json!("@a:example.org");
    home.happens(vec![invite("$1", "b", 60_000, 30_000), to_the_user]).await;
    assert_eq!(feed.events().await, ["$2"]);
}

#[tokio::test]
async fn a_call_that_rang_out_while_the_app_was_closed_should_be_missed() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![invite("$ring", "b", 2_000, 1_000)]).await;
    assert_eq!(feed.events().await, Vec::<String>::new());
    drop(feed);
    tokio::time::sleep(Duration::from_millis(1_000)).await;
    assert_eq!(home.follow().events().await, ["$ring"]);
}

#[tokio::test]
async fn an_answer_to_a_later_call_should_leave_the_missed_one() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![invite("$ring", "b", 60_000, 30_000)]).await;
    home.happens(vec![answer(5_000)]).await;
    assert_eq!(feed.events().await, ["$ring"]);
}

#[tokio::test]
async fn a_call_declined_here_should_not_be_missed() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.account.activity.handled_at(ROOM, now_ms() - 50_000, None);
    home.happens(vec![invite("$ring", "b", 60_000, 30_000)]).await;
    assert_eq!(feed.events().await, Vec::<String>::new());
    // Nor after a restart, which meets the ring again.
    drop(feed);
    home.account.activity.handled.lock().unwrap().clear();
    let mut feed = home.follow();
    home.happens(vec![text("$1", "b", 1_000, "hello")]).await;
    assert_eq!(feed.events().await, Vec::<String>::new());
}

#[tokio::test]
async fn a_call_should_be_missed_although_a_later_one_was_declined() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.account.activity.call_handled(ROOM);
    home.happens(vec![invite("$ring", "b", 60_000, 30_000)]).await;
    assert_eq!(feed.events().await, ["$ring"]);
}

#[tokio::test]
async fn a_deleted_call_should_not_be_missed() {
    let home = Home::new().await;
    let mut feed = home.follow();
    // Over, its grace included, only once its deletion was heard.
    home.happens(vec![invite("$ring", "b", 2_000, 1_000)]).await;
    home.happens(vec![deletion("$gone", "b", "$ring")]).await;
    tokio::time::sleep(Duration::from_millis(1_200)).await;
    assert_eq!(feed.events().await, Vec::<String>::new());
}

#[tokio::test]
async fn history_stored_before_the_feed_existed_should_be_read_once() {
    let home = Home::new().await;
    home.happens(vec![
        text("$mine", "a", 9_000, "mine"),
        mentioning(text("$1", "b", 3_000, "hi Ada")),
        in_thread(text("$2", "b", 2_000, "a reply"), "$mine"),
    ])
    .await;
    assert_eq!(home.follow().events().await, ["$2", "$1"]);
    // Kept: the next start has it without reading the history again.
    let stored: Feed = home.account.sealed(STORED).await.unwrap();
    assert_eq!((stored.scanned, stored.entries.len()), (true, 2));
    assert_eq!(home.follow().events().await, ["$2", "$1"]);
}

#[tokio::test]
async fn the_feed_should_not_leave_readable_messages_on_the_disk() {
    let dir = tempfile::tempdir().unwrap();
    let server = crate::test_server::Server::new(|_| json!({}));
    let account = Account::for_test_with_store(&server.url(), dir.path()).await;
    let entry = Activity {
        kind: ActivityKind::Reaction { key: "👍".into() },
        room_id: ROOM.into(),
        event_id: "$1".into(),
        message_id: "$mine".into(),
        thread: None,
        person: Person { id: "@b:example.org".into(), name: "Ben".into(), avatar: None },
        message: NotificationKind::Text,
        body: "a secret plan".into(),
        timestamp_ms: now_ms(),
        unseen: false,
    };
    let feed = Feed { entries: vec![Kept { entry, edit: None, read: false }], ..Feed::default() };
    account.seal(STORED, &feed).await.unwrap();
    assert_eq!(account.sealed(STORED).await, Some(feed));
    let files = std::fs::read_dir(dir.path().join("store")).unwrap().map(|file| file.unwrap().path());
    let readable =
        |path: &std::path::PathBuf| String::from_utf8_lossy(&std::fs::read(path).unwrap()).contains("secret plan");
    assert_eq!(files.filter(readable).collect::<Vec<_>>(), Vec::<std::path::PathBuf>::new());
}

#[tokio::test]
async fn seeing_the_feed_should_reach_the_other_sessions() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![mentioning(text("$1", "b", 2_000, "hi Ada"))]).await;
    let newest = feed.settled().await[0].timestamp_ms;
    home.account.see_activity(newest).await.unwrap();
    let unseen: Vec<_> = feed.settled().await.iter().map(|entry| entry.unseen).collect();
    assert_eq!((unseen, home.written.lock().unwrap().clone()), (vec![false], vec![json!({ "seen_ms": newest })]));
}

#[tokio::test]
async fn what_was_seen_should_reach_the_server_once_it_can() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![mentioning(text("$1", "b", 2_000, "hi Ada"))]).await;
    let newest = feed.settled().await[0].timestamp_ms;
    home.refuses.store(true, Ordering::Relaxed);
    assert!(home.account.see_activity(newest).await.is_err());
    // Seen here all the same, and after a restart.
    assert!(!feed.settled().await[0].unseen);
    drop(feed);
    home.account.activity.seen_ms.store(0, Ordering::Relaxed);
    let mut feed = home.follow();
    assert!(!feed.settled().await[0].unseen);
    home.refuses.store(false, Ordering::Relaxed);
    home.account.see_activity(newest).await.unwrap();
    assert_eq!(*home.written.lock().unwrap(), [json!({ "seen_ms": newest })]);
}

#[tokio::test]
async fn an_earlier_look_on_another_session_should_not_undo_a_later_one() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.account.see_activity(now_ms()).await.unwrap();
    let later = home.written.lock().unwrap().clone();
    // The other session's write came after; nothing else happens.
    home.happens(vec![json!({ "type": SEEN_TYPE, "content": { "seen_ms": 5 } })]).await;
    home.account.read_activity_seen().await;
    feed.settled().await;
    assert_eq!(*home.written.lock().unwrap(), [later.clone(), later].concat());
}

#[tokio::test]
async fn an_earlier_look_synced_before_the_server_answers_should_be_written_over() {
    let home = Home::new().await;
    let _feed = home.follow();
    let notes = Arc::clone(&home.account.activity);
    *home.meanwhile.lock().unwrap() = Some(Box::new(move || notes.synced(5)));
    let newest = now_ms();
    home.account.see_activity(newest).await.unwrap();
    tokio::time::sleep(Duration::from_millis(400)).await;
    assert_eq!(home.written.lock().unwrap().last(), Some(&json!({ "seen_ms": newest })));
    assert_eq!(home.written.lock().unwrap().len(), 2);
}

#[tokio::test]
async fn reading_an_older_message_later_should_leave_newer_activity_unseen() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![text("$1", "b", 3_000, "hello"), mentioning(text("$2", "b", 2_000, "hi Ada"))]).await;
    assert!(feed.settled().await[0].unseen);
    home.happens(vec![receipt("$1", "main")]).await;
    assert!(feed.settled().await[0].unseen);
}

#[tokio::test]
async fn reading_the_room_should_see_its_activity() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![mentioning(text("$1", "b", 2_000, "hi Ada"))]).await;
    assert!(feed.settled().await[0].unseen);
    home.happens(vec![receipt("$1", "main")]).await;
    assert!(!feed.settled().await[0].unseen);
}

#[tokio::test]
async fn what_was_read_should_stay_seen_after_a_restart_without_the_history() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![mentioning(text("$1", "b", 2_000, "hi Ada"))]).await;
    home.happens(vec![receipt("$1", "main")]).await;
    assert!(!feed.settled().await[0].unseen);
    drop(feed);
    // As the SDK does when the user ignores someone.
    home.account.client().event_cache().clear_all_rooms().await.unwrap();
    assert!(!home.follow().settled().await[0].unseen);
}

#[tokio::test]
async fn reading_a_thread_should_see_its_activity_although_the_room_is_unread() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![
        text("$mine", "a", 9_000, "a thread of mine"),
        in_thread(text("$1", "b", 4_000, "one"), "$mine"),
        in_thread(text("$2", "b", 3_000, "two"), "$mine"),
        text("$main", "b", 2_000, "unread"),
    ])
    .await;
    let unseen = async |feed: &mut Reports| feed.settled().await.iter().map(|entry| entry.unseen).collect::<Vec<_>>();
    assert_eq!(unseen(&mut feed).await, [true, true]);
    // On another session, then on this one.
    home.happens(vec![receipt("$1", "$mine")]).await;
    assert_eq!(unseen(&mut feed).await, [true, false]);
    home.account.read(ROOM, EventId::parse("$mine").ok(), EventId::parse("$2").unwrap());
    assert_eq!(unseen(&mut feed).await, [false, false]);
}

#[tokio::test]
async fn someone_ignored_should_make_no_activity() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![mentioning(text("$1", "b", 2_000, "hi Ada"))]).await;
    assert_eq!(feed.events().await, ["$1"]);
    let ignored = json!({ "ignored_users": { "@b:example.org": {} } });
    home.happens(vec![json!({ "type": "m.ignored_user_list", "content": ignored })]).await;
    home.account.activity.refresh();
    assert_eq!(feed.events().await, Vec::<String>::new());
}

#[tokio::test]
async fn updates_missed_while_others_wait_should_be_told() {
    let (send, mut updates) = tokio::sync::broadcast::channel(2);
    send.send(1).unwrap();
    let first = updates.recv().await;
    for update in 2..=4 {
        send.send(update).unwrap();
    }
    assert_eq!(waiting(first, &mut updates), Some((vec![1, 3, 4], true)));
}

/// An entry of the feed at `timestamp_ms`.
fn entry(timestamp_ms: u64) -> Kept {
    let entry = Activity {
        kind: ActivityKind::Mention,
        room_id: ROOM.into(),
        event_id: format!("${timestamp_ms}"),
        message_id: format!("${timestamp_ms}"),
        thread: None,
        person: Person::default(),
        message: NotificationKind::Text,
        body: String::new(),
        timestamp_ms,
        unseen: false,
    };
    Kept { entry, edit: None, read: false }
}

#[test]
fn the_feed_should_keep_the_newest_first_and_each_once() {
    let mut feed = Feed::default();
    for at in [2, 1, 3, 3] {
        feed.add(entry(at));
    }
    let times: Vec<_> = feed.entries.iter().map(|kept| kept.entry.timestamp_ms).collect();
    assert_eq!(times, [3, 2, 1]);
}

#[test]
fn a_full_feed_should_drop_its_oldest() {
    let mut feed = Feed::default();
    for at in 1..=KEPT as u64 + 1 {
        feed.add(entry(at));
    }
    assert_eq!((feed.entries.len(), feed.entries.last().map(|kept| kept.entry.timestamp_ms)), (KEPT, Some(2)));
    assert!(!feed.add(entry(1)));
}
