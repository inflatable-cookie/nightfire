//! RFC 8785 canonical JSON and exact-byte SHA-256 identities.

use std::{fmt, str::FromStr};

use serde::Serialize;
use serde_json::Value;
use sha2::{Digest as _, Sha256};

use crate::refusal::{pointer_push, JsonCode, Refusal, RefusalCode};

/// A failed canonicalization, digest read or digest verification.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CanonicalError {
    /// Stable wire code.
    pub code: JsonCode,
    /// RFC 6901 pointer to the value or digest.
    pub pointer: String,
}

impl fmt::Display for CanonicalError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} at {:?}", self.code.as_str(), self.pointer)
    }
}

impl std::error::Error for CanonicalError {}

impl<C: From<JsonCode>> From<CanonicalError> for Refusal<C> {
    fn from(error: CanonicalError) -> Self {
        Self::single(error.code.into(), error.pointer)
    }
}

/// A SHA-256 digest with the canonical `sha256:` wire prefix.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize)]
#[serde(transparent)]
pub struct Sha256Digest(String);

impl Sha256Digest {
    /// Admits a lowercase, prefixed digest at the supplied pointer.
    ///
    /// # Errors
    ///
    /// Returns `InvalidFormat` if the input is outside the canonical grammar.
    pub fn parse(text: &str, pointer: &str) -> Result<Self, CanonicalError> {
        if is_sha256_digest(text) {
            Ok(Self(text.to_owned()))
        } else {
            Err(CanonicalError {
                code: JsonCode::InvalidFormat,
                pointer: pointer.to_owned(),
            })
        }
    }

    /// Returns the canonical wire text.
    #[must_use]
    pub fn as_str(&self) -> &str {
        &self.0
    }

    /// Returns the 64-character lowercase hexadecimal digest without the `sha256:` prefix.
    #[must_use]
    pub fn bare_hex(&self) -> &str {
        self.0.strip_prefix("sha256:").unwrap_or(&self.0)
    }

    /// Decodes the 32 digest bytes from the validated `sha256:<hex>` text.
    ///
    /// # Errors
    ///
    /// Returns `InvalidFormat` if the digest cannot be decoded.
    pub fn to_bytes(&self) -> Result<[u8; 32], CanonicalError> {
        let mut out = [0u8; 32];
        let hex_str = self
            .0
            .strip_prefix("sha256:")
            .ok_or_else(|| CanonicalError {
                code: JsonCode::InvalidFormat,
                pointer: String::new(),
            })?;
        hex::decode_to_slice(hex_str, &mut out).map_err(|_| CanonicalError {
            code: JsonCode::InvalidFormat,
            pointer: String::new(),
        })?;
        Ok(out)
    }

    /// Checks that this claimed digest matches the exact bytes.
    ///
    /// # Errors
    ///
    /// Returns `DigestMismatch` at the supplied pointer when the bytes disagree.
    pub fn verify(&self, bytes: &[u8], pointer: &str) -> Result<(), CanonicalError> {
        if *self == sha256_prefixed(bytes) {
            Ok(())
        } else {
            Err(CanonicalError {
                code: JsonCode::DigestMismatch,
                pointer: pointer.to_owned(),
            })
        }
    }
}

impl FromStr for Sha256Digest {
    type Err = CanonicalError;

    fn from_str(text: &str) -> Result<Self, Self::Err> {
        Self::parse(text, "")
    }
}

impl fmt::Display for Sha256Digest {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// Parses a canonical `sha256:<64-hex>` string into raw 32-byte digest form.
///
/// # Errors
///
/// Returns `InvalidFormat` at `pointer` when `text` is outside the canonical grammar.
pub fn parse_sha256_bytes(text: &str, pointer: &str) -> Result<[u8; 32], CanonicalError> {
    Sha256Digest::parse(text, pointer)?
        .to_bytes()
        .map_err(|_| CanonicalError {
            code: JsonCode::InvalidFormat,
            pointer: pointer.to_owned(),
        })
}

/// Checks that `values` stay within canonical-byte and aggregate-array-item budgets.
///
/// # Errors
///
/// Returns `ByteLimitExceeded` when canonical byte size exceeds `max_bytes`,
/// `AggregateLimitExceeded` when total array items exceed `max_array_items`,
/// or `NotCanonicalizable` if JCS serialization fails.
pub fn check_canonical_parts_budget<'a>(
    values: impl IntoIterator<Item = &'a Value>,
    initial_bytes: usize,
    initial_array_items: usize,
    max_bytes: usize,
    max_array_items: usize,
) -> Result<(), CanonicalError> {
    fn count_array_items(value: &Value, count: &mut usize, max: usize) -> bool {
        match value {
            Value::Array(items) => match count.checked_add(items.len()) {
                Some(next) if next <= max => {
                    *count = next;
                    items.iter().all(|item| count_array_items(item, count, max))
                }
                _ => false,
            },
            Value::Object(object) => object
                .values()
                .all(|item| count_array_items(item, count, max)),
            _ => true,
        }
    }

    let mut bytes = initial_bytes;
    let mut items = initial_array_items;
    if bytes > max_bytes {
        return Err(CanonicalError {
            code: JsonCode::ByteLimitExceeded,
            pointer: String::new(),
        });
    }
    if items > max_array_items {
        return Err(CanonicalError {
            code: JsonCode::AggregateLimitExceeded,
            pointer: String::new(),
        });
    }
    for value in values {
        if !count_array_items(value, &mut items, max_array_items) {
            return Err(CanonicalError {
                code: JsonCode::AggregateLimitExceeded,
                pointer: String::new(),
            });
        }
        let len = canonical_bytes(value)?.len();
        bytes = bytes
            .checked_add(len)
            .filter(|&total| total <= max_bytes)
            .ok_or_else(|| CanonicalError {
                code: JsonCode::ByteLimitExceeded,
                pointer: String::new(),
            })?;
    }
    Ok(())
}

