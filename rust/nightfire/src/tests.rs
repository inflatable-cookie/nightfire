//! Tests that need a paragraph no product could declare.

use std::sync::{
    atomic::{AtomicUsize, Ordering},
    Arc,
};

use serde_json::{json, Value};

use crate::{
    block,
    build::{self, Author},
    catalogue::LOOKUPS,
    children, choice, document, field, inline, integer, opaque, optional, parts, plain, required,
    starter, variants, Catalogue, Content, Fields, StepError, FLOW,
};

/// The starter blocks as they would be once `paragraph@2` ships.
fn with_paragraph_2() -> Catalogue {
    let blocks = starter::blocks().into_iter().map(|block| {
        let block = if block.draft.name == "paragraph" {
            block
                .version(
                    2,
                    [
                        required("text", inline()),
                        optional("tone", choice(["quiet", "loud"])),
                    ],
                )
                .upgrade(1, Ok)
        } else {
            block
        };
        (block, Author::Nightfire)
    });
    let lesson = document("demo.lesson").version(1, [required("body", children(FLOW))]);
    build::catalogue(blocks.collect(), vec![lesson]).expect("the declarations fit together")
}

fn lesson(body: Value) -> Value {
    json!({ "schema": "demo.lesson@1", "body": body })
}

#[test]
fn stored_strings_still_read_once_paragraph_moves_on() {
    let catalogue = with_paragraph_2();
    let stored = lesson(json!([
        "Plain",
        { "type": "list@1", "items": ["Short", { "id": "i", "body": ["Long"] }] },
        { "type": "table@1", "rows": [{ "cells": ["Tax due", {}] }] }
    ]));
    let checked = catalogue
        .check_bytes(stored.to_string().as_bytes())
        .expect("strings are paragraph@1 for ever");
    let paragraph = |text| json!({ "type": "paragraph@2", "text": text });
    let current = lesson(json!([
        paragraph("Plain"),
        { "type": "list@1", "items": [
            { "body": [paragraph("Short")] },
            { "id": "i", "body": [paragraph("Long")] }
        ] },
        { "type": "table@1", "rows": [{ "cells": [{ "body": [paragraph("Tax due")] }, {}] }] }
    ]));
    assert_eq!(checked.stored(), &stored);
    assert_eq!(checked.current(), &current);

    // The new version is written long, and stays long.
    assert_eq!(catalogue.tidy(current.clone()), current);
    let saved = catalogue
        .check_bytes(current.to_string().as_bytes())
        .expect("the upgraded form can be saved");
    assert_eq!(saved.current(), &current);

    // The old long form is still refused: a version keeps its one form.
    let long = lesson(json!([{ "type": "paragraph@1", "text": "Plain" }]));
    let refusal = catalogue.check_bytes(long.to_string().as_bytes());
    let refusal = refusal.expect_err("the short form is required");
    assert_eq!(
        refusal.codes_and_pointers(),
        ["nightfire.shorthand_required /body/0"]
    );
}

/// Opaque JSON may look like the seal an upgrade leaves in a block's place. It is
/// still only that block's value, and a rule sees every block whole.
#[test]
fn opaque_json_is_never_read_as_a_seal() {
    let any = || required("value", opaque(|_| Ok(())));
    let fields = || {
        let row = [optional("body", children(FLOW))];
        [required("rows", parts(row).short("body"))]
    };
    let forged = json!({ "\u{0}sealed": 0 });
    let rows = json!([
        { "body": [{ "type": "demo.raw@1", "value": forged }] },
        "Short"
    ]);
    let seen = rows.clone();
    let outer = block("demo.outer")
        .group(FLOW)
        .version(1, fields())
        .version(2, fields())
        .upgrade(1, Ok)
        .rule(2, move |outer, findings| {
            if outer["rows"] != seen {
                findings.refuse("demo.other", "/rows", "The rule saw something else.");
            }
        });
    let catalogue = Catalogue::starter()
        .add(block("demo.raw").group(FLOW).version(1, [any()]))
        .add(outer)
        .document(document("demo.lesson").version(1, [required("body", children(FLOW))]))
        .build()
        .expect("the declarations fit together");
    let stored = lesson(json!([{ "type": "demo.outer@1", "rows": rows }]));
    let checked = catalogue
        .check_bytes(stored.to_string().as_bytes())
        .expect("opaque JSON may hold anything");
    let current = lesson(json!([{ "type": "demo.outer@2", "rows": rows }]));
    assert_eq!(checked.current(), &current);
}

