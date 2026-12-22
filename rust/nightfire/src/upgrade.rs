//! Brings checked content up to its current versions, in memory.
//!
//! A step never sees the blocks inside the one it upgrades. It gets each as a
//! sealed [`Child`], and must return every one exactly once.

use std::{
    collections::{BTreeMap, BTreeSet},
    error::Error,
    fmt,
};

use nightfire_json::refusal::{escape_pointer_segment, Causes, MAX_CAUSES};
use serde_json::{Map, Value};

use crate::{
    admit,
    catalogue::{Catalogue, Root},
    check::{Checker, Passed},
    code::{Cause, Code, Refusal},
    declare::{Decl, Field, Kind, Parts, Version},
    limits, tidy,
};

/// A block a step may move but not open, change or copy.
#[derive(Debug)]
pub struct Child {
    mark: usize,
}

/// One value inside the block a step is upgrading.
#[derive(Debug)]
#[non_exhaustive]
pub enum Content {
    /// `true` or `false`.
    Flag(bool),
    /// A whole number.
    Integer(i64),
    /// A string.
    Text(String),
    /// An array.
    List(Vec<Content>),
    /// A part, variant, piece of text, or new block.
    Object(Fields),
    /// A sealed block.
    Child(Child),
    /// The value of an [`opaque`](crate::opaque) field.
    Json(Value),
}

/// The fields of a block, part or variant, by name.
#[derive(Debug, Default)]
pub struct Fields(BTreeMap<String, Content>);

/// Why a step stopped.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StepError(String);

impl StepError {
    /// Stops the step. The document is refused with this message.
    pub fn new(message: impl Into<String>) -> Self {
        Self(message.into())
    }
}

impl fmt::Display for StepError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl Error for StepError {}

impl Fields {
    /// No fields.
    #[must_use]
    pub fn new() -> Self {
        Self::default()
    }

    /// Adds a field, for building a part or block in one expression.
    #[must_use]
    pub fn with(mut self, name: &str, value: impl Into<Content>) -> Self {
        self.set(name, value);
        self
    }

    /// Writes a field, replacing what it held.
    pub fn set(&mut self, name: &str, value: impl Into<Content>) {
        self.0.insert(name.to_owned(), value.into());
    }

    /// Takes a field that must be there.
    ///
    /// # Errors
    ///
    /// Stops the step when the field is absent.
    pub fn take(&mut self, name: &str) -> Result<Content, StepError> {
        self.take_optional(name)
            .ok_or_else(|| StepError(format!("there is no \"{name}\" to take")))
    }

    /// Takes a field that may be left out.
    pub fn take_optional(&mut self, name: &str) -> Option<Content> {
        self.0.remove(name)
    }

    /// Looks at a field.
    #[must_use]
    pub fn get(&self, name: &str) -> Option<&Content> {
        self.0.get(name)
    }
}

impl Content {
    /// A new block, such as `Content::block("paragraph@1", fields)`. It may name
    /// an older version, which is upgraded in its turn.
    #[must_use]
    pub fn block(block_type: &str, fields: Fields) -> Self {
        Self::Object(fields.with("type", block_type))
    }

    /// The items of an array.
    ///
    /// # Errors
    ///
    /// Stops the step when this is not an array.
    pub fn into_list(self) -> Result<Vec<Self>, StepError> {
        match self {
            Self::List(items) => Ok(items),
            _ => Err(StepError::new("this is not a list")),
        }
    }

    /// The fields of a part, variant or piece of text.
    ///
    /// # Errors
    ///
    /// Stops the step when this is not an object. A sealed block can't be opened.
    pub fn into_fields(self) -> Result<Fields, StepError> {
        match self {
            Self::Object(fields) => Ok(fields),
            _ => Err(StepError::new("this is not an object")),
        }
    }

    /// The string, if this is one.
    #[must_use]
    pub fn as_text(&self) -> Option<&str> {
        match self {
            Self::Text(text) => Some(text),
            _ => None,
        }
    }
}

macro_rules! content_from {
    ($($from:ty => $variant:ident,)*) => {
        $(impl From<$from> for Content {
            fn from(value: $from) -> Self {
                Self::$variant(value.into())
            }
        })*
    };
}
content_from! {
    bool => Flag,
    i32 => Integer,
    i64 => Integer,
    &str => Text,
    String => Text,
    Fields => Object,
}

impl<T: Into<Self>> From<Vec<T>> for Content {
    fn from(items: Vec<T>) -> Self {
        Self::List(items.into_iter().map(Into::into).collect())
    }
}

