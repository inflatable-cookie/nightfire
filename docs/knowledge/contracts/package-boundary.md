# Package boundary

The public package and its retained dependency graph.

## Ownership

Nightfire owns generic Rust and TypeScript/Svelte block values, normalization,
validation, strategies, registries, version coercion, canonical JSON and digests,
block IDs, media locators, rendering, editing, and markdown behavior. Consumers own product
schemas, product blocks, registrations, persistence policy, authorization,
media traversal integrations, HTTP adaptation, and application services.

`nightfire` owns content format 1.0 and depends on `nightfire-json`, which owns the
shared JSON primitives. Each packages its own fixtures. Neither is on a registry, so
both come from one Git tag and are packaged together. Underlay's historical
`underlay-nightfire` crate may survive only as a temporary re-export facade
after consumer migration begins.

## Public surface

- Expose both Rust crates through the root Cargo workspace and the npm package
  through the root `package.json`, from one immutable repository version.
- Keep implementation in explicit `rust/` and `ts/` tranches with shared root
  wire fixtures.
- Export one explicit entry point per job, and no subpath for a module that is
  only an internal seam:

  | Subpath | Job |
  | --- | --- |
  | `.` | Svelte-free aggregate: block IDs, versions, media locators, types, registries, validation |
  | `./core` | Svelte-free durable value mechanics |
  | `./validation` | Save-boundary validation, FormData writer |
  | `./types`, `./utils`, `./block-versions` | Narrow type and normalisation modules |
  | `./editor-registry`, `./render-registry`, `./validator-registry` | Registry mechanics with registration, unregistration and clear seams |
  | `./editor`, `./editor-registrations` | Editor surfaces and their registration effect |
  | `./renderer`, `./render-registrations`, `./rich-text` | Render surfaces and their registration effect |
  | `./markdown` | Mixed markdown barrel: the markdown editor surface and the safe preview renderer |
  | `./format` | Svelte- and WASM-free 1.0 generated types and starter `catalogue.json` |
  | `./wasm` | Editor-only WASM loader for `dist/nightfire.wasm`; never imported by renderers or learner pages |
  | `./strategies`, `./media-source`, `./styles.css`, `./package.json` | Strategies loading, media resolution seam, editor appearance, manifest |

- Keep `.` light and Svelte-free. A root import may not reach `./strategies` or
  a `.svelte` module: `strategies` imports Svelte stores at runtime and is a
  browser-only subpath.
- `./markdown` is a mixed barrel, not a render-only entry point. It exports
  `MarkdownEditor`, `MarkdownEditorSurface` and `MarkdownRenderer` next to
  `renderSafeMarkdownPreview`, so importing it loads editor modules: Underlay
  imports `MarkdownEditorSurface` from it and praxis imports
  `renderSafeMarkdownPreview`. A consumer that must render without loading an
  editor takes `./rich-text` or `./renderer`.
- Do not export `block-ids` and `media-locator` as extra subpaths: `./core`,
  `./validation` and `.` already answer them.
