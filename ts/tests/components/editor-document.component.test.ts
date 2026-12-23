import { describe, expect, it, mock } from "bun:test";
import accepted from "../../../fixtures/wire/v2/accepted.json";
import opened from "../../../fixtures/wire/v2/opened.json";
import { catalogue, edit, lesson, settled } from "../editor";
import { fireEvent } from "../render";

const tip = (...body: Array<unknown>) => ({ type: "demo.tip@2", tone: "note", body });
const quote = (...body: Array<unknown>) => ({ type: "quote@1", body });
const list = (...items: Array<unknown>) => ({ type: "list@1", items });
const hologram = {
  type: "demo.hologram@4",
  id: "holo",
  beam: { nested: [{ type: "x@1", z: null }, 7], a: "**as it was**" }
};

describe("opening and saving", () => {
  it("gives back every accepted fixture exactly", async () => {
    for (const { name, as, content } of accepted) {
      const page = await edit(content, as === "document" ? {} : { field: as });
      expect(page.editor.content(), name).toEqual(content);
      expect(page.editor.check(), name).toBe(true);
    }
  });

  it("gives back content that can't be saved yet, block for block", async () => {
    for (const { name, as, content } of opened) {
      const here =
        as === "document" ? catalogue.openDocument(content) : catalogue.openField(as, content);
      const page = await edit(content, as === "document" ? {} : { field: as });
      if (here.ok && page.editor.content() !== undefined) {
        const again =
          as === "document"
            ? catalogue.tidyDocument(here.current)
            : catalogue.tidyField(as, here.current);
        expect(page.editor.content(), name).toEqual(again);
      } else {
        expect(page.container.querySelector("[role=alert]"), name).not.toBeNull();
      }
    }
  });

  it("starts again with a new value, and forgets the history", async () => {
    const page = await edit(lesson("One"));
    await page.write("One", 3);
    await page.press("Enter");
    const other = await edit(lesson("Two"));
    expect(other.editor.undo()).toBe(false);
    expect(other.body()).toEqual(["Two"]);
  });

  it("shows the server's causes beside the block they point at, until the next change", async () => {
    const causes = [{ code: "acme.too_long", pointer: "/body/1/body/0", detail: "Say less." }];
    const page = await edit(lesson("One", tip("Two")), { causes });
    const shown = page.container.querySelector(".nf-problems, [data-nightfire-problems]");
    expect(page.container.textContent).toContain("Say less.");
    expect(shown?.closest("[data-nightfire-block]")?.getAttribute("data-nightfire-block")).toBe(
      "demo.tip"
    );
    expect(page.container.textContent).toContain("1 thing to fix");
  });

  it("tells the host of each change", async () => {
    const onChange = mock();
    const page = await edit(lesson("One", "Two"), { onChange });
    expect(onChange).toHaveBeenCalledTimes(0);
    page.frame("Paragraph, 1 of 2").focus();
    await page.press("Backspace");
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

describe("undo", () => {
  it("takes back changes in different blocks, newest first, and puts the focus where each was", async () => {
    const start = [tip("In"), quote(list("A", "B")), "Last"];
    const page = await edit(lesson(...start));
    page.frame("Tip").focus();
    await page.press("Alt+Shift+ArrowDown");
    const moved = [quote(tip("In"), list("A", "B")), "Last"];
    expect(page.body()).toEqual(moved);

    page.frame("List").focus();
    await page.press("Ctrl+d");
    const doubled = [quote(tip("In"), list("A", "B"), list("A", "B")), "Last"];
    expect(page.body()).toEqual(doubled);

    await page.write("Last", 2);
    await page.press("Enter");
    expect(page.body()).toEqual([doubled[0], "La", "st"]);

    await page.press("Ctrl+z");
    expect(page.body()).toEqual(doubled);
    await page.press("Ctrl+z");
    expect(page.body()).toEqual(moved);
    expect(page.focused()).toBe("List, 2 of 2, level 2");
    await page.press("Ctrl+z");
    expect(page.body()).toEqual(start);
    expect(page.focused()).toBe("Tip, 1 of 3, level 1");
    expect(page.editor.undo()).toBe(false);

    for (const after of [moved, doubled, [doubled[0], "La", "st"]]) {
      expect(page.editor.redo()).toBe(true);
      expect(page.body()).toEqual(after);
    }
    expect(page.editor.redo()).toBe(false);
  });

  it("covers typing in a product block's fields as one step", async () => {
    const pick = {
      type: "demo.pick@1",
      id: "p",
      label: "Pick",
      presentation: "radio",
      min: 1,
      max: 1,
      options: [
        { id: "a", label: "A" },
        { id: "b", label: "B" }
      ]
    };
    const page = await edit(lesson(pick));
    const label = page.getAllByLabelText("Label")[0] as HTMLInputElement;
    expect(label.value).toBe("Pick");
    for (const value of ["Pick o", "Pick on", "Pick one"]) {
      await fireEvent.input(label, { target: { value } });
    }
    expect(page.body()).toEqual([{ ...pick, label: "Pick one" }]);
    page.editor.undo();
    await settled();
    expect(page.body()).toEqual([pick]);
    expect(label.value).toBe("Pick");
  });
});

describe("a block the editor doesn't know", () => {
  it("survives open, move, copy and undo unchanged, and stops the save", async () => {
    const board = new Map<string, string>();
    const page = await edit(lesson("One", hologram, quote("Two")));
    expect(page.body()).toEqual(["One", hologram, quote("Two")]);
    expect(page.container.textContent).toContain("is not a block this editor knows");
    expect(page.editor.check()).toBe(false);

    page.frame("Hologram").focus();
    await page.press("Alt+ArrowUp");
    expect(page.body()).toEqual([hologram, "One", quote("Two")]);
    await page.press("Alt+ArrowDown");
    await page.press("Alt+Shift+ArrowDown");
    expect(page.body()).toEqual(["One", quote(hologram, "Two")]);
    await page.clip("copy", board);
    await page.clip("paste", board);
    expect(page.body()).toEqual(["One", quote(hologram, hologram, "Two")]);
    await page.press("Backspace");
    await page.press("Enter");
    expect(page.body()).toEqual(["One", quote(hologram, "Two")]);

    while (page.editor.undo()) {
      // Back to the start.
    }
    expect(page.body()).toEqual(["One", hologram, quote("Two")]);
    expect(JSON.stringify((page.body() as Array<unknown>)[1])).toBe(
      JSON.stringify(catalogueOrder(hologram))
    );

    page.frame("Hologram").focus();
    await page.press("Backspace");
    expect(page.editor.check()).toBe(true);
  });

  it("is kept inside a sentence", async () => {
    const sentence = ["Before ", { type: "acme.badge@1", word: "new" }, " after"];
    const page = await edit(lesson({ type: "paragraph@1", text: sentence }));
    expect(page.body()).toEqual([{ type: "paragraph@1", text: sentence }]);
    expect(page.frame("Badge").getAttribute("role")).toBe("group");
  });
});

/** The key order the checker writes, which is the only thing it changes. */
function catalogueOrder(block: Record<string, unknown>): unknown {
  return (catalogue.tidyDocument(lesson(block)) as { body: Array<unknown> }).body[0];
}

const pick = (id: string, first: string) => ({
  type: "demo.pick@1",
  id,
  label: "Pick",
  presentation: "radio",
  min: 1,
  max: 1,
  options: [
    { id: first, label: "A" },
    { id: `${first}2`, label: "B" }
  ]
});

describe("copying", () => {
  it("renames only the IDs that are taken, and what points at them", async () => {
    const linked = tip(
      { type: "heading@1", id: "top", text: "Top", level: 2 },
      {
        type: "paragraph@1",
        text: [{ link: "#top", text: "Up" }, " ", { link: "#other", text: "Off" }]
      }
    );
    const page = await edit(lesson(linked, pick("p", "a")));
    page.frame("Tip").focus();
    await page.press("Ctrl+d");
    const [first, second] = page.body() as Array<{ body: Array<Record<string, unknown>> }>;
    expect(first as unknown).toEqual(linked);
    expect(second?.body[0]?.id).toBe("top-1");
    expect(second?.body[1]?.text).toEqual([
      { link: "#top-1", text: "Up" },
      " ",
      { link: "#other", text: "Off" }
    ]);
  });

  it("keeps the IDs of a block that was cut", async () => {
    const board = new Map<string, string>();
    const page = await edit(lesson("One", pick("p", "a"), "Two"));
    page.frame("Pick").focus();
    await page.clip("cut", board);
    await page.clip("paste", board);
    expect(page.body()).toEqual(["One", "Two", pick("p", "a")]);
  });

  it("refuses a block the field doesn't take, and leaves it on the clipboard", async () => {
    const board = new Map<string, string>();
    const shelf = { type: "demo.shelf@1", tips: [tip("In")] };
    const page = await edit(lesson({ type: "rule@1" }, shelf));
    page.frame("Rule").focus();
    await page.clip("copy", board);
    page.frame("Tip, 1 of 1, level 2").focus();
    await page.clip("paste", board);
    expect(page.body()).toEqual([{ type: "rule@1" }, shelf]);
    expect(page.said()).toBe("Rule can't go here. It is still on the clipboard.");
    expect(board.size).toBe(2);
  });

  it("stops at the depth limit", async () => {
    let deep: unknown = quote("End");
    for (let depth = 0; depth < 30; depth += 1) {
      deep = quote(deep);
    }
    const page = await edit(lesson(deep, tip("In")));
    const board = new Map<string, string>();
    page.frame("Tip").focus();
    await page.clip("copy", board);
    page.frame("Quote, 1 of 1, level 31").focus();
    await page.press("ArrowRight");
    await page.clip("paste", board);
    expect(page.said()).toContain("nested too deep");
  });

  it("turns plain words into a paragraph for each line", async () => {
    const page = await edit(lesson({ type: "rule@1" }));
    page.frame("Rule").focus();
    await page.clip("paste", new Map([["text/plain", "One\n\nTwo\r\nThree"]]));
    expect(page.body()).toEqual([{ type: "rule@1" }, "One", "Two", "Three"]);
  });
});

describe("lists", () => {
  it("Enter starts the next item, and leaves the list from an empty last one", async () => {
    const page = await edit(lesson(list("AB")));
    await page.write("AB", 1);
    await page.press("Enter");
    expect(page.body()).toEqual([list("A", "B")]);
    await page.write("B", 1);
    await page.press("Enter");
    await page.press("Enter");
    expect(page.body()).toEqual([list("A", "B"), { type: "paragraph@1", text: "" }]);
    page.editor.undo();
    page.editor.undo();
    page.editor.undo();
    expect(page.body()).toEqual([list("AB")]);
  });

  it("Backspace joins an item to the one above, and takes the first out of the list", async () => {
    const page = await edit(lesson("Intro", list("A", "B")));
    await page.write("B", 0);
    await page.press("Backspace");
    expect(page.body()).toEqual(["Intro", list("AB")]);
    await page.write("AB", 0);
    await page.press("Backspace");
    expect(page.body()).toEqual(["Intro", "AB"]);
  });

  it("arrows into the start of the next item, wherever its caret was", async () => {
    const page = await edit(lesson(list("A", "BC")));
    await page.write("BC", 2);
    await page.write("A", 1);
    await page.press("ArrowDown");
    expect(page.focused()).toBe("Item 2 of 2");
    await page.press("Enter");
    expect(page.body()).toEqual([list("A", {}, "BC")]);
    expect(page.focused()).toBe("Item 3 of 3");
  });

  it("moves an item with its only paragraph", async () => {
    const page = await edit(lesson(list("A", "B")));
    page.frame("Paragraph, 1 of 1, level 2").focus();
    await page.press("Alt+ArrowDown");
    expect(page.body()).toEqual([list("B", "A")]);
  });
});
