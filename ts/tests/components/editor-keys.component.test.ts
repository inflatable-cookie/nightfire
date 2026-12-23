import { describe, expect, it } from "bun:test";
import { edit, lesson } from "../editor";

const tip = (...body: Array<unknown>) => ({ type: "demo.tip@2", tone: "note", body });
const quote = (...body: Array<unknown>) => ({ type: "quote@1", body });

/** The same blocks at the top of a lesson, or inside four others. */
const PLACES = [
  { depth: 1, wrap: (body: Array<unknown>) => body },
  { depth: 5, wrap: (body: Array<unknown>) => [quote(tip(quote(tip(...body))))] }
] as const;

for (const { depth, wrap } of PLACES) {
  const level = `level ${depth}`;

  const open = (...body: Array<unknown>) => edit(lesson(...wrap(body)));

  describe(`keys at depth ${depth}`, () => {
    describe("in a field", () => {
      it("Escape selects the block, then its parent", async () => {
        const page = await open("One", "Two");
        await page.write("Two", 1);
        await page.press("Escape");
        expect(page.focused()).toBe(`Paragraph, 2 of 2, ${level}`);
        await page.press("Escape");
        expect(page.focused()).toBe(
          depth === 1 ? `Paragraph, 2 of 2, ${level}` : "Tip, 1 of 1, level 4"
        );
      });

      it("Enter starts a new paragraph", async () => {
        const page = await open("OneTwo");
        await page.write("OneTwo", 3);
        await page.press("Enter");
        expect(page.body()).toEqual(wrap(["One", "Two"]));
      });

      it("Alt+Up and Alt+Down move the block and keep the caret", async () => {
        const page = await open("One", "Two");
        await page.write("Two", 1);
        await page.press("Alt+ArrowUp");
        expect(page.body()).toEqual(wrap(["Two", "One"]));
        expect(document.getSelection()?.focusNode?.textContent).toBe("Two");
        expect(document.getSelection()?.focusOffset).toBe(1);
        await page.press("Alt+ArrowDown");
        expect(page.body()).toEqual(wrap(["One", "Two"]));
      });

      it("/ on an empty line opens the insert menu", async () => {
        const page = await open("One", "");
        await page.write("One", 0);
        const lines = page.container.querySelectorAll(".ProseMirror > p");
        document.getSelection()?.collapse(lines[1] ?? null, 0);
        await page.press("Slash");
        expect(page.container.querySelector("[role=listbox]")).not.toBeNull();
        await page.press("Escape");
        expect(page.container.querySelector("[role=listbox]")).toBeNull();
      });

      it("Backspace at the start joins the paragraph above", async () => {
        const page = await open("One", "Two");
        await page.write("Two", 0);
        await page.press("Backspace");
        expect(page.body()).toEqual(wrap(["OneTwo"]));
      });

      it("Ctrl+Z and Ctrl+Shift+Z undo and redo", async () => {
        const page = await open("OneTwo");
        await page.write("OneTwo", 3);
        await page.press("Enter");
        await page.press("Ctrl+z");
        expect(page.body()).toEqual(wrap(["OneTwo"]));
        await page.press("Ctrl+Shift+z");
        expect(page.body()).toEqual(wrap(["One", "Two"]));
      });
    });

    describe("on a block", () => {
      it("Enter edits its first field", async () => {
        const page = await open(tip("Words"));
        page.frame(`Tip, 1 of 1, ${level}`).focus();
        await page.press("Enter");
        expect(document.activeElement?.closest("[data-nightfire-frame]")?.ariaLabel).toBe(
          `Tip, 1 of 1, ${level}`
        );
        expect(document.activeElement?.hasAttribute("data-nightfire-frame")).toBe(false);
      });

      it("arrows walk the level, the parent and the first child", async () => {
        const page = await open("One", tip("In"), { type: "rule@1" });
        page.frame(`Paragraph, 1 of 3, ${level}`).focus();
        await page.press("ArrowDown");
        expect(page.focused()).toBe(`Tip, 2 of 3, ${level}`);
        await page.press("ArrowDown");
        expect(page.focused()).toBe(`Rule, 3 of 3, ${level}`);
        await page.press("ArrowUp");
        await page.press("ArrowRight");
        expect(page.focused()).toBe(`Paragraph, 1 of 1, level ${depth + 1}`);
        await page.press("ArrowLeft");
        expect(page.focused()).toBe(`Tip, 2 of 3, ${level}`);
      });

      it("Alt with an arrow moves it, and says so", async () => {
        const page = await open(tip("In"), "Two");
        page.frame(`Tip, 1 of 2, ${level}`).focus();
        await page.press("Alt+ArrowDown");
        expect(page.body()).toEqual(wrap(["Two", tip("In")]));
        expect(page.focused()).toBe(`Tip, 2 of 2, ${level}`);
        expect(page.said()).toBe(`Tip, 2 of 2, ${level}, moved down`);
        await page.press("Alt+ArrowDown");
        expect(page.said()).toBe("Already last");
        await page.press("Alt+ArrowUp");
        expect(page.body()).toEqual(wrap([tip("In"), "Two"]));
      });

      it("Alt+Shift with an arrow moves it into the block beside, and out again", async () => {
        const page = await open(tip("In"), { type: "rule@1" });
        page.frame(`Rule, 2 of 2, ${level}`).focus();
        await page.press("Alt+Shift+ArrowUp");
        expect(page.body()).toEqual(wrap([tip("In", { type: "rule@1" })]));
        expect(page.focused()).toBe(`Rule, 2 of 2, level ${depth + 1}`);
        await page.press("Alt+Shift+ArrowDown");
        expect(page.body()).toEqual(wrap([tip("In"), { type: "rule@1" }]));
        expect(page.focused()).toBe(`Rule, 2 of 2, ${level}`);
      });

      it("/ opens the insert menu", async () => {
        const page = await open({ type: "rule@1" });
        page.frame(`Rule, 1 of 1, ${level}`).focus();
        await page.press("Slash");
        expect(page.container.querySelector("[role=listbox]")).not.toBeNull();
      });

      it("Backspace deletes it, and goes to the next, the previous, then the parent", async () => {
        const page = await open("One", tip("In"), { type: "rule@1" });
        page.frame(`Tip, 2 of 3, ${level}`).focus();
        await page.press("Backspace");
        expect(page.focused()).toBe(`Rule, 2 of 2, ${level}`);
        await page.press("Backspace");
        expect(page.focused()).toBe(`Paragraph, 1 of 1, ${level}`);
        expect(page.body()).toEqual(wrap(["One"]));
        await page.press("Backspace");
        expect(document.activeElement?.closest("[data-nightfire-editor]")).not.toBeNull();
        if (depth > 1) {
          expect(page.focused()).toBe("Tip, 1 of 1, level 4");
        }
      });

      it("Ctrl with D, C, X and V duplicates, copies, cuts and pastes", async () => {
        const board = new Map<string, string>();
        const page = await open(tip("In"), { type: "rule@1" });
        page.frame(`Tip, 1 of 2, ${level}`).focus();
        await page.press("Ctrl+d");
        expect(page.body()).toEqual(wrap([tip("In"), tip("In"), { type: "rule@1" }]));
        expect(page.focused()).toBe(`Tip, 2 of 3, ${level}`);
        await page.clip("cut", board);
        expect(page.body()).toEqual(wrap([tip("In"), { type: "rule@1" }]));
        expect(page.focused()).toBe(`Rule, 2 of 2, ${level}`);
        await page.clip("paste", board);
        expect(page.body()).toEqual(wrap([tip("In"), { type: "rule@1" }, tip("In")]));
        await page.clip("copy", board);
        expect(page.said()).toBe("Tip copied");
        expect(board.get("text/plain")).toBe("In");
        await page.clip("paste", board);
        expect(page.body()).toEqual(wrap([tip("In"), { type: "rule@1" }, tip("In"), tip("In")]));
      });

      it("Ctrl+Z and Ctrl+Shift+Z undo and redo", async () => {
        const page = await open(tip("In"), { type: "rule@1" });
        page.frame(`Tip, 1 of 2, ${level}`).focus();
        await page.press("Backspace");
        await page.press("Ctrl+z");
        expect(page.body()).toEqual(wrap([tip("In"), { type: "rule@1" }]));
        expect(page.focused()).toBe(`Tip, 1 of 2, ${level}`);
        await page.press("Ctrl+Shift+z");
        expect(page.body()).toEqual(wrap([{ type: "rule@1" }]));
      });
    });
  });
}
