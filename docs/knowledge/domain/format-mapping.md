# Format mapping, 0.x to 1.0

How each 0.x block and field becomes [content format 1.0](content-format.md).
`nightfire-convert` implements the Nightfire tables once, in the release
candidate only. Each host maps its own blocks. This file goes with the
converter when `1.0.0` ships.

## Exact, or a person

- **Exact** means the same words, order, structure, settings and addresses reach
  the reader. HTML wrappers and `data-` hooks may change with the new renderer.
- **Anything a reader can see or use today** either has an exact form below or
  goes to a person, with its pointer and a suggested result. The document is left
  alone until they decide.
- **A person may accept one kind of loss for a whole run**, such as every empty
  paragraph. The report records who accepted what, and how many times it applied.
- **Settings no 0.x renderer uses** are dropped and counted in the report. Words
  and whole blocks never are: a block nobody maps goes to a person.
- **The result is checked against the product's own 1.0 declaration.** A block that
  declaration doesn't accept goes to a person, who removes it or asks the product
  to accept it. So does any other refusal.

## Envelope

Legacy input takes ordinary JSON number syntax. Host rules see a number only
when JavaScript can represent its exact value. An inexact number goes to a
person with its pointer. The 1.0 output keeps its whole-number rule.

| 0.x | 1.0 |
| --- | --- |
| `{ schema, blocks }` | A document `{ schema, body }`, or just the field's value inside a host record |
| `schema: "app:area/field"` | `schema: "app.area-field@1"`, named by the product |
| `blocks: []` | `body` left out where it is optional, `[]` where it is required with a minimum of 0, otherwise a person |
| `type` and `version: "initial"` | `type: "name@1"` |
| Any other `version` | The product says which number it becomes |
| `data` | Its fields move up onto the block |
| A `data` field called `id` or `type` | Renamed, because both are reserved |
| `id: "nf_…"` | Dropped, unless the product says something refers to it |
| `hash` | Dropped |
| `null`, empty optional text, default values | Left out |
| Media locator `nf_…#/pages/0/image_id` | Rebuilt by the walker after conversion |

## Blocks

