//! Proves a set of declarations before any content is read with it.

use std::{
    collections::{BTreeMap, BTreeSet},
    error::Error,
    fmt, mem,
};

use crate::{
    catalogue::{accepted, BlockDecl, Catalogue, DocumentDecl, Shallowest},
    declare::{
        BlockType, Children, Decl, Document, Draft, Field, HostField, Kind, Narrow, Owner, Parts,
        Target, Text, TextStyle, Version, FLOW, INLINE,
    },
    limits, syntax,
};

/// Why a set of declarations cannot be used.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CatalogueError {
    /// The declaration at fault, such as `acme.tip@2 body`.
    pub at: String,
    /// What is wrong with it.
    pub problem: Problem,
}

/// What is wrong with a declaration.
#[derive(Debug, Clone, PartialEq, Eq)]
#[non_exhaustive]
pub enum Problem {
    /// A name outside the grammar.
    MalformedName,
    /// Two declarations, groups, fields, versions or words share a name.
    Repeated(String),
    /// A product's name without a prefix.
    MissingPrefix,
    /// No version is declared.
    NoVersions,
    /// Versions count from 1 and leave no gaps after the oldest one read.
    MissingVersion(u32),
    /// No step leads on from this version.
    MissingUpgrade(u32),
    /// A step or rule for a version that has none.
    StrayVersion(u32),
    /// An accept or allow list names nothing declared.
    AcceptsNothing(String),
    /// A reference points at nothing declared.
    UnknownTarget(String),
    /// `type`, `id`, `kind` and `schema` belong to the format.
    ReservedField,
    /// Parts nest at most two deep in one block.
    PartsTooDeep,
    /// It needs a child that always needs another.
    ContainsOnlyItself,
    /// An optional field with nothing in it is left out, so it has no minimum.
    MinimumOnOptional,
    /// A required field is always written, so it has no default.
    DefaultOnRequired,
    /// A flag is `true` or left out, so it is never required.
    RequiredFlag,
    /// A minimum over its maximum, or a default outside its range.
    BadRange,
    /// A limit over Nightfire's own.
    LimitRaised(usize),
    /// A version that stands for every larger one.
    VersionTooLarge(u32),
    /// The name with this version is longer than a type may be.
    NameTooLong(u32),
    /// No words, or an empty one.
    NoWords,
    /// Two variants use the field for different kinds of thing.
    VariantsDisagree(String),
    /// The short form can never apply. It needs a child field that takes one
    /// paragraph, with every other field and the ID optional.
    ShortForm,
}

impl fmt::Display for Problem {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::MalformedName => f.write_str("the name is outside the grammar"),
            Self::Repeated(name) => write!(f, "{name} is declared twice"),
            Self::MissingPrefix => f.write_str("a product's name needs a prefix, such as acme.tip"),
            Self::NoVersions => f.write_str("no version is declared"),
            Self::MissingVersion(version) => write!(f, "version {version} is missing"),
            Self::MissingUpgrade(version) => write!(f, "no upgrade leads on from version {version}"),
            Self::StrayVersion(version) => {
                write!(f, "a rule or upgrade names version {version}, which has no place for it")
            }
            Self::AcceptsNothing(name) => write!(f, "no block or group is called {name:?}"),
            Self::UnknownTarget(name) => write!(f, "a reference points at {name}, which is not declared"),
            Self::ReservedField => f.write_str("type, id, kind and schema are reserved"),
            Self::PartsTooDeep => f.write_str("parts nest at most two deep"),
            Self::ContainsOnlyItself => f.write_str("it needs a child that can never be finished"),
            Self::MinimumOnOptional => f.write_str("an optional field cannot have a minimum of 0"),
            Self::DefaultOnRequired => f.write_str("a required field cannot have a default"),
            Self::RequiredFlag => f.write_str("a flag is true or left out, so it is optional"),
            Self::BadRange => f.write_str("the range is empty, or the default is outside it"),
            Self::LimitRaised(limit) => write!(f, "the limit is {limit}"),
            Self::VersionTooLarge(version) => {
                write!(f, "version {version} is too large; the last is {}", version - 1)
            }
            Self::NameTooLong(version) => write!(
                f,
                "with \"@{version}\" the name is over {} characters",
                syntax::MAX_TYPE_LEN
            ),
            Self::NoWords => f.write_str("the words are missing or empty"),
            Self::VariantsDisagree(field) => {
                write!(f, "two variants use {field} for different kinds of thing")
            }
            Self::ShortForm => f.write_str(
                "a short part needs a child field that takes one paragraph, and everything else optional",
            ),
        }
    }
}

