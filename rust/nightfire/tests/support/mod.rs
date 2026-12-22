//! The invented declarations fixtures v2 are written against.

use nightfire::{
    block, children, choice, document, field, flag, inline, integer, link, markdown, opaque,
    optional, parts, plain, reference, required, set, to_block, to_part, variants, BlockType,
    Catalogue, CatalogueBuilder, Content, Fields, Id, ReadyField, StepError, FLOW, INLINE,
};

/// The host fields, by the name a fixture's `as` uses.
pub fn host_field(catalogue: &Catalogue, name: &str) -> ReadyField {
    let declared = match name {
        "demo.answer" => field(children(FLOW))
            .allow(["paragraph", "heading", "list", "table"])
            .max_depth(2),
        "demo.words" => field(inline()),
        "demo.note" => field(inline().min(0)),
        "demo.pair" => field(inline().min(2)),
        "demo.name" => field(plain().max(20)),
        "demo.markdown" => field(markdown().min(0)),
        other => panic!("no host field is called {other}"),
    };
    catalogue.field(declared).expect("the host field is valid")
}

pub fn catalogue() -> Catalogue {
    let blocks = [
        tip(),
        columns(),
        steps(),
        pick(),
        enter(),
        compare(),
        checklist(),
        card(),
        sheet(),
        shelf(),
        old(),
    ];
    let mut builder = Catalogue::starter()
        .document(document("demo.lesson").version(1, [required("body", children(FLOW))]))
        .document(
            document("demo.page")
                .version(1, [optional("body", children(FLOW))])
                .allow(["paragraph", "heading", "list", "table", "demo.tip", "quote"])
                .max_depth(4),
        )
        .document(question());
    for block in blocks {
        builder = builder.add(block);
    }
    faulty(builder)
        .build()
        .expect("the declarations fit together")
}

/// Moves its text into a body, and gains a tone.
fn tip() -> BlockType {
    block("demo.tip")
        .group(FLOW)
        .version(1, [required("text", plain().max(200))])
        .version(
            2,
            [
                required("tone", choice(["note", "warning"])),
                required("body", children(FLOW)),
            ],
        )
        .upgrade(1, |mut tip| {
            let text = tip.take("text")?;
            tip.set("tone", "note");
            tip.set("body", [text]);
            Ok(tip)
        })
}

fn columns() -> BlockType {
    let column = [
        required("title", inline()),
        required("body", children(FLOW)),
    ];
    block("demo.columns").group(FLOW).version(
        1,
        [
            required("stem", children(FLOW)),
            required("columns", parts(column).ids(Id::required()).max(3)),
        ],
    )
}

fn steps() -> BlockType {
    let step = [optional("title", plain()), required("body", children(FLOW))];
    block("demo.steps")
        .group(FLOW)
        .version(1, [required("steps", parts(step))])
}

fn pick() -> BlockType {
    block("demo.pick")
        .group(FLOW)
        .ids(Id::required())
        .version(
            1,
            [
                required("label", plain()),
                required("presentation", choice(["radio", "menu"])),
                required("min", integer(0..=20)),
                required("max", integer(1..=20)),
                required(
                    "options",
                    parts([required("label", plain())])
                        .ids(Id::required())
                        .min(2),
                ),
            ],
        )
        .rule(1, |pick, findings| {
            let number = |name: &str| pick.get(name).and_then(|value| value.as_i64());
            if number("min") > number("max") {
                findings.refuse(
                    "demo.pick_range",
                    "/min",
                    "Lower \"min\" to at most \"max\".",
                );
            }
        })
}

fn enter() -> BlockType {
    let number = [
        optional("unit", plain()),
        optional("places", integer(0..=6)),
    ];
    let text = [optional("lines", integer(1..=20).default(1))];
    block("demo.enter")
        .group(INLINE)
        .ids(Id::required().format("lower-case words joined by \"-\"", |id| !id.contains('_')))
        .version(
            1,
            [required(
                "input",
                variants([("number", Vec::from(number)), ("text", Vec::from(text))]),
            )],
        )
}

fn compare() -> BlockType {
    block("demo.compare").group(FLOW).version(
        1,
        [
            required("primary", children(FLOW)),
            required(
                "tokens",
                parts([required("label", plain())]).ids(Id::required()),
            ),
            optional("first", reference(to_part("demo.compare", "tokens"))),
            optional("answer", reference(to_block("demo.enter"))),
            optional("source", link()),
        ],
    )
}

/// A product's own parts with the short form.
fn checklist() -> BlockType {
    let item = [
        optional("text", children("paragraph").max(1)),
        optional("checked", flag()),
    ];
    block("demo.checklist")
        .group(FLOW)
        .version(1, [required("items", parts(item).short("text"))])
}

