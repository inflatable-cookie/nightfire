# 055: Keep start times and unlisted Vimeo hashes from pasted page links

Recognised `https:` YouTube and Vimeo page links stored in `originalUrl` now
keep a validated start time (`?start=<seconds>` for YouTube, `#t=<seconds>s` for
Vimeo) or unlisted Vimeo hash (`?h=<hash>`) when Nightfire builds the provider's
iframe. The link's host, path and other parameters are never carried over, and
anything with a mismatched id, non-exact path, credentials, port, `http:`
scheme, malformed/huge/negative/duplicate time or invalid/conflicting hash falls
back to the plain id-built frame.

`decodeAttributeEntities` now checks `Object.hasOwn` before looking up named
HTML entities, so inherited property names such as `&constructor;` are left
alone. The Poodle development pin moves to `0.6.2` while the peer range stays
`>=0.4.4 <0.7`. The renderer remains free of Poodle.
