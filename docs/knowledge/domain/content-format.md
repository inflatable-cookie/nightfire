# Content format 1.0

The stored format approved for Nightfire 1.0. The Rust crates implement it,
including markdown fields and the reading form. The Svelte renderer consumes
that form, and the Svelte editor writes the format. `0.7.8` uses the
format in [vocabulary](vocabulary.md).
[Format interfaces](../contracts/format-interfaces.md) explains how code
declares, checks, renders and edits the new format. [Format mapping](format-mapping.md)
explains how today's content converts.

## Rulings

Tom, 2026-12-22:

- Custom blocks, and blocks that nest other blocks, are the core of Nightfire.
  Text, lists and tables are only its starter set.
- Every block carries its version as a suffix on `type`, such as
  `demo.pick@2`, at every depth.
- There is no `data` wrapper. A block's fields sit directly on it. `id` and
  `type` are reserved in every block.
- Block types declare named child fields: which blocks each accepts and how
  many. Checking, IDs, versions, upgrades, walking, rendering and editing work
  at every depth.
- The format reads like a JSON version of the old XML: clean and flexible.
- Nightfire stays free of education.
- Public Nightfire work uses invented examples. Consumer-specific mappings and
  adoption steps belong with the planner.
- Improving Nightfire in any way is allowed. Nothing in the 0.x code is
  protected.
- All consumers adopt 1.0 before the next full product launch, about two months on.
  There is no live data, and no compatibility reader is kept once content is
  converted.

## Grammar

**Block.** An object with `type: "name@version"`. If an object has a `type`, it
is a block. Nothing else in the format uses `type`.

**Name.** Lower-case segments of `a-z`, `0-9`, `_` and `-`, joined by dots, each
starting with a letter. The version is a whole number from 1 with no leading
zero. The whole string is at most 128 characters, so a name
has to leave room for its versions. Names without a dot belong to Nightfire. A
product must use a prefix: `demo.tip`, `demo.pick`.

**Child field.** A named array of blocks. Its declaration says which blocks it
accepts and how many. It is always an array, even for one block. Nightfire never
says "slot"; a product may keep that word for a learner's answer place.

**Part.** An object that belongs to its block, such as a row, cell, list item,
option or token. A part has no `type` and no version. It may hold child fields,
and may hold parts of its own, but parts nest at most two deep in one block.

**Short part.** A list item or table cell whose only field is `body`, holding one
plain string, is written as that string: `"Tax due"`. That is its only form. Any
other item or cell is an object: one with an ID, a setting, no body, two blocks or
styled text. The string is a `paragraph@1` with exactly that text, never
markdown. A declaration may offer the same for its own parts, naming one child
field that takes a paragraph. It is off unless declared, and elsewhere a string
where a part belongs is refused.

**Inline field.** Text inside a block: a paragraph's `text`, an image's
`caption`. It is one plain string, or an array of these:

| Piece | Form |
| --- | --- |
| Plain text | `"should be "` |
| Styled text | `{ "text": "not", "styles": ["strong"] }` |
| Link | `{ "link": "https://example.com", "text": "the rules" }` |
| Line break | `{ "break": true }` |
| Maths, as TeX | `{ "math": "a+bx" }` |
| A block in a sentence | `{ "type": "demo.enter@1", "id": "gap-1", … }` |

Styles are `strong`, `emphasis`, `strike`, `code`, `superscript` and
`subscript`, in that order. Two links side by side stay two links. A link's `text` is an inline field without links or
blocks.

**String shorthand.** A string in a child field is a `paragraph@1` with exactly
that text, and is never read as markdown. It is the short form of `paragraph@1`
only, for ever. If `paragraph@2` ships, a stored string, short parts included,
still means `paragraph@1` and upgrades like one, and a new paragraph is always
written as an object: `{ "type": "paragraph@2", "text": "Plain" }`. A part holding
one is then an object too. In an inline field a string is only words, so a paragraph
allowed there is always an object. No other type or version has a short form.

**Variant.** An unversioned object chosen by `kind`, such as a number input
against a text input. `kind` appears nowhere else.

**Document.** A root object with `schema: "name@version"`, declared by a product
with the same kinds of field as a block. The schema version changes only when the
root's own fields change. A host record may also store one field on its own, such
as `answer_body`, and check it against a declared field.

