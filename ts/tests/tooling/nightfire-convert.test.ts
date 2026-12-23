import { beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { convertInput } from "../../scripts/convert";
import type { ConversionRules } from "../../scripts/convert";
import { convertMarkdown } from "../../scripts/convert/markdown";
import { record, Report } from "../../scripts/convert/report";
import { loadNightfireWasm } from "../../src/wasm";
import demo from "../fixtures/demo-catalogue.json";
import type { NightfireCatalogue } from "../../src/wasm";

const sourceSchema = "demo:pages/body";
const rules: ConversionRules = {
  schemas: { [sourceSchema]: { schema: "demo.convert@1" } },
  maths: "typeset"
};
let catalogue: NightfireCatalogue;

beforeAll(async () => {
  const wasm = await loadNightfireWasm();
  const field = demo.documents["demo.lesson"].fields[0];
  if (!field) {
    throw new Error("Missing demo body declaration.");
  }
  catalogue = wasm.loadCatalogue({
    ...demo,
    documents: {
      ...demo.documents,
      "demo.convert": { fields: [{ ...field, required: false }], version: 1 },
      "demo.empty": { fields: [{ ...field, kind: { ...field.kind, min: 0 } }], version: 1 }
    }
  });
});

describe("converter CLI status", () => {
  test.each([
    ["export default { schemas: {}, maths: 'literal' };", 1],
    ["export default { schemas: {}, maths: 'unknown' };", 3],
    ["throw new Error('Bad rules import');", 3]
  ])("distinguishes review from invalid rules in %s", (module, status) => {
    const directory = mkdtempSync(join(tmpdir(), "nightfire-convert-"));
    try {
      const rulesFile = join(directory, "rules.ts");
      const input = join(directory, "input.json");
      writeFileSync(rulesFile, module);
      writeFileSync(input, JSON.stringify({ schema: sourceSchema, blocks: [] }));
      const result = Bun.spawnSync([
        process.execPath,
        join(import.meta.dir, "../../scripts/nightfire-convert.ts"),
        join(import.meta.dir, "../fixtures/demo-catalogue.json"),
        rulesFile,
        input
      ]);
      expect(result.exitCode).toBe(status);
      if (status === 3) {
        expect(result.stdout.toString()).toBe("");
        expect(result.stderr.toString()).toContain("Invalid rules module");
      } else {
        expect(result.stdout.toString()).toContain("envelope_schema");
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

function old(type: string, data: unknown) {
  return { type, version: "initial", data };
}
const markdown = (text: string) => old("markdown", { text });
const rich = (...content: Array<unknown>) =>
  old("rich_text", { document: { type: "doc", content } });
const textNode = (text: string, ...marks: Array<unknown>) => ({ type: "text", text, marks });
const node = (type: string, content: Array<unknown> = [], attrs?: unknown) => ({
  type,
  content,
  attrs
});
const paragraph = (...content: Array<unknown>) => node("paragraph", content);
const table = (...rows: Array<unknown>) => old("table", { rows });
const video = (
  provider?: string,
  id?: string,
  originalUrl?: string,
  extra?: Record<string, unknown>
) =>
  old("video", {
    embed: { provider, id, originalUrl, ...extra },
    title: "A film",
    caption: "At the docks"
  });

function raw(source: string, policy = rules) {
  return convertInput(new TextEncoder().encode(source), catalogue, policy);
}

function run(blocks: Array<unknown>, policy = rules) {
  return raw(JSON.stringify({ schema: sourceSchema, blocks }), policy);
}

function body(...values: Array<unknown>) {
  return { schema: "demo.convert@1", ...(values.length ? { body: values } : {}) };
}

function review(block: unknown, code: string, pointer?: string) {
  const report = run([block]);
  expect(report).not.toHaveProperty("output");
  expect(report.review).toContainEqual(
    expect.objectContaining({
      code,
      ...(pointer === undefined ? {} : { pointer }),
      suggestion: expect.anything()
    })
  );
}

function compare(source: string, changed: string) {
  return compareParsed(source, catalogue.parseMarkdown(changed));
}

function compareParsed(source: string, parsed: ReturnType<NightfireCatalogue["parseMarkdown"]>) {
  const comparator = {
    parseMarkdown: () => parsed,
    checkField: catalogue.checkField.bind(catalogue),
    tidyField: catalogue.tidyField.bind(catalogue)
  };
  const report = new Report();
  convertMarkdown(comparator, source, "typeset", false, "/text", report, () => undefined);
  return report.review.map(({ code }) => code);
}

const wasmRules = (schema: string): ConversionRules => ({
  ...rules,
  schemas: { [sourceSchema]: { schema } }
});

describe("envelope and declared destination", () => {
  const legacyNumber = (literal: string) =>
    '{"schema":"' +
    sourceSchema +
    '","blocks":[{"type":"demo.number","version":"initial","data":{"value":' +
    literal +
    "}}]}";
  const decimalRules: ConversionRules = {
    ...rules,
    schemas: { [sourceSchema]: { field: "demo.markdown", shape: "markdown" } },
    block: (block) => [{ type: "markdown@1", text: String(record(block.data)?.value) }]
  };

  test.each([
    ["0.5", "0.5"],
    ["-2.500e-1", "-0.25"],
    ["9007199254740992", "9007199254740992"]
  ])("passes exact legacy number %s through the host mapping", (literal, text) => {
    expect(raw(legacyNumber(literal), decimalRules)).toHaveProperty("output", text);
  });

  test.each(["12345678901234567890", "0.50000000000000001", "0.1", "1e-999", "1e999"])(
    "refuses inexact legacy number %s before invoking host rules",
    (literal) => {
      const result = raw(legacyNumber(literal), {
        ...decimalRules,
        block: () => {
          throw new Error("The host must never see a rounded value.");
        }
      });
      expect(result).not.toHaveProperty("output");
      expect(result.review).toEqual([
        expect.objectContaining({
          code: "core.json.number_invalid",
          pointer: "/blocks/0/data/value"
        })
      ]);
    }
  );

  test("strict legacy admission still checks syntax, Unicode, duplicates and limits", () => {
    const invalid = [
      [legacyNumber("1e+"), "syntax_invalid"],
      [legacyNumber(String.raw`1,"val\u0075e":2`), "duplicate_key"],
      [legacyNumber(String.raw`"\ud800"`), "syntax_invalid"],
      [legacyNumber("[".repeat(257) + "0.5" + "]".repeat(257)), "depth_exceeded"],
      [legacyNumber("0.5") + " ".repeat(8 * 1024 * 1024), "byte_limit_exceeded"]
    ];
    for (const [source, code] of invalid) {
      expect(raw(source ?? "", decimalRules).review).toContainEqual(
        expect.objectContaining({ code: "core.json." + code })
      );
    }
    const utf8 = convertInput(Uint8Array.of(0xff), catalogue, decimalRules);
    expect(utf8.review).toContainEqual(expect.objectContaining({ code: "core.json.invalid_utf8" }));
  });

  test("legacy decimals reaching the 1.0 output still need review", () => {
    const result = raw(legacyNumber("0.5"), {
      ...rules,
      block: (block) => [{ type: "heading@1", level: record(block.data)?.value, text: "Lamp" }]
    });
    expect(result).not.toHaveProperty("output");
    expect(result.review).toContainEqual(
      expect.objectContaining({ code: "core.json.number_invalid" })
    );
  });

  test("empty optional, zero-minimum required, and positive-minimum required bodies", () => {
    expect(run([])).toHaveProperty("output", body());
    expect(run([], wasmRules("demo.lesson@1"))).not.toHaveProperty("output");
    expect(run([], wasmRules("demo.empty@1"))).toHaveProperty("output", {
      schema: "demo.empty@1",
      body: []
    });
  });

  test("blocks and Markdown can be separate fields in a host record", () => {
    expect(
      run([markdown("Words")], {
        ...rules,
        schemas: { [sourceSchema]: { field: "demo.markdown", shape: "markdown" } }
      })
    ).toHaveProperty("output", "Words");
    expect(
      run([rich(paragraph(textNode("Words")))], {
        ...rules,
        schemas: { [sourceSchema]: { field: "demo.answer", shape: "blocks" } }
      })
    ).toHaveProperty("output", ["Words"]);
  });

  test("host mapping handles reserved names, other versions and references", () => {
    const converted = run(
      [
        { ...markdown("Words"), id: "nf_gone", hash: "old" },
        { ...markdown("Kept"), id: "nf_kept" },
        { type: "demo.notice", version: "next", data: { type: "Lamp", id: "local" } }
      ],
      {
        ...rules,
        keepId: (id) => id === "nf_kept",
        block: (block) =>
          block.type === "demo.notice" && block.version === "next"
            ? [{ type: "paragraph@1", id: "local", text: "Lamp" }]
            : undefined
      }
    );
    expect(converted).toHaveProperty(
      "output",
      body(
        { type: "markdown@1", text: "Words" },
        { type: "markdown@1", id: "nf_kept", text: "Kept" },
        { type: "paragraph@1", id: "local", text: "Lamp" }
      )
    );
    expect(converted).toHaveProperty("dropped", { "block.id": 1, "block.hash": 1 });
  });

  test("unmapped content, old versions, schema refusal and duplicate JSON keys need review", () => {
    review(old("custom", { title: "Text" }), "unknown_block", "/blocks/0");
    review({ ...markdown("Words"), version: "other" }, "block_envelope", "/blocks/0");
    review(
      old("markdown", { text: "Hello", type: "Other", id: "text-id" }),
      "unknown_field",
      "/blocks/0/data/type"
    );
    expect(
      run([old("image", { media_id: "asset" })], {
        ...rules,
        schemas: { [sourceSchema]: { field: "demo.answer", shape: "blocks" } }
      })
    ).not.toHaveProperty("output");
    const raw =
      '{"schema":"demo:pages/body","blocks":[{"type":"markdown","version":"initial","data":{"text":"First","text":"Last"}}]}';
    expect(convertInput(new TextEncoder().encode(raw), catalogue, rules)).not.toHaveProperty(
      "output"
    );
  });
});

describe("starter mappings", () => {
  test("table caption, spans, completely covered row, header scopes, short text and empty cell", () => {
    const blocks = [
      old("table", {
        caption: "Lights",
        rows: [
          {
            cells: [
              {
                markdown: "Lamp",
                is_header: true,
                colspan: 2,
                rowspan: 2,
                horizontal_align: "left",
                vertical_align: "top",
                borders: { top: true, right: false, bottom: true }
              }
            ]
          },
          { cells: [] },
          { cells: [{ markdown: "A", is_header: true, colspan: 1, rowspan: 1 }, { markdown: "" }] },
          { cells: [{ markdown: "B" }, { markdown: "C" }] }
        ]
      })
    ];
    expect(run(blocks)).toHaveProperty(
      "output",
      body({
        type: "table@1",
        caption: "Lights",
        rows: [
          {
            cells: [
              {
                body: ["Lamp"],
                header: "column",
                colspan: 2,
                rowspan: 2,
                align: "left",
                valign: "top",
                borders: ["top", "bottom"]
              }
            ]
          },
          { cells: [] },
          { cells: [{ body: ["A"], header: "row" }, {}] },
          { cells: ["B", "C"] }
        ]
      })
    );
  });

  test("section and uneven rows need consent; accepted padding has an audit count", () => {
    const block = table(
      { section: "TOP", cells: [{ markdown: "A" }] },
      { cells: [{ markdown: "B" }, { markdown: "C" }] }
    );
    review(block, "table_section", "/blocks/0/data/rows/0/section");
    review(block, "table_width", "/blocks/0/data/rows/0");
    const accepted = run([block], {
      ...rules,
      accept: { by: "Casey", codes: ["table_section", "table_width"] }
    });
    expect(accepted).toHaveProperty("accepted", {
      by: "Casey",
      counts: { table_section: 1, table_width: 1 }
    });
    expect(accepted).toHaveProperty(
      "output",
      body({ type: "table@1", rows: [{ cells: ["A", {}] }, { cells: ["B", "C"] }] })
    );
  });

  test("a table whose rows are all header rows still needs section review", () => {
    const result = run([
      table(
        { section: "header", cells: [{ markdown: "A", is_header: true }] },
        { section: "header", cells: [{ markdown: "B", is_header: true }] }
      )
    ]);
    expect(result).not.toHaveProperty("output");
    expect(result).toHaveProperty("dropped", {});
    expect(result.review.filter(({ code }) => code === "table_section")).toHaveLength(2);
  });

  test("matching row groups preserve multiple header rows and count every section", () => {
    const block = table(
      { section: "header", cells: [{ markdown: "A", is_header: true, rowspan: 2 }] },
      { section: "header", cells: [] },
      { section: "header", cells: [{ markdown: "B", is_header: true }] },
      { section: "body", cells: [{ markdown: "C", is_header: false }] }
    );
    const result = run([block]);
    expect(result.review).toEqual([]);
    expect(result).toHaveProperty("dropped", { "table.section": 4 });
    expect(result).toHaveProperty(
      "output",
      body({
        type: "table@1",
        rows: [
          { cells: [{ body: ["A"], header: "column", rowspan: 2 }] },
          { cells: [] },
          { cells: [{ body: ["B"], header: "column" }] },
          { cells: ["C"] }
        ]
      })
    );
  });

  test.each([
    ["a span crosses the boundary", ["header", "body"], [true, false], 2],
    ["a body row contains a header", ["header", "body"], [true, true], 1],
    ["a header row contains data", ["header", "body"], [false, false], 1],
    ["the sections are reordered", ["body", "header"], [false, true], 1],
    ["a section is missing", ["header", undefined], [true, false], 1],
    ["the body has another name", ["header", "footer"], [true, false], 1]
  ])("keeps section review when %s", (_, sections, headers, rowspan) => {
    const result = run([
      table(
        ...sections.map((section, index) => ({
          section,
          cells: [
            { markdown: "Cell", is_header: headers[index], rowspan: index === 0 ? rowspan : 1 }
          ]
        }))
      )
    ]);
    expect(result).not.toHaveProperty("output");
    expect(result).toHaveProperty("dropped", {});
    expect(result.review).toContainEqual(expect.objectContaining({ code: "table_section" }));
  });

  test("accepting width padding alone cannot change the header group", () => {
    const result = run(
      [
        table(
          { section: "header", cells: [{ markdown: "A", is_header: true }] },
          { section: "body", cells: [{ markdown: "B" }, { markdown: "C" }] }
        )
      ],
      { ...rules, accept: { by: "Casey", codes: ["table_width"] } }
    );
    expect(result).not.toHaveProperty("output");
    expect(result).toHaveProperty("dropped", {});
    expect(result.review).toContainEqual(expect.objectContaining({ code: "table_section" }));
  });

  test("list titles and intro keep their words, variant keeps the ordering, nesting splices", () => {
    const block = old("item_list", {
      title: "Lights",
      intro: "Take care",
      variant: "step",
      items: [
        { title: "First", body: [rich(paragraph(textNode("Find a torch")))] },
        { body: [rich(paragraph(textNode("Look up")))] }
      ]
    });
    for (const code of ["list_title", "list_intro", "list_variant"]) {
      review(block, code);
    }
    expect(
      run([block], {
        ...rules,
        accept: { by: "Casey", codes: ["list_title", "list_intro", "list_variant"] }
      })
    ).toHaveProperty(
      "output",
      body({ type: "paragraph@1", text: [{ text: "Lights", styles: ["strong"] }] }, "Take care", {
        type: "list@1",
        ordered: true,
        loose: true,
        items: [
          {
            body: [
              { type: "paragraph@1", text: [{ text: "First", styles: ["strong"] }] },
              "Find a torch"
            ]
          },
          "Look up"
        ]
      })
    );
  });

  test("image settings and download file fields remain; empty media and downloads need review", () => {
    const image = old("image", {
      media_id: "asset",
      alt: "",
      title: "Lights",
      caption: "A lantern",
      sizing: "full"
    });
    const result = run([
      image,
      old("download_card", {
        files: [{ media_id: "notes", title: "Instructions", description: "Sheet" }]
      })
    ]);
    expect(result).toHaveProperty(
      "output",
      body(
        { type: "image@1", media: "asset", title: "Lights", caption: "A lantern", size: "full" },
        {
          type: "download@1",
          files: [{ media: "notes", title: "Instructions", description: "Sheet" }]
        }
      )
    );
    expect(result).toHaveProperty("warnings", [
      expect.objectContaining({ code: "nightfire.image_undescribed" })
    ]);
    review(old("image", { media_id: "" }), "missing_media");
    review(old("download_card", { files: [] }), "download_empty");
  });

  test("video settings round-trip the actual old frame; YouTube si is counted", () => {
    const defaults = { type: "video@1", title: "A film", caption: "At the docks" };
    const result = run([
      video("youtube", "film", "https://www.youtube.com/embed/film?si=one&start=42&si=two", {
        originalEmbed: "<iframe></iframe>",
        width: 600,
        height: 400,
        embedType: "video"
      }),
      video("youtube", "film", "https://www.youtube-nocookie.com/embed/film"),
      video("youtube", "film", "https://youtu.be/film?t=42&si=three"),
      video("vimeo", "123", "https://player.vimeo.com/video/123?h=abc#t=42s"),
      video("audioboom", "radio", "https://rejected.example/posts/radio/embed/v5")
    ]);
    expect(result).toHaveProperty(
      "output",
      body(
        { ...defaults, provider: "youtube", video_id: "film", start: 42 },
        { ...defaults, provider: "youtube", video_id: "film", no_cookie: true },
        { ...defaults, provider: "youtube", video_id: "film", start: 42 },
        { ...defaults, provider: "vimeo", video_id: "123", hash: "abc", start: 42 },
        { ...defaults, provider: "audioboom", video_id: "radio" }
      )
    );
    expect(result).toHaveProperty("dropped", {
      "video.embed.originalEmbed": 1,
      "video.embed.width": 1,
      "video.embed.height": 1,
      "video.embed.embedType": 1,
      "video.youtube.si": 3
    });
  });

  test.each([
    ["youtube", "https://www.youtube.com/embed/film?rel=0"],
    ["youtube", "https://youtube.com/embed/film"],
    ["vimeo", "https://player.vimeo.com/video/film?theme=light"],
    ["audioboom", "https://embeds.audioboom.com/posts/film/embed/v5?theme=light"]
  ])("unsupported frame address %s %s", (provider, url) =>
    review(video(provider, "film", url), "video_address")
  );

  test("missing and generic embeds need review", () => {
    review(video(undefined, "film"), "video_embed");
    review(video("youtube"), "video_embed");
    review(
      video("generic", "film", undefined, { originalEmbed: "<iframe></iframe>" }),
      "video_embed"
    );
  });
});

describe("rich-text mappings", () => {
  test("inline styles, link policy, maths and breaks keep order and settings", () => {
    const block = rich(
      paragraph(
        textNode("Say "),
        textNode(
          "hello",
          { type: "bold" },
          { type: "italic" },
          { type: "strike" },
          { type: "code" }
        ),
        node("hardBreak"),
        textNode("there", {
          type: "link",
          attrs: { href: "/docs", target: "_blank", rel: "external" }
        }),
        node("math_inline", [], { latex: "x$\ty" })
      )
    );
    review(block, "rich_link_options");
    const result = run([block], {
      ...rules,
      links: () => ({ target: "_blank", rel: "external noopener noreferrer" })
    });
    expect(result).toHaveProperty(
      "output",
      body({
        type: "paragraph@1",
        text: [
          "Say ",
          { text: "hello", styles: ["strong", "emphasis", "strike", "code"] },
          { break: true },
          { link: "/docs", text: "there" },
          { math: "x$\ty" }
        ]
      })
    );
    expect(result).toHaveProperty("warnings", [
      expect.objectContaining({
        code: "nightfire.tex_dollar",
        pointer: "/blocks/0/data/document/content/0/content/4/attrs/latex"
      }),
      expect.objectContaining({ code: "nightfire.tex_tab" })
    ]);
  });

  test("headings, loose lists, blocks, tables, images and custom inline nodes", () => {
    const item = node("listItem", [paragraph(textNode("Lamp"))]);
    const block = rich(
      node("heading", [textNode("Lights")], { level: 2 }),
      node("bulletList", [item]),
      node("orderedList", [item], { start: 3 }),
      node("blockquote", [paragraph(textNode("Words"))]),
      node("codeBlock", [textNode("a()")], { language: "js" }),
      node("horizontalRule"),
      node("table", [
        node("tableRow", [
          node("tableHeader", [paragraph(textNode("A"))], { colwidth: [33], align: "left" })
        ]),
        node("tableRow", [node("tableCell", [paragraph(textNode("B"))])])
      ]),
      node("image", [], { src: "/lamp.png", alt: "Lamp", title: "Portable lamp" })
    );
    const result = run([block], {
      ...rules,
      media: (address) => (address === "/lamp.png" ? "asset" : undefined)
    });
    expect(result).toHaveProperty("dropped", { "rich_text.tableCell.colwidth": 1 });
    expect(result).toHaveProperty(
      "output",
      body(
        { type: "heading@1", level: 2, text: "Lights" },
        { type: "list@1", loose: true, items: ["Lamp"] },
        { type: "list@1", ordered: true, loose: true, start: 3, items: ["Lamp"] },
        { type: "quote@1", body: ["Words"] },
        { type: "code@1", text: "a()", language: "js" },
        { type: "rule@1" },
        {
          type: "table@1",
          rows: [{ cells: [{ header: "column", align: "left", body: ["A"] }] }, { cells: ["B"] }]
        },
        { type: "image@1", media: "asset", alt: "Lamp", title: "Portable lamp" }
      )
    );

    const custom = rich(paragraph(node("legacy_component")));
    review(custom, "rich_node");
    expect(run([custom], { ...rules, inlineNode: () => ({ math: "x" }) })).toHaveProperty(
      "output",
      body({
        type: "paragraph@1",
        text: [{ math: "x" }]
      })
    );
  });

  test("manual rich-text rows produce named review items", () => {
    review(
      rich(
        paragraph(textNode("Read", { type: "link", attrs: { href: "/docs", title: "Tooltip" } }))
      ),
      "rich_link_title"
    );
    review(
      rich(node("orderedList", [node("listItem", [paragraph(textNode("Lamp"))])], { type: "i" })),
      "rich_list_type"
    );
    review(rich(paragraph(textNode("Text", { type: "highlight" }))), "rich_mark");
    review(rich(node("heading", [textNode("Text")], { level: 7 })), "rich_heading");
    review(rich(node("image", [], { src: "/unknown" })), "missing_media");
    review(
      rich(node("heading", [], { level: 2 }), paragraph(), paragraph(textNode("Keep"))),
      "rich_empty"
    );
    expect(
      run([rich(paragraph(), paragraph(textNode("Keep")))], {
        ...rules,
        accept: { by: "Casey", codes: ["rich_empty"] }
      })
    ).toHaveProperty("output", body("Keep"));
  });
});

describe("Markdown mappings", () => {
  test.each([
    ["$$ a+b $$", String.raw`\[ a+b \]`],
    [String.raw`Use \(a+b\).`, String.raw`Use \(a+b\).`],
    ["\\[a+b\n=c\\]", "\\[a+b\n=c\\]"],
    [
      "`$$x$$` and `\\(x\\)`\n\n```text\n$$x$$ and \\[x\\]\n```",
      "`$$x$$` and `\\(x\\)`\n\n```text\n$$x$$ and \\[x\\]\n```"
    ],
    ["Pay $5.", "Pay $5."],
    ["Hello\n world", "Hello\n world"],
    ["**Hello\n world**", "**Hello\n world**"],
    ["[Read](https://example.org/$$)", "[Read](https://example.org/$$)"],
    ["<https://example.org/$$>", "<https://example.org/$$>"],
    ["https://example.org/$$", "https://example.org/$$"],
    [
      "\"https://example.com\" and 'www.example.com'.",
      "\"https://example.com\" and 'www.example.com'."
    ],
    ["(www.example.com) and 'www.example.com'.", "(www.example.com) and 'www.example.com'."],
    [">www.example.com\n\n> www.example.com", ">www.example.com\n\n> www.example.com"],
    ["| Header |\n| --- |\n|www.example.com|", "| Header |\n| --- |\n|www.example.com|"],
    [
      "1https://example.com -https://example.com .https://example.com +https://example.com a_www.example.com",
      "1https://example.com -https://example.com .https://example.com +https://example.com a_www.example.com"
    ],
    [
      "![Light](media://asset)\n\n[File](media://info)",
      "![Light](media:asset)\n\n[File](media:info)"
    ],
    ["**A &amp; B**\n\n> Quoted", "**A &amp; B**\n\n> Quoted"]
  ])("exact or mapped source %s", (before, after) => {
    expect(run([markdown(before)])).toHaveProperty(
      "output",
      body({ type: "markdown@1", text: after })
    );
  });

  test("the maths scan ignores image destinations and retains dollar text elsewhere", () => {
    const result = run([markdown("![Lamp](https://example.org/$$)")]);
    expect(result.review).toContainEqual(
      expect.objectContaining({ code: "nightfire.markdown_image" })
    );
    expect(result.review).not.toContainEqual(expect.objectContaining({ code: "markdown_math" }));
    review(markdown("[Read $$](https://example.org/$$)"), "markdown_math");
    review(markdown("https://example.org/$$ then $$"), "markdown_math");
    review(markdown("www.$$x$$"), "markdown_math");
  });

  test("collapses paragraph-edge spaces and repeated whitespace beside bold", () => {
    expect(compare("Hello **world**", "&#32;Hello  **world**")).toEqual([]);
    expect(compare("Hello **world**", "Hello**world**")).toEqual(["markdown_reading"]);
  });

  test.each([
    ["at the start of a paragraph", "Hello", "&#32;Hello"],
    ["after a hard break", "Hello  \nWorld", "Hello  \n&#32;World"],
    ["beside bold text", "Hello **world**", "Hello **&#32;world**"],
    ["before bold text", "**Hello**", "&#32;**Hello**"]
  ])("ignores a leading space %s", (_, source, changed) => {
    expect(compare(source, changed)).toEqual([]);
  });

  test("blank table cells compare equal while filled cells and alignment differ", () => {
    const source = "| Plan | Fee |\n| --- | ---: |\n| Basic | |";
    expect(compare(source, source)).toEqual([]);
    expect(compare(source, source.replace("| Basic | |", "| Basic | 0 |"))).toEqual([
      "markdown_reading"
    ]);
    expect(compare(source, source.replace("| --- | ---: |", "| --- | :---: |"))).toEqual([
      "markdown_reading"
    ]);
    const filled = "| Plan | Fee |\n| --- | ---: |\n| Basic | Full |";
    expect(compare(filled, filled.replace("Full", ""))).toEqual(["markdown_reading"]);
    expect(compare(source, "| Plan |\n| --- |\n| Basic |")).toEqual(["markdown_reading"]);
    const parsed = catalogue.parseMarkdown(source);
    if (!parsed.ok) {
      throw new Error("Expected table Markdown to parse.");
    }
    const missing = structuredClone(parsed);
    const rows = record(missing.blocks[0])?.rows;
    if (!missing.ok || !Array.isArray(rows)) {
      throw new Error("Expected table rows.");
    }
    const row = record(rows[1]);
    if (!row || !Array.isArray(row.cells)) {
      throw new Error("Expected a table row with cells.");
    }
    row.cells.pop();
    expect(compareParsed(source, missing)).toEqual(["markdown_reading"]);
  });

  test("list looseness compares only when an item holds a paragraph", () => {
    const loose = "- 1. First\n\n- 2. Second";
    expect(compare(loose, loose)).toEqual([]);
    expect(compare("- 1. First\n- 2. Second", loose)).toEqual([]);
    expect(compare("- A\n- B", "- A\n- B")).toEqual([]);
    expect(compare("- A\n- B", "- A\n\n- B")).toEqual(["markdown_reading"]);
    expect(compare("- A\n\n- B", "- A\n- B")).toEqual(["markdown_reading"]);
  });

  test.each([
    ["Hello world", "Helloworld"],
    ["Hello  \nWorld", "Hello\nWorld"],
    ["Hello `a  b`", "Hello `a b`"],
    ["```text\na  b\n```", "```text\na b\n```"]
  ])("preserves significant reading differences in %s", (source, changed) => {
    expect(compare(source, source)).toEqual([]);
    expect(compare(source, changed)).toEqual(["markdown_reading"]);
  });

  test("seeded edits to words, order, emphasis, addresses, cells, list spacing and code all need review", () => {
    let seed = 0x59_ac_21_35;
    const random = () => {
      seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
      return seed.toString(36);
    };
    for (let index = 0; index < 32; index += 1) {
      const a = "a" + random();
      const b = "b" + random();
      const label = "lamp" + random();
      const address = "https://example.org/" + random();
      const code = "x" + random();
      const link = "[" + label + "](" + address + ")";
      const source = a + " **" + b + "** " + link + " `" + code + "`";
      expect(compare(source, source)).toEqual([]);
      expect(compare(source, source.replace(a + " ", a + "\n "))).toEqual([]);
      const edits = [
        source.replace(a, a + "z"),
        link + " " + a + " **" + b + "** `" + code + "`",
        source.replace("**" + b + "**", "*" + b + "*"),
        source.replace(address, address + "/other"),
        source.replace("`" + code + "`", "`" + code + "  y`")
      ];
      for (const changed of edits) {
        expect(compare(source, changed)).toEqual(["markdown_reading"]);
      }
      const table = [
        "| " + a + " | " + b + " |",
        "| --- | ---: |",
        "| " + code + " | " + label + " |"
      ].join("\n");
      const blank = table.replace("| " + label + " |", "| |");
      expect(compare(table, table)).toEqual([]);
      expect(compare(blank, blank)).toEqual([]);
      const tableEdits: Array<[string, string]> = [
        [
          table,
          table.replace("| " + code + " | " + label + " |", "| " + label + " | " + code + " |")
        ],
        [table, table.replace("| " + code + " | " + label + " |", "| " + code + " |")],
        [
          table,
          table
            .replace("| " + a + " | " + b + " |", "| " + a + " | " + b + " | " + label + " |")
            .replace("| --- | ---: |", "| --- | ---: | --- |")
            .replace(
              "| " + code + " | " + label + " |",
              "| " + code + " | " + label + " | " + a + " |"
            )
        ],
        [blank, blank.replace("| " + code + " | |", "| " + code + " | " + label + " |")],
        [table, table.replace("| --- | ---: |", "| --- | :---: |")]
      ];
      for (const [before, changed] of tableEdits) {
        expect(compare(before, changed)).toEqual(["markdown_reading"]);
      }
      const tight = "- " + a + "\n- " + b;
      expect(compare(tight, tight.replace("\n", "\n\n"))).toEqual(["markdown_reading"]);
    }
  });

  test.each(["$$a+b$$", "A $$b$$ C", "$$a\n+b$$", "$$$$ and $$", "Pay $5."])(
    "literal mode keeps %s",
    (text) => {
      expect(run([markdown(text)], { ...rules, maths: "literal" })).toHaveProperty(
        "output",
        body({ type: "markdown@1", text })
      );
    }
  );

  test.each([
    "A $$b$$ C",
    "$$a\n+b$$",
    "$$$$",
    "$$ no end",
    String.raw`Text \[x\]`,
    String.raw`Open \(x`
  ])("manual maths %s", (text) => {
    review(markdown(text), "markdown_math");
  });

  test.each([
    String.raw`Look \(x\)`,
    String.raw`\[x\]`,
    String.raw`Open \(x`,
    String.raw`Text \[x\]`
  ])("literal source with bracket delimiters %s", (text) => {
    expect(run([markdown(text)], { ...rules, maths: "literal" })).not.toHaveProperty("output");
  });

  test("table cells cannot reinterpret double dollars as display maths", () => {
    review(
      table({ cells: [{ markdown: "$$x$$" }] }),
      "markdown_math",
      "/blocks/0/data/rows/0/cells/0/markdown"
    );
    review(markdown("| Header |\n| --- |\n| $$x$$ |"), "markdown_math");
  });

  test.each([
    ["<b>Raw</b>", "nightfire.markdown_html"],
    ["    code", "nightfire.markdown_indented"],
    ["| --- | --- |\n| A | B |", "nightfire.table_uneven"],
    ["[reference]: /docs\n\n[reference]", "nightfire.markdown_reference"],
    ["Text[^note]\n\n[^note]: Words", "nightfire.markdown_reference"],
    ['[link](/docs "Title")', "nightfire.markdown_link_title"],
    ["![Light](https://example.com/lamp)", "nightfire.markdown_image"],
    ["[www.example.com]", "markdown_reading"],
    ["xhttps://example.com", "markdown_reading"],
    ["- [x] Done", "markdown_reading"]
  ])("sends a dialect refusal or reading difference to review %s", (text, code) =>
    review(markdown(text), code)
  );

  test("addresses with punctuation change only as image destinations", () => {
    const address = "https://example.com/light.png?size=2";
    const source = "![Light](" + address + ")\n\n" + address;
    const result = run([markdown(source)], {
      ...rules,
      media: (href) => (href === address ? "lamp" : undefined)
    });
    expect(result).toHaveProperty(
      "output",
      body({
        type: "markdown@1",
        text: "![Light](media:lamp)\n\n" + address
      })
    );
  });

  test("a refused Markdown value keeps source warning positions after host media rewrites", () => {
    const link = "[File](media://asset)";
    const report = run([markdown("<b>Raw</b> " + link + "\n\n💡 " + link + " \\(x$\ty\\)")], {
      ...rules,
      media: () => "host-assigned-asset-id"
    });
    expect(report).not.toHaveProperty("output");
    expect(report).toHaveProperty("warnings", [
      expect.objectContaining({
        code: "nightfire.tex_dollar",
        pointer: "/blocks/0/data/text",
        detail: expect.stringContaining("Line 3, column 28.")
      }),
      expect.objectContaining({
        code: "nightfire.tex_tab",
        pointer: "/blocks/0/data/text",
        detail: expect.stringContaining("Line 3, column 29.")
      })
    ]);
  });

  test("rewriting a media link keeps one warning per TeX character at its source column", () => {
    const formula = "\\(x$\ty\\)";
    const result = run([markdown("[File](media://asset) " + formula)]);
    expect(result).toHaveProperty(
      "output",
      body({ type: "markdown@1", text: "[File](media:asset) " + formula })
    );
    expect(result).toHaveProperty("warnings", [
      expect.objectContaining({
        code: "nightfire.tex_dollar",
        pointer: "/blocks/0/data/text",
        detail: expect.stringContaining("Line 1, column 26.")
      }),
      expect.objectContaining({
        code: "nightfire.tex_tab",
        pointer: "/blocks/0/data/text",
        detail: expect.stringContaining("Line 1, column 27.")
      })
    ]);
  });

  test("both warnings reach the report, with TeX unchanged", () => {
    const tex = "x$\ty";
    const result = run([markdown("$$" + tex + "$$")]);
    expect(result).toHaveProperty(
      "output",
      body({ type: "markdown@1", text: String.raw`\[` + tex + String.raw`\]` })
    );
    expect(result).toHaveProperty("warnings", [
      expect.objectContaining({ code: "nightfire.tex_dollar", pointer: "/blocks/0/data/text" }),
      expect.objectContaining({ code: "nightfire.tex_tab", pointer: "/blocks/0/data/text" })
    ]);
  });
});
