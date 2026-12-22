//! The limits, and what checking costs.

use nightfire::{
    block, children, document, field, inline, opaque, optional, parts, plain, required, variants,
    Catalogue, Code, Content, Field, FieldKind, Fields, Refusal, FLOW,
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

/// A field `levels` variants down, so an object can reach the JSON depth itself.
fn buried(levels: usize, bottom: FieldKind) -> Field {
    (0..levels).fold(required("in", bottom), |inner, _| {
        required("in", variants([("a", vec![inner])]))
    })
}

fn buried_value(levels: usize, bottom: Value) -> Value {
    (0..levels).fold(bottom, |inner, _| json!({ "kind": "a", "in": inner }))
}

/// An upgrade is held to the JSON depth of what is stored, not of what stands in
/// for a block while a step runs.
#[test]
fn an_upgrade_reaches_the_json_depth() {
    let short = || parts([optional("body", children(FLOW))]).short("body");
    let sentence = || inline().accepts(["paragraph"]);
    // The document and its array take two of the 256.
    let cases: [(&str, FieldKind, usize, Value); 4] = [
        ("a string", children(FLOW).into(), 254, json!(["A"])),
        ("a short part", short().into(), 254, json!(["A"])),
        (
            "a block",
            children(FLOW).into(),
            251,
            json!([{ "type": "paragraph@1", "text": ["A", { "break": true }] }]),
        ),
        (
            "a paragraph in a sentence",
            sentence().into(),
            253,
            json!([{ "type": "paragraph@1", "text": "A" }]),
        ),
    ];
    for (name, bottom, levels, value) in cases {
        for (levels, fits) in [(levels, true), (levels + 1, false)] {
            let field = || [buried(levels, bottom.clone())];
            let same = document("demo.deep")
                .version(1, field())
                .version(2, field())
                .upgrade(1, Ok);
            // The second version is one level deeper, and the third is not.
            let deeper = document("demo.deeper")
                .version(1, [required("in", bottom.clone())])
                .version(2, field())
                .version(3, [required("in", bottom.clone())])
                .upgrade(1, move |mut root| {
                    let value = root.take("in")?;
                    let wrap = |inner: Content, _| {
                        Fields::new().with("kind", "a").with("in", inner).into()
                    };
                    root.set("in", (0..levels).fold(value, wrap));
                    Ok(root)
                })
                .upgrade(2, move |mut root| {
                    let mut value = root.take("in")?;
                    for _ in 0..levels {
                        value = value.into_fields()?.take("in")?;
                    }
                    root.set("in", value);
                    Ok(root)
                });
            let catalogue = Catalogue::starter().document(same).document(deeper);
            let catalogue = catalogue.build().expect("the declarations fit together");
            let deep = buried_value(levels, value.clone());
            for version in [1, 2] {
                let stored = json!({ "schema": format!("demo.deep@{version}"), "in": deep });
                let checked = check(&catalogue, &stored);
                assert_eq!(checked.is_ok(), fits, "{name} at {levels}: {checked:?}");
            }
            let checked = check(
                &catalogue,
                &json!({ "schema": "demo.deeper@1", "in": value }),
            );
            assert_eq!(checked.is_ok(), fits, "{name} moved {levels}: {checked:?}");
            if let Err(refusal) = checked {
                assert_eq!(refusal.causes[0].code, Code::UpgradeInvalid);
            }
        }
    }
}

/// A block that a step made is measured with the blocks inside it as stored.
#[test]
fn a_wrapped_block_reaches_the_json_depth() {
    for (levels, fits) in [(252, true), (253, false)] {
        let field = || [buried(levels, children(FLOW).into())];
        let root = document("demo.deep")
            .version(1, field())
            .version(2, field())
            .version(3, field())
            .upgrade(1, move |mut root| {
                let mut value = root.take("in")?;
                for _ in 0..levels {
                    value = value.into_fields()?.take("in")?;
                }
                let quote = Content::block("quote@1", Fields::new().with("body", value));
                let wrap =
                    |inner: Content, _| Fields::new().with("kind", "a").with("in", inner).into();
                root.set("in", (0..levels).fold([quote].into(), wrap));
                Ok(root)
            })
            .upgrade(2, Ok);
        let catalogue = Catalogue::starter().document(root).build();
        let catalogue = catalogue.expect("the declarations fit together");
        let stored = json!({ "schema": "demo.deep@1", "in": buried_value(levels, json!(["A"])) });
        let checked = check(&catalogue, &stored);
        assert_eq!(checked.is_ok(), fits, "{levels}: {checked:?}");
    }
}

/// A block's step is held to the JSON depth where the block is, even if its next
/// step would take the extra nesting away.
#[test]
fn a_step_deep_in_a_document_keeps_the_json_depth() {
    // The document, three quotes and the block take 9 of the 256.
    for (levels, fits) in [(247, true), (248, false)] {
        let any = || opaque(|_| Ok(()));
        let deepens = block("demo.deepens")
            .group(FLOW)
            .version(1, [required("in", any())])
            .version(2, [buried(levels, any().into())])
            .version(3, [])
            .upgrade(1, move |mut block| {
                let value = block.take("in")?;
                let wrap =
                    |inner: Content, _| Fields::new().with("kind", "a").with("in", inner).into();
                block.set("in", (0..levels).fold(value, wrap));
                Ok(block)
            })
            .upgrade(2, |mut block| {
                block.take("in")?;
                Ok(block)
            });
        let catalogue = Catalogue::starter()
            .add(deepens)
            .document(document("demo.lesson").version(1, [required("body", children(FLOW))]))
            .build()
            .expect("the declarations fit together");
        let inner = json!({ "type": "demo.deepens@1", "in": 1 });
        let quoted = (0..3).fold(
            inner,
            |inner, _| json!({ "type": "quote@1", "body": [inner] }),
        );
        let checked = check(&catalogue, &lesson(vec![quoted]));
        assert_eq!(checked.is_ok(), fits, "{levels}: {checked:?}");
        if let Err(refusal) = checked {
            assert_eq!(refusal.causes.len(), 1);
            assert_eq!(refusal.causes[0].code, Code::DepthExceeded);
            assert_eq!(refusal.causes[0].pointer, "/body/0/body/0/body/0/body/0");
        }
    }
}

/// The whole content is held to 8 MiB after every step, even if a later one
/// would shrink it.
#[test]
fn a_document_is_at_most_8_mib_after_each_step() {
    const LIMIT: usize = 8 * 1024 * 1024;
    let any = || opaque(|_| Ok(()));
    let shrinks = block("demo.shrinks")
        .group(FLOW)
        .version(1, [required("data", any())])
        .version(2, [])
        .upgrade(1, |mut block| {
            block.take("data")?;
            Ok(block)
        });
    let root = document("demo.lesson")
        .version(1, [required("body", children(FLOW))])
        .version(
            2,
            [required("body", children(FLOW)), required("pad", any())],
        )
        .upgrade(1, |root| Ok(root.with("pad", "x".repeat(1_000))));
    let catalogue = Catalogue::starter().add(shrinks).document(root).build();
    let catalogue = catalogue.expect("the declarations fit together");
    let content = |data: usize| {
        lesson(vec![
            json!("Short"),
            json!({ "type": "demo.shrinks@1", "data": "x".repeat(data) }),
        ])
    };
    // What the document's step leaves: `,"pad":"…"` is 9 characters and the pad.
    let around = content(0).to_string().len() + 9 + 1_000;
    assert_eq!(check(&catalogue, &content(LIMIT - around)), Ok(()));
    let over = check(&catalogue, &content(LIMIT - around + 1)).expect_err("one byte over");
    assert_eq!(over.causes.len(), 1);
    assert_eq!(over.causes[0].code, Code::LimitExceeded);
    assert_eq!(over.causes[0].pointer, "");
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
    let code = |kind: FieldKind, content: Value| {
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
