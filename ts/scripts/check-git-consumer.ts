import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { prepareDisposableWorkspace, runRustTool } from "./rust-route";

const kind = process.argv[2];
if (kind !== "cargo") {
  throw new Error("usage: bun ts/scripts/check-git-consumer.ts cargo");
}

// A published crate is consumed over https, whatever transport the developer
// happens to push with.
function normalizePublicGitUrl(remote: string): string {
  return remote
    .replace(/^ssh:\/\/git@github\.com\//, "https://github.com/")
    .replace(/^git@github\.com:/, "https://github.com/");
}

const status = Bun.spawnSync(["git", "status", "--porcelain"], { stdout: "pipe" });
if (status.exitCode !== 0 || status.stdout.toString().trim()) {
  throw new Error("Git-consumer proof requires a clean exact repository head");
}
const head = Bun.spawnSync(["git", "rev-parse", "HEAD"], { stdout: "pipe" });
if (head.exitCode !== 0) {
  throw new Error("git rev-parse HEAD failed; the consumer proof needs an exact head");
}
const revision = head.stdout.toString().trim();
const origin = Bun.spawnSync(["git", "remote", "get-url", "origin"], { stdout: "pipe" });
if (origin.exitCode !== 0) {
  throw new Error("origin Git URL is required for consumer proof");
}
const repository =
  process.env.NIGHTFIRE_GIT_URL ?? normalizePublicGitUrl(origin.stdout.toString().trim());
const destination = await mkdtemp(join(tmpdir(), "nightfire-cargo-consumer-"));

try {
  await mkdir(join(destination, "src"));
  await Bun.write(
    join(destination, "Cargo.toml"),
    `[package]\nname = "nightfire-git-consumer"\nversion = "0.0.0"\nedition = "2021"\n\n[dependencies]\nnightfire = { git = "${repository}", rev = "${revision}" }\n`
  );
  await Bun.write(
    join(destination, "src/main.rs"),
    `use nightfire::{children, document, required, Catalogue, FLOW};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let page = document("proof.page").version(1, [required("body", children(FLOW))]);
    let catalogue = Catalogue::starter().document(page).build()?;
    let stored = br#"{"schema":"proof.page@1","body":[{"type":"list@1","items":["ok"]}]}"#;
    let checked = catalogue.check_bytes(stored)?;
    assert!(checked.digest("proof")?.starts_with("proof-sha256:"));
    assert_eq!(checked.walk().len(), 3);
    Ok(())
}
`
  );
  // The disposable consumer is its own Cargo workspace. Route its build and
  // prepare it for Oxide's storage rules, which refuse a workspace whose
  // `target` Git does not ignore.
  await prepareDisposableWorkspace(destination);
  runRustTool(join(destination, "Cargo.toml"), ["cargo", "run", "--quiet"], destination);
  console.log(`cargo Git-consumer proof passed at ${revision}`);
} finally {
  await rm(destination, { recursive: true, force: true });
}
