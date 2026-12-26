# Changelog

All notable Nightfire changes are recorded here. Nightfire follows Semantic
Versioning. `0.1.0` is published on npm and tagged `v0.1.0`; that identity is
immutable.

## [Unreleased]

## [1.0.0] - 2026-12-26

The first stable Nightfire 1.0 release, on npm under `latest` and tagged
`v1.0.0`. It replaces the 0.x content format, editor, renderer and Rust API.
Nothing in 1.0 reads 0.x content, so convert stored content and switch every
reader and writer together. The
[consumer guide](https://github.com/inflatable-cookie/nightfire/blob/v1.0.0/docs/consumer-guide.md)
has the steps.

### Breaking

- **Content format.** Blocks nest at any depth and carry their version in
  `type`, such as `heading@1`. Unknown types, newer versions and the 0.x
  envelope are refused.
- **Rust.** `nightfire` is rewritten around a `Catalogue`, which declares,
  checks, upgrades, tidies and walks content. `NightfireValue`, `BlockData`, the
  registries, strategies, `NightfireMediaLocator` and `compute_block_hash` are
  gone.
- **npm imports.** Removed `.`, `./core`, `./types`, `./utils`,
  `./block-versions`, `./validation`, `./validator-registry`,
  `./editor-registry`, `./editor-registrations`, `./render-registry`,
  `./render-registrations`, `./rich-text`, `./strategies`, `./media-source` and
  the hand-written `schemas/`. What remains is `./editor`, `./renderer`,
  `./markdown`, `./format`, `./wasm` and `./styles.css`.
- **Editor.** `NightfireEditor` takes a `catalogue` and a 1.0 `value`.
  `MarkdownEditorSurface` takes a `catalogue` for its preview, and
  `renderSafeMarkdownPreview` is gone.
- **Renderer.** `NightfireRenderer`, `Blocks` and `Inline` render the reading
  form that Rust's `Checked::read` returns.
- **Markdown.** Raw HTML, indented code, tables without a heading row, link and
  footnote definitions, and link titles are refused.
- **Editor tokens.** Removed eight unused tokens: `--nightfire-radius-md`,
  `-radius-pill`, `-density-gap`, `-font-scale-xxs`, `-font-scale-xs`,
  `-font-scale-sm`, `-button-chip-padding-block` and
  `-button-chip-padding-inline`.
- **Installing.** Install the npm package from npm. Installing it from Git no
  longer works, because the WASM file is built when the package is packed. The
  Rust crates still come from the Git tag.

### Added

- The editor edits nested blocks in place with one undo history, and keeps
  content it can't read exactly as stored. `ChildField`, `InlineField`, `Field`,
  `Fields` and `getEditor` build custom block editors. Opaque fields are read
  with `block.opaque(name)` and written with `store.setOpaque(block, name, json)`,
  with the `Opaque` wrapper exported from `./editor`.
- Rust and the editor run the same checks. `./wasm` loads the checker for
  editors, `./format` has the generated starter types and `catalogue.json`, and
  `nightfire-generate` writes TypeScript types and JSON Schemas from a
  catalogue.
- `nightfire-json` reads JSON strictly and gives canonical bytes and SHA-256
  digests.
- Maths in text and Markdown, with warnings for unescaped dollar signs.
- `--nightfire-bar-top` sets where the editor toolbar sticks.
- The npm package has no runtime dependencies.

### Changed

- Paste from web pages, Word and Google Docs keeps lists, quotes, code, rules
  and tables where the field accepts them. Plain-text paste keeps Markdown
  punctuation as written. Paste leaves out images and other unsupported content,
  and says so. It refuses a very large paste and asks for a smaller section.
- New tables start with cells, and the cursor goes in the first one. A new
  Markdown, Image or Video block puts the cursor in its first field.

### Fixed

- A table with no cells can be repaired. It shows an Add column button.
- The formatting toolbar no longer covers the link address while you edit a link.
- The Add a block control no longer moves under the pointer after you edit rich
  text or a table.
- A table no longer leaves blank space below it while it is not focused. A
  table nested in another table's cell keeps its tools in flow, so it still
  reserves their height. Its tools float below a table while it has focus, in
  one sideways-scrolling row.
- The floating style buttons open below the selection when the block bar
  leaves no room above it, so they no longer cover the bar's bottom row in
  the first block.

### Known limits

- Typing from on-screen keyboards was tested with imitated keys in desktop
  browser engines. It has not been tried on a real phone.
- No screen reader has been tried. The tests check names and roles only.
- No real input method, such as one for Japanese or Chinese, has been tried. The
  tests script composed typing.

## [1.0.0-rc.2] - 2026-12-24

A second test release of 1.0, on npm under the `next` tag. Only the editor changed.
The stored format and the Rust API are the same as in rc.1, so to move from rc.1 you
only change the version, in npm and in Cargo.

### Changed

- Paste from web pages, Word and Google Docs keeps lists, quotes, code, rules
  and tables where the field accepts them. Plain-text paste keeps Markdown
  punctuation as written.
- Paste leaves out images and other unsupported content, and says so. It refuses a very
  large paste and asks for a smaller section.
- New tables start with cells, and the cursor goes in the first one.
- A new Markdown, Image or Video block puts the cursor in its first field.

### Fixed

- A table with no cells can be repaired. It shows an Add column button.
- The formatting toolbar no longer covers the link address while you edit a link.
- The Add a block control no longer moves under the pointer after you edit rich text or a
  table.

### Known limits

The same as rc.1:

- Typing from on-screen keyboards was tested with imitated keys in desktop browser
  engines. It has not been tried on a real phone.
- No screen reader has been tried. The tests check names and roles only.
- No real input method, such as one for Japanese or Chinese, has been tried. The tests
  script composed typing.

## [1.0.0-rc.1] - 2026-12-23

A test release of Nightfire 1.0, on npm under the `next` tag. It replaces the 0.x
content format, editor, renderer and Rust API. Nothing in 1.0 reads 0.x content, so
convert stored content and switch every reader and writer together. The
[consumer guide](https://github.com/inflatable-cookie/nightfire/blob/v1.0.0-rc.1/docs/consumer-guide.md)
has the steps.

### Convert from 0.7

1. Declare your documents and blocks in Rust and export `catalogue.json`.
2. Check out this tag and run `effigy nightfire-convert` over your stored content. It
   leaves the input files alone, checks each result against your catalogue and lists
   what a person must decide.
3. Validate the converted content on your server, then switch the editor, renderer and
   stored content at once.

The converter ships in the repository, not the npm package, and goes when `1.0.0` ships.

### Breaking

- **Content format.** Blocks nest at any depth and carry their version in `type`, such as
  `heading@1`. Unknown types, newer versions and the 0.x envelope are refused.
- **Rust.** `nightfire` is rewritten around a `Catalogue`, which checks, upgrades, tidies
  and walks content. `NightfireValue`, `BlockData`, the registries, strategies,
  `NightfireMediaLocator` and `compute_block_hash` are gone.
- **npm imports.** Removed `.`, `./core`, `./types`, `./utils`, `./block-versions`,
  `./validation`, `./validator-registry`, `./editor-registry`, `./editor-registrations`,
  `./render-registry`, `./render-registrations`, `./rich-text`, `./strategies`,
  `./media-source` and the hand-written `schemas/`. What remains is `./editor`,
  `./renderer`, `./markdown`, `./format`, `./wasm` and `./styles.css`.
- **Editor.** `NightfireEditor` takes a `catalogue` and a 1.0 `value`.
  `MarkdownEditorSurface` takes a `catalogue` for its preview, and
  `renderSafeMarkdownPreview` is gone.
- **Renderer.** `NightfireRenderer`, `Blocks` and `Inline` render the reading form that
  Rust's `Checked::read` returns.
- **Markdown.** Raw HTML, indented code, tables without a heading row, link and footnote
  definitions, and link titles are refused.
- **Editor tokens.** Removed eight unused ones: `--nightfire-radius-md`, `-radius-pill`,
  `-density-gap`, `-font-scale-xxs`, `-font-scale-xs`, `-font-scale-sm`,
  `-button-chip-padding-block` and `-button-chip-padding-inline`.
- **Installing.** Install the npm package from npm. Installing it from Git no longer
  works, because the WASM file is built when the package is packed. The Rust crates still
  come from the Git tag.

### Added

- The editor edits nested blocks in place with one undo history, and keeps content it
  can't read exactly as stored. `ChildField`, `InlineField`, `Field`, `Fields` and
  `getEditor` build your own block editors.
- Rust and the browser run the same checks. `./wasm` loads the checker for editors, and
  `./format` has the generated starter types and `catalogue.json`.
- `nightfire-generate` writes TypeScript types and JSON Schemas from your catalogue.
- `nightfire-json` reads JSON strictly and gives canonical bytes and SHA-256 digests.
- Maths in text and Markdown, with warnings for unescaped dollar signs.
- `--nightfire-bar-top` sets where the editor toolbar sticks.
- The npm package has no runtime dependencies.

### Known limits

- Typing from on-screen keyboards was tested with imitated keys in desktop browser
  engines. It has not been tried on a real phone.
- No screen reader has been tried. The tests check names and roles only.
- No real input method, such as one for Japanese or Chinese, has been tried. The tests
  script composed typing.

## [0.7.8] - 2026-12-21

Every editor looks different after this update.

### Changed

- Each block has a thin rounded frame, and the frame gets stronger while you work inside the block. The active block no longer turns grey.
- The block bar and the markdown and rich-text toolbars have a faint tint with a hairline below.
- Focusing a markdown or rich-text writing area, including `MarkdownEditorSurface`, shows the same ring as Poodle's text inputs.
- Top-level markdown and rich-text blocks fill their frame edge to edge.
- The table's active cell outline follows Poodle's focus width.
- Apps can still set these colours with `--nightfire-color-border-strong`, `--nightfire-color-border-subtle`, `--nightfire-color-text` and `--nightfire-color-focus`, or Poodle's `--poodle-recipe-block-editor-*` and `--poodle-recipe-markdown-editor-toolbar-fill` hooks.
- The Poodle dev pin moves to 0.8.3. The optional peer range stays `>=0.4.4 <0.9`.

### Fixed

- The slash palette uses Poodle's body font throughout, instead of the page's font for its labels.

## [0.7.7] - 2026-12-21

### Changed

- The Poodle dev pin moves to 0.8.1. The optional peer range stays `>=0.4.4 <0.9`.

### Fixed

- The rich-text text style menu shows one keyboard focus ring on Poodle 0.8.1. With 0.7.6 it showed two.
- The block type menu shows a keyboard focus ring on Poodle 0.4.4 to 0.8.0, as it already does on 0.8.1. So does any other ghost `Select` inside an editor.

## [0.7.6] - 2026-12-21

### Changed

- The optional Poodle peer accepts `>=0.4.4 <0.9`, so apps can take Poodle 0.8. The dev pin moves to 0.8.0. On Poodle 0.8, filled buttons, such as the table's active border buttons, lose their shadow.

### Fixed

- The rich-text editor's text style menu shows a focus outline when reached by keyboard, on every supported Poodle. The outline follows `--nightfire-color-focus`.

## [0.7.5] - 2026-12-20

### Changed

- The optional Poodle peer accepts `>=0.4.4 <0.8`, so apps can take Poodle 0.7. The dev pin moves to 0.7.0. Editors look the same on Poodle 0.6.6 and 0.7.0, in light and dark themes.

## [0.7.4] - 2026-12-20

### Changed

- Nightfire builds on Bun 1.5.0. Consumers on older Bun still need the `jsdom` override documented in `README.md`.
- The Poodle dev pin moves to 0.6.6. The optional peer range stays `>=0.4.4 <0.7`.
- `SlashCommandPalette` also calls `onClose` on an outside press, and passes the reason, `"outside"` or `"escape"`. Handlers that take no argument still work.

### Fixed

- The slash command palette closes on an outside press, and its search field and long command names stay inside the panel.
- Slash text dismissed with Escape or an outside press stays closed until it changes. A different slash command in the same block still opens the palette.
- Cancelling a table row, column or merge confirmation returns focus to the control that opened it.
- The Rust lockfile no longer pins yanked crates: `serde`, `serde_core` and `serde_derive` move to 1.0.230, and `pin-project-lite` to 0.2.19.
- The Rust crate requires `serde_json` 1.0.157 or later, which fixes RUSTSEC-2026-0649, RUSTSEC-2026-0650 and RUSTSEC-2026-0659.

### Known issues

- Server-rendering editors under `vite dev` crashes on Poodle 0.4.16 to 0.6.5 with `Cannot read properties of undefined (reading 'Symbol(filename)')`. Use Poodle 0.6.6. Production builds are not affected.

## [0.7.3] - 2026-12-20

### Changed

- Editors take their colours from the Poodle theme where they sit, in light and dark mode, including a nested `[data-theme]` or custom theme. A `--nightfire-*` override still wins, and the previous values apply when no Poodle theme is loaded. Remove overrides that only matched Poodle's dark theme.
- Editors load their own stylesheet. Importing `@inflatable-cookie/nightfire/styles.css` is now optional and harmless.
- Nightfire no longer defines `--nightfire-*` values on `:root`. All 25 names still work as overrides. CSS of your own that reads one needs its own declaration or a fallback.
- `--nightfire-color-border-strong` no longer recolours the slash palette shadow, which keeps its original colour.

### Fixed

- Editors are readable in dark Poodle themes, and in apps that never imported the stylesheet.

### Known issues

- Poodle 0.4.4's Iceberg theme gives validation text low contrast. Use Poodle 0.6.2, or set `--nightfire-color-danger`.

## [0.7.2] - 2026-12-19

### Changed

- The Poodle dev pin moves to 0.6.2. The optional peer range stays `>=0.4.4 <0.7`.

### Fixed

- Videos pasted as a page link keep their start time (YouTube and Vimeo) and the hash an unlisted Vimeo video needs, for example `vimeo.com/ID/HASH`, `vimeo.com/ID#t=30s` and `youtube.com/watch?v=ID&t=1m5s`. Stored links are fixed when they render; no migration is needed. Nothing else from the link is carried over, and a link with a malformed time or hash, or a different id, renders the plain frame.
- Named HTML entities in a stored embed address no longer match inherited property names such as `&constructor;`.

## [0.7.1] - 2026-12-19

### Changed

- The optional Poodle peer accepts `>=0.4.4 <0.7`; the dev pin moves to 0.6.1. `check:poodle-floor`, part of `validate`, covers the lowest supported Poodle.
- On Poodle 0.6 a pasted YouTube, Vimeo or Audioboom `<iframe>` is stored under its provider with its `src` as `originalUrl`, plus `originalEmbed`, `width`, `height` and `embedType`. Earlier Poodle versions store YouTube and Audioboom markup whole as `originalUrl`, and Vimeo players as `generic`.
- The video renderer always builds its own frame for `youtube`, `vimeo` and `audioboom`. Start times and the `h=` hash of unlisted Vimeo videos survive when the stored `originalUrl` is that provider's embed address. The pasted `width`, `height`, `allow`, `referrerpolicy` and `title` are dropped, so size the frame in consumer CSS and give the block a title for its accessible name. `generic` and unknown providers still render the pasted markup, sanitized.
- The Effigy task catalog is grouped and described; internal helpers stay runnable by name.

### Fixed

- The video editor refills its input with the pasted embed markup, not the address inside it.

### Security

- An embed stored as `youtube`, `vimeo` or `audioboom` can no longer render a frame from another host. Poodle 0.6.1 can label a crafted `<iframe>` with one of those providers, and `0.7.0` renders its pasted markup. Scripts and `srcdoc` were already stripped.

### Known issues

- Rendering on Bun older than 1.5.0 with `jsdom` 31.1.0 or later throws `undiciInterceptors.decompress is not a function`. Use Bun 1.5.0 or later, or override `jsdom` to `31.0.1`. Node is unaffected. `0.7.0` is affected too.

## [0.7.0] - 2026-11-28

### Changed

- **Breaking:** the Rust workspace MSRV rises from 1.95 to 1.97.1. Rust consumers need rustc 1.97.1 or newer; edition 2021 is unchanged.
- The optional Poodle peer accepts `>=0.4.4 <0.6`; the dev pin moves to 0.5.0.
- Runtime dependencies move to isomorphic-dompurify 4.9.0 and marked 18.3.0. Sanitizer output remains unchanged, pinned by a golden test; DOMPurify resolves to 3.5.0.
- Dev tools move to jsdom 31.0.1, oxlint-config 0.2.0, oxfmt 0.80.0, TypeScript 6.0.3 and Bun 1.4.5. `tsrs` is an explicit dev dependency. Other dependencies and Cargo.lock are refreshed within compatible ranges.

### Fixed

- `check:renderer-consumer` exposes JSDOM's `customElements`, required by Svelte 5.59.

## [0.6.0] - 2026-11-21

**Breaking:** under `0.x` the minor is the breaking boundary, so
`^0.5.0` does not accept `0.6.0`. The npm surface loses five
subpaths, moves `renderSafeMarkdownPreview`, and renames several
helpers; the Rust crate removes two zero-caller APIs and tightens
invariants; stored payloads and locators that relied on lenient
parsing now fail closed. Each entry below names its replacement.
`0.5.0` stays the latest published release until `0.6.0` is tagged
and published.

### Added

- Unit tests for the hardened colour, schema and candidate-manifest
  proofs, and for the test runner refusing a selector that names no
  test file.
- `oxlint` with the Cloudflare shared rule set (`--type-aware`),
  `oxfmt`, and `knip` as devDependencies, wired as
  `effigy check:lint`, `effigy check:fmt` and `effigy check:dead-code`
  inside `validate`.
- `oxlint.config.ts` with each narrow override documented, tooling
  tsconfigs so type-aware linting resolves Bun types for scripts and
  tests without leaking them into `ts/src`, a `knip.json` with the
  proof scripts and test suites as entries, and an `.oxfmtrc.json`
  matching the repository's two-space, no-trailing-comma style.
- `./rich-text` exports `clearRichTextInlineNodeRenderers` next to
  register and unregister, and `./validation` exports the
  `BlockValidator` type.

### Changed

- Root `.` is Svelte-free and no longer re-exports `strategies` or
  `renderSafeMarkdownPreview`. Import `renderSafeMarkdownPreview`
  from `./markdown` and strategies from `./strategies`.
- Registries share one keyed-map helper and expose `unregister` and
  `clear` next to `register`, so tests and hot reloads can retire a
  registration instead of leaking process-global state.
- Registry modules keep Svelte type imports only; the Svelte 4
  class-component union is gone from the editor and render
  registries.
- `BlockVersionSpec` fields are read-only and the default spec is
  frozen.
- `check-exports` runtime-imports every plain-TypeScript subpath.
- `CoreBlockType` is the exact union of the seven core block names
  rather than `string`, so a name that is not declared fails the
  completeness test.
- `./markdown` is documented as a mixed barrel: it carries the
  markdown editor and `renderSafeMarkdownPreview`, so it is not a
  render-only entry point. Renderer-only consumers use `./rich-text`
  or `./renderer`.
- `getBlockEditor` takes `null` or `undefined` as the schema and
  returns the wildcard editor, as `getBlockRenderer` already does.
- `effigy check:types` also type-checks `ts/scripts` and `ts/tests`
  through `ts/tsconfig.tooling.json`. `effigy check` runs
  `svelte-check --fail-on-warnings`.
- `ts/tsconfig.json` enables `noUncheckedIndexedAccess`,
  `verbatimModuleSyntax`, `noImplicitOverride` and
  `noFallthroughCasesInSwitch`. `types: ["bun"]` moved to
  `ts/tsconfig.tooling.json`, so published `ts/src` cannot reference
  a Bun global.
- `check-boundaries` holds the lock to the published runtime closure
  instead of scanning every byte of `bun.lock`. `knip` parses TOML
  with `smol-toml`, which is a dev tool's own dependency.
- `BlockVersions` and `NightfireMediaLocator` fields are private.
  Read them with `current()`, `supported()`, `block_id()` and
  `data_pointer()`; build a `BlockVersions` with
  `BlockVersions::new`, which rejects an empty supported set or one
  that omits `current`. `registerBlockVersions` enforces the same
  rule on the TypeScript side and stores a frozen copy.
- `MultiConfig::with_max_blocks` returns
  `Result<MultiConfig, MultiConfigError>` and rejects a maximum below
  the minimum, which includes `0`. Handle the `Result`, for example
  with `?`.
- `Block::VERSIONS` must list at least one version. `active_version`,
  `versions` and `export` panic when it is empty.
- Validation and `StrategyRegistry::validate` need only
  `C: PartialEq`; the registry storage no longer requires `Eq + Hash`
  on the category type. Validation no longer allocates on the happy
  path.
- `SchemaId` implements `Display`, `AsRef<str>` and `Borrow<str>`.
  `BlockData` and `NightfireValue` implement `PartialEq`;
  `NightfireValidationError` implements `PartialEq` and `Eq`.
- Media locators match across Rust and TypeScript. The pointer must be
  non-empty and slash-prefixed, a `#` in the block id is refused, a
  `~` must escape `0` or `1`, an array segment is `0` or a digit
  string without a leading zero, and only an own property resolves.
  `resolveNightfireMediaLocator` validates the locator and finds a
  block nested inside another block's data. Re-key stored locators
  with an empty pointer (`block#`) or a `#` in the block id before
  upgrading.
- A media locator resolves by one rule in both languages: top-level
  blocks answer before nested ones, a nested payload is a block only
  with an `id`, a string `type` and a `data`, and nested traversal
  visits array items in index order and object keys in ascending
  code-point order. A stored locator that pointed at plain payload
  metadata or relied on key insertion order may resolve differently;
  re-key it.
- `coerceNightfireBlock` returns `null` for a string, number, boolean
  or array instead of fabricating an empty block, and treats a
  whitespace-only id as missing. Re-typing a disallowed block to the
  schema default resets its `data` and `version`.
- A raw legacy string whose only possible home (`markdown`) is not an
  allowed type is dropped instead of becoming an empty block of some
  other type.
- `validateNightfireValue` and `prepareNightfireForSave` fail closed
  on a non-object value, a hybrid `{ block, blocks }` envelope, and a
  missing or blank schema. A validator that answers with a primitive,
  an array or a typeless object fails the block instead of replacing
  it with an empty one. Expect validation to drop a value with no
  schema, a hybrid envelope, and a raw string whose type is not
  allowed.
- `validateNightfireValue` resolves the block version a custom
  `BlockValidator` answers with, and a validator that throws fails
  that block closed instead of failing the whole save. A custom
  `BlockValidator` must answer within its type's registered versions:
  a retype to an unregistered type or an unsupported version drops the
  block, and an explicit `version` that is not a string is rejected
  rather than coerced. An envelope whose `blocks` member is not an
  array is rejected rather than coerced to an empty list.
- `normaliseNightfireValue` falls back to the caller's schema when
  the stored one is blank or whitespace.
- `configureNightfireStrategies` and the cache resets clear the
  previous strategy list and error, so a new config cannot inherit
  either. A stale refetch that fails keeps the cached list, so
  `ensure()` and the store agree. `cacheTtl: 0` means "never cache"
  instead of needing `cacheTtl: -1`.
- A schema-specific block label now beats the wildcard label, and
  registering the same `(schema, type)` again updates its label.
- A slower strategies fetch can no longer overwrite a newer
  `refresh()` or `invalidate()`. An empty strategy list is cached
  like any other answer.
- `createStableId` replaces the module counter behind element ids
  with a per-call random token, so concurrent SSR requests in one
  process share no request state.
- A blank slash-command `label` no longer erases the default label,
  and a caret past the end of the value is clamped before matching.
- `package.json` `sideEffects` names `**/editor.ts` and
  `**/render.ts`, so a `layout/render.ts` import is no longer
  tree-shaken away.
- `sanitizeSvgHtml` drops `style` attributes and `<style>` elements.
  An icon that relied on inline `style` or an embedded stylesheet
  must use presentation attributes or the consumer's own stylesheet.
- A `table` cell flagged as a header renders as `<th>` inside a body
  row, not only in an all-header group. The `item_list` renderer
  forwards `value` to its child renderers, as `NightfireRenderer`
  does.
- Markdown sanitization runs through one shared helper for the
  markdown block, table cells and the editor preview.
- The block type picker renders the groups and subcategories that
  `buildGroupedOptions` returns, in that order. It no longer strips a
  `Question - ` prefix from labels or orders subcategories by
  hard-coded names; consumers supply labels and order through
  `groupedOptions`.
- `buildGroupedOptions` orders the three generic categories as `Text`
  (1), `Media` (2), and `Layout` (3).
- Changing a block's type keeps its `id` and resets `data` and
  `version`, for top-level, field and item-list child blocks alike.
  A slash command keeps the `id` of the block it was typed into, and
  focus lands in the editor that inserted the block.
- The QA proofs fail closed where they used to pass over a blind
  spot. `check-boundaries` guards every `<block>/editor.ts` and
  reports a runtime `svelte` import wherever it sits; it also checks
  the root `.` export against Svelte and `./strategies`, checks
  `Cargo.lock` against the forbidden list, and bundles the public
  `validation` and `renderer` entries. `check-colour-literals` treats
  a `var(--...)` name as a token and sees `color-mix()` with a literal
  argument. The schema validator refuses a keyword it cannot enforce
  and compares `enum`, `const` and `uniqueItems` by value. The schema
  validator applies a `$ref` target and the keywords beside it, and
  accepts array-form `type` such as `["string", "null"]`.
- The block payload schemas state what the renderers already assume:
  cell alignment is one of the documented values or null,
  `item_list.intro` is a string or null, and `video` width and height
  are at least 1. A payload that wrote an arbitrary alignment string
  now fails validation, so a consumer republication of stored block
  data should expect those values to be refused.
- The npm release proofs share one candidate-manifest reader and hash
  with `node:crypto` instead of a `shasum` subprocess. A manifest read
  back is structure-checked by name and a flag passed without a value
  is refused. `verify-npm-candidate` refuses an unknown or repeated
  flag, and reports a flag followed by another flag as `--flag
  requires a value`.
- `check-renderer-consumer` takes the Svelte version from
  `devDependencies.svelte` and imports the renderer entries through
  the package export map.
- Pin the Rust toolchain to 1.100.0 with `rustfmt` and `clippy`
  components. The crate's Rust 1.95 MSRV and edition 2021 are
  unchanged.
- `AGENTS.md` records the `hill-climb` standing quality gate: rubric,
  verified floor at `7297392` (7.5/10 overall; 8/10 except TS editors
  and shell at 7.5/10), worker rating rule, reviewer send-back rule.

### Fixed

- A strategy that sets only `allowed_types` now rejects a block whose
  type is not listed. It previously accepted every type. Check every
  strategy that sets only `allowed_types`: any stored block type
  missing from that list is now rejected.
- `coerce_block_versions` resolves every block before it changes any,
  so a failure leaves the value unchanged instead of half-upgraded.
- `NightfireMediaLocator::new` and `parse` reject a block id that
  contains `#`, an empty pointer, and a `~` that does not escape `0`
  or `1`.
- `CardinalityMismatch` displays "expected exactly 1 block, got 0"
  rather than Rust Debug syntax.
- A `table` with several sections and no `section` on its rows no
  longer throws a duplicate-key error. A `table` alignment value
  outside the documented sets is dropped, not written into a style
  attribute. A `table` row without `cells` is skipped rather than
  crashing the renderer.
- A `video` embed id is percent-encoded, so a crafted id cannot break
  out of the `src`. A `video` block title containing `$&` is written
  literally, and a pasted frame's own `title` is kept. A `video`
  whose markup is only whitespace after sanitizing renders
  `data-embed-state="inert"`, not `"ready"`.
- A rich-text `colspan`, `rowspan` or `orderedList` `start` that is not
  a positive integer is dropped, so `NaN`, `Infinity`, zero or
  negative values never reach HTML. Spans above the HTML limits (1000
  columns, 65534 rows) are dropped too.
- An unknown rich-text container with empty `content` keeps its
  (empty) children instead of showing a fallback label. A node with an
  empty `type` emits nothing. A rich-text `data:image/svg+xml` image
  is dropped; only png, jpeg, gif, webp and avif data URLs are
  admitted. A rich-text link with `target="_blank"` gets
  `rel="noopener noreferrer"`.
- An `image` or `download_card` whose media source throws, or resolves
  without a URL, renders inert instead of throwing. A
  `download_card` link admits only relative, `http`, `https` and
  `blob` URLs. A markdown child inside an `item_list` item renders
  through the markdown renderer, as it does at the top level.
- Table span editing, standalone editor identity, picker handling,
  input ids and video state synchronization in the block editors,
  with the table grid extracted into `table-model.ts`.
- Clearing a `table` caption now removes `caption` from `block.data`
  instead of restoring the previous value.
- `NightfireEditor` with `required` now checks structural emptiness,
  so a mounted draft block with no content yet is preserved rather
  than overwritten.
- `ImageEditor`, `DownloadCardEditor`, and
  `createRichTextImageRequest` guard `mediaSource.resolve()` and
  `pick()` with `try/catch` and require a non-blank `url` before
  using a resolved media entry.
- `DownloadCardEditor` keys file rows by unique `media_id` (index
  fallback only on duplicates) so externally authored blocks with
  duplicate `media_id` entries do not throw `each_key_duplicate` and
  removing a row no longer remounts survivors.
- `ItemListEditor` and `TableEditor` clear pending confirmation
  dialogs whenever items, rows, or columns change so a non-modal
  `alertdialog` cannot act on a stale index.
- `NightfireEditor` focuses editing controls (`textarea`,
  `[contenteditable="true"]`, `input`, `select`) before falling back
  to `button` after inserting a block via slash commands.
- `VideoEditor` reconciles incoming `embed` updates structurally
  (`provider`, `id`, `originalUrl`, `originalEmbed`) instead of by
  object identity, so parents that clone `value` in `onChange` do not
  overwrite the URL input mid-edit. It falls back to `originalEmbed`
  when `originalUrl` is absent, so reloading embeds authored from
  pasted `<iframe>` markup populates the input.
- `NightfireFieldBlockShell` strips synthetic
  `nightfire-unsaved-block-*` fallback ids before forwarding block
  updates, letting `prepareNightfireForSave` assign persistent `nf_*`
  ids.
- `TableEditor` clamps selection anchor coordinates alongside focus
  coordinates when `block` shrinks externally, clears editing mode on
  cell focus, and adds `justify` and `baseline` alignment options
  matching the table schema. Its span reader caps `colspan` at 1000
  and `rowspan` at 65534, matching the renderer. `table-model.ts`
  clamps a stored `rowspan` to the rows the table actually has and
  caps the slots one cell can allocate, and reads the largest row end
  with a loop instead of a `Math.max(...)` spread.
- `TableEditor` lands on column 0 of the row it appends when Tab leaves
  the last cell, so the next Tab walks the new row instead of
  appending another. Ctrl/Cmd+Shift+S on an unsplittable cell is a
  no-op that neither emits a block nor clears a pending confirmation.
- `NightfireEditor` closes the slash palette on structural block
  changes while a content edit keeps it open, resets
  `lastSchemaMismatchReported` when the mismatch clears or the schema
  changes, and initialises a required empty value once the strategy
  has settled, emitting it through `onChange` for controlled callers
  without `bind:value`. The required message is a `role="alert"`.
  It re-initialises a required value when the `schema` prop changes.
- `NightfireBlockEditor` keys the mounted editor by block id and
  type, so a sibling block of the same type mounts without the
  previous block's local state; it keeps the mounted editor when an
  id-less block mints its first `nf_*` id, drops the legacy
  `{ block }` unwrap, and drops the unnecessary
  `render-registrations` side-effect import.
- `NightfireEditor` verifies the slash-command target block still
  exists and has `type === "markdown"` before applying a slash
  command.
- `MarkdownEditorSurface` renders its label text as a plain element
  instead of wrapping the toolbar, textarea and preview in one
  `<label>`.
- The block editors that copy a block id (`RichTextEditor`,
  `ImageEditor`, `VideoEditor`, `DownloadCardEditor`,
  `MarkdownEditor`) read `block?.id`, so a missing block no longer
  throws.
- Focus after a slash command lands in the editor that inserted the
  block, not in a sibling editor on the same page. Retitling an item
  list on an empty block writes `items: []`, so the saved payload
  stays schema-valid. Item-list buttons are native buttons again, and
  item-list controls are styled. The field editor reloads its strategy
  when `schema` changes, falling back to the registry defaults on a
  failed fetch instead of an unhandled rejection. Stored blocks get
  their ids when the editor takes a value, so blocks no longer
  remount on every keystroke.
- `ItemListEditor` keys child blocks by their id, so moving or
  removing a sibling no longer remounts the editors that did not
  change, and typing the list title clears a pending item-removal
  confirmation like an item title edit does. Outer items are keyed by
  object identity, and a pending removal dialog is dropped when the
  list shrinks past its item.
- `ImageEditor` drops invalid out-of-enum `sizing` values when editing
  other fields, and ignores a pending `mediaSource.pick()` result
  after unmount so `onChange` never fires post-teardown.
- `SlashCommandPalette` keeps keyboard focus on the combobox, exposes
  `role="combobox"` with `aria-expanded` on the search input, and
  tracks the focused option with `aria-activedescendant`, so Enter can
  no longer activate a row other than the one the user is on.
- `ImageEditor`, `DownloadCardEditor`, `VideoEditor` and `TableEditor`
  give their `TextInput`s explicit `ariaLabel`s matching their
  placeholders.
- `toggleHeaderRow` skips a row or cell the layout no longer has
  instead of reading through it.
- Media locator code-point comparison treats a missing character as
  code point zero rather than asserting it exists.
- Proof scripts and tests guard regex captures, spawn output, schema
  lookups and indexed test data instead of asserting them present.
  The boundary check strips comments before it reads imports, so a
  doc-comment example cannot trip it. The colour-literal check no
  longer names a hyphenated word such as `red-pulse`, or a CSS math
  function such as `tan(45deg)`, as a colour. `run-test-files` exits 1
  when a child test process ends without an exit code, and
  `check-git-consumer` stops when `git rev-parse HEAD` fails.
- `readNpmPublicationAuthority` refuses a `null` or array
  `npmPublication` with the same message as an absent one.
- The CI MSRV override is fixed, and the boundary,
  renderer-consumer, schema, CLI flag, and colour-literal proofs are
  strengthened.
- Scope the Cargo workspace version match to `[workspace.package]`,
  reuse the comment-aware import reader for the forbidden-package
  scan, keep the render catalog out of the block-editor module set in
  the boundary proof, await Svelte 5 async unmount before the next
  component test starts, and exit nonzero when a sanitization child is
  signal-killed.
- Reject malformed explicit block versions, guard synchronous
  strategy fetch failures, validate version registrations and content
  checkers, keep media lookup paths on the same nested-block rule, and
  fall back from blank schema default types.
- The 25ms sleep after each component test is gone; cleanup flushes
  Svelte instead.

### Removed

- **Breaking:** the `./block-editor`, `./block-ids`,
  `./block-registration`, `./core-blocks` and `./media-locator`
  subpaths. Reach block ids and media locators through `./core`,
  `./validation` or `.` instead.
- **Breaking:** `renderSafeMarkdownPreview` moved from `.` to
  `./markdown` (root `.` is now Svelte-free; a one-line import
  update).
- **Breaking:** `writeNightfireToFormData` (use
  `writePreparedNightfireToFormData`), `coerceBlockVersion` (use
  `resolveBlockVersion`), the `NightfireDraftValue` alias (use
  `NightfireValue`), and the duplicate `NightfireBlockDefinition`,
  `NightfireTypeOption` and `BlockTypeOptionLike` interfaces (use
  `SchemaDefinition` and `BlockTypeOption` from
  `./editor-registry`). `ts/src/block-editor.ts`,
  `ts/src/block-registration.ts` and the `registerNightfireBlock(s)`
  helpers in `./editor` are gone; no consumer called them.
- **Breaking:** the duplicate `SchemaMismatchInfo` type (import from
  `./editor`), the always-null `fallbackSchemaId` argument, the
  unused `removeBlock` and `moveBlock` helpers, write-only editor
  state, unused mode arguments, the duplicate random id generator in
  the Poodle adapter, and the unused `onBlockContextChange` prop from
  `NightfireMultiBlockItem`.
- **Breaking:** the leaked app-specific question-prefix stripping and
  hard-coded question subcategories in the block type picker.
  Consumers supply labels and order via `groupedOptions`.
- **Breaking:** the tightened `schemas/blocks/{table,item_list,video}.schema.json`
  (cell alignment enum, `intro` string-or-null, `video` dimensions
  minimum 1).
- `resolve_block_implementation` and
  `NightfireMediaLocator::find_block`. Neither had a caller.
- The test-only `ts/tests/vitest.ts` shim. Tests import `bun:test`
  directly, and registry tests retire registrations with `clear*`.
- Stale and duplicate tests: dead `@vitest-environment` pragmas, XSS
  cases already covered by the sanitization suite, a `MediaKind`
  constant echo, a duplicate v1 envelope rejection, and mocked
  catalog-loading tests now checking real registrations against
  `CORE_BLOCK_TYPE_NAMES`.
- `runCargo` in `rust-route.ts`, which had no caller. The duplicate
  `ts/tests/nightfire/validation.test.ts`, covered by
  `validator-registry.test.ts`.
- Internal-only exports `hasContent` (`layout/table-model`) and
  `WILDCARD_SCHEMA` (`registry-map`); neither is reachable from the
  package export map.

## [0.5.0] - 2026-10-25

### Added

- A public `./rich-text` entry point that renders stored ProseMirror documents
  to sanitized HTML and accepts typed, schema-scoped inline-node renderers, so a
  consumer can display its own node (for example `math_inline` with a `latex`
  attribute) inside a sentence. Registrations are exact-scoped to one schema,
  cannot override an admitted built-in node, and compose the node's marks.
  Unregistered or failed custom leaves render a visible escaped fallback; the
  raw serializer stays internal, so no unsanitized path is presented as safe for
  HTML insertion. The editor vocabulary, wire format and emptiness semantics are
  unchanged.

### Changed

- Local Rust development commands run through Oxide, a host-wide build pool that
  owns build output. This is contributor tooling only: no published API, wire
  format, dependency or MSRV change. CI and intentional Cargo proofs still run
  Cargo, and the crate builds by hand.

## [0.4.1] - 2026-09-27

### Changed

- The optional `@inflatable-cookie/poodle-svelte` peer is now the range
  `>=0.4.4 <0.5` instead of exactly `0.4.4`, so a Poodle patch release no
  longer forces a new Nightfire release. Below `1.0` a Poodle minor is the
  breaking boundary and still needs a Nightfire release. The dev dependency
  stays at `0.4.4`.

## [0.4.0] - 2026-09-27

### Removed

- **Breaking:** `@inflatable-cookie/poodle-svelte` is no longer a hard
  dependency. It is an optional peer of editor entry points. A renderer-only
  consumer must not rely on Nightfire installing Poodle.

### Added

- A Poodle-free rich-text renderer that serializes the stored ProseMirror JSON
  vocabulary to semantic HTML and sanitizes it before `{@html}`.
- A Poodle-free video embed renderer that ports Poodle's `renderEmbed`
  allow-list (youtube, vimeo, audioboom, plus pasted `originalEmbed`).
- `check:boundaries` fails if a runtime import reachable from `./renderer`,
  `./render-registrations`, `./core-blocks`, or a block renderer reaches Poodle.
  Type-only imports pass.
- `check:renderer-consumer` installs Nightfire without Poodle and renders every
  core block through the renderer entry points.

### Changed

- Rich-text and video renderers no longer import Poodle at runtime. Editors
  still do.

## [0.3.1] - 2026-09-27

### Added

- Component tests that author each core block through its editor and prove the stored payload against
  the published document and the `core-payloads` representative keys.

### Changed

- Schema proof: each core payload document is checked against a representative
  stored payload in the shared `core-payloads` wire fixture, including optional
  editor-written fields, not against examples local to `check-schemas.ts`.

### Fixed

- The `table` payload document no longer requires `section` on a row. The editor
  omits it on new rows and only round-trips a value it does not author.

## [0.3.0] - 2026-09-27

### Added

- `--nightfire-color-selection`, the slash palette's selected-item colour, so the
  highlight is a named token rather than two literal alphas.

### Changed

- **Breaking:** the `svelte` peer range is now `>=5.56.8 <6`, up from
  `>=5.38.6 <6`, to match Poodle's own Svelte peer. Poodle 0.4.2 already
  required 5.56.8, so a consumer below it had an unmet peer.
- `@inflatable-cookie/poodle-svelte` moves from 0.4.2 to 0.4.4, so a consumer
  already on Poodle 0.4.4 resolves one Poodle copy instead of two.
- `marked` moves from 17.0.6 to 18.0.14, meeting Poodle's `marked ^18.0.9`
  peer. Markdown still passes through the same sanitizer before `{@html}`.
- `check:style-literals` is now `check:colour-literals`. Contributors run it by
  that name through `effigy health`; it still fails only on colour literals.

### Fixed

- The slash command palette renders as light editor chrome instead of a dark
  gradient over the shipped light defaults. Its search input and command labels
  were 1.00:1 and 1.23:1 against the composited background; they now resolve
  through the surface, field, border and text tokens. The multi-block item's
  danger state uses `--nightfire-color-danger` instead of three red literals.
- `effigy health` now runs `check:style-literals`, which fails on a colour
  literal in any `ts/src/**/*.svelte` style block.

## [0.2.0] - 2026-09-18

### Added

- Declared the core block vocabulary in `ts/src/core-blocks.ts`, with a test that
  holds each declared capability and its registration together.
- Core catalog self-registration through `./core-blocks`,
  `./editor-registrations`, and `./render-registrations`.
- Block renderers for `table` and `item_list`.
- The `rich_text` block: a renderer and an editor over Poodle's published,
  feature-gated rich-text surface, its empty checker, and the
  `data-nightfire-block="rich_text"` render hook. The block stores the
  ProseMirror document at `data.document` and enables Poodle's whole admitted
  feature set; the image node stays inert until a media source is registered.
- The `image` block: `{ media_id, alt?, title?, caption?, sizing? }` with a renderer, an editor and an
  empty checker, resolved through the media-source registry. `sizing` is `small | medium | large | full`
  and defaults to natural size; the renderer emits the preset as a data attribute and **no style at all**,
  so appearance stays the consumer's. The rich-text image command appears when a source is registered and
  is absent otherwise.
- The `video` block: `{ embed, title?, caption? }` over Poodle's own `ParsedEmbed`, with a renderer and an
  editor. No provider list, parser or embed shape is defined here, and rendered embed markup passes
  through `sanitizeEmbedHtml` before it reaches `{@html}`.
- Published JSON Schema documents under `schemas/`: `nightfire.value@1`, `nightfire.block@1`,
  `nightfire.registry@1`, `nightfire.strategy@1`, and one payload document per core block type. JSON
  Schema 2020-12, relative `$ref`s only, no consumer vocabulary, shipped in the package and required by the
  pack proof. `check:schemas` holds the set equal to the declared vocabulary and the shared wire fixtures.
- The table editor: a grid with a keyboard model, row and column insertion and removal, a row-level header
  toggle, per-cell alignment, per-edge borders, cell merge and split, and an in-page confirmation before a
  destructive action. `section` is not authored and round-trips unchanged.
- The `item_list` editor: items with an optional title and a body of child blocks, added, removed and
  reordered, with a child type rendering through the registry exactly as it does in the renderer. An item
  removal that would lose content asks first in-page, and `intro` and `variant` round-trip untouched.
- An optional `title` per file on `download_card`, beside the existing `description`.
- The `download_card` block: a renderer, an editor, and an empty checker over
  `{ description?, files: [{ media_id, title?, description? }] }`, with the
  `data-nightfire-block="download_card"` render hook. Rows resolve their
  reference through the media-source registry and render inert and marked when
  no source is registered or a reference is unknown; the card description and
  the author's file titles and descriptions survive.
- The Svelte-free media-source registry, exported as `./media-source`:
  `registerMediaSource({ pick, resolve })` with a synchronous `resolve`, plus
  `MediaKind`. Module-level rather than a Svelte context, so a renderer resolves
  too, and SSR-safe.
- The npm release automation: candidate identity manifest, archive verifier,
  static workflow guard, and OIDC release workflow. Candidate mode has run green;
  the publish half is unexercised until the next release.

### Removed

- **Breaking:** the `media` block type, its editor, its Svelte picker context
  (`createNightfireMediaContext` / `useNightfireMedia`), and the `./media`
  subpath. `MediaKind` moved to `./media-source`. `./media-locator` keeps its own
  subpath, so a consumer that imported locator helpers from `./media` moves them
  to `./media-locator`. There is no alias and no migration.

### Changed

- The exported surface replaces `./media` with `./media-source`; see Removed above.
- The editor default styling was audited: every token now has exactly one declared value with no
  inline `var()` fallback left, `--nightfire-color-focus` is declared (it was referenced and
  missing), and the `--nightfire-*` names are documented in `README.md` as the public override
  surface, with a wrapper-scoped recipe for aligning them to Poodle's variables.
- The `--nightfire-*` values in `ts/src/styles.css` are the editor surfaces' **default appearance layer**,
  and they are overridable defaults: the token **names** are the public API and the values are not. A
  consumer re-declares any of them in the scope that fits, including mapping them onto Poodle's semantic
  variables.

## [0.1.0] - 2026-09-18

### Added

- Standalone Nightfire package extracted from Underlay.
- Framework-free core and validation entry points.
- Explicit renderer, editor, and registry entry points.
- Sanitized markdown rendering and malicious-input proofs.
- Northstar repository documentation and Effigy validation spine.
- Root Cargo workspace and standalone Rust crate `nightfire`.
- Shared Rust/TypeScript wire-fixture, version-sync, packaging, and Git-consumer
  proofs.

### Changed

- Moved TypeScript/Svelte source, tests, scripts, and config under `ts/` while
  preserving the root npm Git-install package and every export subpath.

### Fixed

- Corrected the repository contract: Nightfire owns the Rust crate as well as the
  TypeScript/Svelte package.
