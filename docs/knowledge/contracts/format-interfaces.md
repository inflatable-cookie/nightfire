# Format interfaces

How code declares, checks, reads, renders and edits
[content format 1.0](../domain/content-format.md). Status: approved design, not
yet built. Names in code samples are the contract. Private structure is not.

## Who does what

| Job | Where |
| --- | --- |
| Declare blocks, upgrades and product rules | Rust, in each product |
| Check before save, digest, walk, upgrade, make the reading form | Rust, on the server or in a desktop app |
| Check, tidy, preview and parse markdown while editing | The same Rust as WASM, in editors only |
| Render | Svelte, from the reading form, with no WASM and no markdown parser |
| Types, JSON Schema, declaration file | Generated from Rust |

The server's answer is final. The editor's check gives early messages.

## Declaring a block

```rust
use nightfire::{block, children, choice, plain, required, BlockType, FLOW};

pub fn tip() -> BlockType {
    block("acow.tip")
        .group(FLOW)
        .version(1, [required("text", plain().max(2_000))])
        .version(2, [
            required("tone", choice(["note", "warning"])),
            required("body", children(FLOW)),
        ])
        .upgrade(1, |mut tip| {
            let text = tip.take("text")?;
            tip.set("tone", "note");
            tip.set("body", [text]);
            Ok(tip)
        })
}
```

| Field kind | Holds |
| --- | --- |
| `plain`, `inline`, `markdown` | Text |
| `integer`, `flag`, `choice`, `set` | Values |
| `media(role)` | A media ID, with a role the host understands |
| `link` | An address |
| `reference(to)` | An ID in this document: a block type or a named part |
| `children(accepts)` | Blocks, with a minimum and maximum |
| `parts(fields)` | Parts, with their own fields and an ID rule |
| `variants` | One of several objects, by `kind` |
| `opaque(check)` | JSON another format owns, such as a workbook. It cannot hold Nightfire blocks |

**What a child field accepts.** Names, groups, or both. A type joins groups when
declared. Nightfire defines two: `FLOW`, ordinary content, and `INLINE`, allowed
in a sentence. Starter `body` fields accept `FLOW` and starter `text` fields
accept `INLINE`, so a product's block works inside a Nightfire list or paragraph
without changing either. A type may be in both.

**What a document allows.** A document may narrow the whole tree with a list of
names or groups and a lower depth limit. The Aikido Board's page body leaves out
images this way. Learner answers allow `paragraph`, `heading`, `list` and `table`
at depth 2, which also makes lists flat.

**Rules a declaration cannot say** are functions on a block type or document,
such as "every row covers the same width". They run after the declared checks.

## The catalogue

```rust
let catalogue = Catalogue::starter()
    .add(tip())
    .add(columns())
    .add(steps())
    .document(document("acow.lesson", 1, [required("body", children(FLOW))]))
    .build()?;

let checked = catalogue.check_bytes(stored)?;     // strict JSON, then every block
let digest = checked.digest("acow.lesson")?;      // stored form
let reading = checked.read()?;                    // for renderers
let editing = checked.current()?;                 // current versions, markdown as text
```

`check_field` does the same for one field in a host's own record. `tidy` puts
content in its one canonical form. Checked content carries its warnings.

A catalogue is a value, not a global. `build` refuses a repeated name, a product
name without a prefix, a missing upgrade step, an accept list naming nothing, a
reserved field name, parts nested over two deep, and a block that can only
contain itself.

**Checking follows the declaration directly.** Each block is checked against its
own fields, then its child fields are entered. Every object is closed and every
choice is picked by `type` or `kind`, so nothing has to be proved closed and no
work limit is needed. Cost grows with the document, not with the number of block
types. JSON Schema is an output, never the checker.

**Generated files.** One command writes, for a catalogue:

- TypeScript types for the stored and reading forms of each current block
- one JSON Schema per block, plus one combined schema for editor tools
- `catalogue.json`: the current declarations as data

A test fails when a committed copy is stale. Another runs every shared fixture
through both the Rust checker and the generated schemas and fails if they
disagree on anything a schema can express.

## The one walker

```rust
for visit in checked.walk() {
    if let Item::Media { id, role } = visit.item {
        usage.record(id, role, visit.locator());
    }
}
```

It visits blocks, media, links, references and text in document order, at every
depth, and enters markdown. Everything comes from declarations. Nothing is
guessed from a field's name or shape. It walks stored content, so pointers match
what is stored. Media usage, link checks and word counts all use it.

**Locator.** `<id>#<pointer>` from the nearest object that has an ID, or
`#<pointer>` from the root when none has. Media inside a markdown field gives
that field's pointer and its position among the field's media.

## WASM

The npm package ships one WASM file. It holds the starter blocks and loads a
product's `catalogue.json`, so a product builds no WASM of its own.

- Upgrades and product rules are Rust functions, so they are not in that file.
  The server sends editors the editing form, already upgraded, and runs product
  rules on save. Their causes carry pointers, which the editor shows in place.
