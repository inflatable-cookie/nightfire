//! The small grammars: names, versions, IDs and addresses.

use nightfire_json::text::is_ecma_whitespace;

pub(crate) const MAX_TYPE_LEN: usize = 128;
pub(crate) const MAX_ID_LEN: usize = 64;
pub(crate) const MAX_MEDIA_LEN: usize = 128;

/// The text styles, in the order they are written.
pub(crate) const STYLES: [&str; 6] = [
    "strong",
    "emphasis",
    "strike",
    "code",
    "superscript",
    "subscript",
];

/// Lower-case segments joined by dots, each starting with a letter.
pub(crate) fn is_name(text: &str) -> bool {
    text.split('.').all(|segment| {
        segment.starts_with(|c: char| c.is_ascii_lowercase()) && segment.bytes().all(is_id_byte)
    })
}

/// Lower snake case.
pub(crate) fn is_field_name(text: &str) -> bool {
    text.starts_with(|c: char| c.is_ascii_lowercase())
        && text
            .bytes()
            .all(|b| matches!(b, b'a'..=b'z' | b'0'..=b'9' | b'_'))
}

/// The version that stands for every larger one. No declaration may use it, so
/// it always reads as newer.
pub(crate) const PAST_VERSIONS: u32 = u32::MAX;

/// Splits `name@version`. A version too large to declare is still a version.
pub(crate) fn parse_type(text: &str) -> Option<(&str, u32)> {
    let (name, version) = text.split_once('@')?;
    let well_formed = text.len() <= MAX_TYPE_LEN
        && is_name(name)
        && version.starts_with(|c: char| matches!(c, '1'..='9'))
        && version.bytes().all(|b| b.is_ascii_digit());
    well_formed.then(|| (name, version.parse().unwrap_or(PAST_VERSIONS)))
}

fn is_id_byte(b: u8) -> bool {
    matches!(b, b'a'..=b'z' | b'0'..=b'9' | b'_' | b'-')
}

pub(crate) fn is_id(text: &str) -> bool {
    (1..=MAX_ID_LEN).contains(&text.len())
        && text.starts_with(|c: char| c.is_ascii_lowercase() || c.is_ascii_digit())
        && text.bytes().all(is_id_byte)
}

/// A media ID stays readable in a URL and in markdown without escaping.
pub(crate) fn is_media_id(text: &str) -> bool {
    (1..=MAX_MEDIA_LEN).contains(&text.len())
        && text
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.'))
}

/// The forms an address may take.
pub(crate) enum Address<'a> {
    /// `http`, `https`, `mailto`, `tel` or `/path`.
    Outside,
    /// `media:ID`.
    Media(&'a str),
    /// `#id`.
    Internal(&'a str),
}

/// Reads an address, or `None` when it is outside the allowed forms.
pub(crate) fn parse_address(text: &str) -> Option<Address<'_>> {
    // Browsers strip control characters, so `/\t/host` would leave the site.
    if text
        .chars()
        .any(|c| c.is_control() || is_ecma_whitespace(c))
    {
        return None;
    }
    if let Some(id) = text.strip_prefix('#') {
        return is_id(id).then_some(Address::Internal(id));
    }
    if let Some(id) = text.strip_prefix("media:") {
        return is_media_id(id).then_some(Address::Media(id));
    }
    let allowed = if let Some(path) = text.strip_prefix('/') {
        // `//host` and `/\host` leave the site too.
        !path.starts_with(['/', '\\'])
    } else if let Some(host) = text
        .strip_prefix("https://")
        .or_else(|| text.strip_prefix("http://"))
    {
        !host.is_empty() && !host.starts_with(['/', '\\', '?', '#', ':', '@'])
    } else {
        text.strip_prefix("mailto:")
            .or_else(|| text.strip_prefix("tel:"))
            .is_some_and(|rest| !rest.is_empty())
    };
    allowed.then_some(Address::Outside)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn types() {
        assert_eq!(parse_type("praxis.pick@2"), Some(("praxis.pick", 2)));
        assert_eq!(parse_type("a@99999999999"), Some(("a", PAST_VERSIONS)));
        for bad in [
            "", "a", "a@", "@1", "a@0", "a@01", "a@1x", "a@+1", "A@1", ".a@1", "a.@1", "a.1b@1",
            "a@1@2", "a b@1",
        ] {
            assert_eq!(parse_type(bad), None, "{bad}");
        }
        assert!(parse_type(&format!("{}@1", "a".repeat(126))).is_some());
        assert!(parse_type(&format!("{}@1", "a".repeat(127))).is_none());
    }

    #[test]
    fn addresses() {
        for good in [
            "https://example.com",
            "http://a",
            "/safeguarding",
            "/",
            "#gap-1",
            "media:0190f3aa",
            "mailto:a@example.com",
            "tel:+441234",
        ] {
            assert!(parse_address(good).is_some(), "{good}");
        }
        for bad in [
            "",
            "example.com",
            "//evil.example",
            "/\\evil.example",
            "/\t/evil.example",
            "javascript:alert(1)",
            "JavaScript:alert(1)",
            "data:text/html,x",
            "https://",
            "https:///x",
            "https://a b",
            "mailto:",
            "media:",
            "media:a/b",
            "#",
            "#Upper",
        ] {
            assert!(parse_address(bad).is_none(), "{bad}");
        }
    }
}
