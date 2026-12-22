//! How a product declares blocks, documents and fields.

use std::{collections::BTreeSet, fmt, ops::RangeInclusive, sync::Arc};

use serde::{Serialize, Serializer};
use serde_json::{Map, Value};

use crate::{
    catalogue::{Members, Shallowest},
    code::{Cause, Code},
    limits,
    upgrade::{Fields, StepError},
};

/// The group of blocks that ordinary content accepts.
pub const FLOW: &str = "flow";
/// The group of blocks allowed inside a sentence.
pub const INLINE: &str = "inline";

pub(crate) type Rule = Arc<dyn Fn(&Map<String, Value>, &mut Findings) + Send + Sync>;
pub(crate) type Step = Arc<dyn Fn(Fields) -> Result<Fields, StepError> + Send + Sync>;
type OpaqueCheck = Arc<dyn Fn(&Value) -> Result<(), String> + Send + Sync>;

/// One named field of a block, part, variant or document.
#[derive(Debug, Clone, Serialize)]
pub struct Field {
    pub(crate) name: String,
    pub(crate) required: bool,
    pub(crate) kind: Kind,
}

/// A field that is always written.
pub fn required(name: &str, kind: impl Into<FieldKind>) -> Field {
    Field {
        name: name.to_owned(),
        required: true,
        kind: kind.into().0,
    }
}

/// A field that is left out when it holds nothing or its default.
pub fn optional(name: &str, kind: impl Into<FieldKind>) -> Field {
    Field {
        required: false,
        ..required(name, kind)
    }
}

/// What a field holds. Make one with [`plain`], [`children`] and the other
/// functions here.
#[derive(Debug, Clone)]
pub struct FieldKind(pub(crate) Kind);

#[derive(Debug, Clone, Serialize)]
pub(crate) enum Kind {
    Text(Text),
    Inline(Inline),
    Integer(Integer),
    Flag,
    Choice(Choice),
    Set(Set),
    Media(String),
    Link,
    Reference(Target),
    Children(Children),
    Parts(Parts),
    Variants(Vec<(String, Vec<Field>)>),
    Opaque(Opaque),
}

macro_rules! field_kinds {
    ($($kind:ident)*) => {
        $(impl From<$kind> for FieldKind {
            fn from(kind: $kind) -> Self {
                Self(Kind::$kind(kind))
            }
        })*
    };
}
field_kinds!(Text Inline Integer Choice Set Children Parts Opaque);

/// How a string is read.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum TextStyle {
    /// Words to display. A newline displays as a space.
    Plain,
    /// Code, kept exactly.
    Code,
    /// TeX, kept exactly.
    Tex,
    /// Strict Markdown source.
    Markdown,
}

/// A string field.
#[derive(Debug, Clone, Serialize)]
pub struct Text {
    pub(crate) style: TextStyle,
    pub(crate) min: usize,
    pub(crate) max: usize,
}

impl Text {
    pub(crate) const fn new(style: TextStyle) -> Self {
        Self {
            style,
            min: 1,
            max: match style {
                TextStyle::Plain => limits::PLAIN_CHARS,
                TextStyle::Code | TextStyle::Tex | TextStyle::Markdown => limits::LONG_CHARS,
            },
        }
    }

    /// The fewest characters: 1 unless set.
    #[must_use]
    pub fn min(self, min: usize) -> Self {
        Self { min, ..self }
    }

    /// The most characters.
    #[must_use]
    pub fn max(self, max: usize) -> Self {
        Self { max, ..self }
    }
}

/// Plain words, never read as markdown.
#[must_use]
pub fn plain() -> Text {
    Text::new(TextStyle::Plain)
}

/// Program code, kept exactly.
#[must_use]
pub fn code() -> Text {
    Text::new(TextStyle::Code)
}

/// TeX, kept exactly.
#[must_use]
pub fn tex() -> Text {
    Text::new(TextStyle::Tex)
}

/// Text in the frozen Nightfire Markdown dialect.
#[must_use]
pub fn markdown() -> Text {
    Text::new(TextStyle::Markdown)
}

