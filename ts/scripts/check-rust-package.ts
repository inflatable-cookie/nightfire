import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { Buffer } from "node:buffer";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { captureRustTool, prepareDisposableWorkspace, runRustTool } from "./rust-route";

function run(command: Array<string>, cwd: string): void {
  const child = Bun.spawnSync(command, {
    cwd,
    env: { ...process.env },
    stdout: "inherit",
    stderr: "inherit"
  });
  if (child.exitCode !== 0) {
    throw new Error(`${command.join(" ")} failed`);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const root = process.cwd();
const manifestRaw: unknown = await Bun.file(join(root, "package.json")).json();
if (!isRecord(manifestRaw) || typeof manifestRaw.version !== "string") {
  throw new Error("package.json must declare a string version");
}
const version = manifestRaw.version;
const workspaceManifest = join(root, "Cargo.toml");
const packages = [
  {
    name: "nightfire-json",
    fixtureRoot: join(root, "rust/nightfire-json"),
    fixtures: ["json-admission", "canonical-digest", "whitespace", "refusal-and-diff"].map(
      (name) => `fixtures/vectors/${name}.json`
    )
  },
  {
    name: "nightfire",
    fixtureRoot: root,
    fixtures: ["accepted", "upgraded", "opened", "refused", "tidied", "markdown"].map(
      (name) => `fixtures/wire/v2/${name}.json`
    )
  }
];
const destination = await mkdtemp(join(tmpdir(), "nightfire-crate-"));

try {
  // A shared Cargo home can supply a stale published copy of a crate instead of
  // the archive just unpacked, so this proof gets its own inside its temp folder.
  process.env.CARGO_HOME = join(destination, "cargo-home");
  await mkdir(process.env.CARGO_HOME, { recursive: true });

  // Oxide owns where a Cargo command writes, so the archive location comes from
  // Cargo's own metadata rather than a target directory this proof picks.
  const metadataRaw: unknown = JSON.parse(
    captureRustTool(workspaceManifest, ["cargo", "metadata", "--no-deps", "--format-version", "1"])
  );
  if (!isRecord(metadataRaw) || typeof metadataRaw.target_directory !== "string") {
    throw new Error("cargo metadata must include a string target_directory");
  }

  const unpacked = join(destination, "unpacked");
  await mkdir(unpacked);

  // Neither crate is on a registry, so Cargo has to package them together for
  // `nightfire` to resolve `nightfire-json`.
  runRustTool(workspaceManifest, ["cargo", "package", "--workspace", "--locked"]);
  for (const { name, fixtureRoot, fixtures } of packages) {
    const archive = `${name}-${version}`;
    const crate = join(metadataRaw.target_directory, "package", `${archive}.crate`);
    if (!(await Bun.file(crate).exists())) {
      throw new Error(`no crate archive at ${crate}`);
    }
    run(["tar", "-xzf", crate, "-C", unpacked], root);

    const packageRoot = join(unpacked, archive);
    for (const fixture of fixtures) {
      const source = await Bun.file(join(fixtureRoot, fixture)).arrayBuffer();
      const packaged = await Bun.file(join(packageRoot, fixture)).arrayBuffer();
      if (!Buffer.from(packaged).equals(Buffer.from(source))) {
        throw new Error(`packaged Cargo fixture differs in ${name}: ${fixture}`);
      }
    }

    // Bind each extracted crate to its own workspace for Oxide's build storage.
    await prepareDisposableWorkspace(packageRoot);
    const manifest = join(packageRoot, "Cargo.toml");
    if (name === "nightfire") {
      // The archive names a registry version of `nightfire-json`. Point it at the
      // archive unpacked beside it, which changes that one entry in the lock.
      const patch = `\n[patch.crates-io]\nnightfire-json = { path = "../nightfire-json-${version}" }\n`;
      await Bun.write(manifest, (await Bun.file(manifest).text()) + patch);
      runRustTool(manifest, ["cargo", "test"], packageRoot);
    } else {
      runRustTool(manifest, ["cargo", "test", "--locked"], packageRoot);
    }
    console.log(
      `Cargo package proof passed: unpacked ${name} ${version} tests consume its fixtures`
    );
  }
} finally {
  await rm(destination, { recursive: true, force: true });
}
