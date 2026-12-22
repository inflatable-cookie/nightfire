//! Bounded JSON admission with typed, located refusals and deterministic diffing.

use crate::{
    number::{as_safe_i64, SAFE_INT_MAX, SAFE_INT_MIN},
    refusal::{compare_utf16, pointer_index, pointer_push, JsonCode, Refusal, RefusalCode},
};
use serde::{
    de::{self, DeserializeSeed, MapAccess, SeqAccess, Visitor},
    Deserialize,
};
use serde_json::{value::RawValue, Map, Number, Value};
use std::{
    cell::{Cell, RefCell},
    collections::BTreeMap,
    fmt,
    io::{self, Read},
};

/// Numeric literal policy used during admission.
#[derive(Debug, Clone, Copy, Default, Eq, PartialEq)]
pub enum NumberMode {
    /// Admit exact safe integer literals. Negative zero is excluded.
    #[default]
    SafeIntegerOnly,
    /// Admit any JSON literal with a finite IEEE 754 double value.
    FiniteFloat,
}

/// Explicit byte, nesting, count and numeric limits for admission.
#[derive(Debug, Clone, Copy, Eq, PartialEq)]
pub struct JsonLimits {
    /// Maximum input size in bytes, including whitespace.
    pub max_bytes: usize,
    /// Maximum number of enclosing containers, counting the one being entered.
    pub max_depth: usize,
    /// Maximum total object members and array items while parsing, excluding the root.
    pub max_aggregate_items: Option<usize>,
    /// Maximum items in each array while parsing.
    pub max_array_items: Option<usize>,
    /// Maximum members in each object while parsing.
    pub max_object_members: Option<usize>,
    /// Maximum visited values, including the root, when checking decoded JSON.
    pub max_nodes: Option<usize>,
    /// Selected numeric literal policy.
    pub number_mode: NumberMode,
}

impl Default for JsonLimits {
    fn default() -> Self {
        Self {
            max_bytes: 8_388_608,
            max_depth: 64,
            max_aggregate_items: None,
            max_array_items: None,
            max_object_members: None,
            max_nodes: None,
            number_mode: NumberMode::default(),
        }
    }
}

/// A closed classification of JSON admission failures.
#[derive(Debug, Clone, Copy, Eq, PartialEq)]
pub enum JsonErrorKind {
    /// The original byte stream is not valid UTF-8.
    InvalidUtf8,
    /// A byte-order mark starts the input.
    BomForbidden,
    /// The input is larger than the configured byte ceiling.
    ByteLimitExceeded,
    /// The input contains malformed JSON syntax or invalid surrogate escapes.
    SyntaxInvalid,
    /// A string holds a backslash that starts no JSON escape. It shares its wire
    /// code with [`JsonErrorKind::SyntaxInvalid`].
    InvalidEscape,
    /// The complete top-level value is followed by non-whitespace.
    TrailingTokens,
    /// The input entered a container beyond the configured depth.
    DepthExceeded,
    /// The next member or item exceeds the document's aggregate budget.
    AggregateLimitExceeded,
    /// The next item exceeds its array's item budget.
    ArrayLimitExceeded,
    /// The next member exceeds its object's member budget.
    ObjectLimitExceeded,
    /// A decoded-value walk ran out of nodes at this value.
    NodeLimitExceeded,
    /// The decoded object key already exists in this object.
    DuplicateKey,
    /// The literal is not admitted by the configured number mode.
    NumberInvalid,
}

impl JsonErrorKind {
    /// Maps the parser classification to its wire refusal code.
    #[must_use]
    pub const fn code(self) -> JsonCode {
        match self {
            Self::InvalidUtf8 => JsonCode::InvalidUtf8,
            Self::BomForbidden => JsonCode::BomForbidden,
            Self::ByteLimitExceeded => JsonCode::ByteLimitExceeded,
            Self::SyntaxInvalid | Self::InvalidEscape => JsonCode::SyntaxInvalid,
            Self::TrailingTokens => JsonCode::TrailingTokens,
            Self::DepthExceeded => JsonCode::DepthExceeded,
            Self::AggregateLimitExceeded => JsonCode::AggregateLimitExceeded,
            Self::ArrayLimitExceeded => JsonCode::ArrayLimitExceeded,
            Self::ObjectLimitExceeded => JsonCode::ObjectLimitExceeded,
            Self::NodeLimitExceeded => JsonCode::NodeLimitExceeded,
            Self::DuplicateKey => JsonCode::DuplicateKey,
            Self::NumberInvalid => JsonCode::NumberInvalid,
        }
    }
}

