# 053: Known video providers build Nightfire's frame

For `youtube`, `vimeo` and `audioboom`, the video renderer now builds its own
iframe from the stored id instead of returning the pasted `originalEmbed`. It
keeps the stored `originalUrl` only when it is an https embed URL on that
provider's own host and path, so start times and unlisted Vimeo `h=` hashes
survive. A stored provider no longer decides which host renders; `generic` and
unknown providers still sanitize pasted markup.

Compared with 0.7.0, crafted or Poodle 0.6.1-parsed embeds whose `provider`
names a known provider no longer render pasted markup on another host.
