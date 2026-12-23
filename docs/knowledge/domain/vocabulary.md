# Core vocabulary and seams

This describes the format published 0.7.x stores. [Content format 1.0](content-format.md)
replaces it. The code for this format is gone from `main` and ends at `v0.7.8`. This
file stays because the [format mapping](format-mapping.md) converts from it.

The core package is the **authority** for the generic block vocabulary: its schemas, block
implementations, renderers, editors, validators, and the seams consumers hook into. It is not an
Acowtancy package. Profile blocks interleave with this vocabulary and are owned elsewhere.

## Ownership boundary

| Surface | Owner |
| --- | --- |
| Generic block vocabulary, their schemas and renderers | **this package** |
| Block id and version mechanics, registries, strategies | **this package** |
| The media reference format and the media-source registry | **this package** |
| The media library, and any picker or resolver implementation | the library owner |
| Profile block types and profile strategies | the profile owner |

Naming convention: generic types carry no prefix. Acowtancy profile types carry one —
`acow.*`, `content.*`, `widget*`. Note that `content.*` is the **selector** family (references into a
content library) and is not generic, which makes any generic type beginning `content` a naming hazard.

## The vocabulary

Seven generic blocks, in three generic categories: `Text`, `Layout` and `Media`. The remaining
categories in the registry are profile-owned.

| Type | Category | Role |
| --- | --- | --- |
| `markdown` | Text | plain markdown text |
| `rich_text` | Text | structured rich text, edited through the Poodle rich-text editor (TipTap/ProseMirror); the renderer serializes the stored JSON without that engine |
| `table` | Layout | tabular structure, edited as a direct grid |
| `item_list` | Layout | ordered list of titled child-block items |
| `image` | Media | one image held as a media-library reference, with alt text and opt-in sizing |
| `video` | Media | an embed reference, authored through Poodle's embed input |
| `download_card` | Media | a card of downloadable files held in a media library |

### `item_list`

Items are `{ title?, body }` where `body` carries **child Nightfire blocks**, so each item renders
through its own sub-interface and the block renders as an HTML list. The item body is deliberately
unconstrained to allow this, and the encoding convention already exists: a body is a `blocks` array
even when it holds a single block.

This shape was defined, not discovered: the extracted `content_list` was declared but nothing
constructed it, so there was no instance to preserve. The old name is retired because it collides with
the `content.*` selector family while being a `Layout` block.

### The three media blocks

The extracted `media` type was three different things wearing one name, and it is retired (operator
ruling, 2026-09-18). Each replacement says what it is:

- **`image`** is content in flow, and it holds a **library reference** so the file's URL, intrinsic
  size and title come from the source that owns them. It carries alt text and opt-in sizing.
- **`video`** is an embed. It carries Poodle's own `ParsedEmbed`. Authoring
  (paste parsing and provider preview) stays Poodle's `EmbedInput`. Rendering is
  Nightfire's own and needs no library and no Poodle at runtime: `youtube`,
  `vimeo` and `audioboom` always get Nightfire's frame built from the id. A
  stored `originalUrl` is kept only when it is an https embed URL on that
  provider's own host and path; a recognised https page link for the same id
  rebuilds Nightfire's frame and carries over only a validated start time or
  Vimeo unlisted hash, never the link's host, path or other parameters. The
  stored provider is not proof of the host. `generic` and unknown providers
  sanitize the pasted `originalEmbed`.
- **`download_card`** presents files the consumer manages, so it holds references and a resolver
  supplies the filename, size and URL. Each file carries an optional author-written title and an
  optional description, and the card itself carries an optional description. It is `image`'s sibling,
  not its replacement.

The library hooks apply to `image` and `download_card`; the embed does not. `media-locator` stays: it
locates a reference anywhere in a block value and is independent of the retired block.

## Block data shapes

The shape is pinned here so a worker implements a decision rather than inventing one. `item_list` is
`{ title?, intro?, variant?, items: [{ title?, body: <blocks> }] }`; `table` is
`{ caption?, rows: [{ section?, cells }] }` with cell markdown, header, span, alignment, and border
facts; and `rich_text` is `{ document: ProseMirrorDocumentJSON }` — one field, no envelope.

