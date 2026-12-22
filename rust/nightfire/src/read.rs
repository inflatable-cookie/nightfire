//! The renderer's view of checked content, and the identity of that view.

use std::collections::BTreeSet;

use nightfire_json::canonical::{canonical_bytes, domain_digest, CanonicalError};
use serde_json::{json, Map, Value};

use crate::{
    admit,
    catalogue::{Catalogue, Root},
    declare::{Field, Kind, TextStyle},
    markdown::Expansions,
    syntax,
    walk::{self, Item},
    Refusal,
};

const READING: &str = "nightfire.read@1";

fn expanded(content: &Value, markdown: &Expansions) -> Value {
    let mut content = content.clone();
    for (pointer, blocks) in markdown {
        if let Some(field) = content.pointer_mut(pointer) {
            *field = blocks.clone();
        }
    }
    content
}

pub(crate) fn check_expanded(content: &Value, markdown: &Expansions) -> Result<(), Refusal> {
    if markdown.is_empty() {
        return Ok(());
    }
    admit::recheck(&expanded(content, markdown)).map_err(|mut refusal| {
        for cause in &mut refusal.causes {
            for (index, _) in cause.pointer.rmatch_indices('/') {
                if markdown.contains_key(&cause.pointer[..index]) {
                    cause.pointer.truncate(index);
                    break;
                }
            }
        }
        refusal
    })
}

pub(crate) fn reading(
    catalogue: &Catalogue,
    root: Root<'_>,
    content: &Value,
    markdown: &Expansions,
) -> Value {
    let mut fields = Map::new();
    match root {
        Root::Document(document) => {
            if let Some(schema) = content["schema"].as_str() {
                if let Some((_, version)) = syntax::parse_type(schema)
                    .and_then(|(name, number)| Some((name, document.decl.version(number)?)))
                {
                    fields.insert(schema.to_owned(), descriptors(&version.fields).into());
                }
            }
        }
        Root::Field(kind, _) => {
            fields.insert(
                "root".to_owned(),
                descriptor(kind).unwrap_or_else(|| json!([])),
            );
        }
    }
    let types: BTreeSet<_> = walk::walk(catalogue, root, content, markdown)
        .into_iter()
        .filter_map(|visit| match visit.item {
            Item::Block { name, version, .. } => Some((name, version)),
            _ => None,
        })
        .collect();
    for (name, number) in types {
        if let Some(version) = catalogue
            .blocks
            .get(name)
            .and_then(|block| block.decl.version(number))
        {
            fields.insert(
                format!("{name}@{number}"),
                descriptors(&version.fields).into(),
            );
        }
    }
    json!({"read": READING, "fields": fields, "content": expanded(content, markdown)})
}

fn descriptors(fields: &[Field]) -> Vec<Value> {
    fields
        .iter()
        .filter_map(|field| Some(json!([field.name, descriptor(&field.kind)?])))
        .collect()
}

fn descriptor(kind: &Kind) -> Option<Value> {
    match kind {
        Kind::Children(_) => Some("blocks".into()),
        Kind::Text(rule) if rule.style == TextStyle::Markdown => Some("blocks".into()),
        Kind::Inline(_) => Some("inline".into()),
        Kind::Parts(parts) => nested(descriptors(&parts.fields)),
        Kind::Variants(variants) => {
            let mut fields = Vec::new();
            for (_, chosen) in variants {
                merge(&mut fields, descriptors(chosen));
            }
            nested(fields)
        }
        _ => None,
    }
}

fn nested(fields: Vec<Value>) -> Option<Value> {
    (!fields.is_empty()).then(|| fields.into())
}

fn merge(into: &mut Vec<Value>, fields: Vec<Value>) {
    for mut field in fields {
        if let Some(existing) = into.iter_mut().find(|existing| existing[0] == field[0]) {
            if let (Some(existing), Some(added)) =
                (existing[1].as_array_mut(), field[1].as_array_mut())
            {
                merge(existing, std::mem::take(added));
            }
        } else {
            into.push(field);
        }
    }
}

pub(crate) fn cache_key(
    catalogue: &Catalogue,
    root: Root<'_>,
    stored: &Value,
    build_id: &str,
) -> Result<String, CanonicalError> {
    let declaration_key = catalogue
        .declaration_key
        .get_or_init(|| declarations(catalogue));
    let declaration_key = declaration_key.as_ref().map_err(Clone::clone)?;
    let root = match root {
        Root::Document(_) => json!("document"),
        Root::Field(kind, narrow) => json!({"kind": kind, "limits": narrow}),
    };
    let input = json!([declaration_key, build_id, root, stored]);
    Ok(domain_digest("nightfire.read", &canonical_bytes(&input)?))
}

fn declarations(catalogue: &Catalogue) -> Result<String, CanonicalError> {
    let blocks: Vec<_> = catalogue
        .blocks
        .values()
        .map(|block| json!([block.decl, block.groups]))
        .collect();
    let documents: Vec<_> = catalogue
        .documents
        .values()
        .map(|document| json!([document.decl, document.narrow]))
        .collect();
    let input = json!([READING, env!("CARGO_PKG_VERSION"), blocks, documents]);
    Ok(domain_digest(
        "nightfire.catalogue",
        &canonical_bytes(&input)?,
    ))
}
