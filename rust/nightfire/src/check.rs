//! Checks content against its declarations in one pass.
//!
//! Every object is closed and every choice is picked by `type` or `kind`, so
//! each block is visited once whatever the catalogue holds.

use std::collections::{BTreeMap, BTreeSet};

use nightfire_json::refusal::{escape_pointer_segment, Causes, MAX_CAUSES};
use serde_json::{Map, Value};

use crate::{
    build::describe,
    catalogue::{Catalogue, DocumentDecl, Reach, Root},
    code::{Cause, Code, Refusal},
    declare::{
        inline, Decl, Field, Findings, Id, Inline, Kind, Narrow, Owner, Parts, Target, Text,
        TextStyle, Version,
    },
    limits,
    markdown::{self, Expansions, Position},
    shape::{self, Problem, Shape},
    syntax::{self, Address, STYLES},
    tex, tidy,
    upgrade::Sealed,
};

/// What a pass that refused nothing learned.
#[derive(Debug)]
pub(crate) struct Passed {
    /// Whether any block or the document is older than its current version.
    pub(crate) outdated: bool,
    pub(crate) warnings: Vec<Cause>,
    pub(crate) markdown: Expansions,
}

/// What an editor's first pass over stored content found.
pub(crate) struct Survey {
    /// The refusal, if the document or field itself is wrong.
    pub(crate) root: Option<Refusal>,
    /// Every block that is wrong itself, inner blocks before outer ones.
    pub(crate) broken: Vec<String>,
}

/// What an ID belongs to.
struct Named {
    /// `None` for the document itself.
    what: Option<Target>,
    pointer: String,
}

/// The block or document that parts and references are being read inside.
struct Scope<'a> {
    owner: &'a str,
    parts: Vec<&'a str>,
}

/// Where a block is. Only a child field reads a string as a paragraph.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Home {
    Children,
    Sentence,
}

pub(crate) struct Checker<'a> {
    catalogue: &'a Catalogue,
    narrow: Option<&'a Narrow>,
    /// The blocks an upgrade step was given sealed. Empty for stored content.
    sealed: &'a [Sealed],
    pointer: String,
    depth: usize,
    causes: Causes<Code>,
    refused: usize,
    /// What each accept list takes, as a message lists it.
    choices: BTreeMap<&'a BTreeSet<String>, String>,
    warnings: Vec<Cause>,
    blocks: usize,
    outdated: bool,
    ids: BTreeMap<String, Named>,
    /// Pointer, ID and what it should name. A link may name anything.
    references: Vec<(String, String, Option<&'a Target>, Option<Position>)>,
    markdown: Expansions,
    markdown_site: Option<(usize, Position)>,
    /// Whether this finds every broken block, in place of stopping at the first
    /// cause in one object.
    surveying: bool,
    /// How many of the causes so far belong to blocks inside this one.
    inside: usize,
    broken: Vec<String>,
}

impl<'a> Checker<'a> {
    pub(crate) fn new(catalogue: &'a Catalogue, narrow: Option<&'a Narrow>) -> Self {
        Self {
            catalogue,
            narrow,
            sealed: &[],
            pointer: String::new(),
            depth: 0,
            causes: Causes::new(),
            refused: 0,
            choices: BTreeMap::new(),
            warnings: Vec::new(),
            blocks: 0,
            outdated: false,
            ids: BTreeMap::new(),
            references: Vec::new(),
            markdown: Expansions::new(),
            markdown_site: None,
            surveying: false,
            inside: 0,
            broken: Vec::new(),
        }
    }

    /// Checks whole content, with its IDs, references and limits.
    pub(crate) fn root(self, root: Root<'a>, value: &Value) -> Result<Passed, Refusal> {
        match self.judge(root, value) {
            (Some(refusal), _) => Err(refusal),
            (None, passed) => Ok(passed),
        }
    }

    /// Checks whole content, and keeps the warnings when it is refused.
    pub(crate) fn judge(mut self, root: Root<'a>, value: &Value) -> (Option<Refusal>, Passed) {
        self.visit_root(root, value);
        self.resolve_references();
        let passed = Passed {
            outdated: self.outdated,
            warnings: self.warnings,
            markdown: self.markdown,
        };
        (self.causes.finish(), passed)
    }

    /// Finds every block that fails its own check, whatever is wrong around it.
    pub(crate) fn survey(
        catalogue: &'a Catalogue,
        root: Root<'a>,
        value: &Value,
    ) -> Result<Survey, Refusal> {
        let mut checker = Self {
            surveying: true,
            ..Self::new(catalogue, Some(root.narrow()))
        };
        checker.visit_root(root, value);
        let own = checker.refused > checker.inside;
        // Blocks past this limit were not looked at.
        let unseen = checker.blocks > limits::BLOCKS;
        let refusal = checker.causes.finish();
        match refusal {
            Some(refusal) if unseen => Err(refusal),
            refusal => Ok(Survey {
                root: refusal.filter(|_| own),
                broken: checker.broken,
            }),
        }
    }

