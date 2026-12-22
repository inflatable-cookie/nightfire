//! Unicode scalar length and ECMA-262 blankness.

/// Tests the ECMA-262 `WhiteSpace` and `LineTerminator` code points used by `\s`.
#[must_use]
pub const fn is_ecma_whitespace(c: char) -> bool {
    matches!(
        c,
        '\u{0009}'..='\u{000D}' | '\u{0020}' | '\u{00A0}' | '\u{1680}'
            | '\u{2000}'..='\u{200A}' | '\u{2028}' | '\u{2029}' | '\u{202F}'
            | '\u{205F}' | '\u{3000}' | '\u{FEFF}'
    )
}

/// Tests whether a string contains a scalar outside the ECMA whitespace set.
#[must_use]
pub fn has_non_whitespace(s: &str) -> bool {
    for (index, &byte) in s.as_bytes().iter().enumerate() {
        if byte < 0x80 {
            if !matches!(byte, b'\t'..=b'\r' | b' ') {
                return true;
            }
        } else {
            return s[index..].chars().any(|c| !is_ecma_whitespace(c));
        }
    }
    false
}

/// Counts Unicode scalar values.
#[must_use]
pub fn scalar_len(s: &str) -> usize {
    if s.is_ascii() {
        s.len()
    } else {
        s.chars().count()
    }
}
