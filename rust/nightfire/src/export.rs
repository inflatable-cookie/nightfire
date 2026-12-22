//! Serializable declaration data (`catalogue.json`) for tooling and WASM.

use std::{
    collections::{BTreeMap, BTreeSet},
    error::Error,
    fmt,
};

use serde::{Deserialize, Serialize};

use crate::{
    block, children, choice, code, document, field, flag, inline, integer, limits, link, markdown,
    media, opaque, optional, parts, plain, reference, required, set, tex, to_block, to_part,
    variants, BlockType, Catalogue, CatalogueError, Document, Field, FieldKind, HostField, Id,
    ReadyField, Target, TextStyle,
};

/// The format identifier carried by `catalogue.json`.
pub const CATALOGUE_FORMAT: &str = "nightfire.catalogue@1";

/// Current declarations of a catalogue, as plain data.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CatalogueData {
    /// Always [`CATALOGUE_FORMAT`].
    pub format: String,
    /// Current block declarations, keyed by block name.
    pub blocks: BTreeMap<String, BlockData>,
    /// Current document declarations, keyed by schema name.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub documents: BTreeMap<String, DocumentData>,
    /// Named standalone host fields, keyed by field name.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub fields: BTreeMap<String, HostFieldData>,
}

/// One block type's current declaration.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BlockData {
    /// Current version number.
    pub version: u32,
    /// Groups the block belongs to.
    #[serde(default, skip_serializing_if = "BTreeSet::is_empty")]
    pub groups: BTreeSet<String>,
    /// ID requirement and optional format description.
    #[serde(default, skip_serializing_if = "IdData::is_default")]
    pub ids: IdData,
    /// Fields of the current version, in declared order.
    pub fields: Vec<FieldData>,
}

/// One document type's current declaration.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct DocumentData {
    /// Current version number.
    pub version: u32,
    /// ID requirement and optional format description.
    #[serde(default, skip_serializing_if = "IdData::is_default")]
    pub ids: IdData,
    /// Fields of the current version, in declared order.
    pub fields: Vec<FieldData>,
    /// Narrowed block/group allow list, when set.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub allow: Option<BTreeSet<String>>,
    /// Narrowed block depth limit, when lower than the default.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_depth: Option<usize>,
}

/// One standalone host field declaration.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct HostFieldData {
    /// The field's value kind.
    pub kind: KindData,
    /// Narrowed block/group allow list, when set.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub allow: Option<BTreeSet<String>>,
    /// Narrowed block depth limit, when lower than the default.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_depth: Option<usize>,
}

/// Serializable ID rule.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct IdData {
    /// Whether an ID is required.
    #[serde(default, skip_serializing_if = "is_false")]
    pub required: bool,
    /// Human description of a stricter ID format, if any.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub format: Option<String>,
}

impl IdData {
    fn is_default(&self) -> bool {
        !self.required && self.format.is_none()
    }
}

fn is_false(value: &bool) -> bool {
    !*value
}

/// One named field declaration.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct FieldData {
    /// Field name.
    pub name: String,
    /// Whether the field is required.
    #[serde(default, skip_serializing_if = "is_false")]
    pub required: bool,
    /// Value kind.
    pub kind: KindData,
}

/// Serializable reference target.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TargetData {
    /// A block type by name.
    Block(String),
    /// A part by owner name and dotted field path.
    Part {
        /// Owning block or document name.
        owner: String,
        /// Dotted part path, such as `rows.cells`.
        path: String,
    },
}

/// One variant branch of a `variants` field.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct VariantData {
    /// Discriminator value for `kind`.
    pub kind: String,
    /// Fields of this variant.
    pub fields: Vec<FieldData>,
}

