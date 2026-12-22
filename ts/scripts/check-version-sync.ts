import { lstat, realpath } from "node:fs/promises";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const manifest: unknown = await Bun.file("package.json").json();
const npmVersion =
  isRecord(manifest) && typeof manifest.version === "string" ? manifest.version : null;
const workspace = await Bun.file("Cargo.toml").text();

// Scope the match to `[workspace.package]`: the first `version = "..."` line
// anywhere in the manifest could belong to a dependency or a patch table.
const workspaceSection = workspace.split(/^\[workspace\.package\]\s*$/m)[1]?.split(/^\[/m)[0];
const cargoVersion = workspaceSection?.match(/^version = "([^"]+)"$/m)?.[1];
if (!cargoVersion) {
  throw new Error("root Cargo workspace version is missing");
}
if (npmVersion !== cargoVersion) {
  throw new Error(`version mismatch: npm ${String(npmVersion)}, Cargo ${cargoVersion}`);
}
for (const name of ["nightfire", "nightfire-json", "nightfire-wasm"]) {
  const crate = await Bun.file(`rust/${name}/Cargo.toml`).text();
  if (
    !crate.split("\n").includes(`name = "${name}"`) ||
    !/^version\.workspace = true$/m.test(crate)
  ) {
    throw new Error(
      `Rust crate ${name} must inherit the workspace version and match its directory name`
    );
  }
}

// `cargo package` needs a version beside the path, and it must be this one.
for (const dep of ["nightfire", "nightfire-json"]) {
  const pinned = workspace.match(new RegExp(`^${dep} = \\{.*version = "=([^"]+)".*\\}$`, "m"))?.[1];
  if (pinned !== cargoVersion) {
    throw new Error(`Cargo.toml must pin ${dep} to =${cargoVersion}, found ${String(pinned)}`);
  }
}

// TypeScript runs v2 through WASM and keeps v1 until stage 4 removes 0.x.
const v2Fixtures = [...new Bun.Glob("*.json").scanSync("fixtures/wire/v2")].map(
  (name) => `fixtures/wire/v2/${name}`
);
const wasmFixtures = v2Fixtures.filter((path) => !path.endsWith("/upgraded.json"));
const consumers: Array<[string, Array<string>]> = [
  ["ts/tests/wire/conformance.test.ts", ["fixtures/wire/v1/nightfire-values.json"]],
  ["ts/tests/wire/wasm-conformance.test.ts", wasmFixtures],
  ["rust/nightfire/tests/wire_conformance.rs", v2Fixtures]
];
for (const [test, fixtures] of consumers) {
  const source = await Bun.file(test).text();
  for (const fixture of fixtures) {
    if (!source.includes(fixture)) {
      throw new Error(`${test} does not consume the shared root fixture ${fixture}`);
    }
  }
}

for (const fixture of v2Fixtures) {
  const cargoFixture = `rust/nightfire/${fixture}`;
  if (!(await lstat(cargoFixture)).isSymbolicLink()) {
    throw new Error(`${cargoFixture} must be a tracked alias, not a second authored copy`);
  }
  if ((await realpath(cargoFixture)) !== (await realpath(fixture))) {
    throw new Error(`${cargoFixture} does not resolve to the shared root fixture`);
  }
}

console.log(
  `version sync passed: npm and Cargo ${cargoVersion}; TypeScript consumes root wire v1, Rust and Cargo packaging root wire v2`
);
