import { isDeepStrictEqual } from "node:util";
import { decodeHTML, decodeHTMLAttribute } from "entities";
import { marked } from "marked";
import type { MarkedToken, Token } from "marked";
import type { NightfireCatalogue } from "../../src/wasm";
import { record } from "./report";
import type { Report } from "./report";

type Mode = "typeset" | "literal";
type MarkdownCatalogue = Pick<NightfireCatalogue, "parseMarkdown" | "checkField" | "tidyField">;
type Marker = { marker: string; text: string; at: number };
type Formula = { at: number; end: number; stored: string; tex: string };
type MediaEdit = { start: number; end: number; originalStart: number; originalEnd: number };

function probe(source: string, pattern: RegExp): { markedSource: string; markers: Array<Marker> } {
  let prefix = "nightfiremigrationprobe";
  while (source.includes(prefix)) {
    prefix += "x";
  }
  const markers: Array<Marker> = [];
  const markedSource = source.replace(pattern, (text: string, at: number) => {
    const marker = prefix + markers.length + "end";
    markers.push({ marker, text, at });
    return marker;
  });
  return { markedSource, markers };
}

function restore(source: string, markers: ReadonlyArray<Marker>): string {
  if (markers.length === 0) {
    return source;
  }
  const first = markers[0]?.marker.replace(/0end$/, "") ?? "";
  return source.replaceAll(
    new RegExp(first + String.raw`(\d+)end`, "g"),
    (match, index: string) => markers[Number(index)]?.text ?? match
  );
}

function codeTokens(tokens: Array<Token>, markers: ReadonlyArray<Marker> = []): Array<string> {
  const codes: Array<string> = [];
  void marked.walkTokens(tokens, (token) => {
    if (token.type === "code" || token.type === "codespan") {
      codes.push(restore(token.raw, markers));
    }
  });
  return codes;
}

function protectedMarkers(
  original: Array<Token>,
  tokens: Array<Token>,
  markers: Array<Marker>
): Set<number> {
  const prefix = markers[0]?.marker.replace(/0end$/, "");
  const offsets = new Set<number>();
  if (prefix) {
    const expression = new RegExp(prefix + String.raw`(\d+)end`, "g");
    const protectedText = codeTokens(tokens);
    const addresses = new Set<string>();
    void marked.walkTokens(original, (token) => {
      if (token.type === "link" || token.type === "image") {
        addresses.add(token.raw);
      }
    });
    void marked.walkTokens(tokens, (token) => {
      // A probe can make ordinary text look like a bare URL.
      if (
        (token.type === "link" || token.type === "image") &&
        addresses.has(restore(token.raw, markers))
      ) {
        protectedText.push(String(token.href));
      }
    });
    for (const raw of protectedText) {
      for (const match of raw.matchAll(expression)) {
        const entry = markers[Number(match[1])];
        if (entry) {
          offsets.add(entry.at);
        }
      }
    }
  }
  return offsets;
}

function position(source: string, at: number): string {
  const prefix = source.slice(0, at).split("\n");
  return (
    "Line " + prefix.length + ", column " + (Array.from(prefix.at(-1) ?? "").length + 1) + ". "
  );
}

function mapPosition(
  detail: string | undefined,
  text: string,
  locate: (at: number) => string
): string | undefined {
  return detail?.replace(/^Line (\d+), column (\d+)\. /, (_, line: string, column: string) => {
    let at = 0;
    for (let row = 1; row < Number(line); row += 1) {
      at = text.indexOf("\n", at) + 1;
    }
    // Rust counts Unicode scalars. JavaScript slices consume UTF-16 offsets.
    for (let col = 1; col < Number(column); col += 1) {
      at += (text.codePointAt(at) ?? 0) > 0xff_ff ? 2 : 1;
    }
    return locate(at);
  });
}

function originalOffset(at: number, edits: ReadonlyArray<MediaEdit>): number {
  let delta = 0;
  for (const edit of edits) {
    if (at < edit.start) {
      break;
    }
    if (at < edit.end) {
      return edit.originalStart;
    }
    delta = edit.originalEnd - edit.end;
  }
  return at + delta;
}

function escaped(source: string, at: number): boolean {
  let start = at;
  while (source[start - 1] === "\\") {
    start -= 1;
  }
  return (at - start) % 2 === 1;
}

