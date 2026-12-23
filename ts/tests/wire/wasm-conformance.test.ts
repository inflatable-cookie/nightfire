import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

import acceptedCases from "../../../fixtures/wire/v2/accepted.json";
import markdownCases from "../../../fixtures/wire/v2/markdown.json";
import openedCases from "../../../fixtures/wire/v2/opened.json";
import refusedCases from "../../../fixtures/wire/v2/refused.json";
import tidiedCases from "../../../fixtures/wire/v2/tidied.json";
import demoCatalogue from "../fixtures/demo-catalogue.json";
import rendererReading from "../fixtures/renderer-reading.json";
import { loadNightfireWasm } from "../../src/wasm";
import type { NightfireCatalogue, NightfireWasm } from "../../src/wasm";

// Refused cases that exercise Rust-only server features (upgrades, product
// rules, opaque validators, custom ID format functions, or older block versions
// that `catalogue.json` does not carry because it describes current versions).
const SERVER_ONLY_REFUSED_CASES = new Set([
  "a product's own rule",
  "malformed IDs",
  "another format's own check",
  "an unknown block is found before any step runs",
  "a step that drops a child",
  "a step that swaps a child for a new one",
  "a step that swaps a child for an identical one",
  "a step that stops",
  "a wrong step the next one would mend",
  "a step that changes an ID",
  "a step that adds an ID",
  "a step hides its blocks in opaque JSON",
  "a step makes a block with a decimal that a later step removes",
  "a step nests too deep and a later step removes it",
  "steps that never finish",
  "a step that takes content past its document's depth"
]);

// Opened cases with a block or document at an older version, for the same reason.
const SERVER_ONLY_OPENED_CASES = new Set([
  "a block where it is not accepted",
  "an unknown block keeps its form while everything around it upgrades",
  "a retired version is kept",
  "a step that stops leaves its block as stored",
  "a failed step inside a block that moves",
  "a step that drops a block is undone",
  "a document that upgrades around a broken block",
  "an outdated document that is wrong itself"
]);

const repoRoot = resolve(import.meta.dir, "../../..");
const wasmPath = join(repoRoot, "dist/nightfire.wasm");

let wasm: NightfireWasm;
let catalogue: NightfireCatalogue;

beforeAll(async () => {
  if (!existsSync(wasmPath)) {
    throw new Error(`missing ${wasmPath}; run \`effigy build:wasm\` first`);
  }
  wasm = await loadNightfireWasm();
  catalogue = wasm.loadCatalogue(demoCatalogue);
});

afterAll(() => {
  catalogue?.dispose();
});