/// Serializable field value kind.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum KindData {
    /// Plain text string.
    Plain { min: usize, max: usize },
    /// Code string.
    Code { min: usize, max: usize },
    /// TeX string.
    Tex { min: usize, max: usize },
    /// Frozen Markdown string.
    Markdown { min: usize, max: usize },
    /// Inline text field.
    Inline {
        accepts: BTreeSet<String>,
        min: usize,
        max: usize,
    },
    /// Whole integer field.
    Integer {
        min: i64,
        max: i64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        default: Option<i64>,
    },
    /// Optional boolean flag (`true` or omitted).
    Flag,
    /// Single choice from a closed word list.
    Choice {
        words: Vec<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        default: Option<String>,
    },
    /// Ordered subset of a closed word list.
    Set { words: Vec<String>, min: usize },
    /// Media ID with host role.
    Media { role: String },
    /// Link address.
    Link,
    /// Same-document ID reference.
    Reference { target: TargetData },
    /// Named array of child blocks.
    Children {
        accepts: BTreeSet<String>,
        min: usize,
        max: usize,
    },
    /// Named array of unversioned parts.
    Parts {
        fields: Vec<FieldData>,
        #[serde(default, skip_serializing_if = "IdData::is_default")]
        ids: IdData,
        min: usize,
        max: usize,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        short: Option<String>,
    },
    /// Discriminated union chosen by `kind`.
    Variants { kinds: Vec<VariantData> },
    /// JSON owned by another format.
    Opaque,
}

/// A catalogue loaded from [`CatalogueData`], together with its proved host fields.
#[derive(Debug)]
pub struct LoadedCatalogue {
    /// The built catalogue, including all starter blocks and their rules.
    pub catalogue: Catalogue,
    /// Proved host fields declared in `catalogue.json`.
    pub fields: BTreeMap<String, ReadyField>,
}

/// Why [`CatalogueData`] could not be loaded.
#[derive(Debug)]
pub enum LoadError {
    /// The bytes were not valid `catalogue.json`.
    Json(serde_json::Error),
    /// The `format` header was not [`CATALOGUE_FORMAT`].
    UnsupportedFormat(String),
    /// A starter block in `catalogue.json` disagreed with the built-in starter set.
    StarterMismatch(String),
    /// The resulting catalogue failed declaration validation.
    Catalogue(CatalogueError),
}

impl fmt::Display for LoadError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Json(error) => write!(f, "invalid catalogue JSON: {error}"),
            Self::UnsupportedFormat(found) => {
                write!(
                    f,
                    "unsupported catalogue format {found:?}; expected {CATALOGUE_FORMAT:?}"
                )
            }
            Self::StarterMismatch(detail) => write!(f, "starter block mismatch: {detail}"),
            Self::Catalogue(error) => write!(f, "{error}"),
        }
    }
}

impl Error for LoadError {}

impl From<serde_json::Error> for LoadError {
    fn from(error: serde_json::Error) -> Self {
        Self::Json(error)
    }
}

impl From<CatalogueError> for LoadError {
    fn from(error: CatalogueError) -> Self {
        Self::Catalogue(error)
    }
}

impl Catalogue {
    /// Exports this catalogue's current declarations as [`CatalogueData`].
    #[must_use]
    pub fn to_data(&self) -> CatalogueData {
        self.to_data_with_fields(&BTreeMap::new())
    }

    /// Exports this catalogue's current declarations together with named host fields.
    #[must_use]
    pub fn to_data_with_fields(&self, host_fields: &BTreeMap<String, ReadyField>) -> CatalogueData {
        let blocks = self
            .blocks
            .iter()
            .map(|(name, block)| {
                let current = block.decl.current();
                let version = block
                    .decl
                    .version(current)
                    .expect("a built block always has a current version");
                (
                    name.clone(),
                    BlockData {
                        version: current,
                        groups: block.groups.clone(),
                        ids: export_id(&block.decl.ids),
                        fields: version.fields.iter().map(export_field).collect(),
                    },
                )
            })
            .collect();
        let documents = self
            .documents
            .iter()
            .map(|(name, doc)| {
                let current = doc.decl.current();
                let version = doc
                    .decl
                    .version(current)
                    .expect("a built document always has a current version");
                (
                    name.clone(),
                    DocumentData {
                        version: current,
                        ids: export_id(&doc.decl.ids),
                        fields: version.fields.iter().map(export_field).collect(),
                        allow: doc.narrow.allow.clone(),
                        max_depth: (doc.narrow.max_depth != limits::BLOCK_DEPTH)
                            .then_some(doc.narrow.max_depth),
                    },
                )
            })
            .collect();
        let fields = host_fields
            .iter()
            .map(|(name, ready)| {
                let host = ready.as_host_field();
                (
                    name.clone(),
                    HostFieldData {
                        kind: export_kind(&host.kind),
                        allow: host.narrow.allow.clone(),
                        max_depth: (host.narrow.max_depth != limits::BLOCK_DEPTH)
                            .then_some(host.narrow.max_depth),
                    },
                )
            })
            .collect();
        CatalogueData {
            format: CATALOGUE_FORMAT.to_owned(),
            blocks,
            documents,
            fields,
        }
    }