function mathSource(
  source: string,
  mode: Mode,
  cell: boolean,
  pointer: string,
  report: Report,
  locate: (at: number) => string
) {
  const { markedSource, markers } = probe(source, /\$\$|\\[()[\]]/g);
  const tokens = marked.lexer(markedSource);
  const original = marked.lexer(source);
  const protectedOffsets = protectedMarkers(original, tokens, markers);
  if (JSON.stringify(codeTokens(original)) !== JSON.stringify(codeTokens(tokens, markers))) {
    report.issue(
      "markdown_code",
      pointer,
      "The 0.x code spans cannot be mapped safely.",
      "Review the Markdown around the code."
    );
    return { stored: source, comparison: source, formulas: [] };
  }

  const formulas: Array<Formula> = [];
  const issue = (at: number, detail: string) =>
    report.issue(
      "markdown_math",
      pointer,
      locate(at) + detail,
      "Choose whether these characters are TeX or literal text."
    );
  const outside = markers.filter(({ at }) => !protectedOffsets.has(at) && !escaped(source, at));
  const closeAt: Array<number | undefined> = [];
  const next = new Map<string, number>();
  const closes: Readonly<Record<string, string>> = {
    "\\(": String.raw`\)`,
    "\\[": String.raw`\]`,
    $$: "$$"
  };
  for (let index = outside.length - 1; index >= 0; index -= 1) {
    const delimiter = outside[index]?.text ?? "";
    closeAt[index] = next.get(closes[delimiter] ?? "");
    next.set(delimiter, index);
  }
  let placeholder = "nightfireformula";
  while (source.includes(placeholder)) {
    placeholder += "x";
  }
  for (let index = 0; index < outside.length; index += 1) {
    const open = outside[index];
    if (!open) {
      break;
    }
    if (open.text === "$$" && mode === "literal") {
      continue;
    }
    if (!Object.hasOwn(closes, open.text)) {
      continue; // The dialect reports stray closers.
    }
    const closeIndex = closeAt[index];
    const close = closeIndex === undefined ? undefined : outside[closeIndex];
    if (!close) {
      issue(open.at, "The maths delimiter is unpaired.");
      continue;
    }
    const tex = source.slice(open.at + 2, close.at);
    const end = close.at + 2;
    index = closeIndex ?? index;
    const startsLine =
      source.slice(source.lastIndexOf("\n", open.at - 1) + 1, open.at).trim() === "";
    const nextLine = source.indexOf("\n", end);
    const endsLine = source.slice(end, nextLine < 0 ? source.length : nextLine).trim() === "";
    const fullLine = startsLine && endsLine;
    const valid =
      tex.trim() &&
      (open.text !== "$$" ||
        (!cell &&
          fullLine &&
          !tex.includes("\n") &&
          !tex.includes("$$") &&
          !tex.includes(String.raw`\]`))) &&
      (open.text !== String.raw`\[` || fullLine) &&
      (open.text !== String.raw`\(` || !tex.includes("\n"));
    if (!valid || mode === "literal") {
      issue(
        open.at,
        valid
          ? "This source displayed the maths delimiters literally."
          : "These maths delimiters are outside the automatic mapping."
      );
      continue;
    }
    formulas.push({
      at: open.at,
      end,
      stored:
        open.text === "$$" ? String.raw`\[` + tex + String.raw`\]` : source.slice(open.at, end),
      tex
    });
  }

  function apply(comparison: boolean): string {
    let cursor = 0;
    let output = "";
    for (const entry of formulas) {
      output += source.slice(cursor, entry.at) + (comparison ? placeholder : entry.stored);
      cursor = entry.end;
    }
    return output + source.slice(cursor);
  }
  return { stored: apply(false), comparison: apply(true), formulas };
}

