import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Driver, engine } from "./driver";

const page = new Driver();

const richTextCss = readFileSync(
  resolve(
    import.meta.dir,
    "../../../node_modules/@inflatable-cookie/poodle-core/dist/styles/rich-text.css"
  ),
  "utf8"
);

async function openEmpty(): Promise<void> {
  await page.open([]);
}

/** Inserts a block by its visible menu name from an empty document (or via `+ Add a block`). */
async function insertFromMenu(name: string): Promise<void> {
  await page.click("+ Add a block");
  expect(await page.menu()).toContain(name);
  await page.pick(name);
}

/** Saves, optionally checks validity, reloads the exact saved JSON, and asserts round-trip identity. */
async function saveAndReload(expectValid = true): Promise<Record<string, unknown>> {
  const saved = (await page.run(() => window.proof.editor?.content())) as Record<string, unknown>;
  const valid = await page.run(() => window.proof.editor?.check());
  expect(valid).toBe(expectValid);
  await page.run(async (doc) => {
    await window.proof.open(doc);
  }, saved);
  await page.settle();
  const reloaded = await page.run(() => window.proof.editor?.content());
  expect(reloaded).toEqual(saved);
  return saved;
}

type Rect = { top: number; bottom: number; left: number; right: number };

function overlaps(a: Rect | null | undefined, b: Rect | null | undefined): boolean {
  return (
    !!a &&
    !!b &&
    !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom)
  );
}

const makeTable = (withId = true) => ({
  type: "table@1",
  ...(withId ? { id: "t1" } : {}),
  rows: [
    {
      cells: [
        { body: ["Name"], header: "column" },
        { body: ["Value"], header: "column" }
      ]
    },
    { cells: ["Alpha", "One"] }
  ]
});

async function ensureRichCss(): Promise<void> {
  await page.run((css) => {
    if (!document.getElementById("poodle-rich-text-proof")) {
      const style = document.createElement("style");
      style.id = "poodle-rich-text-proof";
      style.textContent = css;
      document.head.append(style);
    }
  }, richTextCss);
}

async function setWidth(width: number): Promise<void> {
  await page.run((w) => {
    const main = document.querySelector("main");
    if (main) {
      main.style.width = `${w}px`;
    }
    window.scrollTo(0, 0);
  }, width);
  await page.settle();
}

/** Positions of the table tools against the table, the next block and the editor. */
async function tablePlace() {
  return page.run(() => {
    const frames = [...document.querySelectorAll("[data-nightfire-frame]")];
    const named: Record<string, Element | null> = {
      table: document.querySelector("table"),
      tools: document.querySelector(".nf-table__tools"),
      frame: frames.find((f) => f.getAttribute("aria-label")?.startsWith("Table")) ?? null,
      next:
        frames.find((f) => f.getAttribute("aria-label")?.startsWith("Paragraph, 2 of 2")) ?? null,
      editor: document.querySelector("[data-nightfire-editor]")
    };
    const rects: Record<string, Rect | null> = {};
    for (const [name, el] of Object.entries(named)) {
      const r = el?.getBoundingClientRect();
      rects[name] = r ? { top: r.top, bottom: r.bottom, left: r.left, right: r.right } : null;
    }
    return {
      rects,
      toolsVis: named.tools ? getComputedStyle(named.tools).visibility : null,
      viewportBottom: window.innerHeight
    };
  });
}

/** Visibility of each table's tools in a table nested inside another table's cell. */
async function nestedTools() {
  return page.run(() => {
    const found: Record<string, string | null> = {};
    for (const tools of document.querySelectorAll(".nf-table__tools")) {
      let depth = 0;
      let frame: Element | null = tools.closest("[data-nightfire-frame]");
      while (frame) {
        depth += 1;
        frame = frame.parentElement?.closest("[data-nightfire-frame]") ?? null;
      }
      found[depth > 1 ? "inner" : "outer"] = getComputedStyle(tools).visibility;
    }
    return found;
  });
}

