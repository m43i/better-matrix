use std::sync::Mutex;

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

/// A homeserver whose one room holds what [`Home::happens`] adds, and what goes to its account data.
struct Home {
    _server: crate::test_server::Server,
    account: Account,
    next: Arc<Mutex<Vec<Value>>>,
    written: Arc<Mutex<Vec<Value>>>,
}

impl Home {
    async fn new() -> Self {
        let next: Arc<Mutex<Vec<Value>>> = Arc::default();
        let written: Arc<Mutex<Vec<Value>>> = Arc::default();
        let (bringing, writing) = (Arc::clone(&next), Arc::clone(&written));
        let syncs = AtomicU64::new(0);
        let server = crate::test_server::Server::new(move |request| {
            if request.contains(SEEN_TYPE) && request.starts_with("PUT") {
                let body = request.split("\r\n\r\n").nth(1).unwrap_or_default();
                writing.lock().unwrap().push(serde_json::from_str(body).unwrap());
            }
            if !request.contains("/sync?") {
                return json!({ crate::test_server::NOT_FOUND_STATUS: true, "errcode": "M_NOT_FOUND", "error": "none" });
            }
            let mut reply = crate::test_server::thread_response(request);
            // Receipts and a leave travel beside the timeline.
            let brought = std::mem::take(&mut *bringing.lock().unwrap());
            let (receipts, brought): (Vec<_>, Vec<_>) =
                brought.into_iter().partition(|event| event["type"] == "m.receipt");
            let (ignored, events): (Vec<_>, Vec<_>) =
                brought.into_iter().partition(|event| event["type"] == "m.ignored_user_list");
            // A sync that repeats the last one's token is skipped.
            let token = syncs.fetch_add(1, Ordering::Relaxed);
            reply["next_batch"] = json!(format!("sync-{token}"));
            reply["account_data"] = json!({ "events": ignored });
            let room = &mut reply["rooms"]["join"][ROOM];
            room["timeline"] = json!({ "events": events, "limited": false, "prev_batch": "before" });
            room["ephemeral"] = json!({ "events": receipts });
            reply
        });
        let account = Account::for_test(&server.url()).await;
        let home = Self { _server: server, account, next, written };
        home.happens(vec![]).await;
        home
    }

    /// The next sync brings `events`.
    async fn happens(&self, events: Vec<Value>) {
        *self.next.lock().unwrap() = events;
        let settings = matrix_sdk::config::SyncSettings::default().timeout(Duration::ZERO);
        self.account.client().sync_once(settings).await.unwrap();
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
    let mut redaction = event("$gone", "b", 1_000, "m.room.redaction", json!({ "redacts": "$1" }));
    redaction["redacts"] = json!("$1");
    home.happens(vec![redaction]).await;
    assert_eq!(feed.events().await, Vec::<String>::new());
}

#[tokio::test]
async fn an_edited_message_should_show_its_new_words() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![mentioning(text("$1", "b", 2_000, "hi Ada"))]).await;
    let mut edit = text("$edit", "b", 1_000, "* hello Ada");
    edit["content"]["m.new_content"] = json!({ "msgtype": "m.text", "body": "hello Ada" });
    edit["content"]["m.relates_to"] = json!({ "rel_type": "m.replace", "event_id": "$1" });
    home.happens(vec![edit]).await;
    let bodies: Vec<_> = feed.settled().await.iter().map(|entry| entry.body.clone()).collect();
    assert_eq!(bodies, ["hello Ada"]);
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
    let answer =
        json!({ "call_id": "call", "party_id": "Q", "version": "1", "answer": { "type": "answer", "sdp": "v=0" } });
    home.happens(vec![invite("$ring", "b", 60_000, 30_000), event("$answer", "a", 50_000, "m.call.answer", answer)])
        .await;
    assert_eq!(feed.events().await, Vec::<String>::new());
}

#[tokio::test]
async fn a_call_declined_here_should_not_be_missed() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.account.activity.call_handled(ROOM);
    home.happens(vec![invite("$ring", "b", 60_000, 30_000)]).await;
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
    let stored = home.account.client().state_store().get_custom_value(STORED).await.unwrap().unwrap();
    let stored: Feed = serde_json::from_slice(&stored).unwrap();
    assert_eq!((stored.scanned, stored.entries.len()), (true, 2));
    assert_eq!(home.follow().events().await, ["$2", "$1"]);
}

#[tokio::test]
async fn seeing_the_feed_should_reach_the_other_sessions() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![mentioning(text("$1", "b", 2_000, "hi Ada"))]).await;
    let newest = feed.settled().await[0].timestamp_ms;
    let _ = home.account.see_activity(newest).await;
    let unseen: Vec<_> = feed.settled().await.iter().map(|entry| entry.unseen).collect();
    assert_eq!((unseen, home.written.lock().unwrap().clone()), (vec![false], vec![json!({ "seen_ms": newest })]));
}

#[tokio::test]
async fn reading_the_room_should_see_its_activity() {
    let home = Home::new().await;
    let mut feed = home.follow();
    home.happens(vec![mentioning(text("$1", "b", 2_000, "hi Ada"))]).await;
    assert!(feed.settled().await[0].unseen);
    let receipt = json!({ "type": "m.receipt", "content": { "$1": {
        "m.read": { "@a:example.org": { "ts": now_ms(), "thread_id": "main" } }
    } } });
    home.happens(vec![receipt]).await;
    assert!(!feed.settled().await[0].unseen);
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

/// An entry of the feed at `timestamp_ms`.
fn entry(timestamp_ms: u64) -> Activity {
    Activity {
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
    }
}

#[test]
fn the_feed_should_keep_the_newest_first_and_each_once() {
    let mut feed = Feed::default();
    for at in [2, 1, 3, 3] {
        feed.add(entry(at));
    }
    let times: Vec<_> = feed.entries.iter().map(|entry| entry.timestamp_ms).collect();
    assert_eq!(times, [3, 2, 1]);
}

#[test]
fn a_full_feed_should_drop_its_oldest() {
    let mut feed = Feed::default();
    for at in 1..=KEPT as u64 + 1 {
        feed.add(entry(at));
    }
    assert_eq!((feed.entries.len(), feed.entries.last().map(|entry| entry.timestamp_ms)), (KEPT, Some(2)));
    assert!(!feed.add(entry(1)));
}