/// Text with styles, links, breaks, maths and [`INLINE`] blocks.
#[derive(Debug, Clone, Serialize)]
pub struct Inline {
    pub(crate) accepts: BTreeSet<String>,
    pub(crate) min: usize,
    pub(crate) max: usize,
}

impl Inline {
    /// The blocks or groups allowed in the sentence: [`INLINE`] unless set.
    #[must_use]
    pub fn accepts<'n>(self, names: impl IntoIterator<Item = &'n str>) -> Self {
        Self {
            accepts: owned(names),
            ..self
        }
    }

    /// The fewest pieces: 1 unless set. A plain string is one piece. Set to 0 to
    /// allow `""` in a required field.
    #[must_use]
    pub fn min(self, min: usize) -> Self {
        Self { min, ..self }
    }

    /// The most pieces.
    #[must_use]
    pub fn max(self, max: usize) -> Self {
        Self { max, ..self }
    }
}

/// Text with styles, links, breaks, maths and [`INLINE`] blocks.
#[must_use]
pub fn inline() -> Inline {
    Inline {
        accepts: owned([INLINE]),
        min: 1,
        max: limits::PIECES,
    }
}

/// A whole number.
#[derive(Debug, Clone, Serialize)]
pub struct Integer {
    pub(crate) range: RangeInclusive<i64>,
    pub(crate) default: Option<i64>,
}

impl Integer {
    /// The value an absent field means. It is never written.
    #[must_use]
    pub fn default(self, default: i64) -> Self {
        Self {
            default: Some(default),
            ..self
        }
    }
}

/// A whole number in `range`.
#[must_use]
pub fn integer(range: RangeInclusive<i64>) -> Integer {
    Integer {
        range,
        default: None,
    }
}

/// `true`, or left out.
#[must_use]
pub fn flag() -> FieldKind {
    FieldKind(Kind::Flag)
}

/// One of several words.
#[derive(Debug, Clone, Serialize)]
pub struct Choice {
    pub(crate) words: Vec<String>,
    pub(crate) default: Option<String>,
}

impl Choice {
    /// The word an absent field means. It is never written.
    #[must_use]
    pub fn default(self, default: &str) -> Self {
        Self {
            default: Some(default.to_owned()),
            ..self
        }
    }
}

/// One of `words`.
pub fn choice<'n>(words: impl IntoIterator<Item = &'n str>) -> Choice {
    Choice {
        words: words.into_iter().map(str::to_owned).collect(),
        default: None,
    }
}

/// Some of several words, written in their declared order.
#[derive(Debug, Clone, Serialize)]
pub struct Set {
    pub(crate) words: Vec<String>,
    pub(crate) min: usize,
}

impl Set {
    /// The fewest words: 1 unless set.
    #[must_use]
    pub fn min(self, min: usize) -> Self {
        Self { min, ..self }
    }
}

/// Some of `words`, written in this order.
pub fn set<'n>(words: impl IntoIterator<Item = &'n str>) -> Set {
    Set {
        words: words.into_iter().map(str::to_owned).collect(),
        min: 1,
    }
}

/// A media ID. The host understands `role`.
#[must_use]
pub fn media(role: &str) -> FieldKind {
    FieldKind(Kind::Media(role.to_owned()))
}

/// An address.
#[must_use]
pub fn link() -> FieldKind {
    FieldKind(Kind::Link)
}

/// What a [`reference()`] points at.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub enum Target {
    /// A block, by type name.
    Block(String),
    /// A part, by its owner's name and the path of part fields to it.
    Part(String, String),
}

/// A block of type `name`.
#[must_use]
pub fn to_block(name: &str) -> Target {
    Target::Block(name.to_owned())
}

/// A part of the block or document `owner`, such as `tokens` or `rows.cells`.
#[must_use]
pub fn to_part(owner: &str, path: &str) -> Target {
    Target::Part(owner.to_owned(), path.to_owned())
}

