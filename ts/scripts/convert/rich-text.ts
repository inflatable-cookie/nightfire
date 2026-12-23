import { hasValue, path, record } from "./report";
import type { RecordValue, Report } from "./report";

type Context = {
  report: Report;
  media(address: string, pointer: string): string | undefined;
  links(address: string, pointer: string): { target?: string; rel?: string };
  inlineNode?(node: RecordValue, pointer: string): unknown;
  tex(value: string, pointer: string): void;
  table(rows: Array<RecordValue>, pointer: string): void;
};

const markStyles: Readonly<Record<string, string>> = {
  bold: "strong",
  italic: "emphasis",
  strike: "strike",
  code: "code"
};
const styleOrder = ["strong", "emphasis", "strike", "code"];

function nodes(value: unknown, pointer: string, { report }: Context): ReadonlyArray<unknown> {
  if (value === undefined) {
    return [];
  }
  if (Array.isArray(value)) {
    return value;
  }
  report.issue(
    "rich_node",
    pointer,
    "Expected a sequence of rich-text nodes.",
    "Supply the missing nodes."
  );
  return [];
}

function inline(nodesValue: unknown, pointer: string, ctx: Context): Array<unknown> {
  return nodes(nodesValue, pointer, ctx).flatMap((raw, index): Array<unknown> => {
    const at = path(pointer, index);
    const node = record(raw) ?? {};
    const attrs = record(node.attrs) ?? {};
    const marks = nodes(node.marks, at + "/marks", ctx);
    ctx.report.unknownFields(node, ["type", "attrs", "content", "text", "marks"], at);
    if (node.type !== "text" && marks.length > 0) {
      ctx.report.issue(
        "rich_mark",
        at + "/marks",
        "These marks are on a non-text node.",
        "Move the marks to text."
      );
    }

    if (node.type === "hardBreak") {
      ctx.report.unknownFields(attrs, [], at + "/attrs");
      return [{ break: true }];
    }
    if (node.type === "math_inline" && typeof attrs.latex === "string") {
      ctx.report.unknownFields(attrs, ["latex"], at + "/attrs");
      ctx.tex(attrs.latex, at + "/attrs/latex");
      return [{ math: attrs.latex }];
    }
    if (node.type !== "text" || typeof node.text !== "string") {
      const custom = ctx.inlineNode?.(node, at);
      if (custom !== undefined) {
        return [custom];
      }
      ctx.report.issue(
        "rich_node",
        at,
        "No mapping for this inline node.",
        "Declare an equivalent inline block."
      );
      return [];
    }
    ctx.report.unknownFields(attrs, [], at + "/attrs");

    const styles = new Set<string>();
    let link: string | undefined;
    for (const [markIndex, rawMark] of marks.entries()) {
      const mark = record(rawMark) ?? {};
      const settings = record(mark.attrs) ?? {};
      const markAt = at + "/marks/" + markIndex;
      ctx.report.unknownFields(mark, ["type", "attrs"], markAt);
      if (typeof mark.type === "string" && Object.hasOwn(markStyles, mark.type)) {
        ctx.report.unknownFields(settings, [], markAt + "/attrs");
        styles.add(markStyles[mark.type] ?? "");
        continue;
      }
      if (mark.type !== "link" || typeof settings.href !== "string" || link !== undefined) {
        ctx.report.issue(
          "rich_mark",
          markAt,
          "No mapping for this mark.",
          "Choose an equivalent inline style or link."
        );
        continue;
      }
      ctx.report.unknownFields(settings, ["href", "target", "rel", "title"], markAt + "/attrs");
      link = settings.href.startsWith("media://")
        ? mediaAddress(ctx, settings.href, markAt + "/attrs/href")
        : settings.href;
      const options = ctx.links(link, markAt + "/attrs/href");
      const target =
        typeof settings.target === "string" && settings.target ? settings.target : undefined;
      const rel = typeof settings.rel === "string" ? settings.rel.split(/\s+/).filter(Boolean) : [];
      if (target === "_blank") {
        for (const token of ["noopener", "noreferrer"]) {
          if (!rel.includes(token)) {
            rel.push(token);
          }
        }
      }
      if (options.target !== target || (options.rel ?? "") !== rel.join(" ")) {
        ctx.report.issue(
          "rich_link_options",
          markAt + "/attrs",
          "The link's target or rel changes.",
          options
        );
      }
      if (settings.title) {
        ctx.report.issue(
          "rich_link_title",
          markAt + "/attrs/title",
          "The link title has no field.",
          "Move the title into the link text."
        );
      }
    }
    const piece = styles.size
      ? { text: node.text, styles: styleOrder.filter((style) => styles.has(style)) }
      : node.text;
    return [
      link === undefined ? piece : { link, text: typeof piece === "string" ? piece : [piece] }
    ];
  });
}

function mediaAddress(ctx: Context, address: string, pointer: string): string {
  const id = ctx.media(address, pointer);
  return id ? "media:" + id : address;
}

