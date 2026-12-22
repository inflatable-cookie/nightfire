//! Replay the copied vectors against their fixed results.

use std::error::Error;

use nightfire_json::{
    canonical::{self, Sha256Digest},
    json::{self, JsonLimits, NumberMode},
    number,
    refusal::{compare_optional_text, pointer_push, Cause, Causes, JsonCode, Refusal, RefusalCode},
    text,
};
use serde_json::{json as json_value, Map, Value};

type AnyError = Box<dyn Error>;

const VECTORS: &[(&str, &str)] = &[
    (
        "json-admission",
        include_str!("../fixtures/vectors/json-admission.json"),
    ),
    (
        "canonical-digest",
        include_str!("../fixtures/vectors/canonical-digest.json"),
    ),
    (
        "whitespace",
        include_str!("../fixtures/vectors/whitespace.json"),
    ),
    (
        "refusal-and-diff",
        include_str!("../fixtures/vectors/refusal-and-diff.json"),
    ),
];

#[test]
fn shared_vectors() -> Result<(), AnyError> {
    for (rule, source) in VECTORS {
        let cases: Vec<Value> = serde_json::from_str(source)?;
        for case in cases {
            let id = string(&case, "id")?;
            // Record readers stay in the source crate.
            if *rule == "refusal-and-diff"
                && matches!(
                    string(&case, "op")?,
                    "reader" | "reader-mapped" | "record-reader"
                )
            {
                continue;
            }
            let expected = case
                .get("expected")
                .ok_or("vector has no expected result")?;
            let result = evaluate(&case).map_err(|error| format!("{rule}/{id}: {error}"))?;
            assert_eq!(expected, &result, "{rule}/{id}");
        }
    }
    Ok(())
}

fn refusal<E: serde::Serialize>(error: &Refusal<impl serde::Serialize, E>) -> Value {
    json_value!(error)
}

fn ok(v: impl serde::Serialize) -> Value {
    json_value!({"ok":v})
}

fn bytes(v: &Value) -> Result<Vec<u8>, AnyError> {
    if v.get("objectMembers").is_some() {
        let members = (0..count(v, "objectMembers", 0)?)
            .map(|i| (i.to_string(), Value::Null))
            .collect::<Map<_, _>>();
        return Ok(serde_json::to_vec(&json_value!({"payload":members}))?);
    }
    if let Some(hex) = v.get("hex").and_then(Value::as_str) {
        return Ok(hex::decode(hex)?);
    }
    let spaces = count(v, "leadingSpaces", 0)?;
    let mut bytes = vec![b' '; spaces];
    bytes.extend_from_slice(string(v, "source")?.as_bytes());
    Ok(bytes)
}

fn string<'a>(v: &'a Value, key: &str) -> Result<&'a str, AnyError> {
    v.get(key)
        .and_then(Value::as_str)
        .ok_or_else(|| format!("missing fixture field {key}").into())
}

fn count(v: &Value, key: &str, fallback: usize) -> Result<usize, AnyError> {
    v.get(key).map_or(Ok(fallback), |value| {
        let raw = value.as_u64().ok_or("invalid fixture count")?;
        Ok(usize::try_from(raw)?)
    })
}

fn optional_count(v: &Value, key: &str) -> Result<Option<usize>, AnyError> {
    v.get(key).map(|_| count(v, key, 0)).transpose()
}

fn finite(source: &str) -> Result<Value, json::JsonError> {
    json::parse_strict(
        source.as_bytes(),
        JsonLimits {
            number_mode: NumberMode::FiniteFloat,
            ..JsonLimits::default()
        },
    )
}

fn typed<T: serde::Serialize>(result: Result<T, Refusal<JsonCode>>) -> Value {
    match result {
        Ok(value) => ok(value),
        Err(error) => refusal(&error),
    }
}

