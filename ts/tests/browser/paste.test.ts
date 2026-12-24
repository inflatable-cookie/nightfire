import { describe, expect, it } from "bun:test";
import { Driver, engine } from "./driver";
import { list, quote, rule, styled } from "./places";

const page = new Driver();
const fixture = (name: string) =>
  Bun.file(new URL(`./fixtures/paste/${name}.html`, import.meta.url)).text();

async function paste(html: string, words = ""): Promise<void> {
  await page.hold(html, words);
  await page.press("Mod+v");
}

// Deliver the raw payload when testing markup or size the browser's own copy
// pipeline might discard before the editor could see it.
async function rawPaste(html: string): Promise<void> {
  await page.run((source) => {
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", {
      value: { getData: (type: string) => (type === "text/html" ? source : "") }
    });
    document.activeElement?.dispatchEvent(event);
  }, html);
  await page.settle();
}

const ordered = (start: number, ...items: ReadonlyArray<unknown>) => ({
  type: "list@1",
  ordered: true,
  start,
  items
});
const cells = (caption?: string) => ({
  type: "table@1",
  ...(caption ? { caption } : {}),
  rows: [{ cells: ["Original"] }]
});

async function saves(): Promise<void> {
  expect(
    await page.run(() => {
      return window.proof.editor?.check();
    })
  ).toBe(true);
}