function rewriteMedia(
  source: string,
  media: (address: string) => string | undefined
): { text: string; edits: ReadonlyArray<MediaEdit> } {
  // Probe complete destination text. Only substitutions Marked sees as a
  // destination apply; literal occurrences, including those in code, survive.
  const tokens = marked.lexer(source);
  const addresses = new Map<string, string>();
  void marked.walkTokens(tokens, (token) => {
    if (
      token.type === "image" ||
      (token.type === "link" && String(token.href).startsWith("media://"))
    ) {
      const id = media(String(token.href));
      if (id && /^[a-zA-Z0-9._-]{1,128}$/.test(id)) {
        addresses.set(String(token.href), "media:" + id);
      }
    }
  });
  if (addresses.size === 0) {
    return { text: source, edits: [] };
  }
  const pattern = [...addresses.keys()]
    .sort((a, b) => b.length - a.length)
    .filter(Boolean)
    .map((address) => address.replaceAll(/[.*+?^${}()|[\]\\]/g, (match) => "\\" + match))
    .join("|");
  if (!pattern) {
    return { text: source, edits: [] };
  }
  const { markedSource, markers } = probe(source, new RegExp(pattern, "g"));
  const eligible = new Set<string>();
  void marked.walkTokens(marked.lexer(markedSource), (token) => {
    if (token.type === "image" || token.type === "link") {
      eligible.add(String(token.href));
    }
  });
  let text = "";
  let copied = 0;
  const edits: Array<MediaEdit> = [];
  for (const entry of markers) {
    const replacement = eligible.has(entry.marker) ? addresses.get(entry.text) : undefined;
    if (!replacement || replacement === entry.text) {
      continue;
    }
    text += source.slice(copied, entry.at);
    const start = text.length;
    text += replacement;
    copied = entry.at + entry.text.length;
    edits.push({ start, end: text.length, originalStart: entry.at, originalEnd: copied });
  }
  return { text: text + source.slice(copied), edits };
}

// No extensions are installed. Narrow Marked's extension token index
// signature away before reading the fields of a built-in token.
function isBuiltIn(token: Token): token is MarkedToken {
  return [
    "strong",
    "em",
    "del",
    "codespan",
    "br",
    "link",
    "image",
    "escape",
    "text",
    "space",
    "paragraph",
    "heading",
    "hr",
    "blockquote",
    "code",
    "list",
    "table"
  ].includes(token.type);
}

function inline(tokens: ReadonlyArray<Token>, styles: ReadonlyArray<string> = []): Array<unknown> {
  const text = (words: string, added = styles) =>
    added.length
      ? {
          text: words,
          styles: ["strong", "emphasis", "strike", "code"].filter((style) => added.includes(style))
        }
      : words;
  return tokens.flatMap((token): Array<unknown> => {
    if (!isBuiltIn(token)) {
      throw new Error("Unsupported 0.x token " + token.type);
    }
    switch (token.type) {
      case "strong":
        return inline(token.tokens ?? [], [...styles, "strong"]);
      case "em":
        return inline(token.tokens ?? [], [...styles, "emphasis"]);
      case "del":
        return inline(token.tokens ?? [], [...styles, "strike"]);
      case "codespan":
        return [text(token.text, [...styles, "code"])];
      case "br":
        return [{ break: true }];
      case "link":
        return [
          {
            link: decodeHTMLAttribute(String(token.href)),
            text: inline(token.tokens ?? [], styles)
          }
        ];
      case "image":
        return [
          {
            type: "image@1",
            media: token.href.replace(/^media:/, ""),
            alt: decodeHTML(String(token.text)),
            title: token.title ? decodeHTMLAttribute(String(token.title)) : undefined
          }
        ];
      case "escape":
        return [text(token.text)];
      case "text":
        return token.tokens
          ? inline(token.tokens ?? [], styles)
          : [text(decodeHTML(String(token.text)).replaceAll("\n", " "))];
      default:
        throw new Error("Unsupported 0.x inline token " + token.type);
    }
  });
}

function legacyBlocks(tokens: ReadonlyArray<Token>): Array<unknown> {
  return tokens.flatMap((token): Array<unknown> => {
    if (!isBuiltIn(token)) {
      throw new Error("Unsupported 0.x token " + token.type);
    }
    switch (token.type) {
      case "space":
        return [];
      case "text":
      case "paragraph": {
        // Marked lifts an image's HTML into a paragraph; 1.0 renders the image
        // as its own block. The mapping waives the wrapper for a lone image.
        const pieces = inline(token.tokens ?? [token]);
        if (pieces.length === 1 && record(pieces[0])?.type === "image@1") {
          return pieces;
        }
        return [{ type: "paragraph@1", text: pieces }];
      }
      case "heading":
        return [{ type: "heading@1", level: token.depth, text: inline(token.tokens ?? []) }];
      case "hr":
        return [{ type: "rule@1" }];
      case "blockquote":
        return [{ type: "quote@1", body: legacyBlocks(token.tokens ?? []) }];
      case "code":
        return [
          {
            type: "code@1",
            text: token.text.replace(/\n$/, "") + "\n",
            language: (token.lang ?? "").trim().split(/\s+/)[0]
          }
        ];
      case "list":
        return [
          {
            type: "list@1",
            ordered: token.ordered,
            start: token.ordered ? token.start : undefined,
            loose: token.loose,
            items: token.items.map((item) => {
              if (item.task) {
                throw new Error("A task checkbox has no equivalent starter list item.");
              }
              return { body: legacyBlocks(item.tokens) };
            })
          }
        ];
      case "table":
        return [
          {
            type: "table@1",
            rows: [token.header, ...token.rows].map((row, index) => ({
              cells: row.map((cell, column) => ({
                header: index === 0 ? "column" : undefined,
                align: token.align[column] ?? undefined,
                body: [{ type: "paragraph@1", text: inline(cell.tokens) }]
              }))
            }))
          }
        ];
      default:
        throw new Error("Unsupported 0.x block token " + token.type);
    }
  });
}

