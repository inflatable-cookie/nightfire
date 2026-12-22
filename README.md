# Nightfire

Nightfire is the standalone generic block-content system for Rust and
TypeScript/Svelte. It owns the durable value envelope, blocks, strategies,
registries, normalization, validation, block IDs, media locators,
markdown rendering, and generic editors. Product schemas, product blocks, and
application integrations stay in consumers.

The repository keeps the TypeScript/Svelte implementation under `ts/`, the
Rust crates `nightfire` and `nightfire-json` under `rust/`, and shared wire
fixtures at the root.
`0.1.0` is published on npm and tagged `v0.1.0`.

## Install

After the first dual-language release, TypeScript consumers use:

```sh
bun add github:inflatable-cookie/nightfire#<commit>
```

Rust consumers use the same immutable repository tag:

```toml
nightfire = { git = "ssh://git@github.com/inflatable-cookie/nightfire.git", tag = "v0.7.8" }
```

Svelte 5 is a peer dependency. `@inflatable-cookie/poodle-svelte` is an
optional peer for **editor** entry points only. A renderer-only consumer does
not install Poodle. The 0.7 editor previews need Bun 1.5.0 or later when
`isomorphic-dompurify` resolves `jsdom` 31.1.0 or later. An override to
`jsdom` 31.0.1 also works. [Bun issue 50422](https://github.com/oven-sh/bun/issues/50422).

### Editor styling

Install Poodle to use the editor components. Nightfire loads its editor styles
automatically. The existing `@inflatable-cookie/nightfire/styles.css` import is
optional.

If you server-render editors under `vite dev`, use Poodle 0.6.6 or later.
Earlier versions crash with a `Symbol(filename)` error.

Nightfire editor colours follow the Poodle theme where the editor is mounted,
including light and dark themes and custom themes applied to a wrapper. Use
Poodle's token and theme styles and set `data-theme` on the page or wrapper.

```ts
import "@inflatable-cookie/poodle-core/tokens/styles.css";
import "@inflatable-cookie/poodle-core/tokens/themes.css";
```

```svelte
<div data-theme="eclipse">
  <NightfireEditor name="body" schema={schema} bind:value />
</div>
```

Without Poodle theme CSS, Nightfire uses its built-in defaults. To customise
the editor, set any of the 25 public `--nightfire-*` override properties on
`:root` or a wrapper. They take precedence regardless of stylesheet order.

```css
.editor-theme {
  --nightfire-color-border-subtle: var(--poodle-color-border-default);
  --nightfire-radius-control: 0.375rem;
}
```

Nightfire supplies these values to its own editors. If your CSS reads
`var(--nightfire-…)`, declare that property yourself or supply a fallback.
See the [styling contract](docs/knowledge/contracts/styling.md).

## Imports

Use the narrowest export for the job:

```ts
import type { NightfireValue } from "@inflatable-cookie/nightfire/types";
import { prepareNightfireForSave } from "@inflatable-cookie/nightfire/validation";
import { NightfireRenderer } from "@inflatable-cookie/nightfire/renderer";
import { renderSafeMarkdownPreview } from "@inflatable-cookie/nightfire/markdown";
```

The export map is the public surface: `.` (Svelte-free aggregate), `core`,
`types`, `utils`, `block-versions`, `validation`, the editor and validator registries,
`editor`, `editor-registrations`, `renderer`, `markdown`, `format`, `wasm`, `strategies`, `media-source`,
`styles.css` and `package.json`. There is no subpath for an internal seam or a
zero-caller module.

`core`, `validation`, `format`, `wasm` and the root `.` have no Svelte runtime
edge. Registry modules use Svelte only for type declarations. `strategies`
imports Svelte stores, so it is a browser-only subpath and is not part of `.`;
import it directly. Importing `renderer` does not load editors, registration
side effects, Poodle or WASM. Editor registration remains an explicit opt-in.

`main` is being rebuilt as [format 1.0](docs/knowledge/domain/content-format.md), and
can't be released until its last stage. The Rust crate and the `./format` and
`./wasm` TypeScript entry points implement 1.0 ([README](rust/nightfire/README.md));
`./renderer` reads 1.0. The editor still uses 0.7. Versioned wire fixtures
are under `fixtures/wire/`.

JSON Schema 2020-12 documents for the generic wire mechanics and every declared
core block payload ship under `schemas/`. Their stable mechanics identifiers are
`nightfire.value@1`, `nightfire.block@1`, `nightfire.registry@1`, and
`nightfire.strategy@1`. References stay relative so consumers can copy and
validate the tree offline.

The wire shape is:

```ts
interface NightfireValue {
  schema: string;
  blocks: Array<{
    id?: string;
    type: string;
    version: string;
    data: Record<string, unknown>;
  }>;
}
```

Saving validates versions, drops invalid blocks, and assigns missing `nf_`
UUIDv7-style block IDs. Unknown versions fail closed. Legacy v1 sibling
`block` envelopes are rejected rather than silently migrated, and so is a value
without a schema.

Media locators are `<block-id>#<json-pointer>`, with an RFC 6901 pointer
relative to the block's `data`. TypeScript rejects an empty pointer, a `#`
in the block id, an array index with a leading zero, and a malformed `~` escape;
resolution finds a block nested inside another block's data too.

The 0.7 editor previews parse Markdown with `marked` and sanitize the result
with `isomorphic-dompurify`.

## Rendering

Pass the reading form from Rust's `checked.read()` to the Svelte component.

```svelte
<script lang="ts">
  import { NightfireRenderer } from "@inflatable-cookie/nightfire/renderer";
</script>

<NightfireRenderer {reading} {renderers} />
```

The starter renderers are built in. Supply custom components by versioned type.
They use `Blocks` and `Inline` to render declared fields. The renderer works on
the server and in the browser with Svelte alone. See the
[rendering contract](docs/knowledge/contracts/format-interfaces.md#rendering)
for media, maths, link rules and missing renderers.

## Development

```sh
effigy tasks
effigy test --plan
effigy qa
```

## Project documentation

Start at [docs/README.md](docs/README.md). It routes to the package vision,
architecture, contracts, and plan. Dependency extraction
evidence lives in [PROVENANCE.md](PROVENANCE.md); contribution rules live in
[CONTRIBUTING.md](CONTRIBUTING.md).

## Dependencies

- `@inflatable-cookie/poodle-svelte` (optional peer): generic field, control,
  markdown, and rich-text **editor** components. Not a renderer dependency.
- `svelte` (peer): component runtime supplied by the consumer.
- `marked`: retained markdown parsing behavior.
- `isomorphic-dompurify`: sanitizer for legacy editor previews.
- `serde` and `serde_json`: Rust JSON values and refusal serialization.
- `serde_jcs`, `sha2`, `hex`, and `serde_stacker`: canonical JSON, digest
  bytes, and stack growth during admission in [nightfire-json](rust/nightfire-json/README.md).
- Rust Markdown runs through `pulldown-cmark` offset events and returns typed
  blocks. See [nightfire](rust/nightfire/README.md).

Test-only packages provide Bun types, TypeScript/Svelte checking, jsdom, and DOM
component assertions. The completed repository must contain no Underlay,
SvelteKit, Vite, bits-ui, lucide-svelte, zod, or smol-toml dependency in either
language tranche.

## License

MIT. See [LICENSE](LICENSE).
