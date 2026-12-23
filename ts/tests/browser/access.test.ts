import { describe, expect, it } from "bun:test";
import { Driver, engine } from "./driver";
import { list, quote, rule, styled } from "./places";

const page = new Driver();

/** Everything someone can reach, or that says what is around them. */
const REACHED = [
  "button, input, textarea, select, table, ol, ul, fieldset, [contenteditable='true']",
  "[data-nightfire-editor], [data-nightfire-frame]",
  "[role]:not([role=presentation], [role=status], [aria-hidden])"
].join(", ");

const everything = [
  "One",
  { type: "heading@1", level: 2, text: "Two" },
  styled("x", { math: "a" }, { link: "/a", text: "b" }, { break: true }, "y"),
  { type: "demo.hologram@4", x: 1 },
  {
    type: "table@1",
    caption: "Figures",
    rows: [{ cells: ["A", { body: [quote(list("B", "C"))] }] }]
  },
  { type: "image@1", media: "", alt: "" },
  { type: "code@1", text: "x", language: "js" },
  { type: "markdown@1", text: "Some *words*" },
  { type: "video@1", provider: "youtube", video_id: "" },
  {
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
  },
  rule
];

const problems = () =>
  page.run(() => document.querySelector(".nf-editor__count")?.textContent?.trim() ?? "");

describe(`${engine}, for assistive technology`, () => {
  it("names everything someone can reach, in the engine's own tree", async () => {
    await page.open(everything);
    await page.run(() => window.proof.editor?.check());
    await page.at("One|");
    const { named } = page.hands;
    if (!named) {
      return;
    }
    const found = await named(REACHED);
    expect(found.length).toBeGreaterThan(80);
    expect(found.filter(({ role, name }) => role === "" || name.trim() === "")).toEqual([]);
    const names = found.map(({ role, name }) => `${role}: ${name}`);
    for (const each of [
      "toolbar: Block actions",
      "list: Body",
      "listitem: Paragraph, 1 of 11, level 1",
      "listitem: Hologram, 4 of 11, level 1",
      "listitem: List, 1 of 1, level 3",
      "table: Table",
      "list: Item 1 of 2",
      "button: Move item 1 down",
      "group: Maths",
      "button: Move maths left",
      "button: Remove link",
      "list: Problems in Image"
    ]) {
      expect(names).toContain(each);
    }
  });

  it("names the insert menu and what it offers", async () => {
    await page.open(["One", rule]);
    await page.at("One|");
    await page.press("Enter", "/", "ArrowDown");
    const active = await page.run(
      () =>
        document.getElementById(document.activeElement?.getAttribute("aria-activedescendant") ?? "")
          ?.textContent
    );
    expect(active?.trim()).toBe("Heading");
    const found = await page.hands.named?.("[role=combobox], [role=listbox], [role=option]");
    if (found) {
      expect(found.filter(({ role, name }) => role === "" || name.trim() === "")).toEqual([]);
      expect(found[0]).toMatchObject({ role: "combobox", name: "Add a block" });
      expect(found[1]).toMatchObject({ role: "listbox", name: "Blocks" });
    }
    await page.type("zzz");
    const none = "[role=listbox] + [role=status]";
    expect(await page.run((at) => document.querySelector(at)?.textContent?.trim(), none)).toBe(
      "Nothing by that name fits here."
    );
  });

  it("says what each move, copy and refusal did", async () => {
    await page.open([quote("In"), rule]);
    await page.frame("Rule");
    const said: Array<string> = [];
    for (const key of ["Alt+ArrowUp", "Alt+ArrowUp", "Alt+Shift+ArrowDown", "Mod+c", "Backspace"]) {
      await page.press(key);
      said.push(await page.said());
    }
    await page.press("Mod+z");
    said.push(await page.said());
    expect(said).toEqual([
      "Rule, 1 of 2, level 1, moved up",
      "Already first",
      "Rule, 1 of 2, level 2, moved into Quote",
      "Rule copied",
      "Rule deleted",
      "Undone"
    ]);
    const regions = await page.hands.named?.(".nf-editor [role=status]");
    expect(regions?.every(({ role }) => role === "status") ?? true).toBe(true);
  });

  it("says when there is something to fix, and when there is not", async () => {
    await page.open([rule, { type: "image@1", media: "a", alt: "b" }]);
    expect(await problems()).toBe("");
    await page.frame("Rule");
    await page.press("/");
    await page.type("image");
    await page.press("Enter");
    // The check waits for a pause.
    await Bun.sleep(400);
    expect(await problems()).toBe("1 thing to fix before this can be saved");
    await page.press("Mod+z");
    await Bun.sleep(400);
    expect(await problems()).toBe("");
  });
});
