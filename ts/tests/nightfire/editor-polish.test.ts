import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SOURCE = "ts/src";
const stylesheet = readFileSync(join(SOURCE, "styles.css"), "utf8");
const blockEditor = readFileSync(join(SOURCE, "NightfireBlockEditor.svelte"), "utf8");
const tableEditor = readFileSync(join(SOURCE, "layout/TableEditor.svelte"), "utf8");
const slashPalette = readFileSync(join(SOURCE, "SlashCommandPalette.svelte"), "utf8");

function ruleFor(needle: string): string {
  const withoutComments = stylesheet.replaceAll(/\/\*[\s\S]*?\*\//g, "");
  const rules = withoutComments.match(/[^{}]+\{[^{}]*\}/g) ?? [];
  const found = rules.find((rule) => rule.includes(needle));
  if (!found) {
    throw new Error(`styles.css has no rule containing ${needle}`);
  }
  return found.replaceAll(/\s+/g, " ").trim();
}

describe("editor polish styles", () => {
  it("reads Poodle recipe hooks instead of assigning them so app overrides win", () => {
    expect(stylesheet).not.toMatch(/--poodle-recipe-[\w-]+\s*:/);
    expect(ruleFor(".poodle-block-editor {")).toContain(
      "background: var(--poodle-recipe-block-editor-fill, transparent);"
    );
    expect(ruleFor(".poodle-block-editor__toolbar {")).toContain(
      "background: var(--poodle-recipe-block-editor-toolbar-fill, var(--_nf-tint));"
    );
    expect(ruleFor(".poodle-md-editor__toolbar {")).toContain(
      "background: var(--poodle-recipe-markdown-editor-toolbar-fill, var(--_nf-tint));"
    );
    expect(ruleFor(".poodle-rich-text-editor__toolbar {")).toContain(
      "background: var(--_nf-tint);"
    );
  });

  it("keeps the active block on its resting fill across Poodle 0.4.4 and 0.8.x", () => {
    const rule = ruleFor(".poodle-block-editor__block.poodle-active");
    expect(rule).toContain("--poodle-recipe-block-editor-active-block-fill");
    expect(rule).toContain("--poodle-recipe-block-editor-block-fill");
    expect(rule).toContain("--poodle-style-surface-fill");
    expect(rule).toContain("var(--poodle-color-background-elevated) 42%");
    expect(rule).not.toContain("--poodle-style-selection-itemFill");
  });

  it("frames blocks with a stronger border on focus-within and adds no overflow clipping", () => {
    const frame = ruleFor(".poodle-block-editor__block {");
    expect(frame).toContain("border: 1px solid var(--_nf-frame);");
    expect(frame).toContain("border-radius: var(--poodle-radius-surface, 0.625rem);");

    const focusWithin = ruleFor(".poodle-block-editor__block:focus-within");
    expect(focusWithin).toContain("border-color: var(--_nf-color-border-strong);");
    expect(focusWithin).not.toContain("box-shadow");

    expect(stylesheet).not.toMatch(/\boverflow\s*:/);
  });

  it("draws one TextInput-matching writing focus ring for mouse and keyboard", () => {
    const ring = ruleFor(".poodle-md-editor__textarea:focus");
    const [selectors = "", body = ""] = ring.split("{");

    // Works for mouse and keyboard (unlike the ghost Select ring).
    expect(selectors).not.toContain("data-poodle-input-modality");
    // Top-level ring targets direct writing blocks only and yields to drag-over.
    expect(selectors).toContain(".poodle-block-editor__block:not(.poodle-drag-over):has(");
    expect(selectors).toContain(
      '> .underlay-nightfire-editor:is( [data-nightfire-block-type="markdown"], [data-nightfire-block-type="rich_text"] )'
    );
    // Nested editors inside item lists and standalone MarkdownEditorSurface get their own ring.
    expect(selectors).toContain(".underlay-item-list-editor");
    expect(selectors).toContain(".underlay-markdown-editor-root");

    expect(body).toContain("border-color: var(--_nf-color-focus);");
    expect(body).toContain(
      "box-shadow: 0 0 0 var(--poodle-border-width-focus, 0.125rem) color-mix(in srgb, var(--_nf-color-focus) 28%, transparent);"
    );
  });

  it("tags NightfireBlockEditor with its normalised block type for edge-to-edge writing rules", () => {
    expect(blockEditor).toContain("data-nightfire-block-type={currentBlockType}");
  });

  it("sizes table cell outlines from Poodle's focus width token", () => {
    expect(tableEditor).toContain(
      "outline: var(--poodle-border-width-focus, 0.125rem) solid var(--_nf-color-focus);"
    );
    expect(tableEditor).toContain(
      "outline-offset: calc(-1 * var(--poodle-border-width-focus, 0.125rem));"
    );
    expect(tableEditor).not.toContain("outline: 3px");
  });

  it("gives the slash command palette a single body font with inherit fallback", () => {
    expect(slashPalette).toContain("font-family: var(--poodle-typography-body-family, inherit);");
    const inputRule = /\.underlay-nightfire-slash-palette__input\s*\{[^}]*\}/.exec(
      slashPalette
    )?.[0];
    const itemRule = /\.underlay-nightfire-slash-palette__item\s*\{[^}]*\}/.exec(slashPalette)?.[0];
    expect(inputRule).toContain("font-family: inherit;");
    expect(itemRule).toContain("font-family: inherit;");
  });
});
