//! Typed, bounded, deterministic wire-admission diagnostics.

use std::{cmp::Ordering, error::Error, fmt};

/// The maximum number of causes retained by a refusal.
pub const MAX_CAUSES: usize = 64;

/// A member of a closed domain code registry.
pub trait RefusalCode {
    /// Returns the stable, wire-visible code.
    fn as_str(&self) -> &'static str;

    /// Returns the registry's explicit overflow code, if declared.
    #[must_use]
    fn overflow_code() -> Option<Self>
    where
        Self: Sized,
    {
        None
    }
}

/// The closed registry of JSON admission and canonicalization codes.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum JsonCode {
    /// A refusal exceeded its cause budget.
    RefusalOverflow,
    /// The original bytes are not valid UTF-8.
    InvalidUtf8,
    /// The bytes start with a UTF-8 byte-order mark.
    BomForbidden,
    /// The input exceeds the configured byte ceiling.
    ByteLimitExceeded,
    /// The input does not encode a valid JSON token.
    SyntaxInvalid,
    /// Bytes follow the top-level JSON value.
    TrailingTokens,
    /// A container exceeds the configured depth.
    DepthExceeded,
    /// The JSON aggregate count exceeds the configured budget.
    AggregateLimitExceeded,
    /// An array's item count exceeds the configured budget.
    ArrayLimitExceeded,
    /// An object exceeds its configured member budget.
    ObjectLimitExceeded,
    /// A host value is not plain JSON data.
    InvalidDecodedValue,
    /// A decoded-value walk exceeded its node budget.
    NodeLimitExceeded,
    /// An object already has a member with the same decoded name.
    DuplicateKey,
    /// A number violates the selected number mode.
    NumberInvalid,
    /// A value cannot be represented in RFC 8785 canonical JSON.
    NotCanonicalizable,
    /// A digest exclusion targets a dispatch member.
    ForbiddenExclusion,
    /// A digest is outside the canonical SHA-256 text format.
    InvalidFormat,
    /// The claimed digest differs from the digest of the supplied bytes.
    DigestMismatch,
}

impl RefusalCode for JsonCode {
    fn as_str(&self) -> &'static str {
        match self {
            Self::RefusalOverflow => "core.refusal.overflow",
            Self::InvalidUtf8 => "core.json.invalid_utf8",
            Self::BomForbidden => "core.json.bom_forbidden",
            Self::ByteLimitExceeded => "core.json.byte_limit_exceeded",
            Self::SyntaxInvalid => "core.json.syntax_invalid",
            Self::TrailingTokens => "core.json.trailing_tokens",
            Self::DepthExceeded => "core.json.depth_exceeded",
            Self::AggregateLimitExceeded => "core.json.aggregate_limit_exceeded",
            Self::ArrayLimitExceeded => "core.json.array_limit_exceeded",
            Self::ObjectLimitExceeded => "core.json.object_limit_exceeded",
            Self::InvalidDecodedValue => "core.json.invalid_decoded_value",
            Self::NodeLimitExceeded => "core.json.node_limit_exceeded",
            Self::DuplicateKey => "core.json.duplicate_key",
            Self::NumberInvalid => "core.json.number_invalid",
            Self::NotCanonicalizable => "core.canonical.not_canonicalizable",
            Self::ForbiddenExclusion => "core.canonical.forbidden_exclusion",
            Self::InvalidFormat => "core.digest.invalid_format",
            Self::DigestMismatch => "core.digest.mismatch",
        }
    }
    fn overflow_code() -> Option<Self> {
        Some(Self::RefusalOverflow)
    }
}

impl serde::Serialize for JsonCode {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.as_str())
    }
}

/// A located refusal cause and optional deterministic detail.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(bound(deserialize = "C: serde::Deserialize<'de>, E: serde::Deserialize<'de>"))]
pub struct Cause<C, E = ()> {
    /// The stable domain code.
    pub code: C,
    /// The RFC 6901 pointer, with `""` identifying the root.
    pub pointer: String,
    /// Optional supporting detail, such as a matching-branch count.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    /// Optional structured evidence with a domain-defined total order.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub evidence: Option<E>,
}