/// A step can't pass off JSON it was given as the block it was given.
#[test]
fn opaque_json_never_stands_in_for_a_block() {
    let fields = || {
        [
            required("body", children(FLOW)),
            optional("raw", opaque(|_| Ok(()))),
        ]
    };
    let check = |step: fn(Fields) -> Result<Fields, StepError>| {
        let outer = block("demo.outer")
            .group(FLOW)
            .version(1, fields())
            .version(2, fields())
            .upgrade(1, step);
        let catalogue = Catalogue::starter()
            .add(outer)
            .document(document("demo.lesson").version(1, [required("body", children(FLOW))]))
            .build()
            .expect("the declarations fit together");
        let stored = lesson(json!([
            { "type": "demo.outer@1", "body": ["keep me"], "raw": { "\u{0}sealed": 0 } }
        ]));
        let checked = catalogue.check_bytes(stored.to_string().as_bytes());
        checked.map(|checked| checked.current().clone())
    };
    let upgraded = check(Ok).expect("the step moved nothing");
    assert_eq!(upgraded["body"][0]["body"], json!(["keep me"]));

    let faulty: [fn(Fields) -> Result<Fields, StepError>; 4] = [
        // In place of the block.
        |mut outer| {
            let raw = outer.take("raw")?;
            outer.set("body", [raw]);
            Ok(outer)
        },
        // Beside it.
        |mut outer| {
            let mut body = outer.take("body")?.into_list()?;
            body.push(outer.take("raw")?);
            outer.set("body", body);
            Ok(outer)
        },
        // In a new block, with the real one put where it is lost.
        |mut outer| {
            let (body, raw) = (outer.take("body")?, outer.take("raw")?);
            let quote = Content::block("quote@1", Fields::new().with("body", [raw]));
            Ok(outer.with("body", [quote]).with("raw", body))
        },
        // With the real one in a field whose name reads as the same place.
        |mut outer| {
            let mut body = outer.take("body")?.into_list()?;
            let raw = outer.take("raw")?;
            let real = body.pop().ok_or_else(|| StepError::new("no body"))?;
            Ok(outer.with("body", [raw]).with("body/0", real))
        },
    ];
    for (index, step) in faulty.into_iter().enumerate() {
        let refusal = check(step).expect_err("the block is lost");
        assert_eq!(
            refusal.codes_and_pointers(),
            ["nightfire.upgrade_lost_block /body/0"],
            "step {index}"
        );
    }
}

/// A block costs the same to refuse however many types there are and however
/// much more is wrong.
#[test]
fn refusing_content_does_not_grow_with_the_catalogue() {
    let catalogue = |unrelated: usize| {
        let only = |name: &str| required("body", children(name).min(0));
        let mut builder = Catalogue::starter()
            .document(document("demo.lesson").version(1, [required("body", children(FLOW))]))
            // Named to sort after the rest, where a scan would meet it last.
            .add(
                block("demo.zed")
                    .group(FLOW)
                    .version(1, [only("demo.zed-only")]),
            )
            .add(block("demo.zed-only").version(1, []));
        for number in 0..unrelated {
            let nest = block(&format!("demo.nest-{number}")).group(FLOW);
            builder = builder.add(nest.version(1, [only("demo.zed-only")]));
        }
        builder.build().expect("the declarations fit together")
    };
    let (small, large) = (catalogue(0), catalogue(160));
    let lookups = |catalogue: &Catalogue, wrong: &Value, count: usize| {
        let quote = json!({ "type": "quote@1", "body": vec![wrong; count] });
        let stored = lesson(json!(vec![quote; 16])).to_string();
        LOOKUPS.with(|count| count.set(0));
        let refusal = catalogue.check_bytes(stored.as_bytes());
        let refusal = refusal.expect_err("every block is wrong");
        assert_eq!((refusal.causes.len(), refusal.truncated), (64, true));
        LOOKUPS.with(std::cell::Cell::get)
    };
    let misplaced = json!({ "type": "demo.zed@1", "body": [{ "type": "rule@1" }] });
    let misshapen = json!({ "type": "demo.zed@1", "body": "A" });
    let absent = json!({ "type": "demo.zed@1" });
    for wrong in [&misplaced, &misshapen, &absent] {
        let few = lookups(&small, wrong, 100);
        assert_eq!(few, lookups(&small, wrong, 1_000), "{wrong}");
        assert_eq!(few, lookups(&large, wrong, 100), "{wrong}");
        assert_eq!(few, lookups(&large, wrong, 1_000), "{wrong}");
    }
}

