//! Hashtags: words a message marks with `#` (`#release`, `#urgent`) so they can be found again.
//! Matrix has no event for them: a hashtag is the text itself, so every client sees the same
//! words and a search for `#release` finds them. The desktop draws them as links that search
//! for them, and offers the ones it has seen while a `#` word is typed.
//!
//! A hashtag starts at `#` where a word could start (the text's start, a space, an opening
//! bracket or quote, Markdown emphasis) and runs over letters, digits, `_` and `-`, the first
//! after `#` a letter: `#1` and `#` alone are not tags. A room address (`#rust:matrix.org`) is
//! not one either.

use std::ops::Range;

/// The characters that may come right before a hashtag's `#`, besides spaces.
const OPENERS: &[char] = &['(', '[', '{', '"', '\'', '\u{201c}', '\u{2018}', '«', '*', '_', '~', '>'];

/// The byte ranges of `text`'s hashtags, `#` included, in order.
///
/// ```
/// use matrix_core::hashtags::ranges;
/// let text = "ship it #release-2, see #rust:matrix.org and issue #12";
/// let tags: Vec<&str> = ranges(text).map(|range| &text[range]).collect();
/// assert_eq!(tags, ["#release-2"]);
/// ```
pub fn ranges(text: &str) -> impl Iterator<Item = Range<usize>> + '_ {
    text.char_indices().filter(|&(_, c)| c == '#').filter_map(move |(at, _)| {
        let before = text[..at].chars().next_back();
        if before.is_some_and(|c| !c.is_whitespace() && !OPENERS.contains(&c)) {
            return None;
        }
        let rest = &text[at + 1..];
        if !rest.chars().next().is_some_and(char::is_alphabetic) {
            return None;
        }
        let len = rest.find(|c: char| !in_tag(c)).unwrap_or(rest.len());
        // A dash or underscore ending it is the sentence's, not the tag's.
        let tag = rest[..len].trim_end_matches(['-', '_']);
        let after = &rest[tag.len()..];
        // `#room:server` is a room's address.
        if after.starts_with(':') && after[1..].chars().next().is_some_and(|c| !c.is_whitespace()) {
            return None;
        }
        Some(at..at + 1 + tag.len())
    })
}

/// Whether `c` can be part of a hashtag after its first letter.
fn in_tag(c: char) -> bool {
    c.is_alphanumeric() || c == '_' || c == '-'
}

/// Whether `word` (without `#`) is a whole hashtag: what a typed `#` word may become.
pub fn is_tag(word: &str) -> bool {
    let text = format!("#{word}");
    ranges(&text).next().is_some_and(|range| range.len() == text.len())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tags(text: &str) -> Vec<&str> {
        ranges(text).map(|range| &text[range]).collect()
    }

    #[test]
    fn a_word_after_a_hash_should_be_a_tag() {
        assert_eq!(tags("#urgent fix the build"), ["#urgent"]);
    }

    #[test]
    fn a_tag_should_take_letters_from_any_language() {
        assert_eq!(tags("heute #Übergabe und #café"), ["#Übergabe", "#café"]);
    }

    #[test]
    fn a_hash_inside_a_word_or_link_should_be_no_tag() {
        assert_eq!(tags("C# and https://x.org/page#section and a#b"), Vec::<&str>::new());
    }

    #[test]
    fn a_number_should_be_no_tag() {
        assert_eq!(tags("fixed in #42"), Vec::<&str>::new());
    }

    #[test]
    fn a_room_address_should_be_no_tag() {
        assert_eq!(tags("join #rust:matrix.org"), Vec::<&str>::new());
    }

    #[test]
    fn punctuation_after_a_tag_should_stay_out_of_it() {
        assert_eq!(tags("done (#release), then #next: more, #last-."), ["#release", "#next", "#last"]);
    }

    #[test]
    fn a_tag_in_emphasis_should_count() {
        assert_eq!(tags("**#important**"), ["#important"]);
    }

    #[test]
    fn a_whole_tag_should_be_recognised() {
        assert!(is_tag("release-2"));
        assert!(!is_tag("12"));
        assert!(!is_tag("two words"));
    }
}