    fn visit_root(&mut self, root: Root<'a>, value: &Value) {
        match root {
            Root::Document(document) => {
                if let Some((map, version)) = self.versioned(&document.decl, value) {
                    self.declared(&document.decl, version, map);
                }
            }
            Root::Field(kind, _) => {
                let mut scope = Scope {
                    owner: "",
                    parts: Vec::new(),
                };
                let shape = shape::kind(self.reach(), "This field", kind, value);
                if self.passes(shape) || self.surveying {
                    self.enter(&mut scope, kind, value);
                }
            }
        }
    }

    /// Checks what one upgrade step returned, as `version` of `decl`. The blocks
    /// it was given were checked where they were stored, so only their place is
    /// checked again. Returns every ID outside those blocks.
    pub(crate) fn step(
        catalogue: &'a Catalogue,
        sealed: &'a [Sealed],
        decl: &'a Decl,
        version: &'a Version,
        map: &Map<String, Value>,
    ) -> Result<BTreeSet<String>, Refusal> {
        let mut checker = Self {
            sealed,
            ..Self::new(catalogue, None)
        };
        checker.declared(decl, version, map);
        match checker.causes.finish() {
            Some(refusal) => Err(refusal),
            None => Ok(checker.ids.into_keys().collect()),
        }
    }

    fn most_depth(&self) -> usize {
        self.narrow
            .map_or(limits::BLOCK_DEPTH, |narrow| narrow.max_depth)
    }

