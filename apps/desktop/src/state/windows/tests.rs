use matrix_core::{AccountSummary, DetachedCommands, EngineHandle, Event, RequestId, RoomKind, RoomList, RoomSummary};

use super::*;
use crate::platform::Shell;
use crate::state::{Command, Modal, Settings};

const ACCOUNT: &str = "@a:example.org";
const WINDOW: &str = "room-window-0";

fn state() -> (State, DetachedCommands) {
    let (engine, commands) = EngineHandle::detached();
    let mut s = State::new(engine, Shell::headless(), Settings::fixed_english());
    let summary = AccountSummary {
        id: AccountId::new(ACCOUNT),
        display_name: ACCOUNT.into(),
        homeserver: "example.org".into(),
        default_notifications: matrix_core::NotificationMode::AllMessages,
        avatar: None,
        sign_in: matrix_core::SignInMethod::Password,
    };
    apply(&mut s, Event::AccountAdded(summary));
    rooms(&mut s, &["!one:x", "!two:x"]);
    (s, commands)
}

fn rooms(s: &mut State, rooms: &[&str]) {
    let list =
        RoomList { rooms: rooms.iter().map(|id| room(id)).collect(), spaces: Vec::new(), invitations: Vec::new() };
    apply(s, Event::RoomsUpdated { account: AccountId::new(ACCOUNT), list });
}

fn room(room_id: &str) -> RoomSummary {
    RoomSummary {
        room_id: room_id.into(),
        name: room_id.into(),
        name_from_member: false,
        topic: None,
        alias: None,
        kind: RoomKind::Group,
        unread: 0,
        mentions: 0,
        dm_users: Vec::new(),
        note_to_self: false,
        avatar: None,
        member_count: 0,
        active_member_count: 0,
        history: matrix_core::HistoryVisibility::Shared,
        notifications: matrix_core::NotificationMode::AllMessages,
        custom_notifications: false,
        call: matrix_core::RoomCall::default(),
        activity_ms: None,
        latest_event_id: None,
        encrypted: false,
        public: false,
        can_rename: true,
        pinned: Vec::new(),
        can_pin: true,
        can_start_meeting: false,
        can_share_live_location: false,
        saved: Vec::new(),
        can_change_settings: true,
        knocks: 0,
        successor: None,
        priority: matrix_core::RoomPriority::Normal,
        marked_unread: false,
    }
}

fn apply(s: &mut State, event: Event) {
    s.apply(event, &mut Tx::default());
}

fn drain(commands: &mut DetachedCommands) -> Vec<Command> {
    std::iter::from_fn(|| commands.try_next()).map(|(_, command)| command).collect()
}

/// The timelines opened (`true`) and closed since the last call, by room.
fn timelines(commands: &mut DetachedCommands) -> Vec<(bool, String)> {
    drain(commands)
        .into_iter()
        .filter_map(|command| match command {
            Command::OpenTimeline { key, .. } => Some((true, key.room_id)),
            Command::CloseTimeline { key, .. } => Some((false, key.room_id)),
            _ => None,
        })
        .collect()
}

/// Runs `f` in the room window's turn.
fn in_window<R>(s: &mut State, f: impl FnOnce(&mut State) -> R) -> R {
    s.enter_window(Some(WINDOW));
    let result = f(s);
    s.leave_window(Some(WINDOW));
    result
}

#[test]
fn opening_the_room_shown_in_a_room_window_should_move_it_there_with_its_draft() {
    let (mut s, _) = state();
    s.select_room("!one:x");
    s.composer.edit.insert("half written");
    s.open_room_window("!one:x");
    assert_eq!((s.active_room_id(), s.composer.edit.text.as_str()), (None, ""));
    assert_eq!(s.take_window_requests(), [WindowRequest::Open { key: WINDOW.into(), title: "!one:x".into() }]);
    let shown = in_window(&mut s, |s| (s.active_room_id().map(str::to_owned), s.composer.edit.text.clone()));
    assert_eq!(shown, (Some("!one:x".into()), "half written".into()));
}

#[test]
fn a_room_window_should_keep_its_timeline_open_while_the_main_window_moves_on() {
    let (mut s, mut commands) = state();
    s.open_room_window("!one:x");
    s.select_room("!two:x");
    s.show_overview();
    assert_eq!(timelines(&mut commands), [(true, "!one:x".into()), (true, "!two:x".into()), (false, "!two:x".into())]);
}

#[test]
fn opening_a_room_a_room_window_shows_should_bring_that_window_forward() {
    let (mut s, _) = state();
    s.open_room_window("!one:x");
    s.select_room("!one:x");
    assert_eq!((s.active_room_id(), s.windows.focus.as_deref()), (None, Some(WINDOW)));
}