/// The ID of something in the same document.
#[must_use]
pub fn reference(target: Target) -> FieldKind {
    FieldKind(Kind::Reference(target))
}

/// A named array of blocks.
#[derive(Debug, Clone, Serialize)]
pub struct Children {
    pub(crate) accepts: BTreeSet<String>,
    pub(crate) min: usize,
    pub(crate) max: usize,
}

impl Children {
    /// Accepts another block or group too.
    #[must_use]
    pub fn or(mut self, name: &str) -> Self {
        self.accepts.insert(name.to_owned());
        self
    }

    /// The fewest blocks: 1 unless set.
    #[must_use]
    pub fn min(self, min: usize) -> Self {
        Self { min, ..self }
    }

    /// The most blocks.
    #[must_use]
    pub fn max(self, max: usize) -> Self {
        Self { max, ..self }
    }
}

/// Blocks of the named type or group.
#[must_use]
pub fn children(accepts: &str) -> Children {
    Children {
        accepts: owned([accepts]),
        min: 1,
        max: limits::ITEMS,
    }
}

/// A named array of parts.
#[derive(Debug, Clone, Serialize)]
pub struct Parts {
    pub(crate) fields: Vec<Field>,
    pub(crate) ids: Id,
    pub(crate) min: usize,
    pub(crate) max: usize,
    pub(crate) short: Option<String>,
}

impl Parts {
    /// The parts' ID rule: optional unless set.
    #[must_use]
    pub fn ids(self, ids: Id) -> Self {
        Self { ids, ..self }
    }

    /// The fewest parts: 1 unless set.
    #[must_use]
    pub fn min(self, min: usize) -> Self {
        Self { min, ..self }
    }

    /// The most parts.
    #[must_use]
    pub fn max(self, max: usize) -> Self {
        Self { max, ..self }
    }

    /// Writes a part as a string when `child` is its only field and holds one
    /// plain string. Every other field must be optional.
    #[must_use]
    pub fn short(self, child: &str) -> Self {
        Self {
            short: Some(child.to_owned()),
            ..self
        }
    }
}

/// Objects that belong to their block, such as rows or options.
pub fn parts(fields: impl IntoIterator<Item = Field>) -> Parts {
    Parts {
        fields: fields.into_iter().collect(),
        ids: Id::optional(),
        min: 1,
        max: limits::ITEMS,
        short: None,
    }
}

/// One of several objects, chosen by `kind`.
pub fn variants<'n, F: IntoIterator<Item = Field>>(
    kinds: impl IntoIterator<Item = (&'n str, F)>,
) -> FieldKind {
    FieldKind(Kind::Variants(
        kinds
            .into_iter()
            .map(|(kind, fields)| (kind.to_owned(), fields.into_iter().collect()))
            .collect(),
    ))
}

/// JSON that another format owns.
#[derive(Clone)]
pub struct Opaque(pub(crate) OpaqueCheck);

impl Serialize for Opaque {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_unit()
    }
}

impl fmt::Debug for Opaque {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Opaque")
    }
}

/// JSON that another format owns, such as a workbook. `check` returns a message
/// saying what to write instead. Nothing in it is treated as a block.
pub fn opaque(check: impl Fn(&Value) -> Result<(), String> + Send + Sync + 'static) -> Opaque {
    Opaque(Arc::new(check))
}

/// What an ID here is, and its test.
type IdFormat = (String, fn(&str) -> bool);

/// Whether something needs an ID, and any stricter grammar for it.
#[derive(Debug, Clone, Serialize)]
pub struct Id {
    pub(crate) required: bool,
    #[serde(serialize_with = "id_format_name")]
    pub(crate) format: Option<IdFormat>,
}

fn id_format_name<S: Serializer>(
    format: &Option<IdFormat>,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    format.as_ref().map(|(name, _)| name).serialize(serializer)
}

impl Id {
    /// An ID may be left out.
    #[must_use]
    pub const fn optional() -> Self {
        Self {
            required: false,
            format: None,
        }
    }

