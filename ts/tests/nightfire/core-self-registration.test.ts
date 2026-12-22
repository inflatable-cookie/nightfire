import { describe, expect, it } from "bun:test";
import { CORE_BLOCK_TYPES, CORE_BLOCK_TYPE_NAMES } from "../../src/core-blocks";
import { getBlockEditor, isBlockContentEmpty } from "../../src/editor-registry";

import "../../src/editor-registrations";

describe("nightfire/core self-registration", () => {
  it("declares a vocabulary", () => {
    expect(CORE_BLOCK_TYPE_NAMES.length).toBeGreaterThan(0);
    expect(CORE_BLOCK_TYPE_NAMES).toContain("markdown");
    expect(CORE_BLOCK_TYPE_NAMES).toContain("download_card");
  });

  it("registers an editor for every type that declares one", () => {
    for (const type of CORE_BLOCK_TYPE_NAMES) {
      if (!CORE_BLOCK_TYPES[type].editor) {
        continue;
      }
      expect(getBlockEditor(undefined, type), `editor for ${type}`).not.toBeNull();
    }
  });

  it("answers emptiness for every type that declares a checker", () => {
    for (const type of CORE_BLOCK_TYPE_NAMES) {
      if (!CORE_BLOCK_TYPES[type].emptyChecker) {
        continue;
      }
      expect(typeof isBlockContentEmpty({ type, data: {} }), `checker for ${type}`).toBe("boolean");
    }
  });
});
