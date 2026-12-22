//! The catalogue: what an app can read, and the one way in.

use std::{
    collections::{BTreeMap, BTreeSet},
    fmt,
    sync::OnceLock,
};

use nightfire_json::{
    canonical::{canonical_bytes, domain_digest, CanonicalError},
    refusal::Causes,
};
use serde_json::Value;

use crate::{
    admit,
    build::{self, Author, CatalogueError},
    check::{self, Checker},
    code::{Cause, Code, Refusal},
    declare::{BlockType, Decl, Document, Field, HostField, Kind, Narrow},
    markdown::Expansions,
    read, starter, syntax, tidy, upgrade,
    walk::{self, Visit},
};

pub(crate) struct BlockDecl {
    pub(crate) decl: Decl,
    pub(crate) groups: BTreeSet<String>,
}

pub(crate) struct DocumentDecl {
    pub(crate) decl: Decl,
    pub(crate) narrow: Narrow,
}

/// Every block and document an app reads. It is a value, not a global, and is
/// safe to share between threads.
pub struct Catalogue {
    pub(crate) blocks: BTreeMap<String, BlockDecl>,
    pub(crate) documents: BTreeMap<String, DocumentDecl>,
    pub(crate) members: Members,
    pub(crate) shallowest: Shallowest,
    pub(crate) markdown_accepts: BTreeSet<String>,
    pub(crate) declaration_key: OnceLock<Result<String, CanonicalError>>,
}

impl fmt::Debug for Catalogue {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Catalogue")
            .field("blocks", &self.blocks.keys())
            .field("documents", &self.documents.keys())
            .finish()
    }
}

/// Collects declarations for a [`Catalogue`].
pub struct CatalogueBuilder {
    blocks: Vec<(BlockType, Author)>,
    documents: Vec<Document>,
}

impl CatalogueBuilder {
    /// Adds a product's block type.
    #[expect(
        clippy::should_implement_trait,
        reason = "the builder adds a declaration; it is not arithmetic"
    )]
    #[must_use]
    pub fn add(mut self, block: BlockType) -> Self {
        self.blocks.push((block, Author::Product));
        self
    }

    /// Adds a product's document type.
    #[must_use]
    pub fn document(mut self, document: Document) -> Self {
        self.documents.push(document);
        self
    }

    /// Proves the declarations fit together.
    ///
    /// # Errors
    ///
    /// Returns the first declaration that can't be used, and why.
    pub fn build(self) -> Result<Catalogue, CatalogueError> {
        build::catalogue(self.blocks, self.documents)
    }
}

/// A host's own field, proved against one catalogue.
#[derive(Debug, Clone)]
pub struct ReadyField(HostField);

impl ReadyField {
    pub(crate) const fn as_host_field(&self) -> &HostField {
        &self.0
    }
}

/// What content was read as.
#[derive(Clone, Copy)]
pub(crate) enum Root<'a> {
    Document(&'a DocumentDecl),
    Field(&'a Kind, &'a Narrow),
}

impl<'a> Root<'a> {
    pub(crate) fn narrow(self) -> &'a Narrow {
        match self {
            Self::Document(document) => &document.narrow,
            Self::Field(_, narrow) => narrow,
        }
    }
}

#[cfg(test)]
thread_local! {
    /// How many names this thread looked at in the catalogue, to prove its cost.
    pub(crate) static LOOKUPS: std::cell::Cell<usize> = const { std::cell::Cell::new(0) };
}

fn looked_up() {
    #[cfg(test)]
    LOOKUPS.with(|count| count.set(count.get() + 1));
}

impl Catalogue {
    /// Starts from Nightfire's own blocks.
    #[must_use]
    pub fn starter() -> CatalogueBuilder {
        let blocks = starter::blocks().into_iter();
        CatalogueBuilder {
            blocks: blocks.map(|block| (block, Author::Nightfire)).collect(),
            documents: Vec::new(),
        }
    }