/// A strict JSON admission error.
#[derive(Debug, Clone, Eq, PartialEq)]
pub struct JsonError {
    /// Stable parser classification.
    pub kind: JsonErrorKind,
    /// RFC 6901 pointer to the failure.
    pub pointer: String,
}

impl fmt::Display for JsonError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} at {:?}", self.kind.code().as_str(), self.pointer)
    }
}

impl std::error::Error for JsonError {}

impl<C: From<JsonCode>> From<JsonError> for Refusal<C> {
    fn from(error: JsonError) -> Self {
        Self::single(error.kind.code().into(), error.pointer)
    }
}

/// Parses one JSON value from the supplied bytes under explicit limits.
///
/// # Errors
///
/// Returns a typed and located refusal on invalid input or exceeded limits.
pub fn parse_strict(bytes: &[u8], limits: JsonLimits) -> Result<Value, JsonError> {
    parse(bytes, limits, None)
}

/// The admitted JSON and each object's member names in authored order.
#[derive(Debug)]
pub struct OrderedJson {
    /// The same value returned by [`parse_strict`].
    pub value: Value,
    /// Member names in source order, indexed by the object's JSON Pointer.
    pub member_order: BTreeMap<String, Vec<String>>,
}

/// Parses the same JSON as [`parse_strict`] with authored member order.
///
/// # Errors
///
/// Returns the same typed refusals as [`parse_strict`].
pub fn parse_strict_ordered(bytes: &[u8], limits: JsonLimits) -> Result<OrderedJson, JsonError> {
    let order = RefCell::new(BTreeMap::new());
    let value = parse(bytes, limits, Some(&order))?;
    Ok(OrderedJson {
        value,
        member_order: order.into_inner(),
    })
}

fn parse(
    bytes: &[u8],
    limits: JsonLimits,
    member_order: Option<&RefCell<BTreeMap<String, Vec<String>>>>,
) -> Result<Value, JsonError> {
    let root_error = |kind| JsonError {
        kind,
        pointer: String::new(),
    };
    if bytes.len() > limits.max_bytes {
        return Err(root_error(JsonErrorKind::ByteLimitExceeded));
    }
    if bytes.starts_with(&[0xef, 0xbb, 0xbf]) {
        return Err(root_error(JsonErrorKind::BomForbidden));
    }
    str::from_utf8(bytes).map_err(|_| root_error(JsonErrorKind::InvalidUtf8))?;

    let input = Input {
        bytes,
        position: Cell::new(0),
        limits,
        remaining_items: Cell::new(limits.max_aggregate_items),
        error: RefCell::new(None),
        member_order,
    };
    let mut parser = serde_json::Deserializer::from_reader(&input);
    parser.disable_recursion_limit();
    let seed = Seed {
        input: &input,
        pointer: "",
        depth: 0,
        parent: None,
        peeked: false,
    };
    let value = seed
        .deserialize(serde_stacker::Deserializer::new(&mut parser))
        .map_err(|_| {
            let mut error = input
                .error
                .take()
                .unwrap_or_else(|| root_error(JsonErrorKind::SyntaxInvalid));
            if error.kind == JsonErrorKind::SyntaxInvalid && input.stopped_at_escape() {
                error.kind = JsonErrorKind::InvalidEscape;
            }
            error
        })?;
    parser
        .end()
        .map_err(|_| root_error(JsonErrorKind::TrailingTokens))?;
    Ok(value)
}

/// Checks the number mode and container depth of an already decoded value.
///
/// # Errors
///
/// Returns the first located number or depth refusal. Byte and duplicate
/// member checks require the original bytes and belong to [`parse_strict`].
pub fn check_value(value: &Value, limits: JsonLimits) -> Result<(), JsonError> {
    let mut budget = NodeBudget::new(limits.max_nodes);
    check_value_at(value, limits, "", &mut budget)
}

