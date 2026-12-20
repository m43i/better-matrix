use matrix_core::{AccountId, DetachedCommands, EngineHandle};

use super::*;
use crate::demo::{ADA, DEMO_THREAD};
use crate::platform::Shell;
use crate::state::Settings;

/// Ada's demo, on Home's overview, with the commands it sends from here on.
fn home() -> (State, DetachedCommands) {
    let (engine, mut commands) = EngineHandle::detached();
    let mut s = State::new(engine, Shell::headless(), Settings::fixed_english());
    crate::demo::seed(&mut s);
    while commands.try_next().is_some() {}
    (s, commands)
}

fn entries(s: &State) -> Vec<Activity> {
    s.active_account().unwrap().activity.clone()
}

/// Up to when each command sent marks Ada's activity seen.
fn seen(commands: &mut DetachedCommands) -> Vec<u64> {
    std::iter::from_fn(|| commands.try_next())
        .filter_map(|(_, command)| match command {
            Command::SeeActivity { account, up_to_ms } if account == AccountId::new(ADA) => Some(up_to_ms),
            _ => None,
        })
        .collect()
}

#[test]
fn opening_an_entry_should_open_its_message_and_see_it() {
    let (mut s, mut commands) = home();
    let entry = entries(&s).into_iter().find(|entry| entry.thread.is_some()).unwrap();
    s.open_activity(&entry);
    assert_eq!(s.active_room_id(), Some(DEMO_THREAD.0));
    assert_eq!(s.active_thread(), entry.thread.as_deref());
    assert_eq!(seen(&mut commands), [entry.timestamp_ms]);
}

#[test]
fn marking_all_seen_should_reach_the_newest_entry() {
    let (mut s, mut commands) = home();
    s.see_all_activity();
    assert_eq!(seen(&mut commands), [entries(&s)[0].timestamp_ms]);
}

#[test]
fn activity_seen_already_should_not_be_marked_again() {
    let (mut s, mut commands) = home();
    let seen_before = entries(&s).into_iter().find(|entry| !entry.unseen).unwrap();
    s.open_activity(&Activity { timestamp_ms: 1, ..seen_before });
    assert_eq!(seen(&mut commands), Vec::<u64>::new());
}

#[test]
fn someone_being_ignored_should_leave_the_feed_at_once() {
    let (mut s, _commands) = home();
    let person = entries(&s)[0].person.id.clone();
    let change = matrix_core::SafetyChange::Ignore { user_id: person.clone(), ignored: true };
    s.change_safety(&AccountId::new(ADA), change, None);
    assert!(s.active_account().unwrap().shown_activity().all(|entry| entry.person.id != person));
}

#[test]
fn the_activity_page_should_belong_to_the_account_that_opened_it() {
    let (mut s, _commands) = home();
    s.open_activity_list();
    s.activity_visible(90);
    let other =
        s.accounts.iter().map(|account| account.summary.id.clone()).find(|id| *id != AccountId::new(ADA)).unwrap();
    s.switch_account(&other);
    assert_eq!(s.main_page(), None);
    s.switch_account(&AccountId::new(ADA));
    assert_eq!(s.main_page(), Some(MainPage::Activity { limit: 200 }));
}

#[test]
fn approaching_the_end_of_activity_should_load_only_one_more_batch() {
    let (mut s, mut commands) = home();
    s.open_activity_list();
    assert!(!s.activity_visible(70));
    assert!(s.activity_visible(90));
    assert!(!s.activity_visible(99));
    assert_eq!(s.main_page(), Some(MainPage::Activity { limit: 200 }));
    assert!(s.activity_visible(190));
    assert_eq!(s.main_page(), Some(MainPage::Activity { limit: 300 }));
    assert!(seen(&mut commands).is_empty());
}
