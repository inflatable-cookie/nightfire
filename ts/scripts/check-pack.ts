import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";
import { tmpdir } from "node:os";

import { CORE_BLOCK_TYPE_NAMES } from "../src/core-blocks";

const POODLE_CORE = "@inflatable-cookie/poodle-core";
const POODLE = "@inflatable-cookie/poodle-svelte";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function run(command: Array<string>, cwd: string): string {
  const child = Bun.spawnSync(command, { cwd, stdout: "pipe", stderr: "pipe" });
  if (child.exitCode !== 0) {
    throw new Error(
      `${command.join(" ")} failed\n${child.stdout.toString()}\n${child.stderr.toString()}`
    );
  }
  return child.stdout.toString();
}

// Installs the tarball beside the Svelte and Poodle this repository pins, then
// server-renders an editor in Svelte dev mode, as a consumer under `vite dev`.
async function proveServerRender(tarball: string, consumer: string): Promise<void> {
  const manifest: unknown = await Bun.file(resolve(import.meta.dir, "../../package.json")).json();
  const pins =
    isRecord(manifest) && isRecord(manifest.devDependencies) ? manifest.devDependencies : {};
  const { [POODLE]: poodle, svelte } = pins;
  if (typeof poodle !== "string" || typeof svelte !== "string") {
    throw new Error(`package.json must pin devDependencies.svelte and ${POODLE}`);
  }
  await mkdir(consumer);
  await Bun.write(
    join(consumer, "package.json"),
    `${JSON.stringify({
      name: "nightfire-server-render-consumer",
      private: true,
      type: "module",
      overrides: { [POODLE_CORE]: poodle },
      dependencies: {
        "@inflatable-cookie/nightfire": tarball,
        [POODLE]: poodle,
        svelte
      }
    })}\n`
  );
  run(["bun", "install"], consumer);
  const probe = resolve(import.meta.dir, "probe-server-render.ts");
  console.log(run(["bun", "--conditions=development", probe, consumer], consumer).trim());
}

const destination = await mkdtemp(join(tmpdir(), "nightfire-pack-"));
try {
  const packed = Bun.spawnSync([
    "bun",
    "pm",
    "pack",
    "--ignore-scripts",
    "--quiet",
    "--destination",
    destination
  ]);
  if (packed.exitCode !== 0) {
    throw new Error(packed.stderr.toString());
  }
  const filename = packed.stdout.toString().trim().split("\n").at(-1) ?? "";
  const tarball = isAbsolute(filename) ? filename : join(destination, filename);
  const listed = Bun.spawnSync(["tar", "-tzf", tarball]);
  if (listed.exitCode !== 0) {
    throw new Error(listed.stderr.toString());
  }
  const entries = listed.stdout.toString().trim().split("\n");
  for (const required of [
    "package/package.json",
    "package/README.md",
    "package/LICENSE",
    "package/PROVENANCE.md",
    "package/ts/src/core.ts",
    "package/ts/src/NightfireRenderer.svelte",
    "package/ts/src/styles.css",
    "package/ts/src/rich-text.ts",
    "package/fixtures/wire/v1/nightfire-values.json",
    "package/schemas/value.schema.json",
    "package/schemas/block.schema.json",
    "package/schemas/registry.schema.json",
    "package/schemas/strategy.schema.json",
    // One payload schema per declared core block, so a new core block that ships
    // without its schema is caught here rather than at a consumer's migration.
    ...CORE_BLOCK_TYPE_NAMES.map((type) => `package/schemas/blocks/${type}.schema.json`)
  ]) {
    if (!entries.includes(required)) {
      throw new Error(`packed artifact missing ${required}`);
    }
  }
  for (const forbidden of [
    "package/ts/tests/",
    "package/ts/scripts/",
    "package/docs/",
    "package/effigy.toml"
  ]) {
    if (entries.some((entry) => entry.startsWith(forbidden))) {
      throw new Error(`packed artifact leaked ${forbidden}`);
    }
  }
  await proveServerRender(tarball, join(destination, "app"));
  console.log(`pack proof passed: ${entries.length} files, ${Bun.file(tarball).size} bytes`);
} finally {
  await rm(destination, { recursive: true, force: true });
}
