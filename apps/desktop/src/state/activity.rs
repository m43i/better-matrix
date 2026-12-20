//! Home's Activity card and list: what concerns the user across the active account's rooms
//! ([`matrix_core::Activity`]), opening an entry and marking them seen.

use matrix_core::{Activity, Command, TimelineKey};

use super::{MainPage, Purpose, State};

const BATCH: usize = 100;
/// About one window of rows ahead of the user.
const PREFETCH: usize = 12;

impl State {
    pub fn open_activity_list(&mut self) {
        self.show_main_page(MainPage::Activity { limit: BATCH });
    }

    /// Extend the list before the last loaded row comes into view. Scrolling within the
    /// loaded rows needs no new view, and loading more leaves the scroll position alone.
    pub fn activity_visible(&mut self, end: usize) -> bool {
        let Some(account) = &self.nav.account else { return false };
        let Some(MainPage::Activity { limit }) = self.nav.pages.get_mut(account) else { return false };
        if end + PREFETCH < *limit {
            return false;
        }
        *limit += BATCH;
        true
    }

    /// Opens the message an entry is about. The user saw that entry and the older ones.
    pub fn open_activity(&mut self, entry: &Activity) {
        self.see_activity(entry.timestamp_ms);
        let key = TimelineKey { room_id: entry.room_id.clone(), thread: entry.thread.clone() };
        self.open_message(&key, &entry.message_id);
    }

    /// Marks the active account's entries seen, on every session.
    pub fn see_all_activity(&mut self) {
        let newest =
            self.active_account().and_then(|account| account.shown_activity().next()).map(|entry| entry.timestamp_ms);
        if let Some(newest) = newest {
            self.see_activity(newest);
        }
    }

    fn see_activity(&mut self, up_to_ms: u64) {
        let Some(account) = self.active_account() else { return };
        if account.shown_activity().any(|entry| entry.unseen && entry.timestamp_ms <= up_to_ms) {
            let account = account.summary.id.clone();
            self.dispatch(Command::SeeActivity { account, up_to_ms }, Purpose::Activity);
        }
    }
}

#[cfg(test)]
mod tests;