| 0.x | 1.0 |
| --- | --- |
| `markdown.text` | `markdown@1.text`, or the field itself where a host stores one markdown value |
| `rich_text.document` | One block for each top-level node, spliced in where the block stood |
| `table.caption` | `caption` |
| `table.rows[].section` | Dropped and counted as `table.section` when leading `header` rows contain only header cells, all remaining rows are `body` with no header cells, and the automatic header ends at that boundary. A rowspan across the boundary, a table whose rows are all `header`, or any other explicit section pattern goes to a person |
| `table.rows[].cells[].markdown` | The cell's `body`, parsed; left out when empty. A cell that is only one plain string becomes that string |
| `cells[].is_header` | `header: "column"` when the whole row is headers, otherwise `"row"`. Header cells keep their scope. The 1.0 renderer groups rows as described in the [rendering contract](../contracts/format-interfaces.md#rendering) |
| `cells[].colspan`, `rowspan` | Same; left out when 1. A row that cells above cover completely keeps `"cells": []` |
| `cells[].horizontal_align`, `vertical_align` | `align`, `valign` |
| `cells[].borders` | A list of the true edges |
| Rows of different widths | A person. The suggestion pads with empty cells |
| `item_list.items[].body` | `list@1` item `body`, each block converted. An item that is only one plain string becomes that string. The list is `loose` |
| `item_list.title`, `items[].title` | A person. The suggestion is a `strong` paragraph before the list or first in the item |
| `item_list.intro` | A person. It is written but never shown. The suggestion is a paragraph before the list |
| `item_list.variant` | A person, because apps can style by it. The suggestion sets `ordered` by today's rule |
| `image.media_id` | `media`. A person when empty |
| `image.alt`, `title`, `caption` | Same. An empty `alt` is left out, which gives a warning and still renders `alt=""` |
| `image.sizing` | `size` |
| `video.embed.provider`, `id` | `provider`, `video_id` |
| `video.embed.originalUrl` | `start`, `hash` and `no_cookie`, [compared by address](#video-addresses) |
| `video.embed.originalEmbed` | Dropped for YouTube, Vimeo and Audioboom, whose renderer ignores it. A person for any other provider |
| `video.embed` with no provider or ID | A person |
| `video.embed.width`, `height`, `embedType` | Dropped. No renderer reads them |
| `video.title`, `caption` | Same |
| `download_card` | `download@1`. A person when it has no files |
| `download_card.files[].media_id` | `media`. `title` and `description` stay |

Markdown is checked against the new dialect, after the [maths rules](#maths-in-markdown).
Raw HTML, indented code, tables without a heading row, link and footnote definitions, and link
titles go to a person. A markdown image needs its media ID from the host. The converter rewrites image and file destinations from `media://ID` to
`media:ID` before checking. The host can map other image addresses to IDs.

### Maths in markdown

0.x markdown has no maths of its own: some apps typeset it, others show the
characters. So each product says which of its sources typeset maths. The converter
finds code with the 0.x parser first, and never changes anything inside a code
span or code block.

| Outside code | Source typesets maths | Source doesn't |
| --- | --- | --- |
| `$$…$$` alone on one line, apart from indentation, with text between and no other `$$` or `\]` in it | `\[…\]`, with the TeX unchanged | Unchanged: it is literal in both |
| Any other `$$`: mid-sentence, across lines, in a table cell, empty or unpaired | A person | Unchanged |
| `\(…\)`, or `\[…\]` starting and ending its lines | Unchanged: it is maths in both | A person. 0.x shows plain brackets, and 1.0 would show maths |
| Any other `\(` or `\[` whose backslash isn't itself escaped | A person | A person |

A single `$` is never changed. The scan skips link and image destinations and
bare addresses. The report locates TeX warnings in the source
Markdown, including when a media address changes length during conversion.

Both parsers read each converted Markdown value for comparison. The comparison
sets aside the maths this table recognises and collapses runs of browser
whitespace in ordinary text, including a leading space at a paragraph start,
after a hard break or beside styled text. It preserves whitespace in code and
before hard breaks. A blank table cell compares equal to a cell with no body;
cell presence, position, spans, header role, alignment and text still compare.
List looseness is ignored when no item holds a paragraph of its own. Any other
difference in the reading goes to a person.

### Video addresses

The converter builds the 1.0 frame address and compares it with the one 0.x
renders for the same block. Equal is exact. Anything else goes to a person.

| 0.x frame address | Result |
| --- | --- |
| `https://www.youtube.com/embed/ID?start=42` | `start: 42` |
| `https://www.youtube-nocookie.com/embed/ID` | `no_cookie: true` |
| `https://player.vimeo.com/video/ID?h=abc#t=42s` | `hash: "abc"`, `start: 42` |
| YouTube's `si` tracking parameter | Drop and count each occurrence on a recognized address. Compare the untracked frame address |
| Any other frame host or parameter, such as `rel=0` or `theme=light` | A person |
| An address today's rules reject, so the plain frame shows | Exact, with no extra fields |

### Rich-text nodes

| Node or mark | 1.0 |
| --- | --- |
| `paragraph`, `text`, `hardBreak` | A string or `paragraph@1`; `{ break }` |
| `bold`, `italic`, `strike`, `code` | `strong`, `emphasis`, `strike`, `code` |
| `link.href` | `link` |
| `link.target`, `link.rel` | Exact when they match what the app's `links` rule will render. Today's editor writes one default on every link, so an app that sets that default matches. Otherwise a person |
| `link.title` | A person |
| `heading.level` | `heading@1.level` |
| `bulletList`, `orderedList.start` | `list@1`, always `loose`, with `start`, short items included. A lettered or roman `type` goes to a person |
| `blockquote`, `codeBlock.language`, `horizontalRule` | `quote@1`, `code@1`, `rule@1` |
| `table`, `tableHeader`, `tableCell` | `table@1`, by the table rows above, short cells included. Column widths are dropped; nothing shows them |
| `image.src`, `alt`, `title` | `image@1`, when the host can turn `src` into a media ID; otherwise a person |
| `math_inline.latex` | `{ math }` |
| Any other custom node | The product's own inline block, or a person if it declares none |
| Any other mark, or a heading level outside 1–6 | A person |
| Empty paragraphs and headings | A person, who will usually accept them all. The suggestion drops them |
