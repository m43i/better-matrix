//! Which messages are emoji only: one to four emoji and nothing else. The timeline draws them
//! large (ADR 0006). The phones read them the same way (`apps/mobile/src/state/emojiOnly.ts`);
//! `emoji_only.json` holds the cases both must agree on.

use std::sync::LazyLock;

use regex::Regex;
use rune::{Block, Mark};

use super::RichText;

/// One to four emoji with any whitespace around them. An emoji is a flag (two letters), a
/// keycap, or a pictograph that shows as one (by itself, or asked to by U+FE0F or a skin tone),
/// with the pictographs joined to it and a flag's tags.
static EMOJI_ONLY: LazyLock<Option<Regex>> = LazyLock::new(|| {
    Regex::new(
        r"(?x)^(?:\s*(?:
            \p{RI}{2}
            | [0-9\#*]\x{FE0F}?\x{20E3}
            | (?:
                \p{Emoji_Modifier_Base}\p{Emoji_Modifier}
                | [\p{Emoji_Presentation}--\p{RI}]\x{FE0F}?
                | \p{Extended_Pictographic}\x{FE0F}
              )
              [\x{E0020}-\x{E007F}]*
              (?:\x{200D}\p{Extended_Pictographic}(?:\p{Emoji_Modifier}|\x{FE0F})?)*
        )){1,4}\s*$",
    )
    .ok()
});

/// Whether a text message is emoji only: its `plain` words or, when formatted, what `rich`
/// shows. A custom emoji counts as one; formatting of any kind makes it words.
pub(super) fn emoji_only(plain: &str, rich: Option<&RichText>) -> bool {
    let Some(rich) = rich else { return only_emoji(plain) };
    if rich.edit.paragraphs().iter().any(|paragraph| paragraph.block != Block::Paragraph) {
        return false;
    }
    let mut words = String::new();
    let mut at = 0;
    for mark in rich.edit.marks() {
        match &mark.mark {
            Mark::Pill(id) if id.starts_with("emote:") && mark.start >= at => {
                words.push_str(&rich.edit.text[at..mark.start]);
                words.push_str(STAND_IN);
                at = mark.end;
            }
            _ => return false,
        }
    }
    words.push_str(&rich.edit.text[at..]);
    only_emoji(&words)
}

/// What a custom emoji counts as.
const STAND_IN: &str = "🙂";

fn only_emoji(text: &str) -> bool {
    EMOJI_ONLY.as_ref().is_some_and(|emoji| emoji.is_match(text))
}

#[cfg(test)]
mod tests {
    use super::super::rich_body;
    use super::*;

    fn formatted(html: &str) -> bool {
        emoji_only("", rich_body("", Some(html)).as_ref())
    }

    #[test]
    fn plain_texts_should_read_as_the_shared_cases_say() {
        let cases: Vec<serde_json::Value> = serde_json::from_str(include_str!("emoji_only.json")).expect("cases");
        for case in cases {
            let text = case["text"].as_str().expect("a text");
            assert_eq!(Some(emoji_only(text, rich_body(text, None).as_ref())), case["only"].as_bool(), "{case}");
        }
    }

    #[test]
    fn custom_emoji_should_count_beside_unicode_ones() {
        let party = r#"<img data-mx-emoticon src="mxc://x/party" alt=":party:">"#;
        assert!(formatted(&format!("<p>{party} 🎉{party}{party}</p>")));
        assert!(!formatted(&format!("{party}{party}🎉{party}{party}")));
        assert!(!formatted(&format!("{party} time")));
    }

    #[test]
    fn formatted_emoji_should_be_words() {
        for html in ["<b>👍</b>", "<h1>👍</h1>", "<ul><li>👍</li></ul>", "<span data-mx-spoiler>👍</span>"] {
            assert!(!formatted(html), "{html}");
        }
    }
}
