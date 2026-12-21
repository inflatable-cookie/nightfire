# Styling and restyling

Renderers carry no appearance. Editor chrome ships overridable defaults.

## Rules

1. **Renderers carry no appearance of their own.** No scoped styles, no new CSS
   classes, and no stylesheet that this package owns as a theme surface.
2. A block renderer emits **semantic markup**, a
   **`data-nightfire-block="<type>"`** hook on its root, and data attributes for
   any structural fact a consumer may need to target.
3. **Content-presentational facts belong to the block's data**, for example which
   cell edges carry a border and how a cell is aligned, and are emitted as
   attributes or explicit alignment. Image sizing is a preset emitted as
   `data-sizing` with no style; see [vocabulary](../domain/vocabulary.md#block-data-shapes).
4. **Appearance is entirely the consumer's.** Retained `underlay-*` class
   selectors are extraction artifacts: `PROVENANCE.md` records them as preserving
   extracted markup and style behaviour and as *"not an import, dependency, or
   integration hook"*. Consumers must not rely on them, and this package does not
   style them.
5. **A consumer inline node's output is consumer appearance.** The registered
   renderer returns its own markup and classes, and Nightfire adds no class, no
   style and no typesetting. That includes the escaped fallback hook
   (`[data-nightfire-inline-node]`, `[data-nightfire-inline-fallback]`), which
   the consumer may style in its own stylesheet. Nightfire ships no maths
   markup, MathML or SVG ([vocabulary](../domain/vocabulary.md#consumer-inline-nodes)).

## Editor themes

Editor components load `ts/src/styles.css` themselves. The public
`./styles.css` export stays available and is optional for consumers. Renderers
carry no tokens or Poodle dependency.

The 25 public `--nightfire-*` names are editor overrides. Set them on any
ancestor, including `:root`. Nightfire leaves them unset, so loading the
stylesheet before or after an override has the same result. Consumer CSS that
reads one of these properties needs its own declaration or fallback.

Each override has one fallback chain in `ts/src/styles.css`. The stylesheet
resolves private `--_nf-*` values at each editor surface, including the
standalone slash palette. Each chain uses the inherited public override first.
Colour chains then use the local Poodle property. The final fallback is the
built-in value. A wrapper with `data-theme` or an inline custom theme can
therefore style an editor independently of the page. The mappings use
properties available in Poodle 0.4.4 through 0.8.1.

A ghost Poodle `Select` inside an editor gets one keyboard focus ring, drawn by
a rule in `ts/src/styles.css` on the select's wrapper, the element Poodle 0.8.1
uses. Poodle 0.4.4 to 0.8.0 draw no ring there, and 0.8.1 draws its own, which
the rule overrides with `--_nf-color-focus`. It shows only under Poodle's
keyboard input modality. Radius, width and offset follow Poodle's tokens, with
fallbacks. The rule covers the rich-text text style menu, the block type menu
and any other ghost select inside an editor.

`--_nf-palette-shadow-color` keeps the original translucent shadow on the
slash palette. Border colours control borders and may be light in dark themes.

`PROVENANCE.md` traces the built-in values. The table editor's
`--nightfire-table-columns` is per-instance layout state set inline.

## Proof

`ts/scripts/check-colour-literals.ts` (`check:colour-literals`, in `health`) fails
on a colour literal in an editor or renderer style block or a standalone source
stylesheet other than `ts/src/styles.css`. The keywords `transparent`,
`currentColor` and `inherit` are allowed.
`ts/tests/nightfire/colour-literals.test.ts` checks every fallback chain and
its uses and keeps renderers token-free.

The guard covers colours only, by decision (operator ruling, 2026-09-26). Radii,
spacing and font literals are not tokenised: each new token name would be public
API, and a stray radius causes inconsistency, not illegibility. The guard's name
and message must say it covers colours, so nobody assumes wider coverage.
