# Adopt Nightfire 1.0

Pin the same candidate for Rust and npm. The planner publishes npm candidates
under `next`. Use the exact version for repeatable conversion runs, and pin
Rust to the same Git tag. The runtime reads format 1.0.

```sh
bun add --exact @inflatable-cookie/nightfire@1.0.0-rc.2
```

```toml
[dependencies]
nightfire = { git = "https://github.com/inflatable-cookie/nightfire.git", tag = "v1.0.0-rc.2" }
```

## Declare the destination

Declare your own documents, fields and custom blocks in Rust. Add the starter
blocks with `Catalogue::starter()`, then build and export `catalogue.json`,
TypeScript types and schemas from that catalogue. The host chooses where to
store whole documents and where to store fields inside its records. See the
[format interfaces](knowledge/contracts/format-interfaces.md) for declarations,
generated files, checking and upgrades.

Export the catalogue used by the destination server. The exported description
contains the field rules. Revalidate with the native catalogue to run custom
Rust checks and ID predicates before any write.

For a narrow field that accepts `markdown@1`, also allow the blocks that its
Markdown produces. For example, allow `paragraph@1` if the source has plain
paragraphs. The catalogue checks the expanded blocks against the destination.

## Convert in a candidate checkout

Check out the matching Nightfire tag, run `effigy bootstrap:deps`, and keep
the source files and their reports until conversion is accepted. Across a
large corpus, give each stored envelope its own input file and run batches
against the same declarations and mapping rules.

Before the tag exists, agree on one published Nightfire commit and use its
full SHA. From a Nightfire checkout, run:

```sh
git fetch origin
git switch --detach "$NIGHTFIRE_COMMIT"
effigy bootstrap:deps
```

Set `NIGHTFIRE_COMMIT` to that SHA. Use the same SHA as the Rust Git
dependency's `rev` when exporting the destination catalogue.

Write a rules module. A destination is a `{ schema }` for a document, or
`{ field, shape: "blocks" }` or `{ field, shape: "markdown" }` for a named
host field. Use separate runs for sources that typeset maths and sources that
display the delimiters as text.

```ts
export default {
  schemas: {
    "demo:pages/body": { schema: "demo.page@1" },
    "demo:pages/summary": { field: "demo.summary", shape: "markdown" }
  },
  maths: "literal"
};
```

```sh
effigy build:wasm
effigy nightfire-convert -- catalogue.json rules.ts page.json summary.json > report.jsonl
```

The converter writes one JSON line per input. A line has `output` if every
change is exact or accepted and the destination check passes. Other lines
include `review` with a code, JSON Pointer, reason and suggested fix. Source
mapping pointers refer to the input. Destination refusal pointers refer to the
new form. `warnings` include TeX positions. `dropped` counts obsolete settings
and waived tracking parameters per input. Exit status 1 means at least one
input needs review. Exit status 2 reports incorrect arguments. Exit status 3
reports a rules module that could not be loaded or has an invalid declaration.
The converter leaves input files alone.

### Markdown files with frontmatter

Save the frontmatter for the host to map. Replace every frontmatter line,
including both delimiter lines, with its original line ending before wrapping
the Markdown body in a 0.x envelope. Keeping those blank lines makes the
converter's Markdown line numbers match the original file. For example, a
Bun script for files delimited by `---` can write an envelope to standard output:

```ts
const file = process.argv[2];
if (!file) throw new Error("Supply a Markdown file.");
const source = await Bun.file(file).text();
const frontmatter = /^---\r?\n[\s\S]*?^---(?:\r?\n|$)/m.exec(source);
if (frontmatter?.index !== 0) throw new Error("Expected frontmatter at the start.");
const text = frontmatter[0].replace(/[^\r\n]/g, "") + source.slice(frontmatter[0].length);
console.log(JSON.stringify({
  schema: "demo:pages/summary",
  blocks: [{ type: "markdown", version: "initial", data: { text } }]
}));
```

Redirect the script's output to `summary.json` and pass it to the converter.

### Host mappings

The [mapping](knowledge/domain/format-mapping.md) covers the starter vocabulary.
The rules module can supply these host mappings:

- `block(oldBlock, { schema, pointer, blocks })` returns a list of replacement
  blocks, or `undefined` to use the starter mapping. Use `blocks` to convert
  nested arrays, with their source pointers. Map non-initial versions and move
  payload fields named `id` or `type` to declared names.
- `inlineNode(oldNode, { schema, pointer })` returns a declared inline piece.
- `keepId(id, { schema, pointer })` retains IDs with references. By default
  legacy-generated `nf_` IDs are discarded and other IDs are retained.
- `media(address, { schema, pointer })` resolves an image or file to your media
  ID. The converter understands `media://ID` and rewrites qualifying Markdown
  destinations as `media:ID`.
- `links(address, { schema, pointer })` describes the destination renderer's
  target and rel for rich-text links.
- `validate(output, destination)` can invoke additional host checks and return
  located issues with suggestions.

For review, fix the source or its mapping and rerun. An operator can approve
specific suggested changes for a run, such as omitting empty rich-text
paragraphs, with `accept: { by: "Casey", codes: ["rich_empty"] }`. Each
report records the approver and counts. Unknown content and destination
refusals still need a mapping or a source fix.

Validate every converted record with the server's catalogue. Rebuild media usage
from `Checked::walk`. Legacy media locators describe old positions and are
discarded by the host at cutover. Check links, IDs and media against your system,
then switch readers, writers and stored content together. Remove the migration
code after cutover.

## Switch the integrations

- Replace legacy strategy and registry setup with Rust catalogue declarations.
  Run the same server checks when reading and saving.
- Render the reading form from `Checked::read` with `./renderer`. Provide
  media, link and maths rules on the component and register custom renderers
  by versioned type. Server rendering needs Svelte alone.
- Load `./wasm` and the generated catalogue in the editor. Open the server's
  current form through `./editor`. Provide custom editors where needed and send
  edits back to the server's checker before saving.
- Use `./format` for stored and reading types and `./styles.css` for the
  component styles. Remove legacy rich-text rendering, HTML previews and
  global registrations from the integration. The generated schemas check shape.
  The catalogue also checks versions, IDs, references and field rules.
