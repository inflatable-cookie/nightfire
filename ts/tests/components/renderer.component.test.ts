import { describe, expect, it, mock } from "bun:test";
import { render } from "../render";
import TrailColumns from "../fixtures/TrailColumns.svelte";
import reading from "../fixtures/renderer-reading.json";
import { assertRenderers, NightfireRenderer } from "../../src/renderer";
import type { RendererProps } from "../../src/renderer";
import { STARTER_CATALOGUE } from "../../src/format";
import type { ReadingForm } from "../../src/format";

const fixture: ReadingForm = { ...reading, read: "nightfire.read@1" };

function renderField(
  content: unknown,
  fields: ReadingForm["fields"] = { root: "blocks" },
  options: Partial<RendererProps> = {}
) {
  return render(NightfireRenderer, {
    reading: { read: "nightfire.read@1", fields, content },
    ...options
  }).container;
}

describe("Nightfire 1.0 rendering", () => {
  it("dispatches custom blocks inside a list inside a table cell", () => {
    const view = render(NightfireRenderer, {
      reading: fixture,
      renderers: { "demo.columns@1": TrailColumns }
    });
    const nested = view.container.querySelector("table tbody td ol li #routes");
    expect(nested?.getAttribute("data-nightfire-block")).toBe("demo.columns");
    expect(nested?.querySelector("#summit h2 strong")?.textContent).toBe("Summit");
    expect(nested?.querySelector("#valley a")?.textContent).toBe("Valley directions");
    expect(view.container.querySelector("ol")?.getAttribute("start")).toBe("3");
    expect(view.container.querySelector("li:last-child p")).toBeNull();
    expect(view.container.querySelector("thead th")?.getAttribute("scope")).toBe("col");
    expect(view.container.querySelector("tbody th")?.getAttribute("scope")).toBe("row");
  });

  it("reports missing renderers and reads the declared fields and parts in order", () => {
    const onProblem = mock();
    const { container } = render(NightfireRenderer, { reading: fixture, onProblem });
    const missing = container.querySelector('td li [data-nightfire-missing="demo.columns@1"]');
    expect(missing?.textContent?.replaceAll(/\s+/g, " ").trim()).toMatch(
      /Missing renderer for demo\.columns@1\.\s*Choose a route\.\s*Summit\s*Summit directions\s*Valley\s*Valley directions/
    );
    expect(missing?.querySelector("#summit a")?.getAttribute("href")).toBe("#summit");
    expect(onProblem).toHaveBeenCalledTimes(1);
    expect(onProblem).toHaveBeenCalledWith({
      code: "missing_renderer",
      block: expect.objectContaining({ id: "routes" })
    });
  });

  it("reads a single variant in its own field order and expands short parts", () => {
    const root = {
      variants: {
        compact: [
          ["first", "inline"],
          ["items", [["words", "blocks"]]]
        ]
      }
    };
    const container = renderField(
      { kind: "compact", items: ["Second", { words: ["Third"] }], first: "First" },
      { root }
    );
    expect(container.textContent).toMatch(/First\s*Second\s*Third/);
  });

  it("checks the registered versions", () => {
    assertRenderers(STARTER_CATALOGUE, {});
    const catalogue = { blocks: { ...STARTER_CATALOGUE.blocks, "demo.columns": { version: 1 } } };
    expect(() => assertRenderers(catalogue, { "demo.columns@2": TrailColumns })).toThrow(
      "demo.columns@1"
    );
    assertRenderers(catalogue, { "demo.columns@1": TrailColumns });
  });

  it("escapes text, applies link policy to safe addresses and leaves refused or unresolved links inert", () => {
    const links = mock(() => ({ target: "_blank", rel: "noopener" }));
    const container = renderField(
      [
        "<img src=x>",
        { link: "/walk", text: [{ text: "Directions", styles: ["strong", "emphasis"] }] },
        { link: "java\nscript:example", text: "Unsafe" },
        { link: String.raw`/\example.com`, text: "Off site" },
        { link: "media:unknown", text: "Missing" },
        { link: "media:guide", text: "Guide file" },
        { break: true },
        { math: "x^2" }
      ],
      { root: "inline" },
      {
        links,
        media: {
          resolve: (id) => (id === "guide" ? { url: "/guide.pdf", filename: "guide.pdf" } : null)
        }
      }
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("<img src=x>");
    expect(container.textContent).toMatch(/Unsafe\s*Off site\s*Missing/);
    const anchors = [...container.querySelectorAll("a")];
    expect(anchors.map((link) => link.getAttribute("href"))).toEqual(["/walk", "/guide.pdf"]);
    expect(anchors[0]?.target).toBe("_blank");
    expect(anchors[0]?.rel).toBe("noopener");
    expect(anchors[0]?.querySelector("strong em")?.textContent).toBe("Directions");
    expect(container.querySelector("br")).not.toBeNull();
    expect(container.textContent).toContain("x^2");
    expect(links).toHaveBeenCalledTimes(2);
  });

  it("keeps media scoped to a root and preserves captions and file descriptions when unavailable", () => {
    const content = [
      { type: "image@1", media: "image", alt: "View", caption: "Ridge", size: "small" },
      { type: "image@1", media: "decorative", decorative: true },
      {
        type: "download@1",
        files: [{ media: "guide", title: "Guide", description: "Trail directions" }]
      }
    ];
    const resolved = renderField(content, undefined, {
      media: { resolve: () => ({ url: "/asset", filename: "asset", width: 100, height: 60 }) }
    });
    const inert = renderField(content, undefined, {
      media: {
        resolve: (id) => {
          if (id === "image") {
            throw new Error("Missing");
          }
          return { url: "javascript:example", filename: "asset" };
        }
      }
    });
    expect(resolved.querySelector("img")?.getAttribute("width")).toBe("100");
    expect(resolved.querySelector("img")?.getAttribute("alt")).toBe("View");
    expect(resolved.querySelectorAll("img")[1]?.getAttribute("alt")).toBe("");
    expect(resolved.querySelector("figure")?.getAttribute("data-sizing")).toBe("small");
    expect(resolved.querySelector("a")?.getAttribute("download")).toBe("asset");
    expect(inert.querySelector("img, a")).toBeNull();
    expect(inert.textContent).toContain("Ridge");
    expect(inert.textContent).toContain("Trail directions");
  });

  it("renders parsed markdown, code, quotes, video addresses, rules and display maths", () => {
    const container = renderField([
      "**literal**",
      {
        type: "markdown@1",
        text: [{ type: "paragraph@1", text: [{ text: "parsed", styles: ["strong"] }] }]
      },
      { type: "quote@1", body: ["Words"], cite: "Writer" },
      { type: "code@1", text: "<tag>\nnext", language: "html" },
      { type: "rule@1" },
      { type: "math@1", tex: "x^2\n+y" },
      {
        type: "video@1",
        provider: "youtube",
        video_id: "abc",
        no_cookie: true,
        start: 42,
        title: "A film"
      },
      { type: "video@1", provider: "vimeo", video_id: "abc", hash: "123", start: 42 },
      { type: "video@1", provider: "audioboom", video_id: "abc" },
      { type: "video@1", provider: "youtube", video_id: "abc?unsafe=1" }
    ]);
    expect(container.querySelector("p")?.textContent).toBe("**literal**");
    expect(container.querySelector('[data-nightfire-block="markdown"] strong')?.textContent).toBe(
      "parsed"
    );
    expect(container.querySelector("blockquote + figcaption")?.textContent).toBe("Writer");
    expect(container.querySelector("pre code")?.textContent).toBe("<tag>\nnext");
    expect(container.querySelector("hr")).not.toBeNull();
    expect(container.querySelector('[data-nightfire-block="math"]')?.textContent).toBe("x^2\n+y");
    const frames = [...container.querySelectorAll("iframe")];
    expect(frames.map((frame) => frame.src)).toEqual([
      "https://www.youtube-nocookie.com/embed/abc?start=42",
      "https://player.vimeo.com/video/abc?h=123#t=42s",
      "https://embeds.audioboom.com/posts/abc/embed/v5"
    ]);
    expect(frames[0]?.title).toBe("A film");
  });

  it("keeps a spanning header and the rows it spans within one table row group", () => {
    const container = renderField([
      {
        type: "table@1",
        rows: [
          {
            cells: [
              { body: ["Header"], header: "column", rowspan: 2 },
              { body: ["Header 2"], header: "column" }
            ]
          },
          { cells: ["Data"] },
          {
            cells: [
              { body: ["Later"], header: "row" },
              { body: ["Cell"], borders: ["top"], align: "right" }
            ]
          }
        ]
      }
    ]);
    expect(container.querySelector("thead")).toBeNull();
    expect(container.querySelector("tbody th")?.getAttribute("rowspan")).toBe("2");
    expect(container.querySelector("td[data-border-top]")?.getAttribute("data-align")).toBe(
      "right"
    );
    expect(container.querySelector("td p")).toBeNull();
  });
});
