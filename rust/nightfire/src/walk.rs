//! The one walker. Everything it finds comes from a declaration; nothing is
//! guessed from a field's name or shape.

use serde_json::{Map, Value};

use crate::{
    catalogue::{Catalogue, Root},
    declare::{Decl, Field, Kind, TextStyle, Version},
    markdown::Expansions,
    syntax::{self, Address},
};

/// The role of a file that text links to.
pub const LINK_ROLE: &str = "link";

/// Something found in stored content.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[non_exhaustive]
pub enum Item<'a> {
    /// A block, before anything inside it.
    Block {
        /// Its type name.
        name: &'a str,
        /// The version it was written in.
        version: u32,
        /// Its ID, if it has one.
        id: Option<&'a str>,
    },
    /// A media ID, in a field or in a link to `media:ID`.
    Media {
        /// The media ID.
        id: &'a str,
        /// The declared role, or [`LINK_ROLE`].
        role: &'a str,
    },
    /// An address, except `media:ID`.
    Link(&'a str),
    /// The ID a reference field names.
    Reference(&'a str),
    /// One run of text.
    Text(TextStyle, &'a str),
}

/// One item and where it is stored.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Visit<'a> {
    /// What was found.
    pub item: Item<'a>,
    /// Its JSON Pointer in the stored content.
    pub pointer: String,
    anchor: Anchor<'a>,
    /// Zero-based position among the Markdown field's media, if applicable.
    pub markdown_media: Option<usize>,
}

/// The nearest object with an ID, and the length of the pointer to it.
type Anchor<'a> = Option<(&'a str, usize)>;

impl Visit<'_> {
    /// `<id>#<pointer>` from the nearest object with an ID, or `#<pointer>`
    /// from the root when none has.
    #[must_use]
    pub fn locator(&self) -> String {
        let mut locator = match self.anchor {
            Some((id, length)) => format!("{id}#{}", &self.pointer[length..]),
            None => format!("#{}", self.pointer),
        };
        if let Some(index) = self.markdown_media {
            locator.push_str(&format!("#{index}"));
        }
        locator
    }
}

pub(crate) fn walk<'a>(
    catalogue: &'a Catalogue,
    root: Root<'a>,
    stored: &'a Value,
    markdown: &'a Expansions,
) -> Vec<Visit<'a>> {
    let mut walker = Walker {
        catalogue,
        markdown,
        inside_markdown: None,
        pointer: String::new(),
        anchor: None,
        visits: Vec::new(),
    };
    match (root, stored) {
        (Root::Document(document), Value::Object(map)) => {
            let written = map.get(document.decl.owner.key()).and_then(Value::as_str);
            let number = written
                .and_then(syntax::parse_type)
                .map(|(_, number)| number);
            if let Some(version) = number.and_then(|number| document.decl.version(number)) {
                walker.anchored(map, |this| this.fields(&version.fields, map));
            }
        }
        (Root::Document(_), _) => {}
        (Root::Field(kind, _), value) => walker.field(kind, value),
    }
    walker.visits
}

struct Walker<'a> {
    catalogue: &'a Catalogue,
    markdown: &'a Expansions,
    inside_markdown: Option<usize>,
    pointer: String,
    anchor: Anchor<'a>,
    visits: Vec<Visit<'a>>,
}

impl<'a> Walker<'a> {
    fn found(&mut self, item: Item<'a>) {
        let markdown_media = if matches!(item, Item::Media { .. }) {
            self.inside_markdown.as_mut().map(|index| {
                let current = *index;
                *index += 1;
                current
            })
        } else {
            None
        };
        self.visits.push(Visit {
            item,
            pointer: self.pointer.clone(),
            anchor: self.anchor,
            markdown_media,
        });
    }

    fn at(&mut self, segment: &str, visit: impl FnOnce(&mut Self)) {
        if self.inside_markdown.is_some() {
            visit(self);
            return;
        }
        let length = self.pointer.len();
        // Declared names and indexes need no escaping.
        self.pointer.push('/');
        self.pointer.push_str(segment);
        visit(self);
        self.pointer.truncate(length);
    }