impl fmt::Display for CatalogueError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}: {}", self.at, self.problem)
    }
}

impl Error for CatalogueError {}

type Checked<T = ()> = Result<T, CatalogueError>;

fn wrong<T>(at: &str, problem: Problem) -> Checked<T> {
    Err(CatalogueError {
        at: at.to_owned(),
        problem,
    })
}

/// Whose names these are. Only Nightfire's go without a prefix.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Author {
    Nightfire,
    Product,
}

pub(crate) fn catalogue(
    blocks: Vec<(BlockType, Author)>,
    documents: Vec<Document>,
) -> Checked<Catalogue> {
    let mut built = Catalogue {
        blocks: BTreeMap::new(),
        documents: BTreeMap::new(),
        members: BTreeMap::new(),
        shallowest: BTreeMap::new(),
        markdown_accepts: BTreeSet::from([FLOW.to_owned()]),
        declaration_key: Default::default(),
    };
    let mut groups = BTreeSet::from([FLOW.to_owned(), INLINE.to_owned()]);
    for (block, author) in blocks {
        for group in &block.groups {
            if ![FLOW, INLINE].contains(&group.as_str()) {
                name(group, author)?;
            }
        }
        groups.extend(block.groups.iter().cloned());
        let decl = declaration(block.draft, Owner::Block, author)?;
        let name = decl.name.clone();
        let entry = BlockDecl {
            decl,
            groups: block.groups,
        };
        if built.blocks.insert(name.clone(), entry).is_some() {
            return wrong(&name, Problem::Repeated(name.clone()));
        }
    }
    for document in documents {
        let decl = declaration(document.draft, Owner::Document, Author::Product)?;
        let name = decl.name.clone();
        let entry = DocumentDecl {
            decl,
            narrow: document.narrow,
        };
        // References name an owner, so the two kinds share one set of names.
        if built.blocks.contains_key(&name) || built.documents.insert(name.clone(), entry).is_some()
        {
            return wrong(&name, Problem::Repeated(name.clone()));
        }
    }
    if let Some(group) = groups.iter().find(|name| built.blocks.contains_key(*name)) {
        return wrong(group, Problem::Repeated(group.clone()));
    }
    for (name, block) in &built.blocks {
        for list in block.groups.iter().chain([name]) {
            let members = built.members.entry(list.clone()).or_default();
            members.insert(name.clone());
        }
    }
    together(&built)?;
    built.shallowest = shallowest(&built, None, true);
    let mut documents = mem::take(&mut built.documents);
    for document in documents.values_mut() {
        reachable(&built, &mut document.narrow);
    }
    built.documents = documents;
    Ok(built)
}

/// Checks a host's own field against a finished catalogue.
pub(crate) fn host_field(catalogue: &Catalogue, field: &HostField) -> Checked {
    let at = "field";
    let root = [Field {
        name: at.to_owned(),
        required: true,
        kind: field.kind.clone(),
    }];
    shapes(at, &root, 0)?;
    names(catalogue, at, &root, true)?;
    narrow(catalogue, at, &field.narrow)?;
    if levels_in(&root, &shallowest(catalogue, None, false)).is_some() {
        Ok(())
    } else {
        wrong(at, Problem::ContainsOnlyItself)
    }
}

fn name(name: &str, author: Author) -> Checked {
    // The name must leave room for a version.
    if !syntax::is_name(name) || name.len() + "@1".len() > syntax::MAX_TYPE_LEN {
        return wrong(name, Problem::MalformedName);
    }
    if author == Author::Product && !name.contains('.') {
        return wrong(name, Problem::MissingPrefix);
    }
    Ok(())
}