The table editor is a direct grid, not a structured field editor. Cell content stays markdown. Per-edge
borders are authored; column widths are not. The package has no undo, so destructive table actions
confirm in-page. Named row sections are not authored (see below). New rows omit `section`; the editor
round-trips a value it does not manage, and the published document permits either.

The renderer writes a header-flagged cell as `<th>` in any row. It drops an alignment value outside
the closed sets (horizontal `left | center | right | justify`, vertical `top | middle | bottom |
baseline`), so stored data cannot write CSS.

The media blocks are:

```
image         { media_id, alt?, title?, caption?, sizing? }
video         { embed: ParsedEmbed, title?, caption? }
download_card { description?, files: [{ media_id, title?, description? }] }
```

`image.sizing` is one of `small | medium | large | full`, absent meaning natural size. The renderer
emits the preset as `data-sizing` and no style at all; the consumer's stylesheet decides what each preset
means. A free-form width stays rejected because it puts an appearance value into content, and adding or
renaming a preset is a public API change. A media reference is never a URL: the source resolves it, so a
file moved or renamed in the library updates every block that shows it, and a block whose reference
cannot be resolved renders inert instead of breaking. The file name, size and URL of a download are
resolved the same way.

## The rich-text vocabulary

The admitted vocabulary is not ours to invent: the Poodle rich-text engine assembles a **closed,
feature-gated** set, and a feature that is not selected contributes no nodes, marks, commands, input
rules or shortcuts. The feature vocabulary itself (`RichTextFeature`, `RichTextHeadingMode`) is
declared in Poodle core and validated there, so the `rich_text` block mirrors that set rather than
extending it. The renderer serializes that stored JSON to semantic HTML and sanitizes it; it does
not load Poodle or TipTap.

The published renderer could display consumer inline nodes beyond that editor
vocabulary. The [format mapping](format-mapping.md#rich-text-nodes) covers conversion.

| Group | Admitted |
| --- | --- |
| Always | document, paragraph, text, hard break, undo/redo |
| `formatting` | bold, italic, strike, code |
| `headings` | heading, bounded to the core-declared heading levels |
| `links` | link |
| `lists` | bullet list, ordered list, list item |
| `blockquote` | blockquote |
| `code-block` | code block |
| `horizontal-rule` | horizontal rule |
| `tables` | table, table row, table header, table cell |
| `images` | image, with `src`, `alt` and `title` as its whole model |

The image node's model is Poodle's and takes `src`, `alt` and `title`; the block's model is a
reference. Nightfire bridges the two: it supplies Poodle's host function from the registry, so
inserting an image in rich text picks a reference and resolves it to a URL. No source registered means
no insert command, which is Poodle's own behaviour.

A rendered image node admits relative, `http:`, `https:` and `mailto:` sources. A `data:image/` source is
admitted only as `png`, `jpeg`, `gif`, `webp` or `avif`; an SVG data URL is dropped, because SVG can carry
script.

## The media-source registry

Two block consumers — `image` and `download_card` — plus the image node inside `rich_text`. The old
plan named a media block third; that block is retired and its two jobs became `image` and
`download_card`, both of which sit on this one registry. `video` is not a consumer: an embed is
addressed by provider and id.

```
registerMediaSource({
  pick(options: { multiple: boolean, filterKind?: MediaKind }): Promise<MediaReference[] | null>,
  resolve(reference: MediaReference): ResolvedMedia | null
})
```

`ResolvedMedia` carries what its consumers need: `url` always, plus `filename` and `size` for a
download row, and `width`, `height` and `title` for an image. A consumer reads the fields it needs and
ignores the rest, so one source serves both.

A source that throws, a resolution with no `url`, or a download `url` whose scheme is not `http`, `https`
or `blob` (relative URLs pass) renders the reference inert. The block keeps its own title and description.

Two constraints make it usable where it is needed:

- **Module-level for the legacy editor.** The 1.0 renderer takes its own resolver
  through the root component.
- **`resolve` is synchronous.** A renderer renders synchronously and should work under SSR, so the
  consumer resolves over metadata it has already loaded. An unknown reference renders inert rather
  than suspending.

The block-scoped registration family (`registerBlockEditor`,
`registerBlockValidator`, `registerBlockEmptyChecker`, `registerBlockVersions`) is unchanged. This
registry sits beside it because its scope is a resource rather than a block, and a name in the
`registerBlock*` form would describe the wrong scope.
