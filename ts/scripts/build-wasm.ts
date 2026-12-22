import { copyFile, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";

import { captureRustTool, runRustTool } from "./rust-route";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Builds `rust/nightfire-wasm` for `wasm32-unknown-unknown` using the size-optimised
 * `wasm` profile and writes the binary to `<root>/dist/nightfire.wasm`.
 */
export async function buildWasm(root = resolve(import.meta.dir, "../..")): Promise<string> {
  const manifest = join(root, "Cargo.toml");
  const metadataRaw: unknown = JSON.parse(
    captureRustTool(manifest, ["cargo", "metadata", "--no-deps", "--format-version", "1"], root)
  );
  if (!isRecord(metadataRaw) || typeof metadataRaw.target_directory !== "string") {
    throw new Error("cargo metadata must include a string target_directory");
  }
  runRustTool(
    manifest,
    [
      "cargo",
      "build",
      "-p",
      "nightfire-wasm",
      "--target",
      "wasm32-unknown-unknown",
      "--profile",
      "wasm",
      "--locked"
    ],
    root
  );
  const built = join(
    metadataRaw.target_directory,
    "wasm32-unknown-unknown",
    "wasm",
    "nightfire_wasm.wasm"
  );
  if (!(await Bun.file(built).exists())) {
    throw new Error(`expected built WASM at ${built}`);
  }
  const distDir = join(root, "dist");
  await mkdir(distDir, { recursive: true });
  const destination = join(distDir, "nightfire.wasm");
  await copyFile(built, destination);
  return destination;
}

if (import.meta.main) {
  const output = await buildWasm();
  const size = Bun.file(output).size;
  console.log(`built WASM: ${output} (${size} bytes, ${(size / 1024).toFixed(1)} KiB)`);
}