    fn reach(&self) -> Reach<'a> {
        Reach {
            catalogue: self.catalogue,
            narrow: self.narrow,
            left: self.most_depth() - self.depth,
        }
    }

    // Recording

    fn refuse(&mut self, code: Code, detail: impl Into<String>) {
        self.refused += 1;
        let (pointer, detail) = self.location(detail.into());
        let cause = Cause::with_detail(code, pointer, detail);
        self.causes.push_cause(cause);
    }

    /// Whether a refusal already has more causes than it keeps. Checking on would
    /// change nothing.
    fn full(&self) -> bool {
        self.refused > MAX_CAUSES && !self.surveying
    }

    fn warn(&mut self, code: Code, detail: impl Into<String>) {
        if self.warnings.len() < MAX_CAUSES {
            let (pointer, detail) = self.location(detail.into());
            let warning = Cause::with_detail(code, pointer, detail);
            self.warnings.push(warning);
        }
    }

    fn location(&self, detail: String) -> (&str, String) {
        match self.markdown_site {
            Some((length, position)) => (&self.pointer[..length], position.detail(&detail)),
            None => (&self.pointer, detail),
        }
    }

    fn passes(&mut self, shape: Shape) -> bool {
        match shape {
            Ok(()) => true,
            Err(Problem { code, detail }) => {
                self.refuse(code, detail);
                false
            }
        }
    }

    /// Runs `visit` with the pointer moved to a member or item.
    fn at<R>(&mut self, segment: &str, visit: impl FnOnce(&mut Self) -> R) -> R {
        let length = self.pointer.len();
        self.pointer.push('/');
        self.pointer.push_str(&escape_pointer_segment(segment));
        let result = visit(self);
        self.pointer.truncate(length);
        result
    }

    fn at_index<R>(&mut self, index: usize, visit: impl FnOnce(&mut Self) -> R) -> R {
        self.at(&index.to_string(), visit)
    }

    // Blocks

    /// Checks a block in a child field, or in a sentence.
    fn block(&mut self, accepts: &'a BTreeSet<String>, value: &Value, home: Home) {
        let around = std::mem::take(&mut self.inside);
        let before = self.refused;
        self.visit_block(accepts, value, home);
        let refused = self.refused - before;
        if self.markdown_site.is_some() {
            // Markdown is one string, so what is wrong in it is its owner's.
            self.inside = around;
            return;
        }
        // A string is always a paragraph, whatever its words.
        if self.surveying && refused > self.inside && !value.is_string() {
            self.broken.push(self.pointer.clone());
        }
        self.inside = around + refused;
    }

    fn visit_block(&mut self, accepts: &'a BTreeSet<String>, value: &Value, home: Home) {
        if self.full() {
            return;
        }
        if let Some(sealed) = Sealed::find(self.sealed, value) {
            // A broken block stays where it is, even where it was never accepted.
            if !sealed.broken {
                self.accepts(accepts, &sealed.name);
            }
            return;
        }
        if self.blocks == limits::BLOCKS {
            // Said once. Nothing after this block is entered.
            self.blocks += 1;
            let detail = format!(
                "A document holds at most {} blocks. Split it from here.",
                limits::BLOCKS
            );
            self.refuse(Code::LimitExceeded, detail);
        }
        if self.blocks > limits::BLOCKS {
            return;
        }
        self.blocks += 1;
        let most = self.most_depth();
        if self.depth == most {
            let detail = format!("Blocks nest at most {most} deep here. Move this block out.");
            self.refuse(Code::DepthExceeded, detail);
            return;
        }
        self.depth += 1;
        match value {
            Value::String(words) => self.short_paragraph(accepts, words),
            _ => self.long_block(accepts, value, home),
        }
        self.depth -= 1;
    }

    /// A string in a child field is a `paragraph@1`, for ever.
    fn short_paragraph(&mut self, accepts: &'a BTreeSet<String>, words: &str) {
        if self.accepts(accepts, "paragraph") {
            let paragraph = self.catalogue.blocks.get("paragraph");
            self.outdated |= paragraph.is_some_and(|block| block.decl.current() > 1);
            self.words(&Text::new(TextStyle::Plain), words);
        }
    }

    fn long_block(&mut self, accepts: &'a BTreeSet<String>, value: &Value, home: Home) {
        let string = home == Home::Children && self.reach().takes(accepts, "paragraph");
        let Some((decl, map, version)) = self.typed_block(value, string) else {
            return;
        };
        if !self.accepts(accepts, &decl.name) {
            return;
        }
        // A paragraph with one plain string has a short form, unless it has an ID.
        // In a sentence a string is only words, so there it has none.
        if home == Home::Children
            && (decl.name.as_str(), version.number, map.len()) == ("paragraph", 1, 2)
        {
            let words = match map.get("text") {
                Some(Value::String(words)) => Some(words),
                Some(Value::Array(pieces)) => match pieces.as_slice() {
                    [Value::String(words)] => Some(words),
                    _ => None,
                },
                _ => None,
            };
            if let Some(words) = words.filter(|words| !words.is_empty()) {
                let detail = shape::replace(words, |string| {
                    format!("Write this paragraph as the string {string}")
                });
                self.refuse(Code::ShorthandRequired, detail);
                return;
            }
        }
        self.declared(decl, version, map);
    }

    /// Finds the declaration a block names. `string` says whether a plain
    /// paragraph could be written here instead.
    fn typed_block<'v>(
        &mut self,
        value: &'v Value,
        string: bool,
    ) -> Option<(&'a Decl, &'v Map<String, Value>, &'a Version)> {
        let catalogue = self.catalogue;
        let Value::Object(map) = value else {
            let or = if string {
                ", or a string for a plain paragraph"
            } else {
                ""
            };
            let detail = format!("A block is an object with a \"type\"{or}.");
            self.refuse(Code::FieldInvalid, detail);
            return None;
        };
        let written = map.get("type").and_then(Value::as_str);
        let current = |name: &str| {
            catalogue
                .blocks
                .get(name)
                .map(|block| format!("{name}@{}", block.decl.current()))
        };
        let Some(written) = written else {
            let kind = map.get("kind").and_then(Value::as_str);
            match kind {
                Some(kind) if !map.contains_key("type") => {
                    let name = kind.split('@').next().unwrap_or(kind);
                    let example = current(name).unwrap_or_else(|| "name@version".to_owned());
                    let detail =
                        format!("A block is named by \"type\". Write \"type\": \"{example}\" in place of \"kind\".");
                    self.refuse(Code::KindForType, detail);
                }
                _ => {
                    let or = if string {
                        ", or write a plain paragraph as a string"
                    } else {
                        ""
                    };
                    let detail = format!("Name this block with \"type\": \"name@version\"{or}.");
                    self.refuse(Code::TypeMissing, detail);
                }
            }
            return None;
        };
        let Some((name, number)) = syntax::parse_type(written) else {
            if map.contains_key("version") && map.contains_key("data") {
                let example = current(written).unwrap_or_else(|| "name@version".to_owned());
                let detail = format!(
                    "This is the 0.x form. Write \"type\": \"{example}\", leave out \"version\", \
                     and move the fields in \"data\" onto the block."
                );
                self.refuse(Code::OldEnvelope, detail);
            } else {
                let name = written.split('@').next().unwrap_or(written);
                let fix = current(name).map_or_else(
                    || "a lower-case name, \"@\" and a version, such as \"heading@1\"".to_owned(),
                    |current| format!("\"{current}\""),
                );
                self.refuse(Code::TypeMalformed, format!("Write the type as {fix}."));
            }
            return None;
        };
        let Some(block) = catalogue.blocks.get(name) else {
            let detail = format!("No block type is called {name}.");
            self.refuse(Code::TypeUnknown, detail);
            return None;
        };
        let version = self.readable(&block.decl, number)?;
        Some((&block.decl, map, version))
    }

    fn readable(&mut self, decl: &'a Decl, number: u32) -> Option<&'a Version> {
        let (oldest, current) = (decl.oldest(), decl.current());
        self.outdated |= number < current;
        if number > current {
            let detail = format!(
                "This app reads {} up to @{current}. A newer app wrote this, or the version is wrong.",
                decl.name
            );
            self.refuse(Code::VersionNewer, detail);
        } else if number < oldest {
            let detail = format!(
                "{0}@{number} is no longer read. Write {0}@{current}.",
                decl.name
            );
            self.refuse(Code::VersionRetired, detail);
        }
        decl.version(number)
    }

    fn accepts(&mut self, accepts: &'a BTreeSet<String>, name: &str) -> bool {
        let reach = self.reach();
        if reach.takes(accepts, name) {
            return true;
        }
        let here = self.catalogue.takes(accepts, name);
        let takes = self.choices.entry(accepts).or_insert_with(|| {
            let names: Vec<_> = reach.accepted(accepts).into_iter().collect();
            shape::list(&names)
        });
        let detail = match (takes.is_empty(), here) {
            (true, _) => format!("{name} can't go here, and neither can any other block."),
            (false, true) => {
                format!("This content doesn't allow {name} anywhere. This place takes {takes}.")
            }
            (false, false) => format!("{name} can't go here. This place takes {takes}."),
        };
        self.refuse(Code::NotAccepted, detail);
        false
    }

    // Objects

    /// Finds the version of a document its root was written in.
    fn versioned<'v>(
        &mut self,
        decl: &'a Decl,
        value: &'v Value,
    ) -> Option<(&'v Map<String, Value>, &'a Version)> {
        let map = value.as_object()?;
        let (_, number) = syntax::parse_type(map.get(decl.owner.key())?.as_str()?)?;
        let version = self.at(decl.owner.key(), |this| this.readable(decl, number))?;
        Some((map, version))
    }

    /// Checks a block or document against one of its versions, then its rules.
    fn declared(&mut self, decl: &'a Decl, version: &'a Version, map: &Map<String, Value>) {
        let before = self.refused;
        let mut scope = Scope {
            owner: &decl.name,
            parts: Vec::new(),
        };
        let key = decl.owner.key();
        let what = match decl.owner {
            Owner::Block => Some(Target::Block(decl.name.clone())),
            Owner::Document => None,
        };
        let own = self.closed(&[key, "id"], &version.fields, map) && self.id(&decl.ids, map, what);
        if !own && !self.surveying {
            return;
        }
        self.fields(&mut scope, &version.fields, map);
        if self.refused > before || version.rules.is_empty() {
            return;
        }
        // Rules see blocks whole and short parts short, never the seals.
        let opened = (!self.sealed.is_empty()).then(|| {
            let mut opened = Sealed::open(self.catalogue, self.sealed, version, map);
            tidy::versioned(self.catalogue, decl, version, &mut opened);
            opened
        });
        for rule in &version.rules {
            if self.full() {
                return;
            }
            let mut findings = Findings::default();
            rule(opened.as_ref().unwrap_or(map), &mut findings);
            self.record(findings);
        }
    }

    fn record(&mut self, findings: Findings) {
        for cause in findings.refusals {
            if self.markdown_site.is_some() {
                self.refuse(cause.code, cause.detail.unwrap_or_default());
                continue;
            }
            self.refused += 1;
            let pointer = format!("{}{}", self.pointer, cause.pointer);
            self.causes.push_cause(Cause { pointer, ..cause });
        }
        for cause in findings.warnings {
            if self.markdown_site.is_some() {
                self.warn(cause.code, cause.detail.unwrap_or_default());
                continue;
            }
            if self.warnings.len() < MAX_CAUSES {
                let pointer = format!("{}{}", self.pointer, cause.pointer);
                self.warnings.push(Cause { pointer, ..cause });
            }
        }
    }

    /// Refuses a field nobody declared.
    fn closed(&mut self, reserved: &[&str], fields: &[Field], map: &Map<String, Value>) -> bool {
        let Some(name) = shape::undeclared(map, reserved, fields) else {
            return true;
        };
        let detail = match name.as_str() {
            "type" if reserved.contains(&"kind") => {
                self.at(name, |this| {
                    this.refuse(
                        Code::TypeForKind,
                        "This is not a block. Write \"kind\" in place of \"type\".",
                    );
                });
                return false;
            }
            "type" => "This is part of its block and has no type. Leave out \"type\".".to_owned(),
            "data" => "Move the fields in \"data\" onto the object that holds it.".to_owned(),
            _ => format!(
                "No field here is called \"{name}\". Use {}.",
                shape::takes(reserved, fields)
            ),
        };
        self.at(name, |this| this.refuse(Code::FieldUnknown, detail));
        false
    }

    /// Checks every field's own value first, then enters each one, so an object
    /// gives one cause of its own and its children give theirs.
    fn fields(&mut self, scope: &mut Scope<'a>, fields: &'a [Field], map: &Map<String, Value>) {
        let reach = self.reach();
        for field in fields {
            match map.get(&field.name) {
                Some(value) => {
                    let shape = shape::field(reach, field, value);
                    if !self.at(&field.name, |this| this.passes(shape)) && !self.surveying {
                        return;
                    }
                }
                None if field.required => {
                    let detail = format!(
                        "Add \"{}\". It holds {}.",
                        field.name,
                        shape::expected(reach, &field.kind)
                    );
                    self.refuse(Code::FieldMissing, detail);
                    if !self.surveying {
                        return;
                    }
                }
                None => {}
            }
        }
        for field in fields {
            if self.full() {
                return;
            }
            if let Some(value) = map.get(&field.name) {
                self.at(&field.name, |this| {
                    scope.parts.push(&field.name);
                    this.enter(scope, &field.kind, value);
                    scope.parts.pop();
                });
            }
        }
    }

    fn enter(&mut self, scope: &mut Scope<'a>, kind: &'a Kind, value: &Value) {
        match (kind, value) {
            (Kind::Text(rule), Value::String(words)) if rule.style == TextStyle::Markdown => {
                self.markdown(rule, words);
            }
            (Kind::Text(rule), Value::String(words)) => self.advise(rule.style, words),
            (Kind::Inline(rule), _) => self.inline(Some(rule), value),
            (Kind::Link, Value::String(address)) => self.address(address),
            (Kind::Reference(target), Value::String(id)) => {
                let pointer = self.pointer.clone();
                self.references
                    .push((pointer, id.clone(), Some(target), None));
            }
            (Kind::Children(rule), Value::Array(blocks)) => {
                for (index, block) in blocks.iter().enumerate() {
                    self.at_index(index, |this| {
                        this.block(&rule.accepts, block, Home::Children)
                    });
                }
            }
            (Kind::Parts(rule), Value::Array(parts)) => {
                for (index, part) in parts.iter().enumerate() {
                    self.at_index(index, |this| this.part(scope, rule, part));
                }
            }
            (Kind::Variants(variants), Value::Object(map)) => self.variant(scope, variants, map),
            _ => {}
        }
    }

    fn part(&mut self, scope: &mut Scope<'a>, rule: &'a Parts, value: &Value) {
        if self.full() {
            return;
        }
        let short = rule.short.as_ref().and_then(|short| {
            let field = rule.fields.iter().find(|field| field.name == *short)?;
            match &field.kind {
                Kind::Children(children) => Some((short, children)),
                _ => None,
            }
        });
        let map = match (value, short) {
            (Value::Object(map), _) => map,
            (Value::String(_), Some((_, children))) => {
                // The string is the paragraph in the part's child field.
                self.block(&children.accepts, value, Home::Children);
                return;
            }
            (Value::String(words), None) => {
                let detail = shape::long_part(self.reach(), rule, words);
                self.refuse(Code::FieldInvalid, detail);
                return;
            }
            _ => {
                let string = shape::takes_string(self.reach(), rule);
                let either = if string { " or a string" } else { "" };
                self.refuse(Code::FieldInvalid, format!("Write an object{either} here."));
                return;
            }
        };
        if let Some(words) = short.and_then(|(short, _)| short_part(short, map)) {
            // Where the string can't go, what the field holds says why.
            if !words.is_empty() && shape::takes_string(self.reach(), rule) {
                let detail =
                    shape::replace(words, |string| format!("Write this as the string {string}"));
                self.refuse(Code::ShorthandRequired, detail);
                return;
            }
        }
        let what = Target::Part(scope.owner.to_owned(), scope.parts.join("."));
        if self.closed(&["id"], &rule.fields, map) && self.id(&rule.ids, map, Some(what)) {
            self.fields(scope, &rule.fields, map);
        }
    }

    fn variant(
        &mut self,
        scope: &mut Scope<'a>,
        variants: &'a [(String, Vec<Field>)],
        map: &Map<String, Value>,
    ) {
        let kinds: Vec<_> = variants.iter().map(|(kind, _)| kind).collect();
        let kinds = shape::list(&kinds);
        match map.get("kind") {
            None if map.contains_key("type") => {
                let detail = format!(
                    "This is not a block. Write \"kind\" in place of \"type\": one of {kinds}."
                );
                self.at("type", |this| this.refuse(Code::TypeForKind, detail));
            }
            None => self.refuse(
                Code::FieldMissing,
                format!("Add \"kind\". It is one of {kinds}."),
            ),
            Some(written) => {
                let chosen = variants.iter().find(|(kind, _)| written == kind.as_str());
                let Some((_, fields)) = chosen else {
                    let detail = format!("\"kind\" is one of {kinds}.");
                    self.at("kind", |this| this.refuse(Code::FieldInvalid, detail));
                    return;
                };
                if self.closed(&["kind"], fields, map) {
                    // A variant is not a part, so its field's name leaves the path.
                    let name = scope.parts.pop();
                    self.fields(scope, fields, map);
                    scope.parts.extend(name);
                }
            }
        }
    }

    // IDs

    fn id(&mut self, rule: &Id, map: &Map<String, Value>, what: Option<Target>) -> bool {
        let Some(value) = map.get("id") else {
            if rule.required {
                self.refuse(
                    Code::IdMissing,
                    "Add an \"id\", such as \"part-1\". Something refers to this.",
                );
            }
            return !rule.required;
        };
        self.at("id", |this| {
            let empty = value.is_null() || value == "";
            if empty && !rule.required {
                let detail = format!("Leave out \"id\": {value}. It holds nothing.");
                this.refuse(Code::NotCanonical, detail);
                return false;
            }
            let Some(id) = value.as_str().filter(|id| syntax::is_id(id)) else {
                this.refuse(
                    Code::IdMalformed,
                    "An ID is a string of 1 to 64 of a-z, 0-9, \"_\" and \"-\", starting with a \
                     letter or digit.",
                );
                return false;
            };
            if let Some((description, test)) = &rule.format {
                if !test(id) {
                    this.refuse(Code::IdMalformed, format!("An ID here is {description}."));
                    return false;
                }
            }
            if let Some(first) = this.ids.get(id) {
                let detail = format!(
                    "The ID \"{id}\" is already used at \"{}\". Give this one another.",
                    first.pointer
                );
                this.refuse(Code::IdDuplicate, detail);
                return false;
            }
            let pointer = this.pointer.clone();
            this.ids.insert(id.to_owned(), Named { what, pointer });
            true
        })
    }

    fn resolve_references(&mut self) {
        for (pointer, id, target, site) in std::mem::take(&mut self.references) {
            if self.full() {
                return;
            }
            let (code, detail) = match (self.ids.get(&id), target) {
                (None, _) => (
                    Code::ReferenceMissing,
                    format!(
                        "Nothing in this content has the ID \"{id}\". Add it, or name another."
                    ),
                ),
                (Some(named), Some(target)) if named.what.as_ref() != Some(target) => {
                    let what = named.what.as_ref().map_or_else(
                        || "the document".to_owned(),
                        |what| format!("a {}", describe(what)),
                    );
                    (
                        Code::ReferenceWrong,
                        format!("\"{id}\" is the ID of {what}. Name a {}.", describe(target)),
                    )
                }
                _ => continue,
            };
            self.refused += 1;
            let detail = match site {
                Some(position) => position.detail(&detail),
                None => detail,
            };
            self.causes.push_with_detail(code, pointer, detail);
        }
    }

    fn address(&mut self, address: &str) {
        if let Some(Address::Internal(id)) = syntax::parse_address(address) {
            let (pointer, site) = self
                .markdown_site
                .map_or((self.pointer.as_str(), None), |(length, site)| {
                    (&self.pointer[..length], Some(site))
                });
            self.references
                .push((pointer.to_owned(), id.to_owned(), None, site));
        }
    }

    fn markdown(&mut self, rule: &Text, words: &str) {
        let parsed = match markdown::parse(self.catalogue, words) {
            Ok(parsed) => parsed,
            Err(problem) => {
                self.refuse(problem.code, problem.detail());
                return;
            }
        };
        if parsed.blocks.is_empty() && rule.min > 0 {
            self.refuse(
                Code::FieldInvalid,
                "Line 1, column 1. Write at least one Markdown block.",
            );
            return;
        }
        if let Some(position) = parsed.dollars {
            self.warn(Code::MarkdownDollars, position.detail(
                r"Double dollar signs display as written. Use \(a+b\) for inline maths or \[a+b\] on its own line.",
            ));
        }
        for (code, position, detail) in parsed.tex_warnings {
            self.warn(code, position.detail(&detail));
        }
        let flow = &self.catalogue.markdown_accepts;
        let length = self.pointer.len();
        for (index, (block, position)) in parsed.blocks.iter().zip(parsed.positions).enumerate() {
            self.markdown_site = Some((length, position));
            self.at_index(index, |this| this.block(flow, block, Home::Children));
            self.markdown_site = None;
            if self.full() {
                return;
            }
        }
        self.markdown
            .insert(self.pointer.clone(), parsed.blocks.into());
    }

    // Text

    /// Checks a string and gives its advice.
    fn words(&mut self, rule: &Text, words: &str) -> bool {
        let passes = self.passes(shape::text(rule, words));
        if passes {
            self.advise(rule.style, words);
        }
        passes
    }

    fn advise(&mut self, style: TextStyle, words: &str) {
        match style {
            TextStyle::Plain if self.markdown_site.is_none() => {
                if let Some(marker) = markdown_marker(words) {
                    let detail = format!(
                        "This is plain text, so {marker} displays as written. For formatting, use \
                         styles, a link, maths or a list block."
                    );
                    self.warn(Code::MarkdownMarker, detail);
                }
                if words.contains('\n') {
                    let detail = "A newline here displays as a space. Write { \"break\": true } \
                                  for a line break, or start another block.";
                    self.warn(Code::Newline, detail);
                }
            }
            TextStyle::Tex if self.markdown_site.is_none() => {
                for (offset, code, detail) in tex::warnings(words).take(MAX_CAUSES) {
                    self.warn(code, tex::position(&words[..offset]).detail(&detail));
                }
            }
            TextStyle::Plain | TextStyle::Code | TextStyle::Tex | TextStyle::Markdown => {}
        }
    }

    /// Checks inline text. A link's own text has no `rule`: it takes no blocks
    /// and no links.
    fn inline(&mut self, rule: Option<&'a Inline>, value: &Value) {
        let pieces = match value {
            Value::String(words) => {
                self.advise(TextStyle::Plain, words);
                return;
            }
            Value::Array(pieces) => pieces,
            _ => return,
        };
        let mut previous: Option<&[Value]> = None;
        for (index, piece) in pieces.iter().enumerate() {
            if self.full() {
                return;
            }
            let before = self.refused;
            let styles = self.at_index(index, |this| {
                let styles = this.piece(rule, piece);
                if styles.is_some() && styles == previous && this.refused == before {
                    this.refuse(
                        Code::NotCanonical,
                        "This has the same styles as the piece before it. Join the two.",
                    );
                }
                styles
            });
            // A block in the sentence is an object of its own.
            let own = !piece.get("type").is_some_and(Value::is_string);
            if own && self.refused > before {
                return;
            }
            previous = styles;
        }
    }

    /// Checks one piece, and returns its styles if it is text.
    fn piece<'v>(&mut self, rule: Option<&'a Inline>, piece: &'v Value) -> Option<&'v [Value]> {
        const PLAIN: Text = Text::new(TextStyle::Plain);
        let map = match piece {
            Value::String(words) if words.is_empty() => {
                self.refuse(Code::NotCanonical, "Leave out this empty piece.");
                return None;
            }
            Value::String(words) => {
                self.words(&PLAIN, words);
                return Some(&[]);
            }
            Value::Object(map) => map,
            _ => {
                self.not_a_piece();
                return None;
            }
        };
        let has = |key: &str| map.contains_key(key);
        if has("type") || Sealed::find(self.sealed, piece).is_some() {
            match rule {
                Some(rule) => self.block(&rule.accepts, piece, Home::Sentence),
                None => self.refuse(
                    Code::NotAccepted,
                    "A link's text can't hold a block. Move the block beside the link.",
                ),
            }
        } else if has("link") {
            self.link(rule, map);
        } else if has("break") {
            if map.len() != 1 || map.get("break") != Some(&Value::Bool(true)) {
                let detail = "Write a line break as { \"break\": true }.";
                self.refuse(Code::FieldInvalid, detail);
            }
        } else if has("math") {
            match (map.len(), map.get("math")) {
                (1, Some(Value::String(tex))) => {
                    self.at("math", |this| this.words(&Text::new(TextStyle::Tex), tex));
                }
                _ => self.refuse(
                    Code::FieldInvalid,
                    "Write maths as { \"math\": \"a+b\" }, with nothing else in the object.",
                ),
            }
        } else if has("text") || has("styles") {
            return self.styled(map);
        } else if has("kind") {
            let detail = "A block in a sentence is named by \"type\". Write \"type\": \
                          \"name@version\" in place of \"kind\".";
            self.refuse(Code::KindForType, detail);
        } else {
            self.not_a_piece();
        }
        None
    }

    fn not_a_piece(&mut self) {
        self.refuse(
            Code::FieldInvalid,
            r#"A piece of text is a string, { "text": "not", "styles": ["strong"] }, { "link": "https://example.com", "text": "the rules" }, { "break": true } or { "math": "a+b" }."#,
        );
    }

    fn styled<'v>(&mut self, map: &'v Map<String, Value>) -> Option<&'v [Value]> {
        if let Some(name) = map
            .keys()
            .filter(|key| *key != "text" && *key != "styles")
            .min()
        {
            let detail = "Styled text holds only \"text\" and \"styles\".";
            self.at(name, |this| this.refuse(Code::FieldUnknown, detail));
            return None;
        }
        let Some(Value::String(words)) = map.get("text") else {
            let detail = "Styled text holds one plain string in \"text\". Write a piece for each \
                          run of styles.";
            self.refuse(Code::FieldInvalid, detail);
            return None;
        };
        if words.is_empty() {
            self.refuse(Code::NotCanonical, "Leave out this empty piece.");
            return None;
        }
        let written = match map.get("styles") {
            Some(Value::Array(styles)) if !styles.is_empty() => styles,
            None | Some(Value::Null | Value::Array(_)) => {
                let detail = shape::replace(words, |string| {
                    format!("Write text without styles as the string {string}")
                });
                self.refuse(Code::NotCanonical, detail);
                return None;
            }
            Some(_) => {
                let detail = format!("\"styles\" holds {}.", shape::styles());
                self.at("styles", |this| this.refuse(Code::FieldInvalid, detail));
                return None;
            }
        };
        let order = match shape::canonical_words(&STYLES, written) {
            Some(ordered) => shape::in_order("\"styles\"", written, &ordered),
            None => shape::problem(
                Code::FieldInvalid,
                format!("\"styles\" holds {}.", shape::styles()),
            ),
        };
        if !self.at("styles", |this| this.passes(order)) {
            return None;
        }
        // Markers in a code run are the code itself.
        let style = if written.iter().any(|style| style == "code") {
            TextStyle::Code
        } else {
            TextStyle::Plain
        };
        self.at("text", |this| {
            if this.passes(shape::text(&Text::new(TextStyle::Plain), words)) {
                this.advise(style, words);
            }
        });
        Some(written)
    }

    fn link(&mut self, rule: Option<&'a Inline>, map: &Map<String, Value>) {
        if rule.is_none() {
            let detail = "A link's text can't hold another link. End the first link before it.";
            self.refuse(Code::FieldInvalid, detail);
            return;
        }
        if let Some(name) = map
            .keys()
            .filter(|key| *key != "link" && *key != "text")
            .min()
        {
            let detail = if name == "styles" {
                "Put the styles inside the link: \"text\": [{ \"text\": \"…\", \"styles\": […] }]."
            } else {
                "A link holds only \"link\" and \"text\"."
            };
            self.at(name, |this| this.refuse(Code::FieldUnknown, detail));
            return;
        }
        let Some(Value::String(address)) = map.get("link") else {
            let detail = "\"link\" holds an address, as a string.";
            self.at("link", |this| this.refuse(Code::FieldInvalid, detail));
            return;
        };
        let fine = self.at("link", |this| {
            let fine = this.passes(shape::link(address));
            this.address(address);
            fine
        });
        let Some(text) = map.get("text") else {
            if fine {
                self.refuse(Code::FieldMissing, "Add \"text\", the words of the link.");
            }
            return;
        };
        if fine {
            let words = Kind::Inline(inline());
            self.at("text", |this| {
                let shape = shape::kind(this.reach(), "\"text\"", &words, text);
                if this.passes(shape) {
                    this.inline(None, text);
                }
            });
        }
    }
}