    /// An ID is always written, because something refers to it.
    #[must_use]
    pub const fn required() -> Self {
        Self {
            required: true,
            format: None,
        }
    }

    /// Narrows the ID grammar. `description` completes "An ID here is …".
    #[must_use]
    pub fn format(self, description: &str, test: fn(&str) -> bool) -> Self {
        Self {
            format: Some((description.to_owned(), test)),
            ..self
        }
    }
}

/// What a rule found.
#[derive(Debug, Default)]
pub struct Findings {
    pub(crate) refusals: Vec<Cause>,
    pub(crate) warnings: Vec<Cause>,
}

impl Findings {
    /// Refuses the content. `code` carries the product's own prefix. `pointer`
    /// is a JSON Pointer from the block or document the rule is on, and
    /// `detail` says what to write instead.
    pub fn refuse(&mut self, code: &'static str, pointer: &str, detail: impl Into<String>) {
        self.refuse_as(Code::Product(code), pointer, detail);
    }

    /// Warns without refusing, with the same arguments as [`Findings::refuse`].
    pub fn warn(&mut self, code: &'static str, pointer: &str, detail: impl Into<String>) {
        self.warn_as(Code::Product(code), pointer, detail);
    }

    pub(crate) fn refuse_as(&mut self, code: Code, pointer: &str, detail: impl Into<String>) {
        self.refusals
            .push(Cause::with_detail(code, pointer, detail));
    }

    pub(crate) fn warn_as(&mut self, code: Code, pointer: &str, detail: impl Into<String>) {
        self.warnings
            .push(Cause::with_detail(code, pointer, detail));
    }
}

/// What a declaration's author has said so far. [`crate::Catalogue`] checks it.
pub(crate) struct Draft {
    pub(crate) name: String,
    pub(crate) ids: Id,
    pub(crate) versions: Vec<(u32, Vec<Field>)>,
    pub(crate) rules: Vec<(u32, Rule)>,
    pub(crate) upgrades: Vec<(u32, Step)>,
}

impl Draft {
    fn new(name: &str) -> Self {
        Self {
            name: name.to_owned(),
            ids: Id::optional(),
            versions: Vec::new(),
            rules: Vec::new(),
            upgrades: Vec::new(),
        }
    }
}

/// A block type: every version it still reads, and the steps between them.
pub struct BlockType {
    pub(crate) draft: Draft,
    pub(crate) groups: BTreeSet<String>,
}

/// A document type, named by the root's `schema`.
pub struct Document {
    pub(crate) draft: Draft,
    pub(crate) narrow: Narrow,
}

/// Which blocks may appear anywhere under a root, and how deep.
#[derive(Debug, Clone, Serialize)]
pub(crate) struct Narrow {
    pub(crate) allow: Option<BTreeSet<String>>,
    pub(crate) max_depth: usize,
    /// The catalogue's members that `allow` leaves in, once it is built.
    #[serde(skip)]
    pub(crate) members: Option<Members>,
    /// The same for the catalogue's shallowest types.
    #[serde(skip)]
    pub(crate) shallowest: Option<Shallowest>,
}

impl Default for Narrow {
    fn default() -> Self {
        Self {
            allow: None,
            max_depth: limits::BLOCK_DEPTH,
            members: None,
            shallowest: None,
        }
    }
}

/// Starts a block type. A product's name needs its prefix: `acme.tip`.
#[must_use]
pub fn block(name: &str) -> BlockType {
    BlockType {
        draft: Draft::new(name),
        groups: BTreeSet::new(),
    }
}

/// Starts a document type. Its name needs the product's prefix.
#[must_use]
pub fn document(name: &str) -> Document {
    Document {
        draft: Draft::new(name),
        narrow: Narrow::default(),
    }
}