    /// Loads a catalogue from [`CatalogueData`], starting from [`Catalogue::starter`].
    ///
    /// Starter blocks keep their built-in rules. Product blocks, documents and
    /// host fields are added from `data`.
    ///
    /// # Errors
    ///
    /// Returns an error if the format header is unknown, a starter block disagrees
    /// with the built-in starter set, or the resulting declarations fail validation.
    pub fn from_data(data: &CatalogueData) -> Result<LoadedCatalogue, LoadError> {
        if data.format != CATALOGUE_FORMAT {
            return Err(LoadError::UnsupportedFormat(data.format.clone()));
        }
        let starter_only = Self::starter().build()?;
        let mut builder = Self::starter();
        for (name, entry) in &data.blocks {
            if !name.contains('.') {
                let Some(existing) = starter_only.blocks.get(name) else {
                    return Err(LoadError::StarterMismatch(format!(
                        "unknown starter block {name:?}"
                    )));
                };
                if existing.decl.current() != entry.version {
                    return Err(LoadError::StarterMismatch(format!(
                        "starter block {name:?} is @{expected}, catalogue.json has @{found}",
                        expected = existing.decl.current(),
                        found = entry.version
                    )));
                }
                continue;
            }
            builder = builder.add(import_block(name, entry));
        }
        for (name, entry) in &data.documents {
            builder = builder.document(import_document(name, entry));
        }
        let catalogue = builder.build()?;
        let mut fields = BTreeMap::new();
        for (name, entry) in &data.fields {
            let ready = catalogue.field(import_host_field(entry))?;
            fields.insert(name.clone(), ready);
        }
        Ok(LoadedCatalogue { catalogue, fields })
    }

    /// Parses `catalogue.json` bytes and loads the catalogue.
    ///
    /// # Errors
    ///
    /// Returns [`LoadError`] if parsing or validation fails.
    pub fn from_json(bytes: &[u8]) -> Result<LoadedCatalogue, LoadError> {
        let data: CatalogueData = serde_json::from_slice(bytes)?;
        Self::from_data(&data)
    }
}

fn export_id(id: &Id) -> IdData {
    IdData {
        required: id.required,
        format: id
            .format
            .as_ref()
            .map(|(description, _)| description.clone()),
    }
}

fn export_field(field: &Field) -> FieldData {
    FieldData {
        name: field.name.clone(),
        required: field.required,
        kind: export_kind(&field.kind),
    }
}

fn export_kind(kind: &crate::declare::Kind) -> KindData {
    use crate::declare::Kind;
    match kind {
        Kind::Text(text) => match text.style {
            TextStyle::Plain => KindData::Plain {
                min: text.min,
                max: text.max,
            },
            TextStyle::Code => KindData::Code {
                min: text.min,
                max: text.max,
            },
            TextStyle::Tex => KindData::Tex {
                min: text.min,
                max: text.max,
            },
            TextStyle::Markdown => KindData::Markdown {
                min: text.min,
                max: text.max,
            },
        },
        Kind::Inline(inline) => KindData::Inline {
            accepts: inline.accepts.clone(),
            min: inline.min,
            max: inline.max,
        },
        Kind::Integer(integer) => KindData::Integer {
            min: *integer.range.start(),
            max: *integer.range.end(),
            default: integer.default,
        },
        Kind::Flag => KindData::Flag,
        Kind::Choice(choice) => KindData::Choice {
            words: choice.words.clone(),
            default: choice.default.clone(),
        },
        Kind::Set(set) => KindData::Set {
            words: set.words.clone(),
            min: set.min,
        },
        Kind::Media(role) => KindData::Media { role: role.clone() },
        Kind::Link => KindData::Link,
        Kind::Reference(target) => KindData::Reference {
            target: match target {
                Target::Block(name) => TargetData::Block(name.clone()),
                Target::Part(owner, path) => TargetData::Part {
                    owner: owner.clone(),
                    path: path.clone(),
                },
            },
        },
        Kind::Children(children) => KindData::Children {
            accepts: children.accepts.clone(),
            min: children.min,
            max: children.max,
        },
        Kind::Parts(parts) => KindData::Parts {
            fields: parts.fields.iter().map(export_field).collect(),
            ids: export_id(&parts.ids),
            min: parts.min,
            max: parts.max,
            short: parts.short.clone(),
        },
        Kind::Variants(variants) => KindData::Variants {
            kinds: variants
                .iter()
                .map(|(kind, fields)| VariantData {
                    kind: kind.clone(),
                    fields: fields.iter().map(export_field).collect(),
                })
                .collect(),
        },
        Kind::Opaque(_) => KindData::Opaque,
    }
}