impl<T: Into<Self>, const N: usize> From<[T; N]> for Content {
    fn from(items: [T; N]) -> Self {
        Self::List(items.into_iter().map(Into::into).collect())
    }
}

/// A block kept aside while a step runs.
pub(crate) struct Sealed {
    pub(crate) name: String,
    value: Value,
    place: Place,
    /// How many arrays and objects it nests as stored.
    height: usize,
    /// Whether it failed its own check or step, so an editor keeps it as stored.
    pub(crate) broken: bool,
}

/// Stands for a sealed block inside a step's result. No declaration has a field
/// with this name, so a stored block can't be mistaken for one.
const SEAL: &str = "\u{0}sealed";

impl Sealed {
    fn seal(mark: usize) -> Value {
        Value::Object(Map::from_iter([(SEAL.to_owned(), mark.into())]))
    }

    fn mark(value: &Value) -> Option<usize> {
        value.get(SEAL)?.as_u64()?.try_into().ok()
    }

    pub(crate) fn find<'s>(sealed: &'s [Self], value: &Value) -> Option<&'s Self> {
        if sealed.is_empty() {
            return None;
        }
        sealed.get(Self::mark(value)?)
    }

    /// A copy of a block of `version` with every seal replaced by its block. It
    /// looks only where a block can be, because opaque JSON may hold anything.
    pub(crate) fn open(
        catalogue: &Catalogue,
        sealed: &[Self],
        version: &Version,
        map: &Map<String, Value>,
    ) -> Map<String, Value> {
        let mut opened = map.clone();
        visit_fields(
            &version.fields,
            &mut opened,
            &Place::root(),
            &mut |value, _| {
                if let Some(found) = Self::find(sealed, value) {
                    *value = found.value.clone();
                }
                // A block made by an earlier step can itself hold seals.
                if let Value::Object(map) = value {
                    if let Some((_, version)) = catalogue.block_version(map) {
                        *map = Self::open(catalogue, sealed, version, map);
                    }
                }
            },
        );
        opened
    }
}

/// Where a value is.
#[derive(Clone)]
struct Place {
    /// Where it was stored, or where the stored block whose step made it was.
    pointer: String,
    /// Whether a step made it.
    made: bool,
    /// How many arrays and objects are around it now.
    level: usize,
    /// In a child field, how many bytes the part around it adds once a string
    /// here becomes an object. In a sentence a block is already an object.
    unshortened: Option<usize>,
}

impl Place {
    const fn root() -> Self {
        Self {
            pointer: String::new(),
            made: false,
            level: 0,
            unshortened: None,
        }
    }

    fn child(&self, segment: impl fmt::Display) -> Self {
        let mut child = self.clone();
        child.level += 1;
        child.unshortened = None;
        if !child.made {
            // Declared names and indexes need no escaping.
            child.pointer = format!("{}/{segment}", child.pointer);
        }
        child
    }
}

impl Sealed {
    fn broken(name: &str, value: Value, place: Place) -> Self {
        Self {
            name: name.to_owned(),
            height: height(&value),
            value,
            place,
            broken: true,
        }
    }
}

/// Upgrades stored content that has passed every check, and checks the result.
pub(crate) fn upgrade(
    catalogue: &Catalogue,
    root: Root<'_>,
    stored: &Value,
) -> Result<(Value, Passed), Refusal> {
    let mut upgrader = Upgrader::new(catalogue, stored)?;
    let mut current = stored.clone();
    upgrader.root(root, &mut current)?;
    // Each step was held to the size of the whole, so the running count is exact.
    debug_assert_eq!(Ok(upgrader.bytes), admit::size(&current));
    let passed = finished(catalogue, root, &current).map_err(after_upgrading)?;
    Ok((current, passed))
}