fn declaration(draft: Draft, owner: Owner, author: Author) -> Checked<Decl> {
    let at = draft.name;
    name(&at, author)?;
    let mut declared = BTreeMap::new();
    for (number, fields) in draft.versions {
        if declared.insert(number, fields).is_some() {
            return wrong(&at, Problem::Repeated(format!("version {number}")));
        }
    }
    let mut versions: Vec<Version> = Vec::with_capacity(declared.len());
    for (number, fields) in declared {
        if number == syntax::PAST_VERSIONS {
            return wrong(&at, Problem::VersionTooLarge(number));
        }
        if format!("{at}@{number}").len() > syntax::MAX_TYPE_LEN {
            return wrong(&at, Problem::NameTooLong(number));
        }
        let expected = versions
            .last()
            .map_or(number.max(1), |last| last.number + 1);
        if number != expected {
            return wrong(&at, Problem::MissingVersion(expected));
        }
        shapes(&format!("{at}@{number}"), &fields, 0)?;
        versions.push(Version {
            number,
            fields,
            rules: Vec::new(),
            upgrade: None,
        });
    }
    let Some(current) = versions.last().map(|version| version.number) else {
        return wrong(&at, Problem::NoVersions);
    };
    let place = |versions: &[Version], number| {
        versions
            .iter()
            .position(|version| version.number == number)
            .ok_or_else(|| CatalogueError {
                at: at.clone(),
                problem: Problem::StrayVersion(number),
            })
    };
    for (number, rule) in draft.rules {
        let index = place(&versions, number)?;
        versions[index].rules.push(rule);
    }
    for (number, step) in draft.upgrades {
        let index = place(&versions, number)?;
        if number == current {
            return wrong(&at, Problem::StrayVersion(number));
        }
        if versions[index].upgrade.replace(step).is_some() {
            return wrong(&at, Problem::Repeated(format!("the upgrade from {number}")));
        }
    }
    let stuck = |version: &&Version| version.number != current && version.upgrade.is_none();
    if let Some(version) = versions.iter().find(stuck) {
        return wrong(&at, Problem::MissingUpgrade(version.number));
    }
    Ok(Decl {
        name: at,
        owner,
        ids: draft.ids,
        versions,
    })
}

/// Checks what fields can be judged on alone.
fn shapes(at: &str, fields: &[Field], part_depth: usize) -> Checked {
    let mut seen = BTreeSet::new();
    for field in fields {
        let at = format!("{at} {}", field.name);
        if ["type", "id", "kind", "schema"].contains(&field.name.as_str()) {
            return wrong(&at, Problem::ReservedField);
        }
        if !syntax::is_field_name(&field.name) {
            return wrong(&at, Problem::MalformedName);
        }
        if !seen.insert(&field.name) {
            return wrong(&at, Problem::Repeated(field.name.clone()));
        }
        shape(&at, field, part_depth)?;
    }
    Ok(())
}

fn shape(at: &str, field: &Field, part_depth: usize) -> Checked {
    let bounds = |min: usize, max: usize, limit: usize| {
        if min == 0 && !field.required {
            return wrong(at, Problem::MinimumOnOptional);
        }
        if max > limit {
            return wrong(at, Problem::LimitRaised(limit));
        }
        if min > max || max == 0 {
            return wrong(at, Problem::BadRange);
        }
        Ok(())
    };
    let default = |present: bool, inside: bool| match (present, inside) {
        (true, _) if field.required => wrong(at, Problem::DefaultOnRequired),
        (true, false) => wrong(at, Problem::BadRange),
        _ => Ok(()),
    };
    match &field.kind {
        Kind::Text(text) => bounds(text.min, text.max, Text::new(text.style).max),
        Kind::Inline(inline) => bounds(inline.min, inline.max, limits::PIECES),
        Kind::Integer(integer) => {
            let safe = -nightfire_json::number::SAFE_INT_MAX..=nightfire_json::number::SAFE_INT_MAX;
            if integer.range.is_empty()
                || !safe.contains(integer.range.start())
                || !safe.contains(integer.range.end())
            {
                return wrong(at, Problem::BadRange);
            }
            let inside = integer.default.is_some_and(|n| integer.range.contains(&n));
            default(integer.default.is_some(), inside)
        }
        Kind::Flag if field.required => wrong(at, Problem::RequiredFlag),
        Kind::Choice(choice) => {
            words(at, &choice.words)?;
            let inside = |word| choice.words.contains(word);
            default(
                choice.default.is_some(),
                choice.default.as_ref().is_some_and(inside),
            )
        }
        Kind::Set(set) => {
            words(at, &set.words)?;
            bounds(set.min, set.words.len(), limits::ITEMS)
        }
        Kind::Children(children) => bounds(children.min, children.max, limits::ITEMS),
        Kind::Parts(parts) => {
            if part_depth == limits::PART_DEPTH {
                return wrong(at, Problem::PartsTooDeep);
            }
            bounds(parts.min, parts.max, limits::ITEMS)?;
            shapes(at, &parts.fields, part_depth + 1)
        }
        Kind::Variants(variants) => {
            let kinds: Vec<_> = variants.iter().map(|(kind, _)| kind.clone()).collect();
            words(at, &kinds)?;
            for (index, (kind, fields)) in variants.iter().enumerate() {
                shapes(&format!("{at} {kind}"), fields, part_depth)?;
                for (_, earlier) in &variants[..index] {
                    agree(at, earlier, fields)?;
                }
            }
            Ok(())
        }
        Kind::Flag | Kind::Media(_) | Kind::Link | Kind::Reference(_) | Kind::Opaque(_) => Ok(()),
    }
}