/// A narrowed root costs nothing for the types it leaves out, and no message
/// suggests one of them.
#[test]
fn a_narrowed_root_never_meets_what_it_leaves_out() {
    let catalogue = |excluded: usize| {
        let narrowed = document("demo.lesson")
            .version(1, [required("body", children(FLOW))])
            .allow(["math", "quote"]);
        let mut builder = Catalogue::starter().document(narrowed);
        for number in 0..excluded {
            // Each sorts before "math", in the group and out of it.
            let grouped = block(&format!("demo.in-{number}")).group(FLOW);
            let alone = block(&format!("demo.out-{number}"));
            builder = builder.add(grouped.version(1, []));
            builder = builder.add(alone.version(1, []));
        }
        builder.build().expect("the declarations fit together")
    };
    let (small, large) = (catalogue(0), catalogue(160));
    let refused = |catalogue: &Catalogue, body: &Value| {
        // Built outside the count, as a host does once.
        let field = field(children(FLOW)).allow(["math", "quote"]);
        let field = catalogue.field(field).expect("the field is valid");
        let document = lesson(body.clone()).to_string();
        LOOKUPS.with(|count| count.set(0));
        let refusals = [
            catalogue.check_bytes(document.as_bytes()),
            catalogue.check_field(&field, body.to_string().as_bytes()),
        ];
        let details = refusals.map(|refusal| {
            let refusal = refusal.expect_err("the block is not allowed");
            refusal.causes[0].detail.clone().expect("a fix")
        });
        (details, LOOKUPS.with(std::cell::Cell::get))
    };
    for (body, fix) in [
        (
            json!([{ "type": "rule@1" }]),
            "This content doesn't allow rule anywhere. This place takes \"math\", \"quote\".",
        ),
        (
            json!([{ "type": "quote@1", "body": "A" }]),
            "\"body\" holds an array of blocks, such as [{ \"type\": \"math@1\", … }].",
        ),
    ] {
        let (details, lookups) = refused(&small, &body);
        assert_eq!(details, [fix, fix]);
        assert_eq!(refused(&large, &body), (details, lookups), "{body}");
    }
}