function table(rawRows: unknown, pointer: string, ctx: Context): RecordValue {
  const rows = nodes(rawRows, pointer, ctx).map((raw, index) => {
    const row = record(raw) ?? {};
    const at = path(pointer, index);
    const cells = nodes(row.content, at + "/content", ctx);
    const fullHeader = cells.every((cell) => record(cell)?.type === "tableHeader");
    ctx.report.unknownFields(row, ["type", "content", "attrs"], at);
    ctx.report.unknownFields(record(row.attrs) ?? {}, [], at + "/attrs");
    if (row.type !== "tableRow") {
      ctx.report.issue("rich_node", at, "Expected a tableRow.", "Supply the table row.");
    }
    return {
      cells: cells.map((rawCell, column) => {
        const cell = record(rawCell) ?? {};
        const attrs = record(cell.attrs) ?? {};
        const cellAt = at + "/content/" + column;
        ctx.report.unknownFields(cell, ["type", "content", "attrs"], cellAt);
        ctx.report.unknownFields(
          attrs,
          ["colspan", "rowspan", "align", "colwidth"],
          cellAt + "/attrs"
        );
        if (cell.type !== "tableCell" && cell.type !== "tableHeader") {
          ctx.report.issue("rich_node", cellAt, "Expected a table cell.", "Supply the cell.");
        }
        if (hasValue(attrs.colwidth)) {
          ctx.report.drop("rich_text.tableCell.colwidth");
        }
        return {
          header: cell.type === "tableHeader" ? (fullHeader ? "column" : "row") : undefined,
          colspan: attrs.colspan ?? undefined,
          rowspan: attrs.rowspan ?? undefined,
          align: attrs.align ?? undefined,
          body: blocks(cell.content, cellAt + "/content", ctx)
        };
      })
    };
  });
  ctx.table(rows, pointer);
  return { type: "table@1", rows };
}

function blocks(value: unknown, pointer: string, ctx: Context): Array<unknown> {
  return nodes(value, pointer, ctx).flatMap((raw, index): Array<unknown> => {
    const node = record(raw) ?? {};
    const attrs = record(node.attrs) ?? {};
    const at = path(pointer, index);
    const content = at + "/content";
    const fields = (...known: Array<string>) =>
      ctx.report.unknownFields(attrs, known, at + "/attrs");
    ctx.report.unknownFields(node, ["type", "attrs", "content"], at);

    switch (node.type) {
      case "paragraph":
      case "heading": {
        fields(...(node.type === "heading" ? ["level"] : []));
        const text = inline(node.content, content, ctx);
        if (text.length === 0 || text.every((part) => typeof part === "string" && !part.trim())) {
          ctx.report.issue(
            "rich_empty",
            at,
            "An empty paragraph or heading has no stored form.",
            "Omit this empty node."
          );
          return [];
        }
        if (
          node.type === "heading" &&
          (typeof attrs.level !== "number" || attrs.level < 1 || attrs.level > 6)
        ) {
          ctx.report.issue(
            "rich_heading",
            at + "/attrs/level",
            "The heading level is outside 1–6.",
            { type: "paragraph@1", text }
          );
          return [{ type: "paragraph@1", text }];
        }
        return [
          node.type === "heading"
            ? { type: "heading@1", level: attrs.level, text }
            : { type: "paragraph@1", text }
        ];
      }
      case "bulletList":
      case "orderedList": {
        const ordered = node.type === "orderedList";
        fields(...(ordered ? ["start", "type"] : []));
        if (ordered && hasValue(attrs.type) && attrs.type !== "" && attrs.type !== "1") {
          ctx.report.issue(
            "rich_list_type",
            at + "/attrs/type",
            "The list uses a different numbering style.",
            "Use decimal numbering."
          );
        }
        const items = nodes(node.content, content, ctx).map((rawItem, itemIndex) => {
          const item = record(rawItem) ?? {};
          const itemAt = path(content, itemIndex);
          ctx.report.unknownFields(item, ["type", "content", "attrs"], itemAt);
          ctx.report.unknownFields(record(item.attrs) ?? {}, [], itemAt + "/attrs");
          if (item.type !== "listItem") {
            ctx.report.issue("rich_node", itemAt, "Expected a list item.", "Supply the list item.");
          }
          return { body: blocks(item.content, itemAt + "/content", ctx) };
        });
        return [
          {
            type: "list@1",
            ordered,
            loose: true,
            start:
              ordered && typeof attrs.start === "number" && attrs.start > 1
                ? attrs.start
                : undefined,
            items
          }
        ];
      }
      case "blockquote":
        fields();
        return [{ type: "quote@1", body: blocks(node.content, content, ctx) }];
      case "codeBlock": {
        fields("language");
        const text = nodes(node.content, content, ctx)
          .map((child, childIndex) => {
            const value = record(child) ?? {};
            if (
              value.type !== "text" ||
              typeof value.text !== "string" ||
              (Array.isArray(value.marks) && value.marks.length > 0)
            ) {
              ctx.report.issue(
                "rich_node",
                path(content, childIndex),
                "Code should contain only unmarked text.",
                "Supply the code as text."
              );
            }
            return typeof value.text === "string" ? value.text : "";
          })
          .join("");
        return [{ type: "code@1", text, language: attrs.language ?? undefined }];
      }
      case "horizontalRule":
        fields();
        return [{ type: "rule@1" }];
      case "table":
        fields();
        return [table(node.content, content, ctx)];
      case "image": {
        fields("src", "alt", "title");
        const media =
          typeof attrs.src === "string" ? ctx.media(attrs.src, at + "/attrs/src") : undefined;
        if (!media) {
          ctx.report.issue(
            "missing_media",
            at + "/attrs/src",
            "The image address has no media ID.",
            "Supply its media ID."
          );
        }
        return [
          { type: "image@1", media, alt: attrs.alt ?? undefined, title: attrs.title ?? undefined }
        ];
      }
      default:
        ctx.report.issue(
          "rich_node",
          at,
          "No mapping for this block node.",
          "Map this node to a block or an inline piece."
        );
        return [];
    }
  });
}

export function convertRichText(value: unknown, pointer: string, ctx: Context): Array<unknown> {
  const doc = record(value);
  if (doc?.type !== "doc") {
    ctx.report.issue(
      "rich_node",
      pointer,
      "Expected a rich-text document node.",
      "Supply the document's nodes."
    );
    return [];
  }
  ctx.report.unknownFields(doc, ["type", "content"], pointer);
  return blocks(doc.content, pointer + "/content", ctx);
}