/// Upgrades what it can for an editor. Each block at a `broken` pointer, and each
/// block whose own step fails, is left exactly as stored.
///
/// Returns the content, and what is wrong with the steps that failed. Those
/// pointers are into that content.
pub(crate) fn open(
    catalogue: &Catalogue,
    root: Root<'_>,
    stored: &Value,
    broken: &[String],
) -> Result<(Value, Vec<Cause>), Refusal> {
    let mut upgrader = Upgrader::new(catalogue, stored)?;
    upgrader.opening = Some(Vec::new());
    let mut current = stored.clone();
    // Outer blocks come last. Once one is sealed, those inside it are gone.
    for pointer in broken.iter().rev() {
        let Some(value) = current.pointer_mut(pointer) else {
            continue;
        };
        let place = Place {
            pointer: pointer.clone(),
            ..Place::root()
        };
        let written = value.get("type").and_then(Value::as_str);
        let name = written.unwrap_or("block").to_owned();
        let seal = Sealed::seal(upgrader.sealed.len());
        let value = std::mem::replace(value, seal);
        upgrader.sealed.push(Sealed::broken(&name, value, place));
    }
    upgrader.root(root, &mut current)?;
    let faults = upgrader.opening.take().unwrap_or_default();
    let mut found = Vec::new();
    visit_root(root, &mut current, &mut |value, place| {
        unseal(catalogue, &mut upgrader.sealed, value, place, &mut found);
    });
    let causes = faults.into_iter().flat_map(|(mark, refusal)| {
        let place = found.iter().find(|(other, _)| *other == mark);
        let pointer = place.map_or_else(String::new, |(_, pointer)| pointer.clone());
        refusal.causes.into_iter().map(move |cause| Cause {
            pointer: pointer.clone(),
            ..cause
        })
    });
    Ok((current, causes.collect()))
}

/// Visits every block the root holds directly.
fn visit_root(root: Root<'_>, current: &mut Value, visit: &mut dyn FnMut(&mut Value, &Place)) {
    match (root, current) {
        (Root::Document(document), Value::Object(map)) => {
            if let Some(version) = document.decl.version(document.decl.current()) {
                visit_fields(&version.fields, map, &Place::root(), visit);
            }
        }
        (Root::Field(kind, _), current) => visit_blocks(kind, current, &Place::root(), visit),
        (Root::Document(_), _) => {}
    }
}

/// Puts back each block that was kept aside, and notes where it is now.
fn unseal(
    catalogue: &Catalogue,
    sealed: &mut [Sealed],
    value: &mut Value,
    place: &Place,
    found: &mut Vec<(usize, String)>,
) {
    let mark = Sealed::mark(value);
    if let Some(kept) = mark.and_then(|mark| sealed.get_mut(mark)) {
        found.extend(mark.map(|mark| (mark, place.pointer.clone())));
        // Only a block that a step made can hold seals of its own.
        let made = kept.place.made;
        *value = kept.value.take();
        if !made {
            return;
        }
    }
    let Value::Object(map) = value else { return };
    if let Some((_, version)) = catalogue.block_version(map) {
        visit_fields(&version.fields, map, place, &mut |value, place| {
            unseal(catalogue, sealed, value, place, found);
        });
    }
}

/// Whether anything here could be mistaken for a seal.
pub(crate) fn forged(value: &Value) -> bool {
    match value {
        Value::Array(items) => items.iter().any(forged),
        Value::Object(map) => map.contains_key(SEAL) || map.values().any(forged),
        _ => false,
    }
}

fn finished(catalogue: &Catalogue, root: Root<'_>, current: &Value) -> Result<Passed, Refusal> {
    admit::recheck(current)?;
    Checker::new(catalogue, Some(root.narrow())).root(root, current)
}

/// These pointers are into the upgraded content, so each message says so.
pub(crate) fn after_upgrading(mut refusal: Refusal) -> Refusal {
    for cause in &mut refusal.causes {
        let detail = cause.detail.take().unwrap_or_default();
        cause.detail = Some(format!("In the upgraded content: {detail}"));
    }
    refusal
}

struct Upgrader<'a> {
    catalogue: &'a Catalogue,
    causes: Causes<Code>,
    refused: usize,
    blocks: usize,
    halted: bool,
    /// The canonical size of the whole content, as upgraded so far.
    bytes: usize,
    /// Every block sealed so far. A step can put one inside a block it makes, so
    /// its seal outlives that step, and marks are never reused.
    sealed: Vec<Sealed>,
    /// For an editor, the blocks whose own steps failed, by their marks. For
    /// anyone else a failed step refuses the content.
    opening: Option<Vec<(usize, Refusal)>>,
}

impl<'a> Upgrader<'a> {
    fn new(catalogue: &'a Catalogue, stored: &Value) -> Result<Self, Refusal> {
        Ok(Self {
            catalogue,
            causes: Causes::new(),
            refused: 0,
            blocks: 0,
            halted: false,
            bytes: admit::size(stored)?,
            sealed: Vec::new(),
            opening: None,
        })
    }