- It is built when the package is packed and is not committed. Every consumer
  installs from npm today, so installing the npm package from Git ends with 1.0.
  The Rust crate stays tag-only.
- An editor host with a content security policy must allow `wasm-unsafe-eval`.
  Learner-facing sites load no WASM and need no change.

## Rendering

```svelte
<NightfireRenderer content={reading} {renderers} {media} {maths} />
```

```svelte
<script lang="ts">
  import { Blocks, type BlockProps } from "@inflatable-cookie/nightfire/renderer";
  let { block }: BlockProps<"acow.tip@2"> = $props();
</script>
<aside data-tone={block.tone}><Blocks of={block.body} /></aside>
```

- `<Blocks>` renders any child field and `<Inline>` any inline field. A custom
  renderer uses the same two components at every depth. The root passes the
  renderer set, media source and maths component down through Svelte context, so
  nothing is global and server requests cannot affect each other.
- A renderer is registered for a name and version. `assertRenderers(catalogue,
  renderers)` fails a product's tests when one is missing. At runtime a missing
  renderer leaves a visible `data-nightfire-missing` marker, reports through
  `onProblem`, and still renders the block's child fields in declared order.
- Today's renderer skips a block it doesn't know without saying so. That ends.
- Renderers build elements, never HTML strings, so there is no `{@html}`,
  `marked` or DOMPurify in the finished package. A boundary check keeps it so. The
  renderer checks link addresses again before writing them.
- A video frame is built from `provider` and `video_id`. Pasted embed HTML is
  gone.
- Maths is the product's component. It receives `tex` and `display`. Without
  one, the TeX shows as text.
- `media.resolve(id)` stays synchronous and gives the address, width, height and
  file facts. An unknown ID renders inert.
- A list without `loose`, and a cell holding one paragraph, render that text
  without a `<p>`. A header cell carries `scope`.
- Passing stored content instead of the reading form is a clear error.

[Styling](styling.md) still applies: no appearance, one
`data-nightfire-block="<name>"` hook per block.

## Editing

**What is wrong now.** The top level uses Poodle's `BlockEditor`, which excludes
nesting. `ItemListEditor` is a second, separate block list with its own buttons
and no slash menu. Focus is found by searching the page for attributes. There is
no undo outside a rich-text field. A block type missing from the picker's options
is retyped to the default and loses its data on the next edit.

**One list component.** `BlockList` edits any child field: the root's, a list
item's, a cell's, a product block's. It takes the field's declaration, so it
offers only what that field accepts and stops at its maximum and at depth 32.
Poodle supplies buttons, menus and inputs. Its `BlockEditor` is no longer used.

**One store.** The root editor holds the document. Each block and part gets an
in-memory key, never saved. Every change is a small operation on a key: set a
field, insert, remove, move, replace. That gives one undo history for the whole
document, stable focus, and no copying of a whole tree on each keystroke.

**Writing across paragraphs.** Neighbouring text blocks in one child field are
edited together in one Poodle rich-text surface. A block joins only if converting
it to Poodle's document and back gives identical JSON. Otherwise it is edited on
its own: a row of text boxes, with maths, superscripts and inline blocks as
movable chips. Nothing is lost while Poodle lacks those features. To fold them
into the writing surface, Poodle needs superscript and subscript marks and one
inline placeholder node that a host can draw. That is a request to Poodle, not a
condition for 1.0.

**Product blocks** get a form generated from their declaration. A product may
register its own editor and place `<ChildField>`, `<InlineField>` and the other
field components inside it.

**Markdown fields** use `MarkdownEditorSurface`, which stays exported because
Underlay uses it alone. Its preview is the WASM parser's blocks through
`<Blocks>`, which also replaces `renderSafeMarkdownPreview`.

**Changing a block's type** is offered only between text blocks, where the words
carry over. Anything else is a delete and an insert.

### Keyboard

Focus is either in a field or on a whole block. Exactly one block per editor is
in the tab order. Each child field is a labelled list, and a block's label gives
its name, position and depth.

| Keys | In a field | On a block |
| --- | --- | --- |
| Escape | Select the block | Select the parent block |
| Enter | New paragraph | Edit its first field |
| Up, Down | Move the cursor | Previous or next block at this level |
| Left, Right | Move the cursor | Parent block, first child block |
| Alt+Up, Alt+Down | Move the block | Move the block |
| Alt+Shift+Up, Alt+Shift+Down | — | Move out of its parent, or into the block beside it, where accepted |
| `/` on an empty line | Open the insert menu | Open the insert menu |
| Backspace | At the start, join the paragraph above | Delete the block |
| Ctrl or Cmd with D, C, X, V | Text | Duplicate, copy, cut, paste the block |
| Ctrl or Cmd with Z, Shift+Z | Undo, redo | Undo, redo |

- After a delete, focus goes to the next block, then the previous, then the
  parent. A move keeps focus on the moved block and is announced.
- Every action also has a button. Dragging is an extra, never the only way.
- In a table, Tab moves between cells as today. Escape leaves the table.
- Pasting gives copied blocks new IDs and updates references inside the copy. A
  block the field doesn't accept is refused with a message and stays on the
  clipboard.

