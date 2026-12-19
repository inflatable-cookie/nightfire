// The checkout installs the newest supported Poodle. This runs the Svelte check,
// source type check and component tests against the lowest version the peer
// range still claims, in a temporary copy so the checkout's install and lockfile
// are left alone.
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const POODLE = "@inflatable-cookie/poodle-svelte";
const POODLE_CORE = "@inflatable-cookie/poodle-core";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

async function readManifest(path: string): Promise<Record<string, unknown>> {
  const manifest: unknown = await Bun.file(path).json();
  if (!isRecord(manifest)) {
    throw new Error(`${path} is not a package manifest`);
  }
  return manifest;
}

function readFloor(manifest: Record<string, unknown>): string {
  const peers = manifest.peerDependencies;
  const range = isRecord(peers) ? peers[POODLE] : undefined;
  const floor = typeof range === "string" ? /^>=(\d+\.\d+\.\d+)(?: |$)/.exec(range)?.[1] : null;
  if (!floor) {
    throw new Error(`cannot read a floor from the ${POODLE} peer range ${JSON.stringify(range)}`);
  }
  return floor;
}

function run(command: Array<string>, cwd: string, env: Record<string, string> = {}): void {
  console.log(`$ ${command.join(" ")}`);
  const child = Bun.spawnSync(command, {
    cwd,
    env: { ...process.env, ...env },
    stdout: "inherit",
    stderr: "inherit"
  });
  if (child.exitCode !== 0) {
    throw new Error(`${command.join(" ")} failed`);
  }
}

// Tracked and unignored files, so uncommitted work is checked and installed
// dependencies are not carried across.
async function copyCheckout(from: string, to: string): Promise<void> {
  const listed = Bun.spawnSync(
    ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { cwd: from }
  );
  if (listed.exitCode !== 0) {
    throw new Error(`git ls-files failed\n${listed.stderr.toString()}`);
  }
  for (const file of listed.stdout.toString().split("\0")) {
    const source = join(from, file);
    if (!file || !existsSync(source)) {
      continue;
    }
    const target = join(to, file);
    await mkdir(dirname(target), { recursive: true });
    await cp(source, target, { verbatimSymlinks: true });
  }
}

async function checkFloor(repoRoot: string, copy: string): Promise<void> {
  await copyCheckout(repoRoot, copy);

  const manifestPath = join(copy, "package.json");
  const manifest = await readManifest(manifestPath);
  const floor = readFloor(manifest);
  // poodle-core releases in step with the adapter and would otherwise float up.
  await Bun.write(
    manifestPath,
    `${JSON.stringify(
      {
        ...manifest,
        devDependencies: {
          ...(isRecord(manifest.devDependencies) ? manifest.devDependencies : {}),
          [POODLE]: floor
        },
        overrides: {
          ...(isRecord(manifest.overrides) ? manifest.overrides : {}),
          [POODLE_CORE]: floor
        }
      },
      null,
      2
    )}\n`
  );

  run(["bun", "install"], copy);
  for (const name of [POODLE, POODLE_CORE]) {
    const installed = (await readManifest(join(copy, "node_modules", name, "package.json")))
      .version;
    if (installed !== floor) {
      throw new Error(`expected ${name} ${floor}, installed ${String(installed)}`);
    }
  }

  console.log(`checking against Poodle ${floor}`);
  run(["bun", "x", "svelte-check", "--tsconfig", "ts/tsconfig.json", "--fail-on-warnings"], copy);
  run(["bun", "x", "tsc", "--project", "ts/tsconfig.json", "--noEmit"], copy);
  run(["bun", "ts/scripts/run-test-files.ts", "ts/tests/components", "ts/tests/patterns"], copy, {
    NIGHTFIRE_COMPONENT_TESTS: "1"
  });
  console.log(`Poodle floor check passed: ${floor}`);
}

const repoRoot = resolve(import.meta.dir, "../..");
// The real path, because the Svelte loader refuses a toolchain that resolves
// outside the tree it runs from and the macOS temp directory is a symlink.
const copy = await realpath(await mkdtemp(join(tmpdir(), "nightfire-poodle-floor-")));
try {
  await checkFloor(repoRoot, copy);
} finally {
  await rm(copy, { recursive: true, force: true });
}
