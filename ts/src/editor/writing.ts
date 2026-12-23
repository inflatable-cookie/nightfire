import type {
  ProseMirrorDocumentJSON,
  ProseMirrorNodeJSON as DocNode
} from "@inflatable-cookie/poodle-svelte/rich-text";
import type { StyledText } from "../generated/types";
import { nameOf } from "./declarations";
import { EditorNode, isInLink, joined, STYLES, styled, stylesOf, wordsOf } from "./nodes.svelte";
import type { Piece } from "./nodes.svelte";

/** One paragraph, or a heading where `level` is over 0. */
export type Line = { readonly level: number; readonly pieces: ReadonlyArray<Piece> };

type Style = StyledText["styles"][number];

const MARKS: Readonly<Partial<Record<Style, string>>> = {
  strong: "bold",
  emphasis: "italic",
  strike: "strike",
  code: "code"
};
/** What Poodle's link accepts. Anything else is edited in the text boxes. */
const LINKS = /^(https?:|mailto:|\/(?!\/)|#)/i;
/** Text the page would not keep exactly. */
const KEPT_BADLY = /[\n\t]/;

/** How many blocks one writing surface holds before the next one starts. */
export const RUN_LIMIT = 200;

export function isText(node: EditorNode): boolean {
  const name = nameOf(node.state.type);
  return !node.state.sealed && (name === "paragraph" || name === "heading");
}

export function lineOf(node: EditorNode): Line {
  const level = node.state.values.level;
  return { level: typeof level === "number" ? level : 0, pieces: node.pieces("text") };
}

/** Whether a sentence comes back from the writing surface exactly as it went in. */
export function survives(line: Line): boolean {
  const doc = safeDoc(line);
  if (!doc) {
    return false;
  }
  return JSON.stringify(readLine(doc)) === JSON.stringify(line);
}

function safeDoc(line: Line): DocNode | null {
  const sound = line.pieces.every((piece) => {
    if (piece instanceof EditorNode) {
      return false;
    }
    const words = wordsOf(piece);
    if (words !== null) {
      return keeps(words, stylesOf(piece));
    }
    if (typeof piece !== "string" && "link" in piece) {
      const inside = typeof piece.text === "string" ? [piece.text] : piece.text;
      return (
        LINKS.test(piece.link) &&
        inside.length > 0 &&
        inside.every((inner) => {
          const text = wordsOf(inner);
          return text !== null && text !== "" && keeps(text, stylesOf(inner), true);
        })
      );
    }
    return typeof piece !== "string" && "break" in piece;
  });
  return sound ? lineDoc(line) : null;
}

/** Poodle's code mark allows no other, and it has no raised or lowered text. */
function keeps(words: string, styles: StyledText["styles"], linked = false): boolean {
  return (
    !KEPT_BADLY.test(words) &&
    styles.every((style) => MARKS[style] !== undefined) &&
    (!styles.includes("code") || (styles.length === 1 && !linked))
  );
}

function lineDoc({ level, pieces }: Line): DocNode {
  const content = pieces.flatMap((piece): Array<DocNode> => {
    const words = wordsOf(piece);
    if (words !== null) {
      return [textDoc(words, stylesOf(piece))];
    }
    if (typeof piece !== "string" && !(piece instanceof EditorNode)) {
      if ("link" in piece) {
        const inside = typeof piece.text === "string" ? [piece.text] : piece.text;
        return inside.map((inner) => textDoc(wordsOf(inner) ?? "", stylesOf(inner), piece.link));
      }
      if ("break" in piece) {
        return [{ type: "hardBreak" }];
      }
    }
    return [];
  });
  return {
    type: level > 0 ? "heading" : "paragraph",
    ...(level > 0 ? { attrs: { level } } : {}),
    ...(content.length > 0 ? { content } : {})
  };
}

function textDoc(text: string, styles: StyledText["styles"], href?: string): DocNode {
  const marks: NonNullable<DocNode["marks"]> = [
    ...(href === undefined ? [] : [{ type: "link", attrs: { href } }]),
    ...styles.flatMap((style) => (MARKS[style] ? [{ type: MARKS[style] }] : []))
  ];
  return { type: "text", text, ...(marks.length > 0 ? { marks } : {}) };
}

/** Poodle's document for some lines. An empty surface is one empty paragraph. */
export function toDoc(lines: ReadonlyArray<Line>): ProseMirrorDocumentJSON {
  const content = lines.length > 0 ? lines.map(lineDoc) : [{ type: "paragraph" }];
  return { type: "doc", content };
}

export function fromDoc(doc: ProseMirrorDocumentJSON): Array<Line> {
  return (doc.content ?? []).map(readLine);
}

function readLine(doc: DocNode): Line {
  const level = doc.type === "heading" ? doc.attrs?.level : 0;
  const pieces: Array<Piece> = [];
  let href: string | null = null;
  let inside: Array<string | StyledText> = [];
  const endLink = (): void => {
    if (href !== null) {
      const text = joined(inside);
      const [only] = text;
      pieces.push({
        link: href,
        text: text.length === 1 && typeof only === "string" ? only : text
      });
    }
    href = null;
    inside = [];
  };
  for (const node of doc.content ?? []) {
    if (node.type === "hardBreak") {
      endLink();
      pieces.push({ break: true });
      continue;
    }
    const marks = node.marks ?? [];
    const styles = STYLES.filter((style) => marks.some((mark) => mark.type === MARKS[style]));
    const link = marks.find((mark) => mark.type === "link")?.attrs?.href;
    // Pasted text can bring line ends that would only display as spaces.
    const piece = styled((node.text ?? "").replaceAll(/[\n\t]+/g, " "), styles);
    if (typeof link !== "string") {
      endLink();
      pieces.push(piece);
      continue;
    }
    if (link !== href) {
      endLink();
      href = link;
    }
    inside.push(piece);
  }
  endLink();
  return { level: typeof level === "number" ? level : 0, pieces: joined(pieces) };
}

// ---- Places in a sentence, counted in characters. Anything else counts as one. ----

function linkWords(piece: Piece): ReadonlyArray<Piece> | null {
  if (typeof piece === "string" || piece instanceof EditorNode || !("link" in piece)) {
    return null;
  }
  return typeof piece.text === "string" ? [piece.text] : piece.text;
}

function sizeOf(piece: Piece): number {
  const link = linkWords(piece);
  return link ? length(link) : (wordsOf(piece)?.length ?? 1);
}

export function length(pieces: ReadonlyArray<Piece>): number {
  return pieces.reduce((total, piece) => total + sizeOf(piece), 0);
}

/** The pieces between two places. */
export function slice(
  pieces: ReadonlyArray<Piece>,
  from: number,
  to = Number.POSITIVE_INFINITY
): Array<Piece> {
  let at = 0;
  const kept = pieces.flatMap((piece): Array<Piece> => {
    const start = at;
    at += sizeOf(piece);
    const cut = [Math.max(0, from - start), Math.max(0, to - start)] as const;
    if (at <= from || start >= to) {
      return [];
    }
    if (start >= from && at <= to) {
      return [piece];
    }
    const words = wordsOf(piece);
    if (words !== null) {
      return [styled(words.slice(...cut), stylesOf(piece))];
    }
    const link = linkWords(piece);
    if (link && typeof piece !== "string" && "link" in piece) {
      const text = slice(link, ...cut).filter(isInLink);
      const [only] = text;
      return [
        { link: piece.link, text: text.length === 1 && typeof only === "string" ? only : text }
      ];
    }
    return [piece];
  });
  return joined(kept);
}

/** Adds or takes away a style over a range. Links keep their own styles. */
export function toggleStyle(
  pieces: ReadonlyArray<Piece>,
  from: number,
  to: number,
  style: StyledText["styles"][number]
): Array<Piece> {
  const chosen = slice(pieces, from, to);
  const words = chosen.filter((piece) => wordsOf(piece) !== null);
  const off = words.length > 0 && words.every((piece) => stylesOf(piece).includes(style));
  // Text is raised or lowered, never both.
  const opposite =
    style === "superscript" ? "subscript" : style === "subscript" ? "superscript" : null;
  const changed = chosen.map((piece) => {
    const text = wordsOf(piece);
    if (text === null) {
      return piece;
    }
    const others = stylesOf(piece).filter((other) => other !== style && other !== opposite);
    return styled(text, off ? others : [...others, style]);
  });
  return joined([...slice(pieces, 0, from), ...changed, ...slice(pieces, to)]);
}

/** The plain words of a sentence, for the clipboard. */
export function plainWords(pieces: ReadonlyArray<Piece>): string {
  return pieces
    .map((piece) => {
      const words = wordsOf(piece);
      if (words !== null) {
        return words;
      }
      const link = linkWords(piece);
      if (link) {
        return plainWords(link);
      }
      if (typeof piece === "string" || piece instanceof EditorNode) {
        return "";
      }
      return "math" in piece ? piece.math : "\n";
    })
    .join("");
}

/**
 * Which old line each new line continues, or null for a new one. Lines that didn't
 * change keep their place from both ends, and what is left is paired in order.
 */
export function pair(
  before: ReadonlyArray<Line>,
  after: ReadonlyArray<Line>
): Array<number | null> {
  const same = (one: Line | undefined, other: Line | undefined) =>
    JSON.stringify(one) === JSON.stringify(other);
  const most = Math.min(before.length, after.length);
  let head = 0;
  while (head < most && same(before[head], after[head])) {
    head += 1;
  }
  let tail = 0;
  while (tail < most - head && same(before.at(-1 - tail), after.at(-1 - tail))) {
    tail += 1;
  }
  return after.map((_, index) => {
    if (index < head) {
      return index;
    }
    if (index >= after.length - tail) {
      return before.length - (after.length - index);
    }
    return index < before.length - tail ? index : null;
  });
}
