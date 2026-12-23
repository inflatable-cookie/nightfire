- **Breaking:** replaced the editor. `NightfireEditor` takes a `catalogue` and a 1.0
  `value`, edits blocks nested at any depth, and has one undo history. `ChildField`,
  `InlineField`, `Field`, `Fields` and `getEditor` build a product's own block editors.
- **Breaking:** removed every 0.x module and the exports `.`, `./core`, `./types`,
  `./utils`, `./block-versions`, `./validation`, `./editor-registry`,
  `./validator-registry`, `./editor-registrations`, `./strategies` and `./media-source`,
  with the hand-written `schemas/`. Generated schemas are under `ts/src/generated/`.
- **Breaking:** `MarkdownEditorSurface` takes a `catalogue` for its preview.
  `renderSafeMarkdownPreview` is gone.
- **Breaking:** removed eight editor tokens nothing uses: `--nightfire-radius-md`,
  `-radius-pill`, `-density-gap`, `-font-scale-xxs`, `-font-scale-xs`, `-font-scale-sm`,
  `-button-chip-padding-block` and `-button-chip-padding-inline`. Added
  `--nightfire-bar-top`.
- Added `Catalogue::open` and `open_field`, and `openDocument` and `openField` in
  `./wasm`. An editor can open content that would be refused, and keeps what it can't
  read exactly as stored.
- Removed `marked` and `isomorphic-dompurify`. The npm package has no runtime
  dependencies.