/// Every example a refusal gives passes the check that gave it, whatever the
/// root leaves out and however few levels are left.
#[test]
fn an_example_passes_where_it_is_given() {
    let quoted = block("demo.quoted").version(1, [required("body", children("quote"))]);
    let catalogue = Catalogue::starter()
        .add(quoted)
        .build()
        .expect("the declarations fit together");
    let text = || children(FLOW);
    let short = || field(parts([optional("body", text())]).short("body"));
    let long = |name: &str| field(parts([required("body", children(name))]));
    let titled = |title: crate::Inline, body: crate::Children| {
        field(parts([required("title", title), optional("body", body)]))
    };
    let array = "This field holds an array of parts";
    let blocks = "This field holds an array of blocks";
    let part = "Write this as an object, such as";
    for (field, content, detail) in [
        // A short part, and one with no level or no paragraph for its string.
        (
            short(),
            json!("A"),
            format!("{array}, such as [\"Plain text\"]."),
        ),
        (
            short(),
            json!([1]),
            "Write an object or a string here.".into(),
        ),
        (
            short().max_depth(1),
            json!("A"),
            format!("{array}, such as [\"Plain text\"]."),
        ),
        (
            short().max_depth(0),
            json!("A"),
            format!("{array}, such as [{{}}]."),
        ),
        (
            short().max_depth(0),
            json!([1]),
            "Write an object here.".into(),
        ),
        (
            short().allow(["code"]),
            json!("A"),
            format!("{array}, such as [{{ \"body\": [{{ \"type\": \"code@1\", … }}] }}]."),
        ),
        (
            short().allow(["rule"]),
            json!("A"),
            format!("{array}, such as [{{ \"body\": [{{ \"type\": \"rule@1\" }}] }}]."),
        ),
        // A body whose blocks the root leaves out, or that can never be finished.
        (
            short().allow(["demo.quoted"]),
            json!("A"),
            format!("{array}, such as [{{}}]."),
        ),
        (
            short().allow(["quote"]),
            json!("A"),
            format!("{array}, such as [{{}}]."),
        ),
        (
            titled(inline(), text()).max_depth(0),
            json!("A"),
            format!("{array}, such as [{{ \"title\": \"Plain text\" }}]."),
        ),
        // A required body, and one that may be empty.
        (long("quote").max_depth(1), json!("A"), format!("{array}.")),
        (
            long("quote").max_depth(2),
            json!("A"),
            format!("{array}, such as [{{ \"body\": [{{ \"type\": \"quote@1\", … }}] }}]."),
        ),
        (
            field(parts([required("body", text().min(0))])).max_depth(0),
            json!("A"),
            format!("{array}, such as [{{ \"body\": [] }}]."),
        ),
        // Blocks alone.
        (
            field(text()),
            json!("A"),
            format!("{blocks}, such as [\"Plain text\"]. Write [\"A\"]."),
        ),
        (field(text()).max_depth(0), json!("A"), format!("{blocks}.")),
        (field(text()).max_depth(0), json!({}), format!("{blocks}.")),
        (
            field(text().min(0)).max_depth(0),
            json!("A"),
            format!("{blocks}, such as []."),
        ),
        (
            field(text().min(2)),
            json!("A"),
            format!("{blocks}, such as [\"Plain text\", …]."),
        ),
        (
            field(children("quote")).max_depth(2),
            json!("A"),
            format!("{blocks}, such as [{{ \"type\": \"quote@1\", … }}]."),
        ),
        // A string in place of a part with no short form.
        (
            long(FLOW),
            json!(["A"]),
            "Write this as the object { \"body\": [\"A\"] }.".into(),
        ),
        (
            long(FLOW).max_depth(0),
            json!(["A"]),
            "Write this as an object.".into(),
        ),
        (
            titled(inline(), text()).max_depth(0),
            json!(["A"]),
            "Write this as the object { \"title\": \"A\" }.".into(),
        ),
        (
            field(parts([
                required("title", plain().min(5)),
                optional("body", text()),
            ])),
            json!(["A"]),
            format!("{part} {{ \"title\": \"Plain text\" }}."),
        ),
        (
            field(parts([
                required("title", plain().max(5)),
                required("on", integer(1..=2)),
            ])),
            json!(["A"]),
            format!("{part} {{ \"title\": …, \"on\": … }}."),
        ),
        // The long form of a short part, where the string can't go either.
        (
            short().max_depth(0),
            json!([{ "body": ["A"] }]),
            "Blocks nest at most 0 deep here. Move this block out.".into(),
        ),
        (
            short().allow(["code"]),
            json!([{ "body": ["A"] }]),
            "This content doesn't allow paragraph anywhere. This place takes \"code\".".into(),
        ),
        (
            short().allow(["code"]),
            json!([{ "body": [1] }]),
            "A block is an object with a \"type\".".into(),
        ),
        (
            short().allow(["code"]),
            json!([{ "body": [{}] }]),
            "Name this block with \"type\": \"name@version\".".into(),
        ),
        (
            short(),
            json!([{ "body": [1] }]),
            "A block is an object with a \"type\", or a string for a plain paragraph.".into(),
        ),
        (
            short(),
            json!([{ "body": [{}] }]),
            "Name this block with \"type\": \"name@version\", or write a plain paragraph as a \
             string."
                .into(),
        ),
    ] {
        let field = catalogue.field(field).expect("the field is valid");
        let check = |content: &Value| {
            let checked = catalogue.check_field(&field, content.to_string().as_bytes());
            checked.map(drop)
        };
        let refusal = check(&content).expect_err("the content is wrong");
        assert_eq!(
            refusal.causes[0].detail.as_ref(),
            Some(&detail),
            "{content}"
        );

        // Only an author can finish these two, so write what "…" stands for.
        let detail = detail
            .replace("\"code@1\", …", "\"code@1\", \"text\": \"a\"")
            .replace("\"quote@1\", …", "\"quote@1\", \"body\": [\"a\"]")
            .replace("\"Plain text\", …", "\"Plain text\", \"b\"")
            .replace("\"title\": …, \"on\": …", "\"title\": \"a\", \"on\": 1");
        for (before, inside_array) in [
            (", such as [", false),
            (" Write [", false),
            ("object, such as {", true),
            ("the object {", true),
        ] {
            let Some(at) = detail.find(before) else {
                continue;
            };
            let from = &detail[at + before.len() - 1..];
            let mut values = serde_json::Deserializer::from_str(from).into_iter::<Value>();
            let example = values.next().and_then(Result::ok).expect("an example");
            let example = if inside_array {
                json!([example])
            } else {
                example
            };
            assert_eq!(check(&example), Ok(()), "{detail}");
        }
    }
}

