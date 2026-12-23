# Scripts

Repository scripts are proof helpers invoked through Effigy.

| Script | Purpose |
| --- | --- |
| `browser-proof.ts` | Drives the editor in real browser engines |
| `build-wasm.ts` | Builds `rust/nightfire-wasm` for `wasm32-unknown-unknown` into `dist/nightfire.wasm` |
| `nightfire-convert.ts` | Converts 0.x input files for the candidate. See the [consumer guide](../../docs/consumer-guide.md) |
| `check-boundaries.ts` | Proves dependency, source-graph, and bundle boundaries |
| `check-colour-literals.ts` | Keeps colour literals in `ts/src/styles.css` |
| `check-renderer-consumer.ts` | Installs the package and proves nested server rendering without Poodle or WASM |
| `check-exports.ts` | Proves declared package exports resolve |
| `check-poodle-floor.ts` | Checks and tests against the lowest Poodle the peer range allows, in a temporary copy |
| `check-pack.ts` | Proves the packed package contains the intended files and server-renders an editor in Svelte dev mode |
| `probe-reading-render.ts` | Renders the checked fixture from the installed package with and without the custom component |
| `probe-server-render.ts` | The server render `check-pack` runs inside its installed consumer |
| `check-release-automation.ts` | Asserts the release workflow's structure and mutation guards as text |
| `check-rust-package.ts` | Tests both unpacked Cargo crates and compares their fixtures with source |
| `schema-documents.ts` | JSON Schema loader and validator the generated-schema tests use |
| `check-version-sync.ts` | Proves npm/Cargo version, the `nightfire-json` pin and shared-fixture alignment |
| `check-git-consumer.ts` | Exercises a disposable Cargo Git consumer |
| `npm-admission.ts` | Refuses to certify a candidate from a dirty tree |
| `npm-archive.ts` | Packs once and writes the candidate identity manifest |
| `npm-publication.ts` | Publication authority, candidate manifest and tarball readers the npm proofs share |
| `verify-npm-candidate.ts` | Verifies a candidate archive set against tag, commit, packages and hashes |
| `oxide-rust-runner.sh` | The one Rust route: oxide locally, Cargo in CI or on the explicit escape |
| `rust-route.ts` | Shared route helper for proof scripts that run Cargo |
| `run-test-files.ts` | Runs selected Bun test files with consistent setup |

Use the matching `effigy` task instead of invoking a script directly unless
debugging the script itself.

## Shared Svelte loader

`ts/tests/setup/svelte-plugin.ts` compiles `.svelte` and `.svelte.ts` for the
component tests, `check-boundaries.ts`, `probe-reading-render.ts` and
`probe-server-render.ts`. It
imports TypeScript and `svelte/compiler`, so those proof helpers need
`effigy bootstrap:deps` first. Bun resolves a bare specifier from its global
install cache when `node_modules` is missing, and the cached TypeScript 7 root
export is version metadata only, so the loader refuses a toolchain that resolves
outside this checkout, or a TypeScript without the compiler API, by name instead
of failing inside a component.

## Release proofs

`npm-publication.ts` is the one reader of `release-manifest.json`'s
`npmPublication` authority, and it also owns the candidate identity manifest:
schema name, structure parsing, SHA-256 via `node:crypto`, the
`package/package.json` reader and the archive directory setting.
`npm-admission.ts` requires a clean exact head, `npm-archive.ts` packs once and
writes the manifest, and `verify-npm-candidate.ts` checks the archive set against
the tag, the commit and every recorded hash before any publish. Both archive
scripts use `NIGHTFIRE_NPM_ARCHIVE_OUT`, or `release-artifacts/` by default. A
flag passed without a value, an unknown flag or a repeated flag is refused
rather than ignored.

## Rust route

Every local Cargo command goes through `ts/scripts/oxide-rust-runner.sh`:

```sh
sh ts/scripts/oxide-rust-runner.sh run check --workspace --all-targets --locked
sh ts/scripts/oxide-rust-runner.sh tool rust/nightfire/Cargo.toml -- cargo package --locked
```

`run` routes one Cargo command to `oxide`. `tool` routes a tool that runs Cargo
itself to `oxide exec --manifest-path <manifest> --`, so the command is bound to
one Cargo workspace. `GITHUB_ACTIONS=true` runs Cargo, and
`EFFIGY_OXIDE_ESCAPE=cargo` is the explicit escape for one local invocation.
There is no automatic fallback and no per-selector `:cargo` variant: a missing
or refusing Oxide reports its own error and that escape. `check:git-consumer:cargo`
names the consumer's language, not an escape route.

Oxide places build output in its managed storage, so it refuses a workspace that
is not a Git work tree ignoring `target`. The proofs that build a disposable
workspace (the unpacked crate in `check-rust-package.ts`, the Rust Git consumer
in `check-git-consumer.ts`) prepare it as a throwaway Git work tree for that
reason. Oxide owns those targets, so their output lands in the managed pool and
outlives the temporary directory: reclaiming it is Oxide's job (`oxide clean`),
not the proof's.
