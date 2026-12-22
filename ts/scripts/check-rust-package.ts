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
    name: "nightfire",
    fixtureRoot: root,
    fixtures: ["fixtures/wire/v1/nightfire-values.json"]
  },
  {
    name: "nightfire-json",
    fixtureRoot: join(root, "rust/nightfire-json"),
    fixtures: ["json-admission", "canonical-digest", "whitespace", "refusal-and-diff"].map(
      (name) => `fixtures/vectors/${name}.json`
    )
  }
];
const destination = await mkdtemp(join(tmpdir(), "nightfire-crate-"));

try {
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

  for (const { name, fixtureRoot, fixtures } of packages) {
    runRustTool(workspaceManifest, ["cargo", "package", "-p", name, "--locked"]);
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
    runRustTool(join(packageRoot, "Cargo.toml"), ["cargo", "test", "--locked"], packageRoot);
    console.log(
      `Cargo package proof passed: unpacked ${name} ${version} tests consume its fixtures`
    );
  }
} finally {
  await rm(destination, { recursive: true, force: true });
}