**Reserved names.** `type` and `id` on every block, `id` on every part, `kind` on
every variant, `schema` and `id` on the root. Field names are lower snake case.

## Starter blocks

Every one is at `@1` and may carry an `id`. `?` marks an optional field.

| Type | Fields |
| --- | --- |
| `paragraph` | `text` inline |
| `heading` | `level` 1–6, `text` inline |
| `list` | `ordered?`, `start?` (0 to 999,999,999, default 1, ordered only), `loose?`, `items`: short parts `{ id?, body? }` |
| `table` | `caption?` inline, `rows`: parts `{ id?, cells }`; each cell a short part `{ id?, body?, header?, colspan?, rowspan?, align?, valign?, borders? }` |
| `quote` | `body`, `cite?` inline |
| `code` | `text`: code, `language?` |
| `rule` | none |
| `math` | `tex`: display maths |
| `markdown` | `text`: a markdown field |
| `image` | `media`, `alt?`, `decorative?`, `title?`, `caption?` inline, `size?`: `small`, `medium`, `large` or `full` |
| `video` | `provider`: `youtube`, `vimeo` or `audioboom`; `video_id`, `start?` in seconds from 1 (YouTube, Vimeo), `hash?` (Vimeo), `no_cookie?` (YouTube), `title?`, `caption?` inline |
| `download` | `description?`, `files`: parts `{ id?, media, title?, description? }` |

- `body` is a child field that accepts ordinary content. A cell's `header` is
  `column` or `row`. `align` is `left`, `center`, `right` or `justify`. `valign`
  is `top`, `middle`, `bottom` or `baseline`. `borders` lists edges in the order
  top, right, bottom, left.
- `video_id` holds only letters, digits, `_` and `-`, and `hash` only letters and
  digits, because both become part of the frame's address.
- `no_cookie` uses YouTube's privacy-enhanced host.
- Every table row covers the same number of columns, counting spans, and a table has
  at least one. A row that cells above cover completely has `"cells": []`. Cells don't
  overlap, and no `rowspan` runs past the last row. A span is 1 to 1,000.
- An image is always a block, never inline. `alt` and `decorative` exclude each
  other. Having neither is a warning.
- Starter blocks are closed. A product that needs another field on a table cell
  declares its own table type. It does not extend Nightfire's.
- A question or widget placed in a page is a reference block, declared by its
  product when first needed.

## One way to write each thing

At a given set of versions, stored content has one form for each meaning, so
equal content has an equal digest. The checker refuses any other form and says how to fix it. `tidy`
rewrites it, for editors and importers.

1. A `paragraph@1` in a child field whose text is one plain string, with no `id`,
   is written as the string. Any other version is written as an object.
2. A short part whose only field holds one plain string is written as the string.
3. Inline text that is one plain string is written as that string, and empty text,
   where allowed, as `""`. Neighbouring pieces with the same styles are joined.
   Empty pieces are not allowed.
4. An optional field with nothing in it is left out. Never write it as `null`,
   `""`, `[]` or its default value. A flag is `true` or left out.
5. A required field is always written. `""` or `[]` is allowed only where its
   declaration sets a minimum of 0. The minimum is 1 unless it says otherwise.
6. Styles and other sets follow their declared order.
7. Numbers are whole and within ±(2^53 − 1). Write a decimal as a string.

`tidy` never changes a block's version.

A newline in plain text is allowed and displays as a space, with a warning. Other
control characters except tab are refused. Code and TeX keep their newlines, with no
warning.

A media ID is 1–128 letters, digits, `.`, `_` and `-`, so it needs no escaping in
an address or in markdown.

## Markdown fields

A markdown field is a string in one strict dialect. Rust parses it to the same
blocks and inline pieces as everything else.

**In:** paragraphs, `#` and underlined headings, `**bold**`, `*italic*`,
`~~strike~~`, code spans, fenced code, bullet and numbered lists, pipe tables,
links, quotes, rules, and line breaks from two spaces or a backslash.

- **Links.** `[text](address)`, `<https://…>`, and bare `http://`, `https://`,
  `www.` and email addresses, as GitHub markdown links them. Closing punctuation,
  `;` and quotes included, stays outside a bare link. Only `www.` links need
  whitespace, `*`, `_`, `~` or `(` before them, as in `(www.example.com)`; an
  `http://` or `https://` link can follow punctuation, as in `"https://example.com"`.