fn words(at: &str, words: &[String]) -> Checked {
    if words.is_empty() || words.iter().any(String::is_empty) {
        return wrong(at, Problem::NoWords);
    }
    let mut seen = BTreeSet::new();
    match words.iter().find(|word| !seen.insert(*word)) {
        Some(word) => wrong(at, Problem::Repeated(word.clone())),
        None => Ok(()),
    }
}

/// The reading form names each field once, so its kind can't depend on `kind`.
fn agree(at: &str, left: &[Field], right: &[Field]) -> Checked {
    for a in left {
        let Some(b) = right.iter().find(|b| b.name == a.name) else {
            continue;
        };
        let markdown =
            |kind: &Kind| matches!(kind, Kind::Text(rule) if rule.style == TextStyle::Markdown);
        if mem::discriminant(&a.kind) != mem::discriminant(&b.kind)
            || markdown(&a.kind) != markdown(&b.kind)
        {
            return wrong(at, Problem::VariantsDisagree(a.name.clone()));
        }
        match (&a.kind, &b.kind) {
            (Kind::Parts(a), Kind::Parts(b)) => agree(at, &a.fields, &b.fields)?,
            (Kind::Variants(a), Kind::Variants(b)) => {
                for (_, left) in a {
                    for (_, right) in b {
                        agree(at, left, right)?;
                    }
                }
            }
            _ => {}
        }
    }
    Ok(())
}

/// Checks what needs every declaration at once.
fn together(catalogue: &Catalogue) -> Checked {
    let decls = || {
        let blocks = catalogue.blocks.values().map(|block| &block.decl);
        blocks.chain(catalogue.documents.values().map(|document| &document.decl))
    };
    for decl in decls() {
        for version in &decl.versions {
            let at = format!("{}@{}", decl.name, version.number);
            names(
                catalogue,
                &at,
                &version.fields,
                version.number == decl.current(),
            )?;
        }
    }
    for document in catalogue.documents.values() {
        narrow(catalogue, &document.decl.name, &document.narrow)?;
    }
    let done = shallowest(catalogue, None, false);
    for decl in decls() {
        for version in &decl.versions {
            if levels_in(&version.fields, &done).is_none() {
                let at = format!("{}@{}", decl.name, version.number);
                return wrong(&at, Problem::ContainsOnlyItself);
            }
        }
    }
    Ok(())
}

fn names(catalogue: &Catalogue, at: &str, fields: &[Field], current: bool) -> Checked {
    for field in fields {
        let at = format!("{at} {}", field.name);
        match &field.kind {
            Kind::Inline(inline) => {
                // A sentence takes no blocks until a type joins the group.
                accepts(
                    catalogue,
                    &at,
                    inline.accepts.iter().filter(|name| *name != INLINE),
                )?;
            }
            Kind::Children(children) => {
                accepts(catalogue, &at, &children.accepts)?;
            }
            Kind::Parts(parts) => {
                names(catalogue, &at, &parts.fields, current)?;
                if !short_form_works(catalogue, parts) {
                    return wrong(&at, Problem::ShortForm);
                }
            }
            Kind::Variants(variants) => {
                for (_, fields) in variants {
                    names(catalogue, &at, fields, current)?;
                }
            }
            Kind::Reference(target) if !target_exists(catalogue, target, current) => {
                return wrong(&at, Problem::UnknownTarget(describe(target)));
            }
            _ => {}
        }
    }
    Ok(())
}

fn accepts<'n>(
    catalogue: &Catalogue,
    at: &str,
    names: impl IntoIterator<Item = &'n String>,
) -> Checked {
    for name in names {
        if !catalogue.members.contains_key(name) {
            return wrong(at, Problem::AcceptsNothing(name.clone()));
        }
    }
    Ok(())
}

/// Works out once which blocks a narrowed root can hold, so that no refusal has
/// to go through the ones it can't.
pub(crate) fn reachable(catalogue: &Catalogue, narrow: &mut Narrow) {
    let Some(allow) = &narrow.allow else { return };
    let allowed = accepted(&catalogue.members, allow);
    let lists = catalogue.members.iter().filter_map(|(list, names)| {
        let names = names.iter().filter(|name| allowed.contains(name.as_str()));
        let names: BTreeSet<_> = names.cloned().collect();
        (!names.is_empty()).then(|| (list.clone(), names))
    });
    narrow.members = Some(lists.collect());
    narrow.shallowest = Some(shallowest(catalogue, Some(&allowed), true));
}