pub(crate) fn check_value_at(
    value: &Value,
    limits: JsonLimits,
    at: &str,
    budget: &mut NodeBudget,
) -> Result<(), JsonError> {
    let mut pending = vec![(value, at.to_owned(), 0)];
    while let Some((value, pointer, depth)) = pending.pop() {
        if !budget.charge() {
            return Err(JsonError {
                kind: JsonErrorKind::NodeLimitExceeded,
                pointer,
            });
        }
        match value {
            Value::Number(_)
                if limits.number_mode == NumberMode::SafeIntegerOnly
                    && as_safe_i64(value).is_none() =>
            {
                return Err(JsonError {
                    kind: JsonErrorKind::NumberInvalid,
                    pointer,
                });
            }
            Value::Number(number) if number.as_f64().is_none_or(|n| !n.is_finite()) => {
                return Err(JsonError {
                    kind: JsonErrorKind::NumberInvalid,
                    pointer,
                });
            }
            Value::Array(_) | Value::Object(_) if depth >= limits.max_depth => {
                return Err(JsonError {
                    kind: JsonErrorKind::DepthExceeded,
                    pointer,
                });
            }
            Value::Array(items) => {
                // At most this many children can be reached before refusing.
                pending.extend(
                    items
                        .iter()
                        .enumerate()
                        .take(budget.reachable())
                        .rev()
                        .map(|(index, item)| (item, pointer_index(&pointer, index), depth + 1)),
                );
            }
            Value::Object(object) => {
                let mut members: Vec<_> = object.iter().collect();
                members.sort_unstable_by(|(a, _), (b, _)| compare_utf16(b, a));
                pending.extend(
                    members
                        .into_iter()
                        .rev()
                        .take(budget.reachable())
                        .rev()
                        .map(|(key, member)| (member, pointer_push(&pointer, key), depth + 1)),
                );
            }
            _ => {}
        }
    }
    Ok(())
}

pub(crate) struct NodeBudget(Option<usize>);

impl NodeBudget {
    pub(crate) const fn new(max_nodes: Option<usize>) -> Self {
        Self(max_nodes)
    }

    pub(crate) fn charge(&mut self) -> bool {
        if let Some(remaining) = self.0 {
            let Some(next) = remaining.checked_sub(1) else {
                return false;
            };
            self.0 = Some(next);
        }
        true
    }

    pub(crate) fn reachable(&self) -> usize {
        self.0
            .map_or(usize::MAX, |remaining| remaining.saturating_add(1))
    }
}

struct Input<'a> {
    bytes: &'a [u8],
    position: Cell<usize>,
    limits: JsonLimits,
    remaining_items: Cell<Option<usize>>,
    error: RefCell<Option<JsonError>>,
    member_order: Option<&'a RefCell<BTreeMap<String, Vec<String>>>>,
}

impl Input<'_> {
    /// Tests whether the consumed bytes hold an invalid escape. The parser stops
    /// at its first error, so one in those bytes is that error.
    fn stopped_at_escape(&self) -> bool {
        let mut bytes = self.bytes[..self.position.get()].iter();
        let mut in_string = false;
        while let Some(byte) = bytes.next() {
            match byte {
                b'"' => in_string = !in_string,
                b'\\' if in_string => match bytes.next() {
                    Some(b'u') => {
                        if bytes.by_ref().take(4).any(|b| !b.is_ascii_hexdigit()) {
                            return true;
                        }
                    }
                    Some(b'"' | b'\\' | b'/' | b'b' | b'f' | b'n' | b'r' | b't') | None => {}
                    Some(_) => return true,
                },
                _ => {}
            }
        }
        false
    }
}

impl Read for &Input<'_> {
    fn read(&mut self, output: &mut [u8]) -> io::Result<usize> {
        let position = self.position.get();
        let length = output.len().min(self.bytes.len() - position);
        output[..length].copy_from_slice(&self.bytes[position..position + length]);
        self.position.set(position + length);
        Ok(length)
    }
}

#[derive(Clone, Copy)]
struct Parent<'a> {
    pointer: &'a str,
    child: Child,
}

#[derive(Clone, Copy)]
enum Child {
    Array(usize),
    Object(usize),
}

