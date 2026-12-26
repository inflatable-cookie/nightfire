# Format interfaces

How code declares, checks, reads, renders and edits
[content format 1.0](../domain/content-format.md). Stages 1a through 2 provide the Rust
crates, WASM crate and loader, generator, and generated starter types and schemas. Stage 3 provides the
1.0 renderer and stage 4 the editor.

Stage 3 clarification: each variant carries its own reading descriptors so
its field order survives. A table has one leading header group at most, and a
rowspan stays inside its row group. These changes affect reading and HTML only.

Stage 4 clarifications, each explained where it applies below:

- Enter and Backspace in a list work on items, not only paragraphs.
- Alt+Up and Alt+Down on the only block in a list item move the item.
- Pasting renames an ID only where the document already uses it.
- A field that holds one empty paragraph and nothing else is saved as `[]`.
- `open` still refuses content past the size, depth or block limits.
- In WASM, `open` keeps an older block as stored. Only a server upgrades.
- "Kept exactly", for a block the editor can't read, means the same content and
  digest. Its keys come back in the checker's order, not the stored one.
- The editor's own check waits for a pause in typing.
- The markdown field has its own text box. Poodle's needs `marked`, which this
  stage removes.

Stage 1a clarification: the copied refusal vector file includes eight reader
cases. Praxis keeps running those cases because the readers stay there. Its
schema-specific pattern dispatch stays there too.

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
    block("demo.tip")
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
| `plain`, `inline`, `markdown` | Text. An `inline` minimum counts pieces, and a plain string is one |
| `code`, `tex` | Text kept exactly, newlines included |
| `integer`, `flag`, `choice`, `set` | Values |
| `media(role)` | A media ID, with a role the host understands |
| `link` | An address |
| `reference(to)` | An ID in this document: `to_block("demo.tip")` or `to_part("table", "rows.cells")` |
| `children(accepts)` | Blocks, with a minimum (1 by default) and maximum |
| `parts(fields)` | Parts, with their own fields, an ID rule and the same minimum. `.short("body")` offers the [short form](../domain/content-format.md#grammar) |
| `variants` | One of several objects, by `kind` |
| `opaque(check)` | JSON another format owns, such as a workbook. It cannot hold Nightfire blocks |

**What a child field accepts.** Names, groups, or both. A type joins groups when
declared. Nightfire defines two: `FLOW`, ordinary content, and `INLINE`, allowed
in a sentence. Starter `body` fields accept `FLOW` and starter `text` fields
accept `INLINE`, so a product's block works inside a Nightfire list or paragraph
without changing either. A type may be in both. `children(FLOW).or("demo.tip")` takes
more than one. A product's own group needs its prefix.

**What a document allows.** A document may narrow the whole tree with a list of
names or groups and a lower depth limit. A product's page body can leave out
`image`, `video` and `download` this way when it has no media library yet. A
product's answer documents can allow `paragraph`, `heading`, `list` and `table`
at depth 2, which also makes lists flat.

**Rules a declaration cannot say** are functions on a block type or document,
such as "every row covers the same width". Each belongs to one version and runs
after that version's declared checks pass. It sees the object as written, so it must
expect a short part as a string.

## The catalogue

```rust
let catalogue = Catalogue::starter()
    .add(tip())
    .add(columns())
    .add(steps())
    .document(document("demo.lesson").version(1, [required("body", children(FLOW))]))
    .build()?;

let checked = catalogue.check_bytes(stored)?;     // strict JSON, every block, every upgrade
let digest = checked.digest("demo.lesson")?;      // stored form
let reading = checked.read();                     // for renderers
let editing = checked.current();                  // current versions, markdown as text
let key = checked.cache_key(BUILD_ID)?;            // for caching `reading`
```

A document takes `.version`, `.upgrade` and `.rule` as a block does, plus `.allow` and
`.max_depth` to narrow its whole tree.

`check_field(&field, stored)` does the same for one field in a host's own record.
The host declares it with `field(children(FLOW))` and proves it once with
`catalogue.field(…)`. `tidy` and `tidy_field` put content in its one canonical form.
Checked content carries its warnings.

A catalogue is a value, not a global. `build` refuses a repeated name, a product
name without a prefix, a gap in the versions, a version past the largest, a
name too long for its versions, a missing upgrade step, an accept list or reference
naming nothing, a reserved field name, parts nested over two deep, a block that can
only contain itself, a minimum of 0 on an optional field, a default on a required
one, a required flag, a raised limit, a short form that can never apply, and one
field name holding different kinds of thing in two variants.

**Upgrade order** is in
[content format](../domain/content-format.md#versions-and-upgrades). `check_bytes`
runs all of it and parses markdown, so content that passes the check before a save
can always be read by the same catalogue.

**Sealed children.** Blocks reach an upgrade step as a `Child` type that can't be
opened or cloned. Nightfire gives each one a hidden mark before the step runs.
Afterwards every mark must appear exactly once in the result, at any depth, so a
step may wrap a child in a new block. Blocks the step makes carry no mark and
can't stand in for a missing one, even with the same type and content.

**Cache key.** `cache_key(build_id)` is the only key for a cached reading form. It
is a SHA-256 over:

- the stored content
- what it was read as: a document, or the full declaration of the field passed to
  `check_field`
- Nightfire's version and every declaration in the catalogue
- an ID for the app's build

The same string stored in a plain field and a markdown field therefore gets two
keys. Upgrade functions can't be hashed, so the build ID covers them: each
deployment starts a fresh cache. An app with no build ID doesn't cache. Making a
reading form is cheap, so losing the cache costs little.

**Checking follows the declaration directly.** Each block is checked against its
own fields, then its child fields are entered. Every object is closed and every
choice is picked by `type` or `kind`, so nothing has to be proved closed and no
work limit is needed. Cost grows with the document, not with the number of block
types. JSON Schema is an output, never the checker.

**Generated files.** One command writes, for a catalogue:

- TypeScript types for the stored and reading forms of each current block
- one JSON Schema per block, plus one combined schema for editor tools
- `catalogue.json`: the current declarations as data

A short part is `string | { … }` in the types. In a schema it is a `oneOf`: a
non-empty string, or the object, but not one holding only that field with one plain
string. `catalogue.json` names the field.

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
depth, and enters markdown. A file that text links to is media with the role `link`.
A short part gives one paragraph, at the part's own pointer. Everything comes from
declarations. Nothing is guessed from a field's name or shape. It walks stored content, so pointers match
what is stored. Media usage, link checks and word counts all use it.

**Locator.** `<id>#<pointer>` from the nearest object that has an ID, or
`#<pointer>` from the root when none has. Media inside a markdown field gives
that field's pointer and its zero-based position among the field's media, appended
as `#0`, `#1` and so on. A block with an ID is `<id>#`.

## WASM

The npm package ships one WASM file. It holds the starter blocks and loads a
product's `catalogue.json`, so a product builds no WASM of its own.

- Upgrades and product rules are Rust functions, so they are not in that file.
  The server sends editors the editing form, already upgraded, and runs product
  rules on save. Their causes carry pointers, which the editor shows in place.
- It is built when the package is packed and is not committed. Every consumer
  installs from npm today, so installing the npm package from Git ends with 1.0.
  The Rust crates stay tag-only.
- An editor host with a content security policy must allow `wasm-unsafe-eval`.
  Learner-facing sites load no WASM and need no change.

## Rendering

```svelte
<NightfireRenderer {reading} {renderers} {media} {maths} {links} />
```

```svelte
<script lang="ts">
  import { Blocks, type BlockProps } from "@inflatable-cookie/nightfire/renderer";
  let { block, attributes }: BlockProps<"demo.tip@2"> = $props();
</script>
<aside {...attributes} data-tone={block.tone}><Blocks of={block.body} /></aside>
```

- A short part stays a string in the reading form. It is that part's paragraph, and
  `<Blocks>` takes it in place of the child field.
- `<Blocks>` renders any child field and `<Inline>` any inline field. A custom
  renderer uses the same two components at every depth. The root passes the
  renderer set, media source and maths component down through Svelte context, so
  nothing is global and server requests cannot affect each other.
- Pass custom components by their full `type`, such as `"demo.tip@2"`. Starter
  components are built in. `assertRenderers(catalogue, renderers)` checks the
  current version of each block in the generated catalogue JSON. Augment
  `CustomReadBlocks` on `./renderer` with custom types to use `BlockProps<Type>`.
  Spread `attributes` onto the component's root to carry its block hook and ID. At runtime a missing
  renderer leaves a visible `data-nightfire-missing` marker, reports through
  `onProblem`, and still renders the block's child and inline fields in declared
  order.
- The reading form carries what that needs, so the renderer takes no catalogue.
  `fields` has one entry for the root and one for each block type present, listing
  only the fields that hold blocks or inline text, in declared order and including
  those inside parts and variants:

  ```json
  { "read": "nightfire.read@1",
    "fields": {
      "demo.lesson@1": [["body", "blocks"]],
      "demo.columns@1": [["stem", "blocks"], ["columns", [["title", "inline"], ["body", "blocks"]]]] },
    "content": { "schema": "demo.lesson@1", "body": [
      { "type": "demo.columns@1", "stem": ["Pick one."], "columns": [{ "title": "Left", "body": ["Plain"] }] }] } }
  ```

  For a single field read with `check_field`, `content` is that field's value and
  `fields` has `"root"` in place of the schema. Its descriptor is `"blocks"`
  for children or parsed markdown, `"inline"` for inline text, or the nested
  field list for parts. A variant descriptor is
  `{ "variants": { "choice": [["title", "inline"]] } }`. The selected `kind`
  determines the field list and its order. A scalar has an empty field list.
- Today's renderer skips a block it doesn't know without saying so. That ends.
- Renderers build elements, never HTML strings, so there is no `{@html}`,
  `marked` or DOMPurify in the finished package. A boundary check keeps it so. The
  renderer checks link addresses again before writing them.
- A video frame is built from the block's own fields. Pasted embed HTML is gone.
- `links` is the product's rule for a link's `target` and `rel`. Without one, links
  open in the same page.
- Maths is the product's component. It receives `tex` and `display`. Without
  one, the TeX shows as text.
- `media.resolve(id)` stays synchronous and gives the address, width, height and
  file facts. An unknown ID renders inert.
- Leading rows whose cells are all headers form a `<thead>`. Include rows fully
  covered by spans from those headers. If a header spans into a body row, keep
  all rows together in `<tbody>` so the span remains valid. Later header cells
  keep their `<th>` and `scope` within the body.
- A list without `loose`, and a cell holding one paragraph, render that text
  without a `<p>`. A header cell carries `scope`.
- Passing stored content instead of the reading form is a clear error.

[Styling](styling.md) still applies: no appearance, one
`data-nightfire-block="<name>"` hook per block.

## Editing

```svelte
<NightfireEditor {catalogue} {value} {media} onChange={() => (dirty = true)} bind:this={editor} />
```

| Prop | Is |
| --- | --- |
| `catalogue` | The product's `catalogue.json`, loaded through `./wasm`. It can't change later |
| `value` | The editing form. A new one replaces the document and its history |
| `field` | What `value` is, if it isn't a document: a declared field's name, or a declaration |
| `media` | The renderer's `resolve`, and `pick({ role })`, which opens the host's library |
| `maths`, `links` | As for the renderer |
| `editors` | A product's own editors, by full type such as `"acme.tip@2"` |
| `labels` | Names for blocks (`acme.tip`) and fields (`acme.tip.tone`) |
| `causes` | What the server refused, shown until the next change |
| `label` | The editor's name for a screen reader |
| `onChange` | Called after each change, with nothing |

The host reads the document when it wants it, so typing never copies the whole
tree. `content()` gives it in canonical form, finished or not. `check()` says
whether it could be saved. `undo()`, `redo()` and `focus()` do as they say.

**One list component.** `BlockList` edits any child field: the root's, a list
item's, a cell's, a product block's. It takes the field's declaration, so it
offers only what that field accepts and stops at its maximum and at the
document's depth limit.
Poodle supplies buttons, menus and inputs. Its `BlockEditor` is no longer used.

**One store.** The root editor holds the document. Each block and part gets an
in-memory key, never saved. Every change is a small operation on a key: set a
field, insert, remove, move, replace. That gives one undo history for the whole
document, stable focus, and no copying of a whole tree on each keystroke. Typing in one place is
one undo step until a pause or a change elsewhere. A letter typed into an empty field
belongs to the same step as the words after it.

**Checking while editing** reopens the whole document, so its cost grows with it: about
4 ms at 300 blocks and 100 ms at the 20,000 limit. It runs once changes stop for 250 ms,
or for eight times what the last check took if that is longer. `check()` runs at once.

**Writing across paragraphs.** Neighbouring text blocks in one child field are
edited together in one Poodle rich-text surface. A block joins only if converting
it to Poodle's document and back gives identical JSON. Otherwise it is edited on
its own: a row of text boxes, with maths, superscripts and inline blocks as
movable chips. Nothing is lost while Poodle lacks those features. To fold them
into the writing surface, Poodle needs superscript and subscript marks and one
inline placeholder node that a host can draw. That is a request to Poodle, not a
condition for 1.0. **More styles** opens the text boxes for a sentence that
doesn't need them yet. A paragraph with an ID is also edited on its own.

**An empty field** shows an empty line to write on. If a field holds one empty
paragraph and nothing else, it is saved as `[]`.

**Product blocks** get a form generated from their declaration. A product may
register its own editor and place `<ChildField>`, `<InlineField>`, `<Field>` and `<Fields>`
inside it. It is given `block`, and changes it through `getEditor()`, the store.
An opaque field is read as raw JSON with `block.opaque(name)` and written with
`store.setOpaque(block, name, json)`, or wrapped in the exported `Opaque`.

**Markdown fields** use `MarkdownEditorSurface`, which stays exported because
a host may use it alone. Its preview is the WASM parser's blocks through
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
| Enter | New paragraph, or the next list item | Edit its first field |
| Up, Down | Move the cursor | Previous or next block at this level |
| Left, Right | Move the cursor | Parent block, first child block |
| Alt+Up, Alt+Down | Move the block | Move the block |
| Alt+Shift+Up, Alt+Shift+Down | — | Move out of its parent, or into the block beside it, where accepted |
| `/` on an empty line | Open the insert menu | Open the insert menu |
| Backspace | At the start, join the text above | Delete the block |
| Ctrl or Cmd with D, C, X, V | Text | Duplicate, copy, cut, paste the block |
| Ctrl or Cmd with Z, Shift+Z | Undo, redo | Undo, redo |

- In a list item that holds one paragraph, Enter starts the next item. In an empty
  last item it leaves the list. Backspace at the start joins the item above, and
  takes the first item out of the list.
- If a block is alone in its list item, Alt+Up and Alt+Down move the item. The
  block itself has nowhere to go.
- At the top level, Escape on a block is left to the host.
- While an input method is composing, every key belongs to it, including the Enter that
  chooses a word. WebKit sends that Enter after the composition has ended, with key code
  229 and the time it was pressed, which is before the end. Only that key is stopped.
- Every other key with code 229 reaches the text. An Android on-screen keyboard sends all
  its keys that way, with no name, so there Enter and Backspace are known by the edit
  they ask for (`beforeinput`).
- After a delete, focus goes to the next block, then the previous, then the
  parent. A move keeps focus on the moved block and is announced.
- Every action also has a button. There is no dragging. It would be an extra, never
  the only way.
- In a table, Tab moves between cells, and adds a row after the last. Escape
  leaves the table.
- Rich text from another app keeps headings, lists, quotes, rules, code blocks,
  tables, and supported inline marks and links. Lists keep nesting and an ordered
  start number, including Word list paragraphs. Tables keep header cells and spans.
  Where the field excludes a block, its words stay in reading order. A single
  pasted paragraph inside a sentence stays inline. Empty paragraphs and trailing
  breaks are dropped. A no-break space between words stays.
- Plain-text paste is literal, including Markdown punctuation, so copied words
  keep their meaning. Nonblank lines become paragraphs where the field has room.
  Tabs become spaces. A single inline field joins lines with spaces.
- The editor reads clipboard HTML in an inert template and constructs content
  from recognised elements. It retains no CSS, scripts or embedded resources.
  Images, files and unsupported content are left out and announced. A paste above
  256 Ki UTF-16 code units, 4,096 HTML nodes, 32 HTML levels or 8,192 table slots
  is refused with a message to copy a smaller section. Field limits still apply.
  One undo restores the whole paste. Focus follows the inserted content.
- A block pasted from Nightfire keeps its IDs unless the document already uses
  them, so cut and paste changes nothing. A copy gets new ones, and references and links inside it
  follow. A block kept as stored keeps its IDs. A
  block the field doesn't accept is refused with a message and stays on the
  clipboard.

### Names and announcements

Every block, control, list, table and menu has a role and a name of its own: "Move maths
left", not "Move left". A list drawn without markers says `role="list"`, because WebKit
drops the role with the markers. Moves, copies, refusals, an insert menu with nothing to
offer and the number of problems are announced from live regions that are always on the
page. [The browser proof](working-rules.md#the-browser-proof) asks the engines' own
accessibility trees. No screen reader has been used on the editor yet.

### Blocks the editor cannot edit

| Case | What the editor does |
| --- | --- |
| Known to the catalogue, no custom editor | Shows the generated form |
| `opaque` field, no product editor | Shows a read-only summary, keeps the value |
| Unknown type or newer version | Shows a card with its name. The block is [kept exactly](#kept-exactly), and can be moved, copied or deleted but not edited or retyped. Saving is refused, naming the block, until it goes or the server learns it |

<a id="kept-exactly"></a>**Kept exactly** means the same content, so the same digest. It
does not mean the same bytes: a block's keys come back in the checker's canonical order,
with its whitespace gone. Compare digests, not strings.

The host opens such a document with `catalogue.open(stored)`, or
`open_field(&field, stored)` for one field:

```rust
let opened = catalogue.open(stored)?;
let editing = opened.current();     // for the editor
let causes = opened.refusal();      // what stops a save, if anything
```

It gives the editing form and the causes instead of a refusal. A block that fails
its check stays sealed as stored, and the blocks around it still upgrade.
If a step fails, its block goes back to what was stored. Only an editor may use it.

Two things are still refused: bytes that aren't strict JSON, and content past the
size, depth or block limits. In WASM, `openDocument` and `openField` do the same
without upgrades, so an older block shows as one the editor can't read. Send
editors the server's form.

**Saving.** The editor shows causes and warnings beside the block they point to.
An unfinished block, such as an image without media, stays in the editor and is
refused on save, never dropped. If the root's own fields don't fit their
declaration there is nothing to edit, and the editor shows the causes. Unsaved drafts are the host's own record.

## What moves from Praxis

| `praxis-core` | Goes | Why |
| --- | --- | --- |
| `json`, `canonical`, `number`, `text` scalar and whitespace helpers, and the general half of `refusal` | New crate `nightfire-json` | Nightfire needs them, and there should be one copy |
| `schema/` and the schema pattern dispatcher in `text` | Stay | Nightfire checks from declarations, so it would not use it. Praxis records do |
| `reader`, `path` | Stay | They admit Praxis records and repository paths |
| `id`, `pins`, `calendar`, `time`, `timezone`, `structure` | Stay | Praxis's own |
| `praxis-blocks` | Deleted by Praxis | Its grammar is Nightfire's now |

`nightfire-json` owns the generic refusal types and `JsonCode`. The latter
keeps the existing wire strings for the JSON, canonicalization, digest and
overflow codes. `JsonErrorKind::InvalidEscape` is new. It shares the wire code of
`SyntaxInvalid`, so no vector changes, and `nightfire` turns it into the message
about doubling backslashes. Praxis keeps `CoreCode`, adds a conversion from `JsonCode`,
and re-exports the shared helpers when it adopts the crate.

**This does not make Nightfire a framework.** Everything that moves is a pure
function over JSON that Nightfire itself calls. No storage, HTTP, records,
authorisation, clock or product rule comes with it.

**Proving digests unchanged**

1. The `json-admission`, `canonical-digest`, `whitespace` and
   `refusal-and-diff` files are copied byte for byte. `nightfire-json` runs
   every case for the moved code. Praxis runs the reader cases in
   `refusal-and-diff` and its other vector files.
2. `serde_jcs` 0.2.0, `sha2` 0.11.3 and `serde_json` 1.0.157 match the
   Praxis lock at the [extraction commit](../../../PROVENANCE.md#shared-json-source).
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

Each stage is one pull request that can pass every check in `effigy qa` by itself.
It deletes or ports every test and gate that touches what it removes, in the same
pull request, and updates the knowledge files it makes untrue.

| Stage | Adds | Deletes |
| --- | --- | --- |
| 1a. Rust JSON | `nightfire-json`, with vectors and digest proof | `hash.rs` and `blake3` |
| 1b. Rust core | Declarations, catalogue, checking, tidy, upgrades, walker, starter blocks except `markdown`, limits, fixtures v2 | `block`, `value`, `registry`, `strategy`, `validation` and `media_locator` in Rust, about 1,050 lines, and their tests |
| 1c. Markdown | The dialect and its conformance set, the `markdown` field and block, walking into markdown, the reading form | Nothing |
| 2. TypeScript core | WASM crate and loader, generator, generated types and schemas | The npm Git-install proof |
| 3. Renderer | `NightfireRenderer`, `Blocks`, `Inline`, starter renderers | All 0.x renderers, `rich-text/` rendering and its inline-node registry, `render-embed`, the render registry |
| 4. Editor | Store, `BlockList`, writing surface, field components, starter editors | All 0.x editors, `safe-markdown`, `html.ts`, `marked` and `isomorphic-dompurify` (their table and markdown previews use them until now), `strategies`, the editor and validator registries, `block-versions`, `media-locator`, `utils`, `types` and the other 0.x core modules; hand-written `schemas/` and `check-schemas`; fixtures v1 |
| 5. Release candidate | `nightfire-convert` ([mapping](../domain/format-mapping.md)), prerelease publishing under a `next` tag, [consumer guide](../../consumer-guide.md) | On `1.0.0`: `nightfire-convert` |

**Tests and gates that move with each stage**

| Stage | What changes with it |
| --- | --- |
| 1a | `hash_tests` goes. The Rust package proof covers both crates |
| 1b | The old Rust tests and `wire_conformance.rs` go. The Rust package and Cargo Git-consumer proofs move to the new API and fixtures v2. TypeScript keeps checking fixtures v1 |
| 1c | The markdown conformance set joins fixtures v2 and the Rust package proof |
| 2 | `check-exports`, `check-pack` and the boundary check learn the new entry points and WASM file. A new conformance test runs fixtures v2 through WASM |
| 3 | Tests of only the old renderers go. The item list, rich text, image, video, download and self-registration tests keep their editor half and lose their renderer half and its imports. The boundary check stops opening `render-registry.ts` and the old render entry points, and starts refusing `{@html}` in the new ones. The export, pack and renderer-consumer checks follow. The sanitizer tests keep the markdown preview cases |
| 4 | The remaining 0.x tests, the sanitizer gate, the schema checks and the payload proof that uses them go. Every check still reading fixtures v1 moves to v2 |
| 5 | Converter mapping fixtures join the unit suite. Rust and WASM run the TeX and quoted-address fixtures. npm admission and archive verification enforce the prerelease distribution tag |

**What each stage must prove**

- 1b: 160 nesting block types check in time proportional to the document. A
  32-deep document passes and 33 is refused. Every refusal code outside
  `markdown_*` has a fixture. With a test-only `paragraph@2`, stored strings still
  read, and the new version is never written as a string.
- 1b, upgrades: these each have a fixture. A parent step that would replace a
  field holding an unknown block with no ID is never run, and the refusal points
  at that stored block. A step that drops a valid child is refused, and so is one
  that swaps a child with no ID for a new block of the same type, or for an
  identical copy. A step that wraps a child in a new block works. A step whose
  result is wrong is refused even when the next step would mend it. A step that
  writes an older child still works.
- 1c: every `markdown_*` code has a fixture. A comparison with today's `marked`
  over the real content lists every difference. Random input never panics. The
  cache key changes with a declaration and with the build ID. `"**Hello**"` read
  through an inline field and through a markdown field gives two keys and two
  reading forms: literal text, and a paragraph with strong text.
- 3: server output needs no WASM. A custom block renders inside a list inside a
  table cell. With its renderer missing, text and blocks inside its parts still
  render, in order.
- 4: every key in the table at depth 1 and depth 5, undo across
  blocks, and an unknown block surviving open, move and undo with the same digest. The
  [browser proof](working-rules.md#the-browser-proof) repeats the keys in real engines.
- 5: every row of the [mapping](../domain/format-mapping.md) has a fixture,
  including each one that goes to a person and each row of the maths table.
- `1.0.0` waits until every consumer has converted its content with the
  candidate.