const whitespace = /[ \t\r\n\f]+/g;
type TextEdge = "trim" | "keep" | "collapse";
type InlineState = { lineStart: boolean; space: boolean };

function collapseText(text: string, start: TextEdge, end: TextEdge): string {
  return text.replaceAll(whitespace, (space, at: number) => {
    const left = at === 0 ? start : "collapse";
    const right = at + space.length === text.length ? end : "collapse";
    if (left === "trim" || right === "trim") {
      return "";
    }
    if (left === "keep" || right === "keep") {
      return space;
    }
    return " ";
  });
}

function readingInline(
  value: unknown,
  state: InlineState = { lineStart: true, space: false },
  right: TextEdge = "trim"
): unknown {
  if (typeof value === "string") {
    const edge = state.lineStart || state.space ? "trim" : "collapse";
    const text = collapseText(value, edge, right);
    if (text) {
      state.lineStart = false;
      state.space = /\s$/.test(text);
    }
    return text;
  }
  if (!Array.isArray(value)) {
    return value;
  }
  const pieces: ReadonlyArray<unknown> = value;
  const result: Array<unknown> = [];
  pieces.forEach((piece, index) => {
    const next = pieces[index + 1];
    const end =
      index === pieces.length - 1 ? right : record(next)?.break === true ? "keep" : "collapse";
    const edge = state.lineStart || state.space ? "trim" : "collapse";
    if (typeof piece === "string") {
      const text = collapseText(piece, edge, end);
      if (!text) {
        return;
      }
      result.push(text);
      state.lineStart = false;
      state.space = /\s$/.test(text);
      return;
    }
    const fields = record(piece);
    if (fields?.break === true) {
      result.push(piece);
      state.lineStart = true;
      state.space = false;
      return;
    }
    if (typeof fields?.link === "string") {
      result.push({ ...fields, text: readingInline(fields.text, state, end) });
      return;
    }
    if (
      typeof fields?.text === "string" &&
      Array.isArray(fields.styles) &&
      !fields.styles.includes("code")
    ) {
      const text = collapseText(fields.text, edge, end);
      if (!text) {
        return;
      }
      result.push({ ...fields, text });
      state.lineStart = false;
      state.space = /\s$/.test(text);
      return;
    }
    result.push(piece);
    state.lineStart = false;
    state.space = false;
  });
  return result;
}

function emptyInline(value: unknown): boolean {
  return value === "" || (Array.isArray(value) && value.length === 0);
}

function emptyCellBody(body: unknown): boolean {
  if (body === "") {
    return true;
  }
  if (!Array.isArray(body)) {
    return false;
  }
  const items: ReadonlyArray<unknown> = body;
  if (items.length === 0) {
    return true;
  }
  if (items.length !== 1) {
    return false;
  }
  const [only] = items;
  if (typeof only === "string") {
    return only === "";
  }
  const paragraph = record(only);
  return (
    paragraph?.type === "paragraph@1" &&
    Object.keys(paragraph).every((key) => key === "type" || key === "text") &&
    emptyInline(paragraph.text)
  );
}

function readingCell(value: unknown): unknown {
  if (typeof value === "string") {
    return reading(value);
  }
  const cell = record(value);
  if (!cell) {
    return reading(value);
  }
  const entries: Array<[string, unknown]> = [];
  for (const [key, child] of Object.entries(cell)) {
    if (key !== "body") {
      entries.push([key, child]);
      continue;
    }
    const body = reading(child);
    if (!emptyCellBody(body)) {
      entries.push([key, body]);
    }
  }
  return Object.fromEntries(entries);
}

