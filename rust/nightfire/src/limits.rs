//! The fixed limits. A declaration may lower one and never raise it.

pub(crate) const DOCUMENT_BYTES: usize = 8 * 1024 * 1024;
pub(crate) const BLOCK_DEPTH: usize = 32;
/// One block level can use six containers, as a table does.
pub(crate) const JSON_DEPTH: usize = 256;
pub(crate) const BLOCKS: usize = 20_000;
/// Blocks in one child field, and parts in one field.
pub(crate) const ITEMS: usize = 1_024;
pub(crate) const PIECES: usize = 512;
pub(crate) const PLAIN_CHARS: usize = 16_384;
/// Characters in one code or TeX field.
pub(crate) const LONG_CHARS: usize = 262_144;
pub(crate) const TABLE_COLUMNS: usize = 1_024;
pub(crate) const PART_DEPTH: usize = 2;