/// The string a part is written as, if `short` is its only field and holds one.
pub(crate) fn short_part<'v>(short: &str, map: &'v Map<String, Value>) -> Option<&'v str> {
    match map.get(short)?.as_array()?.as_slice() {
        [Value::String(words)] if map.len() == 1 => Some(words),
        _ => None,
    }
}

/// The first markdown marker an author may have meant as formatting.
fn markdown_marker(words: &str) -> Option<&'static str> {
    for marker in ["**", "__", "`"] {
        if words.matches(marker).nth(1).is_some() {
            return Some(marker);
        }
    }
    for marker in ["](", "\\("] {
        if words.contains(marker) {
            return Some(marker);
        }
    }
    words.lines().find_map(|line| {
        let after_hashes = line.trim_start_matches('#');
        let after_digits = line.trim_start_matches(|c: char| c.is_ascii_digit());
        if (1..=6).contains(&(line.len() - after_hashes.len())) && after_hashes.starts_with(' ') {
            Some("#")
        } else if line.starts_with("- ") {
            Some("-")
        } else if after_digits.len() < line.len() && after_digits.starts_with(". ") {
            Some("1.")
        } else {
            None
        }
    })
}

/// Finds which document a root says it is.
pub(crate) fn document<'a>(
    catalogue: &'a Catalogue,
    value: &Value,
) -> Result<&'a DocumentDecl, Refusal> {
    let refuse =
        |code, pointer: &str, detail: String| Err(Refusal::with_detail(code, pointer, detail));
    let known = || {
        let names: Vec<_> = catalogue
            .documents
            .values()
            .map(|document| format!("{}@{}", document.decl.name, document.decl.current()))
            .collect();
        shape::list(&names)
    };
    let key = Owner::Document.key();
    let Some(written) = value.get(key) else {
        let detail = format!(
            "A document is an object that names its \"schema\": one of {}.",
            known()
        );
        return refuse(Code::TypeMissing, "", detail);
    };
    let parsed = written.as_str().and_then(syntax::parse_type);
    let Some((name, _)) = parsed else {
        let detail = if value.get("blocks").is_some() {
            format!(
                "This is the 0.x form. Write \"schema\" as one of {}, and move \"blocks\" into \
                 that document's own fields.",
                known()
            )
        } else {
            format!("Write \"schema\" as one of {}.", known())
        };
        return if value.get("blocks").is_some() {
            refuse(Code::OldEnvelope, "", detail)
        } else {
            refuse(Code::TypeMalformed, "/schema", detail)
        };
    };
    catalogue.documents.get(name).ok_or_else(|| {
        let detail = format!("No document is called {name}. Write one of {}.", known());
        Refusal::with_detail(Code::TypeUnknown, "/schema", detail)
    })
}
