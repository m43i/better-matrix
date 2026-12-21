use std::collections::BTreeMap;

use rune::{A11yAuditOptions, A11yAuditRule, A11yIssue, Env, Key, KeyEvent, Mods, Runtime};

use super::said::{Said, everything, name, said};
use crate::demo;
use crate::state::{ComposerTarget, Popover, State, composer_field};

const FRAME: f64 = 1.0 / 60.0;
/// The first message of [`room`].
const GREETING: &str = "msg-$demo-@grace:example.org-0";

/// `scene` in a window, settled.
fn shown(scene: fn(&mut State)) -> Runtime<State> {
    let mut s = State::detached();
    scene(&mut s);
    let mut rt = Runtime::new(s, super::super::view, (1200.0, 760.0), Env::new(true, 1.0));
    rt.poll = crate::spec().poll;
    settle(&mut rt);
    rt
}

/// A room with a few messages, open.
fn room(s: &mut State) {
    demo::seed(s);
    s.select_room(demo::DEMO_THREAD.0);
}

fn settle(rt: &mut Runtime<State>) {
    for _ in 0..30 {
        rt.frame(FRAME);
    }
}

fn press_key(rt: &mut Runtime<State>, key: Key) {
    rt.key(KeyEvent { key, mods: Mods::default() });
    settle(rt);
}

fn focus(rt: &mut Runtime<State>, key: &str) {
    let key = key.to_owned();
    rt.update(move |_, tx| tx.focus(key, true));
    settle(rt);
}

fn focused(rt: &Runtime<State>) -> String {
    rt.elements().into_iter().find(|element| element.focused).and_then(|element| element.key).unwrap_or_default()
}

/// What every scene has wrong, once each with a scene that has it.
fn problems(check: impl Fn(&Runtime<State>) -> Vec<String>) -> String {
    let mut found = BTreeMap::new();
    for (name, scene) in crate::spec().scenes {
        // The same screens in another language.
        if crate::LANGUAGE_SCENES.contains(name) {
            continue;
        }
        for problem in check(&shown(*scene)) {
            found.entry(problem).or_insert(*name);
        }
    }
    found.into_iter().map(|(problem, scene)| format!("{problem} [{scene}]\n")).collect()
}

/// Findings that are right as they are.
fn accepted(issue: &A11yIssue) -> bool {
    let key = issue.key.as_deref().unwrap_or_default();
    match issue.rule {
        // Text takes presses to select it, and the lines between panes are as thin as they look:
        // the arrow keys resize them too. Neither is a target to hit (WCAG 2.5.8's exceptions).
        A11yAuditRule::SmallTarget => {
            ["label", "presentation", "splitter"].contains(&issue.role.as_str())
                || ["call-divider", "preview-seek"].contains(&key)
        }
        // A task list's boxes in a message, which Rune draws and nobody can tick.
        A11yAuditRule::FocusRoleMismatch => issue.role == "check-box" && key == "control",
        _ => false,
    }
}

#[test]
fn every_scene_should_pass_the_accessibility_audit() {
    let options = A11yAuditOptions::all();
    let found = problems(|rt| {
        rt.a11y_audit_with(&options)
            .into_iter()
            .filter(|issue| !accepted(issue))
            // What is being dragged fades until it is dropped.
            .filter(|issue| issue.rule != A11yAuditRule::LowTextContrast || rt.state.dragging.is_none())
            .map(|issue| format!("{:?} {} {:?}: {}", issue.rule, issue.role, issue.key, issue.detail))
            .collect()
    });
    assert!(found.is_empty(), "\n{found}");
}

/// Whether the keyboard has another way to what pressing `said` does.
fn has_a_key(said: &Said) -> bool {
    // Suggestions, which the field over them picks from with the arrow keys.
    ["suggestion-", "thread-suggestion-", "search-limit-"].iter().any(|start| said.key.starts_with(start))
}

#[test]
fn everything_that_takes_a_press_should_be_within_reach_of_the_keyboard() {
    const CONTROLS: [&str; 8] =
        ["button", "link", "check-box", "switch", "radio-button", "tab", "menu-item", "list-box-option"];
    let found = problems(|rt| {
        everything(rt)
            .into_iter()
            .filter(|said| CONTROLS.contains(&said.role.as_str()) && said.pressable && !said.focusable)
            .filter(|said| !has_a_key(said))
            .map(|said| format!("{} {} {:?}", said.role, said.key, said.name))
            .collect()
    });
    assert!(found.is_empty(), "\n{found}");
}

#[test]
fn a_message_should_say_who_said_what_and_when_and_offer_its_actions() {
    let rt = shown(room);
    let message = said(&rt, GREETING).expect("the message");
    assert_eq!(message.name, "Grace Hopper, 10:12: Morning all! The staging homeserver is back up.");
    assert_eq!(message.actions, ["Show menu", "Add reaction", "Reply", "Reply in thread"]);
}