fn evaluate(v: &Value) -> Result<Value, AnyError> {
    let value = &v["value"];
    let s = || string(v, "value");
    let result = match string(v, "op")? {
        "parse" => {
            let limits = JsonLimits::default();
            let limits = JsonLimits {
                max_bytes: count(v, "maxBytes", limits.max_bytes)?,
                max_depth: count(v, "depth", limits.max_depth)?,
                max_nodes: None,
                max_aggregate_items: v
                    .get("maxAggregateItems")
                    .map(|_| count(v, "maxAggregateItems", 0))
                    .transpose()?,
                max_array_items: optional_count(v, "maxArrayItems")?,
                max_object_members: optional_count(v, "maxObjectMembers")?,
                number_mode: if v["finite"] == true {
                    NumberMode::FiniteFloat
                } else {
                    limits.number_mode
                },
            };
            let bytes = bytes(v)?;
            let parsed = if v["ordered"] == true {
                json::parse_strict_ordered(&bytes, limits).map(|parsed| {
                    if v["verifyOnly"] == true {
                        Value::Null
                    } else {
                        json_value!({"value": parsed.value, "memberOrder": parsed.member_order})
                    }
                })
            } else {
                json::parse_strict(&bytes, limits)
            };
            match parsed {
                Ok(_) if v["verifyOnly"] == true => ok(()),
                Ok(value) => ok(value),
                Err(error) => refusal(&Refusal::<JsonCode>::from(error)),
            }
        }
        "check-value" => {
            let parsed = v["source"].as_str().map(finite).transpose()?;
            let limits = JsonLimits::default();
            let limits = JsonLimits {
                max_depth: count(v, "depth", limits.max_depth)?,
                max_nodes: optional_count(v, "maxNodes")?,
                ..limits
            };
            match json::check_value(parsed.as_ref().unwrap_or(value), limits) {
                Ok(()) => ok(()),
                Err(error) => refusal(&Refusal::<JsonCode>::from(error)),
            }
        }
        "integer" => {
            let parsed = finite(string(v, "source")?)?;
            ok((
                number::as_safe_i64(&parsed["n"]),
                number::as_safe_u64(&parsed["n"]),
            ))
        }
        "canonical" => {
            let value = finite(string(v, "source")?)?;
            let output = canonical::canonical_json(&value)?;
            let digest = canonical::canonical_digest(&value)?;
            ok(json_value!({"text":output,"digest":digest}))
        }
        "hash" => {
            let raw = bytes(v)?;
            ok(json_value!({
                "prefixed":canonical::sha256_prefixed(&raw), "bare":canonical::sha256_bare_hex(&raw),
                "bytesHex":hex::encode(canonical::sha256_bytes(&raw)),
                "domain":canonical::domain_digest("cw1", &raw),
            }))
        }
        "exclude" => {
            let keys = v["keys"]
                .as_array()
                .ok_or("expected excluded keys")?
                .iter()
                .map(|v| v.as_str().ok_or("excluded key is not a string"))
                .collect::<Result<Vec<_>, _>>()?;
            let digest = if let Some(dispatch) = v["dispatch"].as_str() {
                canonical::canonical_digest_excluding_with_dispatch(value, &keys, dispatch)
            } else {
                canonical::canonical_digest_excluding(value, &keys)
            };
            typed(digest.map_err(Into::into))
        }
        "digest" => typed(Sha256Digest::parse(s()?, "/digest").map_err(Into::into)),
        "verify-digest" => typed(
            Sha256Digest::parse(s()?, "/digest")?
                .verify(&bytes(v)?, "/digest")
                .map_err(Into::into),
        ),
        "whitespace" => {
            let s = s()?;
            let len = text::scalar_len(s);
            let space = len == 1 && s.chars().next().is_some_and(text::is_ecma_whitespace);
            ok((space, text::has_non_whitespace(s), len))
        }
        "pointer" => ok(pointer_push("/base", s()?)),
        "difference" => difference(&v["left"], &v["right"]),
        "difference-source" => {
            difference(&finite(string(v, "left")?)?, &finite(string(v, "right")?)?)
        }
        "causes" => accumulates(v)?,
        "nested-evidence" => nested_evidence(count(v, "nestedCount", 0)?)?,
        operation => return Err(format!("unknown vector operation {operation}").into()),
    };
    Ok(result)
}