    /// Proves a field the host stores on its own, for [`Catalogue::check_field`].
    ///
    /// # Errors
    ///
    /// Returns why the declaration can't be used with this catalogue.
    pub fn field(&self, mut field: HostField) -> Result<ReadyField, CatalogueError> {
        build::host_field(self, &field)?;
        build::reachable(self, &mut field.narrow);
        Ok(ReadyField(field))
    }

    /// Checks a stored document: strict JSON, every block and every upgrade.
    ///
    /// # Errors
    ///
    /// Returns up to 64 located causes. Nothing is repaired.
    pub fn check_bytes(&self, stored: &[u8]) -> Result<Checked<'_>, Refusal> {
        let stored = admit::parse(stored)?;
        let document = check::document(self, &stored)?;
        self.finish(Root::Document(document), stored)
    }

    /// Checks one stored field the same way. `field` comes from
    /// [`Catalogue::field`] on this catalogue.
    ///
    /// # Errors
    ///
    /// Returns up to 64 located causes. Nothing is repaired.
    pub fn check_field<'a>(
        &'a self,
        field: &'a ReadyField,
        stored: &[u8],
    ) -> Result<Checked<'a>, Refusal> {
        let stored = admit::parse(stored)?;
        self.finish(Root::Field(&field.0.kind, &field.0.narrow), stored)
    }

    /// Opens a stored document in an editor, whatever is wrong inside it.
    ///
    /// A block that fails its check, or whose own upgrade fails, stays exactly as
    /// stored. The blocks around it still upgrade. Only an editor may use this:
    /// everything else needs [`Catalogue::check_bytes`].
    ///
    /// # Errors
    ///
    /// Returns a refusal when there is nothing to open: the bytes are not strict
    /// JSON, the document's own `schema` can't be read or upgraded, or a limit is
    /// passed.
    pub fn open(&self, stored: &[u8]) -> Result<Opened, Refusal> {
        let stored = admit::parse(stored)?;
        let document = check::document(self, &stored)?;
        self.opened(Root::Document(document), &stored)
    }

    /// Opens one stored field the same way.
    ///
    /// # Errors
    ///
    /// Returns a refusal when the bytes are not strict JSON or a limit is passed.
    pub fn open_field(&self, field: &ReadyField, stored: &[u8]) -> Result<Opened, Refusal> {
        let stored = admit::parse(stored)?;
        self.opened(Root::Field(&field.0.kind, &field.0.narrow), &stored)
    }

    fn opened(&self, root: Root<'_>, stored: &Value) -> Result<Opened, Refusal> {
        let survey = Checker::survey(self, root, stored)?;
        // The root's own steps can't run on fields that are wrong.
        let outdated = match root {
            Root::Document(document) => {
                let written = stored["schema"].as_str().and_then(syntax::parse_type);
                written.is_none_or(|(_, number)| number != document.decl.current())
            }
            Root::Field(..) => false,
        };
        if let Some(refusal) = survey.root.filter(|_| outdated) {
            return Err(refusal);
        }
        if upgrade::forged(stored) {
            let detail = "A field's name holds the control character U+0000. Remove it.";
            return Err(Refusal::with_detail(Code::FieldUnknown, "", detail));
        }
        let (current, faults) = upgrade::open(self, root, stored, &survey.broken)?;
        admit::recheck(&current)?;
        let (refusal, passed) = Checker::new(self, Some(root.narrow())).judge(root, &current);
        let mut causes = Causes::new();
        for cause in faults {
            causes.push_cause(cause);
        }
        if let Some(refusal) = refusal {
            causes.extend_at("", refusal);
        }
        Ok(Opened {
            current,
            refusal: causes.finish(),
            warnings: passed.warnings,
        })
    }

    fn finish<'a>(&'a self, root: Root<'a>, stored: Value) -> Result<Checked<'a>, Refusal> {
        let passed = Checker::new(self, Some(root.narrow())).root(root, &stored)?;
        read::check_expanded(&stored, &passed.markdown)?;
        let (current, current_markdown) = if passed.outdated {
            let (current, passed) = upgrade::upgrade(self, root, &stored)?;
            (Some(current), Some(passed.markdown))
        } else {
            (None, None)
        };
        if let Some((value, markdown)) = current.as_ref().zip(current_markdown.as_ref()) {
            read::check_expanded(value, markdown).map_err(upgrade::after_upgrading)?;
        }
        Ok(Checked {
            catalogue: self,
            root,
            stored,
            current,
            warnings: passed.warnings,
            stored_markdown: passed.markdown,
            current_markdown,
        })
    }

    /// Writes a document in its one canonical form, for editors and importers.
    ///
    /// It changes how something is written, never what it says: no version
    /// changes, and anything it doesn't recognise is left for the checker.
    #[must_use]
    pub fn tidy(&self, mut document: Value) -> Value {
        tidy::document(self, &mut document);
        document
    }

    /// Writes one field's value in its canonical form.
    #[must_use]
    pub fn tidy_field(&self, field: &ReadyField, mut value: Value) -> Value {
        tidy::field(self, &field.0.kind, &mut value);
        value
    }

    pub(crate) fn declaration(&self, name: &str) -> Option<&Decl> {
        let block = self.blocks.get(name).map(|block| &block.decl);
        block.or_else(|| self.documents.get(name).map(|document| &document.decl))
    }

    /// Whether an accept list takes the block type `name`.
    pub(crate) fn takes(&self, accepts: &BTreeSet<String>, name: &str) -> bool {
        looked_up();
        accepts.contains(name)
            || self
                .blocks
                .get(name)
                .is_some_and(|block| block.groups.iter().any(|group| accepts.contains(group)))
    }

    /// The declared version a stored block names, if it can be read here.
    pub(crate) fn block_version<'a>(
        &'a self,
        block: &serde_json::Map<String, Value>,
    ) -> Option<(&'a Decl, &'a crate::declare::Version)> {
        let (name, number) = syntax::parse_type(block.get("type")?.as_str()?)?;
        let decl = &self.blocks.get(name)?.decl;
        Some((decl, decl.version(number)?))
    }
}