- **Square brackets** are text unless they make an inline link. `[a][b]`, `[a][]`
  and `[a]` show as typed, so a formula can use them, and so does a `[^1]` that no
  footnote defines. None of these warns.
- **A line break in the source** displays as a space, in the styles open around it.
  Bold text that runs over two lines stays one run.
- **Lists** keep their start number. A list with blank lines between its items
  is `loose`.
- **Maths.** `\(…\)` inline and `\[…\]` as a block. `\[` starts a line and `\]`
  ends one. Inside a table, a pipe in TeX is still written `\|`. Maths is found
  before backslash escapes and emphasis, but never inside code. Write `\\(` for a
  literal `\(`. Inline delimiters stay on one line. Use the display form for
  TeX across lines.
- **`$` is always currency.** `$$` is literal too, with a warning.
- **Images.** `![alt](media:ID)` or `![alt](media:ID "title")`, alone in its paragraph, list item or cell.
  `[text](media:ID)` links to a file. Write `media:ID` in place of `media://ID`.
- **Refused, with the line and column:** raw HTML and comments, indented code, link
  titles, unclosed maths, an image inside a sentence, and an image with
  any address but `media:`. Pipe tables require a heading and delimiter row.
  Short rows get empty cells. A row with extra cells is refused.
- **Definitions are refused too.** `[note]: /path` and `[^1]: words` are refused
  wherever Markdown reads them as definitions, used or not, because their text would
  not show. A reference counts as one only when its definition exists.

Custom blocks do not go in markdown. A product that needs them uses a child
field.

The dialect is frozen for 1.x. A parser fix that changes any conformance result
is a new dialect, and a block takes it up by moving to its next version.

**Whole note files stay Markdown.** Authors keep `.md` files. Publication parses
the text after the front matter and stores the resulting blocks as the published
document. Reading never parses the file again, so a later parser cannot change a
published note.

## IDs

An ID is 1–64 characters of `a-z`, `0-9`, `_` and `-`, starting with a letter or
digit, so UUIDs fit. A declaration may be stricter.

- Required only where the declaration says something refers to the item. Optional
  elsewhere.
- Unique across the whole document: root, blocks and parts together.
- Never added on save. Editors use their own in-memory keys.
- A reference field names an ID in the same document. The checker proves the
  target exists and is the declared kind of thing. So does a `#id` link.

## Versions and upgrades

- A name keeps one ID rule across its versions, because no step may add an ID.
- The largest version is 4,294,967,294. A larger one in stored content is newer.
- A type registers its current version, the declaration of every older version it
  still reads, and one pure upgrade for each step.
- Readers upgrade in memory, at every depth. Stored content and its digest never
  change. Saving an edited document writes current versions.
- An upgrade returns one block of the same name. It may not add, remove or change
  an ID, because private records refer to them.
- Parents accept children by name, never by version.
- A newer, retired or unknown version is refused.
- A document's `schema` upgrades by the same rules, as the outermost step.

Reading runs in this order:

1. **Check everything stored.** Every block, at every depth, is checked against
   the version it was written in, along with IDs, references and limits. No
   upgrade runs until the whole document passes, so an upgrade can never hide a
   bad child.
2. **Upgrade from the top down.** A block moves one version at a time. After each
   step the result is checked against that version's declaration. Any child block
   the step made is checked like a stored one, strict JSON rules included, before
   another step can change it. A step may write an older version of a child, which
   is upgraded when its turn comes, so old steps never need editing. After each
   step the whole content also has to fit the byte and JSON depth limits, counted as
   it would be stored.
3. **Check the finished document** again: references, limits, the document's
   allowed blocks and product rules. These pointers are into the upgraded content,
   and the message says so.

A step receives the blocks in its child and inline fields sealed. It can move
them within the block, or wrap them in a new one, but cannot open, change, copy,
drop or replace them. Each original must appear exactly once in the result, in a
child or inline field, whatever new blocks the step adds. JSON another format owns
doesn't count. Otherwise the step is at fault and the document is refused.

A step gets a short part spelled out as an object, so its block can be sealed.
Nightfire writes each step's result in canonical form before checking it, because a
step can't tell whether a sealed block is a plain string. That changes how the
result is written, never what it says, so a wrong result is still refused.

