import { describe, expect, it, mock } from "bun:test";
import { blankBlock } from "../../src/editor/blank";
import { Declarations } from "../../src/editor/declarations";
import { edit, lesson, settled } from "../editor";
import demoCatalogue from "../fixtures/demo-catalogue.json";
import { fireEvent, within } from "../render";
import SheetEditor from "../fixtures/SheetEditor.svelte";
import TipEditor from "../fixtures/TipEditor.svelte";
import type { NightfireCatalogue } from "../../src/wasm";

const tip = (...body: Array<unknown>) => ({ type: "demo.tip@2", tone: "note", body });
const click = async (element: Element) => {
  await fireEvent.click(element);
  await settled();
};

async function choose(page: Awaited<ReturnType<typeof edit>>, name: string): Promise<void> {
  const input = page.getByRole("combobox", { name: "Add a block" });
  await fireEvent.input(input, { target: { value: name } });
  await page.press("Enter");
}

/** The names in the insert menu. */
function offered(page: Awaited<ReturnType<typeof edit>>): Array<string | undefined> {
  const menu = page.getByRole("listbox", { name: "Blocks" });
  return within(menu)
    .getAllByRole("option")
    .map((option) => option.textContent?.trim());
}

describe("adding a block", () => {
  it("offers what the field takes, and puts the focus in the new block", async () => {
    const page = await edit(lesson("One"));
    await click(page.getByRole("button", { name: "+ Add a block" }));
    const names = offered(page);
    expect(names).toContain("Quote");
    // A block that only fits in a sentence.
    expect(names).not.toContain("Enter");
    await choose(page, "quo");
    expect(page.body()).toEqual(["One", { type: "quote@1", body: [] }]);
    expect(document.activeElement?.closest("[data-nightfire-frame]")?.ariaLabel).toBe(
      "Quote, 2 of 2, level 1"
    );
    expect(page.editor.check()).toBe(false);
  });

  it("replaces the empty line it was asked for on", async () => {
    const page = await edit(lesson("One", { type: "paragraph@1", text: "" }));
    const lines = page.container.querySelectorAll(".ProseMirror > p");
    page.container.querySelector<HTMLElement>(".ProseMirror")?.focus();
    document.getSelection()?.collapse(lines[1] ?? null, 0);
    await page.press("Slash");
    await choose(page, "rule");
    expect(page.body()).toEqual(["One", { type: "rule@1" }]);
  });

  it("keeps to what a document allows, at any depth", async () => {
    const page = await edit({ schema: "demo.page@1", body: [tip("In")] });
    page.frame("Paragraph, 1 of 1, level 2").focus();
    await page.press("Slash");
    const names = offered(page);
    expect(names).toEqual(["Paragraph", "Heading", "List", "Table", "Quote", "Tip"]);
  });
});

describe("product blocks", () => {
  it("get a form from their declaration, with labels of the host's choosing", async () => {
    const page = await edit(lesson(tip("In")), {
      labels: { "demo.tip": "Hint", "demo.tip.tone": "Mood" }
    });
    expect(page.frame("Hint, 1 of 1, level 1")).toBeTruthy();
    expect(page.getAllByLabelText("Mood").length).toBeGreaterThan(0);
  });

  it("can have an editor of their own, with Nightfire's fields inside", async () => {
    const page = await edit(lesson(tip("In")), { editors: { "demo.tip@2": TipEditor } });
    await click(page.getByRole("button", { name: "Warn" }));
    expect(page.body()).toEqual([{ type: "demo.tip@2", tone: "warning", body: ["In"] }]);
    await page.write("In", 1);
    await page.press("Enter");
    expect(page.body()).toEqual([{ type: "demo.tip@2", tone: "warning", body: ["I", "n"] }]);
  });

  it("show a value another format owns, and keep it", async () => {
    const sheet = { type: "demo.sheet@1", workbook: { sheets: [{ name: "Tides" }] } };
    const page = await edit(lesson(sheet));
    expect(page.body()).toEqual([sheet]);
  });

  it("let a host editor read and write an opaque field", async () => {
    const sheet = { type: "demo.sheet@1", workbook: { sheets: [{ name: "Tides" }] } };
    const page = await edit(lesson(sheet), { editors: { "demo.sheet@1": SheetEditor } });
    const input = page.getByLabelText("Workbook sheet name");
    expect((input as HTMLInputElement).value).toBe("Tides");
    await fireEvent.input(input, { target: { value: "Waves" } });
    expect(page.body()).toEqual([
      { type: "demo.sheet@1", workbook: { sheets: [{ name: "Waves" }] } }
    ]);
    expect(page.editor.check()).toBe(true);
  });
});

