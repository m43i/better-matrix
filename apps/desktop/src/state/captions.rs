//! Captions of a previewed video: WebVTT cues, from a file sent with the video or one the user
//! picks. Rune's own text tracks belong to its player, which Linux doesn't use (ADR 0007), so
//! the app reads the cues and draws them itself on every platform.

use matrix_core::{Attachment, AttachmentKind};

/// The largest captions file read: hours of speech are a few hundred kilobytes.
pub const MAX_BYTES: u64 = 1 << 20;

/// The most characters shown at once, far more than anyone reads in a cue's time: a file can put
/// all it holds in one.
const MAX_SHOWN: usize = 1000;

/// What is said from `start` until `end`, in seconds.
#[derive(Clone, Debug, PartialEq)]
pub struct Cue {
    start: f64,
    end: f64,
    text: String,
}

/// A previewed video's captions.
#[derive(Clone, Debug, Default, PartialEq)]
pub enum Captions {
    #[default]
    None,
    On(Vec<Cue>),
    /// Turned off by the user, kept to turn on again.
    Off(Vec<Cue>),
}

impl Captions {
    /// The words to show `time` seconds in, a line per cue.
    pub fn shown(&self, time: f64) -> Option<String> {
        let Self::On(cues) = self else { return None };
        let said: Vec<&str> =
            cues.iter().filter(|cue| cue.start <= time && time < cue.end).map(|cue| cue.text.as_str()).collect();
        (!said.is_empty()).then(|| said.join("\n").chars().take(MAX_SHOWN).collect())
    }

    /// How many cues have started and ended `time` seconds in: it changes when the words do.
    pub fn step(&self, time: f64) -> u64 {
        let Self::On(cues) = self else { return 0 };
        cues.iter().map(|cue| u64::from(cue.start <= time) + u64::from(cue.end <= time)).sum()
    }

    /// Turns them off, or on again.
    pub fn toggle(&mut self) {
        *self = match std::mem::take(self) {
            Self::On(cues) => Self::Off(cues),
            Self::Off(cues) => Self::On(cues),
            Self::None => Self::None,
        };
    }
}

/// The captions sent with `video` among the `files` posted together with it: the WebVTT file of
/// the video's name (`talk.vtt` or `talk.en.vtt` for `talk.mp4`).
pub fn sent_with<'a>(video: &Attachment, files: impl Iterator<Item = &'a Attachment>) -> Option<&'a Attachment> {
    if video.kind != AttachmentKind::Video {
        return None;
    }
    let name = video.name.to_lowercase();
    let stem = name.rsplit_once('.').map_or(name.as_str(), |(stem, _)| stem);
    let mut files = files.filter(|file| file.media.is_some() && file.size.is_none_or(|size| size <= MAX_BYTES));
    files.find(|file| {
        let name = file.name.to_lowercase();
        let rest = name.strip_suffix(".vtt").and_then(|name| name.strip_prefix(stem));
        rest.is_some_and(|rest| rest.is_empty() || rest.starts_with('.'))
    })
}

/// The cues of a WebVTT file, or `None` when it isn't one, has none or is past [`MAX_BYTES`]
/// (whatever size its sender gave). A cue that can't be read is skipped.
pub fn read(bytes: &[u8]) -> Option<Vec<Cue>> {
    if bytes.len() as u64 > MAX_BYTES {
        return None;
    }
    let text = String::from_utf8_lossy(bytes).replace("\r\n", "\n").replace('\r', "\n");
    let text = text.strip_prefix('\u{feff}').unwrap_or(&text);
    let header = text.lines().next()?.strip_prefix("WEBVTT")?;
    if !header.is_empty() && !header.starts_with([' ', '\t']) {
        return None;
    }
    let cues: Vec<Cue> = text.split("\n\n").filter_map(cue).collect();
    (!cues.is_empty()).then_some(cues)
}

/// The cue a block of lines holds: its times, after a name it may have, then its words.
fn cue(block: &str) -> Option<Cue> {
    let mut lines = block.trim_matches('\n').lines();
    let (start, end) = lines.by_ref().take(2).find_map(|line| line.split_once("-->"))?;
    let (start, end) = (seconds(start.trim())?, seconds(end.split_whitespace().next()?)?);
    let text = lines.map(words).collect::<Vec<_>>().join("\n");
    let text = text.trim();
    (end > start && !text.is_empty()).then(|| Cue { start, end, text: text.to_owned() })
}

/// `[hours:]minutes:seconds.thousandths` in seconds.
fn seconds(time: &str) -> Option<f64> {
    let mut total = 0.0;
    let parts: Vec<&str> = time.split(':').collect();
    if !(2..=3).contains(&parts.len()) {
        return None;
    }
    for part in parts {
        let plain = part.bytes().all(|byte| byte.is_ascii_digit() || byte == b'.');
        total = total * 60.0 + part.parse::<f64>().ok().filter(|_| plain)?;
    }
    Some(total)
}

/// A line's words, without its tags (`<v Ada>`, `<i>`) and with its entities read.
fn words(line: &str) -> String {
    let mut words = String::with_capacity(line.len());
    let mut rest = line;
    while let Some((before, tagged)) = rest.split_once('<') {
        words.push_str(before);
        rest = tagged.split_once('>').map_or("", |(_, after)| after);
    }
    words.push_str(rest);
    for (entity, read) in [
        ("&lt;", "<"),
        ("&gt;", ">"),
        ("&quot;", "\""),
        ("&#39;", "'"),
        ("&apos;", "'"),
        ("&nbsp;", "\u{a0}"),
        ("&lrm;", "\u{200e}"),
        ("&rlm;", "\u{200f}"),
        ("&amp;", "&"),
    ] {
        words = words.replace(entity, read);
    }
    words
}