impl<C, E> Cause<C, E> {
    /// Creates a cause. Use the pointer helpers to construct `pointer`.
    pub fn new(code: C, pointer: impl Into<String>) -> Self {
        Self {
            code,
            pointer: pointer.into(),
            detail: None,
            evidence: None,
        }
    }

    /// Creates a cause with detail.
    pub fn with_detail(code: C, pointer: impl Into<String>, detail: impl Into<String>) -> Self {
        Self {
            code,
            pointer: pointer.into(),
            detail: Some(detail.into()),
            evidence: None,
        }
    }

    /// Creates a cause with typed evidence.
    pub fn with_evidence(code: C, pointer: impl Into<String>, evidence: E) -> Self {
        Self {
            evidence: Some(evidence),
            ..Self::new(code, pointer)
        }
    }
}

/// A failed admission with at least one located cause.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(bound(deserialize = "C: serde::Deserialize<'de>, E: serde::Deserialize<'de>"))]
pub struct Refusal<C, E = ()> {
    /// Sorted and deduplicated causes, capped at [`MAX_CAUSES`].
    #[serde(deserialize_with = "deserialize_causes")]
    pub causes: Vec<Cause<C, E>>,
    /// Whether the accumulator dropped any causes due to the cap.
    pub truncated: bool,
}

impl<C, E> Refusal<C, E> {
    /// Creates a refusal with one cause.
    pub fn single(code: C, pointer: impl Into<String>) -> Self {
        Self {
            causes: vec![Cause::new(code, pointer)],
            truncated: false,
        }
    }

    /// Records an explicit overflow without returning partial findings.
    pub fn overflow(code: C) -> Self {
        Self {
            causes: vec![Cause::new(code, "")],
            truncated: true,
        }
    }

    /// Creates a refusal with one detailed cause.
    pub fn with_detail(code: C, pointer: impl Into<String>, detail: impl Into<String>) -> Self {
        Self {
            causes: vec![Cause::with_detail(code, pointer, detail)],
            truncated: false,
        }
    }

    /// Creates a refusal with one cause and its typed evidence.
    pub fn with_evidence(code: C, pointer: impl Into<String>, evidence: E) -> Self {
        Self {
            causes: vec![Cause::with_evidence(code, pointer, evidence)],
            truncated: false,
        }
    }

    /// Converts only the evidence, preserving codes, pointers and truncation.
    pub fn map_evidence<F>(self, mut map: impl FnMut(E) -> F) -> Refusal<C, F> {
        Refusal {
            causes: self
                .causes
                .into_iter()
                .map(|cause| Cause {
                    code: cause.code,
                    pointer: cause.pointer,
                    detail: cause.detail,
                    evidence: cause.evidence.map(&mut map),
                })
                .collect(),
            truncated: self.truncated,
        }
    }

    /// Returns the pointer of the first cause.
    #[must_use]
    pub fn first_pointer(&self) -> Option<&str> {
        self.causes.first().map(|cause| cause.pointer.as_str())
    }

    /// Iterates the located pointers in cause order.
    #[must_use]
    pub fn pointers(&self) -> Vec<&str> {
        self.causes
            .iter()
            .map(|cause| cause.pointer.as_str())
            .collect()
    }
}

impl<C: PartialEq, E> Refusal<C, E> {
    /// Returns the first pointer associated with a code.
    #[must_use]
    pub fn pointer_of(&self, code: &C) -> Option<&str> {
        self.causes
            .iter()
            .find(|cause| &cause.code == code)
            .map(|cause| cause.pointer.as_str())
    }
}

impl<C: RefusalCode, E> Refusal<C, E> {
    /// Returns the stable wire code of the first cause.
    #[must_use]
    pub fn first_code(&self) -> Option<&'static str> {
        self.causes.first().map(|cause| cause.code.as_str())
    }

    /// Returns the stable wire codes in cause order.
    #[must_use]
    pub fn codes(&self) -> Vec<&'static str> {
        self.causes
            .iter()
            .map(|cause| cause.code.as_str())
            .collect()
    }
}

