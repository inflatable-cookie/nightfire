//! Writes content in its one canonical form.
//!
//! It follows the same declarations as the checker. Whatever it doesn't
//! recognise stays as it is, for the checker to refuse.

use serde_json::{Map, Value};

use crate::{
    catalogue::Catalogue,
    check::short_part,
    declare::{Decl, Field, Kind, Owner, Version},
    shape::{canonical_words, says_nothing},
    syntax::{self, STYLES},
};

pub(crate) fn document(catalogue: &Catalogue, value: &mut Value) {
    let Value::Object(map) = value else { return };
    let written = map.get(Owner::Document.key()).and_then(Value::as_str);
    let Some((name, number)) = written.and_then(syntax::parse_type) else {
        return;
    };
    let decl = catalogue.documents.get(name).map(|document| &document.decl);
    if let Some((decl, version)) = decl.and_then(|decl| Some((decl, decl.version(number)?))) {
        versioned(catalogue, decl, version, map);
    }
}

pub(crate) fn field(catalogue: &Catalogue, kind: &Kind, value: &mut Value) {
    match (kind, value) {
        (Kind::Inline(_), value) => inline(catalogue, value),
        (Kind::Set(set), value) => words(&set.words, value),
        (Kind::Children(_), Value::Array(blocks)) => {
            for value in blocks {
                block(catalogue, value);
                shorten_paragraph(value);
            }
        }
        (Kind::Parts(rule), Value::Array(parts)) => {
            for part in parts {
                let Value::Object(map) = part else { continue };
                drop_empty_id(map, rule.ids.required);
                fields(catalogue, &rule.fields, map);
                let short = rule.short.as_ref();
                let words = short.and_then(|short| short_part(short, map));
                if let Some(words) = words.filter(|words| !words.is_empty()) {
                    *part = words.into();
                }
            }
        }
        (Kind::Variants(variants), Value::Object(map)) => {
            let chosen = variants.iter().find(|(kind, _)| {
                map.get("kind")
                    .is_some_and(|written| written == kind.as_str())
            });
            if let Some((_, declared)) = chosen {
                fields(catalogue, declared, map);
            }
        }
        _ => {}
    }
}

/// Tidies a block or document written in `version`.
pub(crate) fn versioned(
    catalogue: &Catalogue,
    decl: &Decl,
    version: &Version,
    map: &mut Map<String, Value>,
) {
    drop_empty_id(map, decl.ids.required);
    fields(catalogue, &version.fields, map);
}

fn fields(catalogue: &Catalogue, fields: &[Field], map: &mut Map<String, Value>) {
    for declared in fields {
        let Some(value) = map.get_mut(&declared.name) else {
            continue;
        };
        field(catalogue, &declared.kind, value);
        if !declared.required && says_nothing(&declared.kind, value).is_some() {
            map.remove(&declared.name);
        }
    }
}

fn drop_empty_id(map: &mut Map<String, Value>, required: bool) {
    let empty = |id: &Value| id.is_null() || id == "";
    if !required && map.get("id").is_some_and(empty) {
        map.remove("id");
    }
}

fn block(catalogue: &Catalogue, value: &mut Value) {
    let Value::Object(map) = value else { return };
    if let Some((decl, version)) = catalogue.block_version(map) {
        versioned(catalogue, decl, version, map);
    }
}

/// Only `paragraph@1` has a short form, whatever its current version is.
fn shorten_paragraph(value: &mut Value) {
    let Value::Object(map) = value else { return };
    if map.len() == 2
        && map
            .get("type")
            .is_some_and(|written| written == "paragraph@1")
    {
        if let Some(Value::String(words)) = map.get_mut("text") {
            if !words.is_empty() {
                *value = Value::String(std::mem::take(words));
            }
        }
    }
}

fn words<S: AsRef<str>>(declared: &[S], value: &mut Value) {
    let ordered = value
        .as_array()
        .and_then(|written| canonical_words(declared, written))
        .map(Value::from);
    if let Some(ordered) = ordered {
        *value = ordered;
    }
}

fn inline(catalogue: &Catalogue, value: &mut Value) {
    let Value::Array(pieces) = value else { return };
    let mut kept: Vec<Value> = Vec::with_capacity(pieces.len());
    for mut piece in pieces.drain(..) {
        piece_in_order(catalogue, &mut piece);
        match (text_of(&piece), kept.last_mut()) {
            (Some(("", _)), _) => {}
            (Some((words, styles)), Some(last))
                if text_of(last).is_some_and(|(_, before)| before == styles) =>
            {
                append(last, words);
            }
            _ => kept.push(piece),
        }
    }
    *value = match kept.as_mut_slice() {
        [] => "".into(),
        [only @ Value::String(_)] => only.take(),
        _ => Value::Array(kept),
    };
}

fn piece_in_order(catalogue: &Catalogue, piece: &mut Value) {
    let Value::Object(map) = piece else { return };
    if map.contains_key("type") {
        block(catalogue, piece);
    } else if map.contains_key("link") {
        if let Some(text) = map.get_mut("text") {
            inline(catalogue, text);
        }
    } else if let Some(Value::String(words)) = map.get("text") {
        let nothing = |styles: &Value| styles.is_null() || *styles == Value::Array(Vec::new());
        let known = map.keys().all(|key| key == "text" || key == "styles");
        if known && map.get("styles").is_none_or(nothing) {
            *piece = words.as_str().into();
        } else if let Some(styles) = map.get_mut("styles") {
            self::words(&STYLES, styles);
        }
    }
}

/// The words and styles of a piece that is only text.
fn text_of(piece: &Value) -> Option<(&str, &[Value])> {
    match piece {
        Value::String(words) => Some((words, &[])),
        Value::Object(map) if map.len() == 2 => {
            let styles = map.get("styles")?.as_array()?;
            Some((map.get("text")?.as_str()?, styles))
        }
        _ => None,
    }
}

fn append(piece: &mut Value, more: &str) {
    let words = match piece {
        Value::Object(map) => map.get_mut("text"),
        other => Some(other),
    };
    if let Some(Value::String(words)) = words {
        words.push_str(more);
    }
}
