//! Replays fixtures v2, the boundary Rust and TypeScript share.

mod support;

use std::collections::BTreeSet;

use nightfire::{
    children, field, nightfire_json::refusal::RefusalCode, Catalogue, Checked, Code, Opened,
    ReadyField, Refusal, FLOW,
};
use serde::Deserialize;
use serde_json::{json, Value};

const ACCEPTED: &str = include_str!("../fixtures/wire/v2/accepted.json");
const UPGRADED: &str = include_str!("../fixtures/wire/v2/upgraded.json");
const OPENED: &str = include_str!("../fixtures/wire/v2/opened.json");
const REFUSED: &str = include_str!("../fixtures/wire/v2/refused.json");
const MARKDOWN: &str = include_str!("../fixtures/wire/v2/markdown.json");
const TIDIED: &str = include_str!("../fixtures/wire/v2/tidied.json");

/// What content is read as: a document, or one of the host's fields.
struct Reader<'a> {
    catalogue: &'a Catalogue,
    field: Option<ReadyField>,
}

impl<'a> Reader<'a> {
    fn new(catalogue: &'a Catalogue, name: &str) -> Self {
        let field = (name != "document").then(|| support::host_field(catalogue, name));
        Self { catalogue, field }
    }

    fn check(&self, stored: &[u8]) -> Result<Checked<'_>, Refusal> {
        match &self.field {
            Some(field) => self.catalogue.check_field(field, stored),
            None => self.catalogue.check_bytes(stored),
        }
    }

    fn check_value(&self, content: &Value) -> Result<Checked<'_>, Refusal> {
        self.check(content.to_string().as_bytes())
    }

    fn open(&self, stored: &[u8]) -> Result<Opened, Refusal> {
        match &self.field {
            Some(field) => self.catalogue.open_field(field, stored),
            None => self.catalogue.open(stored),
        }
    }

    fn tidy(&self, content: Value) -> Value {
        match &self.field {
            Some(field) => self.catalogue.tidy_field(field, content),
            None => self.catalogue.tidy(content),
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Accepted {
    name: String,
    r#as: String,
    content: Value,
    digest: String,
    /// The upgraded content, where it differs.
    current: Option<Value>,
    #[serde(default)]
    warnings: Vec<Value>,
}

#[test]
fn accepted_content_reads_the_same() {
    let catalogue = support::catalogue();
    for source in [ACCEPTED, UPGRADED] {
        let cases: Vec<Accepted> = serde_json::from_str(source).expect("the fixture parses");
        for case in cases {
            let name = &case.name;
            let reader = Reader::new(&catalogue, &case.r#as);
            let checked = reader
                .check_value(&case.content)
                .unwrap_or_else(|refusal| panic!("{name}: {}", json!(refusal)));
            assert_eq!(checked.stored(), &case.content, "{name}");
            assert_eq!(checked.digest("").as_deref(), Ok(&*case.digest), "{name}");
            let current = case.current.as_ref().unwrap_or(&case.content);
            assert_eq!(checked.current(), current, "{name}");
            assert_eq!(json!(checked.warnings()), json!(case.warnings), "{name}");

            // Content that passes is already canonical, and so is what it becomes.
            assert_eq!(reader.tidy(case.content.clone()), case.content, "{name}");
            let again = reader.check_value(current).expect("current content passes");
            assert_eq!(again.current(), current, "{name}");
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Refused {
    name: String,
    r#as: String,
    content: Option<Value>,
    /// The exact bytes, where the JSON itself is at fault.
    json: Option<String>,
    causes: Vec<Value>,
}

#[test]
fn refused_content_says_what_to_write() {
    let catalogue = support::catalogue();
    let cases: Vec<Refused> = serde_json::from_str(REFUSED).expect("the fixture parses");
    for case in cases {
        let name = &case.name;
        let stored = case
            .json
            .or_else(|| case.content.map(|content| content.to_string()))
            .expect("a refused case has content or json");
        let refusal = Reader::new(&catalogue, &case.r#as)
            .check(stored.as_bytes())
            .expect_err(name);
        assert_eq!(json!(refusal.causes), json!(case.causes), "{name}");
        assert!(!refusal.truncated, "{name}");
        assert!(
            refusal.causes.iter().all(|cause| cause.detail.is_some()),
            "{name}"
        );
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct OpenedCase {
    name: String,
    r#as: String,
    content: Value,
    /// The editing form. Left out where there is nothing to open.
    current: Option<Value>,
    #[serde(default)]
    causes: Vec<Value>,
    #[serde(default)]
    warnings: Vec<Value>,
}

#[test]
fn an_editor_opens_what_a_reader_refuses() {
    let catalogue = support::catalogue();
    let cases: Vec<OpenedCase> = serde_json::from_str(OPENED).expect("the fixture parses");
    for case in cases {
        let name = &case.name;
        let reader = Reader::new(&catalogue, &case.r#as);
        let stored = case.content.to_string();
        match reader.open(stored.as_bytes()) {
            Ok(opened) => {
                assert_eq!(Some(opened.current()), case.current.as_ref(), "{name}");
                let causes = opened.refusal().map_or(&[][..], |refusal| &refusal.causes);
                assert_eq!(json!(causes), json!(case.causes), "{name}");
                assert_eq!(json!(opened.warnings()), json!(case.warnings), "{name}");
            }
            Err(refusal) => {
                assert_eq!(None, case.current, "{name}");
                assert_eq!(json!(refusal.causes), json!(case.causes), "{name}");
            }
        }
    }
}

#[test]
fn opening_agrees_with_checking() {
    let catalogue = support::catalogue();
    for source in [ACCEPTED, UPGRADED] {
        let cases: Vec<Accepted> = serde_json::from_str(source).expect("the fixture parses");
        for case in cases {
            let name = &case.name;
            let opened = Reader::new(&catalogue, &case.r#as)
                .open(case.content.to_string().as_bytes())
                .expect("accepted content opens");
            let current = case.current.as_ref().unwrap_or(&case.content);
            assert_eq!(opened.current(), current, "{name}");
            assert!(opened.refusal().is_none(), "{name}");
            assert_eq!(json!(opened.warnings()), json!(case.warnings), "{name}");
        }
    }
    let cases: Vec<Refused> = serde_json::from_str(REFUSED).expect("the fixture parses");
    for case in cases {
        let Some(content) = case.content else {
            continue;
        };
        let reader = Reader::new(&catalogue, &case.r#as);
        if let Ok(opened) = reader.open(content.to_string().as_bytes()) {
            // Opening tidies. Anything else that was wrong is still wrong.
            let checked = reader.check_value(opened.current()).is_ok();
            assert_eq!(opened.refusal().is_none(), checked, "{}", case.name);
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Tidied {
    name: String,
    r#as: String,
    from: Value,
    to: Value,
}

#[test]
fn tidy_writes_the_one_form() {
    let catalogue = support::catalogue();
    let cases: Vec<Tidied> = serde_json::from_str(TIDIED).expect("the fixture parses");
    for case in cases {
        let reader = Reader::new(&catalogue, &case.r#as);
        let tidied = reader.tidy(case.from);
        assert_eq!(tidied, case.to, "{}", case.name);
        assert_eq!(reader.tidy(tidied), case.to, "{}: twice", case.name);
    }
}

#[test]
fn every_code_has_a_fixture() {
    let mut seen = BTreeSet::new();
    for source in [ACCEPTED, REFUSED, MARKDOWN] {
        let cases: Vec<Value> = serde_json::from_str(source).expect("the fixture parses");
        for case in &cases {
            for list in ["causes", "warnings"] {
                let causes = case[list].as_array().into_iter().flatten();
                seen.extend(
                    causes
                        .filter_map(|cause| cause["code"].as_str())
                        .map(str::to_owned),
                );
            }
        }
    }
    let missing: Vec<_> = Code::NIGHTFIRE
        .iter()
        .map(RefusalCode::as_str)
        .filter(|code| !seen.contains(*code))
        .collect();
    assert!(missing.is_empty(), "no fixture gives {missing:?}");
}

#[test]
fn markdown_dialect_is_frozen() {
    let catalogue = support::catalogue();
    let blocks = catalogue.field(field(children(FLOW).min(0))).unwrap();
    let cases: Vec<Value> = serde_json::from_str(MARKDOWN).expect("the fixture parses");
    for case in cases {
        let name = case["name"].as_str().expect("named case");
        let reader = Reader::new(&catalogue, "demo.markdown");
        match reader.check_value(&case["content"]) {
            Ok(checked) => {
                let read = checked.read();
                assert_eq!(read["read"], "nightfire.read@1", "{name}");
                assert_eq!(read["fields"]["root"], "blocks", "{name}");
                assert_eq!(read["content"], case["blocks"], "{name}");
                let tidied = catalogue.tidy_field(&blocks, read["content"].clone());
                assert_eq!(tidied, read["content"], "{name}: tidied");
                assert_eq!(checked.current(), &case["content"], "{name}");
                let warnings = case.get("warnings").cloned().unwrap_or_else(|| json!([]));
                assert_eq!(json!(checked.warnings()), warnings, "{name}");
            }
            Err(refusal) => assert_eq!(json!(refusal.causes), case["causes"], "{name}"),
        }
    }
}

#[test]
fn opening_still_has_limits() {
    let catalogue = support::catalogue();
    let open = |body: Value| {
        let stored = json!({ "schema": "demo.lesson@1", "body": body });
        catalogue.open(stored.to_string().as_bytes())
    };
    let nested = |depth: usize| {
        (1..depth).fold(
            json!("Deep"),
            |inner, _| json!({ "type": "quote@1", "body": [inner] }),
        )
    };
    assert!(open(json!([nested(32)])).unwrap().refusal().is_none());
    let refusal = open(json!([nested(33)])).expect_err("too deep to open");
    assert_eq!(json!(refusal.causes[0].code), "nightfire.depth_exceeded");

    let wide = |blocks: usize| json!({ "type": "quote@1", "body": vec!["x"; blocks] });
    let refusal = open(json!(vec![wide(1_000); 21])).expect_err("too many blocks to open");
    assert_eq!(json!(refusal.causes[0].code), "nightfire.limit_exceeded");

    // Every broken block is kept, however many there are.
    let unknown = json!({ "type": "demo.hologram@1" });
    let tip = json!({ "type": "demo.tip@1", "text": "Old" });
    let mut body = vec![unknown.clone(); 200];
    body.push(tip);
    let opened = open(json!(body)).unwrap();
    assert!(opened.refusal().is_some_and(|refusal| refusal.truncated));
    assert_eq!(opened.current()["body"][199], unknown);
    assert_eq!(opened.current()["body"][200]["type"], "demo.tip@2");
}

#[test]
fn content_cannot_pass_for_a_sealed_block() {
    let catalogue = support::catalogue();
    let seal = json!({ "\0sealed": 0 });
    let body = json!([{ "type": "demo.hologram@1", "beam": seal }]);
    let stored = json!({ "schema": "demo.lesson@1", "body": body });
    let refusal = catalogue
        .open(stored.to_string().as_bytes())
        .expect_err("the name is Nightfire's own");
    assert_eq!(json!(refusal.causes[0].code), "nightfire.field_unknown");
}