fn difference(left: &Value, right: &Value) -> Value {
    ok((
        json::json_equal(left, right),
        json::first_difference(left, right),
    ))
}

fn accumulates(v: &Value) -> Result<Value, AnyError> {
    #[derive(Clone, Eq, PartialEq, serde::Serialize)]
    #[serde(transparent)]
    struct Label(String);
    impl Ord for Label {
        fn cmp(&self, other: &Self) -> std::cmp::Ordering {
            compare_optional_text(Some(&self.0), Some(&other.0))
        }
    }
    impl PartialOrd for Label {
        fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
            Some(self.cmp(other))
        }
    }
    // The schema codes in these vectors belong to the fixture's registry.
    #[derive(serde::Serialize)]
    #[serde(transparent)]
    struct FixtureCode(&'static str);
    impl RefusalCode for FixtureCode {
        fn as_str(&self) -> &'static str {
            self.0
        }

        fn overflow_code() -> Option<Self> {
            Some(Self(JsonCode::RefusalOverflow.as_str()))
        }
    }
    let mut causes = Causes::<FixtureCode, Label>::default();
    let entries = v["entries"].as_array().ok_or("expected causes")?;
    for _ in 0..count(v, "repeat", 1)? {
        for entry in entries {
            let code = FixtureCode(match string(entry, "code")? {
                "core.schema.unknown_field" => "core.schema.unknown_field",
                "core.schema.type_mismatch" => "core.schema.type_mismatch",
                "core.schema.required_missing" => "core.schema.required_missing",
                s => return Err(format!("unexpected cause {s}").into()),
            });
            let pointer = string(entry, "pointer")?;
            let mut cause = match entry["evidence"].as_str() {
                Some(label) => Cause::with_evidence(code, pointer, Label(label.into())),
                None => Cause::new(code, pointer),
            };
            cause.detail = entry["detail"].as_str().map(str::to_owned);
            causes.push_cause(cause);
        }
    }
    let result = match (v["prefix"].as_str(), causes.finish()) {
        (Some(prefix), Some(nested)) => {
            let mut rebased = Causes::default();
            rebased.extend_at(prefix, nested);
            rebased.finish()
        }
        (_, result) => result,
    };
    Ok(result.as_ref().map_or_else(|| ok(()), refusal))
}

fn nested_evidence(count: usize) -> Result<Value, AnyError> {
    #[derive(Clone, Copy, serde::Serialize, serde::Deserialize)]
    #[serde(rename_all = "kebab-case")]
    enum RegistrationCode {
        Missing,
        LimitExceeded,
    }
    impl RefusalCode for RegistrationCode {
        fn as_str(&self) -> &'static str {
            match self {
                Self::Missing => "missing",
                Self::LimitExceeded => "limit-exceeded",
            }
        }
    }
    #[derive(serde::Serialize, serde::Deserialize)]
    struct Evidence {
        registration: Refusal<RegistrationCode>,
    }
    let mut causes = Causes::bounded(
        nightfire_json::refusal::MAX_CAUSES,
        RegistrationCode::LimitExceeded,
    );
    for index in 0..count {
        causes.push(RegistrationCode::Missing, format!("/{index:02}"));
    }
    let result = Refusal::with_evidence(
        "registration",
        "",
        Evidence {
            registration: causes.finish_or(RegistrationCode::Missing, ""),
        },
    );
    let wire = serde_json::to_value(result)?;
    let round_trip: Refusal<String, Evidence> = serde_json::from_value(wire.clone())?;
    let nested = &wire["causes"][0]["evidence"]["registration"];
    assert_eq!(serde_json::to_value(round_trip)?, wire);
    let entries = nested["causes"].as_array().ok_or("expected causes")?;
    let first = entries.first().ok_or("expected first cause")?;
    let last = entries.last().ok_or("expected last cause")?;
    Ok(ok(json_value!({
        "count": entries.len(), "first": first, "last": last,
        "truncated": nested["truncated"]
    })))
}
