import { describe, expect, it } from "bun:test";
import { Driver, engine } from "./driver";
import { list, places, quote, rule, styled, tip } from "./places";

const page = new Driver();

const strong = (text: string) => ({ text, styles: ["strong"] });
const captioned = (caption: unknown) => ({
  type: "table@1",
  caption,
  rows: [{ cells: ["A", "B"] }]
});
const table = (...rows: ReadonlyArray<ReadonlyArray<unknown>>) => ({
  type: "table@1",
  rows: rows.map((cells) => ({ cells }))
});
const EMPTY = { type: "paragraph@1", text: "" };
const heading = (level: number, text: string) => ({ type: "heading@1", level, text });

for (const { place, open, holds } of places(page)) {
  describe(`${engine}, ${place}`, () => {
    describe("composing", () => {
      it("puts in what was chosen, and Enter to choose it splits nothing", async () => {
        await open("One", "Two");
        await page.at("One|");
        await page.compose(["n", "に", "にほ", "にほん"], "日本");
        await holds("One日本", "Two");
        await page.type("x");
        await page.press("Enter");
        await page.type("y");
        await holds("One日本x", "y", "Two");
      });

      it("stops only the key that ended the word", async () => {
        await open("One", "Two");
        await page.at("One|");
        await page.listen();
        await page.compose(["n"], "二");
        await page.press("Enter");
        await page.compose(["n"], "三");
        await page.press("Enter");
        await holds("One二", "三", EMPTY, "Two");
        // Only the Mac's input method sends keys here: the first of each word, and the
        // Enter that chooses it, which the text must not get.
        const keys = engine === "webview" ? [229, 13, 229, 13] : [13, 13];
        expect(await page.heard()).toEqual(keys);
      });

      it("works in an empty paragraph, and undoes", async () => {
        await open("One", rule);
        await page.at("One|");
        await page.press("Enter");
        await page.compose(["n", "に"], "二");
        await holds("One", "二", rule);
        await page.press("Mod+z");
        await holds("One", EMPTY, rule);
        await page.press("Mod+Shift+z");
        await holds("One", "二", rule);
      });

      it("replaces a selection", async () => {
        await open("One two", rule);
        await page.at("One [two]");
        await page.compose(["n", "に"], "二");
        await holds("One 二", rule);
      });

      it("Enter to choose does not start a list item", async () => {
        await open(list("A", "B"), rule);
        await page.at("A|");
        await page.compose(["n", "に"], "二");
        await holds(list("A二", "B"), rule);
        await page.press("Enter");
        await page.type("x");
        await holds(list("A二", "x", "B"), rule);
      });

      it("Enter to choose does not split a paragraph in text boxes", async () => {
        await open(styled("x", { text: "2", styles: ["superscript"] }), rule);
        await page.click("Paragraph");
        await page.press("ArrowRight", "ArrowLeft");
        await page.compose(["n", "に"], "二");
        const { body } = await page.shape();
        expect(JSON.stringify(body)).toContain("二");
        expect(JSON.stringify(body).match(/paragraph@1/g)).toHaveLength(1);
      });

      it("Enter to choose a word in the insert menu adds nothing", async () => {
        await open("One", rule);
        await page.at("One|");
        await page.press("Enter", "/");
        await page.compose(["q"], "quo");
        expect(await page.menu()).toEqual(["Quote"]);
        await page.press("Enter");
        await page.type("In");
        await holds("One", quote("In"), rule);
      });
    });

    describe("pasting from another app", () => {
      it("keeps headings, styles and links, and drops the rest", async () => {
        await open("One", "End");
        await page.at("One|");
        await page.hold(
          `<meta charset="utf-8"><style>p { color: red }</style>
          <h2 style="color: #111">Title</h2>
          <p class="MsoNormal"><span style="color:#111">Some </span><b>bold</b>, <i>slanted</i>
          and <a href="https://example.com/a" onclick="x()">linked</a> words.</p>
          <p><a href="javascript:alert(1)">Bad link</a><img src="x" onerror="alert(1)"></p>`,
          "Title\nSome bold, slanted and linked words.\nBad link"
        );
        await page.press("Enter", "Mod+v");
        await holds(
          "One",
          heading(2, "Title"),
          styled(
            "Some ",
            strong("bold"),
            ", ",
            { text: "slanted", styles: ["emphasis"] },
            " and ",
            { link: "https://example.com/a", text: "linked" },
            " words."
          ),
          "Bad link",
          "End"
        );
        await page.press("Mod+z");
        await holds("One", EMPTY, "End");
      });

      it("keeps nested lists and tables", async () => {
        await open("One", rule);
        await page.at("One|");
        await page.hold(
          `<ul><li>Apple</li><li>Pear<ul><li>Green</li></ul></li></ul>
          <table><tr><td>A</td><td><b>B</b></td></tr><tr><td>C</td><td>D</td></tr></table>`,
          "Apple\nPear\nGreen\nA\tB\nC\tD"
        );
        await page.press("Enter", "Mod+v");
        await holds(
          "One",
          list("Apple", { body: ["Pear", list("Green")] }),
          table(["A", { body: [styled(strong("B"))] }], ["C", "D"]),
          rule
        );
        await page.press("Mod+z");
        await holds("One", EMPTY, rule);
      });

      it("makes a paragraph of each plain line", async () => {
        await open("One", rule);
        await page.at("One|");
        await page.hold("", "Two\nThree\r\nFour");
        await page.press("Enter", "Mod+v");
        await holds("One", "Two", "Three", "Four", rule);
      });

      it("pastes onto a block as paragraphs after it", async () => {
        await open(rule, "End");
        await page.at("End|");
        await page.hold("<p>Two</p><p><b>Three</b></p>", "Two\n\nThree");
        await page.frame("Rule");
        await page.press("Mod+v");
        await holds(rule, "Two", styled(strong("Three")), "End");
      });
    });

    describe("in text boxes", () => {
      const raised = { text: "2", styles: ["superscript"] };

      it("types, crosses pieces, splits and joins", async () => {
        await open("One", styled("x", raised, "y"), rule);
        await page.frame("Paragraph, 2 of 3");
        await page.press("Enter");
        await page.type("z");
        await holds("One", styled("x", raised, "yz"), rule);
        await page.press("ArrowLeft", "ArrowLeft", "ArrowLeft");
        await page.press("ArrowLeft", "ArrowLeft", "Backspace");
        await page.type("-");
        await holds(styled("One-x", raised, "yz"), rule);
        await page.press("Enter");
        await page.type("w");
        await holds("One-", styled("wx", raised, "yz"), rule);
        await page.press("Mod+z", "Mod+z");
        await holds(styled("One-x", raised, "yz"), rule);
      });

      it("the style buttons change what is selected, and keep the place", async () => {
        await open("One two", rule);
        await page.at("One [two]");
        await page.click("More styles");
        await page.click("Raised");
        await holds(styled("One ", { text: "two", styles: ["superscript"] }), rule);
        await page.type("x");
        await holds(styled("One ", { text: "x", styles: ["superscript"] }), rule);
      });

      it("adds maths, moves it and takes it away", async () => {
        await open("One", rule);
        await page.at("One|");
        await page.click("More styles");
        await page.click("Maths");
        await page.type("x^2");
        await holds(styled("One", { math: "x^2" }), rule);
        await page.click("Move maths left");
        await holds(styled({ math: "x^2" }, "One"), rule);
        await page.click("Remove maths");
        await holds("One", rule);
        await page.type("y");
        await holds("yOne", rule);
      });

      it("the buttons work in a caption, which goes back to one line after", async () => {
        await open(captioned(["Fig ", { math: "a" }, " b"]), "End");
        await page.click("Maths, as TeX");
        await page.click("Move maths left");
        await holds(captioned([{ math: "a" }, "Fig  b"]), "End");
        await page.click("Remove maths");
        await holds(captioned("Fig  b"), "End");
        await page.type("x");
        await holds(captioned("xFig  b"), "End");
        await page.at("End|");
        expect(await page.run(() => document.querySelector(".nf-pieces"))).toBeNull();
      });
    });

    describe("in a table", () => {
      it("Tab goes from cell to cell and adds a row, and Escape leaves", async () => {
        await open(table(["A1", "B1"]), "End");
        await page.at("A1|");
        await page.press("Tab");
        await page.type("x");
        await holds(table(["A1", "xB1"]), "End");
        await page.press("Tab");
        await page.type("y");
        await holds(table(["A1", "xB1"], ["y", {}]), "End");
        await page.press("Shift+Tab");
        await page.type("z");
        await holds(table(["A1", "zxB1"], ["y", {}]), "End");
        await page.press("Escape", "Escape");
        expect(await page.focused()).toStartWith("Table, 1 of 2");
      });

      it("the buttons act on the cell with the caret, and typing goes on", async () => {
        await open(table(["A1", "B1"]), "End");
        await page.at("A1|");
        await page.click("Row below");
        await page.type("x");
        await holds(table(["A1", "B1"], ["x", {}]), "End");
        await page.at("A1|");
        await page.click("Merge right");
        await holds(table([{ body: ["A1", "B1"], colspan: 2 }], ["x", {}]), "End");
        await page.press("Mod+z", "Mod+z", "Mod+z");
        await holds(table(["A1", "B1"]), "End");
      });
    });

    describe("with the mouse", () => {
      it("the bar moves, adds, deletes and undoes, and the caret stays", async () => {
        await open("One", "Two", rule);
        await page.at("Tw|o");
        await page.click("Move up");
        await holds("Two", "One", rule);
        await page.at("Tw|o");
        await page.click("Add a block");
        await page.type("quo");
        await page.press("Enter");
        await page.type("In");
        await holds("Two", quote("In"), "One", rule);
        await page.click("Undo");
        await page.click("Undo");
        await holds("Two", "One", rule);
        await page.at("Tw|o");
        await page.click("Delete");
        await holds("One", rule);
        expect(await page.focused()).toStartWith("Paragraph, 1 of 2");
      });

      it("the bar copies, cuts and pastes", async () => {
        await open(tip("In"), rule);
        await page.frame("Tip");
        await page.click("Cut");
        await holds(rule);
        await page.click("Paste");
        await holds(rule, tip("In"));
        await page.click("Duplicate");
        await holds(rule, tip("In"), tip("In"));
      });

      it("the menu takes a click, and shuts when the page is clicked", async () => {
        await open("One", rule);
        await page.at("One|");
        await page.press("Enter", "/");
        await page.pick("Quote");
        await page.type("In");
        await holds("One", quote("In"), rule);
        await page.at("In|");
        await page.press("Enter", "/");
        expect(await page.menu()).not.toBeNull();
        await page.at("One|");
        expect(await page.menu()).toBeNull();
        await page.type("x");
        await holds("Onex", quote("In", EMPTY), rule);
      });

      it("list buttons add, move and delete items", async () => {
        await open(list("A", "B"), rule);
        await page.at("A|");
        await page.click("+ Add item");
        await page.type("C");
        await holds(list("A", "B", "C"), rule);
        await page.click("Move item 3 up");
        await holds(list("A", "C", "B"), rule);
        await page.click("Delete item 1");
        await holds(list("C", "B"), rule);
      });
    });
  });
}