    fn each(&mut self, items: &'a [Value], mut visit: impl FnMut(&mut Self, &'a Value)) {
        for (index, item) in items.iter().enumerate() {
            self.at(&index.to_string(), |this| visit(this, item));
        }
    }

    /// Visits inside an object, which locators start from if it has an ID.
    fn anchored(&mut self, map: &'a Map<String, Value>, visit: impl FnOnce(&mut Self)) {
        let outer = self.anchor;
        if let Some(id) = map.get("id").and_then(Value::as_str) {
            self.anchor = Some((id, self.pointer.len()));
        }
        visit(self);
        self.anchor = outer;
    }

    fn fields(&mut self, fields: &'a [Field], map: &'a Map<String, Value>) {
        for field in fields {
            if let Some(value) = map.get(&field.name) {
                self.at(&field.name, |this| this.field(&field.kind, value));
            }
        }
    }

    fn field(&mut self, kind: &'a Kind, value: &'a Value) {
        match (kind, value) {
            (Kind::Text(rule), _) if rule.style == TextStyle::Markdown => {
                if let Some(Value::Array(blocks)) = self.markdown.get(&self.pointer) {
                    self.inside_markdown = Some(0);
                    self.each(blocks, Self::block);
                    self.inside_markdown = None;
                }
            }
            (Kind::Text(rule), Value::String(words)) => self.found(Item::Text(rule.style, words)),
            (Kind::Inline(_), _) => self.inline(value),
            (Kind::Media(role), Value::String(id)) => self.found(Item::Media { id, role }),
            (Kind::Link, Value::String(address)) => self.address(address),
            (Kind::Reference(_), Value::String(id)) => self.found(Item::Reference(id)),
            (Kind::Children(_), Value::Array(blocks)) => self.each(blocks, Self::block),
            (Kind::Parts(rule), Value::Array(parts)) => self.each(parts, |this, part| {
                if let Value::Object(map) = part {
                    this.anchored(map, |this| this.fields(&rule.fields, map));
                } else {
                    // A part written as a string is the paragraph inside it.
                    this.block(part);
                }
            }),
            (Kind::Variants(variants), Value::Object(map)) => {
                let written = map.get("kind").and_then(Value::as_str);
                let chosen = variants
                    .iter()
                    .find(|(kind, _)| Some(kind.as_str()) == written);
                if let Some((_, fields)) = chosen {
                    self.fields(fields, map);
                }
            }
            _ => {}
        }
    }

    fn block(&mut self, value: &'a Value) {
        if let Value::String(words) = value {
            self.found(Item::Block {
                name: "paragraph",
                version: 1,
                id: None,
            });
            self.found(Item::Text(TextStyle::Plain, words));
        } else if let Value::Object(map) = value {
            if let Some((decl, version)) = self.catalogue.block_version(map) {
                self.anchored(map, |this| this.declared(decl, version, map));
            }
        }
    }

    fn declared(&mut self, decl: &'a Decl, version: &'a Version, map: &'a Map<String, Value>) {
        self.found(Item::Block {
            name: &decl.name,
            version: version.number,
            id: map.get("id").and_then(Value::as_str),
        });
        self.fields(&version.fields, map);
    }

    fn inline(&mut self, value: &'a Value) {
        match value {
            Value::String(words) => self.found(Item::Text(TextStyle::Plain, words)),
            Value::Array(pieces) => self.each(pieces, |this, piece| match piece {
                Value::Object(map) => this.piece(piece, map),
                _ => this.inline(piece),
            }),
            _ => {}
        }
    }

    fn piece(&mut self, piece: &'a Value, map: &'a Map<String, Value>) {
        if map.contains_key("type") {
            self.block(piece);
            return;
        }
        if let Some(Value::String(address)) = map.get("link") {
            self.at("link", |this| this.address(address));
        }
        if let Some(text) = map.get("text") {
            self.at("text", |this| this.inline(text));
        }
        if let Some(Value::String(tex)) = map.get("math") {
            self.at("math", |this| this.found(Item::Text(TextStyle::Tex, tex)));
        }
    }

    fn address(&mut self, address: &'a str) {
        self.found(match syntax::parse_address(address) {
            Some(Address::Media(id)) => Item::Media {
                id,
                role: LINK_ROLE,
            },
            _ => Item::Link(address),
        });
    }
}