macro_rules! versioned {
    ($type:ident) => {
        impl $type {
            /// Declares the fields of one version.
            #[must_use]
            pub fn version(
                mut self,
                version: u32,
                fields: impl IntoIterator<Item = Field>,
            ) -> Self {
                let fields = fields.into_iter().collect();
                self.draft.versions.push((version, fields));
                self
            }

            /// Adds a rule its fields cannot say. It runs after that version's
            /// declared checks pass, on the object as it was written.
            #[must_use]
            pub fn rule(
                mut self,
                version: u32,
                rule: impl Fn(&Map<String, Value>, &mut Findings) + Send + Sync + 'static,
            ) -> Self {
                self.draft.rules.push((version, Arc::new(rule)));
                self
            }

            /// Declares the pure step from version `from` to the next.
            #[must_use]
            pub fn upgrade(
                mut self,
                from: u32,
                step: impl Fn(Fields) -> Result<Fields, StepError> + Send + Sync + 'static,
            ) -> Self {
                self.draft.upgrades.push((from, Arc::new(step)));
                self
            }

            /// Its ID rule, in every version: optional unless set.
            #[must_use]
            pub fn ids(mut self, ids: Id) -> Self {
                self.draft.ids = ids;
                self
            }
        }
    };
}
versioned!(BlockType);
versioned!(Document);

macro_rules! narrowed {
    ($type:ident) => {
        impl $type {
            /// Allows only these blocks or groups, at every depth.
            #[must_use]
            pub fn allow<'n>(mut self, names: impl IntoIterator<Item = &'n str>) -> Self {
                self.narrow.allow = Some(owned(names));
                self
            }

            /// Lowers the block depth limit.
            #[must_use]
            pub fn max_depth(mut self, depth: usize) -> Self {
                self.narrow.max_depth = depth;
                self
            }
        }
    };
}
narrowed!(Document);
narrowed!(HostField);

impl BlockType {
    /// Joins a group. [`FLOW`] and [`INLINE`] are Nightfire's; a product's own
    /// group needs its prefix.
    #[must_use]
    pub fn group(mut self, name: &str) -> Self {
        self.groups.insert(name.to_owned());
        self
    }
}

/// One field a host stores on its own, such as an answer body.
#[derive(Debug, Clone)]
pub struct HostField {
    pub(crate) kind: Kind,
    pub(crate) narrow: Narrow,
}

/// Declares a field a host stores on its own. Pass it to
/// [`crate::Catalogue::field`] once, then check content against the result.
pub fn field(kind: impl Into<FieldKind>) -> HostField {
    HostField {
        kind: kind.into().0,
        narrow: Narrow::default(),
    }
}

fn owned<'n>(names: impl IntoIterator<Item = &'n str>) -> BTreeSet<String> {
    names.into_iter().map(str::to_owned).collect()
}

/// A declaration the catalogue has checked.
#[derive(Serialize)]
pub(crate) struct Decl {
    pub(crate) name: String,
    pub(crate) owner: Owner,
    pub(crate) ids: Id,
    /// In order, with no gaps. Never empty.
    pub(crate) versions: Vec<Version>,
}

/// Which key carries `name@version`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub(crate) enum Owner {
    Block,
    Document,
}

impl Owner {
    pub(crate) const fn key(self) -> &'static str {
        match self {
            Self::Block => "type",
            Self::Document => "schema",
        }
    }

    pub(crate) const fn noun(self) -> &'static str {
        match self {
            Self::Block => "block type",
            Self::Document => "document type",
        }
    }
}

#[derive(Serialize)]
pub(crate) struct Version {
    pub(crate) number: u32,
    pub(crate) fields: Vec<Field>,
    #[serde(skip)]
    pub(crate) rules: Vec<Rule>,
    /// The step to the next version. Present on all but the last.
    #[serde(skip)]
    pub(crate) upgrade: Option<Step>,
}

impl Decl {
    pub(crate) fn oldest(&self) -> u32 {
        self.versions.first().map_or(1, |version| version.number)
    }

    pub(crate) fn current(&self) -> u32 {
        self.versions.last().map_or(1, |version| version.number)
    }

    pub(crate) fn version(&self, number: u32) -> Option<&Version> {
        let index = number.checked_sub(self.oldest())?;
        self.versions.get(usize::try_from(index).ok()?)
    }
}
