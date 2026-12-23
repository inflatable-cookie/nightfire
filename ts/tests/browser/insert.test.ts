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