describe("WASM v2 wire conformance", () => {
  test("reports binary size and load time", () => {
    expect(wasm.byteLength).toBeGreaterThan(0);
    expect(wasm.loadTimeMs).toBeGreaterThanOrEqual(0);
  });

  test("accepted.json passes with identical digests, warnings, and idempotent tidy", () => {
    for (const entry of acceptedCases) {
      const checked =
        entry.as === "document"
          ? catalogue.checkDocument(entry.content)
          : catalogue.checkField(entry.as, entry.content);
      if (!checked.ok) {
        throw new Error(`${entry.name}: unexpectedly refused: ${JSON.stringify(checked.refusal)}`);
      }
      expect(checked.stored, entry.name).toEqual(entry.content);
      expect(checked.current, entry.name).toEqual(entry.content);
      expect(checked.digest, entry.name).toBe(entry.digest);
      expect(checked.warnings, entry.name).toEqual(entry.warnings ?? []);

      const tidied =
        entry.as === "document"
          ? catalogue.tidyDocument(entry.content)
          : catalogue.tidyField(entry.as, entry.content);
      expect(tidied, `${entry.name} tidy`).toEqual(entry.content);
    }
  });

  test("tidied.json matches Rust canonicalization and is idempotent", () => {
    for (const entry of tidiedCases) {
      const tidied =
        entry.as === "document"
          ? catalogue.tidyDocument(entry.from)
          : catalogue.tidyField(entry.as, entry.from);
      expect(tidied, entry.name).toEqual(entry.to);
      const twice =
        entry.as === "document"
          ? catalogue.tidyDocument(tidied)
          : catalogue.tidyField(entry.as, tidied);
      expect(twice, `${entry.name} twice`).toEqual(entry.to);
    }
  });

  test("markdown.json matches frozen dialect through field check and parseMarkdown", () => {
    for (const entry of markdownCases) {
      const read = catalogue.readField("demo.markdown", entry.content);
      const parsed = catalogue.parseMarkdown(entry.content);
      if ("blocks" in entry && entry.blocks !== undefined) {
        if (!read.ok) {
          throw new Error(`${entry.name}: readField refused: ${JSON.stringify(read.refusal)}`);
        }
        if (!parsed.ok) {
          throw new Error(
            `${entry.name}: parseMarkdown refused: ${JSON.stringify(parsed.refusal)}`
          );
        }
        expect(read.reading.read, entry.name).toBe("nightfire.read@1");
        expect(read.reading.fields.root, entry.name).toBe("blocks");
        expect(read.reading.content, entry.name).toEqual(entry.blocks);
        expect(parsed.blocks, entry.name).toEqual(entry.blocks);
        const warnings = "warnings" in entry && entry.warnings ? entry.warnings : [];
        expect(read.warnings, entry.name).toEqual(warnings);
        expect(parsed.warnings, entry.name).toEqual(warnings);
      } else {
        expect(read.ok, entry.name).toBe(false);
        expect(parsed.ok, entry.name).toBe(false);
        if (!read.ok && !parsed.ok) {
          expect(read.refusal.causes, entry.name).toEqual(entry.causes);
          expect(parsed.refusal.causes, entry.name).toEqual(entry.causes);
        }
      }
    }
  });

  test("the renderer fixture is a checked server reading form", () => {
    const result = catalogue.readDocument(rendererReading.content);
    if (!result.ok) {
      throw new Error(JSON.stringify(result.refusal));
    }
    expect(result.reading).toEqual({ ...rendererReading, read: "nightfire.read@1" });
  });

  test("refused.json matches Rust causes for every non-server-only case", () => {
    let checkedCount = 0;
    for (const entry of refusedCases) {
      if (SERVER_ONLY_REFUSED_CASES.has(entry.name)) {
        continue;
      }
      checkedCount += 1;
      const result =
        "json" in entry && typeof entry.json === "string"
          ? entry.as === "document"
            ? catalogue.checkDocumentBytes(entry.json)
            : catalogue.checkFieldBytes(entry.as, entry.json)
          : entry.as === "document"
            ? catalogue.checkDocument(entry.content)
            : catalogue.checkField(entry.as, entry.content);
      expect(result.ok, entry.name).toBe(false);
      if (!result.ok) {
        expect(result.refusal.causes, entry.name).toEqual(entry.causes ?? []);
        expect(result.refusal.truncated, entry.name).toBe(false);
      }
    }
    expect(checkedCount).toBeGreaterThan(40);
  });

  test("opened.json matches Rust for every case at current versions", () => {
    let opened = 0;
    for (const entry of openedCases) {
      if (SERVER_ONLY_OPENED_CASES.has(entry.name)) {
        continue;
      }
      opened += 1;
      const result =
        entry.as === "document"
          ? catalogue.openDocument(entry.content)
          : catalogue.openField(entry.as, entry.content);
      expect(result.ok, entry.name).toBe("current" in entry);
      if (result.ok) {
        expect(result.current, entry.name).toEqual(entry.current);
        expect(result.causes, entry.name).toEqual(entry.causes ?? []);
        expect(result.warnings, entry.name).toEqual(entry.warnings ?? []);
      } else {
        expect(result.refusal.causes, entry.name).toEqual(entry.causes ?? []);
      }
    }
    expect(opened).toBeGreaterThan(10);
  });
});
