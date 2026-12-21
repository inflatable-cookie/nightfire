import { afterAll, afterEach, beforeAll, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { flushSync, tick } from "svelte";
import { render, waitFor } from "../render";

import fixture from "../../../fixtures/wire/v1/nightfire-values.json";
import "../../src/editor-registrations";
import NightfireEditor from "../../src/NightfireEditor.svelte";
import MarkdownEditorSurface from "../../src/markup/MarkdownEditorSurface.svelte";
import SlashCommandPalette from "../../src/SlashCommandPalette.svelte";

// ProseMirror reads geometry when scrolling selection into view; jsdom has no layout.
const emptyRect = {
  top: 0,
  left: 0,
  bottom: 0,
  right: 0,
  width: 0,
  height: 0,
  x: 0,
  y: 0,
  toJSON() {}
};
for (const proto of [
  Node.prototype,
  (globalThis as { Range?: { prototype: object } }).Range?.prototype
].filter(Boolean)) {
  if (typeof (proto as { getClientRects?: unknown }).getClientRects !== "function") {
    (proto as { getClientRects: () => Array<unknown> }).getClientRects = () => [];
  }
  if (typeof (proto as { getBoundingClientRect?: unknown }).getBoundingClientRect !== "function") {
    (proto as { getBoundingClientRect: () => typeof emptyRect }).getBoundingClientRect = () =>
      emptyRect;
  }
}

const POODLE_CORE_DIST = "node_modules/@inflatable-cookie/poodle-core/dist";
const CSS_FILES = [
  join(POODLE_CORE_DIST, "tokens/generated/css/poodle-tokens.css"),
  join(POODLE_CORE_DIST, "styles/block-editor.css"),
  join(POODLE_CORE_DIST, "styles/markdown-editor.css"),
  join(POODLE_CORE_DIST, "styles/rich-text.css"),
  join(POODLE_CORE_DIST, "styles/text-input.css"),
  join(POODLE_CORE_DIST, "styles/select.css"),
  "ts/src/styles.css"
];

const corePayload = fixture.values.find((entry) => entry.name === "core-payloads")!.value;

function blockOf(type: string) {
  const found = corePayload.blocks.find((block) => block.type === type);
  if (!found) {
    throw new Error(`missing core fixture block: ${type}`);
  }
  return structuredClone(found);
}

function hasBoxShadowRing(style: CSSStyleDeclaration): boolean {
  // jsdom reports unset box-shadow as "none" or "currentcolor none".
  return style.boxShadow !== "" && !/\bnone\b/.test(style.boxShadow);
}

function hasOutlineRing(style: CSSStyleDeclaration): boolean {
  return style.outlineStyle !== "none" && Number.parseFloat(style.outlineWidth) > 0;
}

function ringsOnChain(
  start: Element
): Array<{ element: Element; shadow: boolean; outline: boolean }> {
  const rings: Array<{ element: Element; shadow: boolean; outline: boolean }> = [];
  for (
    let node: Element | null = start;
    node && node !== document.body;
    node = node.parentElement
  ) {
    const style = getComputedStyle(node);
    const shadow = hasBoxShadowRing(style);
    const outline = hasOutlineRing(style);
    if (shadow || outline) {
      rings.push({ element: node, shadow, outline });
    }
  }
  return rings;
}

function focusElement(target: HTMLElement): void {
  target.focus();
  flushSync();
}

function expectedFocusColor(): string {
  const probe = document.createElement("div");
  probe.setAttribute("data-nightfire-editor-tokens", "");
  probe.style.borderTopColor = "var(--_nf-color-focus)";
  document.body.append(probe);
  const color = getComputedStyle(probe).borderTopColor;
  probe.remove();
  return color;
}

function resolveCssColor(value: string): string {
  const probe = document.createElement("div");
  probe.style.backgroundColor = value;
  document.body.append(probe);
  const color = getComputedStyle(probe).backgroundColor;
  probe.remove();
  return color;
}

let styleTag: HTMLStyleElement | null = null;
const touchedRootVars = [
  "--poodle-recipe-block-editor-fill",
  "--poodle-recipe-block-editor-toolbar-fill",
  "--poodle-recipe-markdown-editor-toolbar-fill",
  "--poodle-recipe-block-editor-block-fill",
  "--poodle-recipe-block-editor-active-block-fill",
  "--poodle-border-width-focus",
  "--poodle-typography-body-family",
  "--nightfire-color-focus"
];

beforeAll(() => {
  styleTag = document.createElement("style");
  styleTag.textContent = CSS_FILES.map((file) => readFileSync(file, "utf8")).join("\n");
  document.head.append(styleTag);
});

afterEach(() => {
  for (const name of touchedRootVars) {
    document.documentElement.style.removeProperty(name);
  }
  delete document.documentElement.dataset.poodleInputModality;
});

afterAll(() => {
  styleTag?.remove();
  styleTag = null;
});

describe("editor polish computed styles", () => {
  it("frames blocks without clipping and keeps the active block on its resting fill", async () => {
    const view = render(NightfireEditor, {
      name: "body",
      schema: corePayload.schema,
      modeOverride: "single",
      value: { schema: corePayload.schema, blocks: [blockOf("markdown")] }
    });

    const editorShell = view.container.querySelector(".poodle-block-editor")!;
    const block = view.container.querySelector(".poodle-block-editor__block")!;
    const content = view.container.querySelector(".poodle-block-editor__content")!;
    const textarea = view.container.querySelector<HTMLTextAreaElement>(
      "textarea.poodle-md-editor__textarea"
    )!;

    const restStyle = getComputedStyle(block);
    const restBg = restStyle.backgroundColor;
    expect(getComputedStyle(editorShell).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(restStyle.borderTopWidth).toBe("1px");
    expect(restStyle.borderTopLeftRadius).toBe("10px");
    expect(restStyle.overflow).toBe("visible");
    expect(getComputedStyle(content).overflow).toBe("visible");

    // Simulate Poodle marking the block active while editing.
    block.classList.add("poodle-active");
    focusElement(textarea);
    await tick();

    const activeStyle = getComputedStyle(block);
    expect(activeStyle.backgroundColor).toBe(restBg);
    // Ensure it never collapses to Poodle's grey selection fill.
    expect(activeStyle.backgroundColor).not.toBe(
      resolveCssColor("var(--poodle-style-selection-itemFill)")
    );
  });

  it("shares one tinted fill and hairline across block, markdown and rich-text toolbars", async () => {
    const mdView = render(NightfireEditor, {
      name: "md",
      schema: corePayload.schema,
      modeOverride: "single",
      value: { schema: corePayload.schema, blocks: [blockOf("markdown")] }
    });
    const rtView = render(NightfireEditor, {
      name: "rt",
      schema: corePayload.schema,
      modeOverride: "single",
      value: { schema: corePayload.schema, blocks: [blockOf("rich_text")] }
    });

    const rtToolbarEl = await waitFor(() => {
      const node = rtView.container.querySelector(".poodle-rich-text-editor__toolbar");
      expect(node).toBeTruthy();
      return node!;
    });

    const blockToolbar = getComputedStyle(
      mdView.container.querySelector(".poodle-block-editor__toolbar")!
    );
    const mdToolbar = getComputedStyle(
      mdView.container.querySelector(".poodle-md-editor__toolbar")!
    );
    const rtToolbar = getComputedStyle(rtToolbarEl);

    expect(blockToolbar.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
    expect(mdToolbar.backgroundColor).toBe(blockToolbar.backgroundColor);
    expect(rtToolbar.backgroundColor).toBe(blockToolbar.backgroundColor);
    expect(blockToolbar.borderBottomWidth).toBe("1px");
    expect(mdToolbar.borderBottomWidth).toBe("1px");
    expect(rtToolbar.borderBlockEndWidth).toBe("1px");
  });

  it("fills top-level writing blocks edge to edge with exactly one focus ring on the block frame", async () => {
    const focusColor = expectedFocusColor();

    // Markdown top-level block.
    const mdView = render(NightfireEditor, {
      name: "md",
      schema: corePayload.schema,
      modeOverride: "single",
      value: { schema: corePayload.schema, blocks: [blockOf("markdown")] }
    });
    const mdBlock = mdView.container.querySelector(".poodle-block-editor__block")!;
    const mdContent = mdView.container.querySelector(".poodle-block-editor__content")!;
    const mdEditor = mdView.container.querySelector(".poodle-md-editor")!;
    const textarea = mdView.container.querySelector<HTMLTextAreaElement>(
      "textarea.poodle-md-editor__textarea"
    )!;

    expect(getComputedStyle(mdContent).paddingTop).toBe("0px");
    expect(getComputedStyle(mdEditor).borderTopWidth).toBe("0px");
    expect(ringsOnChain(textarea)).toHaveLength(0);

    focusElement(textarea);
    const mdRings = ringsOnChain(textarea);
    expect(mdRings).toHaveLength(1);
    expect(mdRings[0]!.element).toBe(mdBlock);
    const focusShadow = getComputedStyle(mdBlock).boxShadow;
    expect(getComputedStyle(mdBlock).borderTopColor).toBe(focusColor);
    expect(hasBoxShadowRing(getComputedStyle(mdBlock))).toBe(true);
    expect(focusShadow).toContain("0.28");
    expect(hasBoxShadowRing(getComputedStyle(mdEditor))).toBe(false);

    // Same ring holds under keyboard input modality.
    document.documentElement.dataset.poodleInputModality = "keyboard";
    expect(ringsOnChain(textarea)).toHaveLength(1);
    expect(getComputedStyle(mdBlock).boxShadow).toBe(focusShadow);
    delete document.documentElement.dataset.poodleInputModality;

    // Drag-over suppresses Nightfire's focus ring so Poodle's drop-target ring stays visible.
    mdBlock.classList.add("poodle-drag-over");
    const dragShadow = getComputedStyle(mdBlock).boxShadow;
    expect(hasBoxShadowRing(getComputedStyle(mdBlock))).toBe(true);
    expect(dragShadow).not.toBe(focusShadow);
    expect(dragShadow).not.toContain("0.28");

    // Rich-text top-level block.
    const rtView = render(NightfireEditor, {
      name: "rt",
      schema: corePayload.schema,
      modeOverride: "single",
      value: { schema: corePayload.schema, blocks: [blockOf("rich_text")] }
    });
    const rtBlock = rtView.container.querySelector(".poodle-block-editor__block")!;
    const rtContent = rtView.container.querySelector(".poodle-block-editor__content")!;
    const rtEditor = rtView.container.querySelector(".poodle-rich-text-editor")!;
    const proseMirror = await waitFor(() => {
      const node = rtView.container.querySelector<HTMLElement>(".ProseMirror");
      expect(node).toBeTruthy();
      return node!;
    });

    expect(getComputedStyle(rtContent).paddingTop).toBe("0px");
    expect(getComputedStyle(rtEditor).borderTopWidth).toBe("0px");
    expect(ringsOnChain(proseMirror)).toHaveLength(0);

    focusElement(proseMirror);
    const rtRings = ringsOnChain(proseMirror);
    expect(rtRings).toHaveLength(1);
    expect(rtRings[0]!.element).toBe(rtBlock);
    expect(getComputedStyle(rtBlock).borderTopColor).toBe(focusColor);
    expect(hasBoxShadowRing(getComputedStyle(rtBlock))).toBe(true);
    expect(hasBoxShadowRing(getComputedStyle(rtEditor))).toBe(false);
  });

  it("rings nested writing editors in an item list without ringing the outer block", async () => {
    const focusColor = expectedFocusColor();
    const itemList = blockOf("item_list") as {
      type: string;
      version: string;
      data: { title?: string; items: Array<{ title?: string; body: Array<unknown> }> };
    };
    itemList.data.items = [
      {
        title: "First",
        body: [blockOf("markdown"), blockOf("rich_text")]
      }
    ];

    const view = render(NightfireEditor, {
      name: "list",
      schema: corePayload.schema,
      modeOverride: "single",
      value: { schema: corePayload.schema, blocks: [itemList] }
    });

    const outerBlock = view.container.querySelector(".poodle-block-editor__block")!;
    const outerContent = view.container.querySelector(".poodle-block-editor__content")!;
    const nestedMd = view.container.querySelector(".underlay-item-list-editor .poodle-md-editor")!;
    const nestedTextarea = nestedMd.querySelector<HTMLTextAreaElement>(
      "textarea.poodle-md-editor__textarea"
    )!;
    const nestedRt = view.container.querySelector(
      ".underlay-item-list-editor .poodle-rich-text-editor"
    )!;
    const nestedProseMirror = await waitFor(() => {
      const node = nestedRt.querySelector<HTMLElement>(".ProseMirror");
      expect(node).toBeTruthy();
      return node!;
    });

    // Item list keeps outer padding and nested editors keep their own 1px frame.
    expect(getComputedStyle(outerContent).paddingTop).not.toBe("0px");
    expect(getComputedStyle(nestedMd).borderTopWidth).toBe("1px");
    expect(getComputedStyle(nestedRt).borderTopWidth).toBe("1px");

    const restOuterBorder = getComputedStyle(outerBlock).borderTopColor;

    // Nested markdown focus.
    focusElement(nestedTextarea);
    const mdRings = ringsOnChain(nestedTextarea);
    expect(mdRings).toHaveLength(1);
    expect(mdRings[0]!.element).toBe(nestedMd);
    expect(getComputedStyle(nestedMd).borderTopColor).toBe(focusColor);
    expect(hasBoxShadowRing(getComputedStyle(outerBlock))).toBe(false);
    expect(getComputedStyle(outerBlock).borderTopColor).not.toBe(restOuterBorder);

    // Nested rich-text focus.
    focusElement(nestedProseMirror);
    const rtRings = ringsOnChain(nestedProseMirror);
    expect(rtRings).toHaveLength(1);
    expect(rtRings[0]!.element).toBe(nestedRt);
    expect(getComputedStyle(nestedRt).borderTopColor).toBe(focusColor);
    expect(hasBoxShadowRing(getComputedStyle(outerBlock))).toBe(false);
  });

  it("gives input blocks no block ring and strengthens only the focused block frame in multi mode", () => {
    const view = render(NightfireEditor, {
      name: "multi",
      schema: corePayload.schema,
      modeOverride: "multi",
      value: {
        schema: corePayload.schema,
        blocks: [blockOf("markdown"), blockOf("image")]
      }
    });

    const [mdBlock, imgBlock] = Array.from(
      view.container.querySelectorAll(".poodle-block-editor__block")
    );
    expect(mdBlock).toBeTruthy();
    expect(imgBlock).toBeTruthy();

    const input = imgBlock!.querySelector<HTMLInputElement>("input:not([type=hidden])")!;
    focusElement(input);

    const rings = ringsOnChain(input);
    expect(rings).toHaveLength(1);
    expect(rings[0]!.element.classList.contains("poodle-text-input")).toBe(true);
    expect(hasBoxShadowRing(getComputedStyle(imgBlock!))).toBe(false);
    expect(getComputedStyle(imgBlock!).borderTopColor).not.toBe(
      getComputedStyle(mdBlock!).borderTopColor
    );
  });

  it("frames and rings standalone MarkdownEditorSurface and keeps disabled state legible", () => {
    const focusColor = expectedFocusColor();
    const view = render(MarkdownEditorSurface, {
      label: "Notes",
      value: "Hello"
    });

    const md = view.container.querySelector(".poodle-md-editor")!;
    const toolbar = view.container.querySelector(".poodle-md-editor__toolbar")!;
    const textarea = view.container.querySelector<HTMLTextAreaElement>(
      "textarea.poodle-md-editor__textarea"
    )!;

    expect(getComputedStyle(md).borderTopWidth).toBe("1px");
    expect(getComputedStyle(toolbar).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
    expect(ringsOnChain(textarea)).toHaveLength(0);

    focusElement(textarea);
    const rings = ringsOnChain(textarea);
    expect(rings).toHaveLength(1);
    expect(rings[0]!.element).toBe(md);
    expect(getComputedStyle(md).borderTopColor).toBe(focusColor);

    const disabledView = render(MarkdownEditorSurface, {
      label: "Notes (disabled)",
      loading: true,
      value: "Hello"
    });
    const disabledMd = disabledView.container.querySelector(".poodle-md-editor")!;
    expect(getComputedStyle(disabledMd).opacity).toBe("0.48");
    expect(getComputedStyle(disabledMd).pointerEvents).toBe("none");
  });

  it("lets consumer --poodle-recipe-* and --nightfire-color-focus overrides win in the cascade", () => {
    const root = document.documentElement.style;
    root.setProperty("--poodle-recipe-block-editor-fill", "rgb(10, 20, 30)");
    root.setProperty("--poodle-recipe-block-editor-toolbar-fill", "rgb(255, 224, 178)");
    root.setProperty("--poodle-recipe-markdown-editor-toolbar-fill", "rgb(200, 230, 201)");
    root.setProperty("--poodle-recipe-block-editor-block-fill", "rgb(225, 245, 254)");
    root.setProperty("--nightfire-color-focus", "rgb(220, 38, 38)");

    const view = render(NightfireEditor, {
      name: "hooks",
      schema: corePayload.schema,
      modeOverride: "single",
      value: { schema: corePayload.schema, blocks: [blockOf("markdown")] }
    });

    const shell = view.container.querySelector(".poodle-block-editor")!;
    const block = view.container.querySelector(".poodle-block-editor__block")!;
    const blockToolbar = view.container.querySelector(".poodle-block-editor__toolbar")!;
    const mdToolbar = view.container.querySelector(".poodle-md-editor__toolbar")!;
    const textarea = view.container.querySelector<HTMLTextAreaElement>(
      "textarea.poodle-md-editor__textarea"
    )!;

    expect(getComputedStyle(shell).backgroundColor).toBe("rgb(10, 20, 30)");
    expect(getComputedStyle(blockToolbar).backgroundColor).toBe("rgb(255, 224, 178)");
    expect(getComputedStyle(mdToolbar).backgroundColor).toBe("rgb(200, 230, 201)");
    expect(getComputedStyle(block).backgroundColor).toBe("rgb(225, 245, 254)");

    // Without an active override, active block still follows the app's block fill.
    block.classList.add("poodle-active");
    expect(getComputedStyle(block).backgroundColor).toBe("rgb(225, 245, 254)");

    // With an explicit active override, the active override wins.
    root.setProperty("--poodle-recipe-block-editor-active-block-fill", "rgb(243, 229, 245)");
    expect(getComputedStyle(block).backgroundColor).toBe("rgb(243, 229, 245)");

    // Existing public --nightfire-color-focus still controls the focus ring.
    focusElement(textarea);
    expect(getComputedStyle(block).borderTopColor).toBe("rgb(220, 38, 38)");
    expect(getComputedStyle(block).boxShadow).toContain("0.28");
  });

  it("follows --poodle-border-width-focus on table cells and --poodle-typography-body-family on slash palette", async () => {
    const tableView = render(NightfireEditor, {
      name: "tbl",
      schema: corePayload.schema,
      modeOverride: "single",
      value: { schema: corePayload.schema, blocks: [blockOf("table")] }
    });
    const cell = tableView.container.querySelector<HTMLElement>(".underlay-table-editor__cell")!;
    focusElement(cell);

    expect(getComputedStyle(cell).outlineWidth).toBe("2px");
    expect(getComputedStyle(cell).outlineOffset).toBe("-2px");

    document.documentElement.style.setProperty("--poodle-border-width-focus", "0.25rem");
    expect(getComputedStyle(cell).outlineWidth).toBe("4px");
    expect(getComputedStyle(cell).outlineOffset).toBe("-4px");

    const customFont = '"Test Body Font", sans-serif';
    document.documentElement.style.setProperty("--poodle-typography-body-family", customFont);
    const paletteView = render(SlashCommandPalette, {
      commands: [{ id: "markdown", type: "markdown", label: "Markdown", description: "Text" }],
      onSelect: () => {}
    });
    flushSync();
    await tick();
    const palette = paletteView.container.querySelector(".underlay-nightfire-slash-palette")!;
    const label = paletteView.container.querySelector(".underlay-nightfire-slash-palette__label")!;
    const input = paletteView.container.querySelector(".underlay-nightfire-slash-palette__input")!;
    const item = paletteView.container.querySelector(".underlay-nightfire-slash-palette__item")!;

    for (const [name, el] of [
      ["palette", palette],
      ["label", label],
      ["input", input],
      ["item", item]
    ] as const) {
      expect(getComputedStyle(el).fontFamily, name).toBe("Test Body Font, sans-serif");
    }

    // Without Poodle's body font token (as on a bare page), it inherits from its parent.
    paletteView.container.style.setProperty("--poodle-typography-body-family", "initial");
    paletteView.container.style.fontFamily = '"Host Fallback", serif';
    for (const [name, el] of [
      ["palette fallback", palette],
      ["label fallback", label],
      ["input fallback", input],
      ["item fallback", item]
    ] as const) {
      expect(getComputedStyle(el).fontFamily, name).toBe("Host Fallback, serif");
    }
  });
});
