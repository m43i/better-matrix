//! Desktop notifications: Rune's notifier on macOS and Windows, the freedesktop notification
//! service on Linux and BSD. A click on any of them opens the room it came from; a message's
//! notification offers a reply, a call's answer and decline ([`ToastAction`]).

use std::sync::Arc;

use rune::AppHandle;

use crate::state::State;

#[cfg(target_os = "linux")]
mod hyprland;

/// One notification, already worded.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Toast {
    /// Unique per message or ring, so the OS can replace or withdraw it.
    pub id: String,
    pub title: String,
    pub body: String,
    /// The sender's or caller's picture as fetched (PNG or JPEG), shown where the system can.
    pub picture: Option<Arc<[u8]>>,
    /// What its actions act on.
    pub target: ToastTarget,
}

/// What a notification is about, which its actions act on: all of it but its words.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ToastTarget {
    pub account: String,
    pub room_id: String,
    pub kind: ToastKind,
}

/// What a notification announces, which decides the actions it offers.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ToastKind {
    /// A message: replying sends into its conversation, or into `thread_root`'s thread when it
    /// is in one; replying in a thread starts one on `event_id`.
    Message { event_id: String, thread_root: Option<String> },
    /// A ringing call, with video or without.
    Call { video: bool },
}

/// What the user did with a notification, however the system offered it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ToastAction {
    /// A click on the notification: its room opens.
    Open,
    /// Text typed into the notification's reply box, sent into the conversation (or the
    /// message's thread).
    Reply { text: String },
    /// Text typed into the reply-in-thread box, sent into a thread on the message.
    ReplyInThread { text: String },
    /// The Reply button where the system has no reply box: the conversation opens with its
    /// composer ready.
    ComposeReply,
    /// The Reply in thread button: the message's thread opens with its composer ready.
    ComposeInThread,
    /// Answers the ringing call.
    Answer { video: bool },
    /// Declines the ringing call.
    Decline,
}

impl ToastAction {
    /// Whether the window comes forward: not for what is done from the notification itself.
    pub fn raises(&self) -> bool {
        !matches!(self, Self::Reply { .. } | Self::ReplyInThread { .. } | Self::Decline)
    }
}

/// The ids of a notification's actions, as the systems hand them back.
mod ids {
    /// A click on the notification itself (freedesktop's name for it).
    pub const DEFAULT: &str = "default";
    /// Reply: a text box (macOS, Windows, a freedesktop server with inline replies) or a
    /// button that opens the composer.
    pub const REPLY: &str = "reply";
    /// Reply in thread, the same.
    pub const THREAD: &str = "thread";
    pub const ANSWER: &str = "answer";
    pub const ANSWER_VIDEO: &str = "answer-video";
    pub const DECLINE: &str = "decline";
}

/// The action behind the action id `action` (`None`: the notification itself), with `input`
/// giving the words typed into a text box of that id, if it is one. `None` for an id the app
/// doesn't offer.
fn clicked<'a>(action: Option<&str>, input: impl Fn(&str) -> Option<&'a str>) -> Option<ToastAction> {
    Some(match action {
        None | Some(ids::DEFAULT) => ToastAction::Open,
        Some(ids::REPLY) => match input(ids::REPLY) {
            Some(text) => ToastAction::Reply { text: text.to_owned() },
            None => ToastAction::ComposeReply,
        },
        Some(ids::THREAD) => match input(ids::THREAD) {
            Some(text) => ToastAction::ReplyInThread { text: text.to_owned() },
            None => ToastAction::ComposeInThread,
        },
        Some(ids::ANSWER) => ToastAction::Answer { video: false },
        Some(ids::ANSWER_VIDEO) => ToastAction::Answer { video: true },
        Some(ids::DECLINE) => ToastAction::Decline,
        Some(_) => return None,
    })
}

pub trait Notifier: Send + Sync {
    fn post(&self, toast: &Toast);
    /// Takes the notification `id` back off the screen and out of the history, if it's there.
    fn withdraw(&self, id: &str);
    /// Shows `toast` in place of the notification with its id: the old one taken away and the
    /// new one posted, so it shows afresh, unless the system would leave the old one on screen
    /// beside it, where the old one is updated instead.
    fn replace(&self, toast: &Toast) {
        self.withdraw(&toast.id);
        self.post(toast);
    }
    /// Whether a toast's picture shows: only then is it worth waiting for.
    fn shows_pictures(&self) -> bool {
        false
    }
    /// Whether the user takes interruptions now: no while they turned on Do Not Disturb, and yes
    /// where the system doesn't say.
    fn may_interrupt(&self) -> bool {
        true
    }
}