- `./rich-text` is the stored rich-text path: the sanitized document renderer
  and the schema-scoped inline-node renderer registry. It is a renderer entry
  point, so it loads no editor, no registration effect, and no Poodle. Consumer
  inline-node registrations are render-time only: schema scoped, composed into
  the document, and sanitized with it. They change no wire shape, no block
  schema and no editor vocabulary
  ([vocabulary](../domain/vocabulary.md#consumer-inline-nodes)).
- Keep `core`, `validation`, `format` and `wasm` free of Svelte runtime imports.
- Allow registry modules to import Svelte types only.
- Keep renderer imports free of editor modules, registration effects, runtime
  Poodle imports, and `./wasm` / `nightfire.wasm`. Type-only Poodle imports pass.
  `./markdown` is not a renderer entry point for this rule, because it carries the
  markdown editor.
- Keep `@inflatable-cookie/poodle-svelte` an optional peer of editor entry
  points only. Declare it as a range, not an exact version: below `1.0` a
  Poodle minor is breaking and moves the range in a Nightfire release, while a
  Poodle patch needs none (Tom, 2026-09-27). A range may span two minors when
  Nightfire's editor surface works on both, so consumers can move on their own
  schedule: `>=0.4.4 <0.9` today, with the dev pin on `0.8.3`.
- Keep the dev pin on the newest supported Poodle. `check:poodle-floor`, part of
  `validate`, covers the lowest: it installs the range's floor in a temporary
  copy and runs the Svelte check, source type check and component tests there.
  One source serves the whole range, with no branch on the Poodle version.
- Server-rendering an editor in Svelte dev mode (`vite dev`) needs Poodle
  `0.6.6` or later: earlier versions crash. `check:pack` proves it on the dev
  pin with the packed package.
- Keep editor and renderer registration as explicit consumer opt-ins.
- Every registry exposes `unregister` and `clear` next to its `register`. A
  process-global registry must be retirable, or tests and hot reloads leak one
  case's registrations into the next. A schema-scoped registry resolves the
  schema before the `*` wildcard.
- Side effects are declared by file shape, not by an enumerated list:
  `**/editor.ts`, `**/render.ts`, `**/*-registrations.ts` and `**/*.css` are the
  side-effect modules. Adding a block must not require editing that list.

## Data and trust

- Reject unknown block versions and legacy sibling `block` envelopes, including
  a hybrid value that carries both `block` and `blocks`.
- Reject a value with no schema. A block with no schema has no validated home.
- Published 0.7.x upgrades nothing. From 1.0, blocks upgrade through registered
  steps ([content format](../domain/content-format.md#versions-and-upgrades)).
- A non-object is not an empty block. Coercion returns `null` rather than
  fabricating one, and a block re-typed to the default type drops the data and
  version that belonged to the type it was not.
- Assign missing `nf_` block IDs during save preparation.
- Treat markdown and embedded HTML as untrusted.
- Sanitize before every Svelte `{@html}` path in browser, SSR, and desktop
  WebView-shaped execution.

## Media locators

This is the TypeScript 0.x locator. Rust uses the
[1.0 locator](format-interfaces.md#the-one-walker).

A locator is `<block-id>#<json-pointer>`, with the pointer relative to the
block's `data`. Its rules:

- The pointer is a non-empty RFC 6901 pointer: slash-prefixed, with every `~`
  escaping `0` or `1`.
- A block ID never contains `#`; the separator is the one `#`.
- An array segment is `0` or a digit string without a leading zero.
- A segment resolves only an own property, so `#/constructor` resolves nothing.
- Resolution finds the block by ID among top-level blocks and then inside
  another block's data, so a nested `item_list` body resolves too. A nested
  payload is a block only when it carries the id, a string `type` and a `data`
  member: another `{ id, data }` object in the payload is metadata, and a
  locator does not address it.
- Traversal is depth-first and canonical, so two parses of one document select the
  same block: array items in index order, and object
  keys in ascending Unicode code-point order. A duplicate id therefore resolves
  to the same payload everywhere, whatever order the JSON was written in.

## Dependencies

Every runtime dependency needs direct retained-source evidence, recorded in
`PROVENANCE.md` and the package documentation. Forbidden Underlay, framework,
product, and duplicate utility dependencies stay absent from every manifest
entry, from the published runtime closure of the lock, and from the source
graphs. Dev tooling may carry its own dependencies — `knip` parses TOML with
`smol-toml` — so the lock proof follows `dependencies`, which is what a
consumer installs, rather than every dev tool's internals.
`@inflatable-cookie/poodle-svelte` is an optional peer for editors; renderer
graphs must not reach it at runtime.

## Proof

The package boundary is not established by prose alone. Cargo format/check/
clippy/test/package, npm export/source-graph/bundle/pack (with `dist/nightfire.wasm`),
wire, sanitization, component, type, version-sync, and clean Cargo Git-consumer checks
must remain executable through Effigy.
