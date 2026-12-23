#![doc = include_str!("../README.md")]

mod admit;
mod build;
mod catalogue;
mod check;
mod code;
mod declare;
mod export;
mod generate;
mod limits;
mod markdown;
mod read;
mod shape;
mod starter;
mod syntax;
#[cfg(test)]
mod tests;
mod tex;
mod tidy;
mod upgrade;
mod walk;

pub use build::{CatalogueError, Problem};
pub use catalogue::{Catalogue, CatalogueBuilder, Checked, Opened, ReadyField};
pub use code::{Cause, Code, Refusal};
pub use declare::{
    block, children, choice, code, document, field, flag, inline, integer, link, markdown, media,
    opaque, optional, parts, plain, reference, required, set, tex, to_block, to_part, variants,
    BlockType, Children, Choice, Document, Field, FieldKind, Findings, HostField, Id, Inline,
    Integer, Opaque, Parts, Set, Target, Text, TextStyle, FLOW, INLINE,
};
pub use export::{
    BlockData, CatalogueData, DocumentData, FieldData, HostFieldData, IdData, KindData, LoadError,
    LoadedCatalogue, TargetData, VariantData, CATALOGUE_FORMAT,
};
pub use generate::{Generated, Generator};
pub use nightfire_json;
pub use upgrade::{Child, Content, Fields, StepError};
pub use walk::{Item, Visit, LINK_ROLE};
