- **Breaking:** the Rust crate `nightfire` is rewritten for content format 1.0. A
  product declares blocks and documents in a `Catalogue`, which checks stored content at
  every depth, upgrades old versions in memory, tidies content into its one form and
  walks it. `NightfireValue`, `BlockData`, the registries, strategies and
  `NightfireMediaLocator` are gone, and so are the `uuid` and `thiserror` dependencies.
- A list item or table cell that is only one plain string is stored as that string.
- `nightfire-json` reports `JsonErrorKind::InvalidEscape` for a backslash that starts no
  JSON escape. Its wire code is unchanged.
