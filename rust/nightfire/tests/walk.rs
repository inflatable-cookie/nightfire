//! What the walker finds, in order, and where.

mod support;

use nightfire::{Item, TextStyle, LINK_ROLE};
use serde_json::json;

#[test]
fn visits_everything_in_document_order() {
    let content = json!({ "schema": "demo.lesson@1", "body": [
        { "type": "image@1", "id": "hero", "media": "m-1", "alt": "A chart",
          "caption": ["See ", { "link": "media:m-2", "text": "the data" }] },
        { "type": "table@1", "rows": [{ "id": "row-1", "cells": [
            "Tax due",
            { "body": [{ "type": "download@1", "files": [{ "media": "m-3" }] }], "header": "row" }
        ] }] },
        { "type": "demo.compare@1", "primary": [
            { "type": "paragraph@1", "text": [{ "math": "x^2" }, " is ",
                { "type": "demo.enter@1", "id": "gap", "input": { "kind": "text" } }] }],
          "tokens": [{ "id": "t", "label": "Token" }], "first": "t", "source": "/rules" },
        { "type": "demo.sheet@1", "workbook": { "sheets": [{ "media": "not-ours" }] } }
    ] });
    let catalogue = support::catalogue();
    let checked = catalogue
        .check_bytes(content.to_string().as_bytes())
        .expect("the content passes");
    let block = |name, id| Item::Block {
        name,
        version: 1,
        id,
    };
    let plain = |words| Item::Text(TextStyle::Plain, words);
    let media = |id, role| Item::Media { id, role };
    let expected = [
        (block("image", Some("hero")), "hero#"),
        (media("m-1", "image"), "hero#/media"),
        (plain("A chart"), "hero#/alt"),
        (plain("See "), "hero#/caption/0"),
        (media("m-2", LINK_ROLE), "hero#/caption/1/link"),
        (plain("the data"), "hero#/caption/1/text"),
        (block("table", None), "#/body/1"),
        (block("paragraph", None), "row-1#/cells/0"),
        (plain("Tax due"), "row-1#/cells/0"),
        (block("download", None), "row-1#/cells/1/body/0"),
        (media("m-3", "file"), "row-1#/cells/1/body/0/files/0/media"),
        (block("demo.compare", None), "#/body/2"),
        (block("paragraph", None), "#/body/2/primary/0"),
        (
            Item::Text(TextStyle::Tex, "x^2"),
            "#/body/2/primary/0/text/0/math",
        ),
        (plain(" is "), "#/body/2/primary/0/text/1"),
        (block("demo.enter", Some("gap")), "gap#"),
        (plain("Token"), "t#/label"),
        (Item::Reference("t"), "#/body/2/first"),
        (Item::Link("/rules"), "#/body/2/source"),
        (block("demo.sheet", None), "#/body/3"),
    ];
    let visits = checked.walk();
    let found: Vec<_> = visits
        .iter()
        .map(|visit| (visit.item, visit.locator()))
        .collect();
    let expected: Vec<_> = expected
        .into_iter()
        .map(|(item, locator)| (item, locator.to_owned()))
        .collect();
    assert_eq!(found, expected);
    for visit in &visits {
        assert!(
            content.pointer(&visit.pointer).is_some(),
            "{}",
            visit.pointer
        );
    }
}

#[test]
fn walks_what_is_stored_not_what_it_becomes() {
    let content = json!({ "schema": "demo.lesson@1", "body": [
        { "type": "demo.tip@1", "text": "Stored" }] });
    let catalogue = support::catalogue();
    let checked = catalogue
        .check_bytes(content.to_string().as_bytes())
        .expect("the content passes");
    let items: Vec<_> = checked.walk().into_iter().map(|visit| visit.item).collect();
    assert_eq!(
        items,
        [
            Item::Block {
                name: "demo.tip",
                version: 1,
                id: None
            },
            Item::Text(TextStyle::Plain, "Stored"),
        ]
    );
}

#[test]
fn walks_a_field_from_its_own_root() {
    let catalogue = support::catalogue();
    let field = support::host_field(&catalogue, "demo.words");
    let checked = catalogue
        .check_field(&field, br#"["A ", { "link": "media:f", "text": "file" }]"#)
        .expect("the content passes");
    let locators: Vec<_> = checked
        .walk()
        .iter()
        .map(nightfire::Visit::locator)
        .collect();
    assert_eq!(locators, ["#/0", "#/1/link", "#/1/text"]);
}
