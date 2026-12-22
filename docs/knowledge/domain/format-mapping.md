# Format mapping, 0.x to 1.0

How each 0.x block and field becomes [content format 1.0](content-format.md).
`nightfire-convert` implements the Nightfire tables once, in the release
candidate only. Each product maps its own blocks. This file goes with the
converter when `1.0.0` ships.

The converter never guesses. Content it cannot map exactly is listed for a person
with its pointer, and the document is left alone.

## Envelope

| 0.x | 1.0 |
| --- | --- |
| `{ schema, blocks }` | A document `{ schema, body }`, or just the field's value inside a host record |
| `schema: "app:area/field"` | `schema: "app.area-field@1"`, named by the product |
| `blocks: []` | `body` left out |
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
| `table.rows[].section` | Dropped. No editor writes it |
| `table.rows[].cells[].markdown` | The cell's `body`, parsed; left out when empty |
| `cells[].is_header` | `header: "column"` when the whole row is headers, otherwise `"row"` |
| `cells[].colspan`, `rowspan` | Same; left out when 1 |
| `cells[].horizontal_align`, `vertical_align` | `align`, `valign` |
| `cells[].borders` | A list of the true edges |
| Rows of different widths | Padded with empty cells |
| `item_list.title`, `items[].title` | A paragraph in `strong`, before the list or first in the item |
| `item_list.intro` | A paragraph before the list. It was never displayed, so each one is listed |
| `item_list.variant` | `ordered: true` when it matched today's ordered rule. Any other value is listed |
| `item_list.items[].body` | `list@1` item `body`, each block converted. The list is `loose` |
| `image.media_id` | `media` |
| `image.alt`, `title`, `caption` | Same. An empty `alt` is left out, which gives a warning |
| `image.sizing` | `size` |
| `video.embed.provider`, `id` | `provider`, `video_id` |
| `video.embed.originalUrl` | `start` and `hash`, when today's rules accept them. The rest is dropped |
| `video.embed.originalEmbed`, or provider `generic` | A person. Pasted HTML is not kept |
| `video.embed.width`, `height`, `embedType` | Dropped. No renderer reads them |
| `video.title`, `caption` | Same |
| `download_card` | `download@1` |
| `download_card.files[].media_id` | `media`. `title` and `description` stay |

Markdown is checked against the new dialect. `$$…$$` is rewritten to `\[…\]`.
Raw HTML, indented code, tables without a heading row and reference links go to a
person. A markdown image needs its media ID from the host.

### Rich-text nodes

| Node or mark | 1.0 |
| --- | --- |
| `paragraph`, `text`, `hardBreak` | A string or `paragraph@1`; `{ break }` |
| `bold`, `italic`, `strike`, `code` | `strong`, `emphasis`, `strike`, `code` |
| `link.href` | `link`. `title`, `target` and `rel` are dropped; the renderer decides |
| `heading.level` | `heading@1.level` |
| `bulletList`, `orderedList.start` | `list@1`, always `loose`, with `start`. A lettered or roman `type` goes to a person |
| `blockquote`, `codeBlock.language`, `horizontalRule` | `quote@1`, `code@1`, `rule@1` |
| `table`, `tableHeader`, `tableCell` | `table@1`. Column widths are dropped |
| `image.src`, `alt`, `title` | `image@1`, when the host can turn `src` into a media ID; otherwise a person |
| `math_inline.latex` | `{ math }` |
| Any other custom node | The product's own inline block |
| Empty paragraphs | Dropped |

## British Aikido Board

Page, news, course and lesson bodies use `bab:public/body`, which becomes
`bab.page-body@1`. Its editors offer only `rich_text`, `markdown` and `table`,
and the course importer writes one `markdown` block, so the tables above cover
what its tools write. Its database requires these columns to hold an object, and
a 1.0 document is one.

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
| Any other type with some text | A person. Today it silently becomes a paragraph |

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
