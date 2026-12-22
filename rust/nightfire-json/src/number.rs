//! Strict safe-integer reads of admitted JSON values.

use serde_json::Value;

/// Largest integer exactly interoperable in the safe-integer range.
pub const SAFE_INT_MAX: i64 = 9_007_199_254_740_991;
/// Smallest integer exactly interoperable in the safe-integer range.
pub const SAFE_INT_MIN: i64 = -SAFE_INT_MAX;

/// Reads a signed safe integer, rejecting float-formatted numbers.
#[must_use]
pub fn as_safe_i64(value: &Value) -> Option<i64> {
    value
        .as_i64()
        .filter(|n| (SAFE_INT_MIN..=SAFE_INT_MAX).contains(n))
}

/// Reads an unsigned safe integer, rejecting float-formatted numbers.
#[must_use]
pub fn as_safe_u64(value: &Value) -> Option<u64> {
    u64::try_from(as_safe_i64(value)?).ok()
}
