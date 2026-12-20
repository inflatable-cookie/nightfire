### Fixed

- The Rust lockfile no longer pins yanked crates. `serde`, `serde_core` and
  `serde_derive` move from 1.0.229 to 1.0.230, and `pin-project-lite` from
  0.2.18 to 0.2.19. `pin-project-lite` reaches the lockfile only through
  `futures-util` on wasm targets.
- `serde_json` moves from 1.0.154 to 1.0.157, fixing RUSTSEC-2026-0649,
  RUSTSEC-2026-0650 and RUSTSEC-2026-0659. The `serde_json` requirement now
  floors at 1.0.157, so a fresh resolve cannot land on an affected release.
