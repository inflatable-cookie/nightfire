# Package boundary

The public package and its retained dependency graph.

## Ownership

Nightfire owns generic block declarations, checking, upgrades, canonical JSON and
digests, walking, rendering, editing and markdown. Consumers own product
documents, product blocks and their components, persistence policy, authorization,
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
  | `./editor` | `NightfireEditor`, and the field components and store a product's own editor uses |
  | `./markdown` | `MarkdownEditorSurface`, a markdown text box with a checked preview |
  | `./renderer` | Svelte renderer, helpers and component types |
  | `./format` | Svelte- and WASM-free generated types and starter `catalogue.json` |
  | `./wasm` | Editor-only WASM loader for `dist/nightfire.wasm`; never imported by renderers or learner pages |
  | `./styles.css`, `./package.json` | Editor appearance, manifest |

- There is no root `.` export. Each job has its own entry point.
- Keep `format` and `wasm` free of Svelte runtime imports.
- `render/types.ts` imports Svelte for its types only.
- Keep renderer imports free of editor modules, runtime Poodle imports, and
  `./wasm` / `nightfire.wasm`. Type-only Poodle imports pass.
- Build displayed content from elements. The boundary check forbids `{@html}`,
  `innerHTML` and similar APIs, with one exception for parsing clipboard input
  into a template in an inert document. Clipboard nodes never enter the page.
  HTML sanitizers and Markdown parser dependencies stay outside the runtime graph.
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
- Nothing is registered globally. Pass custom renderers to each renderer root and
  custom editors to each `NightfireEditor`.
- Only `**/*.css` has import side effects.

## Data and trust

- Refuse unknown blocks and versions, and the 0.x envelope. An editor may open
  such content, but never save it
  ([blocks the editor cannot edit](format-interfaces.md#blocks-the-editor-cannot-edit)).
- Blocks upgrade through registered steps
  ([content format](../domain/content-format.md#versions-and-upgrades)).
- Never guess, drop or retype content.
- Treat text, markdown, addresses and pasted embed code as untrusted. Pasted
  embed code gives a provider and an ID, and is then thrown away.
- Media is found through the [walker](format-interfaces.md#the-one-walker) and
  its locator.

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
wire, component, type, version-sync, and clean Cargo Git-consumer checks
must remain executable through Effigy.
