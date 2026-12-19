# 052: Poodle 0.6

The optional `@inflatable-cookie/poodle-svelte` peer range is now
`>=0.4.4 <0.7`. `check:poodle-floor` covers the lowest supported Poodle.

On Poodle 0.6 a pasted `<iframe>` from a known provider is stored differently:

- YouTube and Audioboom: earlier versions stored the whole markup as
  `originalUrl`, and the renderer built its own frame from the id. 0.6 stores
  the `src` as `originalUrl`, plus `originalEmbed`, `width`, `height` and
  `embedType`, and the renderer outputs the pasted markup, sanitized.
- Vimeo player: earlier versions stored it as `generic` with `originalEmbed`.
  0.6 stores it as `vimeo`. The rendered markup is the pasted markup on both.

The video editor now refills its input with the pasted markup rather than the
address inside it.

Rendering on Bun older than 1.5.0 with `jsdom` 31.1.0 or later throws
`undiciInterceptors.decompress is not a function`. This predates this change.
Use Bun 1.5.0 or later, or override `jsdom` to `31.0.1`. Node is unaffected.