/// Posts nothing: headless runs and platforms without a notification service.
pub struct Silent;

impl Notifier for Silent {
    fn post(&self, _: &Toast) {}
    fn withdraw(&self, _: &str) {}
}

/// What a [`Recording`] notifier was asked to do.
#[cfg(test)]
#[derive(Debug, Default)]
pub struct Recorded {
    pub posted: Vec<Toast>,
    /// The ids withdrawn.
    pub withdrawn: Vec<String>,
    /// Whether Do Not Disturb stands in as on.
    pub do_not_disturb: bool,
}

/// Keeps what it would post and withdraw, for tests; shows pictures.
#[cfg(test)]
pub struct Recording(pub std::sync::Arc<std::sync::Mutex<Recorded>>);

#[cfg(test)]
impl Notifier for Recording {
    fn post(&self, toast: &Toast) {
        if let Ok(mut recorded) = self.0.lock() {
            recorded.posted.push(toast.clone());
        }
    }

    fn withdraw(&self, id: &str) {
        if let Ok(mut recorded) = self.0.lock() {
            recorded.withdrawn.push(id.to_owned());
        }
    }

    fn shows_pictures(&self) -> bool {
        true
    }

    fn may_interrupt(&self) -> bool {
        self.0.lock().is_ok_and(|recorded| !recorded.do_not_disturb)
    }
}

/// Does `action` to `target` in the app, bringing the window forward (with the system's
/// activation `token`) unless the action is done from the notification itself.
fn act(app: &AppHandle<State>, target: ToastTarget, action: ToastAction, token: Option<String>) {
    let raises = action.raises();
    let window = app.clone();
    app.update(move |s, tx| {
        crate::state::navigate_now(s, tx, |s| s.toast_action(target, action));
        if !raises {
            return;
        }
        #[cfg(target_os = "linux")]
        if hyprland::running() {
            let room = s.requested_room_title();
            // Rune already has a focus request for a separate room window. Activating the
            // main window as well can switch back to its workspace after the click.
            if room.is_none() {
                window.activate(token.unwrap_or_default());
            }
            hyprland::focus(room.unwrap_or(crate::MAIN_TITLE));
            return;
        }
        window.activate(token.unwrap_or_default());
    });
}

/// What a toast's target is posted as with Rune's notifier: user info that comes back with a
/// click ([`target_of`]).
#[cfg(any(test, target_os = "macos", target_os = "windows"))]
fn info_of(target: &ToastTarget) -> Vec<(&'static str, String)> {
    let mut info = vec![("account", target.account.clone()), ("room", target.room_id.clone())];
    match &target.kind {
        ToastKind::Message { event_id, thread_root } => {
            info.push(("event", event_id.clone()));
            info.extend(thread_root.iter().map(|root| ("thread", root.clone())));
        }
        ToastKind::Call { video } => info.push(("call", if *video { "video" } else { "voice" }.to_owned())),
    }
    info
}

/// The target a click's user info names ([`info_of`]).
#[cfg(any(test, target_os = "macos", target_os = "windows"))]
fn target_of<'a>(get: impl Fn(&str) -> Option<&'a str>) -> Option<ToastTarget> {
    let kind = match get("call") {
        Some(call) => ToastKind::Call { video: call == "video" },
        None => ToastKind::Message {
            event_id: get("event").unwrap_or_default().to_owned(),
            thread_root: get("thread").map(str::to_owned),
        },
    };
    Some(ToastTarget { account: get("account")?.to_owned(), room_id: get("room")?.to_owned(), kind })
}

/// How large a picture shows, in pixels on a side: plenty for any server's icon.
const PICTURE_SIZE: u32 = 96;

/// Hands posts and withdrawals to the notifications thread.
struct Notifications {
    requests: std::sync::mpsc::Sender<Request>,
}

enum Request {
    Post(Box<Toast>),
    Withdraw(String),
    /// Shows the toast in place of the one with its id ([`Notifier::replace`]).
    Replace(Box<Toast>),
}

