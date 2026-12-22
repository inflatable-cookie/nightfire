import { beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join, resolve } from "node:path";

import { buildWasm } from "../../scripts/build-wasm";
import { loadSchemasFromDir } from "../../scripts/schema-documents";
import { loadNightfireWasm } from "../../src/wasm";
import type { NightfireWasm } from "../../src/wasm";

const repoRoot = resolve(import.meta.dir, "../../..");
const committedDir = join(repoRoot, "ts/src/generated");
const wasmPath = join(repoRoot, "dist/nightfire.wasm");

let wasm: NightfireWasm;

beforeAll(async () => {
  if (!existsSync(wasmPath)) {
    await buildWasm(repoRoot);
  }
  wasm = await loadNightfireWasm();
});

async function listRelativeFiles(root: string, prefix = ""): Promise<Array<string>> {
  const entries = await readdir(join(root, prefix), { withFileTypes: true });
  const files: Array<string> = [];
  for (const entry of entries) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...(await listRelativeFiles(root, rel)));
    } else {
      files.push(rel);
    }
  }
  return files.sort();
}

describe("generated starter files", () => {
  test("committed ts/src/generated matches generator output", async () => {
    const generated = wasm.starter.generate();
    const expected = new Map<string, string>([
      ["catalogue.json", generated.catalogueJson],
      ["types.ts", generated.typesTs],
      ["schemas/catalogue.schema.json", generated.combinedSchema],
      ...Object.entries(generated.blockSchemas).map(([name, content]): [string, string] => [
        `schemas/${name}`,
        content
      ])
    ]);

    const actualFiles = await listRelativeFiles(committedDir);
    expect(actualFiles).toEqual([...expected.keys()].sort());

    for (const [rel, expectedContent] of expected) {
      const actual = await Bun.file(join(committedDir, rel)).text();
      expect(actual, rel).toBe(expectedContent);
    }
  });

  test("generated starter JSON Schemas are valid 2020-12 documents with relative refs", async () => {
    const catalog = await loadSchemasFromDir(join(committedDir, "schemas"));
    // 12 starter blocks + combined catalogue.schema.json
    expect(catalog.documents.size).toBe(13);
    for (const [path, doc] of catalog.documents) {
      expect(doc.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
      expect(typeof doc.$id, path).toBe("string");
    }
  });
});