#[test]
fn opening_a_room_window_twice_should_bring_the_first_forward() {
    let (mut s, _) = state();
    s.open_room_window("!one:x");
    s.take_window_requests();
    s.open_room_window("!one:x");
    assert_eq!((s.take_window_requests(), s.windows.focus.as_deref()), (Vec::new(), Some(WINDOW)));
}

#[test]
fn each_window_should_keep_its_own_composer() {
    let (mut s, _) = state();
    s.open_room_window("!one:x");
    s.select_room("!two:x");
    s.composer.edit.insert("in the main window");
    in_window(&mut s, |s| s.composer.edit.insert("in the room window"));
    assert_eq!(s.composer.edit.text, "in the main window");
    assert_eq!(in_window(&mut s, |s| s.composer.edit.text.clone()), "in the room window");
}

#[test]
fn a_draft_read_for_a_room_window_should_come_back_there() {
    let (mut s, mut commands) = state();
    s.open_room_window("!one:x");
    in_window(&mut s, |_| {});
    let asked = drain(&mut commands)
        .into_iter()
        .any(|c| matches!(c, Command::LoadDraft { key, .. } if key.room_id == "!one:x"));
    let draft = Some(matrix_core::Draft { body: "from last time".into(), html: None });
    let (account, key) = (AccountId::new(ACCOUNT), TimelineKey::room("!one:x"));
    apply(&mut s, Event::DraftLoaded { request: RequestId(0), account, key, draft });
    assert_eq!((asked, s.composer.edit.text.as_str()), (true, ""));
    assert_eq!(in_window(&mut s, |s| s.composer.edit.text.clone()), "from last time");
}

#[test]
fn closing_a_room_window_should_close_its_timeline_and_keep_its_draft() {
    let (mut s, mut commands) = state();
    s.select_room("!one:x");
    s.composer.edit.insert("half written");
    s.open_room_window("!one:x");
    timelines(&mut commands);
    in_window(&mut s, State::room_window_closed);
    assert_eq!(timelines(&mut commands), [(false, "!one:x".into())]);
    assert_eq!(s.windows.open.len(), 0);
    s.select_room("!one:x");
    assert_eq!(s.composer.edit.text, "half written");
}

#[test]
fn a_room_window_whose_room_was_left_should_show_none() {
    let (mut s, mut commands) = state();
    s.open_room_window("!one:x");
    rooms(&mut s, &["!two:x"]);
    timelines(&mut commands);
    assert_eq!(in_window(&mut s, |s| s.active_room_id().map(str::to_owned)), None);
    assert_eq!(timelines(&mut commands), [(false, "!one:x".into())]);
}

#[test]
fn a_dialog_opened_in_a_room_window_should_show_only_there() {
    let (mut s, _) = state();
    s.open_room_window("!one:x");
    in_window(&mut s, |s| s.ask_to_leave("!one:x"));
    assert!(s.modal.is_some() && s.modal_here().is_none());
    assert!(in_window(&mut s, |s| matches!(s.modal_here(), Some(Modal::Confirm(_)))));
}

#[test]
fn a_room_window_in_front_should_be_where_the_user_is_looking() {
    let (mut s, _) = state();
    s.open_room_window("!one:x");
    s.focus_changed(false);
    assert!(s.looking_at("!one:x") && !s.looking_at("!two:x"));
}

#[test]
fn a_room_windows_title_should_follow_its_rooms_name() {
    let (mut s, _) = state();
    s.open_room_window("!one:x");
    let list = RoomList {
        rooms: vec![RoomSummary { name: "Renamed".into(), ..room("!one:x") }],
        spaces: Vec::new(),
        invitations: Vec::new(),
    };
    apply(&mut s, Event::RoomsUpdated { account: AccountId::new(ACCOUNT), list });
    in_window(&mut s, |s| s.poll_windows(&mut Tx::default()));
    assert_eq!(s.windows.open.iter().map(|window| window.title.as_str()).collect::<Vec<_>>(), ["Renamed"]);
}

#[test]
fn the_search_shortcuts_should_do_nothing_in_a_room_window() {
    let (mut s, _) = state();
    s.open_room_window("!one:x");
    let ran = in_window(&mut s, |s| {
        [super::super::shortcuts::Shortcut::Search, super::super::shortcuts::Shortcut::FindInChat]
            .map(|shortcut| s.shortcut(shortcut))
    });
    assert_eq!(ran, [false, false]);
    assert_eq!(s.popover, None);
}