#[test]
fn a_room_should_say_what_is_new_in_it() {
    let rt = shown(room);
    let room = said(&rt, "room-!dm-grace:example.org").expect("the chat with Grace");
    assert_eq!(room.name, "Grace Hopper");
    assert!(room.description.starts_with("Unread, 2 mentions, Online"), "{}", room.description);
}

#[test]
fn the_window_should_have_a_landmark_for_each_of_its_parts() {
    let rt = shown(room);
    let named = |role: &str| -> Vec<_> {
        everything(&rt).into_iter().filter(|said| said.role == role).map(|said| said.name).collect()
    };
    assert_eq!(named("navigation"), ["Spaces and account", "Chats"]);
    assert_eq!((named("banner").len(), named("search").len(), named("main").len()), (1, 1, 1));
}

#[test]
fn the_chats_should_be_one_stop_for_tab_and_the_arrow_keys_should_go_through_them() {
    let mut rt = shown(room);
    focus(&mut rt, "room-!dm-grace:example.org");
    press_key(&mut rt, Key::Down);
    assert_eq!(focused(&rt), "room-!dm-kai:example.org");
    press_key(&mut rt, Key::Tab);
    assert!(!focused(&rt).starts_with("room-!"), "{}", focused(&rt));
}

#[test]
fn the_arrow_keys_should_go_from_message_to_message_and_escape_back_to_writing() {
    let mut rt = shown(room);
    focus(&mut rt, GREETING);
    press_key(&mut rt, Key::Down);
    assert_eq!(focused(&rt), "msg-$demo-@grace:example.org-1");
    press_key(&mut rt, Key::Escape);
    assert_eq!(focused(&rt), composer_field(ComposerTarget::Room));
}

#[test]
fn right_should_step_into_a_message_and_left_back_out() {
    let mut rt = shown(room);
    focus(&mut rt, GREETING);
    press_key(&mut rt, Key::Right);
    assert_eq!(focused(&rt), format!("{GREETING}-sender-name"));
    press_key(&mut rt, Key::Left);
    assert_eq!(focused(&rt), GREETING);
}

#[test]
fn the_menu_key_should_open_the_menu_of_what_has_focus() {
    let mut rt = shown(room);
    focus(&mut rt, GREETING);
    press_key(&mut rt, Key::ContextMenu);
    assert!(matches!(rt.state.popover, Some(Popover::MessageMenu { .. })), "{:?}", rt.state.popover);
    rt.state.popover = None;
    settle(&mut rt);
    focus(&mut rt, "room-!dm-grace:example.org");
    rt.key(KeyEvent { key: Key::Function(10), mods: Mods { shift: true, ..Mods::default() } });
    settle(&mut rt);
    assert!(matches!(rt.state.popover, Some(Popover::RoomMenu { .. })), "{:?}", rt.state.popover);
}

#[test]
fn a_message_menu_should_start_on_its_first_action_and_give_focus_back() {
    let mut rt = shown(room);
    focus(&mut rt, GREETING);
    press_key(&mut rt, Key::ContextMenu);
    assert!(said(&rt, &focused(&rt)).is_some_and(|said| said.role.starts_with("menu-item")), "{}", focused(&rt));
    press_key(&mut rt, Key::Escape);
    assert_eq!(focused(&rt), GREETING);
}

#[test]
fn the_composers_tools_should_be_one_stop_for_tab() {
    let mut rt = shown(room);
    focus(&mut rt, composer_field(ComposerTarget::Room));
    press_key(&mut rt, Key::Tab);
    assert_eq!(focused(&rt), "attach");
    press_key(&mut rt, Key::Right);
    assert_eq!(focused(&rt), "emoji");
    press_key(&mut rt, Key::Tab);
    assert_eq!(focused(&rt), "send");
}

#[test]
fn the_composer_should_say_which_message_it_answers() {
    let mut rt = shown(room);
    let account = rt.state.active_account().expect("Ada");
    let message = account.last_message(demo::DEMO_THREAD.0).expect("a message").clone();
    let answered = format!("Replying to {}", message.sender_name);
    rt.update(move |s, tx| s.start_reply(ComposerTarget::Room, &message, tx));
    settle(&mut rt);
    let composer = said(&rt, composer_field(ComposerTarget::Room)).expect("the composer");
    assert_eq!(composer.description, answered);
}

#[test]
fn the_initials_on_a_picture_should_not_be_read_out() {
    let rt = shown(room);
    assert_eq!(name(&rt, "scope-!rust:example.org"), "Rust Meetup");
}
