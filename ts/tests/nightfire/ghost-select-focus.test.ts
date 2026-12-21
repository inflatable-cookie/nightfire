import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SOURCE = "ts/src";
const stylesheet = readFileSync(join(SOURCE, "styles.css"), "utf8");
const richText = readFileSync(join(SOURCE, "rich-text/RichTextEditor.svelte"), "utf8");

// The ring is drawn on the element Poodle 0.8.1 outlines, so no supported
// Poodle shows two. The browser proof is in the PR that added the rule; this
// keeps the rule's shape from drifting.
function ghostRule(): string {
  const match = /([^{}]*\.poodle-select\[data-variant="ghost"\]:focus-within)\s*\{([^}]*)\}/.exec(
    stylesheet
  );
  if (!match) {
    throw new Error("styles.css has no ghost select focus rule");
  }
  return `${match[1]}{${match[2]}}`;
}

describe("ghost select focus ring", () => {
  it("is keyboard-only, like Poodle's own", () => {
    expect(ghostRule()).toContain(':root[data-poodle-input-modality="keyboard"]');
  });

  it("outranks Poodle's selector by scoping to the editor", () => {
    expect(ghostRule()).toContain("[data-nightfire-editor-tokens]");
  });

  it("uses the shared focus token and Poodle's geometry with fallbacks", () => {
    const rule = ghostRule();
    expect(rule).toContain("solid var(--_nf-color-focus)");
    expect(rule).toContain("var(--poodle-border-width-focus, 0.125rem)");
    expect(rule).toContain("var(--poodle-focus-outline-offset, 0.125rem)");
    expect(rule).toContain("var(--poodle-radius-control, 0.375rem)");
  });

  it("leaves the trigger without an outline of its own", () => {
    expect(richText).not.toContain("poodle-select__trigger");
    expect(stylesheet).not.toContain("poodle-select__trigger");
  });
});