#[derive(Clone, Copy)]
struct Seed<'input, 'pointer> {
    input: &'input Input<'input>,
    pointer: &'pointer str,
    depth: usize,
    parent: Option<Parent<'pointer>>,
    // serde_json's array accessor peeks at the first non-whitespace byte before
    // calling a seed. Object access stops after consuming the colon instead.
    peeked: bool,
}

impl Seed<'_, '_> {
    fn first_byte(self) -> Option<u8> {
        let position = self
            .input
            .position
            .get()
            .saturating_sub(usize::from(self.peeked));
        self.input
            .bytes
            .get(position..)?
            .iter()
            .copied()
            .find(|b| !matches!(b, b' ' | b'\r' | b'\n' | b'\t'))
    }

    fn note(self, kind: JsonErrorKind, pointer: &str) {
        let mut error = self.input.error.borrow_mut();
        if error.is_none() {
            *error = Some(JsonError {
                kind,
                pointer: pointer.to_owned(),
            });
        }
    }

    fn refuse<E: de::Error>(self, kind: JsonErrorKind, pointer: &str) -> E {
        self.note(kind, pointer);
        E::custom(kind.code().as_str())
    }

    fn number(self, raw: &str) -> Option<Number> {
        if self.input.limits.number_mode == NumberMode::SafeIntegerOnly {
            let n = raw.parse::<i64>().ok()?;
            return (raw != "-0" && (SAFE_INT_MIN..=SAFE_INT_MAX).contains(&n)).then(|| n.into());
        }
        if raw != "-0" {
            if let Ok(n) = raw.parse::<i64>() {
                if (SAFE_INT_MIN..=SAFE_INT_MAX).contains(&n) {
                    return Some(n.into());
                }
            }
        }
        Number::from_f64(raw.parse().ok()?)
    }

    fn charge_item<E: de::Error>(self) -> Result<(), E> {
        let Some(parent) = self.parent else {
            return Ok(());
        };
        if let Some(remaining) = self.input.remaining_items.get() {
            let remaining = remaining.checked_sub(1).ok_or_else(|| {
                self.refuse(JsonErrorKind::AggregateLimitExceeded, parent.pointer)
            })?;
            self.input.remaining_items.set(Some(remaining));
        }
        let (index, limit, code) = match parent.child {
            Child::Array(index) => (
                index,
                self.input.limits.max_array_items,
                JsonErrorKind::ArrayLimitExceeded,
            ),
            Child::Object(index) => (
                index,
                self.input.limits.max_object_members,
                JsonErrorKind::ObjectLimitExceeded,
            ),
        };
        if limit.is_some_and(|limit| index >= limit) {
            return Err(self.refuse(code, parent.pointer));
        }
        Ok(())
    }
}

impl<'de> DeserializeSeed<'de> for Seed<'_, '_> {
    type Value = Value;

    fn deserialize<D: de::Deserializer<'de>>(self, deserializer: D) -> Result<Value, D::Error> {
        self.charge_item()?;
        let result = match self.first_byte() {
            Some(b'-' | b'0'..=b'9') => {
                Box::<RawValue>::deserialize(deserializer).and_then(|raw| {
                    self.number(raw.get())
                        .map(Value::Number)
                        .ok_or_else(|| self.refuse(JsonErrorKind::NumberInvalid, self.pointer))
                })
            }
            _ => deserializer.deserialize_any(self),
        };
        result.inspect_err(|_| self.note(JsonErrorKind::SyntaxInvalid, self.pointer))
    }
}

