import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import acceptedCases from "../../../fixtures/wire/v2/accepted.json";
import refusedCases from "../../../fixtures/wire/v2/refused.json";
import demoCatalogue from "../fixtures/demo-catalogue.json";
import { buildWasm } from "../../scripts/build-wasm";
import { loadSchemasFromDir, schemaAt, validate } from "../../scripts/schema-documents";
import type { SchemaCatalog } from "../../scripts/schema-documents";
import { loadNightfireWasm } from "../../src/wasm";

const repoRoot = resolve(import.meta.dir, "../../..");
const wasmPath = join(repoRoot, "dist/nightfire.wasm");

// Refused cases that JSON Schema 2020-12 cannot express (strict JSON byte rules,
// cross-document IDs/references, depth/byte/block-count limits, table geometry,
// Rust rules, upgrades, control characters, adjacent inline joining, or set/style
// canonical ordering). Everything outside this list MUST be rejected by the
// generated JSON Schema just as Rust rejects it.
const SCHEMA_INEXPRESSIBLE_CODES = new Set([
  "nightfire.id_duplicate",
  "nightfire.reference_missing",
  "nightfire.reference_wrong",
  "nightfire.table_uneven",
  "nightfire.depth_exceeded",
  "nightfire.limit_exceeded",
  "nightfire.upgrade_failed",
  "nightfire.upgrade_invalid",
  "nightfire.upgrade_changed_ids",
  "nightfire.upgrade_lost_block"
]);

const SCHEMA_INEXPRESSIBLE_CASES = new Set([
  // Product / starter cross-field rules and opaque Rust predicates
  "starter rules",
  "a product's own rule",
  "another format's own check",
  "rows with no columns",
  // Control characters inside plain strings / inline text
  "an undoubled backslash that is a JSON escape",
  // Canonical ordering and adjacent-piece joining inside arrays
  "styles and sets out of order",
  "text that has a shorter form",
  // Older versions that upgrade in Rust (not current in catalogue.json)
  "an unknown block is found before any step runs"
]);

let tempDir: string;
let catalog: SchemaCatalog;
let combinedPath: string;

beforeAll(async () => {
  if (!existsSync(wasmPath)) {
    await buildWasm(repoRoot);
  }
  const wasm = await loadNightfireWasm();
  const demo = wasm.loadCatalogue(demoCatalogue);
  const generated = demo.generate();
  demo.dispose();

  tempDir = await mkdtemp(join(tmpdir(), "nightfire-schema-conformance-"));
  const schemasDir = join(tempDir, "schemas");
  await mkdir(schemasDir, { recursive: true });
  await Bun.write(join(schemasDir, "catalogue.schema.json"), generated.combinedSchema);
  for (const [name, content] of Object.entries(generated.blockSchemas)) {
    await Bun.write(join(schemasDir, name), content);
  }
  catalog = await loadSchemasFromDir(schemasDir);
  combinedPath = join(schemasDir, "catalogue.schema.json");
});

afterAll(async () => {
  if (tempDir) {
    await rm(tempDir, { recursive: true, force: true });
  }
});

function validateAgainstDemo(asTarget: string, value: unknown): Array<string> {
  const combined = schemaAt(catalog, "catalogue.schema.json");
  if (asTarget === "document") {
    return validate(catalog, value, combined, combinedPath);
  }
  return validate(catalog, value, { $ref: `#/$defs/field:${asTarget}` }, combinedPath);
}

describe("generated JSON Schema vs Rust checker conformance", () => {
  test("every accepted v2 fixture passes the generated JSON Schema", () => {
    for (const entry of acceptedCases) {
      const errors = validateAgainstDemo(entry.as, entry.content);
      expect(errors, entry.name).toEqual([]);
    }
  });

  test("every schema-expressible refused v2 fixture is rejected by the generated JSON Schema", () => {
    let checkedCount = 0;
    for (const entry of refusedCases) {
      // Raw JSON byte-level cases (syntax, duplicate keys, floats) cannot be represented as JS values.
      if ("json" in entry && typeof entry.json === "string") {
        continue;
      }
      if (SCHEMA_INEXPRESSIBLE_CASES.has(entry.name)) {
        continue;
      }
      const codes = entry.causes.map((cause) => cause.code);
      if (codes.some((code) => SCHEMA_INEXPRESSIBLE_CODES.has(code))) {
        continue;
      }
      checkedCount += 1;
      const errors = validateAgainstDemo(entry.as, entry.content);
      expect(
        errors.length,
        `${entry.name} (${codes.join(", ")}) must fail JSON Schema`
      ).toBeGreaterThan(0);
    }
    expect(checkedCount).toBeGreaterThan(25);
  });
});
