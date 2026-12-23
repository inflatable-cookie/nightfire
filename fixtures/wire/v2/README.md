# Nightfire wire fixtures v2

[Content format 1.0](../../../docs/knowledge/domain/content-format.md) as cases every
implementation must agree on. Rust and TypeScript (through WASM) both run them.

| File | Each case |
| --- | --- |
| `accepted.json` | `content` that passes, its `digest`, and any `warnings` |
| `upgraded.json` | The same, with the `current` content its upgrades make |
| `opened.json` | `content` an editor opens, its editing form as `current`, and its `causes` and `warnings`. No `current` means it can't be opened |
| `refused.json` | `content`, or the exact `json` bytes, and its `causes` |
| `markdown.json` | Markdown source, resulting blocks or refusal, and warnings |
| `tidied.json` | Content `from` one form `to` its canonical one |

`as` is `document`, or the name of a field a host stores on its own. The `demo.*`
blocks, documents and fields are invented. They are declared in
`rust/nightfire/tests/support/mod.rs`, along with the steps that misbehave on purpose.
Every Nightfire code has a case, and a test fails if one is
missing.

`rust/nightfire/fixtures/wire/v2/` holds a tracked symlink to each file, which Cargo
turns into the file when it packages the crate.
