//! The app's keyboard shortcuts: one table of what each does and the keys bound to it, read by
//! Rune's keymap (`App::keymap`), the view's action handlers and any hint that shows a key.

use rune::{ActionScope, KeyBinding, KeyContext, KeySequence, Keymap};

use super::{ExitPrompt, Screen, State};

/// A window-wide command the keymap binds to keys. Its handler sits on the view's root, so it
/// runs wherever focus is, a text field included, including over a modal for Quit.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shortcut {
    /// Opens the top bar's search.
    Search,
    /// Opens the search limited to the open chat.
    FindInChat,
    /// Asks before quitting the entire app, even when closing would leave it in the tray.
    Quit,
}

impl Shortcut {
    pub const ALL: [Shortcut; 3] = [Shortcut::Search, Shortcut::FindInChat, Shortcut::Quit];

    /// The command ID the keymap and the view's handlers share.
    pub fn id(self) -> &'static str {
        match self {
            Shortcut::Search => "app.search",
            Shortcut::FindInChat => "chat.find",
            Shortcut::Quit => "app.quit",
        }
    }

    /// Its keys, as Rune's keymap reads them (`mod` is Command on macOS, Ctrl elsewhere; a
    /// comma separates alternatives).
    pub fn keys(self) -> &'static str {
        match self {
            Shortcut::Search => "mod+k",
            Shortcut::FindInChat => "mod+f",
            Shortcut::Quit => "mod+q",
        }
    }

    /// The keys as the platform writes them (`Ctrl+K`, `⌘K`), for a hint beside what it opens.
    pub fn label(self) -> String {
        keymap().shortcut_label(self.id(), &KeyContext::default()).unwrap_or_default()
    }
}

/// Every shortcut with its keys.
pub fn keymap() -> Keymap {
    Shortcut::ALL.into_iter().fold(Keymap::new(), |keymap, shortcut| match shortcut {
        // Quit must reach the root even when a dialog or preview holds focus.
        Shortcut::Quit => keymap.with_binding(
            KeyBinding::new(KeySequence::new(shortcut.keys()), shortcut.id()).scope(ActionScope::WindowFallback),
        ),
        _ => keymap.bind_alternatives(shortcut.keys(), shortcut.id()),
    })
}

impl State {
    /// Runs `shortcut` if it applies now; false lets its keys go on to the focused element.
    pub fn shortcut(&mut self, shortcut: Shortcut) -> bool {
        match shortcut {
            Shortcut::Quit => {
                self.close_popover();
                self.exit_prompt = Some(ExitPrompt::Quit);
            }
            _ if self.modal.is_some() || self.preview.is_some() || self.exit_prompt.is_some() => return false,
            // Only the main window has search, and only after sign-in.
            _ if self.in_room_window() || self.screen() != Screen::Chat || self.nav.account.is_none() => return false,
            Shortcut::Search => self.open_search(),
            Shortcut::FindInChat => self.search_in_chat(),
        }
        true
    }
}

#[cfg(test)]
mod tests;
