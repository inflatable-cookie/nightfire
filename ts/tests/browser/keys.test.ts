import { describe, expect, it } from "bun:test";
import { Driver, engine } from "./driver";
import { list, places, quote, rule, styled, tip } from "./places";

const page = new Driver();

for (const { place, depth, open, holds } of places(page)) {
  const level = `level ${depth}`;

  describe(`${engine}, ${place}`, () => {
    describe("in a field", () => {
      it("types where the click was", async () => {
        await open("One", "Two");
        await page.at("Tw|o");
        await page.type("ENTY tw");
        await holds("One", "TwENTY two");
      });

      it("types in an empty paragraph", async () => {
        await open("One", rule);
        await page.at("One|");
        await page.press("Enter");
        await page.type("Two words");
        await holds("One", "Two words", rule);
      });

      it("Enter splits, and goes on in the new paragraph", async () => {
        await open("OneTwo", "End");
        await page.at("One|Two");
        await page.press("Enter");
        await page.type("x");
        await holds("One", "xTwo", "End");
      });

      it("Backspace at the start joins, and goes on at the join", async () => {
        await open("One", "Two");
        await page.at("|Two");
        await page.press("Backspace");
        await page.type("-");
        await holds("One-Two");
      });

      it("Backspace joins across a block between", async () => {
        await open("One", rule, "", "End");
        await page.at("|End");
        await page.press("Backspace", "Backspace");
        expect(await page.focused()).toBe(`Rule, 2 of 3, ${level}`);
        await holds("One", rule, "End");
      });

      it("Left and Right move the cursor, across paragraphs too", async () => {
        await open("One", "Two");
        await page.at("One|");
        await page.press("ArrowRight");
        await page.type("x");
        await holds("One", "xTwo");
        await page.press("ArrowLeft", "ArrowLeft", "ArrowLeft");
        await page.type("y");
        await holds("Onye", "xTwo");
      });

      it("Up and Down cross from paragraph to block and back", async () => {
        await open("One", rule, "Two");
        await page.at("One|");
        await page.press("ArrowDown");
        expect(await page.focused()).toBe(`Rule, 2 of 3, ${level}`);
        await page.press("ArrowDown", "Enter");
        await page.type("!");
        await holds("One", rule, "Two!");
        await page.at("|Two!");
        await page.press("ArrowUp");
        expect(await page.focused()).toBe(`Rule, 2 of 3, ${level}`);
      });

      it("Escape selects the block, then its parent", async () => {
        await open("One", "Two");
        await page.at("Tw|o");
        await page.press("Escape");
        expect(await page.focused()).toBe(`Paragraph, 2 of 2, ${level}`);
        await page.press("Escape");
        expect(await page.focused()).toBe(
          depth === 1 ? `Paragraph, 2 of 2, ${level}` : "List, 1 of 1, level 3"
        );
      });

      it("Alt+Up and Alt+Down move the block and keep the caret", async () => {
        await open("One", "Two", rule);
        await page.at("Tw|o");
        await page.press("Alt+ArrowUp");
        await page.type("x");
        await holds("Twxo", "One", rule);
        await page.press("Alt+ArrowDown", "Alt+ArrowDown");
        await page.type("y");
        await holds("One", rule, "Twxyo");
      });

      it("/ on an empty line adds a block from the menu", async () => {
        await open("One", rule);
        await page.at("One|");
        await page.press("Enter", "/");
        expect(await page.menu()).toContain("Quote");
        await page.type("quo");
        expect(await page.menu()).toEqual(["Quote"]);
        await page.press("Enter");
        await page.type("Said");
        await holds("One", quote("Said"), rule);
      });

      it("Escape closes the menu, and typing goes on", async () => {
        await open("One", rule);
        await page.at("One|");
        await page.press("Enter", "/", "ArrowDown", "Escape");
        expect(await page.menu()).toBeNull();
        await page.type("Two");
        await holds("One", "Two", rule);
      });

      it("/ inside words is only a slash", async () => {
        await open("One", rule);
        await page.at("One|");
        await page.type("/2");
        await holds("One/2", rule);
      });

      it("selects across paragraphs, and typing replaces them", async () => {
        await open("One", "Two", "Three");
        await page.at("On|e");
        await page.press("Shift+ArrowDown", "Shift+ArrowDown", "Shift+ArrowUp");
        await page.press("Shift+ArrowDown", ...Array.from({ length: 5 }, () => "Shift+ArrowRight"));
        await page.type("x");
        await holds("Onx");
      });

      it("selects with a drag across paragraphs", async () => {
        await open("One", "Two");
        await page.drag("On|e", "T|wo");
        await page.type("x");
        await holds("Onxwo");
      });

      it("Enter replaces a selection across paragraphs", async () => {
        await open("One", "Two");
        await page.drag("On|e", "T|wo");
        await page.press("Enter");
        await page.type("x");
        await holds("On", "xwo");
      });

      it("Backspace deletes a selection across paragraphs", async () => {
        await open("One", "Two");
        await page.at("On|e");
        await page.press("Shift+ArrowRight", "Shift+ArrowRight", "Shift+ArrowRight", "Backspace");
        await page.type("x");
        await holds("Onxwo");
      });

      it("copies and pastes words", async () => {
        await open("One two", "End");
        await page.at("One[ two]");
        await page.press("Mod+c");
        await page.at("End|");
        await page.press("Mod+v");
        await page.type("!");
        await holds("One two", "End two!");
      });

      it("cuts words, and undo puts them back", async () => {
        await open("One two", "End");
        await page.at("One[ two]");
        await page.press("Mod+x");
        await holds("One", "End");
        await page.press("Mod+z");
        await holds("One two", "End");
        await page.press("Mod+Shift+z", "Mod+v");
        await holds("One two", "End");
      });

      it("copies paragraphs across, and pastes them as paragraphs", async () => {
        await open("One", "Two", rule, "End");
        await page.at("|One");
        await page.press(...Array.from({ length: 7 }, () => "Shift+ArrowRight"), "Mod+c");
        await page.at("End|");
        await page.press("Enter", "Mod+v");
        await page.type("!");
        await holds("One", "Two", rule, "End", "One", "Two!");
      });

      it("Mod with B and I style the words", async () => {
        await open("One two", rule);
        await page.at("One [two]");
        await page.press("Mod+b", "Mod+i");
        await holds(styled("One ", { text: "two", styles: ["strong", "emphasis"] }), rule);
      });

      it("undo and redo keep the caret where the change was", async () => {
        await open("OneTwo", rule);
        await page.at("One|Two");
        await page.press("Enter", "Mod+z");
        await holds("OneTwo", rule);
        await page.type("x");
        await holds("OnexTwo", rule);
        await page.press("Mod+z", "Mod+Shift+z");
        await holds("OnexTwo", rule);
        await page.type("y");
        await holds("OnexyTwo", rule);
      });
    });

    describe("in a list", () => {
      it("Enter starts the next item, and leaves from an empty last one", async () => {
        await open(list("AB"), rule);
        await page.at("A|B");
        await page.press("Enter");
        await page.type("x");
        await holds(list("A", "xB"), rule);
        await page.press("ArrowRight", "Enter");
        await page.type("C");
        await holds(list("A", "xB", "C"), rule);
        await page.press("Enter", "Enter");
        await page.type("Out");
        await holds(list("A", "xB", "C"), "Out", rule);
      });

      it("Backspace joins the item above, and takes the first one out", async () => {
        await open("Intro", list("A", "B"));
        await page.at("|B");
        await page.press("Backspace");
        await page.type("-");
        await holds("Intro", list("A-B"));
        await page.press("ArrowLeft", "ArrowLeft", "Backspace");
        await page.type("x");
        await holds("Intro", "xA-B");
      });

      it("Backspace leaves an item whose words were deleted", async () => {
        await open(list("A", "B"), rule);
        await page.at("B|");
        await page.press("Enter");
        await page.type("x");
        await page.press("Backspace", "Backspace");
        await page.type("y");
        await holds(list("A", "By"), rule);
      });

      it("Down and Up go from item to item", async () => {
        await open(list("A", "B"), rule);
        await page.at("A|");
        await page.press("ArrowDown");
        await page.type("x");
        await holds(list("A", "xB"), rule);
        await page.press("ArrowLeft", "ArrowUp");
        await page.type("y");
        await holds(list("Ay", "xB"), rule);
      });

      it("Alt+Down moves the item with its only paragraph", async () => {
        await open(list("A", "B"), rule);
        await page.at("A|");
        await page.press("Alt+ArrowDown");
        await page.type("x");
        await holds(list("B", "Ax"), rule);
      });
    });

    describe("on a block", () => {
      it("Enter edits its first field", async () => {
        await open(quote("Words"), rule);
        await page.frame(`Quote, 1 of 2, ${level}`);
        await page.press("Enter");
        await page.type("x");
        await holds(quote("xWords"), rule);
      });

      it("arrows walk the level, the parent and the first child", async () => {
        await open("One", quote("In"), rule);
        await page.frame(`Paragraph, 1 of 3, ${level}`);
        await page.press("ArrowDown", "ArrowDown");
        expect(await page.focused()).toBe(`Rule, 3 of 3, ${level}`);
        await page.press("ArrowUp", "ArrowRight");
        expect(await page.focused()).toBe(`Paragraph, 1 of 1, level ${depth + 1}`);
        await page.press("ArrowLeft");
        expect(await page.focused()).toBe(`Quote, 2 of 3, ${level}`);
      });

      it("Alt with an arrow moves it, and says so", async () => {
        await open(quote("In"), "Two");
        await page.frame(`Quote, 1 of 2, ${level}`);
        await page.press("Alt+ArrowDown");
        await holds("Two", quote("In"));
        expect(await page.focused()).toBe(`Quote, 2 of 2, ${level}`);
        expect(await page.said()).toBe(`Quote, 2 of 2, ${level}, moved down`);
      });

      it("Alt+Shift with an arrow moves it in, and out again", async () => {
        await open(quote("In"), rule);
        await page.frame(`Rule, 2 of 2, ${level}`);
        await page.press("Alt+Shift+ArrowUp");
        await holds(quote("In", rule));
        expect(await page.focused()).toBe(`Rule, 2 of 2, level ${depth + 1}`);
        await page.press("Alt+Shift+ArrowDown");
        await holds(quote("In"), rule);
        expect(await page.focused()).toBe(`Rule, 2 of 2, ${level}`);
      });

      it("/ opens the menu, and Enter adds after it", async () => {
        await open(rule, "End");
        await page.frame(`Rule, 1 of 2, ${level}`);
        await page.press("/");
        await page.type("quo");
        await page.press("Enter");
        await page.type("In");
        await holds(rule, quote("In"), "End");
      });

      it("Backspace deletes it and goes to the next, then the previous", async () => {
        await open("One", quote("In"), rule);
        await page.frame(`Quote, 2 of 3, ${level}`);
        await page.press("Backspace");
        expect(await page.focused()).toBe(`Rule, 2 of 2, ${level}`);
        await page.press("Backspace");
        expect(await page.focused()).toBe(`Paragraph, 1 of 1, ${level}`);
        await holds("One");
      });

      it("Mod with D, C, X and V duplicates, copies, cuts and pastes", async () => {
        await open(tip("In"), rule);
        await page.frame(`Tip, 1 of 2, ${level}`);
        await page.press("Mod+d");
        await holds(tip("In"), tip("In"), rule);
        expect(await page.focused()).toBe(`Tip, 2 of 3, ${level}`);
        await page.press("Mod+x");
        await holds(tip("In"), rule);
        expect(await page.focused()).toBe(`Rule, 2 of 2, ${level}`);
        await page.press("Mod+v");
        await holds(tip("In"), rule, tip("In"));
        await page.press("Mod+c");
        expect(await page.said()).toBe("Tip copied");
        await page.press("Mod+v");
        await holds(tip("In"), rule, tip("In"), tip("In"));
        await page.press("Mod+z", "Mod+z");
        await holds(tip("In"), rule);
        await page.press("Mod+Shift+z");
        await holds(tip("In"), rule, tip("In"));
      });

      it("pastes a copied block's words into text", async () => {
        await open(tip("In"), "End");
        await page.frame(`Tip, 1 of 2, ${level}`);
        await page.press("Mod+c");
        await page.at("End|");
        await page.press("Mod+v");
        await holds(tip("In"), "EndIn");
      });

      it("pastes words from text as a block", async () => {
        await open("One two", rule);
        await page.at("One [two]");
        await page.press("Mod+c");
        await page.frame(`Rule, 2 of 2, ${level}`);
        await page.press("Mod+v");
        await holds("One two", rule, "two");
      });
    });
  });
}