impl<'de> Visitor<'de> for Seed<'_, '_> {
    type Value = Value;

    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("a JSON value")
    }

    fn visit_unit<E: de::Error>(self) -> Result<Value, E> {
        Ok(Value::Null)
    }

    fn visit_bool<E: de::Error>(self, value: bool) -> Result<Value, E> {
        Ok(Value::Bool(value))
    }

    fn visit_str<E: de::Error>(self, value: &str) -> Result<Value, E> {
        Ok(Value::String(value.to_owned()))
    }

    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Value, A::Error> {
        if self.depth >= self.input.limits.max_depth {
            return Err(self.refuse(JsonErrorKind::DepthExceeded, self.pointer));
        }
        let mut items = Vec::new();
        loop {
            let pointer = pointer_index(self.pointer, items.len());
            let seed = Seed {
                pointer: &pointer,
                depth: self.depth + 1,
                parent: Some(Parent {
                    pointer: self.pointer,
                    child: Child::Array(items.len()),
                }),
                peeked: true,
                ..self
            };
            let Some(item) = seq.next_element_seed(seed)? else {
                break;
            };
            items.push(item);
        }
        Ok(Value::Array(items))
    }

    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Value, A::Error> {
        if self.depth >= self.input.limits.max_depth {
            return Err(self.refuse(JsonErrorKind::DepthExceeded, self.pointer));
        }
        let mut members = Map::new();
        let mut names = self.input.member_order.map(|_| Vec::new());
        while let Some(key) = map.next_key::<String>()? {
            let pointer = pointer_push(self.pointer, &key);
            if members.contains_key(&key) {
                return Err(self.refuse(JsonErrorKind::DuplicateKey, &pointer));
            }
            let seed = Seed {
                pointer: &pointer,
                depth: self.depth + 1,
                parent: Some(Parent {
                    pointer: self.pointer,
                    child: Child::Object(members.len()),
                }),
                peeked: false,
                ..self
            };
            if let Some(names) = &mut names {
                names.push(key.clone());
            }
            members.insert(key, map.next_value_seed(seed)?);
        }
        if let (Some(order), Some(names)) = (self.input.member_order, names) {
            order.borrow_mut().insert(self.pointer.to_owned(), names);
        }
        Ok(Value::Object(members))
    }
}

/// Locates the first unequal value in UTF-16 object-key order.
#[must_use]
pub fn first_difference(a: &Value, b: &Value) -> Option<String> {
    let mut pending = vec![(String::new(), Some(a), Some(b))];
    while let Some((pointer, a, b)) = pending.pop() {
        match (a, b) {
            (Some(Value::Array(a)), Some(Value::Array(b))) => {
                let common = a.len().min(b.len());
                if a.len() != b.len() {
                    pending.push((
                        pointer_index(&pointer, common),
                        a.get(common),
                        b.get(common),
                    ));
                }
                for (index, (a, b)) in a.iter().zip(b).enumerate().rev() {
                    pending.push((pointer_index(&pointer, index), Some(a), Some(b)));
                }
            }
            (Some(Value::Object(a)), Some(Value::Object(b))) => {
                let mut keys: Vec<_> = a.keys().chain(b.keys()).collect();
                keys.sort_unstable_by(|a, b| compare_utf16(a, b));
                keys.dedup();
                for key in keys.into_iter().rev() {
                    pending.push((pointer_push(&pointer, key), a.get(key), b.get(key)));
                }
            }
            (Some(Value::Number(a)), Some(Value::Number(b))) if a.as_f64() == b.as_f64() => {}
            (Some(a), Some(b)) if a == b => {}
            _ => return Some(pointer),
        }
    }
    None
}

/// Tests equality under JSON types and values, independent of object key order.
#[must_use]
pub fn json_equal(a: &Value, b: &Value) -> bool {
    first_difference(a, b).is_none()
}

/// Shared static JSON `null` for non-allocating fallback references.
pub static NULL: Value = Value::Null;

/// Returns an object member, or [`NULL`] when absent or when `value` is not an object.
#[must_use]
pub fn json_member<'a>(value: &'a Value, key: &str) -> &'a Value {
    value.get(key).unwrap_or(&NULL)
}

/// Returns array items, or an empty slice when `value` is not an array.
#[must_use]
pub fn json_list(value: &Value) -> &[Value] {
    value.as_array().map_or(&[], Vec::as_slice)
}

/// Reads a safe integer (excluding booleans and floats) as `i128`.
#[must_use]
pub fn json_int(value: &Value) -> Option<i128> {
    as_safe_i64(value).map(i128::from)
}

/// Returns string contents, or `""` when `value` is not a string.
#[must_use]
pub fn json_text(value: &Value) -> &str {
    value.as_str().unwrap_or("")
}

/// Returns `true` when `value` is boolean `expected`.
#[must_use]
pub fn json_is_bool(value: &Value, expected: bool) -> bool {
    value.as_bool() == Some(expected)
}

/// Returns `true` when `value` is an object containing `key` (even if its value is `null`).
#[must_use]
pub fn json_has(value: &Value, key: &str) -> bool {
    value
        .as_object()
        .is_some_and(|object| object.contains_key(key))
}
