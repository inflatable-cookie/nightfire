// The clipboard's DOM stays in a template, whose contents have no browsing
// context. Nothing from that DOM is inserted into the editor.
import type {
  Inline,
  LinkInlinePiece,
  StoredFlowBlock,
  StoredTableBlock,
  TextStyle
} from "../generated/types";
import { linkAddress } from "../render/addresses";
import { isInLink, joined, styled } from "./nodes.svelte";
import { Layout, squared } from "./table-model";
import { WORD_MARKER, wordItem, wordLists, wordNumbering } from "./paste-word";

const META = new Set(["base", "head", "link", "meta", "style", "title", "col", "colgroup"]);
const OMIT = new Set([
  "audio",
  "button",
  "canvas",
  "embed",
  "iframe",
  "img",
  "input",
  "math",
  "noscript",
  "object",
  "script",
  "select",
  "svg",
  "template",
  "textarea",
  "video",
  "xml"
]);
const GROUP = new Set([
  "address",
  "article",
  "aside",
  "dd",
  "div",
  "dl",
  "dt",
  "figcaption",
  "figure",
  "footer",
  "header",
  "li",
  "main",
  "nav",
  "p",
  "section"
]);
const SEMANTIC: ReadonlyMap<string, TextStyle> = new Map([
  ["b", "strong"],
  ["strong", "strong"],
  ["em", "emphasis"],
  ["i", "emphasis"],
  ["del", "strike"],
  ["s", "strike"],
  ["strike", "strike"],
  ["code", "code"],
  ["sup", "superscript"],
  ["sub", "subscript"]
]);
const SPACE = /[\t\n\f\r ]+/g;
const MAX_NODES = 4096;
const MAX_DEPTH = 32;
const MAX_TABLE_SLOTS = 8192;
const HTML = "http://www.w3.org/1999/xhtml";

/** `normal`, and any numeric weight from 100 to 500, clear bold. CSS accepts any number from 1 to 1000. */
function isNotBold(value: string | undefined): boolean {
  if (value === "normal") {
    return true;
  }
  if (value === undefined || !/^\d+(?:\.\d+)?$/.test(value)) {
    return false;
  }
  return Number(value) >= 100 && Number(value) <= 500;
}

export class PasteLimit extends Error {}

type Run = { text: string; styles: ReadonlyArray<TextStyle>; link?: string | undefined };
type Mark = Pick<Run, "styles" | "link">;
type Break = { break: true };
const UNMARKED: Mark = { styles: [] };

export function htmlBlocks(document: Document, html: string, ids: () => ReadonlySet<string>) {
  const template = document.implementation.createHTMLDocument().createElement("template");
  template.innerHTML = html;
  let count = 0;
  const bound = (node: Node, depth: number): void => {
    count += 1;
    if (count > MAX_NODES || depth > MAX_DEPTH) {
      throw new PasteLimit();
    }
    for (const child of node.childNodes) {
      bound(child, depth + 1);
    }
  };
  bound(template.content, 0);
  const reader = new Reader(template.content, ids);
  return { blocks: reader.flow(template.content), omitted: reader.omitted };
}

class Reader {
  omitted = false;
  readonly #numbering: ReturnType<typeof wordNumbering>;
  readonly #ids: () => ReadonlySet<string>;
  #knownIds: ReadonlySet<string> | undefined;
  #tableSlots = 0;

  constructor(root: DocumentFragment, ids: () => ReadonlySet<string>) {
    this.#numbering = wordNumbering(root);
    this.#ids = ids;
  }