/// Nothing is looked at once a refusal is full, in any later field or rule.
#[test]
fn a_full_refusal_stops_checking() {
    let runs = Arc::new(AtomicUsize::new(0));
    let watched = || {
        let runs = Arc::clone(&runs);
        opaque(move |_| {
            runs.fetch_add(1, Ordering::Relaxed);
            Ok(())
        })
    };
    let ruled = Arc::clone(&runs);
    let many = block("demo.many")
        .group(FLOW)
        .version(1, [])
        .rule(1, |_, findings| {
            for _ in 0..65 {
                findings.refuse("demo.wrong", "", "It always is.");
            }
        })
        .rule(1, move |_, _| {
            ruled.fetch_add(1, Ordering::Relaxed);
        });
    let outer = block("demo.outer").group(FLOW).version(
        1,
        [
            required("body", children(FLOW)),
            required(
                "later",
                variants([("raw", vec![required("raw", watched())])]),
            ),
            required("parts", parts([required("raw", watched())])),
            required("line", inline().accepts(["demo.raw"])),
        ],
    );
    let catalogue = Catalogue::starter()
        .add(many)
        .add(outer)
        .add(block("demo.raw").version(1, [required("raw", watched())]))
        .document(document("demo.lesson").version(1, [required("body", children(FLOW))]))
        .build()
        .expect("the declarations fit together");
    let outer = |body: Value| {
        lesson(json!([{
            "type": "demo.outer@1",
            "body": body,
            "later": { "kind": "raw", "raw": 1 },
            "parts": [{ "raw": 1 }],
            "line": [{ "type": "demo.raw@1", "raw": 1 }]
        }]))
    };
    let check = |content: Value| {
        runs.store(0, Ordering::Relaxed);
        let result = catalogue.check_bytes(content.to_string().as_bytes());
        (result.is_ok(), runs.load(Ordering::Relaxed))
    };
    assert_eq!(check(outer(json!(["A"]))), (true, 3));
    let wrong = |count| outer(json!(vec![json!({ "type": "heading@1" }); count]));
    assert_eq!(check(wrong(64)), (false, 3));
    assert_eq!(check(wrong(65)), (false, 0));
    assert_eq!(check(outer(json!([{ "type": "demo.many@1" }]))), (false, 0));
}

/// Each block's own step fails, and the refusal still stops at its last cause.
#[test]
fn failing_steps_stop_with_the_refusal() {
    let runs = Arc::new(AtomicUsize::new(0));
    let counted = Arc::clone(&runs);
    let fails = block("demo.fails")
        .group(FLOW)
        .version(1, [])
        .version(2, [])
        .upgrade(1, move |_| {
            counted.fetch_add(1, Ordering::Relaxed);
            Err(StepError::new("it always does"))
        });
    let catalogue = Catalogue::starter()
        .add(fails)
        .document(document("demo.lesson").version(1, [required("body", children(FLOW))]))
        .build()
        .expect("the declarations fit together");
    let stored = lesson(json!(vec![json!({ "type": "demo.fails@1" }); 1_000])).to_string();
    let refusal = catalogue.check_bytes(stored.as_bytes());
    let refusal = refusal.expect_err("every step fails");
    assert_eq!((refusal.causes.len(), refusal.truncated), (64, true));
    assert_eq!(runs.load(Ordering::Relaxed), 65);
}

