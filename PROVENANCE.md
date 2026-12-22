# Provenance

## Extraction source

The retained TypeScript/Svelte implementation comes from `inflatable-cookie/underlay` commit
[`7ef7f8e30c3e36fda3a277681405bd5aa5e8703d`](https://github.com/inflatable-cookie/underlay/tree/7ef7f8e30c3e36fda3a277681405bd5aa5e8703d/ts/src/nightfire),
primarily `ts/src/nightfire/`. Adjacent generic helpers came from:

- `ts/src/utils/html.ts` for sanitizer behavior;
- `ts/src/patterns/dom.ts` for stable DOM IDs;
- `ts/src/patterns/media-types/enums.ts` for the retained media-kind type;
- Underlay's Nightfire design-token values for the built-in fallbacks in `ts/src/styles.css`.

Two tokens are **not** upstream. `--nightfire-color-focus` was added on 2026-09-18: the table editor
referenced it while no declaration existed, so the token audit declared it. `--nightfire-color-selection`
was added on 2026-09-18, when g01.018 replaced the slash palette's two literal selection alphas with one
named token at the same alphas. Both values are locally authored rather than derived from Underlay, and
they are the only built-in fallback values in `ts/src/styles.css` with no upstream source.
Nightfire maps its colour tokens to Poodle CSS properties ahead of these fallbacks.

Tests were extracted from the corresponding Nightfire unit and component tests
at the same source commit. The v1 wire fixtures mirror the Rust assertions named in
[fixtures/wire/v1/README.md](fixtures/wire/v1/README.md).

The 0.x Rust implementation came from the same commit and source tree
`rust/crates/underlay-nightfire` (Git tree
`8f4f38289e40f4e00625745a68843a3e734e4dbb`). It ends at `v0.7.8`: stage 1b of
[format 1.0](docs/knowledge/contracts/format-interfaces.md#build-stages) replaced
it with locally authored code, tests and v2 fixtures.

## Shared JSON source

`nightfire-json` comes from `inflatable-cookie/praxis` at
[`4aad53417cb7f296b2ec23305d55eb9303fa686a`](https://github.com/inflatable-cookie/praxis/tree/4aad53417cb7f296b2ec23305d55eb9303fa686a/rust/crates/praxis-core).
Keep that source stable through the consumer switch.

- `json.rs` retains `serde`, `serde_json` with `raw_value` and
  `unbounded_depth`, and `serde_stacker` for strict byte admission.
- `canonical.rs` retains `serde_jcs` 0.2.0, `sha2` 0.11.3 and `hex`
  for canonical bytes and digests. Those first two versions and `serde_json`
  1.0.157 are pinned to the source `rust/Cargo.lock`. The lowercase hex check
  is local to the digest predicate.
- `number.rs` and the Unicode helpers in `text.rs` move with no behavior
  change. The schema pattern dispatcher and ID predicates stay in Praxis.
- `refusal.rs` retains the generic diagnostics and the JSON subset of
  `CoreCode` as `JsonCode`, with the same wire strings.
- Four files from `fixtures/core/vectors` are copied byte for byte. The local
  harness runs 175 cases for the moved helpers. Praxis keeps running the eight
  reader cases also present in `refusal-and-diff.json`.

## Standalone adaptations

Changes are limited to the repository boundary:

- internal imports now resolve inside this root package;
- tests run directly on `bun:test` in place of the source repository's Vitest
  harness, without adding Vite or Vitest;
- product-only summary transforms, Acowtancy schema registrations, and inferred
  product question groups were excluded;
- generic markdown and media editors register as wildcard block types instead
  of naming a product schema;
- requested schema IDs are preserved when no schema definition is registered;
- renderer fallback is direct and does not import registration side effects or
  editor modules;
- design-token names use the `--nightfire-*` namespace; retained
  `underlay-*` DOM class selectors preserve extracted markup/style behavior and
  are not an import, dependency, or integration hook;
- block ID generation emits the `nf_` plus simple UUIDv7 form used by the Rust
  wire contract;
- package entrypoints expose only the retained generic surface.
- TypeScript source, tests, scripts, and config moved under `ts/`; the root npm
  manifest retains every existing export name and points each target into
  `ts/src`.
- the Rust package changed from `underlay-nightfire` to `nightfire` and inherits
  version, MIT licence, Rust 1.95 MSRV, edition 2021, and lint posture from the
  root workspace; the crate package carries the same MIT licence text;
- the Cargo member carries a tracked fixture symlink; Cargo dereferences the
  root fixture into the packaged crate, and the package gate compares the
  packaged bytes with the root before testing the unpacked artifact.

No product blocks, product schemas, raw answer data, or PII were copied in the
first tranche.

## Dependency boundary

Runtime dependencies are recorded in [README.md](README.md). `nightfire` uses
`nightfire-json`, `serde_json` and `serde`. Svelte is a peer.
`@inflatable-cookie/poodle-svelte` is an optional peer of editor entry points.
`ts/src/video/render-embed.ts` starts from Poodle 0.4.4 `renderEmbed` in
`packages/core/src/embed-input.ts`: the function and the
youtube/vimeo/audioboom allow-list. It stays free of Poodle at runtime and
differs from Poodle 0.6.2's `renderEmbed`: known providers never return
`originalEmbed`; Nightfire always builds their iframe, keeping a stored
`originalUrl` as-is only when it is an https URL with no credentials or port on
that provider's embed host and path (confirmed against Poodle 0.4.4, 0.5.0,
0.6.1 and 0.6.2). For recognised https page links matching the stored id, with
no credentials or port, Nightfire rebuilds its own frame from the encoded id and
carries over only a validated start time or Vimeo unlisted hash — never the
link's host, path or other parameters. Unlike Poodle 0.6.2, Nightfire rejects
`http:`, protocol-relative URLs, explicit ports (including `:443`), empty or
non-empty userinfo, non-exact paths before normalization (such as dot
segments), mismatched ids, duplicate `v`/`start`/`t`/`h` parameters, malformed
`start` or `t` values (even when the other parameter is present), invalid Vimeo
`#t=` fragments (even when a valid hash is present), and conflicting Vimeo
path/query hashes, encodes arbitrary ids rather than returning `null`, drops
`width` and `height`, emits Vimeo `#t=` canonically as `#t=<seconds>s`, and
keeps existing embed-address query parameters. Entity decoding checks `Object.hasOwn` so
inherited names are left alone. A stored provider is not proof of the host.
`generic` and unknown providers keep the `originalEmbed` short-circuit.
Provider detection stays in the Poodle editor; the renderer only validates the
stored address.
`ts/src/rich-text/render-document.ts` is locally authored: it serializes Poodle's
stored ProseMirror JSON vocabulary to semantic HTML without TipTap or Poodle.
Underlay, SvelteKit, Vite, bits-ui, lucide-svelte, zod, and smol-toml are not
dependencies or transitive framework assumptions of the retained source.

## Rust markdown source

Nightfire uses [pulldown-cmark 0.13.6](https://github.com/pulldown-cmark/pulldown-cmark/tree/v0.13.6)
with default features disabled. Its retained parser surface is
`src/parse.rs` (offset events and reference definitions), `src/firstpass.rs`
(block structure and GFM tables), and the event vocabulary and extension flags
in `src/lib.rs`. Nightfire converts those events directly into typed content.
Dialect checks, TeX delimiters and bare links are local. The bare link rules
follow the [GFM specification](https://github.github.com/gfm/#autolinks-extension-).

## Static tooling

Five devDependencies carry the TypeScript and Svelte static gates:
`oxlint` with `@cloudflare/oxlint-config` lints, `tsrs` is the type-aware
backend that config names for `--type-aware`, `oxfmt` formats, and `knip`
finds dead files, exports and dependencies. None is a runtime dependency, none
reaches `ts/src`, and the packed package contains none of them. `knip` parses
TOML with `smol-toml` for its own config handling; that package stays outside
the published runtime closure the boundary proof follows.

`ts/tsconfig.json` is the published-source program and holds no Bun types, so
`ts/src` cannot reference a Bun global. `ts/tsconfig.tooling.json` adds
`types: ["bun"]` for the scripts and tests, which are the only programs that
run under Bun.
