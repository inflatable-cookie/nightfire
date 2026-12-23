# Nightfire

Nightfire is the standalone generic block-content system for Rust and
TypeScript/Svelte. Products declare blocks, which can hold other blocks at any
depth. Nightfire checks, upgrades, renders and edits them. Product blocks and
application integrations stay in consumers.

The repository keeps the TypeScript/Svelte implementation under `ts/`, the
Rust crates `nightfire` and `nightfire-json` under `rust/`, and shared wire
fixtures at the root.
`0.1.0` is published on npm and tagged `v0.1.0`.

## Install

See the [1.0 candidate guide](docs/consumer-guide.md) for conversion and
integration.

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
not install Poodle.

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
  <NightfireEditor {catalogue} {value} />
</div>
```

Without Poodle theme CSS, Nightfire uses its built-in defaults. To customise
the editor, set any of the 18 public `--nightfire-*` override properties on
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

Each job has one entry point:

| Import | For |
| --- | --- |
| `@inflatable-cookie/nightfire/renderer` | Showing content. Svelte alone |
| `@inflatable-cookie/nightfire/editor` | Editing content. Needs Poodle and the WASM file |
| `@inflatable-cookie/nightfire/markdown` | A markdown text box with a preview |
| `@inflatable-cookie/nightfire/wasm` | The checker, for editors |
| `@inflatable-cookie/nightfire/format` | Generated types and the starter `catalogue.json` |
| `@inflatable-cookie/nightfire/styles.css` | Editor defaults, loaded for you |

Importing `renderer` loads no editor, Poodle or WASM.

`main` is being rebuilt as [format 1.0](docs/knowledge/domain/content-format.md), and
can't be released until its last stage. It no longer reads 0.x content. The
[Rust crate](rust/nightfire/README.md) declares and checks blocks. Versioned wire
fixtures are under `fixtures/wire/`.

## Editing

Load the product's `catalogue.json` once, and give the editor what Rust's
`catalogue.open(stored)` returned.

```svelte
<script lang="ts">
  import { NightfireEditor } from "@inflatable-cookie/nightfire/editor";
  import type { NightfireCatalogue } from "@inflatable-cookie/nightfire/wasm";

  let { catalogue, value, save }: {
    catalogue: NightfireCatalogue;
    value: unknown;
    save: (content: unknown) => void;
  } = $props();
  let editor: NightfireEditor;
</script>

<NightfireEditor {catalogue} {value} bind:this={editor} />
<button onclick={() => save(editor.content())}>Save</button>
```

```ts
import { loadNightfireWasm } from "@inflatable-cookie/nightfire/wasm";
import declarations from "./catalogue.json";

const catalogue = (await loadNightfireWasm()).loadCatalogue(declarations);
```

The server's check is final. Pass what it refused back as `causes`, and the editor
shows each one beside its block. See the
[editing contract](docs/knowledge/contracts/format-interfaces.md#editing) for media,
custom editors, labels and the keyboard.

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

- `@inflatable-cookie/poodle-svelte` (optional peer): generic control
  and rich-text **editor** components. Not a renderer dependency.
- `svelte` (peer): component runtime supplied by the consumer.
- The npm package has no runtime dependencies of its own.
- `serde` and `serde_json`: Rust JSON values and refusal serialization.
- `serde_jcs`, `sha2`, `hex`, and `serde_stacker`: canonical JSON, digest
  bytes, and stack growth during admission in [nightfire-json](rust/nightfire-json/README.md).
- Rust Markdown runs through `pulldown-cmark` offset events and returns typed
  blocks. See [nightfire](rust/nightfire/README.md).

Test-only packages provide Bun types, TypeScript/Svelte checking, jsdom, DOM
component assertions, and Playwright for the browser proof. The completed
repository must contain no Underlay, SvelteKit, Vite, bits-ui, lucide-svelte, zod,
or smol-toml dependency in either language tranche.

## License

MIT. See [LICENSE](LICENSE).