impl<C: RefusalCode, E> fmt::Display for Refusal<C, E> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        for (i, cause) in self.causes.iter().enumerate() {
            if i != 0 {
                f.write_str(", ")?;
            }
            write!(f, "{} at {:?}", cause.code.as_str(), cause.pointer)?;
        }
        Ok(())
    }
}

impl<C: RefusalCode + fmt::Debug, E: fmt::Debug> Error for Refusal<C, E> {}

/// Accumulates the first [`MAX_CAUSES`] causes before sorting and deduplicating.
#[derive(Debug, Clone)]
pub struct Causes<C, E = ()> {
    entries: Vec<Cause<C, E>>,
    limit: usize,
    overflow_code: Option<C>,
    truncated: bool,
}

impl<C, E> Default for Causes<C, E> {
    fn default() -> Self {
        Self::empty()
    }
}

impl<C> Causes<C> {
    /// Starts an empty accumulator without typed evidence.
    #[must_use]
    pub const fn new() -> Self {
        Self::empty()
    }
}

impl<C, E> Causes<C, E> {
    const fn empty() -> Self {
        Self {
            entries: Vec::new(),
            limit: MAX_CAUSES,
            overflow_code: None,
            truncated: false,
        }
    }

    /// Uses a domain limit up to the foundation cap and an explicit overflow code.
    #[must_use]
    pub fn bounded(limit: usize, overflow_code: C) -> Self {
        Self {
            limit: limit.clamp(1, MAX_CAUSES),
            overflow_code: Some(overflow_code),
            ..Self::empty()
        }
    }

    /// Marks a diagnostic budget violation without retaining the offending data.
    pub fn mark_overflow(&mut self) {
        self.truncated = true;
    }

    /// Records one cause.
    pub fn push(&mut self, code: C, pointer: impl Into<String>) {
        self.push_cause(Cause::new(code, pointer));
    }

    /// Records a cause with supporting detail.
    pub fn push_with_detail(
        &mut self,
        code: C,
        pointer: impl Into<String>,
        detail: impl Into<String>,
    ) {
        self.push_cause(Cause::with_detail(code, pointer, detail));
    }

    /// Records a previously constructed cause under the same bound.
    pub fn push_cause(&mut self, cause: Cause<C, E>) {
        if self.entries.len() < self.limit {
            self.entries.push(cause);
        } else {
            self.truncated = true;
        }
    }

    /// Adds another accumulator's causes under this accumulator's bound.
    pub fn append(&mut self, other: Self) {
        self.truncated |= other.truncated;
        for cause in other.entries {
            self.push_cause(cause);
        }
    }

    /// Adds a nested refusal with its pointers relative to `prefix`.
    pub fn extend_at(&mut self, prefix: &str, refusal: Refusal<C, E>) {
        self.truncated |= refusal.truncated;
        for mut cause in refusal.causes {
            cause.pointer.insert_str(0, prefix);
            self.push_cause(cause);
        }
    }

    /// Tests whether admission has recorded any causes.
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }
}

fn compare_causes<C: RefusalCode, E: Ord>(a: &Cause<C, E>, b: &Cause<C, E>) -> Ordering {
    compare_utf16(&a.pointer, &b.pointer)
        .then_with(|| compare_utf16(a.code.as_str(), b.code.as_str()))
        .then_with(|| a.evidence.cmp(&b.evidence))
        .then_with(|| compare_optional_text(a.detail.as_deref(), b.detail.as_deref()))
}