### Blocks the editor cannot edit

| Case | What the editor does |
| --- | --- |
| Known to the catalogue, no custom editor | Shows the generated form |
| `opaque` field, no product editor | Shows a read-only summary, keeps the value |
| Unknown type or newer version | Shows a card with its name. The block is kept exactly, and can be moved, copied or deleted but not edited or retyped. Saving is refused, naming the block, until it goes or the server learns it |

The host opens such a document with `catalogue.open(stored)`, which returns the
editing form and the causes instead of a refusal. Only an editor may use it.

**Saving.** The editor shows causes and warnings beside the block they point to.
An unfinished block, such as an image without media, stays in the editor and is
refused on save, never dropped. Unsaved drafts are the host's own record.

## What moves from Praxis

| `praxis-core` | Goes | Why |
| --- | --- | --- |
| `json`, `canonical`, `number`, `text`, and the general half of `refusal` | New crate `nightfire-json` | Nightfire needs them, and there should be one copy |
| `schema/` | Stays | Nightfire checks from declarations, so it would not use it. Praxis records do |
| `reader`, `path` | Stay | They admit Praxis records and repository paths |
| `id`, `pins`, `calendar`, `time`, `timezone`, `structure` | Stay | Praxis's own |
| `praxis-blocks` | Deleted by Praxis | Its grammar is Nightfire's now |

About 1,650 lines move. Two links are cut first: `text` calls ID patterns in
`id`, and `canonical` borrows one hex helper from it. The `CoreCode` list stays
in `praxis-core` and absorbs Nightfire's JSON codes with the same strings.
`praxis-core` re-exports the moved modules, so other Praxis crates keep their
imports.

**This does not make Nightfire a framework.** Everything that moves is a pure
function over JSON that Nightfire itself calls. No storage, HTTP, records,
authorisation, clock or product rule comes with it.

**Proving digests unchanged**

1. The `json-admission`, `canonical-digest`, `whitespace` and
   `refusal-and-diff` vectors are copied byte for byte and pass in
   `nightfire-json`. Vectors for functions that stay remain in Praxis.
2. `serde_jcs`, `sha2` and `serde_json` keep the versions Praxis locks.
3. In Praxis, on the re-export, every existing vector passes and every generator
   reruns with no change to a committed fixture, receipt or digest.
4. One comparison run hashes every JSON document in the content repository, and
   all 13,440 converted questions, with the old and new code. Any difference
   stops the release.

Steps 1 and 2 belong to the Rust core. Steps 3 and 4 run in Praxis against the
release candidate, before `1.0.0`.

## Build stages

Nucleus holds the tasks. This is the order the code needs and what each stage
removes. `main` cannot be released from stage 1 until stage 5, so `0.7.x` fixes
come from a branch cut at `v0.7.8`.

| Stage | Adds | Deletes |
| --- | --- | --- |
| 1a. Rust JSON | `nightfire-json`, with vectors and digest proof | `hash.rs` and `blake3` |
| 1b. Rust core | Declarations, catalogue, checking, tidy, upgrades, walker, starter blocks, limits, fixtures v2 | `block`, `value`, `registry`, `strategy`, `validation` and `media_locator` in Rust, about 1,050 lines, and their tests |
| 1c. Markdown | The dialect, its conformance set, the reading form | Nothing |
| 2. TypeScript core | WASM crate and loader, generator, generated types and schemas | Hand-written `schemas/`, `check-schemas`, the npm Git-install proof |
| 3. Renderer | `NightfireRenderer`, `Blocks`, `Inline`, starter renderers | All 0.x renderers, `rich-text/` rendering and its inline-node registry, `render-embed`, the render registry |
| 4. Editor | Store, `BlockList`, writing surface, field components, starter editors | All 0.x editors, `safe-markdown`, `html.ts`, `marked` and `isomorphic-dompurify` (their table and markdown previews use them until now), `strategies`, the editor and validator registries, `block-versions`, `media-locator`, `utils`, `types` and the other 0.x core modules; fixtures v1 |
| 5. Release candidate | `nightfire-convert` ([mapping](../domain/format-mapping.md)), prerelease publishing under a `next` tag, consumer guide | On `1.0.0`: `nightfire-convert` |

- Each stage is one reviewable pull request with its own tests, and updates the
  knowledge files it makes untrue.
- 1b must prove: 160 nesting block types check in time proportional to the
  document; a 32-deep document passes and 33 is refused; every refusal code has a
  fixture; an old upgrade that produces old children still works.
- 1c must prove: a corpus comparison against today's `marked`, listing every
  difference; random input never panics.
- 3 must prove: server output needs no WASM, and a custom block renders inside a
  list inside a table cell.
- 4 must prove: every key in the table at depth 1 and depth 5, undo across
  blocks, and an unknown block surviving open, move and undo unchanged.
- `1.0.0` waits until every consumer has converted its content with the
  candidate.