impl Notifier for Notifications {
    fn post(&self, toast: &Toast) {
        let _ = self.requests.send(Request::Post(Box::new(toast.clone())));
    }

    fn withdraw(&self, id: &str) {
        let _ = self.requests.send(Request::Withdraw(id.to_owned()));
    }

    fn replace(&self, toast: &Toast) {
        let _ = self.requests.send(Request::Replace(Box::new(toast.clone())));
    }

    fn shows_pictures(&self) -> bool {
        true
    }

    /// Windows answers a different question: no while the screen is locked too, when a call must
    /// still ring, and nothing about Do Not Disturb.
    fn may_interrupt(&self) -> bool {
        cfg!(target_os = "windows") || rune_notify::interruptions_allowed() != Some(false)
    }
}

/// A notification picture: RGBA rows, 8 bits a channel.
#[derive(Debug, PartialEq, Eq)]
struct Picture {
    side: u32,
    rgba: Vec<u8>,
}

/// `bytes` (PNG or JPEG) as a round picture `size` pixels on a side at most: its middle square,
/// scaled down, with the corners transparent. `None` when it can't be read.
fn round_picture(bytes: &[u8], size: u32) -> Option<Picture> {
    let mut square = super::square_thumbnail(bytes, size)?;
    let radius = square.width() as f32 / 2.0;
    for (x, y, pixel) in square.enumerate_pixels_mut() {
        let (dx, dy) = (x as f32 + 0.5 - radius, y as f32 + 0.5 - radius);
        // A pixel straddling the edge keeps the part of it inside, so the edge is smooth.
        let inside = (radius - (dx * dx + dy * dy).sqrt() + 0.5).clamp(0.0, 1.0);
        pixel[3] = (f32::from(pixel[3]) * inside).round() as u8;
    }
    Some(Picture { side: square.width(), rgba: square.into_raw() })
}

#[cfg(all(unix, not(target_os = "macos")))]
mod freedesktop;

