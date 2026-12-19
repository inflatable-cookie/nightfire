# 053: Known video providers build Nightfire's frame

For `youtube`, `vimeo` and `audioboom`, the video renderer now builds its own
iframe from the stored id instead of returning the pasted `originalEmbed`. It
keeps the stored `originalUrl` only when it is an https embed URL on that
provider's own host and path; HTML entities in the stored attribute are decoded
before validation, so start times and unlisted Vimeo `h=` hashes survive. A
stored provider no longer decides which host renders. `generic` and unknown
providers still sanitize pasted markup unchanged.

Compared with 0.7.0, crafted or Poodle 0.6.1-parsed embeds whose `provider`
names a known provider no longer render pasted markup on another host. The
rebuild also drops the pasted frame's `width`, `height`, `allow`,
`referrerpolicy` and `title` on every known-provider paste: without consumer CSS
the frame falls back to browser default sizing, and a block with no title loses
the accessible name the pasted `title` gave it.