impl<C: RefusalCode, E: Ord> Causes<C, E> {
    /// Returns a refusal, or `None` when admission recorded no causes.
    #[must_use]
    pub fn finish(mut self) -> Option<Refusal<C, E>> {
        if self.truncated {
            if let Some(code) = self.overflow_code.take().or_else(C::overflow_code) {
                return Some(Refusal::overflow(code));
            }
        }
        if self.is_empty() {
            return None;
        }
        self.entries.sort_by(compare_causes);
        self.entries.dedup_by(|a, b| compare_causes(a, b).is_eq());
        Some(Refusal {
            causes: self.entries,
            truncated: self.truncated,
        })
    }

    /// Finishes a known refusal, using the caller's cause if none was recorded.
    #[must_use]
    pub fn finish_or(self, code: C, pointer: impl Into<String>) -> Refusal<C, E> {
        self.finish()
            .unwrap_or_else(|| Refusal::single(code, pointer))
    }
}

/// Compares optional evidence strings in the wire's UTF-16 order.
#[must_use]
pub fn compare_optional_text(a: Option<&str>, b: Option<&str>) -> Ordering {
    match (a, b) {
        (Some(a), Some(b)) => compare_utf16(a, b),
        (None, Some(_)) => Ordering::Less,
        (Some(_), None) => Ordering::Greater,
        (None, None) => Ordering::Equal,
    }
}

impl<C: RefusalCode, E: Ord> Refusal<C, E> {
    /// Compares the declared cause sequence, then the truncation marker.
    #[must_use]
    pub fn compare(&self, other: &Self) -> Ordering {
        self.causes
            .iter()
            .zip(&other.causes)
            .map(|(a, b)| compare_causes(a, b))
            .find(|order| !order.is_eq())
            .unwrap_or_else(|| self.causes.len().cmp(&other.causes.len()))
            .then_with(|| self.truncated.cmp(&other.truncated))
    }
}

fn deserialize_causes<'de, D, C, E>(deserializer: D) -> Result<Vec<Cause<C, E>>, D::Error>
where
    D: serde::Deserializer<'de>,
    C: serde::Deserialize<'de>,
    E: serde::Deserialize<'de>,
{
    struct Bounded<C, E>(std::marker::PhantomData<(C, E)>);

    impl<'de, C: serde::Deserialize<'de>, E: serde::Deserialize<'de>> serde::de::Visitor<'de>
        for Bounded<C, E>
    {
        type Value = Vec<Cause<C, E>>;

        fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
            write!(formatter, "between 1 and {MAX_CAUSES} refusal causes")
        }

        fn visit_seq<A: serde::de::SeqAccess<'de>>(
            self,
            mut seq: A,
        ) -> Result<Self::Value, A::Error> {
            let mut causes = Vec::new();
            while causes.len() < MAX_CAUSES {
                let Some(cause) = seq.next_element()? else {
                    return if causes.is_empty() {
                        Err(serde::de::Error::invalid_length(0, &self))
                    } else {
                        Ok(causes)
                    };
                };
                causes.push(cause);
            }
            if seq.next_element::<serde::de::IgnoredAny>()?.is_some() {
                return Err(serde::de::Error::invalid_length(MAX_CAUSES + 1, &self));
            }
            Ok(causes)
        }
    }

    deserializer.deserialize_seq(Bounded(std::marker::PhantomData))
}

pub(crate) fn compare_utf16(a: &str, b: &str) -> Ordering {
    a.encode_utf16().cmp(b.encode_utf16())
}

/// Escapes one RFC 6901 reference token.
#[must_use]
pub fn escape_pointer_segment(segment: &str) -> String {
    segment.replace('~', "~0").replace('/', "~1")
}

/// Appends a key to an RFC 6901 pointer.
#[must_use]
pub fn pointer_push(base: &str, key: &str) -> String {
    format!("{base}/{}", escape_pointer_segment(key))
}

/// Appends an array index to an RFC 6901 pointer.
#[must_use]
pub fn pointer_index(base: &str, index: usize) -> String {
    format!("{base}/{index}")
}

/// Appends any displayable segment to an RFC 6901 pointer with escaping.
#[must_use]
pub fn pointer_display(base: &str, segment: impl fmt::Display) -> String {
    pointer_push(base, &segment.to_string())
}
