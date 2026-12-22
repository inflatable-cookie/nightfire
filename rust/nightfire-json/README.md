# nightfire-json

Nightfire's JSON primitives. Use `json::parse_strict` to admit original bytes
with explicit limits and a numeric policy. Use `canonical::canonical_bytes`
for RFC 8785 serialization and `canonical::domain_digest` for SHA-256 with an
optional caller-supplied prefix. The `number` and `text` modules expose safe
integer and Unicode scalar helpers. The `refusal` module provides bounded
diagnostics with stable `core.*` codes and RFC 6901 pointers.

The source and test vectors come from Praxis at
`4aad53417cb7f296b2ec23305d55eb9303fa686a`. The vectors ship in the crate so its
tests run from the unpacked archive. Reader cases in the copied refusal vectors
are exercised in the source repository.

## Dependencies

- `serde` and `serde_json` read and write JSON and diagnostic values.
- `serde_stacker` grows the native stack during depth-limited JSON admission.
- `serde_jcs` writes canonical JSON, `sha2` computes SHA-256, and `hex` encodes
  and decodes digest bytes.
- `serde_jcs` 0.2.0, `sha2` 0.11.3, and `serde_json` 1.0.157 match the source
  lockfile and are pinned in the crate's dependency requirements.

MIT. See [LICENSE](LICENSE).