fn narrow(catalogue: &Catalogue, at: &str, narrow: &Narrow) -> Checked {
    if narrow.max_depth > limits::BLOCK_DEPTH {
        return wrong(at, Problem::LimitRaised(limits::BLOCK_DEPTH));
    }
    accepts(catalogue, at, narrow.allow.iter().flatten())
}

fn short_form_works(catalogue: &Catalogue, parts: &Parts) -> bool {
    let Some(short) = &parts.short else {
        return true;
    };
    let takes_one_paragraph = |field: &Field| {
        matches!(&field.kind, Kind::Children(children)
            if children.min <= 1 && catalogue.takes(&children.accepts, "paragraph"))
    };
    let (child, others): (Vec<_>, Vec<_>) =
        parts.fields.iter().partition(|field| field.name == *short);
    !parts.ids.required
        && child
            .first()
            .is_some_and(|field| takes_one_paragraph(field))
        && others.iter().all(|field| !field.required)
}

/// A current declaration must point at a current part, or its references would
/// stop resolving once everything is upgraded.
fn target_exists(catalogue: &Catalogue, target: &Target, current: bool) -> bool {
    match target {
        Target::Block(name) => catalogue.blocks.contains_key(name),
        Target::Part(owner, path) => catalogue.declaration(owner).is_some_and(|decl| {
            decl.versions
                .iter()
                .filter(|version| !current || version.number == decl.current())
                .any(|version| has_part(&version.fields, path))
        }),
    }
}

fn has_part(fields: &[Field], path: &str) -> bool {
    let (first, rest) = path
        .split_once('.')
        .map_or((path, None), |(first, rest)| (first, Some(rest)));
    fields.iter().any(|field| match &field.kind {
        Kind::Parts(parts) if field.name == first => {
            rest.is_none_or(|rest| has_part(&parts.fields, rest))
        }
        Kind::Variants(variants) => variants.iter().any(|(_, fields)| has_part(fields, path)),
        _ => false,
    })
}

pub(crate) fn describe(target: &Target) -> String {
    match target {
        Target::Block(name) => format!("block of type {name}"),
        Target::Part(owner, path) => format!("part of {owner} in \"{path}\""),
    }
}

/// Finds, for each name an accept list may use, the type that needs the fewest
/// levels of blocks. A type no finite block satisfies is left out. `current`
/// looks only at current versions, and `allowed` leaves types out.
fn shallowest(
    catalogue: &Catalogue,
    allowed: Option<&BTreeSet<&str>>,
    current: bool,
) -> Shallowest {
    let mut found = Shallowest::new();
    let mut done = BTreeSet::new();
    // Each round finds the types that need one level more than the last.
    for levels in 1.. {
        let next: Vec<_> = catalogue
            .blocks
            .iter()
            .filter(|(name, block)| {
                let versions = &block.decl.versions;
                let oldest = if current { versions.len() - 1 } else { 0 };
                !done.contains(*name)
                    && allowed.is_none_or(|allowed| allowed.contains(name.as_str()))
                    && versions[oldest..]
                        .iter()
                        .any(|version| levels_in(&version.fields, &found).is_some())
            })
            .collect();
        if next.is_empty() {
            break;
        }
        for (name, block) in next {
            done.insert(name);
            for list in block.groups.iter().chain([name]) {
                let entry = found.entry(list.clone());
                entry.or_insert_with(|| (levels, name.clone()));
            }
        }
    }
    found
}

/// The fewest levels of blocks that required fields can be written with, or
/// `None` if one of them can't be.
pub(crate) fn levels_in(fields: &[Field], shallowest: &Shallowest) -> Option<usize> {
    let required = fields.iter().filter(|field| field.required);
    required
        .map(|field| levels(&field.kind, shallowest))
        .try_fold(0, |most, levels| Some(most.max(levels?)))
}

fn levels(kind: &Kind, shallowest: &Shallowest) -> Option<usize> {
    match kind {
        Kind::Children(Children { min: 0, .. }) | Kind::Parts(Parts { min: 0, .. }) => Some(0),
        Kind::Children(children) => {
            let lists = children.accepts.iter();
            lists
                .filter_map(|name| shallowest.get(name))
                .map(|(levels, _)| *levels)
                .min()
        }
        Kind::Parts(parts) => levels_in(&parts.fields, shallowest),
        Kind::Variants(variants) => {
            let fields = variants.iter().map(|(_, fields)| fields);
            fields
                .filter_map(|fields| levels_in(fields, shallowest))
                .min()
        }
        _ => Some(0),
    }
}