/// Tests the canonical SHA-256 text format.
#[must_use]
pub fn is_sha256_digest(text: &str) -> bool {
    text.strip_prefix("sha256:").is_some_and(|hex| {
        hex.len() == 64
            && hex
                .bytes()
                .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
    })
}

/// Hashes the exact supplied bytes.
#[must_use]
pub fn sha256_prefixed(bytes: &[u8]) -> Sha256Digest {
    Sha256Digest(domain_digest("", bytes))
}

/// Returns the fixed-width SHA-256 of exact bytes, for byte-level preimages.
#[must_use]
pub fn sha256_bytes(bytes: &[u8]) -> [u8; 32] {
    Sha256::digest(bytes).into()
}

/// Gives the bare hash for use inside a separately defined domain envelope.
#[must_use]
pub fn sha256_bare_hex(bytes: &[u8]) -> String {
    hex::encode(sha256_bytes(bytes))
}

/// Builds `<prefix>-sha256:<hex>` for a contract declaring a domain envelope.
#[must_use]
pub fn domain_digest(prefix: &str, bytes: &[u8]) -> String {
    let hex = sha256_bare_hex(bytes);
    if prefix.is_empty() {
        format!("sha256:{hex}")
    } else {
        format!("{prefix}-sha256:{hex}")
    }
}

/// Serializes a JSON value to RFC 8785 canonical text.
///
/// # Errors
///
/// Returns `NotCanonicalizable` if JCS serialization fails.
pub fn canonical_json(value: &Value) -> Result<String, CanonicalError> {
    serde_jcs::to_string(value).map_err(|_| CanonicalError {
        code: JsonCode::NotCanonicalizable,
        pointer: String::new(),
    })
}

/// Serializes a JSON value to RFC 8785 UTF-8 bytes.
///
/// # Errors
///
/// Returns `NotCanonicalizable` if JCS serialization fails.
pub fn canonical_bytes(value: &Value) -> Result<Vec<u8>, CanonicalError> {
    canonical_json(value).map(String::into_bytes)
}

/// Fingerprints the canonical value including its dispatch identity.
///
/// # Errors
///
/// Returns `NotCanonicalizable` if JCS serialization fails.
pub fn canonical_digest(value: &Value) -> Result<Sha256Digest, CanonicalError> {
    Ok(sha256_prefixed(&canonical_bytes(value)?))
}

/// Fingerprints the canonical value after deleting declared top-level members.
///
/// Use [`canonical_digest_excluding_with_dispatch`] when the owning contract
/// specifies a dispatch member other than `schema`.
///
/// # Errors
///
/// Refuses to exclude the dispatch member and propagates canonicalization errors.
pub fn canonical_digest_excluding(
    value: &Value,
    excluded_keys: &[&str],
) -> Result<Sha256Digest, CanonicalError> {
    canonical_digest_excluding_with_dispatch(value, excluded_keys, "schema")
}

/// Fingerprints a value with exclusions and an explicitly declared dispatch key.
///
/// # Errors
///
/// Refuses exclusions of the declared dispatch key or `schema`.
pub fn canonical_digest_excluding_with_dispatch(
    value: &Value,
    excluded_keys: &[&str],
    dispatch_key: &str,
) -> Result<Sha256Digest, CanonicalError> {
    for key in excluded_keys {
        if *key == "schema" || *key == dispatch_key {
            return Err(CanonicalError {
                code: JsonCode::ForbiddenExclusion,
                pointer: pointer_push("", key),
            });
        }
    }
    match value {
        Value::Object(members) => {
            let kept = members
                .iter()
                .filter(|(key, _)| !excluded_keys.contains(&key.as_str()))
                .map(|(key, value)| (key.clone(), value.clone()))
                .collect();
            canonical_digest(&Value::Object(kept))
        }
        _ => canonical_digest(value),
    }
}