describe(`${engine}, external paste`, () => {
  it("keeps a web clipboard's heading, quote, list start, rule, code and joined header cells", async () => {
    await page.open([]);
    const before = await page.shape();
    await page.click("Body");
    await paste(await fixture("web"));
    await page.holds([
      { type: "heading@1", level: 2, text: "Field notes" },
      quote("Keep\u00a0dry."),
      ordered(4, { body: ["North", list("High")] }, "South"),
      rule,
      { type: "code@1", text: "rise\n  fall" },
      {
        type: "table@1",
        rows: [
          { cells: [{ header: "column", colspan: 2, body: ["Conditions"] }] },
          { cells: [{ header: "row", rowspan: 2, body: ["Wind"] }, "West"] },
          { cells: ["East"] }
        ]
      }
    ]);
    await saves();
    await page.press("Mod+z");
    expect(await page.shape()).toEqual(before);
  });

  it("leaves a place to type after a pasted rule without saving an empty paragraph", async () => {
    await page.open(["Before"]);
    await page.at("Before|");
    await paste("<hr>");
    await page.holds(["Before", rule]);
    await saves();
    await page.type("After");
    await page.holds(["Before", rule, "After"]);
    await page.press("Mod+z");
    await page.holds(["Before", rule]);
    await page.press("Mod+z");
    await page.holds(["Before"]);
  });

  it("reads Word list levels and skips marker spans", async () => {
    await page.open(["Before"]);
    await page.at("Before|");
    await paste(await fixture("word"));
    await page.holds(["Before", ordered(1, "A1", { body: ["B1", ordered(1, "C2")] })]);
    await saves();
  });

  it("reads Google Docs nested lists beside their owning item", async () => {
    await page.open(["Before"]);
    await page.at("Before|");
    await paste(await fixture("google-docs"));
    await page.holds(["Before", ordered(1, { body: ["1", ordered(1, "11")] })]);
    await saves();
  });

  it("imports Word bullets without a list stylesheet", async () => {
    await page.open(["Before"]);
    await page.at("Before|");
    await rawPaste(
      "<p class=MsoListParagraph style='mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>·<span>&nbsp;&nbsp;</span></span><![endif]>One</p>"
    );
    await page.holds(["Before", list("One")]);
  });

  it("matches Word list keys and bullet formats in any letter case", async () => {
    await page.open(["Before"]);
    await page.at("Before|");
    await rawPaste(
      "<style>@list L0:level1 {mso-level-number-format:decimal;mso-level-start-at:3;} @list L1:level1 {mso-level-number-format:Bullet;}</style>" +
        "<p class=MsoListParagraph style='mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>·<span>&nbsp;&nbsp;</span></span><![endif]>One</p>" +
        "<p class=MsoListParagraph style='mso-list:L1 level1 lfo2'><![if !supportLists]><span style='mso-list:Ignore'>·<span>&nbsp;&nbsp;</span></span><![endif]>Two</p>"
    );
    await page.holds(["Before", ordered(3, "One"), list("Two")]);
    await saves();
  });

  it("clears bold for font weights from 100 to 500 inside bold text", async () => {
    await page.open([]);
    await page.click("Body");
    await paste(
      '<p><b>Keep <span style="font-weight: 400">light</span> <span style="font-weight: 450">between</span> <span style="font-weight: 500">medium</span> <span style="font-weight: 700">heavy</span></b></p>'
    );
    await page.holds([
      styled(
        { text: "Keep ", styles: ["strong"] },
        "light",
        { text: " ", styles: ["strong"] },
        "between",
        { text: " ", styles: ["strong"] },
        "medium",
        { text: " ", styles: ["strong"] },
        { text: "heavy", styles: ["strong"] }
      )
    ]);
    await saves();
  });

  it("leaves out HTML list items with nothing storable and a list with no items left", async () => {
    await page.open([]);
    await page.click("Body");
    await paste(
      "<ul><li></li><li><button>Pick</button></li><li>Kept</li><li><ul><li>Deep</li></ul></li></ul><ul><li> </li></ul>"
    );
    await page.holds([list("Kept", { body: [list("Deep")] })]);
    await saves();
  });

  it("leaves out empty Word list paragraphs", async () => {
    await page.open(["Before"]);
    await page.at("Before|");
    await rawPaste(
      "<p class=MsoListParagraph style='mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>·<span>&nbsp;&nbsp;</span></span><![endif]></p>" +
        "<p class=MsoListParagraph style='mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>·<span>&nbsp;&nbsp;</span></span><![endif]>One</p>"
    );
    await page.holds(["Before", list("One")]);
    await saves();
  });

  it("reads all plain lines literally", async () => {
    await page.open(["Before"]);
    await page.at("Before|");
    await page.press("Enter");
    await paste("", "**bold**\n# x\n- x\n1. x");
    await page.holds(["Before", "**bold**", "# x", "- x", "1. x"]);
    await saves();
  });

  it("replaces a selection across lines as one undo and leaves the caret before the suffix", async () => {
    await page.open(["First keep", "discard", "Last suffix"]);
    await page.drag("First |keep", "Last| suffix");
    await paste("<p><strong>New</strong></p>");
    await page.holds([styled("First ", { text: "New", styles: ["strong"] }, " suffix")]);
    await page.press("Mod+z");
    await page.holds(["First keep", "discard", "Last suffix"]);
    await page.press("Mod+Shift+z");
    expect(await page.run(() => window.getSelection()?.anchorOffset)).toBe(3);
    await page.type("!");
    await page.holds([styled("First ", { text: "New!", styles: ["strong"] }, " suffix")]);
  });

  it("drops blank paragraphs and trailing breaks, keeping hard breaks and no-break spaces within text", async () => {
    await page.open([]);
    await page.click("Body");
    await paste("<p>&nbsp;</p><p></p><br><br><p>One&nbsp;two<br>three<br><br></p>");
    await page.holds([styled("One\u00a0two", { break: true }, "three")]);
    await saves();
  });

  it("keeps accepted blocks and flattens disallowed blocks at each depth", async () => {
    await page.run(async () => {
      await window.proof.open(["Before"], { field: "demo.answer" });
    });
    await page.at("Before|");
    await paste(
      "<blockquote><p>Quote</p></blockquote><ol><li>Top<ul><li>Deep</li></ul></li></ol><pre>Code</pre>"
    );
    expect(await page.run(() => window.proof.editor?.content())).toEqual([
      "BeforeQuote",
      { type: "list@1", ordered: true, items: [{ body: ["Top", "Deep"] }] },
      "Code"
    ]);
    expect(await page.said()).toContain("Some structure did not fit");
    await saves();
  });

  it("leaves out list items and lists that the destination's schema empties", async () => {
    await page.run(async () => {
      await window.proof.open(["Before"], { field: "demo.answer" });
    });
    await page.at("Before|");
    // demo.answer allows no rules, so a rule-only item narrows to nothing. Its list and an
    // all-empty list go, but an item holding only a nested list stays.
    await paste(
      "<ol><li><hr></li><li>Kept</li><li><hr></li></ol><ul><li><hr></li></ul><ol><li><ul><li>Deep</li></ul></li></ol>"
    );
    expect(await page.run(() => window.proof.editor?.content())).toEqual([
      "Before",
      { type: "list@1", ordered: true, items: ["Kept"] },
      { type: "list@1", ordered: true, items: ["Deep"] }
    ]);
    await saves();
  });

  it("flattens the structure in a caption and keeps its edit separate from typing", async () => {
    await page.open([cells("Side")]);
    await page.click("Caption");
    await page.press("End");
    await page.type(" ");
    await paste("<ol><li>One</li><li>Two</li></ol><table><tr><td>A</td><td>B</td></tr></table>");
    await page.holds([cells("Side One Two A B")]);
    await page.press("Mod+z");
    await page.holds([cells("Side ")]);
    await page.press("Mod+Shift+z");
    await page.type("!");
    await page.holds([cells("Side One Two A B!")]);
  });

  it("drops active or embedded content and refuses unsafe links without loading resources", async () => {
    await page.open(["Before "]);
    await page.at("Before |");
    await rawPaste(`
      <script>document.body.dataset.pasteRan = "yes"</script>
      <p style="background-image:url(/clipboard-probe-style)">
        <a href="javascript:void(0)">One</a>
        <a href="/\\other.example">Two</a>
        <a href="https://example.com/safe">Three</a>
        <img src="/clipboard-probe-image" onerror="document.body.dataset.pasteRan = 'yes'">
        <iframe src="/clipboard-probe-frame"></iframe>
        <svg><image href="/clipboard-probe-vector"></image></svg>
      </p>`);
    await page.holds([
      styled("Before One Two ", { link: "https://example.com/safe", text: "Three" })
    ]);
    expect(await page.said()).toContain("unsupported content");
    expect(
      await page.run(() => ({
        ran: document.body.dataset.pasteRan ?? null,
        loaded: performance
          .getEntriesByType("resource")
          .some((entry) => entry.name.includes("clipboard-probe"))
      }))
    ).toEqual({ ran: null, loaded: false });
    await saves();
  });

  it("leaves the selection and document alone on oversized or deeply nested paste", async () => {
    await page.open(["Keep"]);
    await page.at("[Keep]");
    for (const html of [
      "x".repeat(262_145),
      "<div>".repeat(33) + "x" + "</div>".repeat(33),
      "<span></span>".repeat(4097),
      '<table><tr><td colspan="1000" rowspan="9">Wide</td></tr>' +
        "<tr></tr>".repeat(8) +
        "</table>"
    ]) {
      await rawPaste(html);
      expect(await page.said()).toContain("Copy a smaller section");
      await page.holds(["Keep"]);
      expect(await page.run(() => getSelection()?.toString())).toBe("Keep");
    }
  });
});
