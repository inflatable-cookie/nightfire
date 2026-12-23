# Architecture

Every layer uses format 1.0: Rust checks it, WASM brings the same checker to
editors, and Svelte renders and edits it. The 1.0 release candidate includes
repository tooling to convert 0.x content. The approved design is in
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
ts/scripts/convert/ one-time migration tooling for the candidate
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
| Generic TypeScript/Svelte rendering and editing, WASM loader, generated types and schemas | Nightfire | Owns the npm package and its release proof |
| Generic UI primitives | Poodle | Editors only; never in a renderer graph (Tom, 2026-09-27) |
| Product schemas, blocks, registrations, persistence | Private product repositories and applications | Exposes extension points; absorbs no product policy |
| Underlay media traversal and HTTP adapters | Underlay | Consumes Nightfire; stays outside this repository |
| Cross-repository release and adoption order | Consumer release roadmaps | Nightfire does not copy roadmap cards |

A change belongs here only when it stays useful without a product schema,
service, or application runtime. Otherwise it belongs in the consumer.

## Consumers

Consumers take Nightfire through the chain Nightfire tag → Underlay swap →
product pin. Consumers repin from a tag rather than following `main`, so
nothing reaches them until a release carries it. Any change to the core
vocabulary or schema identity needs consumer mirrors to follow, because their
pins and mirrors carry the result. Underlay still hosts a copy of the historical
`underlay-nightfire` crate; its retirement is Underlay's to schedule.

## Rust tranche

`nightfire` owns content format 1.0. Products declare blocks and documents in a
`Catalogue`, a value rather than a global. Everything else follows those
declarations: one checker, one canonical form, one upgrade pass and one walker.
`nightfire-json` admits the bytes and makes the canonical form, digest and
refusals. Both are independent of application frameworks.

## TypeScript/Svelte tranche

`format` and `wasm` stay free of Svelte runtime imports. The renderer and the
editor each take versioned custom components and media, maths and link rules per
root. Svelte context carries them to every depth, and nothing is global.

The editor (`ts/src/editor/`) loads the editing form into a tree of nodes. One
store holds that tree, its undo history and the focus. A node is its own identity
and its state is replaced whole, so a change is a list of nodes with the state
before and after. `BlockList` draws any child field from the tree. Neighbouring
paragraphs that survive the trip share one Poodle rich-text surface.

## Shared data flow

In Rust, a consumer passes stored bytes to its catalogue and gets checked content
or a refusal. In TypeScript, editors load `nightfire.wasm` via `./wasm` with a
product's `catalogue.json` to open, check, tidy and parse markdown in the browser.
Svelte renders the reading form as elements. The renderer needs Svelte alone.

Nightfire does not persist content, define a product schema, traverse
Underlay-specific media usage, or convert validation errors into HTTP
responses. Those decisions stay with consumers.

## Invariants

- One immutable tag versions both language tranches.
- Rust and TypeScript (through WASM) consume the same root wire fixtures, v2.
- Unknown block types, versions, and legacy envelopes fail closed. An editor may
  open them, and keeps them exactly.
- TypeScript `format` and `wasm` have no framework runtime edge.
- Renderer graphs contain no editor modules, no runtime
  Poodle import (type-only imports are allowed), and no `./wasm` or `nightfire.wasm`
  reference. Poodle and WASM are for editors only: learner-facing apps must stay
  free of both.
- Content reaches the page as elements, never as an HTML string. The renderer
  checks addresses before rendering links.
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