describe("media", () => {
  it("asks the host for one, with the role its field declares", async () => {
    const pick = mock(async () => "harbour");
    const page = await edit(lesson({ type: "image@1" }), {
      media: { pick, resolve: (id: string) => ({ url: `/${id}.png`, filename: `${id}.png` }) }
    });
    expect(page.editor.check()).toBe(false);
    await click(page.getByRole("button", { name: /Choose/ }));
    await settled();
    expect(pick).toHaveBeenCalledWith({ role: "image" });
    expect(page.body()).toEqual([{ type: "image@1", media: "harbour" }]);
    expect(page.container.querySelector("img")?.getAttribute("src")).toBe("/harbour.png");
  });
});

describe("a sentence the writing surface can't hold", () => {
  const text = [
    "H",
    { text: "2", styles: ["subscript"] },
    "O ",
    { math: "x^2" },
    { break: true },
    "end"
  ];

  it("is edited as boxes and chips, and only what was edited changes", async () => {
    const page = await edit(lesson({ type: "paragraph@1", text }));
    expect(page.body()).toEqual([{ type: "paragraph@1", text }]);
    const maths = page.getByLabelText("Maths, as TeX");
    await fireEvent.input(maths, { target: { value: "x^3" } });
    const after = text.map((piece) =>
      typeof piece !== "string" && "math" in piece ? { math: "x^3" } : piece
    );
    expect(page.body()).toEqual([{ type: "paragraph@1", text: after }]);
    await click(
      page.container.querySelector('[data-chip="3"] [aria-label="Remove maths"]') as Element
    );
    expect(page.body()).toEqual([
      {
        type: "paragraph@1",
        text: after.filter((piece) => typeof piece === "string" || !("math" in piece))
      }
    ]);
  });

  it("styles a selection, and takes the opposite style away", async () => {
    const page = await edit(lesson({ type: "paragraph@1", text }));
    const box = page.container.querySelectorAll<HTMLTextAreaElement>("textarea[data-start]")[1];
    box?.focus();
    box?.setSelectionRange(0, 1);
    await fireEvent.select(box as Element);
    await click(page.getByRole("button", { name: "Raised" }));
    expect(page.body()).toEqual([
      {
        type: "paragraph@1",
        text: text.map((piece) =>
          typeof piece !== "string" && "styles" in piece
            ? { text: "2", styles: ["superscript"] }
            : piece
        )
      }
    ]);
  });
});

const table = (...rows: Array<unknown>) => ({ type: "table@1", rows });

