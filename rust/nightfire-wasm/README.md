# nightfire-wasm

WebAssembly build of `nightfire` for browser editors.

It compiles the starter blocks and loads any product's `catalogue.json` at
runtime, so products build no WASM of their own. Upgrades and product rules
stay on the server.

Built to `dist/nightfire.wasm` when the npm package is packed, and loaded
through `@inflatable-cookie/nightfire/wasm`. Learner-facing pages must not
import it.
