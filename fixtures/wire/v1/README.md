# Nightfire wire fixtures v1

The 0.x format, read by TypeScript until stage 4 of
[format 1.0](../../../docs/knowledge/contracts/format-interfaces.md#build-stages). Rust
reads [v2](../v2/README.md).

These fixtures mirror the durable `{ schema, blocks: [{ id, type, version, data }] }`
shape asserted by Underlay Rust tests at source commit
`7ef7f8e30c3e36fda3a277681405bd5aa5e8703d`:

- `rust/nightfire/src/tests/value_tests.rs`
- `rust/nightfire/src/tests/block_tests.rs`
- `rust/nightfire/src/tests/validation_tests.rs`

The TypeScript tests consume `nightfire-values.json` directly. They prove the same empty/single/multi envelopes, UUIDv7-style block
ids, initial versions, supported-version coercion, unknown-version rejection,
v1 envelope rejection, strategy and registry lookup, structural validation,
and media-locator resolution.

`core-payloads` is the per-type stored-shape case: one block per declared core
type, including the optional fields the editor writes. `check:schemas` holds
those types equal to `CORE_BLOCK_TYPE_NAMES`, validates each payload against its
published document, and requires the representative to cover the document's
property set. Editor component tests author each block through its editor and
require the stored keys to be present on that representative. Changing an editor's stored
fields requires updating this case in the same change.