/// A required field that may be empty.
fn card() -> BlockType {
    block("demo.card").group(FLOW).version(
        1,
        [
            required("title", inline().min(0)),
            required("body", children(FLOW).min(0).max(2)),
            optional("edges", set(["top", "bottom"])),
        ],
    )
}

fn sheet() -> BlockType {
    block("demo.sheet").group(FLOW).version(
        1,
        [required(
            "workbook",
            opaque(|workbook| {
                if workbook
                    .get("sheets")
                    .is_some_and(serde_json::Value::is_array)
                {
                    Ok(())
                } else {
                    Err("Write a workbook with \"sheets\", an array.".to_owned())
                }
            }),
        )],
    )
}

/// Takes only tips, never text.
fn shelf() -> BlockType {
    block("demo.shelf")
        .group(FLOW)
        .version(1, [required("tips", children("demo.tip"))])
}

/// Version 1 is retired.
fn old() -> BlockType {
    block("demo.old")
        .group(FLOW)
        .version(2, [required("text", plain())])
}

/// A document whose own fields changed.
fn question() -> nightfire::Document {
    let part = || parts([required("body", children(FLOW))]).ids(Id::required());
    document("demo.question")
        .ids(Id::required())
        .version(1, [required("sections", part())])
        .version(
            2,
            [
                required("parts", part()),
                required("marks", integer(0..=100)),
            ],
        )
        .upgrade(1, |mut question| {
            let sections = question.take("sections")?;
            question.set("parts", sections);
            question.set("marks", 0);
            Ok(question)
        })
}

type Step = fn(Fields) -> Result<Fields, StepError>;

fn paragraph(text: &str) -> Content {
    Content::block(
        "paragraph@1",
        Fields::new().with(
            "text",
            [
                Content::from(text),
                Fields::new().with("break", true).into(),
            ],
        ),
    )
}

/// Blocks named for what the step from `@1` to `@2` does to their body.
fn faulty(mut builder: CatalogueBuilder) -> CatalogueBuilder {
    let steps: [(&str, Step); 8] = [
        ("demo.drops", |mut block| {
            let mut body = block.take("body")?.into_list()?;
            body.pop();
            body.push("Something else".into());
            block.set("body", body);
            Ok(block)
        }),
        ("demo.swaps", |mut block| {
            block.set("body", [paragraph("New")]);
            Ok(block)
        }),
        // What the fixture stores, written out again.
        ("demo.copies", |mut block| {
            block.set("body", [paragraph("Same")]);
            Ok(block)
        }),
        ("demo.wraps", |mut block| {
            let body = block.take("body")?;
            let quote = Content::block("quote@1", Fields::new().with("body", body));
            block.set("body", [quote]);
            Ok(block)
        }),
        ("demo.older", |mut block| {
            let mut body = block.take("body")?.into_list()?;
            let tip = Fields::new().with("text", "Made at version 1");
            body.push(Content::block("demo.tip@1", tip));
            block.set("body", body);
            Ok(block)
        }),
        ("demo.stops", |mut block| {
            block.take("missing")?;
            Ok(block)
        }),
        ("demo.renames", |mut block| {
            block.set("id", "another");
            Ok(block)
        }),
        ("demo.labels", |mut block| {
            let body = block.take("body")?;
            let quote = Fields::new().with("id", "new-quote").with("body", body);
            block.set("body", [Content::block("quote@1", quote)]);
            Ok(block)
        }),
    ];
    for (name, step) in steps {
        builder = builder.add(
            block(name)
                .group(FLOW)
                .version(1, [required("body", children(FLOW))])
                .version(2, [required("body", children(FLOW))])
                .upgrade(1, step),
        );
    }
    builder
        .add(mended())
        .add(moves())
        .add(hides())
        .add(measure())
        .add(measures())
        .add(buries())
        .add(speaks())
        .add(writes())
        .add(nests())
        .add(endless())
}

/// The first step breaks version 2, and the second would hide it.
fn mended() -> BlockType {
    block("demo.mended")
        .group(FLOW)
        .version(1, [required("size", integer(1..=9))])
        .version(2, [required("size", integer(1..=9))])
        .version(3, [required("size", integer(1..=9))])
        .upgrade(1, |mut block| {
            block.set("size", 10);
            Ok(block)
        })
        .upgrade(2, |mut block| {
            block.set("size", 9);
            Ok(block)
        })
}

