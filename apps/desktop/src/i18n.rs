//! Translations. The catalogs are `i18n/app/<locale>.json`, compiled in by `build.rs`; English is
//! the source and fallback. Look messages up with [`t!`] and fill placeholders with [`tf!`]; a key
//! missing from the English catalog fails the build.

use rune_i18n::I18n;

include!(concat!(env!("OUT_DIR"), "/i18n.rs"));

/// The app's translator. Its locale is process-wide: [`Language::apply`] switches every later
/// lookup.
pub static I18N: I18n = I18n::new(&CATALOG);

/// The message for a key, in the current language.
macro_rules! t {
    ($key:literal) => {
        $crate::i18n::I18N.text(const { ::rune_i18n::Key::named($crate::i18n::KEYS, $key) })
    };
}

/// The message for a key with its `{{name}}` placeholders filled: `tf!("key", name = value)`.
macro_rules! tf {
    ($key:literal, $($name:ident = $value:expr),+ $(,)?) => {
        $crate::i18n::I18N.format(
            const { ::rune_i18n::Key::named($crate::i18n::KEYS, $key) },
            &[$((stringify!($name), &$value as &dyn ::std::fmt::Display)),+],
        )
    };
}

/// The plural form for `count` in the current language, with `{{count}}` filled in:
/// `tp!("overview.rooms", n)` for `overview.rooms.one` / `overview.rooms.other`.
macro_rules! tp {
    ($key:literal, $count:expr) => {
        $crate::i18n::I18N.plural_format(
            const { ::rune_i18n::PluralKey::named($crate::i18n::PLURALS, $key) },
            $count as u64,
            &[],
        )
    };
}

pub(crate) use {t, tf, tp};

/// The language the user chose: the system's, or one of the catalog's locales by ID.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Language {
    #[default]
    System,
    Locale(&'static str),
}

impl Language {
    /// Every choice the settings offer: the system's, then each catalog locale.
    pub fn all() -> impl Iterator<Item = Language> {
        std::iter::once(Language::System).chain(I18N.locales().iter().map(|locale| Language::Locale(locale.id())))
    }

    /// Reads a stored choice; unknown IDs mean the system's language.
    pub fn from_id(id: &str) -> Self {
        I18N.find_locale(id).map_or(Language::System, |index| Language::Locale(I18N.locales()[index].id()))
    }

    /// How the choice is stored.
    pub fn id(self) -> &'static str {
        match self {
            Language::System => "system",
            Language::Locale(id) => id,
        }
    }

    /// The locale index this choice resolves to on this machine.
    pub fn resolve(self) -> usize {
        match self {
            Language::System => I18N.negotiate(rune_i18n::system_languages().iter().map(String::as_str)),
            Language::Locale(id) => I18N.find_locale(id).unwrap_or(0),
        }
    }

    /// Switches the app to this language, and what Rune names itself with it: the text fields'
    /// menus, the caption buttons, what a screen reader hears of its own controls.
    pub fn apply(self) {
        let locale = self.resolve();
        I18N.set_locale(locale);
        rune::labels::set_locale(I18N.locales()[locale].id());
        rune::set_labels(rune_label);
    }

    /// The name shown in the language picker, in that language itself ("Deutsch", "Français").
    pub fn label(self) -> String {
        match self {
            Language::System => tf!("settings.language_system", language = I18N.locales()[self.resolve()].label()),
            Language::Locale(id) => {
                I18N.find_locale(id).map_or_else(|| id.to_owned(), |index| I18N.locales()[index].label().to_owned())
            }
        }
    }
}

/// Rune's own words in the app's language. None leaves the English one: for what this app never
/// shows (code folding, tables, tab strips), and what is a name already.
fn rune_label(label: rune::Label<'_>) -> Option<String> {
    use rune::Label;
    Some(
        match label {
            Label::Cut => t!("rune.cut"),
            Label::Copy => t!("rune.copy"),
            Label::Paste => t!("rune.paste"),
            Label::SelectAll => t!("rune.select_all"),
            Label::Undo => t!("rune.undo"),
            Label::Redo => t!("rune.redo"),
            Label::LearnSpelling => t!("rune.learn_spelling"),
            Label::NoGuesses => t!("rune.no_guesses"),
            Label::Spellcheck => t!("rune.spellcheck"),
            Label::SpellcheckLanguages => t!("rune.spellcheck_languages"),
            Label::Menu("Edit") => t!("rune.menu_edit"),
            Label::Menu("Window") => t!("rune.menu_window"),
            Label::Minimize => t!("rune.minimize"),
            Label::Maximize => t!("rune.maximize"),
            Label::Restore => t!("rune.restore"),
            Label::Zoom => t!("rune.zoom"),
            Label::Close => t!("common.close"),
            Label::Cancel => t!("common.cancel"),
            Label::BringAllToFront => t!("rune.bring_all_to_front"),
            Label::StartDictation => t!("rune.start_dictation"),
            Label::EmojiAndSymbols => t!("rune.emoji_and_symbols"),
            Label::SpellingAndGrammar => t!("rune.spelling_and_grammar"),
            Label::CheckSpellingWhileTyping => t!("rune.check_spelling_while_typing"),
            Label::Substitutions => t!("rune.substitutions"),
            Label::SmartQuotes => t!("rune.smart_quotes"),
            Label::SmartDashes => t!("rune.smart_dashes"),
            Label::TextReplacement => t!("rune.text_replacement"),
            Label::About(app) => return Some(tf!("rune.about", app = app)),
            Label::Services => t!("rune.services"),
            Label::Hide(app) => return Some(tf!("rune.hide", app = app)),
            Label::HideOthers => t!("rune.hide_others"),
            Label::ShowAll => t!("rune.show_all"),
            Label::Quit(app) => return Some(tf!("rune.quit", app = app)),
            Label::OpenLink => t!("rune.open_link"),
            Label::CopyLink => t!("rune.copy_link"),
            Label::SaveImageAs => t!("rune.save_image_as"),
            Label::CopyImage => t!("rune.copy_image"),
            Label::CopyImageAddress => t!("rune.copy_image_address"),
            Label::Clear => t!("rune.clear"),
            Label::Loading => t!("rune.loading"),
            Label::ZoomIn => t!("rune.zoom_in"),
            Label::ZoomOut => t!("rune.zoom_out"),
            Label::ZoomToFit => t!("rune.zoom_to_fit"),
            Label::ContextMenu => t!("rune.context_menu"),
            Label::MoveUp => t!("rune.move_up"),
            Label::MoveDown => t!("rune.move_down"),
            Label::TextInput => t!("rune.text_input"),
            Label::PasswordInput => t!("rune.password_input"),
            Label::Key(key) => key_name(key)?,
            _ => return None,
        }
        .to_owned(),
    )
}

