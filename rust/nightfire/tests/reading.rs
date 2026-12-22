use nightfire::{
    block, children, document, field, inline, markdown, optional, parts, plain, required, variants,
    Catalogue, Code, Item, FLOW, LINK_ROLE,
};
use serde_json::{json, Value};

#[test]
fn cache_identity_includes_how_the_content_was_read() {
    let catalogue = Catalogue::starter().build().unwrap();
    let inline = catalogue.field(field(inline())).unwrap();
    let markdown = catalogue.field(field(markdown())).unwrap();
    let stored = br#""**Hello**""#;
    let literal = catalogue.check_field(&inline, stored).unwrap();
    let parsed = catalogue.check_field(&markdown, stored).unwrap();
    assert_eq!(literal.digest(""), parsed.digest(""));
    assert_ne!(literal.cache_key("app-1"), parsed.cache_key("app-1"));
    assert_eq!(
        literal.read(),
        json!({
            "read": "nightfire.read@1",
            "fields": {"root":"inline"},
            "content":"**Hello**"
        })
    );
    assert_eq!(
        parsed.read(),
        json!({
            "read":"nightfire.read@1",
            "fields":{"root":"blocks","paragraph@1":[["text","inline"]]},
            "content":[{"type":"paragraph@1","text":[{"text":"Hello","styles":["strong"]}]}]
        })
    );
    assert_ne!(parsed.cache_key("app-1"), parsed.cache_key("app-2"));
    let narrow = catalogue
        .field(field(nightfire::markdown().max(42)))
        .unwrap();
    let limited = catalogue.check_field(&narrow, stored).unwrap();
    assert_eq!(parsed.read(), limited.read());
    assert_ne!(parsed.cache_key("app-1"), limited.cache_key("app-1"));

    let other = Catalogue::starter()
        .add(block("demo.extra").version(1, [optional("note", plain())]))
        .build()
        .unwrap();
    let field = other.field(field(nightfire::markdown())).unwrap();
    let replaced = other.check_field(&field, stored).unwrap();
    assert_eq!(parsed.read(), replaced.read());
    assert_ne!(parsed.cache_key("app-1"), replaced.cache_key("app-1"));
}

#[test]
fn walker_media_ordinals_and_reading_fields_follow_the_declarations() {
    let card = block("demo.card").group(FLOW).version(
        1,
        [required(
            "body",
            parts([required(
                "display",
                variants([
                    (
                        "note",
                        [required("title", inline()), required("words", markdown())],
                    ),
                    (
                        "caption",
                        [required("words", markdown()), required("title", inline())],
                    ),
                ]),
            )]),
        )],
    );
    let catalogue = Catalogue::starter()
        .add(card)
        .document(document("demo.page").version(1, [required("body", children(FLOW))]))
        .build()
        .unwrap();
    let stored = json!({"schema":"demo.page@1","body":[
        {"type":"demo.card@1","id":"card","body":[{"display":{
            "kind":"note","title":"A note","words":"![A](media:same)\n\n[File](media:same) [Site](/path)."
        }}]},
        {"type":"markdown@1","text":"- ![B](media:other)\n"}
    ]});
    let bytes = stored.to_string();
    let checked = catalogue.check_bytes(bytes.as_bytes()).unwrap();
    assert_eq!(checked.current(), &stored);
    let walking = checked.walk();
    let media: Vec<_> = walking
        .iter()
        .filter_map(|visit| match visit.item {
            Item::Media { id, role } => Some((
                id,
                role,
                visit.pointer.as_str(),
                visit.locator(),
                visit.markdown_media,
            )),
            _ => None,
        })
        .collect();
    assert_eq!(
        media,
        [
            (
                "same",
                "image",
                "/body/0/body/0/display/words",
                "card#/body/0/display/words#0".to_owned(),
                Some(0)
            ),
            (
                "same",
                LINK_ROLE,
                "/body/0/body/0/display/words",
                "card#/body/0/display/words#1".to_owned(),
                Some(1)
            ),
            (
                "other",
                "image",
                "/body/1/text",
                "#/body/1/text#0".to_owned(),
                Some(0)
            ),
        ]
    );
    assert!(walking
        .iter()
        .any(|visit| visit.item == Item::Link("/path")));
    assert!(walking
        .iter()
        .any(|visit| matches!(visit.item, Item::Block { name: "image", .. })));
    let read = checked.read();
    assert_eq!(read["fields"]["demo.page@1"], json!([["body", "blocks"]]));
    assert_eq!(
        read["fields"]["demo.card@1"],
        json!([[
            "body",
            [["display", {"variants": {
                "note": [["title", "inline"], ["words", "blocks"]],
                "caption": [["words", "blocks"], ["title", "inline"]]
            }}]]
        ]])
    );
    assert_eq!(read["fields"]["markdown@1"], json!([["text", "blocks"]]));
    assert_eq!(
        read["fields"]["list@1"],
        json!([["items", [["body", "blocks"]]]])
    );
    assert_eq!(
        read["content"]["body"][0]["body"][0]["display"]["words"][0]["type"],
        "image@1"
    );
}

