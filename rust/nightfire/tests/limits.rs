//! The limits, and what checking costs.

use nightfire::{
    block, children, document, field, inline, plain, required, Catalogue, Code, Refusal, FLOW,
};
use serde_json::{json, Value};

fn lessons() -> Catalogue {
    let lesson = document("demo.lesson").version(1, [required("body", children(FLOW))]);
    let catalogue = Catalogue::starter().document(lesson).build();
    catalogue.expect("the declarations fit together")
}

fn check(catalogue: &Catalogue, content: &Value) -> Result<(), Refusal> {
    catalogue
        .check_bytes(content.to_string().as_bytes())
        .map(drop)
}

fn lesson(body: Vec<Value>) -> Value {
    json!({ "schema": "demo.lesson@1", "body": body })
}

/// `depth` blocks, each in the one before, ending in a string.
fn quotes(depth: usize) -> Value {
    (1..depth).fold(
        json!("Deepest"),
        |inner, _| json!({ "type": "quote@1", "body": [inner] }),
    )
}

fn only_code(result: Result<(), Refusal>) -> Code {
    let refusal = result.expect_err("over the limit");
    assert_eq!(refusal.causes.len(), 1, "{refusal}");
    refusal.causes[0].code
}

#[test]
fn blocks_nest_32_deep() {
    let catalogue = lessons();
    assert_eq!(check(&catalogue, &lesson(vec![quotes(32)])), Ok(()));
    let refused = check(&catalogue, &lesson(vec![quotes(33)]));
    assert_eq!(only_code(refused), Code::DepthExceeded);
}

/// Tables use the most JSON containers for each block.
#[test]
fn tables_reach_the_block_depth_inside_the_json_depth() {
    let catalogue = lessons();
    let tables = |depth| {
        (1..depth).fold(json!(["Deepest"]), |inner, _| {
            json!([{ "type": "table@1", "rows": [{ "cells": [{ "body": inner, "header": "row" }] }] }])
        })
    };
    let content = |depth| json!({ "schema": "demo.lesson@1", "body": tables(depth) });
    assert_eq!(check(&catalogue, &content(32)), Ok(()));
    let refused = check(&catalogue, &content(33));
    assert_eq!(only_code(refused), Code::DepthExceeded);
}

#[test]
fn counts_stop_at_their_limits() {
    let catalogue = lessons();
    let field_of = |count| lesson(vec![json!("A"); count]);
    assert_eq!(check(&catalogue, &field_of(1_024)), Ok(()));
    assert_eq!(
        only_code(check(&catalogue, &field_of(1_025))),
        Code::LimitExceeded
    );

    // One list holds 1,024 items, each a block, so 20 lists pass 20,000.
    let list = json!({ "type": "list@1", "items": vec!["A"; 1_024] });
    let mut lists = vec![list; 19];
    lists.push(json!({ "type": "list@1", "items": vec!["A"; 20_000 - 19 * 1_025 - 1] }));
    assert_eq!(check(&catalogue, &lesson(lists.clone())), Ok(()));
    lists.push(json!("One more"));
    assert_eq!(
        only_code(check(&catalogue, &lesson(lists))),
        Code::LimitExceeded
    );

    let pieces = |count| {
        let piece = [json!("A"), json!({ "break": true })];
        let text: Vec<_> = piece.into_iter().cycle().take(count).collect();
        lesson(vec![json!({ "type": "paragraph@1", "text": text })])
    };
    assert_eq!(check(&catalogue, &pieces(512)), Ok(()));
    assert_eq!(
        only_code(check(&catalogue, &pieces(513))),
        Code::LimitExceeded
    );
}

#[test]
fn text_is_counted_in_characters() {
    let catalogue = lessons();
    let words = |count| lesson(vec![json!("é".repeat(count))]);
    assert_eq!(check(&catalogue, &words(16_384)), Ok(()));
    assert_eq!(
        only_code(check(&catalogue, &words(16_385))),
        Code::LimitExceeded
    );

    let code = |count| lesson(vec![json!({ "type": "code@1", "text": "é".repeat(count) })]);
    assert_eq!(check(&catalogue, &code(262_144)), Ok(()));
    assert_eq!(
        only_code(check(&catalogue, &code(262_145))),
        Code::LimitExceeded
    );
}

#[test]
fn a_document_is_at_most_8_mib() {
    let catalogue = lessons();
    let mut stored = lesson(vec![json!("A")]).to_string().into_bytes();
    stored.resize(8 * 1024 * 1024, b' ');
    assert!(catalogue.check_bytes(&stored).is_ok());
    stored.push(b' ');
    let refusal = catalogue.check_bytes(&stored).expect_err("one byte over");
    assert_eq!(refusal.first_code(), Some("core.json.byte_limit_exceeded"));
}

#[test]
fn a_refusal_keeps_64_causes() {
    let catalogue = lessons();
    let causes = |count| {
        let content = lesson(vec![json!({ "type": "heading@1" }); count]);
        check(&catalogue, &content).expect_err("no heading is whole")
    };
    assert_eq!((causes(64).causes.len(), causes(64).truncated), (64, false));
    assert_eq!((causes(65).causes.len(), causes(65).truncated), (64, true));
}

/// The rule runs once for each block, however many types could hold it.
#[test]
fn checking_visits_each_block_once_among_160_types() {
    use std::sync::{
        atomic::{AtomicUsize, Ordering},
        Arc,
    };
    let runs = Arc::new(AtomicUsize::new(0));
    let mut builder = Catalogue::starter()
        .document(document("demo.lesson").version(1, [required("body", children(FLOW))]));
    for number in 0..160 {
        let runs = Arc::clone(&runs);
        builder = builder.add(
            block(&format!("demo.nest-{number}"))
                .group(FLOW)
                .version(
                    1,
                    [
                        required("body", children(FLOW)),
                        required("side", children(FLOW)),
                    ],
                )
                .rule(1, move |_, _| {
                    runs.fetch_add(1, Ordering::Relaxed);
                }),
        );
    }
    let catalogue = builder.build().expect("the declarations fit together");
    let nested = |depth: usize| {
        (0..depth).fold(json!("Deepest"), |inner, level| {
            json!({ "type": format!("demo.nest-{}@1", level * 5), "body": [inner], "side": ["Side"] })
        })
    };
    for (chains, depth) in [(1, 31), (500, 13)] {
        runs.store(0, Ordering::Relaxed);
        assert_eq!(
            check(&catalogue, &lesson(vec![nested(depth); chains])),
            Ok(())
        );
        assert_eq!(runs.load(Ordering::Relaxed), chains * depth);
    }
}

#[test]
fn a_declaration_lowers_limits_for_its_own_field() {
    let catalogue = lessons();
    let code = |kind: nightfire::FieldKind, content: Value| {
        let ready = catalogue.field(field(kind)).expect("the field is valid");
        let stored = content.to_string();
        let refusal = catalogue
            .check_field(&ready, stored.as_bytes())
            .expect_err("over");
        refusal.causes[0].code
    };
    assert_eq!(
        code(plain().max(2).into(), json!("ABC")),
        Code::FieldInvalid
    );
    assert_eq!(
        code(children(FLOW).max(1).into(), json!(["A", "B"])),
        Code::TooMany
    );
    let pieces = json!(["A", { "break": true }, "B"]);
    assert_eq!(code(inline().max(2).into(), pieces), Code::TooMany);
}