/// Keep picture decoding and system calls off the UI thread. Withdrawals go through the same
/// queue so they cannot overtake a post while its picture is being decoded.
#[cfg(any(unix, target_os = "windows"))]
pub fn system(app: AppHandle<State>) -> Box<dyn Notifier> {
    let (requests, queue) = std::sync::mpsc::channel();
    // Linux: asks for Do Not Disturb off the UI thread, and hears it change.
    rune_notify::prepare();
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    let serve = {
        let _ = rune_notify::register(&rune_notify::Identity::new(crate::APP_ID, "Better Matrix"));
        rune_notify::on_click(move |click| {
            let action = clicked(click.action(), |id| click.input(id));
            if let (Some(target), Some(action)) = (target_of(|key| click.get(key)), action) {
                act(&app, target, action, click.activation_token().map(str::to_owned));
            }
        });
        move || serve_rune(queue)
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let serve = move || freedesktop::serve(queue, move |target, action, token| act(&app, target, action, token));
    match std::thread::Builder::new().name("notifications".into()).spawn(serve) {
        Ok(_) => Box::new(Notifications { requests }),
        Err(error) => {
            eprintln!("better-matrix: could not start notifications: {error}");
            Box::new(Silent)
        }
    }
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
fn serve_rune(queue: std::sync::mpsc::Receiver<Request>) {
    for request in queue {
        let toast = match request {
            Request::Withdraw(id) => {
                rune_notify::remove(&[&id]);
                continue;
            }
            Request::Replace(toast) => {
                rune_notify::remove(&[&toast.id]);
                toast
            }
            Request::Post(toast) => toast,
        };
        use crate::i18n::t;
        let mut n = rune_notify::Notification::new(&toast.id, &toast.title).body(&toast.body);
        if let Some(picture) = toast.picture.as_deref().and_then(|bytes| round_picture(bytes, PICTURE_SIZE)) {
            n = n.avatar(rune_notify::NotificationImage::rgba(picture.side, picture.side, picture.rgba));
        }
        for (key, value) in info_of(&toast.target) {
            n = n.info(key, value);
        }
        match &toast.target.kind {
            ToastKind::Message { thread_root, .. } => {
                let placeholder = t!("notify.reply_placeholder");
                n = n.reply(ids::REPLY, placeholder, t!("notify.reply"));
                if thread_root.is_none() {
                    n = n.reply(ids::THREAD, placeholder, t!("notify.reply_thread"));
                }
            }
            ToastKind::Call { video } => {
                n = n.action(ids::ANSWER, t!("call.answer"));
                if *video {
                    n = n.action(ids::ANSWER_VIDEO, t!("call.answer_video"));
                }
                n = n.action(ids::DECLINE, t!("call.decline"));
            }
        }
        rune_notify::post(&n);
    }
}

#[cfg(not(any(unix, target_os = "windows")))]
pub fn system(_: AppHandle<State>) -> Box<dyn Notifier> {
    Box::new(Silent)
}

#[cfg(test)]
mod tests {
    use super::{PICTURE_SIZE, ToastAction, ToastKind, ToastTarget, clicked, info_of, round_picture, target_of};

    #[test]
    fn a_picture_should_be_cropped_square_and_round() {
        let mut png = Vec::new();
        let wide = image::RgbaImage::from_pixel(300, 200, image::Rgba([200, 10, 10, 255]));
        let written = wide.write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png);
        let picture = written.ok().and_then(|()| round_picture(&png, PICTURE_SIZE)).expect("a picture");
        let alpha = |x: u32, y: u32| picture.rgba[((y * picture.side + x) * 4 + 3) as usize];
        let middle = PICTURE_SIZE / 2;
        assert_eq!((picture.side, alpha(0, 0), alpha(middle, middle)), (PICTURE_SIZE, 0, 255));
    }

    #[test]
    fn bytes_that_are_no_picture_should_give_none() {
        assert_eq!(round_picture(b"not a picture", PICTURE_SIZE), None);
    }

    #[test]
    fn a_click_on_the_notification_itself_should_open_it() {
        assert_eq!(clicked(None, |_| None), Some(ToastAction::Open));
        assert_eq!(clicked(Some("default"), |_| None), Some(ToastAction::Open));
    }

    #[test]
    fn words_typed_into_the_reply_box_should_reply_with_them() {
        let action = clicked(Some("reply"), |id| (id == "reply").then_some("on my way"));
        assert_eq!(action, Some(ToastAction::Reply { text: "on my way".into() }));
    }

    #[test]
    fn words_typed_into_the_thread_box_should_reply_in_a_thread() {
        let action = clicked(Some("thread"), |id| (id == "thread").then_some("here"));
        assert_eq!(action, Some(ToastAction::ReplyInThread { text: "here".into() }));
    }

    #[test]
    fn a_reply_button_without_a_box_should_open_the_composer() {
        assert_eq!(clicked(Some("reply"), |_| None), Some(ToastAction::ComposeReply));
        assert_eq!(clicked(Some("thread"), |_| None), Some(ToastAction::ComposeInThread));
    }

    #[test]
    fn the_call_buttons_should_answer_or_decline() {
        assert_eq!(clicked(Some("answer-video"), |_| None), Some(ToastAction::Answer { video: true }));
        assert_eq!(clicked(Some("decline"), |_| None), Some(ToastAction::Decline));
    }

    #[test]
    fn an_action_the_app_never_offered_should_do_nothing() {
        assert_eq!(clicked(Some("inline-reply"), |_| None), None);
    }

    #[test]
    fn replying_and_declining_should_leave_the_window_where_it_is() {
        let stays = [ToastAction::Reply { text: "x".into() }, ToastAction::Decline];
        assert!(stays.iter().all(|action| !action.raises()) && ToastAction::Answer { video: false }.raises());
    }

    fn round_trip(kind: ToastKind) -> Option<ToastTarget> {
        let target = ToastTarget { account: "@me:example.org".into(), room_id: "!room:example.org".into(), kind };
        let info = info_of(&target);
        target_of(|key| info.iter().find(|(k, _)| *k == key).map(|(_, v)| v.as_str()))
    }

    #[test]
    fn a_messages_target_should_come_back_with_its_click() {
        let kind = ToastKind::Message { event_id: "$event".into(), thread_root: Some("$root".into()) };
        assert_eq!(round_trip(kind.clone()).map(|target| target.kind), Some(kind));
    }

    #[test]
    fn a_calls_target_should_come_back_with_its_click() {
        let kind = ToastKind::Call { video: true };
        assert_eq!(round_trip(kind.clone()).map(|target| target.kind), Some(kind));
    }
}