trait Summary {
    fn codes_and_pointers(&self) -> Vec<String>;
}

impl Summary for crate::Refusal {
    fn codes_and_pointers(&self) -> Vec<String> {
        let codes = self.codes().into_iter().zip(self.pointers());
        codes
            .map(|(code, pointer)| format!("{code} {pointer}"))
            .collect()
    }
}

/// A small fixed sequence, so a failure repeats.
struct Dice(u64);

impl Dice {
    fn roll(&mut self, sides: u64) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0 % sides
    }

    fn some<T>(&mut self, most: u64, make: impl Fn(&mut Self) -> T) -> Vec<T> {
        (0..=self.roll(most)).map(|_| make(self)).collect()
    }

    /// Text that says something, written in any of its forms.
    fn text(&mut self) -> Value {
        let pieces = |dice: &mut Self| match dice.roll(7) {
            0 => json!(""),
            1 => json!({ "text": "b", "styles": [] }),
            2 => json!({ "text": "c", "styles": ["emphasis", "strong"] }),
            3 => json!({ "text": "d", "styles": ["strong", "emphasis", "strong"] }),
            4 => json!({ "link": "/a", "text": [{ "text": "e" }, ""] }),
            5 => json!({ "break": true }),
            _ => json!("a"),
        };
        if self.roll(3) == 0 {
            return json!("plain");
        }
        let mut text = self.some(4, pieces);
        text.push(json!("end"));
        text.into()
    }

    /// An object with `fields`, and some fields that say nothing.
    fn padded(&mut self, mut fields: Value, empties: &[(&str, Value)]) -> Value {
        for (name, empty) in empties {
            if self.roll(2) == 0 {
                fields[name] = empty.clone();
            }
        }
        fields
    }

    fn blocks(&mut self, depth: u64) -> Value {
        self.some(3, |dice| dice.block(depth)).into()
    }

    fn block(&mut self, depth: u64) -> Value {
        let nothing = Value::Null;
        match self.roll(if depth == 0 { 3 } else { 6 }) {
            0 => json!("string"),
            1 => {
                let text = self.text();
                self.padded(
                    json!({ "type": "paragraph@1", "text": text }),
                    &[("id", json!(""))],
                )
            }
            2 => json!({ "type": "heading@1", "level": 2, "text": self.text() }),
            3 => {
                let items = self.some(3, |dice| {
                    let body = dice.blocks(depth - 1);
                    dice.padded(json!({ "body": body }), &[("id", Value::Null)])
                });
                let empties = [
                    ("ordered", json!(false)),
                    ("start", json!(1)),
                    ("loose", nothing),
                ];
                self.padded(json!({ "type": "list@1", "items": items }), &empties)
            }
            4 => {
                let cell = |dice: &mut Self| {
                    let body = dice.blocks(depth - 1);
                    let empties = [("colspan", json!(1)), ("borders", json!([]))];
                    dice.padded(json!({ "body": body }), &empties)
                };
                let rows = [
                    [cell(self), json!({ "body": [] })],
                    [cell(self), cell(self)],
                ];
                let rows = rows.map(|cells| json!({ "cells": cells }));
                self.padded(
                    json!({ "type": "table@1", "rows": rows }),
                    &[("caption", json!([""]))],
                )
            }
            _ => json!({ "type": "quote@1", "body": self.blocks(depth - 1) }),
        }
    }
}

/// However content is written, tidying it gives the form the checker takes.
#[test]
fn whatever_tidy_writes_passes() {
    let catalogue = with_paragraph_2();
    let mut dice = Dice(0x9e37_79b9_7f4a_7c15);
    for _ in 0..400 {
        let written = lesson(dice.blocks(4));
        let tidied = catalogue.tidy(written.clone());
        assert_eq!(catalogue.tidy(tidied.clone()), tidied, "{written}");
        let checked = catalogue
            .check_bytes(tidied.to_string().as_bytes())
            .unwrap_or_else(|refusal| panic!("{}: {written}", json!(refusal)));
        assert_eq!(checked.stored(), &tidied);

        // Anything the checker takes is already in that form.
        let passes = catalogue
            .check_bytes(written.to_string().as_bytes())
            .is_ok();
        assert_eq!(passes, written == tidied, "{written}");
    }
}