#[cfg(test)]
mod tests {
    use super::*;

    fn on(file: &str) -> Captions {
        Captions::On(read(file.as_bytes()).unwrap())
    }

    #[test]
    fn a_cue_should_show_from_its_start_until_its_end() {
        let captions = on("WEBVTT\n\n00:01.000 --> 00:02.500\nHello!\n");
        let shown = [0.9, 1.0, 2.4, 2.5].map(|time| captions.shown(time));
        assert_eq!(shown, [None, Some("Hello!".into()), Some("Hello!".into()), None]);
    }

    #[test]
    fn a_cue_past_the_first_hour_should_show_then() {
        assert_eq!(on("WEBVTT\n\n01:00:01.000 --> 01:00:02.000\nLate\n").shown(3601.5).as_deref(), Some("Late"));
    }

    #[test]
    fn cues_at_the_same_time_should_show_together() {
        let captions = on("WEBVTT\n\n00:01.000 --> 00:03.000\nOne\n\n00:02.000 --> 00:03.000\nTwo\n");
        assert_eq!(captions.shown(2.5).as_deref(), Some("One\nTwo"));
    }

    #[test]
    fn names_settings_tags_notes_and_styles_should_not_show() {
        let file = "\u{feff}WEBVTT - talk\r\nKind: captions\r\n\r\nNOTE for --> us\r\n\r\nSTYLE\r\n::cue { color: red }\r\n\r\n\
                    intro\r\n00:01.000 --> 00:02.000 align:start line:0\r\n<v Ada>Fish &amp; <i>chips</i> &lt;3\r\n";
        assert_eq!(on(file).shown(1.0).as_deref(), Some("Fish & chips <3"));
    }

    #[test]
    fn a_cue_too_long_to_read_should_be_cut_short() {
        let captions = on(&format!("WEBVTT\n\n00:01.000 --> 00:02.000\n{}\n", "é".repeat(5000)));
        assert_eq!(captions.shown(1.0).map(|text| text.chars().count()), Some(MAX_SHOWN));
    }

    #[test]
    fn escaped_quotes_should_show_as_quotes() {
        let captions = on("WEBVTT\n\n00:01.000 --> 00:02.000\n&quot;It&#39;s&quot; &amp;quot; &apos;\n");
        assert_eq!(captions.shown(1.0).as_deref(), Some("\"It's\" &quot; '"));
    }

    #[test]
    fn a_file_past_the_limit_should_not_be_read_whatever_size_it_claimed() {
        let mut file = b"WEBVTT\n\n00:01.000 --> 00:02.000\nHello\n\n".to_vec();
        file.resize(MAX_BYTES as usize, b' ');
        assert!(read(&file).is_some());
        file.push(b' ');
        assert_eq!(read(&file), None);
    }

    #[test]
    fn a_cue_that_cant_be_read_should_be_skipped() {
        let captions =
            on("WEBVTT\n\nsoon --> later\nNo\n\n00:02.000 --> 00:01.000\nNo\n\n00:01.000 --> 00:02.000\nYes\n");
        assert_eq!(captions.shown(1.0).as_deref(), Some("Yes"));
    }

    #[test]
    fn a_file_that_is_no_webvtt_should_not_be_read() {
        for file in ["", "Hello", "WEBVTTX\n\n00:01.000 --> 00:02.000\nNo", "WEBVTT\n\nNOTE nothing said"] {
            assert_eq!(read(file.as_bytes()), None, "{file:?}");
        }
    }

    #[test]
    fn the_step_should_change_when_the_words_do() {
        let captions = on("WEBVTT\n\n00:01.000 --> 00:02.000\nOne\n\n00:02.000 --> 00:03.000\nTwo\n");
        let steps = [0.5, 1.0, 1.9, 2.0, 3.0].map(|time| captions.step(time));
        assert_eq!(steps, [0, 1, 1, 3, 4]);
    }

    fn file(kind: AttachmentKind, name: &str) -> Attachment {
        Attachment {
            kind,
            name: name.into(),
            size: Some(100),
            media: Some(matrix_core::MediaRef::opaque(name)),
            thumbnail: None,
            dimensions: None,
            audio: None,
            sticker: false,
        }
    }

    #[test]
    fn captions_should_be_those_of_the_videos_name() {
        let files = ["other.vtt", "talking.vtt", "Talk.en.vtt", "talk.vtt"].map(|n| file(AttachmentKind::File, n));
        let found = |video: &str, kind| sent_with(&file(kind, video), files.iter()).map(|file| file.name.as_str());
        assert_eq!(found("talk.mp4", AttachmentKind::Video), Some("Talk.en.vtt"));
        assert_eq!(found("demo.mp4", AttachmentKind::Video), None);
        assert_eq!(found("talk.mp3", AttachmentKind::Audio), None);
    }

    #[test]
    fn captions_too_large_to_read_should_be_left_alone() {
        let captions = Attachment { size: Some(MAX_BYTES + 1), ..file(AttachmentKind::File, "talk.vtt") };
        assert_eq!(sent_with(&file(AttachmentKind::Video, "talk.mp4"), [&captions].into_iter()), None);
    }
}