/// A key as keyboards of the app's language print it; None as in English.
fn key_name(key: &str) -> Option<&'static str> {
    Some(match key {
        "Ctrl" => t!("rune.key_ctrl"),
        "Shift" => t!("rune.key_shift"),
        "Enter" => t!("rune.key_enter"),
        "Esc" => t!("rune.key_esc"),
        "Space" => t!("rune.key_space"),
        "Delete" => t!("rune.key_delete"),
        "Backspace" => t!("rune.key_backspace"),
        "Page Up" => t!("rune.key_page_up"),
        "Page Down" => t!("rune.key_page_down"),
        "Home" => t!("rune.key_home"),
        "End" => t!("rune.key_end"),
        _ => return None,
    })
}

/// The system's region (ISO 3166, e.g. `DE`), from its first language tag that names one: where
/// a phone number without a country code is dialled from.
pub fn system_region() -> Option<String> {
    rune_i18n::system_languages().iter().find_map(|tag| region_of(tag))
}

/// The region subtag of a language tag (`de-DE`, `fr_CA.UTF-8`, `zh-Hant-TW`), upper-cased.
fn region_of(tag: &str) -> Option<String> {
    tag.split(['-', '_', '.'])
        .skip(1)
        .find(|part| part.len() == 2 && part.chars().all(|c| c.is_ascii_alphabetic()))
        .map(str::to_ascii_uppercase)
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::*;

    #[test]
    fn a_language_tag_should_yield_its_region() {
        assert_eq!(region_of("de-DE").as_deref(), Some("DE"));
        assert_eq!(region_of("fr_ca.UTF-8").as_deref(), Some("CA"));
        assert_eq!(region_of("zh-Hant-TW").as_deref(), Some("TW"));
    }

    #[test]
    fn a_language_tag_without_a_region_should_yield_none() {
        assert_eq!(region_of("en"), None);
    }

    fn keys(json: &str) -> BTreeSet<String> {
        let map: serde_json::Map<String, serde_json::Value> = serde_json::from_str(json).unwrap();
        map.into_iter().map(|(key, _)| key).collect()
    }

    const EN: &str = include_str!("../i18n/app/en.json");

    #[test]
    fn german_should_translate_every_english_key() {
        assert_eq!(keys(include_str!("../i18n/app/de.json")), keys(EN));
    }

    #[test]
    fn french_should_translate_every_english_key() {
        assert_eq!(keys(include_str!("../i18n/app/fr.json")), keys(EN));
    }

    #[test]
    fn english_german_and_french_should_be_offered() {
        let ids: Vec<_> = I18N.locales().iter().map(|l| l.id()).collect();
        assert_eq!(ids, ["en", "de", "fr"]);
    }

    #[test]
    fn runes_own_words_should_be_the_apps() {
        assert_eq!(rune_label(rune::Label::SelectAll).as_deref(), Some("Select All"));
        assert_eq!(rune_label(rune::Label::Quit("Better Matrix")).as_deref(), Some("Quit Better Matrix"));
    }

    #[test]
    fn a_stored_language_should_read_back() {
        assert_eq!(Language::from_id("de"), Language::Locale("de"));
    }

    #[test]
    fn an_unknown_stored_language_should_mean_the_system_language() {
        assert_eq!(Language::from_id("xx"), Language::System);
    }

    #[test]
    fn plurals_should_pick_the_form_for_the_count() {
        let rooms = const { rune_i18n::PluralKey::named(PLURALS, "overview.rooms") };
        assert_eq!(I18N.plural_form(rooms, rune_i18n::PluralCategory::One), "{{count}} room");
    }

    #[test]
    fn messages_should_come_from_the_requested_locale() {
        let key = const { rune_i18n::Key::named(KEYS, "settings.title") };
        let de = I18N.find_locale("de").unwrap();
        assert_eq!(I18N.text_in(de, key), "Einstellungen");
    }
}
