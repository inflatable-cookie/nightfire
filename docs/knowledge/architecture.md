# Architecture

Through stage 2, Rust reads format 1.0 and makes the reading form, and TypeScript
carries the 1.0 WASM loader, generator, and generated starter types, `catalogue.json`
and JSON Schemas. Rendering and editing still use 0.x. The approved 1.0 design is in
[content format](domain/content-format.md) and
[format interfaces](contracts/format-interfaces.md); each build stage updates
this file.

## Repository shape

Nightfire is one versioned repository with two implementation tranches:

```text
package.json        npm manifest for @inflatable-cookie/nightfire
Cargo.toml          Cargo workspace and shared Rust release metadata
ts/                 TypeScript/Svelte source, generated 1.0 types/schemas, tests, and config
rust/               Rust crates (nightfire, nightfire-json, nightfire-wasm) and tests
fixtures/wire/      shared versioned cross-language contract
schemas/            published 0.x JSON Schema documents (removed in stage 4)
```

The root npm manifest exports into `ts/src` and ships the built `dist/nightfire.wasm`
binary when packed; npm Git-install ends with 1.0. Cargo discovers `nightfire` as a
workspace package under `rust/` alongside `nightfire-json` and `nightfire-wasm`. All
packages use the same release version and tag.

## Ownership

| Surface | Owner | Nightfire relationship |
| --- | --- | --- |
| Rust declarations, checking, upgrades, tidying and walking of content format 1.0 | Nightfire | Owns crate `nightfire` and its release proof |
| Strict JSON admission, canonical bytes, digests and generic refusals | Nightfire | Owns crate `nightfire-json` and its vector and package proof |
| Generic TypeScript value, validation, registries, rendering, editing | Nightfire | Owns the npm package and its release proof |
| Generic UI primitives | Poodle | Editors only; never in a renderer graph (Tom, 2026-09-27) |
| Product schemas, blocks, registrations, persistence | Froyo and applications | Exposes extension points; absorbs no product policy |
| Underlay media traversal and HTTP adapters | Underlay | Consumes Nightfire; stays outside this repository |
| Cross-repository release and adoption order | Acowtancy Market roadmap | Nightfire does not copy Market cards |

A change belongs here only when it stays useful without an Acowtancy product
schema, service, or application runtime. Otherwise it belongs in the consumer.

## Consumers

Acowtancy consumes Nightfire through the chain Nightfire tag → Underlay swap →
Silo/Farmyard pin. Consumers repin from a tag rather than following `main`, so
nothing reaches them until a release carries it. Any change to the core
vocabulary or schema identity needs Silo to follow, because Silo's pin and
consumer mirrors carry the result. Underlay still hosts a copy of the historical
`underlay-nightfire` crate; its retirement is Underlay's to schedule.

## Rust tranche

`nightfire` owns content format 1.0. Products declare blocks and documents in a
`Catalogue`, a value rather than a global. Everything else follows those
declarations: one checker, one canonical form, one upgrade pass and one walker.
`nightfire-json` admits the bytes and makes the canonical form, digest and
refusals. Both are independent of application frameworks.

## TypeScript/Svelte tranche

The TypeScript core and normalization layer stay free of Svelte runtime imports.
Registries hold validators, renderers, and editors behind explicit registration
with type-only Svelte references. Renderer imports load no editor code or
registration side effects.

Rich-text rendering also accepts consumer-owned inline-node renderers. They are
the one render-time extension point in this tranche: scoped to a consumer
schema, refused for admitted node types, composed into the document and
sanitized with it, and never an editor, wire or block-schema change.

## Shared data flow

In Rust, a consumer passes stored bytes to its catalogue and gets checked content
or a refusal. In TypeScript, editors load `nightfire.wasm` via `./wasm` with a
product's `catalogue.json` to check, tidy, read and parse markdown in the browser,
while the 0.x editor/renderer surface still uses `NightfireValue` until stages 3
and 4 replace it. TypeScript rendering resolves registered renderers and sanitizes
untrusted markup before HTML insertion.

Nightfire does not persist content, define a product schema, traverse
Underlay-specific media usage, or convert validation errors into HTTP
responses. Those decisions stay with consumers.

## Invariants

- One immutable tag versions both language tranches.
- Rust and TypeScript (through WASM) consume root wire fixtures v2; TypeScript
  keeps v1 until stage 4 removes 0.x.
- Unknown block types, versions, and legacy envelopes fail closed.
- TypeScript `core`, `validation`, `format` and `wasm` have no framework runtime edge.
- Registry imports from Svelte are type-only.
- Renderer graphs contain no editor modules, no registration effects, no runtime
  Poodle import (type-only imports are allowed), and no `./wasm` or `nightfire.wasm`
  reference. Poodle and WASM are for editors only: learner-facing apps must stay
  free of both.
- Markdown and embedded HTML cross one sanitizer contract before `{@html}`.
- Fixtures are synthetic and contain no production data.

## Proof

Effigy covers Rust format/check/clippy/test/package, TypeScript/Svelte checks,
npm exports and pack contents (including `dist/nightfire.wasm` and generated starter
files), the Cargo Git-consumer path, version sync, and cross-language conformance
through WASM and generated JSON Schemas. A green single-language suite is not
release proof.

## Change path

Change this file when ownership or tranche boundaries move. Change a contract
when an observable guarantee moves. Update both language proofs and the shared
fixtures in the same change when the wire contract changes.
