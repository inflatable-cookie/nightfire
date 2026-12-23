import { describe, expect, it } from "bun:test";
import { Driver, engine } from "./driver";
import { list, places, quote, rule } from "./places";

// Keys as Android's on-screen keyboards send them: code 229 and no name, for every key.
const page = new Driver({ phone: true });

const EMPTY = { type: "paragraph@1", text: "" };
const MATHS = { type: "paragraph@1", text: ["One ", { math: "x" }, " two"] };

for (const { place, open, holds } of places(page)) {
  describe(`${engine}, on-screen keys, ${place}`, () => {
    it("reach the text, every one", async () => {
      await open("One", "Two");
      await page.at("One|");
      await page.listen();
      await page.tap("a", "Enter", "b", "Backspace", "Backspace");
      await holds("Onea", "Two");
      expect(await page.heard()).toEqual([229, 229, 229, 229, 229]);
    });

    it("write, split and join paragraphs", async () => {
      await open("One", "Two");
      await page.at("One|");
      await page.tap("a", "b", "Enter", "c", "d");
      await holds("Oneab", "cd", "Two");
      await page.tap("Backspace", "Backspace");
      await holds("Oneab", EMPTY, "Two");
      await page.tap("Backspace", "Backspace", "x");
      await holds("Oneax", "Two");
      await page.tap("Enter", "Enter", "y");
      await holds("Oneax", EMPTY, "y", "Two");
    });

    it("start, join and leave list items", async () => {
      await open(list("A", "B"), rule);
      await page.at("B|");
      await page.tap("a", "Enter", "c");
      await holds(list("A", "Ba", "c"), rule);
      await page.tap("Backspace", "Backspace", "d");
      await holds(list("A", "Bad"), rule);
      await page.tap("Enter", "Enter", "e");
      await holds(list("A", "Bad"), "e", rule);
    });

    it("Enter splits an item", async () => {
      await open(list("AB", "C"), rule);
      await page.at("A|B");
      await page.tap("Enter", "x");
      await holds(list("A", "xB", "C"), rule);
    });

    // WebKit says nothing of a Backspace with nothing before it. No Android browser is
    // WebKit, and Apple's keyboards give Backspace its own code.
    it.skipIf(engine === "webview" || engine === "webkit")(
      "Backspace at the start joins the item above",
      async () => {
        await open(list("A", "B", "C"), rule);
        await page.at("|B");
        await page.tap("Backspace", "x");
        await holds(list("AxB", "C"), rule);
      }
    );

    it("go on after a composed word", async () => {
      await open("One", "Two");
      await page.at("One|");
      await page.compose(["n", "に"], "二");
      await page.tap("a", "Enter", "b", "Backspace");
      await holds("One二a", EMPTY, "Two");
    });

    it("/ opens the insert menu, and on-screen keys pick from it", async () => {
      await open("One", rule);
      await page.at("One|");
      await page.tap("Enter", "/");
      expect(await page.menu()).toContain("Quote");
      await page.tap("q", "u", "o");
      expect(await page.menu()).toEqual(["Quote"]);
      await page.tap("Enter");
      await page.tap("I", "n");
      await holds("One", quote("In"), rule);
    });

    it("Enter after composing in the insert menu picks the block", async () => {
      await open("One", rule);
      await page.at("One|");
      await page.tap("Enter", "/");
      await page.compose(["q"], "quo");
      expect(await page.menu()).toEqual(["Quote"]);
      await page.tap("Enter");
      await page.tap("I", "n");
      await holds("One", quote("In"), rule);
    });
  });
}

it("Enter in a paragraph with maths splits from its text boxes", async () => {
  await page.open([MATHS]);
  await page.run(() => {
    const box = document.querySelector<HTMLTextAreaElement>("textarea[data-start='0']");
    if (!box) {
      throw new Error("no text box");
    }
    box.focus();
    box.setSelectionRange(2, 2);
  });
  await page.settle();
  await page.tap("Enter", "y");
  await page.holds(["On", { type: "paragraph@1", text: ["ye ", { math: "x" }, " two"] }]);
});

it("composition in a paragraph with maths text boxes stays one paragraph", async () => {
  await page.open([MATHS]);
  await page.run(() => {
    const box = document.querySelector<HTMLTextAreaElement>("textarea[data-start='0']");
    if (!box) {
      throw new Error("no text box");
    }
    box.focus();
    box.setSelectionRange(4, 4);
  });
  await page.settle();
  await page.compose(["n", "に"], "二");
  await page.holds([{ type: "paragraph@1", text: ["One 二", { math: "x" }, " two"] }]);
});