/// Moves blocks out of a list, a sentence and a part, through two steps.
fn moves() -> BlockType {
    let row = || parts([optional("body", children(FLOW)), optional("note", plain())]);
    block("demo.moves")
        .group(FLOW)
        .version(1, [required("rows", row()), required("line", inline())])
        .version(
            2,
            [
                required("cells", row().short("body")),
                required("line", inline()),
            ],
        )
        .version(
            3,
            [
                required("items", row().short("body")),
                required("end", inline()),
            ],
        )
        .upgrade(1, |mut block| {
            let rows = block.take("rows")?;
            block.set("cells", rows);
            Ok(block)
        })
        .upgrade(2, |mut block| {
            let cells = block.take("cells")?;
            block.set("items", cells);
            let line = block.take("line")?;
            block.set("end", line);
            Ok(block)
        })
}

/// Puts its blocks in JSON another format owns, where nothing would read them.
fn hides() -> BlockType {
    block("demo.hides")
        .group(FLOW)
        .version(1, [required("body", children(FLOW))])
        .version(2, [required("saved", opaque(|_| Ok(())))])
        .upgrade(1, |mut block| {
            let body = block.take("body")?;
            block.set("saved", body);
            Ok(block)
        })
}

/// Its step forgets what it held.
fn measure() -> BlockType {
    block("demo.measure")
        .group(FLOW)
        .version(1, [required("value", opaque(|_| Ok(())))])
        .version(2, [])
        .upgrade(1, |mut block| {
            block.take("value")?;
            Ok(block)
        })
}

/// Makes a block no stored content could hold, which that block's step would hide.
fn measures() -> BlockType {
    block("demo.measures")
        .group(FLOW)
        .version(1, [])
        .version(2, [required("body", children(FLOW))])
        .upgrade(1, |mut block| {
            let half = Content::Json(serde_json::json!(0.5));
            let measure = Fields::new().with("value", half);
            block.set("body", [Content::block("demo.measure@1", measure)]);
            Ok(block)
        })
}

/// Nests too deep, then takes it all away.
fn buries() -> BlockType {
    block("demo.buries")
        .group(FLOW)
        .version(1, [])
        .version(2, [required("body", children(FLOW))])
        .version(3, [])
        .upgrade(1, |mut block| {
            let deep = (0..32).fold(Content::from("Deep"), |inner, _| {
                Content::block("quote@1", Fields::new().with("body", [inner]))
            });
            block.set("body", [deep]);
            Ok(block)
        })
        .upgrade(2, |mut block| {
            block.take("body")?;
            Ok(block)
        })
}

/// Moves paragraphs into a sentence, where a string is only words.
fn speaks() -> BlockType {
    block("demo.speaks")
        .group(FLOW)
        .version(1, [required("body", children("paragraph"))])
        .version(2, [required("line", inline().accepts(["paragraph"]))])
        .upgrade(1, |mut block| {
            let body = block.take("body")?;
            block.set("line", body);
            Ok(block)
        })
}

/// Moves paragraphs out of a sentence.
fn writes() -> BlockType {
    block("demo.writes")
        .group(FLOW)
        .version(1, [required("line", inline().accepts(["paragraph"]))])
        .version(2, [required("body", children("paragraph"))])
        .upgrade(1, |mut block| {
            let line = block.take("line")?;
            block.set("body", line);
            Ok(block)
        })
}

/// Both steps wrap the body, so the second is given a block the first made. The
/// rule proves it sees whole blocks.
fn nests() -> BlockType {
    let wrap = |mut block: Fields| {
        let body = block.take("body")?;
        let wraps = Content::block("demo.wraps@1", Fields::new().with("body", body));
        block.set("body", [wraps]);
        Ok(block)
    };
    let body = || [required("body", children(FLOW))];
    block("demo.nests")
        .group(FLOW)
        .version(1, body())
        .version(2, body())
        .version(3, body())
        .upgrade(1, wrap)
        .upgrade(2, wrap)
        .rule(3, |block, findings| {
            let text = serde_json::Value::from(block.clone()).to_string();
            if text.contains("sealed") {
                findings.refuse("demo.sealed", "", "A rule saw a seal.");
            }
        })
}

/// Each step makes two more of itself.
fn endless() -> BlockType {
    block("demo.endless")
        .group(FLOW)
        .version(1, [required("body", children(FLOW))])
        .version(2, [required("body", children(FLOW))])
        .upgrade(1, |mut block| {
            let more = || {
                let body = Fields::new().with("body", ["More"]);
                Content::block("demo.endless@1", body)
            };
            let mut body = block.take("body")?.into_list()?;
            body.extend([more(), more()]);
            block.set("body", body);
            Ok(block)
        })
}