    /// Upgrades the whole content and puts it in canonical form.
    fn root(&mut self, root: Root<'a>, current: &mut Value) -> Result<(), Refusal> {
        let place = Place::root();
        match (root, &mut *current) {
            (Root::Document(document), Value::Object(map)) => {
                match self.owner(&document.decl, std::mem::take(map), &place, 0) {
                    Ok(upgraded) => *map = upgraded,
                    Err(refusal) => self.refuse(refusal, &place),
                }
            }
            (Root::Field(kind, _), current) => self.enter(kind, current, &place, 0),
            (Root::Document(_), _) => {}
        }
        if let Some(refusal) = std::mem::take(&mut self.causes).finish() {
            return Err(refusal);
        }
        // A part that held an old paragraph may have a short form now, or lost one.
        match root {
            Root::Document(_) => tidy::document(self.catalogue, current),
            Root::Field(kind, _) => tidy::field(self.catalogue, kind, current),
        }
        Ok(())
    }

    fn refuse(&mut self, refusal: Refusal, place: &Place) {
        for cause in refusal.causes {
            let pointer = place.pointer.clone();
            self.causes.push_cause(Cause { pointer, ..cause });
            self.refused += 1;
        }
    }

    /// Opens a block's seal, if it has one, and upgrades the block.
    fn block(&mut self, value: &mut Value, place: &Place, depth: usize) {
        let mark = Sealed::mark(value);
        if let Some(found) = mark.and_then(|mark| self.sealed.get_mut(mark)) {
            if found.broken {
                return;
            }
            *value = found.value.take();
            let place = Place {
                pointer: found.place.pointer.clone(),
                made: found.place.made,
                ..place.clone()
            };
            self.opened(value, &place, depth);
        } else {
            self.opened(value, place, depth);
        }
    }

    fn opened(&mut self, value: &mut Value, place: &Place, depth: usize) {
        // Steps can make blocks that make blocks, so the first limit met ends it.
        // Past the most causes a refusal keeps, no more can be said.
        if self.halted || self.refused > MAX_CAUSES {
            return;
        }
        self.blocks += 1;
        let over = if depth == limits::BLOCK_DEPTH {
            Some((Code::DepthExceeded, "nests more than 32 blocks deep"))
        } else if self.blocks > limits::BLOCKS {
            Some((Code::LimitExceeded, "holds more than 20,000 blocks"))
        } else {
            None
        };
        if let Some((code, limit)) = over {
            self.halt(code, limit, place);
            return;
        }
        if let Some(words) = plain_paragraph(value) {
            let paragraph = self.catalogue.blocks.get("paragraph");
            if paragraph.is_none_or(|block| block.decl.current() == 1) {
                return;
            }
            // No later version has a short form.
            *value = long_paragraph(words.clone());
            if let Some(around) = place.unshortened {
                self.bytes += LONG_PARAGRAPH.len() + around;
            }
        }
        let Value::Object(map) = value else { return };
        let Some((decl, version)) = self.catalogue.block_version(map) else {
            return;
        };
        let steps = version.number < decl.current();
        let kept = (steps && self.opening.is_some()).then(|| (map.clone(), self.bytes));
        match (
            self.owner(decl, std::mem::take(map), place, depth + 1),
            kept,
        ) {
            (Ok(upgraded), _) => *map = upgraded,
            (Err(refusal), Some((kept, bytes))) => {
                self.bytes = bytes;
                let mark = self.sealed.len();
                let kept = Sealed::broken(&decl.name, Value::Object(kept), place.clone());
                self.sealed.push(kept);
                *value = Sealed::seal(mark);
                self.opening.get_or_insert_default().push((mark, refusal));
            }
            (Err(refusal), None) => self.refuse(refusal, place),
        }
    }

    fn halt(&mut self, code: Code, limit: &str, place: &Place) {
        self.halted = true;
        let detail = format!("Once upgraded, this content {limit}. Split it.");
        self.causes
            .push_with_detail(code, place.pointer.as_str(), detail);
    }

    /// Moves one block or document through its steps, then enters it. `depth`
    /// is the depth of the blocks directly inside it.
    fn owner(
        &mut self,
        decl: &'a Decl,
        mut map: Map<String, Value>,
        place: &Place,
        depth: usize,
    ) -> Result<Map<String, Value>, Refusal> {
        let key = decl.owner.key();
        let number = map.get(key).and_then(Value::as_str);
        let Some(mut version) = number
            .and_then(crate::syntax::parse_type)
            .and_then(|(_, number)| decl.version(number))
        else {
            return Ok(map);
        };
        let mut place = place.clone();
        while let Some(next) = decl.version(version.number + 1) {
            let step = Step {
                catalogue: self.catalogue,
                decl,
                from: version,
                to: next,
            };
            let stepped = step.run(map, &mut self.sealed, &place)?;
            // A later step could bring the content back inside a limit.
            self.bytes = self.bytes + stepped.bytes - stepped.bytes_before;
            let over = if place.level + stepped.height > limits::JSON_DEPTH {
                Some((Code::DepthExceeded, "nests JSON more than 256 deep"))
            } else if self.bytes > limits::DOCUMENT_BYTES {
                Some((Code::LimitExceeded, "is over 8 MiB"))
            } else {
                None
            };
            if let Some((code, limit)) = over {
                self.halt(code, limit, &place);
                return Ok(Map::new());
            }
            map = stepped.map;
            place.made = true;
            version = next;
        }
        visit_fields(&version.fields, &mut map, &place, &mut |value, place| {
            self.block(value, place, depth);
        });
        Ok(map)
    }