/// For each name an accept list may use, the block types it stands for: itself,
/// or a group.
pub(crate) type Members = BTreeMap<String, BTreeSet<String>>;

/// For each name an accept list may use, the fewest levels of blocks a block
/// from it needs, counting itself, and the type that needs them. A name with no
/// type that can be written is left out.
pub(crate) type Shallowest = BTreeMap<String, (usize, String)>;

/// The block types an accept list takes, by name.
pub(crate) fn accepted<'m>(members: &'m Members, accepts: &BTreeSet<String>) -> BTreeSet<&'m str> {
    let lists = accepts.iter().filter_map(|name| members.get(name));
    let names = lists.flatten().map(String::as_str);
    names.inspect(|_| looked_up()).collect()
}

/// What can be written here: the catalogue, less what the content's root leaves
/// out.
#[derive(Clone, Copy)]
pub(crate) struct Reach<'a> {
    pub(crate) catalogue: &'a Catalogue,
    pub(crate) narrow: Option<&'a Narrow>,
    /// How many more levels of blocks fit here.
    pub(crate) left: usize,
}

impl<'a> Reach<'a> {
    /// Whether the root allows the block type `name` at all.
    fn allows(self, name: &str) -> bool {
        let allow = self.narrow.and_then(|narrow| narrow.allow.as_ref());
        allow.is_none_or(|allow| self.catalogue.takes(allow, name))
    }

    /// Whether an accept list takes the block type `name` here.
    pub(crate) fn takes(self, accepts: &BTreeSet<String>, name: &str) -> bool {
        self.catalogue.takes(accepts, name) && self.allows(name)
    }