/** The nested panel's pointer hit, and whether it covers an enclosing cell or its caption. */
async function nestedPanelProbe() {
  return page.run(() => {
    let innerTools: Element | null = null;
    let outerTable: Element | null = null;
    for (const tools of document.querySelectorAll(".nf-table__tools")) {
      const outer = tools.closest(".nf-table-wrap")?.parentElement?.closest(".nf-table");
      if (outer && !innerTools) {
        innerTools = tools;
        outerTable = outer;
      }
    }
    if (!innerTools || !outerTable) {
      return { hit: false, overCell: true, overCaption: true };
    }
    const panel = innerTools.getBoundingClientRect();
    const buttons = [...innerTools.querySelectorAll("button")].filter(
      (each) => each.textContent.trim() === "Row above" && each.checkVisibility()
    );
    const button = buttons[0];
    const r = button?.getBoundingClientRect();
    const at = r ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
    const hit = !!at?.closest("button") && at.textContent.trim() === "Row above";
    let overCell = false;
    const hostCell = innerTools.closest("td, th");
    for (const cell of outerTable.querySelectorAll("td, th")) {
      if (cell === hostCell) {
        continue;
      }
      const c = cell.getBoundingClientRect();
      if (
        !(
          panel.right <= c.left ||
          panel.left >= c.right ||
          panel.bottom <= c.top ||
          panel.top >= c.bottom
        )
      ) {
        overCell = true;
      }
    }
    const captionEl = innerTools
      .closest("[data-nightfire-frame]")
      ?.querySelector("[data-nightfire-fields] > div");
    const cap = captionEl?.getBoundingClientRect();
    const overCaption = cap
      ? !(
          panel.right <= cap.left ||
          panel.left >= cap.right ||
          panel.bottom <= cap.top ||
          panel.top >= cap.bottom
        )
      : true;
    return { hit, overCell, overCaption };
  });
}

/** Rects of a nested table, its in-flow tools, its host cell and the editor. */
async function nestedGap() {
  return page.run(() => {
    let toolsEl: Element | null = null;
    for (const tools of document.querySelectorAll(".nf-table__tools")) {
      if (tools.closest(".nf-table-wrap")?.parentElement?.closest(".nf-table")) {
        toolsEl = tools;
        break;
      }
    }
    const wrap = toolsEl?.closest(".nf-table-wrap");
    const named: Record<string, Element | null> = {
      tools: toolsEl,
      table: wrap?.querySelector("table") ?? null,
      cell: toolsEl?.closest("td, th") ?? null,
      editor: document.querySelector("[data-nightfire-editor]")
    };
    const rects: Record<string, Rect | null> = {};
    for (const [name, el] of Object.entries(named)) {
      const r = el?.getBoundingClientRect();
      rects[name] = r ? { top: r.top, bottom: r.bottom, left: r.left, right: r.right } : null;
    }
    return {
      rects,
      toolsVis: toolsEl ? getComputedStyle(toolsEl).visibility : null
    };
  });
}

/** A table's rects and the top of the text after it, wherever it sits. */
async function tableAndAfter() {
  return page.run(() => {
    const named: Record<string, Element | null> = {
      table: document.querySelector("table"),
      tools: document.querySelector(".nf-table__tools"),
      editor: document.querySelector("[data-nightfire-editor]")
    };
    const rects: Record<string, Rect | null> = {};
    for (const [name, el] of Object.entries(named)) {
      const r = el?.getBoundingClientRect();
      rects[name] = r ? { top: r.top, bottom: r.bottom, left: r.left, right: r.right } : null;
    }
    let afterTop: number | null = null;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n instanceof Text && n.data === "After the table paragraph.") {
        const range = document.createRange();
        range.setStart(n, 0);
        range.setEnd(n, n.data.length);
        afterTop = range.getBoundingClientRect().top;
        break;
      }
    }
    return {
      rects,
      afterTop,
      toolsVis: named.tools ? getComputedStyle(named.tools).visibility : null
    };
  });
}

/** Positions of the style toolbar against the selection line and the block bar. */
async function toolbarPlace(line: number) {
  return page.run((at) => {
    const named: Record<string, Element | null> = {
      tb: document.querySelector(".poodle-rich-text-editor__toolbar"),
      bar: document.querySelector(".nf-bar"),
      where: document.querySelector(".nf-bar__where"),
      line: document.querySelectorAll(".ProseMirror > *")[at] ?? null
    };
    const rects: Record<string, (Rect & { height: number }) | null> = {};
    for (const [name, el] of Object.entries(named)) {
      const r = el?.getBoundingClientRect();
      rects[name] = r
        ? { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height }
        : null;
    }
    const btn = named.tb?.querySelector("button")?.getBoundingClientRect();
    const hit = btn
      ? document.elementFromPoint(btn.left + btn.width / 2, btn.top + btn.height / 2)
      : null;
    return {
      rects,
      tbVis: named.tb ? getComputedStyle(named.tb).visibility : null,
      hitInToolbar: !!hit?.closest(".poodle-rich-text-editor__toolbar")
    };
  }, line);
}

/** How many rows the saved table has, or -1 when there is no table. */
async function tableRowCount(): Promise<number> {
  const saved = (await page.run(() => window.proof.editor?.content())) as
    | { body?: Array<{ rows?: Array<unknown> }> }
    | undefined;
  return saved?.body?.[0]?.rows?.length ?? -1;
}

