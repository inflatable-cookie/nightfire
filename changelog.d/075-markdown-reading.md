- The Rust catalogue checks Markdown fields and `markdown@1`, and the walker
  visits their parsed blocks, links and media.
- `Checked::read` returns the renderer's reading form. `Checked::cache_key`
  includes the catalogue, root declaration and host build ID.