#[test]
fn parsed_blocks_are_subject_to_the_roots_rules() {
    let catalogue = Catalogue::starter().build().unwrap();
    let limited = catalogue
        .field(field(markdown()).allow(["paragraph"]))
        .unwrap();
    let refusal = catalogue
        .check_field(&limited, br#""![A](media:a)""#)
        .unwrap_err();
    assert_eq!(refusal.causes[0].code, Code::NotAccepted);
    assert_eq!(refusal.causes[0].pointer, "");

    let shallow = catalogue.field(field(markdown()).max_depth(1)).unwrap();
    let refusal = catalogue
        .check_field(&shallow, br#""> quote""#)
        .unwrap_err();
    assert_eq!(refusal.causes[0].code, Code::DepthExceeded);

    let any = catalogue.field(field(markdown())).unwrap();
    let refusal = catalogue
        .check_field(&any, br#""[missing](#missing)""#)
        .unwrap_err();
    assert_eq!(refusal.causes[0].code, Code::ReferenceMissing);
    assert_eq!(refusal.causes[0].pointer, "");
}

#[test]
fn stored_markdown_is_walked_and_upgraded_markdown_is_read() {
    let catalogue = Catalogue::starter()
        .add(
            block("demo.note")
                .group(FLOW)
                .version(1, [required("text", markdown())])
                .version(2, [required("body", markdown())])
                .upgrade(1, |mut content| {
                    content.take("text")?;
                    content.set("body", "**After**");
                    Ok(content)
                }),
        )
        .document(document("demo.page").version(1, [required("body", children(FLOW))]))
        .build()
        .unwrap();
    let doc =
        br#"{"schema":"demo.page@1","body":[{"type":"demo.note@1","text":"[Before](media:old)"}]}"#;
    let checked = catalogue.check_bytes(doc).unwrap();
    assert_eq!(checked.current()["body"][0]["body"], "**After**");
    assert_eq!(
        checked.read()["fields"]["demo.note@2"],
        json!([["body", "blocks"]])
    );
    assert_eq!(checked.read()["fields"]["demo.note@1"], Value::Null);
    assert_eq!(
        checked.read()["content"]["body"][0]["body"][0]["text"],
        json!([{"text":"After","styles":["strong"]}])
    );
    assert!(checked
        .walk()
        .iter()
        .any(|visit| visit.locator() == "#/body/0/text#0"));
}

fn next(state: &mut u32) -> usize {
    *state ^= *state << 13;
    *state ^= *state >> 17;
    *state ^= *state << 5;
    *state as usize
}

#[test]
fn a_line_break_reads_as_the_space_it_displays_as() {
    let catalogue = Catalogue::starter().build().unwrap();
    let field = catalogue.field(field(markdown())).unwrap();
    // The letter keeps a mark after the break from starting a block.
    let tokens = [
        "a", "a", "*", "**", "_", "~~", "`", "[", "](/a)", "\nb", "\nb",
    ];
    let read = |text: &str| {
        let bytes = serde_json::to_vec(text).unwrap();
        let checked = catalogue.check_field(&field, &bytes);
        checked.map(|checked| checked.read()).ok()
    };
    let mut state = 80_u32;
    for case in 0..5_000 {
        let text: String = (0..3 + case % 20)
            .map(|_| tokens[next(&mut state) % tokens.len()])
            .collect();
        let text = format!("a{text}");
        assert_eq!(read(&text), read(&text.replace('\n', " ")), "{text:?}");
    }
}

#[test]
fn arbitrary_markdown_can_refuse_without_panicking() {
    let catalogue = Catalogue::starter().build().unwrap();
    let blocks = catalogue.field(field(children(FLOW).min(0))).unwrap();
    let field = catalogue.field(field(markdown().min(0))).unwrap();
    let alphabet = [
        'a', '&', '*', '<', '>', '$', '%', '.', '[', ']', '(', ')', '!', '\\', ':', '\x60', '~',
        '#', '|', '-', '+', '0', ' ', '\n', '\t', 'é', '💶', '\u{e000}', '\u{e001}',
    ];
    let mut state = 21758_u32;
    for case in 0..5_000 {
        let text: String = (0..case % 160)
            .map(|_| alphabet[next(&mut state) % alphabet.len()])
            .collect();
        let bytes = serde_json::to_vec(&text).unwrap();
        if let Ok(checked) = catalogue.check_field(&field, &bytes) {
            assert_eq!(checked.stored(), &Value::String(text));
            let read = checked.read();
            assert_eq!(read["read"], "nightfire.read@1");
            let tidied = catalogue.tidy_field(&blocks, read["content"].clone());
            assert_eq!(tidied, read["content"]);
            let _visits = checked.walk();
        }
    }
    for text in [
        "> ".repeat(1000),
        "![".repeat(1000) + "a" + &"](media:id)".repeat(1000),
    ] {
        let result = catalogue.check_field(&field, &serde_json::to_vec(&text).unwrap());
        assert!(result.is_err());
    }
}