    fn members(self) -> &'a Members {
        let narrowed = self.narrow.and_then(|narrow| narrow.members.as_ref());
        narrowed.unwrap_or(&self.catalogue.members)
    }

    /// The block types an accept list takes here, by name.
    pub(crate) fn accepted(self, accepts: &BTreeSet<String>) -> BTreeSet<&'a str> {
        accepted(self.members(), accepts)
    }

    /// Whether an accept list takes a plain paragraph here, and the levels left
    /// have room for it.
    pub(crate) fn fits_paragraph(self, accepts: &BTreeSet<String>) -> bool {
        self.left > 0 && self.takes(accepts, "paragraph")
    }

    fn shallowest(self) -> &'a Shallowest {
        let narrowed = self.narrow.and_then(|narrow| narrow.shallowest.as_ref());
        narrowed.unwrap_or(&self.catalogue.shallowest)
    }

    /// A block type an accept list takes that fits in the levels left, without
    /// going through the rest.
    pub(crate) fn fitting(self, accepts: &BTreeSet<String>) -> Option<&'a Decl> {
        let lists = accepts
            .iter()
            .filter_map(|name| self.shallowest().get(name));
        let (levels, name) = lists.inspect(|_| looked_up()).min()?;
        let block = self.catalogue.blocks.get(name)?;
        (*levels <= self.left).then_some(&block.decl)
    }

    /// Whether required fields can be written in the levels left.
    pub(crate) fn fits(self, fields: &[Field]) -> bool {
        build::levels_in(fields, self.shallowest()).is_some_and(|levels| levels <= self.left)
    }
}

/// Content opened for editing, which may not pass a check yet.
#[derive(Debug)]
pub struct Opened {
    current: Value,
    refusal: Option<Refusal>,
    warnings: Vec<Cause>,
}

impl Opened {
    /// The editing form: every block at its current version, except those kept
    /// exactly as stored.
    #[must_use]
    pub const fn current(&self) -> &Value {
        &self.current
    }

    /// Why this can't be saved yet. The pointers are into [`Opened::current`].
    #[must_use]
    pub const fn refusal(&self) -> Option<&Refusal> {
        self.refusal.as_ref()
    }

    /// Advice that never blocks a save, with pointers into [`Opened::current`].
    #[must_use]
    pub fn warnings(&self) -> &[Cause] {
        &self.warnings
    }
}

/// Content that passed every check. It can always be read by this catalogue.
pub struct Checked<'a> {
    catalogue: &'a Catalogue,
    root: Root<'a>,
    stored: Value,
    current: Option<Value>,
    warnings: Vec<Cause>,
    stored_markdown: Expansions,
    current_markdown: Option<Expansions>,
}

impl fmt::Debug for Checked<'_> {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Checked")
            .field("stored", &self.stored)
            .field("current", &self.current)
            .field("warnings", &self.warnings)
            .finish_non_exhaustive()
    }
}

impl Checked<'_> {
    /// The content as stored.
    #[must_use]
    pub const fn stored(&self) -> &Value {
        &self.stored
    }

    /// The content with every block at its current version, for editing. Saving
    /// it is a change, with a new digest.
    #[must_use]
    pub fn current(&self) -> &Value {
        self.current.as_ref().unwrap_or(&self.stored)
    }

    /// The digest of the stored form: `<prefix>-sha256:<hex>`, or
    /// `sha256:<hex>` when the prefix is empty.
    ///
    /// # Errors
    ///
    /// Returns an error if the content can't be written as canonical JSON.
    pub fn digest(&self, prefix: &str) -> Result<String, CanonicalError> {
        Ok(domain_digest(prefix, &canonical_bytes(&self.stored)?))
    }

    /// Advice that never blocks a save, at most 64 pieces of it.
    #[must_use]
    pub fn warnings(&self) -> &[Cause] {
        &self.warnings
    }

    /// Makes the renderer's reading form from the checked, current content.
    #[must_use]
    pub fn read(&self) -> Value {
        read::reading(
            self.catalogue,
            self.root,
            self.current(),
            self.current_markdown
                .as_ref()
                .unwrap_or(&self.stored_markdown),
        )
    }

    /// The cache key for [Self::read], scoped to the host's build.
    ///
    /// # Errors
    ///
    /// Returns an error if the input can't be written as canonical JSON.
    pub fn cache_key(&self, build_id: &str) -> Result<String, CanonicalError> {
        read::cache_key(self.catalogue, self.root, &self.stored, build_id)
    }

    /// Visits the stored form in document order, at every depth.
    #[must_use]
    pub fn walk(&self) -> Vec<Visit<'_>> {
        walk::walk(
            self.catalogue,
            self.root,
            &self.stored,
            &self.stored_markdown,
        )
    }
}
