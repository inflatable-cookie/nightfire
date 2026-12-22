# Format mapping, 0.x to 1.0

How each 0.x block and field becomes [content format 1.0](content-format.md).
`nightfire-convert` implements the Nightfire tables once, in the release
candidate only. Each product maps its own blocks. This file goes with the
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
| `table.rows[].section` | A person. It splits rows into groups that apps can style, and 1.0 has no such groups. No editor writes it |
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
titles go to a person. A markdown image needs its media ID from the host. The host rewrites image and file
addresses from `media://ID` to `media:ID` before checking.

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

A single `$` is never changed. All 75 `$$` pairs in the current notes match the
first row.

Every converted markdown value is then read by both parsers and compared, leaving
out only the maths this table recognises. Any other difference goes to a person.

### Video addresses

The converter builds the 1.0 frame address and compares it with the one 0.x
renders for the same block. Equal is exact. Anything else goes to a person.

| 0.x frame address | Result |
| --- | --- |
| `https://www.youtube.com/embed/ID?start=42` | `start: 42` |
| `https://www.youtube-nocookie.com/embed/ID` | `no_cookie: true` |
| `https://player.vimeo.com/video/ID?h=abc#t=42s` | `hash: "abc"`, `start: 42` |
| Any other host or parameter, such as `rel=0`, `si=…` or `theme=light` | A person |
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

## British Aikido Board

Page, news, course and lesson bodies use `bab:public/body`, which becomes
`bab.page-body@1`. Its editors offer only `rich_text`, `markdown` and `table`,
and the course importer writes one `markdown` block, so the tables above cover
what its tools write. Its database requires these columns to hold an object, and
a 1.0 document is one. `body` is optional there, so an empty page is only its
`schema`.

**Images.** The Board has no media library yet, so `bab.page-body@1` doesn't
accept `image`, `video` or `download` anywhere, including from markdown. An image
in rich text or markdown therefore goes to a person even when its address could be
matched to a file. They remove it, or the Board adds a media library and accepts
`image` first.

Its website also reads these looser shapes. The converter handles them in case
hand-written content uses them:

| Read today | 1.0 |
| --- | --- |
| `heading`: `text`, `title` or `content`, `level` | `heading@1`, level kept to 2–4 as displayed today |
| `paragraph`, `text`, `lead` | A string |
| `list`: `items`, `ordered` or `style` | `list@1` |
| `quote`, `blockquote`: `text`, `attribution`, `author` or `cite` | `quote@1` with `cite` |
| `divider`, `separator`, `hr` | `rule@1` |
| `callout`, `notice` | `bab.callout@1` `{ title, body, link?, link_label? }` |
| `link`, `action`, `cta` | `bab.action@1` `{ link, label, description? }` |
| `facts`, `key_values` | `bab.facts@1` `{ facts: [{ term, value, link? }] }` |
| Any other type | A person. Today its text becomes a paragraph, or it vanishes |
| A field not listed here, an unsafe link, or a block or entry today's site skips | A person |

The last three custom blocks are declared only if converted content uses them.

## Underlay and its reference app

| 0.x | 1.0 |
| --- | --- |
| `acme:task/notes@1`, `acme:project/description@1` | `acme.task-notes@1` (one block), `acme.project-description@1` |
| `notes.markdown.content` | `markdown@1.text` |
| `notes.checklist.items[]` `{ text, checked }` | `acme.checklist@1` `{ items: [{ text, checked? }] }` |
| `notes.gallery.pages[]` `{ title, imageId, caption }` | `acme.gallery@1` `{ pages: [{ title?, media?, caption? }] }` |
| `image_id` in its API tests | `media`. The editor writes `imageId`, so the two disagree today |
| Underlay's `media` block, holding an image | `image@1`. `display` goes to `size` by a rule the host supplies |
| Underlay's `media` block, holding any other file | `download@1` |

Underlay's list of likely media field names goes. Its usage rows come from the
[walker](../contracts/format-interfaces.md#the-one-walker).

## Everything else

Acowtancy's `acow.*`, `content.*` and widget blocks, and Praxis's question
blocks, are theirs to map. The envelope table applies to them, and the approved
trial shows the result for questions.