/** Rows in the table nested in the outer table at (row, col), or -1. */
async function innerRowCount(row = 1, col = 0): Promise<number> {
  const saved = (await page.run(() => window.proof.editor?.content())) as
    | {
        body?: Array<{
          rows?: Array<{
            cells?: Array<{ body?: Array<{ rows?: Array<unknown> }> }>;
          }>;
        }>;
      }
    | undefined;
  return saved?.body?.[0]?.rows?.[row]?.cells?.[col]?.body?.[0]?.rows?.length ?? -1;
}

/** The saved header kind of the table's first cell. */
async function firstCellHeader(): Promise<unknown> {
  const saved = (await page.run(() => window.proof.editor?.content())) as
    | { body?: Array<{ rows?: Array<{ cells?: Array<{ header?: unknown }> }> }> }
    | undefined;
  return saved?.body?.[0]?.rows?.[0]?.cells?.[0]?.header;
}

describe(`${engine}, insert menu and round-trip`, () => {
  describe("tables", () => {
    it("starts a new table with two columns, a heading row and an empty row, focused in the first cell", async () => {
      await openEmpty();
      await insertFromMenu("Table");
      expect(await page.focused()).toBe("Row 1, column 1");
      await page.type("Name");
      await page.press("Tab");
      await page.type("Value");
      await page.press("Tab");
      await page.type("Alpha");
      await page.press("Tab");
      await page.type("One");
      const saved = await saveAndReload(true);
      expect(saved.body).toEqual([
        {
          type: "table@1",
          rows: [
            {
              cells: [
                { body: ["Name"], header: "column" },
                { body: ["Value"], header: "column" }
              ]
            },
            { cells: ["Alpha", "One"] }
          ]
        }
      ]);
    });

    it("repairs a stored table with no cells at all", async () => {
      await page.open([{ type: "table@1", rows: [{ cells: [] }] }]);
      await page.click("Add column");
      expect(await page.focused()).toBe("Row 1, column 1");
      await page.type("Fixed");
      const saved = await saveAndReload(true);
      expect(saved.body).toEqual([{ type: "table@1", rows: [{ cells: ["Fixed"] }] }]);
    });
  });

  describe("link pop-up and floating toolbar", () => {
    it("never covers the address box at 1280px or narrow widths", async () => {
      await page.run((css) => {
        if (!document.getElementById("poodle-rich-text-proof")) {
          const style = document.createElement("style");
          style.id = "poodle-rich-text-proof";
          style.textContent = css;
          document.head.append(style);
        }
      }, richTextCss);
      await page.open(["First line here", "Second line here"]);

      for (const [width, spot] of [
        [1280, "[Second] line here"],
        [1280, "[First] line here"],
        [360, "[First] line here"],
        [280, "[First] line here"]
      ] as const) {
        await page.open(["First line here", "Second line here"]);
        await page.run((w) => {
          const main = document.querySelector("main");
          if (main) {
            main.style.width = `${w}px`;
          }
        }, width);
        await page.settle();
        await page.at(spot);
        await page.click("Link");
        const check = await page.run(() => {
          const tb = document
            .querySelector(".poodle-rich-text-editor__toolbar")
            ?.getBoundingClientRect();
          const le = document
            .querySelector(".poodle-rich-text-editor__link-editor")
            ?.getBoundingClientRect();
          const li = document
            .querySelector(".poodle-rich-text-editor__link-input")
            ?.getBoundingClientRect();
          if (!tb || !le || !li) {
            return { missing: true };
          }
          const overlaps = !(
            tb.right <= le.left ||
            tb.left >= le.right ||
            tb.bottom <= le.top ||
            tb.top >= le.bottom
          );
          const bar = document.querySelector(".nf-bar")?.getBoundingClientRect();
          const overlapsBar = bar
            ? !(
                tb.right <= bar.left ||
                tb.left >= bar.right ||
                tb.bottom <= bar.top ||
                tb.top >= bar.bottom
              )
            : false;
          const leftHit = document.elementFromPoint(li.left + 5, li.top + li.height / 2);
          const midHit = document.elementFromPoint(li.left + li.width / 2, li.top + li.height / 2);
          return {
            missing: false,
            overlaps,
            overlapsBar,
            leftHitClass: leftHit?.className ?? "",
            midHitClass: midHit?.className ?? "",
            inputWidth: li.width,
            tbVis: getComputedStyle(
              document.querySelector(".poodle-rich-text-editor__toolbar") as Element
            ).visibility
          };
        });
        expect(check).toMatchObject({
          missing: false,
          overlaps: false,
          overlapsBar: false,
          leftHitClass: "poodle-rich-text-editor__link-input",
          midHitClass: "poodle-rich-text-editor__link-input",
          tbVis: "visible"
        });
        expect((check as { inputWidth: number }).inputWidth).toBeGreaterThan(80);
      }

      // Restore width and verify typing + applying a link round-trips.
      await page.open(["First line here", "Second line here"]);
      await page.run(() => {
        const main = document.querySelector("main");
        if (main) {
          main.style.width = "";
        }
      });
      await page.settle();
      await page.at("[First] line here");
      await page.click("Link");
      await page.click("Link URL");
      await page.type("https://example.com");
      await page.click("Apply");
      const saved = await saveAndReload(true);
      expect(saved.body).toEqual([
        {
          type: "paragraph@1",
          text: [{ link: "https://example.com", text: "First" }, " line here"]
        },
        "Second line here"
      ]);
    });
  });

  describe("floating controls", () => {
    for (const width of [1280, 390]) {
      it(`table tools float at ${width}px, cover no cell, and move nothing`, async () => {
        await ensureRichCss();
        await page.open([makeTable(false), "After the table paragraph."]);
        await setWidth(width);
        const before = await tablePlace();
        expect(before.toolsVis).toBe("hidden");
        // No blank space is kept for the hidden tools inside the table frame.
        expect((before.rects.frame?.bottom ?? 0) - (before.rects.table?.bottom ?? 0)).toBeLessThan(
          20
        );

        await page.at("Na|me");
        const focused = await tablePlace();
        expect(focused.toolsVis).toBe("visible");
        expect(overlaps(focused.rects.tools, focused.rects.table)).toBe(false);
        expect(focused.rects.next?.top).toBe(before.rects.next?.top);
        expect(focused.rects.editor?.bottom).toBe(before.rects.editor?.bottom);
        expect(focused.rects.table).toEqual(before.rects.table);

        // Pointer: a tools button can be clicked where it floats, and acts.
        const hit = await page.run(() => {
          const button = [...document.querySelectorAll("[data-nightfire-table-tools] button")].find(
            (each) => each.textContent.trim() === "Row below"
          );
          if (!button) {
            return false;
          }
          button.scrollIntoView({ block: "nearest", inline: "nearest" });
          const r = button.getBoundingClientRect();
          const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return !!at?.closest("button") && at.textContent.trim() === "Row below";
        });
        expect(hit).toBe(true);
        await page.click("Row below");
        expect(await tableRowCount()).toBe(3);
      });

      it(`table tools are reached by keyboard at ${width}px`, async () => {
        await ensureRichCss();
        await page.open([makeTable(), "After the table paragraph."]);
        await setWidth(width);
        await page.at("Na|me");
        // Keyboard cell movement still works while the tools show.
        await page.press("Tab");
        expect(await page.focused()).toBe("Row 1, column 2");
        await page.press("Shift+Tab");
        expect(await page.focused()).toBe("Row 1, column 1");

        // Backward Tab from the ID field walks the tools controls to their
        // Cell heading select, in every engine. Buttons are not tab stops in
        // WebKit engines, so the select is the keyboard proof there too.
        await page.run(() => {
          document.querySelector<HTMLInputElement>("input[aria-label='ID of Table']")?.focus();
        });
        await page.settle();
        let reached = false;
        for (let step = 0; step < 24 && !reached; step += 1) {
          await page.press("Shift+Tab");
          reached = await page.run(() => {
            const active = document.activeElement;
            return (
              !!active?.closest("[data-nightfire-table-tools]") &&
              active.getAttribute("aria-label") === "Cell heading"
            );
          });
        }
        expect(reached).toBe(true);
        // Native type-ahead chooses by keyboard in every engine.
        await page.type("Heads its row");
        expect(await firstCellHeader()).toBe("row");
      });

      it(`table tools stay reachable in the last block at ${width}px`, async () => {
        await ensureRichCss();
        await page.open([makeTable()]);
        await setWidth(width);
        const before = await tablePlace();
        await page.at("Na|me");
        const focused = await tablePlace();
        expect(focused.toolsVis).toBe("visible");
        expect(overlaps(focused.rects.tools, focused.rects.table)).toBe(false);
        // Below the table, never over its cells or its caption, and inside
        // the window even where the editor ends above it.
        expect(focused.rects.tools?.top ?? -1).toBeGreaterThanOrEqual(
          (focused.rects.table?.bottom ?? 0) - 1
        );
        expect(focused.rects.editor?.bottom).toBe(before.rects.editor?.bottom);
        expect(focused.rects.tools?.bottom ?? Infinity).toBeLessThanOrEqual(focused.viewportBottom);
        await page.click("Row below");
        expect(await tableRowCount()).toBe(3);
      });

      it(`nested table tools show only for their own table at ${width}px`, async () => {
        await ensureRichCss();
        const inner = {
          type: "table@1",
          id: "t-inner",
          caption: "Cap",
          rows: [{ cells: ["A1", "B1"] }, { cells: ["A2", "B2"] }]
        };
        await page.open([
          {
            type: "table@1",
            rows: [{ cells: ["Alpha", { body: [inner] }] }, { cells: ["Beta", "Gamma"] }]
          }
        ]);
        await setWidth(width);
        const editorBefore = (await tablePlace()).rects.editor?.bottom;

        // Focus in the outer table's first cell: only the outer tools show.
        // The inner table's stay hidden, over no cell of the outer table.
        await page.at("Alp|ha");
        expect(await nestedTools()).toEqual({ inner: "hidden", outer: "visible" });

        // Focus in the nested table: only the innermost tools show.
        await page.at("A|1");
        expect(await nestedTools()).toEqual({ inner: "visible", outer: "hidden" });

        // Focus in the nested caption or its ID field counts the same.
        await page.at("Cap|");
        expect(await nestedTools()).toEqual({ inner: "visible", outer: "hidden" });
        await page.run(() => {
          document.querySelector<HTMLInputElement>("input[aria-label='ID of Table']")?.focus();
        });
        await page.settle();
        expect(await nestedTools()).toEqual({ inner: "visible", outer: "hidden" });
        expect((await tablePlace()).rects.editor?.bottom).toBe(editorBefore);
      });

      it(`nested tools in the last row stay clickable at ${width}px`, async () => {
        await ensureRichCss();
        const inner = {
          type: "table@1",
          caption: "Cap",
          rows: [{ cells: ["A1", "B1"] }, { cells: ["A2", "B2"] }]
        };
        await page.open([
          {
            type: "table@1",
            rows: [{ cells: ["Alpha", "Beta"] }, { cells: [{ body: [inner] }, "Gamma"] }]
          }
        ]);
        await setWidth(width);
        await page.at("A|1");
        expect(await nestedTools()).toEqual({ inner: "visible", outer: "hidden" });

        // Pointer, with no scrolling first: in flow inside its cell, the
        // nested panel's button is the hit where it floats. It covers no
        // enclosing cell and not its own caption.
        expect(await nestedPanelProbe()).toEqual({
          hit: true,
          overCell: false,
          overCaption: false
        });
        await page.click("Row above");
        expect(await innerRowCount()).toBe(3);
      });

      it(`nested tools in a middle row cover no cell at ${width}px`, async () => {
        await ensureRichCss();
        const inner = {
          type: "table@1",
          caption: "Cap",
          rows: [{ cells: ["A1", "B1"] }, { cells: ["A2", "B2"] }]
        };
        await page.open([
          {
            type: "table@1",
            rows: [{ cells: ["Alpha", { body: [inner] }] }, { cells: ["Cell", "Gamma"] }]
          }
        ]);
        await setWidth(width);
        await page.at("A|1");
        expect(await nestedTools()).toEqual({ inner: "visible", outer: "hidden" });
        expect(await nestedPanelProbe()).toEqual({
          hit: true,
          overCell: false,
          overCaption: false
        });
        await page.click("Row above");
        expect(await innerRowCount(0, 1)).toBe(3);
      });

      it(`table tools stay under their table in a transformed host at ${width}px`, async () => {
        await ensureRichCss();
        await page.open([makeTable(false), "After the table paragraph."]);
        await setWidth(width);
        try {
          await page.run(() => {
            const main = document.querySelector("main");
            if (main instanceof HTMLElement) {
              main.style.transform = "translate(60px, 40px)";
            }
          });
          await page.settle();
          await page.at("Na|me");
          const placed = await tablePlace();
          expect(placed.toolsVis).toBe("visible");
          const dy = (placed.rects.tools?.top ?? 0) - (placed.rects.table?.bottom ?? 0);
          const dx = (placed.rects.tools?.left ?? 0) - (placed.rects.table?.left ?? 0);
          expect(dy).toBeGreaterThanOrEqual(6);
          expect(dy).toBeLessThanOrEqual(10);
          expect(dx).toBeGreaterThanOrEqual(-2);
          expect(dx).toBeLessThanOrEqual(2);
        } finally {
          await page.run(() => {
            const main = document.querySelector("main");
            if (main instanceof HTMLElement) {
              main.style.transform = "";
            }
          });
          await page.settle();
        }
      });

      it(`nested table gap stays bounded at ${width}px`, async () => {
        await ensureRichCss();
        const inner = {
          type: "table@1",
          rows: [{ cells: ["A1", "B1"] }, { cells: ["A2", "B2"] }]
        };
        await page.open([
          {
            type: "table@1",
            rows: [{ cells: ["Alpha", { body: [inner] }] }, { cells: ["Beta", "Gamma"] }]
          }
        ]);
        await setWidth(width);

        // Nested tools stay in flow by ruling: the space they reserve under
        // the nested table is their own height plus the margin, no more.
        const before = await nestedGap();
        expect(before.toolsVis).toBe("hidden");
        const toolsHeight = (before.rects.tools?.bottom ?? 0) - (before.rects.tools?.top ?? 0);
        const reserved = (before.rects.tools?.bottom ?? 0) - (before.rects.table?.bottom ?? 0);
        expect(reserved).toBeGreaterThanOrEqual(toolsHeight);
        expect(reserved).toBeLessThanOrEqual(toolsHeight + 10);

        // Focusing moves neither the nested table nor what follows it.
        await page.at("A|1");
        const focused = await nestedGap();
        expect(focused.toolsVis).toBe("visible");
        expect(focused.rects.table).toEqual(before.rects.table);
        expect(focused.rects.cell).toEqual(before.rects.cell);
        expect(focused.rects.editor?.bottom).toBe(before.rects.editor?.bottom);
      });

      it(`a table in a list item reserves no space at ${width}px`, async () => {
        await ensureRichCss();
        await page.open([
          {
            type: "list@1",
            items: [{ body: [makeTable(false), "After the table paragraph."] }]
          }
        ]);
        await setWidth(width);
        const before = await tableAndAfter();
        expect(before.toolsVis).toBe("hidden");
        // No reserved tools height: only the ordinary gap follows the table.
        expect((before.afterTop ?? 0) - (before.rects.table?.bottom ?? 0)).toBeLessThan(25);

        await page.at("Na|me");
        const focused = await tableAndAfter();
        expect(focused.toolsVis).toBe("visible");
        expect(focused.rects.table).toEqual(before.rects.table);
        expect(focused.afterTop).toBe(before.afterTop);
        expect(focused.rects.editor?.bottom).toBe(before.rects.editor?.bottom);

        // Pointer: the floating panel's button is hit where it floats.
        const hit = await page.run(() => {
          const button = [...document.querySelectorAll("[data-nightfire-table-tools] button")].find(
            (each) => each.textContent.trim() === "Row below" && each.checkVisibility()
          );
          if (!button) {
            return false;
          }
          const r = button.getBoundingClientRect();
          const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return !!at?.closest("button") && at.textContent.trim() === "Row below";
        });
        expect(hit).toBe(true);
        await page.click("Row below");
        const saved = (await page.run(() => window.proof.editor?.content())) as
          | { body?: Array<{ items?: Array<{ body?: Array<{ rows?: Array<unknown> }> }> }> }
          | undefined;
        expect(saved?.body?.[0]?.items?.[0]?.body?.[0]?.rows?.length).toBe(3);
      });

      it(`style buttons open below the first line at ${width}px`, async () => {
        await ensureRichCss();
        await page.open(["First line here", "Second line here"]);
        await setWidth(width);
        const editorBefore = (await tablePlace()).rects.editor?.bottom;
        await page.at("[First] line here");
        const place = await toolbarPlace(0);
        expect(place.tbVis).toBe("visible");
        expect(overlaps(place.rects.tb, place.rects.bar)).toBe(false);
        expect(overlaps(place.rects.tb, place.rects.where)).toBe(false);
        // Below the selection, with the bar immediately above it.
        expect(place.rects.tb?.top ?? 0).toBeGreaterThanOrEqual(
          (place.rects.line?.bottom ?? 0) - 1
        );
        expect(place.hitInToolbar).toBe(true);

        // Keyboard: backward Tab from the selection reaches the buttons.
        // WebKit engines do not tab to buttons by default, so that reach is
        // only checked where the platform tabs to them.
        if (engine !== "webkit" && engine !== "webview") {
          let reached = false;
          for (let step = 0; step < 12 && !reached; step += 1) {
            await page.press("Shift+Tab");
            reached = await page.run(
              () => !!document.activeElement?.closest(".poodle-rich-text-editor__toolbar")
            );
          }
          expect(reached).toBe(true);
        }

        // Collapsing the selection hides them and moves nothing.
        await page.at("First line here|");
        await page.settle();
        expect((await toolbarPlace(0)).tbVis).toBe("hidden");
        expect((await tablePlace()).rects.editor?.bottom).toBe(editorBefore);
      });

      it(`style buttons sit above a line with room at ${width}px`, async () => {
        await ensureRichCss();
        await page.open([
          "One is here",
          "Two is here",
          "Three is here",
          "Four is here",
          "Five is here",
          "Six is here"
        ]);
        await setWidth(width);
        await page.at("[Four] is here");
        const place = await toolbarPlace(3);
        expect(place.tbVis).toBe("visible");
        expect(overlaps(place.rects.tb, place.rects.bar)).toBe(false);
        expect(overlaps(place.rects.tb, place.rects.where)).toBe(false);
        expect(place.rects.tb?.bottom ?? Infinity).toBeLessThanOrEqual(
          (place.rects.line?.top ?? 0) + 1
        );
      });

      it(`style buttons avoid the stuck bar at ${width}px`, async () => {
        await ensureRichCss();
        await page.open(Array.from({ length: 80 }, (_, i) => `${i + 1} is here`));
        await setWidth(width);
        // Scroll a late line up to just under the sticky bar, then select in it.
        await page.run(() => {
          const bar = document.querySelector(".nf-bar")?.getBoundingClientRect();
          const line = document.querySelectorAll(".ProseMirror > *")[30] as HTMLElement | undefined;
          if (bar && line) {
            window.scrollBy(0, line.getBoundingClientRect().top - bar.bottom - 8);
          }
        });
        await page.settle();
        await page.at("[31] is here");
        const place = await toolbarPlace(30);
        expect(place.rects.bar?.top ?? Infinity).toBeLessThan(5);
        expect(place.tbVis).toBe("visible");
        expect(overlaps(place.rects.tb, place.rects.bar)).toBe(false);
        expect(overlaps(place.rects.tb, place.rects.where)).toBe(false);
        expect(place.rects.tb?.top ?? 0).toBeGreaterThanOrEqual(
          (place.rects.line?.bottom ?? 0) - 1
        );
      });
    }
  });

  describe("every starter block from an empty document", () => {
    const cases: ReadonlyArray<{
      name: string;
      fill: () => Promise<void>;
      expected: unknown;
    }> = [
      {
        name: "Paragraph",
        fill: async () => {
          await page.type("Hello world");
        },
        expected: "Hello world"
      },
      {
        name: "Heading",
        fill: async () => {
          await page.type("Title");
        },
        expected: { type: "heading@1", level: 2, text: "Title" }
      },
      {
        name: "List",
        fill: async () => {
          await page.type("First");
          await page.press("Enter");
          await page.type("Second");
        },
        expected: { type: "list@1", items: ["First", "Second"] }
      },
      {
        name: "Table",
        fill: async () => {
          await page.type("Col A");
          await page.press("Tab");
          await page.type("Col B");
          await page.press("Tab");
          await page.type("Val 1");
          await page.press("Tab");
          await page.type("Val 2");
        },
        expected: {
          type: "table@1",
          rows: [
            {
              cells: [
                { body: ["Col A"], header: "column" },
                { body: ["Col B"], header: "column" }
              ]
            },
            { cells: ["Val 1", "Val 2"] }
          ]
        }
      },
      {
        name: "Quote",
        fill: async () => {
          await page.type("Quoted words");
          await page.click("Cite");
          await page.type("Author");
        },
        expected: { type: "quote@1", body: ["Quoted words"], cite: "Author" }
      },
      {
        name: "Image",
        fill: async () => {
          await page.type("img-1");
          await page.click("Description for people who can't see it");
          await page.type("A harbour");
        },
        expected: { type: "image@1", media: "img-1", alt: "A harbour" }
      },
      {
        name: "Video",
        fill: async () => {
          await page.type("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
        },
        expected: { type: "video@1", provider: "youtube", video_id: "dQw4w9WgXcQ" }
      },
      {
        name: "Download",
        fill: async () => {
          await page.click("Media ID");
          await page.type("file-1");
          await page.click("Title");
          await page.type("Handout");
        },
        expected: { type: "download@1", files: [{ media: "file-1", title: "Handout" }] }
      },
      {
        name: "Code",
        fill: async () => {
          await page.type("const x = 1;");
          await page.click("Language");
          await page.type("ts");
        },
        expected: { type: "code@1", text: "const x = 1;", language: "ts" }
      },
      {
        name: "Math",
        fill: async () => {
          await page.type("a^2 + b^2 = c^2");
        },
        expected: { type: "math@1", tex: "a^2 + b^2 = c^2" }
      },
      {
        name: "Markdown",
        fill: async () => {
          await page.type("Some *words*");
        },
        expected: { type: "markdown@1", text: "Some *words*" }
      },
      {
        name: "Rule",
        fill: async () => {},
        expected: { type: "rule@1" }
      }
    ];

    for (const { name, fill, expected } of cases) {
      it(`adds, fills, saves and reloads ${name}`, async () => {
        await openEmpty();
        await insertFromMenu(name);
        await fill();
        const saved = await saveAndReload(true);
        expect(saved.body).toEqual([expected]);
      });
    }
  });

  describe("every declared field kind from an empty document", () => {
    it("plain, choice, integer, parts (with required ids): Pick", async () => {
      await openEmpty();
      await insertFromMenu("Pick");
      await page.click("Label");
      await page.type("Choose one");
      await page.select("Presentation", "menu");
      await page.click("Min");
      await page.press("Mod+a");
      await page.type("1");
      await page.click("Max");
      await page.press("Mod+a");
      await page.type("2");
      await page.clickIn("Option 1 of 2", "Label");
      await page.type("Option A");
      await page.clickIn("Option 2 of 2", "Label");
      await page.type("Option B");
      const saved = await saveAndReload(true);
      expect(saved.body).toEqual([
        {
          type: "demo.pick@1",
          id: "pick-1",
          label: "Choose one",
          presentation: "menu",
          min: 1,
          max: 2,
          options: [
            { id: "option-1", label: "Option A" },
            { id: "option-2", label: "Option B" }
          ]
        }
      ]);
    });

    it("inline, children, set: Card", async () => {
      await openEmpty();
      await insertFromMenu("Card");
      await page.click("Title");
      await page.type("Card title");
      await page.click("Body");
      await page.type("Card body");
      await page.click("Top");
      const saved = await saveAndReload(true);
      expect(saved.body).toEqual([
        { type: "demo.card@1", title: "Card title", body: ["Card body"], edges: ["top"] }
      ]);
    });

    it("flag (and short parts): Checklist", async () => {
      await openEmpty();
      await insertFromMenu("Checklist");
      await page.type("Task one");
      await page.click("Checked");
      const saved = await saveAndReload(true);
      expect(saved.body).toEqual([
        { type: "demo.checklist@1", items: [{ text: ["Task one"], checked: true }] }
      ]);
    });

    it("variants (inline block): Enter", async () => {
      await openEmpty();
      await insertFromMenu("Paragraph");
      await page.type("Answer: ");
      await page.click("More styles");
      await page.click("Enter");
      await page.select("Input", "text");
      await page.click("Lines");
      await page.press("Mod+a");
      await page.type("3");
      const saved = await saveAndReload(true);
      expect(saved.body).toEqual([
        {
          type: "paragraph@1",
          text: [
            "Answer: ",
            { type: "demo.enter@1", id: "enter-1", input: { kind: "text", lines: 3 } }
          ]
        }
      ]);
    });

    it("reference (part and block) and link: Compare", async () => {
      await openEmpty();
      await insertFromMenu("Paragraph");
      await page.type("Ref ");
      await page.click("More styles");
      await page.click("Enter");
      await insertFromMenu("Compare");
      await page.click("Primary");
      await page.type("Compare text");
      await page.click("Label");
      await page.type("Alpha");
      await page.select("First", "token-1");
      await page.select("Answer", "enter-1");
      await page.click("Source");
      await page.type("https://example.com");
      const saved = await saveAndReload(true);
      expect(saved.body).toEqual([
        {
          type: "paragraph@1",
          text: ["Ref ", { type: "demo.enter@1", id: "enter-1", input: { kind: "number" } }]
        },
        {
          type: "demo.compare@1",
          primary: ["Compare text"],
          tokens: [{ id: "token-1", label: "Alpha" }],
          first: "token-1",
          answer: "enter-1",
          source: "https://example.com"
        }
      ]);
    });

    it("opaque: Sheet is read-only without a host editor and editable with one", async () => {
      // Without a host editor, opaque fields cannot be filled in by Nightfire's built-in form.
      await openEmpty();
      await insertFromMenu("Sheet");
      const emptyNotice = await page.run(
        () =>
          document
            .querySelector(".nf-field__opaque")
            ?.textContent?.replaceAll(/\s+/g, " ")
            .trim() ?? ""
      );
      expect(emptyNotice).toBe("Nothing here yet. This is edited somewhere else.");
      await saveAndReload(false);

      // With a host-supplied editor, inserting, filling, saving and reloading produces valid content.
      await page.run(async () => {
        await window.proof.openWithSheetEditor({ schema: "demo.lesson@1", body: [] });
      });
      await page.settle();
      await insertFromMenu("Sheet");
      await page.click("Workbook sheet name");
      await page.type("Tides");
      const saved = (await page.run(() => window.proof.editor?.content())) as Record<
        string,
        unknown
      >;
      expect(await page.run(() => window.proof.editor?.check())).toBe(true);
      expect(saved.body).toEqual([
        { type: "demo.sheet@1", workbook: { sheets: [{ name: "Tides" }] } }
      ]);

      // Reload with the host editor: identical content and still editable.
      await page.run(async (doc) => {
        await window.proof.openWithSheetEditor(doc);
      }, saved);
      await page.settle();
      expect(await page.run(() => window.proof.editor?.content())).toEqual(saved);
      expect(
        await page.run(
          () =>
            document.querySelector<HTMLInputElement>("input[aria-label='Workbook sheet name']")
              ?.value
        )
      ).toBe("Tides");

      // Reload without the host editor: read-only summary, value kept intact.
      await page.run(async (doc) => {
        await window.proof.open(doc);
      }, saved);
      await page.settle();
      expect(await page.run(() => window.proof.editor?.content())).toEqual(saved);
      expect(
        await page.run(
          () =>
            document
              .querySelector(".nf-field__opaque")
              ?.textContent?.replaceAll(/\s+/g, " ")
              .trim() ?? ""
        )
      ).toBe("Kept as it is. This is edited somewhere else.");
    });
  });
});