function readingRow(value: unknown): unknown {
  const row = record(value);
  if (!row) {
    return reading(value);
  }
  const entries: Array<[string, unknown]> = [];
  for (const [key, child] of Object.entries(row)) {
    entries.push([
      key,
      key === "cells" && Array.isArray(child) ? (child as Array<unknown>).map(readingCell) : child
    ]);
  }
  return Object.fromEntries(entries);
}

function itemHasParagraph(item: unknown): boolean {
  if (typeof item === "string") {
    return true;
  }
  const part = record(item);
  if (!part || !Array.isArray(part.body)) {
    return false;
  }
  return (part.body as Array<unknown>).some(
    (block) => typeof block === "string" || record(block)?.type === "paragraph@1"
  );
}

function reading(value: unknown): unknown {
  if (typeof value === "string") {
    // Tidying compacts a plain paragraph to a string, including in cells.
    return collapseText(value, "trim", "trim");
  }
  if (Array.isArray(value)) {
    return (value as Array<unknown>).map(reading);
  }
  const block = record(value);
  if (!block) {
    return value;
  }
  if (block.type === "paragraph@1" || block.type === "heading@1") {
    return { ...block, text: readingInline(block.text) };
  }
  if (block.type === "list@1") {
    const items = Array.isArray(block.items)
      ? (block.items as Array<unknown>).map(reading)
      : block.items;
    const affectsParagraph =
      Array.isArray(items) && (items as Array<unknown>).some(itemHasParagraph);
    const entries: Array<[string, unknown]> = [];
    for (const [key, child] of Object.entries(block)) {
      if (key === "loose" && !affectsParagraph) {
        continue;
      }
      entries.push([key, key === "items" ? items : child]);
    }
    return Object.fromEntries(entries);
  }
  if (block.type === "table@1") {
    const entries: Array<[string, unknown]> = [];
    for (const [key, child] of Object.entries(block)) {
      entries.push([
        key,
        key === "rows" && Array.isArray(child) ? (child as Array<unknown>).map(readingRow) : child
      ]);
    }
    return Object.fromEntries(entries);
  }
  return Object.fromEntries(
    Object.entries(block).map(([key, child]) => [
      key,
      ["body", "items", "rows", "cells"].includes(key) ? reading(child) : child
    ])
  );
}

export function convertMarkdown(
  catalogue: MarkdownCatalogue,
  source: string,
  mode: Mode,
  cell: boolean,
  pointer: string,
  report: Report,
  media: (address: string) => string | undefined
): { stored: string; blocks: ReadonlyArray<unknown> } {
  const { text, edits } = rewriteMedia(source, media);
  const locate = (at: number) => position(source, originalOffset(at, edits));
  // The maths rewrite changes the delimiters in place, preserving their lengths.
  const { stored, comparison, formulas } = mathSource(text, mode, cell, pointer, report, locate);
  const parsed = catalogue.parseMarkdown(stored);
  if (!parsed.ok) {
    for (const cause of parsed.refusal.causes) {
      report.issue(
        cause.code,
        pointer,
        mapPosition(cause.detail, stored, locate) ?? "The 1.0 dialect refused this value.",
        "Write this content in the 1.0 dialect."
      );
    }
    // The dialect may stop before it sees a later, independently mapped formula.
    for (const formula of formulas) {
      const checked = catalogue.checkField(
        { kind: { kind: "tex", min: 0, max: 262_144 } },
        formula.tex
      );
      if (!checked.ok) {
        continue;
      }
      for (const warning of checked.warnings) {
        const detail = mapPosition(warning.detail, formula.tex, (at) =>
          position(stored, formula.at + 2 + at)
        );
        report.warn({ ...warning, detail }, pointer, mapPosition(detail, stored, locate));
      }
    }
    return { stored, blocks: [] };
  }
  for (const warning of parsed.warnings) {
    report.warn(warning, pointer, mapPosition(warning.detail, stored, locate));
  }

  try {
    const old = legacyBlocks(marked.lexer(comparison));
    const next = comparison === stored ? parsed : catalogue.parseMarkdown(comparison);
    const declaration = { kind: { kind: "children", accepts: ["flow"], min: 0, max: 1000 } };
    const a = catalogue.tidyField(declaration, old);
    if (!next.ok || !isDeepStrictEqual(reading(a), reading(next.blocks))) {
      report.issue(
        "markdown_reading",
        pointer,
        "Marked and Nightfire give different reading forms.",
        parsed.blocks
      );
    }
  } catch (error) {
    report.issue("markdown_reading", pointer, String(error), parsed.blocks);
  }
  return { stored, blocks: parsed.blocks };
}