    fn enter(&mut self, kind: &Kind, value: &mut Value, place: &Place, depth: usize) {
        visit_blocks(kind, value, place, &mut |value, place| {
            self.block(value, place, depth);
        });
    }
}

/// What [`long_paragraph`] writes around its words.
const LONG_PARAGRAPH: &str = r#"{"text":,"type":"paragraph@1"}"#;

/// The object a string in a child field stands for.
fn long_paragraph(words: Value) -> Value {
    Value::Object(Map::from_iter([
        ("type".to_owned(), "paragraph@1".into()),
        ("text".to_owned(), words),
    ]))
}

/// Visits every block a field holds directly, in its parts, variants and text.
fn visit_blocks(
    kind: &Kind,
    value: &mut Value,
    place: &Place,
    visit: &mut dyn FnMut(&mut Value, &Place),
) {
    match (kind, value) {
        (Kind::Children(_), Value::Array(blocks)) => {
            let around = place.unshortened.filter(|_| blocks.len() == 1).unwrap_or(0);
            for (index, block) in blocks.iter_mut().enumerate() {
                let mut place = place.child(index);
                place.unshortened = Some(around);
                visit(block, &place);
            }
        }
        (Kind::Inline(_), Value::Array(pieces)) => {
            for (index, piece) in pieces.iter_mut().enumerate() {
                if piece.get("type").is_some() || Sealed::mark(piece).is_some() {
                    visit(piece, &place.child(index));
                    // A string here is only words, so a paragraph has its long form.
                    if piece.is_string() {
                        *piece = long_paragraph(piece.take());
                    }
                }
            }
        }
        (Kind::Parts(rule), Value::Array(parts)) => {
            for (index, part) in parts.iter_mut().enumerate() {
                let place = place.child(index);
                match (&mut *part, &rule.short) {
                    (Value::String(_), Some(short)) => {
                        // The string is a paragraph. Only another block spells the
                        // part out, which puts it in an object and an array.
                        let inside = Place {
                            level: place.level + 2,
                            unshortened: Some(around_short(short)),
                            ..place
                        };
                        visit(part, &inside);
                        if !part.is_string() {
                            let block = Value::Array(vec![part.take()]);
                            *part = Value::Object(Map::from_iter([(short.clone(), block)]));
                        }
                    }
                    (Value::Object(map), Some(short)) if map.len() == 1 => {
                        // Stored as a string if this holds one plain paragraph.
                        let mut inside = place.child(short);
                        inside.unshortened = Some(around_short(short));
                        let field = rule.fields.iter().find(|field| field.name == *short);
                        if let (Some(field), Some(value)) = (field, map.get_mut(short)) {
                            visit_blocks(&field.kind, value, &inside, visit);
                        } else {
                            visit_fields(&rule.fields, map, &place, visit);
                        }
                    }
                    (Value::Object(map), _) => visit_fields(&rule.fields, map, &place, visit),
                    _ => {}
                }
            }
        }
        (Kind::Variants(variants), Value::Object(map)) => {
            let chosen = variants.iter().find(|(kind, _)| {
                map.get("kind")
                    .is_some_and(|written| written == kind.as_str())
            });
            if let Some((_, fields)) = chosen {
                visit_fields(fields, map, place, visit);
            }
        }
        _ => {}
    }
}

/// The size of `{"body":[]}`, where `body` is the short field.
const fn around_short(short: &str) -> usize {
    short.len() + r#"{"":[]}"#.len()
}

fn visit_fields(
    fields: &[Field],
    map: &mut Map<String, Value>,
    place: &Place,
    visit: &mut dyn FnMut(&mut Value, &Place),
) {
    for field in fields {
        if let Some(value) = map.get_mut(&field.name) {
            visit_blocks(&field.kind, value, &place.child(&field.name), visit);
        }
    }
}

