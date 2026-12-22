//! Strict JSON in, with messages an author can act on.

use nightfire_json::json::{parse_strict, JsonError, JsonErrorKind, JsonLimits};
use serde_json::Value;

use crate::{code::Refusal, limits};

const LIMITS: JsonLimits = JsonLimits {
    max_bytes: limits::DOCUMENT_BYTES,
    max_depth: limits::JSON_DEPTH,
    max_aggregate_items: None,
    max_array_items: None,
    max_object_members: None,
    max_nodes: None,
    number_mode: nightfire_json::json::NumberMode::SafeIntegerOnly,
};

pub(crate) fn parse(bytes: &[u8]) -> Result<Value, Refusal> {
    parse_strict(bytes, LIMITS).map_err(refusal)
}

/// Checks content an upgrade made against the limits stored JSON has to meet.
pub(crate) fn recheck(value: &Value) -> Result<(), Refusal> {
    nightfire_json::json::check_value(value, LIMITS).map_err(refusal)
}

fn refusal(error: JsonError) -> Refusal {
    let detail = match error.kind {
        JsonErrorKind::InvalidEscape => {
            r#"In JSON a backslash starts an escape, and this is not one. Double each backslash that belongs to the text: write "\\(" for \( and "\\frac" for \frac."#
        }
        JsonErrorKind::SyntaxInvalid => {
            r#"This is not valid JSON. Look for a missing or extra comma, quote or bracket, or a line break inside a string, which is written "\n"."#
        }
        JsonErrorKind::NumberInvalid => {
            r#"Numbers are whole, without a point or exponent, and at most 9007199254740991 either side of 0. Write decimals as a string, such as "0.5"."#
        }
        JsonErrorKind::DuplicateKey => "This name is already used in the same object. Keep one.",
        JsonErrorKind::TrailingTokens => {
            "Something follows the end of the JSON. Remove it, or put several blocks in an array."
        }
        JsonErrorKind::InvalidUtf8 => "The bytes are not UTF-8. Save the file as UTF-8.",
        JsonErrorKind::BomForbidden => {
            "The file starts with a byte-order mark. Save it as UTF-8 without one."
        }
        JsonErrorKind::ByteLimitExceeded => {
            "A document is at most 8 MiB. Split it into smaller ones."
        }
        JsonErrorKind::DepthExceeded => {
            "JSON nests at most 256 deep. Move this content further out."
        }
        JsonErrorKind::AggregateLimitExceeded
        | JsonErrorKind::ArrayLimitExceeded
        | JsonErrorKind::ObjectLimitExceeded
        | JsonErrorKind::NodeLimitExceeded => "This holds too many items. Split it up.",
    };
    Refusal::with_detail(error.kind.code().into(), error.pointer, detail)
}