## Canonical form and digest

The canonical form is RFC 8785 JSON of the stored document. The digest is
`<prefix>-sha256:<hex>` over those bytes, or `sha256:<hex>` without a prefix. The
caller supplies the prefix. The `nightfire-json` crate implements the canonical
bytes and digest helpers.

The digest always covers stored content, never the upgraded or read form.

## Reading form

Renderers take a **reading form**, made by Rust from checked content: every block
at its current version and every markdown field replaced by its blocks. It is
wrapped as `{ "read": "nightfire.read@1", "fields": …, "content": … }` so it cannot be
mistaken for stored content. It also lists where each block type present keeps its
child and inline fields, so a renderer never guesses
([rendering](../contracts/format-interfaces.md#rendering)).

It is never stored as content or hashed. The same stored content reads differently
once a product changes a block, or when it is read through a different field. A
host that caches it must use Nightfire's
[cache key](../contracts/format-interfaces.md#the-catalogue), never the content
digest alone.

## Refusals

A refusal lists up to 64 causes, each with a code, a JSON Pointer and a message
that gives the exact fix where there is one: the shape expected, the field to leave
out, the string to write, the styles in their right order. Checking stops at the
first cause in one object and carries on with its siblings. It stops altogether once
a refusal is full. A replacement string over 80 characters is described, never cut
short. Nothing is dropped, retyped or repaired.

| Code | When |
| --- | --- |
| `type_missing`, `type_malformed` | No `type` where a block belongs, or no `schema` on a document; no `@version` |
| `kind_for_type`, `type_for_kind` | The two were swapped |
| `old_envelope` | The 0.x form: `version` and `data` beside `type`, or `blocks` beside `schema` |
| `type_unknown`, `version_newer`, `version_retired` | Not readable here |
| `not_accepted`, `too_few`, `too_many` | A child field's rule |
| `field_unknown`, `field_missing`, `field_invalid` | A field's rule |
| `shorthand_required`, `not_canonical` | A second way to write something |
| `id_missing`, `id_malformed`, `id_duplicate` | An ID rule |
| `reference_missing`, `reference_wrong` | No such ID, or the wrong kind of thing |
| `link_refused` | An address outside `http`, `https`, `mailto`, `tel`, `media`, `/path` and `#id` |
| `markdown_html`, `markdown_indented`, `markdown_reference`, `markdown_math`, `markdown_image`, `markdown_link_title` | Outside the dialect |
| `table_uneven` | Rows of different widths, or a span that doesn't fit |
| `depth_exceeded`, `limit_exceeded` | See limits |
| `upgrade_failed`, `upgrade_invalid`, `upgrade_changed_ids`, `upgrade_lost_block` | A fault in the type's own step: it stopped, its result broke that version's declaration, it changed IDs, or an original block is missing, repeated or where no block can go |

Strict JSON refusals, such as a duplicate key, keep their existing `core.*`
codes and gain a message. A product's own rules use its own prefix.

**Backslashes.** JSON gives a single backslash its own meaning, so TeX in a stored
file doubles each one: `"\\frac{1}{2}"`. `"\("` is not valid JSON, and the refusal
says to double it. `"\frac"` and `"\beta"` are valid JSON for a control character and
the rest of the word, so the refusal of that character says the same. `"\times"`
holds a tab, which is allowed, so TeX with a tab gets a warning.

**Warnings** never block a save. They have the same form as a cause, and checked
content carries up to 64.

| Code | When |
| --- | --- |
| `markdown_marker` | Paired `**`, `__` or backticks, `](`, `\(`, or a line starting `# `, `- ` or `1. `, in plain text |
| `newline` | A newline in plain text |
| `tex_tab` | A tab in TeX, with its position |
| `tex_dollar` | An unescaped `$` in TeX, with its position. Write `\$` |
| `image_undescribed` | An image with neither `alt` nor `decorative` |
| `markdown_dollars` | `$$` displays literally outside code and maths |

TeX warnings apply to inline maths, `math@1` and formulas inside Markdown fields.
They keep the text as written.

## Limits

| Limit | Value |
| --- | ---: |
| Document size | 8 MiB |
| Block depth, counting only blocks | 32 |
| JSON depth | 256 |
| Blocks in one document | 20,000 |
| Blocks in one child field | 1,024 |
| Parts in one field | 1,024 |
| Pieces in one inline field | 512 |
| Characters in one plain string | 16,384 |
| Characters in one code, TeX or markdown field | 262,144 |
| Columns in one table | 1,024 |

A declaration may lower a limit and never raise it. The same limits apply again
after upgrading and to parsed markdown. JSON depth is 256 because one block level
can use six containers, as a table does.

## Examples

**1. A page.** A product's page body may leave out images; a product whose
document accepts them could put one in a cell.

```json
{ "schema": "demo.page@1", "body": [
  { "type": "heading@1", "level": 2, "text": "Join a club" },
  { "type": "paragraph@1", "text": ["Read ", { "link": "/safeguarding", "text": "our policy" }, " first."] },
  { "type": "list@1", "ordered": true, "start": 3, "items": ["Find a dojo", "Book a visit"] },
  { "type": "table@1", "rows": [
    { "cells": [{ "header": "column", "body": ["Grade"] }, { "header": "column", "body": ["Badge"] }] },
    { "cells": ["5th kyu", { "body": [{ "type": "list@1", "items": ["Yellow", "One stripe"] }] }] },
    { "cells": ["Ungraded", {}] }] }] }
```

**2. A quiz question**, with a product's own root and block

```json
{ "schema": "demo.question@2", "id": "q-1", "marks": 1,
  "parts": [{ "id": "part-1", "body": [
    "Should goodwill be amortised?",
    { "type": "demo.pick@1", "id": "choice", "label": "Answer choice",
      "presentation": "radio", "min": 1, "max": 1,
      "options": [{ "id": "opt-1", "label": "Yes" }, { "id": "opt-2", "label": "No" }] }] }] }
```

**3. The old XML comparison.** `<slot id="primary">` becomes a child field. Which
token is correct lives only in the private key.

```json
{ "type": "demo.compare@1", "id": "c1", "primary": ["Lorem ipsum…"],
  "tokens": [{ "id": "7ddc", "label": "Left correct answer" }, { "id": "19e9", "label": "Right correct answer" }] }
```

**4. Three custom blocks nested in each other**

```json
{ "schema": "demo.lesson@1", "body": [
  { "type": "demo.steps@1", "steps": [{ "title": "Compare", "body": [
    { "type": "demo.columns@1", "id": "c1", "stem": ["Lorem ipsum."], "columns": [
      { "id": "left", "title": "Left", "body": [{ "type": "demo.tip@1", "text": "Nested three deep" }] },
      { "id": "right", "title": "Right", "body": ["Plain"] }] }] }] }] }
```

**5. The tip moves to `@2`.** Example 4 stays as stored, with the same digest.
The reading form of its tip is:

```json
{ "type": "demo.tip@2", "tone": "note", "body": ["Nested three deep"] }
```

**6. A block nobody declared**

```json
{ "schema": "demo.lesson@1", "body": [
  "Before",
  { "type": "quote@1", "body": [{ "type": "demo.hologram@4", "beam": 7 }] }] }
```

```json
{ "causes": [{ "code": "nightfire.type_unknown", "pointer": "/body/1/body/0",
  "detail": "No block type is called demo.hologram." }], "truncated": false }
```

The server refuses to save, publish or render the document. An editor opens it
with the block kept whole
([unknown blocks](../contracts/format-interfaces.md#blocks-the-editor-cannot-edit)).

**7. A markdown field and its blocks**

```json
{ "answer_body": "Gross profit is $40, so:\n\n\\[m = \\frac{40}{200}\\]\n\n![Margin chart](media:0190f3aa)" }
```

```json
["Gross profit is $40, so:",
 { "type": "math@1", "tex": "m = \\frac{40}{200}" },
 { "type": "image@1", "media": "0190f3aa", "alt": "Margin chart" }]
```

**8. Long forms where a string is required**

```json
{ "body": [{ "type": "paragraph@1", "text": "Plain" }] }
```

`nightfire.shorthand_required` at `/body/0`: "Write this paragraph as the string
"Plain"."

```json
{ "type": "table@1", "rows": [{ "cells": [{ "body": ["Tax due"] }, { "body": ["£40"], "align": "right" }] }] }
```

The same code at `/rows/0/cells/0`: "Write this as the string "Tax due"." The second
cell has a setting, so it stays an object.