/// Visits everything that looks like a seal where a block can go, in an object
/// and in the unsealed blocks it holds.
fn visit_seals(
    catalogue: &Catalogue,
    fields: &[Field],
    map: &mut Map<String, Value>,
    place: &Place,
    visit: &mut dyn FnMut(&mut Value, usize, &Place),
) {
    visit_fields(fields, map, place, &mut |value, place| {
        if let Some(mark) = Sealed::mark(value) {
            visit(value, mark, place);
        } else if let Value::Object(map) = value {
            if let Some((_, version)) = catalogue.block_version(map) {
                visit_seals(catalogue, &version.fields, map, place, visit);
            }
        }
    });
}

/// How an object that holds seals would be stored. It copies the object's own
/// content and plain paragraphs, and only measures its other blocks.
struct StoredForm {
    own: Value,
    /// The most arrays and objects down to the bottom of a measured block, and
    /// where that block is.
    deepest: (usize, String),
}

impl StoredForm {
    fn of(
        catalogue: &Catalogue,
        sealed: &[Sealed],
        (decl, version): (&Decl, &Version),
        map: &Map<String, Value>,
    ) -> Self {
        let mut own = map.clone();
        let mut deepest = (0, String::new());
        let root = Place::root();
        let fields = &version.fields;
        visit_seals(
            catalogue,
            fields,
            &mut own,
            &root,
            &mut |value, mark, place| {
                let Some(child) = sealed.get(mark) else {
                    return;
                };
                // Where it goes decides whether a plain paragraph is a string, and
                // whether the part around it is one too.
                if let Some(words) = plain_paragraph(&child.value) {
                    *value = words.clone();
                    return;
                }
                *value = Value::Object(Map::new());
                let height = place.level + child.height;
                if height > deepest.0 {
                    deepest = (height, place.pointer.clone());
                }
            },
        );
        tidy::versioned(catalogue, decl, version, &mut own);
        Self {
            own: Value::Object(own),
            deepest,
        }
    }

    fn height(&self) -> usize {
        height(&self.own).max(self.deepest.0)
    }

    /// Checks it against the rules stored JSON has to meet wherever it is.
    fn admit(&self) -> Result<(), Refusal> {
        admit::recheck(&self.own)?;
        let (height, pointer) = &self.deepest;
        if *height > limits::JSON_DEPTH {
            return Err(admit::too_deep(pointer.clone()));
        }
        Ok(())
    }
}

/// How many arrays and objects a value nests, itself included.
fn height(value: &Value) -> usize {
    let inside = match value {
        Value::Array(items) => items.iter().map(height).max(),
        Value::Object(map) => map.values().map(height).max(),
        _ => return 0,
    };
    1 + inside.unwrap_or(0)
}

/// The words of a `paragraph@1` that is a string in a child field.
fn plain_paragraph(value: &Value) -> Option<&Value> {
    let words = match value {
        Value::Object(map) if map.len() == 2 && map.get("type")? == "paragraph@1" => {
            map.get("text")?
        }
        other => other,
    };
    words.is_string().then_some(words)
}

/// What a step made of a block, and how it changed the whole content. The two
/// sizes leave out the same sealed blocks, so only their difference means much.
struct Stepped {
    map: Map<String, Value>,
    bytes_before: usize,
    bytes: usize,
    height: usize,
}

/// One version step of one block or document.
struct Step<'a> {
    catalogue: &'a Catalogue,
    decl: &'a Decl,
    from: &'a Version,
    to: &'a Version,
}

