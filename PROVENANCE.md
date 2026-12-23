# Provenance

## Extraction source

The 0.x TypeScript/Svelte implementation came from `inflatable-cookie/underlay` commit
[`7ef7f8e30c3e36fda3a277681405bd5aa5e8703d`](https://github.com/inflatable-cookie/underlay/tree/7ef7f8e30c3e36fda3a277681405bd5aa5e8703d/ts/src/nightfire),
primarily `ts/src/nightfire/`. It ends at `v0.7.8`: stages 3 and 4 of
[format 1.0](docs/knowledge/contracts/format-interfaces.md#build-stages) replaced it
with locally authored code and tests. Two things are retained:

- `ts/src/dom.ts` for stable DOM IDs, from `ts/src/patterns/dom.ts`;
- Underlay's Nightfire design-token values for the built-in fallbacks in `ts/src/styles.css`.

Two tokens are **not** upstream. `--nightfire-color-focus` was added on 2026-09-18: the table editor
referenced it while no declaration existed, so the token audit declared it. `--nightfire-color-selection`
was added on 2026-09-18 in place of two literal selection alphas. Both values are locally authored rather than derived from Underlay, and
they are the only built-in fallback values in `ts/src/styles.css` with no upstream source.
Nightfire maps its colour tokens to Poodle CSS properties ahead of these fallbacks.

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
- tests run directly on `bun:test`, without Vite or Vitest;
- product-only summary transforms, Acowtancy schema registrations, and inferred
  product question groups were excluded;
- design-token names use the `--nightfire-*` namespace;
- package entrypoints expose only the retained generic surface.
- TypeScript source, tests, scripts, and config moved under `ts/`; the root npm
  manifest points each export into `ts/src`.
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
The 1.0 Svelte renderer builds elements from the Rust reading form. Its video
addresses follow the provider paths recorded in the
[format mapping](docs/knowledge/domain/format-mapping.md#video-addresses).
The editor reads pasted addresses by the same table.
Its writing surface is Poodle's rich-text editor. Nightfire's npm package has no
runtime dependency: `marked` and `isomorphic-dompurify` ended with 0.x.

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

## Candidate converter

The converter uses the exact Marked 18.3.0 lexer shipped by 0.7.8, from
`src/Lexer.ts` and `src/Tokenizer.ts` in
[Marked](https://github.com/markedjs/marked/tree/v18.3.0).
It compares tokens with the 1.0 reading form. `entities` 9.0.0
([decode.ts](https://github.com/fb55/entities/blob/v9.0.0/src/decode.ts))
decodes the references that were resolved by HTML parsing in 0.x.
Both are development dependencies for conversion only. The converter uses
the frame address calculation from `ts/src/video/render-embed.ts` at
`v0.7.8`. It compares strings and emits no markup.

## Static tooling

Five devDependencies carry the TypeScript and Svelte static gates:
`oxlint` with `@cloudflare/oxlint-config` lints, `tsrs` is the type-aware
backend that config names for `--type-aware`, `oxfmt` formats, and `knip`
finds dead files, exports and dependencies. None is a runtime dependency, none
reaches `ts/src`, and the packed package contains none of them. `knip` parses
TOML with `smol-toml` for its own config handling; that package stays outside
the published runtime closure the boundary proof follows.

## Browser proof

`playwright-core` 1.65.2 is a devDependency that drives WebKit, Firefox and Chromium for
`effigy test:browser`. The proof uses its public
[keyboard, mouse and evaluation API](https://playwright.dev/docs/api/class-page), plus two
engine protocols: Chromium's `Accessibility` and `Input.imeSetComposition`, and WebKit's
`DOM.getAccessibilityPropertiesForNode`, reached through a private Playwright field. It
downloads no browser on install, never reaches `ts/src`, and is not in the package.

## TypeScript programs

`ts/tsconfig.json` is the published-source program and holds no Bun types, so
`ts/src` cannot reference a Bun global. `ts/tsconfig.tooling.json` adds
`types: ["bun"]` for the scripts and tests, which are the only programs that
run under Bun.
