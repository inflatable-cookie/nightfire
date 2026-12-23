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
   `data-sizing` with no style; see [starter block fields](../domain/content-format.md#starter-blocks).
4. **Appearance is entirely the consumer's.**
5. **Custom components own their appearance.** Renderers and maths components
   supply their own elements. Nightfire gives each block its hook and leaves
   styling to the host.

## Editor themes

Editor components load `ts/src/styles.css` themselves. The public
`./styles.css` export stays available and is optional for consumers. Renderers
carry no tokens or Poodle dependency.

The 18 public `--nightfire-*` names are editor overrides. Set them on any
ancestor, including `:root`. Nightfire leaves them unset, so loading the
stylesheet before or after an override has the same result. Consumer CSS that
reads one of these properties needs its own declaration or fallback.

Each override has one fallback chain in `ts/src/styles.css`. The stylesheet
resolves private `--_nf-*` values at each editor surface: `NightfireEditor` and
`MarkdownEditorSurface`. Each chain uses the inherited public override first.
Colour chains then use the local Poodle property. The final fallback is the
built-in value. A wrapper with `data-theme` or an inline custom theme can
therefore style an editor independently of the page. The mappings use
properties available in Poodle 0.4.4 through 0.8.3.

- `--nightfire-bar-top` is how far down the page the editor's toolbar sticks. Set
  it to the height of a host's own fixed header.
- `--_nf-palette-shadow-color` is the shadow under the insert menu and the
  floating style buttons. It is private, because border colours may be light in
  dark themes.
- Plain paragraphs have no box. Other blocks have a 1px subtle border, so nesting
  shows. A block with the focus gets the focus colour round it and a tint of the
  selection colour.
- An editor's classes and markup are private. The attributes a host may target
  are `data-nightfire-editor` on the editor and `data-nightfire-block="<name>"`
  on each block that isn't part of a run of text.

`PROVENANCE.md` traces the built-in values.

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