fn import_id(id: &IdData) -> Id {
    if id.required {
        Id::required()
    } else {
        Id::optional()
    }
}

fn import_block(name: &str, data: &BlockData) -> BlockType {
    let mut decl = block(name).ids(import_id(&data.ids));
    for group in &data.groups {
        decl = decl.group(group);
    }
    decl.version(data.version, data.fields.iter().map(import_field))
}

fn import_document(name: &str, data: &DocumentData) -> Document {
    let mut decl = document(name)
        .ids(import_id(&data.ids))
        .version(data.version, data.fields.iter().map(import_field));
    if let Some(allow) = &data.allow {
        decl = decl.allow(allow.iter().map(String::as_str));
    }
    if let Some(max_depth) = data.max_depth {
        decl = decl.max_depth(max_depth);
    }
    decl
}

fn import_host_field(data: &HostFieldData) -> HostField {
    let mut decl = field(import_kind(&data.kind));
    if let Some(allow) = &data.allow {
        decl = decl.allow(allow.iter().map(String::as_str));
    }
    if let Some(max_depth) = data.max_depth {
        decl = decl.max_depth(max_depth);
    }
    decl
}

fn import_field(data: &FieldData) -> Field {
    let kind = import_kind(&data.kind);
    if data.required {
        required(&data.name, kind)
    } else {
        optional(&data.name, kind)
    }
}

fn import_kind(kind: &KindData) -> FieldKind {
    match kind {
        KindData::Plain { min, max } => plain().min(*min).max(*max).into(),
        KindData::Code { min, max } => code().min(*min).max(*max).into(),
        KindData::Tex { min, max } => tex().min(*min).max(*max).into(),
        KindData::Markdown { min, max } => markdown().min(*min).max(*max).into(),
        KindData::Inline { accepts, min, max } => inline()
            .accepts(accepts.iter().map(String::as_str))
            .min(*min)
            .max(*max)
            .into(),
        KindData::Integer { min, max, default } => {
            let mut rule = integer(*min..=*max);
            if let Some(default) = default {
                rule = rule.default(*default);
            }
            rule.into()
        }
        KindData::Flag => flag(),
        KindData::Choice { words, default } => {
            let mut rule = choice(words.iter().map(String::as_str));
            if let Some(default) = default {
                rule = rule.default(default);
            }
            rule.into()
        }
        KindData::Set { words, min } => set(words.iter().map(String::as_str)).min(*min).into(),
        KindData::Media { role } => media(role),
        KindData::Link => link(),
        KindData::Reference { target } => reference(match target {
            TargetData::Block(name) => to_block(name),
            TargetData::Part { owner, path } => to_part(owner, path),
        }),
        KindData::Children { accepts, min, max } => {
            let mut iter = accepts.iter();
            let first = iter.next().map_or("", String::as_str);
            let mut rule = children(first).min(*min).max(*max);
            for next in iter {
                rule = rule.or(next);
            }
            rule.into()
        }
        KindData::Parts {
            fields,
            ids,
            min,
            max,
            short,
        } => {
            let mut rule = parts(fields.iter().map(import_field))
                .ids(import_id(ids))
                .min(*min)
                .max(*max);
            if let Some(short) = short {
                rule = rule.short(short);
            }
            rule.into()
        }
        KindData::Variants { kinds } => variants(kinds.iter().map(|variant| {
            (
                variant.kind.as_str(),
                variant.fields.iter().map(import_field),
            )
        })),
        KindData::Opaque => opaque(|_| Ok(())).into(),
    }
}