describe("tables", () => {
  it("Tab walks the cells and adds a row after the last, and Escape leaves", async () => {
    const page = await edit(lesson(table({ cells: ["A", "B"] })));
    await page.write("A", 0);
    await page.press("Tab");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Row 1, column 2");
    await page.press("Tab");
    expect(page.body()).toEqual([table({ cells: ["A", "B"] }, { cells: [{}, {}] })]);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Row 2, column 1");
    await page.press("Shift+Tab");
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Row 1, column 2");
    await page.press("Escape");
    await page.press("Escape");
    expect(page.focused()).toBe("Table, 1 of 1, level 1");
  });

  it("merging keeps every word, and undo splits it again", async () => {
    const start = table({ cells: ["A", "B"] }, { cells: ["C", "D"] });
    const page = await edit(lesson(start));
    await page.write("A", 0);
    await click(page.getByRole("button", { name: "Merge right" }));
    expect(page.body()).toEqual([
      table({ cells: [{ colspan: 2, body: ["A", "B"] }] }, { cells: ["C", "D"] })
    ]);
    page.editor.undo();
    expect(page.body()).toEqual([start]);
  });

  it("repairs a stored table with no cells without marking the new row as a heading", async () => {
    const page = await edit(lesson(table({ cells: [] })));
    await click(page.getByRole("button", { name: "Add column" }));
    expect(page.body()).toEqual([table({ cells: [{}] })]);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Row 1, column 1");
  });

  it("starts a declared table version from its own fields, ids and bounds", () => {
    const custom = {
      ...demoCatalogue,
      blocks: {
        ...demoCatalogue.blocks,
        table: {
          version: 2,
          groups: ["flow"],
          fields: [
            {
              name: "rows",
              required: true,
              kind: {
                kind: "parts",
                min: 1,
                max: 10,
                ids: { required: true },
                fields: [
                  {
                    name: "cells",
                    required: true,
                    kind: {
                      kind: "parts",
                      min: 0,
                      max: 10,
                      ids: { required: true },
                      fields: [
                        {
                          name: "body",
                          kind: { kind: "children", accepts: ["flow"], min: 1, max: 4 }
                        },
                        { name: "note", required: true, kind: { kind: "plain", min: 0, max: 100 } }
                      ]
                    }
                  }
                ]
              }
            }
          ]
        }
      }
    };
    const stub = {
      generate: () => ({ catalogueJson: JSON.stringify(custom) })
    } as unknown as NightfireCatalogue;
    const declarations = Declarations.of(stub);
    expect(blankBlock(declarations, "table@2", new Set())).toEqual({
      type: "table@2",
      rows: [
        {
          id: "row-1",
          cells: [
            { id: "cell-1", note: "" },
            { id: "cell-2", note: "" }
          ]
        },
        {
          id: "row-2",
          cells: [
            { id: "cell-3", note: "" },
            { id: "cell-4", note: "" }
          ]
        }
      ]
    });
  });

  it("lets an app-declared table with zero-minimum cells be given its first cell", async () => {
    const { loadNightfireWasm } = await import("../../src/wasm");
    const wasm = await loadNightfireWasm();
    const custom = {
      ...demoCatalogue,
      blocks: {
        ...demoCatalogue.blocks,
        "demo.grid": {
          version: 1,
          groups: ["flow"],
          fields: [
            {
              name: "rows",
              required: true,
              kind: {
                kind: "parts",
                min: 1,
                max: 10,
                fields: [
                  {
                    name: "cells",
                    required: true,
                    kind: {
                      kind: "parts",
                      min: 0,
                      max: 10,
                      fields: [
                        { name: "text", required: true, kind: { kind: "plain", min: 1, max: 100 } }
                      ]
                    }
                  }
                ]
              }
            }
          ]
        }
      }
    };
    const catalogue = wasm.loadCatalogue(custom);
    const { render } = await import("../render");
    const { NightfireEditor } = await import("../../src/editor");
    const view = render(NightfireEditor, { catalogue, value: lesson() });
    await settled();
    await click(view.getByRole("button", { name: "+ Add a block" }));
    const input = view.getByRole("combobox", { name: "Add a block" });
    await fireEvent.input(input, { target: { value: "grid" } });
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })
    );
    await settled();
    await click(view.getByRole("button", { name: "+ Add cell" }));
    const text = view.getByLabelText("Text");
    await fireEvent.input(text, { target: { value: "A1" } });
    await settled();
    const editor = view.component as unknown as { content(): { body: unknown }; check(): boolean };
    expect(editor.check()).toBe(true);
    expect(editor.content().body).toEqual([
      { type: "demo.grid@1", rows: [{ cells: [{ text: "A1" }] }] }
    ]);
  });
});