  #text(node: Node): string {
    const original = node.textContent ?? "";
    const text = original.replaceAll(/\p{Cc}/gu, (char) => ("\t\r\n".includes(char) ? char : ""));
    this.omitted ||= original !== text;
    return text;
  }

  #ignores(element: Element): boolean {
    const { localName: tag } = element;
    if (element.namespaceURI !== HTML || OMIT.has(tag) || tag.startsWith("v:")) {
      this.omitted = true;
      return true;
    }
    return (
      META.has(tag) ||
      (tag === "o:p" && element.textContent.trim() === "") ||
      WORD_MARKER.test(element.getAttribute("style") ?? "")
    );
  }

  #mark(element: Element, inside: Mark): Mark {
    const { localName: tag } = element;
    const css = element.getAttribute("style") ?? "";
    const styles = new Set(inside.styles);
    const semantic = SEMANTIC.get(tag);
    if (semantic) {
      styles.add(semantic);
    }
    // Office and Docs use spans for emphasis. Read exact declarations as marks.
    // Never apply CSS, resolve its URLs or retain the declaration.
    for (const declaration of css.toLowerCase().split(";")) {
      const [name, value] = declaration.split(":").map((part) => part.trim());
      if (name === "font-weight" && isNotBold(value)) {
        styles.delete("strong");
      } else if (name === "font-weight" && /^(?:bold|[6-9]00)$/.test(value ?? "")) {
        styles.add("strong");
      } else if (name === "font-style" && value === "italic") {
        styles.add("emphasis");
      } else if (name === "font-style" && value === "normal") {
        styles.delete("emphasis");
      } else if (name === "text-decoration" && value === "line-through") {
        styles.add("strike");
      }
    }
    if (semantic === "superscript") {
      styles.delete("subscript");
    } else if (semantic === "subscript") {
      styles.delete("superscript");
    }
    let link = inside.link;
    const href = tag === "a" ? element.getAttribute("href") : null;
    if (href !== null) {
      link = linkAddress(href);
      if (link?.startsWith("#")) {
        this.#knownIds ??= this.#ids();
        if (!this.#knownIds.has(link.slice(1))) {
          link = undefined;
        }
      }
      this.omitted ||= link === undefined;
    }
    return { styles: [...styles], link };
  }

  flow(parent: Node, mark = UNMARKED): Array<StoredFlowBlock> {
    const blocks: Array<StoredFlowBlock> = [];
    let runs: Array<Run | Break> = [];
    let word: Array<NonNullable<ReturnType<typeof wordItem>> & { body: Array<StoredFlowBlock> }> =
      [];
    const endWord = (): void => {
      if (word.length > 0) {
        blocks.push(...wordLists(word));
        word = [];
      }
    };
    const flush = (): void => {
      const text = sentence(runs);
      if (text.length > 0) {
        blocks.push({ type: "paragraph@1", text });
      }
      runs = [];
    };
    const visit = (node: Node, inside: Mark): void => {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = this.#text(node).replaceAll(SPACE, " ");
        if (text.trim() !== "") {
          endWord();
        }
        runs.push({ text, ...inside });
        return;
      }
      if (!(node instanceof Element)) {
        return;
      }
      const element = node;
      if (this.#ignores(element)) {
        return;
      }
      const { localName: tag } = element;
      const numbered = wordItem(element, this.#numbering);
      const marked = this.#mark(element, inside);
      if (numbered) {
        flush();
        word.push({ ...numbered, body: this.flow(element, marked) });
        return;
      }
      if (tag === "br") {
        runs.push({ break: true });
        return;
      }
      const heading = /^h([1-6])$/.exec(tag)?.[1];
      if (
        heading ||
        GROUP.has(tag) ||
        ["ul", "ol", "blockquote", "hr", "pre", "table"].includes(tag)
      ) {
        endWord();
        flush();
        blocks.push(...this.#block(element, marked, heading));
        return;
      }
      for (const child of node.childNodes) {
        visit(child, marked);
      }
    };
    for (const child of parent.childNodes) {
      visit(child, mark);
    }
    endWord();
    flush();
    return blocks;
  }

  #block(element: Element, mark: Mark, heading: string | undefined): Array<StoredFlowBlock> {
    switch (element.localName) {
      case "hr":
        return [{ type: "rule@1" }];
      case "pre": {
        const text = this.#code(element);
        return text.trim() === "" ? [] : [{ type: "code@1", text }];
      }
      case "table":
        return element instanceof HTMLTableElement ? this.#table(element, mark) : [];
      case "ol":
      case "ul": {
        const items: Array<{ body: Array<StoredFlowBlock> }> = [];
        for (const child of element.children) {
          if (child.localName === "li") {
            items.push({ body: this.flow(child, this.#mark(child, mark)) });
          } else if (child.localName === "ol" || child.localName === "ul") {
            // Google Docs puts nested lists beside the item they continue.
            const preceding = items.at(-1) ?? { body: [] };
            if (items.length === 0) {
              items.push(preceding);
            }
            preceding.body.push(...this.#block(child, mark, undefined));
          } else if (this.#ignores(child)) {
            continue;
          } else {
            items.push({ body: this.flow(child, mark) });
          }
        }
        // An item with nothing storable is left out. One holding only a nested list stays.
        const kept = items.filter((item) => item.body.length > 0);
        const ordered = element.localName === "ol";
        const raw = element.getAttribute("start");
        const start = raw === null ? 1 : Number.parseInt(raw, 10);
        const supported = Number.isInteger(start) && start >= 0 && start <= 999_999_999;
        this.omitted ||=
          ordered &&
          (!supported ||
            element.hasAttribute("reversed") ||
            [...element.children].some((child) => child.hasAttribute("value")));
        return kept.length === 0
          ? []
          : [
              {
                type: "list@1",
                items: kept,
                ...(ordered
                  ? { ordered: true, ...(supported && start !== 1 ? { start } : {}) }
                  : {})
              }
            ];
      }
      default: {
        const body = this.flow(element, mark);
        if (element.localName === "blockquote") {
          return body.length === 0 ? [] : [{ type: "quote@1", body }];
        }
        return heading
          ? body.map((block) =>
              block.type === "paragraph@1"
                ? { ...block, type: "heading@1", level: Number(heading) }
                : block
            )
          : body;
      }
    }
  }

  #code(node: Element): string {
    return [...node.childNodes]
      .map((child) => {
        if (child.nodeType === Node.TEXT_NODE) {
          return this.#text(child);
        }
        if (!(child instanceof Element) || this.#ignores(child)) {
          return "";
        }
        return child.localName === "br" ? "\n" : this.#code(child);
      })
      .join("");
  }

  #table(table: HTMLTableElement, mark: Mark): Array<StoredFlowBlock> {
    const rows = [...table.rows];
    type Cell = Exclude<StoredTableBlock["rows"][number]["cells"][number], string>;
    let area = 0;
    const grid = rows.map((row, top) => ({
      row,
      cells: [...row.cells].map((element) => {
        const section = element.closest("thead,tbody,tfoot");
        const remaining = Math.min(
          rows.length - top,
          section instanceof HTMLTableSectionElement
            ? section.rows.length - row.sectionRowIndex
            : rows.length - top
        );
        const rowspan = Math.min(element.rowSpan || remaining, remaining);
        const colspan = element.colSpan;
        area += rowspan * colspan;
        if (area > MAX_TABLE_SLOTS) {
          throw new PasteLimit();
        }
        const cell: Cell = {
          body: this.flow(element, this.#mark(element, mark)),
          ...(element.localName === "th"
            ? {
                header:
                  ["row", "rowgroup"].includes(element.scope) ||
                  (element.scope === "" && section?.localName !== "thead" && top > 0)
                    ? "row"
                    : "column"
              }
            : {})
        };
        return { cell, rowspan, colspan };
      })
    }));
    const caption = table.caption ? this.flow(table.caption, mark) : [];
    const layout = new Layout(grid);
    this.#tableSlots += layout.width * rows.length;
    if (this.#tableSlots > MAX_TABLE_SLOTS || layout.width > 1024 || rows.length > 1024) {
      throw new PasteLimit();
    }
    if (layout.width === 0) {
      return caption;
    }
    // Browsers can display spans that overlap. The stored grid cannot.
    if (
      layout.cells.some((cell) => {
        for (let row = cell.top; row < cell.top + cell.rowspan; row += 1) {
          for (let column = cell.left; column < cell.left + cell.colspan; column += 1) {
            if (layout.at(row, column) !== cell) {
              return true;
            }
          }
        }
        return false;
      })
    ) {
      this.omitted = true;
      return [
        ...caption,
        ...grid.flatMap(({ cells }) => cells.flatMap(({ cell }) => cell.body ?? []))
      ].map((block) => (typeof block === "string" ? { type: "paragraph@1", text: block } : block));
    }
    const label = caption.flatMap((block, at) =>
      block.type === "paragraph@1"
        ? [
            ...(at > 0 ? [" "] : []),
            ...(typeof block.text === "string" ? [block.text] : block.text)
          ]
        : []
    );
    return [
      {
        type: "table@1",
        ...(label.length > 0 ? { caption: label } : {}),
        rows: squared(grid).map((row) => ({
          cells: row.cells.map(({ cell, rowspan, colspan }) => ({
            ...cell,
            ...(rowspan > 1 ? { rowspan } : {}),
            ...(colspan > 1 ? { colspan } : {})
          }))
        }))
      }
    ];
  }
}

function sentence(runs: Array<Run | Break>): ReadonlyArray<Exclude<Inline, string>[number]> {
  const pieces: Array<Exclude<Inline, string>[number]> = [];
  let inside: Array<LinkInlinePiece> = [];
  let href: string | undefined;
  let spaced = true;
  const endLink = (): void => {
    if (href !== undefined && inside.length > 0) {
      const text = joined(inside).filter(isInLink);
      const [only] = text;
      pieces.push({
        link: href,
        text: text.length === 1 && typeof only === "string" ? only : text
      });
    }
    inside = [];
    href = undefined;
  };
  // A line ends before its last break or collapsible space.
  while (runs.length > 0) {
    const last = runs.at(-1);
    if (last && "text" in last) {
      last.text = last.text.replace(/ +$/, "");
      if (last.text !== "") {
        break;
      }
    }
    runs.pop();
  }
  for (const run of runs) {
    if ("break" in run) {
      endLink();
      pieces.push(run);
      spaced = true;
      continue;
    }
    const text: string = spaced ? run.text.replace(/^ +/, "") : run.text;
    if (text === "") {
      continue;
    }
    spaced = text.endsWith(" ");
    if (href !== run.link) {
      endLink();
      href = run.link;
    }
    const piece = styled(text, run.styles);
    (href === undefined ? pieces : inside).push(piece);
  }
  endLink();
  return runs.some((run) => "text" in run && run.text.trim() !== "") ? pieces : [];
}
