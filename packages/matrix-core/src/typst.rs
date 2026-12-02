//! The source carried by a Typst image on the wire.

use serde_json::{Map, Value};

pub(crate) const SOURCE: &str = "chat.bettermatrix.typst_source";

/// Check the JSON size as sent, including escapes. Leave room in the 64 KiB Matrix
/// event limit for encryption, the image metadata and the event envelope.
pub fn source_fits(source: &str) -> bool {
    const LIMIT: usize = 32 * 1024;
    source.len() <= LIMIT && serde_json::to_string(source).is_ok_and(|json| json.len() <= LIMIT)
}

pub(crate) fn source(content: &Value) -> Option<&str> {
    if content["msgtype"] != "m.image" {
        return None;
    }
    content[SOURCE].as_str().filter(|source| !source.trim().is_empty())
}

pub(crate) fn extra_content(message: &crate::Outgoing) -> Result<Option<Map<String, Value>>, crate::Error> {
    let crate::Outgoing::Typst { source, upload } = message else { return Ok(None) };
    if source.trim().is_empty() || !source_fits(source) || upload.mime() != mime_guess::mime::IMAGE_PNG {
        return Err(crate::Error::MessageUnavailable);
    }
    Ok(Some(Map::from_iter([(SOURCE.to_owned(), source.clone().into())])))
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_typst_source_limit_should_count_json_escaping() {
        assert!(super::source_fits(&"#".repeat(20_000)));
        assert!(!super::source_fits(&"\\".repeat(20_000)));
    }
}
