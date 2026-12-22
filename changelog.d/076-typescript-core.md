- Added `catalogue.json` export and import (`Catalogue::to_data`, `Catalogue::from_data`,
  `Catalogue::from_json`) and the TypeScript/JSON Schema generator (`Catalogue::generate`,
  `Generator`, `nightfire-generate`) to `nightfire`.
- Added the `nightfire-wasm` crate (`dist/nightfire.wasm`, built on pack, not committed)
  and the `@inflatable-cookie/nightfire/wasm` editor loader, plus `@inflatable-cookie/nightfire/format`
  for the generated starter types and `catalogue.json`.
- Removed the npm Git-install proof (`check:git-consumer:npm`); consumers install the
  npm package from npm from 1.0.
