//! The codes a refusal or warning carries.

use nightfire_json::refusal::{self, JsonCode, RefusalCode};

/// One located cause, with a message that says what to write instead.
pub type Cause = refusal::Cause<Code>;

/// Why content was refused: up to 64 causes.
pub type Refusal = refusal::Refusal<Code>;

macro_rules! codes {
    ($($(#[$doc:meta])* $variant:ident = $wire:literal,)*) => {
        /// A stable code. The wire form is [`Code::as_str`](RefusalCode::as_str).
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
        #[non_exhaustive]
        pub enum Code {
            $($(#[$doc])* $variant,)*
            /// The bytes are not strict JSON, or cannot be digested.
            Json(JsonCode),
            /// A product's own rule, under the product's own prefix.
            Product(&'static str),
        }

        impl Code {
            /// Every code Nightfire itself can give, besides [`Code::Json`].
            pub const NIGHTFIRE: &'static [Self] = &[$(Self::$variant,)*];
        }

        impl RefusalCode for Code {
            fn as_str(&self) -> &'static str {
                match self {
                    $(Self::$variant => concat!("nightfire.", $wire),)*
                    Self::Json(code) => code.as_str(),
                    Self::Product(code) => code,
                }
            }
        }
    };
}

codes! {
    /// No `type` where a block belongs, or no `schema` on a document.
    TypeMissing = "type_missing",
    /// The type or schema is not `name@version`.
    TypeMalformed = "type_malformed",
    /// `kind` was written where a block needs `type`.
    KindForType = "kind_for_type",
    /// `type` was written where a variant needs `kind`.
    TypeForKind = "type_for_kind",
    /// The 0.x form.
    OldEnvelope = "old_envelope",
    /// Nothing declared has this name.
    TypeUnknown = "type_unknown",
    /// Written by a newer app than this one.
    VersionNewer = "version_newer",
    /// Older than every version still read.
    VersionRetired = "version_retired",
    /// The child field does not take this block.
    NotAccepted = "not_accepted",
    /// Fewer items than the field needs.
    TooFew = "too_few",
    /// More items than the field takes.
    TooMany = "too_many",
    /// A field nobody declared.
    FieldUnknown = "field_unknown",
    /// A required field is absent.
    FieldMissing = "field_missing",
    /// A field holds the wrong thing.
    FieldInvalid = "field_invalid",
    /// The long form of something with a short form.
    ShorthandRequired = "shorthand_required",
    /// A second way to write something.
    NotCanonical = "not_canonical",
    /// A required ID is absent.
    IdMissing = "id_missing",
    /// An ID outside its grammar.
    IdMalformed = "id_malformed",
    /// An ID used twice in one document.
    IdDuplicate = "id_duplicate",
    /// Nothing in the document has the ID.
    ReferenceMissing = "reference_missing",
    /// The ID belongs to the wrong kind of thing.
    ReferenceWrong = "reference_wrong",
    /// An address outside the allowed forms.
    LinkRefused = "link_refused",
    /// Raw HTML or a comment in Markdown.
    MarkdownHtml = "markdown_html",
    /// Indented code in Markdown.
    MarkdownIndented = "markdown_indented",
    /// A reference link or footnote in Markdown.
    MarkdownReference = "markdown_reference",
    /// Missing or misplaced maths delimiters in Markdown.
    MarkdownMath = "markdown_math",
    /// A Markdown image that cannot become a block.
    MarkdownImage = "markdown_image",
    /// A Markdown link has a title.
    MarkdownLinkTitle = "markdown_link_title",
    /// Warning: double dollar signs are literal in Markdown.
    MarkdownDollars = "markdown_dollars",
    /// Table rows of different widths.
    TableUneven = "table_uneven",
    /// Blocks nested too deep.
    DepthExceeded = "depth_exceeded",
    /// A size limit.
    LimitExceeded = "limit_exceeded",
    /// An upgrade step stopped.
    UpgradeFailed = "upgrade_failed",
    /// An upgrade step's result broke its own declaration.
    UpgradeInvalid = "upgrade_invalid",
    /// An upgrade step changed IDs.
    UpgradeChangedIds = "upgrade_changed_ids",
    /// An upgrade step dropped or repeated a block it was given.
    UpgradeLostBlock = "upgrade_lost_block",
    /// Warning: markdown markers in text that is not markdown.
    MarkdownMarker = "markdown_marker",
    /// Warning: a newline in plain text, which displays as a space.
    Newline = "newline",
    /// Warning: a tab in TeX, usually an undoubled backslash.
    TexTab = "tex_tab",
    /// Warning: an unescaped dollar sign in TeX.
    TexDollar = "tex_dollar",
    /// Warning: an image with neither `alt` nor `decorative`.
    ImageUndescribed = "image_undescribed",
}

impl From<JsonCode> for Code {
    fn from(code: JsonCode) -> Self {
        Self::Json(code)
    }
}

impl serde::Serialize for Code {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.as_str())
    }
}
