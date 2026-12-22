# Architecture

Through stage 1c, Rust reads format 1.0 and makes the reading form, including
parsed markdown. TypeScript still reads 0.x. The approved 1.0 design is in
[content format](domain/content-format.md) and
[format interfaces](contracts/format-interfaces.md); each build stage updates
this file.

## Repository shape

Nightfire is one versioned repository with two implementation tranches:

```text
package.json        npm Git-install entry for @inflatable-cookie/nightfire
Cargo.toml          Cargo workspace and shared Rust release metadata
ts/                 TypeScript/Svelte source, tests, and config
rust/               Rust crates and tests
fixtures/wire/      shared versioned cross-language contract
schemas/            published JSON Schema documents
```

The root npm manifest is deliberate: Git npm consumers install the repository
root. Its exports point into `ts/src`. Cargo discovers `nightfire` as a workspace
package under `rust/` alongside `nightfire-json`. All packages use the same
release version and tag.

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
or a refusal. In TypeScript, a consumer still supplies a `NightfireValue` and its
own registrations; save preparation assigns missing stable IDs and rejects
unsupported structures. The two read different formats until stage 2. TypeScript
rendering resolves registered renderers and sanitizes untrusted
markup before HTML insertion.

Nightfire does not persist content, define a product schema, traverse
Underlay-specific media usage, or convert validation errors into HTTP
responses. Those decisions stay with consumers.

## Invariants

- One immutable tag versions both language tranches.
- Rust and TypeScript consume root wire fixtures: Rust v2, and TypeScript v1 until
  its 1.0 stages replace it.
- Unknown block types, versions, and legacy envelopes fail closed.
- TypeScript `core` and `validation` have no framework runtime edge.
- Registry imports from Svelte are type-only.
- Renderer graphs contain no editor modules or registration effects.
- Renderer graphs contain no runtime Poodle import (type-only imports are
  allowed). Poodle is for editors only (Tom, 2026-09-27): learner-facing apps
  such as Acowtancy's Cream consume renderers and must stay Poodle-free.
- Markdown and embedded HTML cross one sanitizer contract before `{@html}`.
- Fixtures are synthetic and contain no production data.

## Proof

Effigy covers Rust format/check/clippy/test/package, TypeScript/Svelte checks,
npm exports and pack contents, both clean Git-consumer paths, version sync, and
cross-language conformance. A green single-language suite is not release proof.

## Change path

Change this file when ownership or tranche boundaries move. Change a contract
when an observable guarantee moves. Update both language proofs and the shared
fixtures in the same change when the wire contract changes.