impl Step<'_> {
    fn run(
        &self,
        mut map: Map<String, Value>,
        sealed: &mut Vec<Sealed>,
        place: &Place,
    ) -> Result<Stepped, Refusal> {
        let key = self.decl.owner.key();
        let given = self.seal(&mut map, sealed, place);
        let before = StoredForm::of(self.catalogue, sealed, (self.decl, self.from), &map);
        let bytes_before = admit::size(&before.own)?;
        map.remove(key);
        let ids = Self::ids(&self.from.fields, &map);
        let own_id = map.get("id").cloned();

        let Some(step) = &self.from.upgrade else {
            return Err(self.fault(Code::UpgradeFailed, "it has no step"));
        };
        let result = step(self.contents(&self.from.fields, map))
            .map_err(|error| self.fault(Code::UpgradeFailed, &format!("it stopped: {error}")))?;

        let mut returned = BTreeMap::new();
        let mut map = object(result, &mut String::new(), &mut returned);
        self.returned_once(&given, &returned, &mut map, sealed)?;
        if map.contains_key(key) {
            let what = format!("it wrote \"{key}\", which Nightfire writes");
            return Err(self.fault(Code::UpgradeInvalid, &what));
        }
        if map.get("id") != own_id.as_ref() {
            return Err(self.fault(Code::UpgradeChangedIds, "it changed the block's own ID"));
        }
        let version = format!("{}@{}", self.decl.name, self.to.number);
        map.insert(key.to_owned(), version.into());

        // A step can't tell whether a sealed child is a plain string, so it can't
        // choose between two forms. That is not a fault.
        tidy::versioned(self.catalogue, self.decl, self.to, &mut map);
        // A later step could remove what no stored content may hold.
        let form = StoredForm::of(self.catalogue, sealed, (self.decl, self.to), &map);
        form.admit().map_err(|refusal| self.invalid(&refusal))?;
        let after = Checker::step(self.catalogue, sealed, self.decl, self.to, &map)
            .map_err(|refusal| self.invalid(&refusal))?;
        if after != ids {
            let what = after.symmetric_difference(&ids).next();
            let what = what.map_or("", String::as_str);
            let what = format!("it added or removed the ID \"{what}\"");
            return Err(self.fault(Code::UpgradeChangedIds, &what));
        }
        Ok(Stepped {
            map,
            bytes_before,
            bytes: admit::size(&form.own)?,
            height: form.height(),
        })
    }

    /// Proves each block given came back once, where a block can go. `returned`
    /// holds where the step put each [`Child`]. JSON that only looks like a seal
    /// has no entry there, so it can't stand in for one.
    fn returned_once(
        &self,
        given: &[usize],
        returned: &BTreeMap<String, usize>,
        map: &mut Map<String, Value>,
        sealed: &[Sealed],
    ) -> Result<(), Refusal> {
        let mut placed: BTreeMap<usize, usize> = BTreeMap::new();
        let mut strange = false;
        let root = Place::root();
        visit_seals(
            self.catalogue,
            &self.to.fields,
            map,
            &root,
            &mut |_, mark, place| {
                if returned.get(&place.pointer) == Some(&mark) {
                    *placed.entry(mark).or_default() += 1;
                } else {
                    strange = true;
                }
            },
        );
        for mark in given {
            let (did, wrongly) = match placed.remove(mark) {
                Some(1) => continue,
                Some(_) => ("repeated", ""),
                None if returned.values().any(|found| found == mark) => {
                    ("put", " where no block can go")
                }
                None => ("dropped", ""),
            };
            let child = &sealed[*mark];
            let what = format!(
                "it {did} the {} at \"{}\"{wrongly}",
                child.name, child.place.pointer
            );
            return Err(self.fault(Code::UpgradeLostBlock, &what));
        }
        if strange || !placed.is_empty() {
            let what = "it returned a block it was not given";
            return Err(self.fault(Code::UpgradeLostBlock, what));
        }
        Ok(())
    }

    fn fault(&self, code: Code, what: &str) -> Refusal {
        let detail = format!(
            "{} can't move from @{} to @{}: {what}. The fault is in that {}'s upgrade, not in \
             this content.",
            self.decl.name,
            self.from.number,
            self.to.number,
            self.decl.owner.noun()
        );
        Refusal::with_detail(code, "", detail)
    }

    fn invalid(&self, refusal: &Refusal) -> Refusal {
        let duplicate = |cause: &&Cause| cause.code == Code::IdDuplicate;
        if let Some(cause) = refusal.causes.iter().find(duplicate) {
            let what = format!("it repeated the ID at \"{}\"", cause.pointer);
            return self.fault(Code::UpgradeChangedIds, &what);
        }
        let what = refusal.causes.first().map_or_else(String::new, |cause| {
            let detail = cause.detail.as_deref().unwrap_or_default();
            let detail = detail.strip_suffix('.').unwrap_or(detail);
            format!("its result is wrong at \"{}\": {detail}", cause.pointer)
        });
        self.fault(Code::UpgradeInvalid, &what)
    }

    /// Moves every block out of `map` and leaves its seal. Returns the marks.
    fn seal(
        &self,
        map: &mut Map<String, Value>,
        sealed: &mut Vec<Sealed>,
        place: &Place,
    ) -> Vec<usize> {
        let mut marks = Vec::new();
        visit_fields(&self.from.fields, map, place, &mut |value, place| {
            // A block given to the step before keeps its seal.
            if let Some(mark) = Sealed::mark(value) {
                marks.push(mark);
                return;
            }
            let name = value
                .get("type")
                .and_then(Value::as_str)
                .and_then(crate::syntax::parse_type)
                .map_or("paragraph", |(name, _)| name)
                .to_owned();
            // Only a block that a step made can hold seals of its own.
            let made = match &*value {
                Value::Object(map) if place.made => self
                    .catalogue
                    .block_version(map)
                    .map(|declared| StoredForm::of(self.catalogue, sealed, declared, map).height()),
                _ => None,
            };
            let height = made.unwrap_or_else(|| height(value));
            let mark = sealed.len();
            marks.push(mark);
            sealed.push(Sealed {
                name,
                value: std::mem::replace(value, Sealed::seal(mark)),
                place: place.clone(),
                height,
                broken: false,
            });
        });
        marks
    }

    /// The IDs of the object and its parts, but of nothing sealed.
    fn ids(fields: &[Field], map: &Map<String, Value>) -> BTreeSet<String> {
        fn visit(fields: &[Field], map: &Map<String, Value>, ids: &mut BTreeSet<String>) {
            ids.extend(map.get("id").and_then(Value::as_str).map(str::to_owned));
            for field in fields {
                match (&field.kind, map.get(&field.name)) {
                    (Kind::Parts(Parts { fields, .. }), Some(Value::Array(parts))) => {
                        for part in parts.iter().filter_map(Value::as_object) {
                            visit(fields, part, ids);
                        }
                    }
                    (Kind::Variants(variants), Some(Value::Object(map))) => {
                        for (kind, fields) in variants {
                            if map
                                .get("kind")
                                .is_some_and(|written| written == kind.as_str())
                            {
                                visit(fields, map, ids);
                            }
                        }
                    }
                    _ => {}
                }
            }
        }
        let mut ids = BTreeSet::new();
        visit(fields, map, &mut ids);
        ids
    }

    fn contents(&self, fields: &[Field], map: Map<String, Value>) -> Fields {
        let members = map.into_iter().map(|(name, value)| {
            let field = fields.iter().find(|field| field.name == name);
            let content = match field.map(|field| &field.kind) {
                Some(Kind::Opaque(_)) => Content::Json(value),
                Some(Kind::Parts(rule)) => self.list(value, &rule.fields),
                Some(Kind::Variants(variants)) => {
                    let written = value.get("kind").and_then(Value::as_str);
                    let chosen = variants
                        .iter()
                        .find(|(kind, _)| Some(kind.as_str()) == written);
                    let fields = chosen.map_or(&[][..], |(_, fields)| fields.as_slice());
                    self.content(value, fields)
                }
                _ => self.content(value, &[]),
            };
            (name, content)
        });
        Fields(members.collect())
    }

    fn list(&self, value: Value, fields: &[Field]) -> Content {
        match value {
            Value::Array(items) => {
                let items = items.into_iter();
                Content::List(items.map(|item| self.content(item, fields)).collect())
            }
            other => self.content(other, fields),
        }
    }

    fn content(&self, value: Value, fields: &[Field]) -> Content {
        if let Some(mark) = Sealed::mark(&value) {
            return Content::Child(Child { mark });
        }
        match value {
            Value::Bool(flag) => Content::Flag(flag),
            Value::String(text) => Content::Text(text),
            Value::Array(_) => self.list(value, fields),
            Value::Object(map) => Content::Object(self.contents(fields, map)),
            Value::Number(ref number) => number
                .as_i64()
                .map_or(Content::Json(value.clone()), Content::Integer),
            Value::Null => Content::Json(Value::Null),
        }
    }
}

/// Writes a step's result as JSON, noting where it put each block it was given.
fn object(
    fields: Fields,
    pointer: &mut String,
    returned: &mut BTreeMap<String, usize>,
) -> Map<String, Value> {
    let members = fields.0.into_iter();
    members
        .map(|(name, content)| {
            let value = json_at(&name, content, pointer, returned);
            (name, value)
        })
        .collect()
}

fn json_at(
    segment: &str,
    content: Content,
    pointer: &mut String,
    returned: &mut BTreeMap<String, usize>,
) -> Value {
    let length = pointer.len();
    pointer.push('/');
    pointer.push_str(&escape_pointer_segment(segment));
    let value = match content {
        Content::Flag(flag) => flag.into(),
        Content::Integer(number) => number.into(),
        Content::Text(text) => text.into(),
        Content::List(items) => {
            let items = items.into_iter().enumerate();
            items
                .map(|(index, item)| json_at(&index.to_string(), item, pointer, returned))
                .collect()
        }
        Content::Object(fields) => Value::Object(object(fields, pointer, returned)),
        Content::Child(child) => {
            returned.insert(pointer.clone(), child.mark);
            Sealed::seal(child.mark)
        }
        Content::Json(value) => value,
    };
    pointer.truncate(length);
    value
}
