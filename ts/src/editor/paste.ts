import type { Inline, StoredFlowBlock } from "../generated/types";
import type { TextRange } from "./caret";
import { htmlBlocks, PasteLimit } from "./paste-html";
import { EditorNode, joined, withValues, wordsOf } from "./nodes.svelte";
import type { NodeState, Piece } from "./nodes.svelte";
import type { EditorStore, FocusTarget } from "./store.svelte";
import { depthOf } from "./tree";
import type { List } from "./tree";
import { isText, length, lineOf, plainWords, slice } from "./writing";

type Fragment = { blocks: ReadonlyArray<StoredFlowBlock>; omitted: boolean };
const MAX_INPUT = 256 * 1024;
const MAX_PIECES = 512;
const TOO_LARGE = "Paste is too large or nested too deeply. Copy a smaller section.";
const OMITTED = "Images and other unsupported content were left out.";

export type ExternalClip = { html?: string; words?: string; files?: boolean };

export function externalClip(board: DataTransfer): ExternalClip {
  return {
    html: board.getData("text/html"),
    words: board.getData("text/plain"),
    files: (board.files?.length ?? 0) > 0 || (board.types ?? []).includes("Files")
  };
}

function controls(text: string): string {
  return text.replaceAll(/\p{Cc}/gu, (char) => ("\t\r\n".includes(char) ? char : ""));
}

function comparableWords(text: string): string {
  return text.trim().replaceAll(/ +/g, " ");
}

function read(store: EditorStore, clip: ExternalClip): Fragment | null {
  const { html = "", words = "", files = false } = clip;
  const source = html || words;
  if (source.length > MAX_INPUT) {
    store.say(TOO_LARGE);
    return null;
  }
  const cleaned = html ? html : controls(words);
  try {
    const parsed = html
      ? htmlBlocks(store.element?.ownerDocument ?? document, cleaned, () => store.ids())
      : { blocks: paragraphs(cleaned), omitted: false };
    const [only] = parsed.blocks;
    if (
      html &&
      parsed.blocks.length === 1 &&
      only?.type === "paragraph@1" &&
      words.length <= MAX_INPUT &&
      !/[\r\n]/.test(words)
    ) {
      // A selection copied from the middle of a line can include a boundary
      // space. The surrounding HTML alone can't distinguish it from indentation.
      const text = pieces(only.text);
      const written = plainWords(text);
      if (comparableWords(words) === comparableWords(written)) {
        return {
          blocks: [
            {
              ...only,
              text: [
                ...(words.startsWith(" ") && !/^\s/.test(written) ? [" "] : []),
                ...text,
                ...(words.endsWith(" ") && !/\s$/.test(written) ? [" "] : [])
              ]
            }
          ],
          omitted: parsed.omitted || files || source !== cleaned
        };
      }
    }
    return { blocks: parsed.blocks, omitted: parsed.omitted || files || source !== cleaned };
  } catch (error) {
    if (!(error instanceof PasteLimit)) {
      throw error;
    }
    store.say(TOO_LARGE);
    return null;
  }
}

function paragraphs(text: string): Array<StoredFlowBlock> {
  return text
    .split(/\r\n?|\n/)
    .flatMap((line) =>
      line.trim() ? [{ type: "paragraph@1", text: line.replaceAll("\t", " ") }] : []
    );
}

function pieces(text: Inline | undefined): Exclude<Inline, string> {
  return typeof text === "string" ? [text] : (text ?? []);
}

type WrittenPiece = Exclude<Inline, string>[number];

function intersperse(
  lines: ReadonlyArray<ReadonlyArray<WrittenPiece>>,
  separator: WrittenPiece
): Array<WrittenPiece> {
  return lines
    .filter((line) => line.length > 0)
    .flatMap((line, at) => (at === 0 ? line : [separator, ...line]));
}

/** The readable lines in order, including table cells and nested list items. */
function words(block: string | StoredFlowBlock): Array<ReadonlyArray<WrittenPiece>> {
  if (typeof block === "string") {
    return [[block]];
  }
  switch (block.type) {
    case "heading@1":
    case "paragraph@1":
      return [pieces(block.text)];
    case "code@1":
      return paragraphs(block.text).flatMap(words);
    case "list@1":
      return block.items.flatMap((item) =>
        typeof item === "string" ? words(item) : (item.body?.flatMap(words) ?? [])
      );
    case "quote@1":
      return [...block.body.flatMap(words), pieces(block.cite)];
    case "table@1":
      return [
        pieces(block.caption),
        ...block.rows.map(({ cells }) =>
          intersperse(
            cells.map((cell) =>
              typeof cell === "string" ? [cell] : intersperse(cell.body?.flatMap(words) ?? [], " ")
            ),
            " "
          )
        )
      ];
    default:
      return [];
  }
}

function paragraph(store: EditorStore, text: ReadonlyArray<WrittenPiece>): EditorNode {
  return store.loader.block({ type: "paragraph@1", text });
}

/** Keep a supported container if its disallowed children can become paragraphs. */
function narrow(
  block: StoredFlowBlock,
  depth: number,
  allowed: (type: string, depth: number) => boolean
): StoredFlowBlock | null {
  if (!allowed(block.type, depth)) {
    return null;
  }
  let lostWords = false;
  const body = (items: ReadonlyArray<string | StoredFlowBlock>): Array<string | StoredFlowBlock> =>
    items.flatMap((item) => {
      const raw: StoredFlowBlock =
        typeof item === "string" ? { type: "paragraph@1", text: item } : item;
      const kept = narrow(raw, depth + 1, allowed);
      if (kept) {
        return [kept];
      }
      const lines = words(raw).filter((line) => line.length > 0);
      if (lines.length > 0 && !allowed("paragraph@1", depth + 1)) {
        lostWords = true;
        return [];
      }
      return lines.map((text) => ({ type: "paragraph@1", text }));
    });
  let kept: StoredFlowBlock = block;
  if (block.type === "quote@1") {
    kept = { ...block, body: body(block.body) };
    if (kept.body.length === 0) {
      return null;
    }
  } else if (block.type === "list@1") {
    // Narrowing can empty an item whose only content has no place here. Leave that item out.
    const items = block.items
      .map((item) =>
        typeof item === "string" ? { body: body([item]) } : { ...item, body: body(item.body ?? []) }
      )
      .filter((item) => item.body.length > 0);
    if (items.length === 0) {
      return null;
    }
    kept = { ...block, items };
  } else if (block.type === "table@1") {
    kept = {
      ...block,
      rows: block.rows.map((row) => ({
        ...row,
        cells: row.cells.map((cell) =>
          typeof cell === "string"
            ? { body: body([cell]) }
            : { ...cell, body: body(cell.body ?? []) }
        )
      }))
    };
  }
  return lostWords ? null : kept;
}

function fitsText(text: ReadonlyArray<Piece>, max = MAX_PIECES): boolean {
  return (
    text.length <= max &&
    text.every((piece) => {
      const value = wordsOf(piece);
      if (value !== null) {
        return value.length <= 16_384;
      }
      if (typeof piece !== "string" && "link" in piece) {
        return fitsText(typeof piece.text === "string" ? [piece.text] : piece.text);
      }
      return true;
    })
  );
}

function announce(store: EditorStore, fragment: Fragment, kept: boolean, flattened = false): void {
  const message = kept
    ? flattened
      ? "Pasted. Some structure did not fit here."
      : "Pasted."
    : "There is nothing to paste here.";
  store.say(fragment.omitted ? `${message} ${OMITTED}` : message);
}

/** Paste into the selection in a single inline field. */
export function pasteInline(
  store: EditorStore,
  list: List,
  clip: ExternalClip,
  from: number,
  to: number
): boolean {
  const fragment = read(store, clip);
  if (!fragment) {
    return false;
  }
  const added = intersperse(fragment.blocks.flatMap(words), " ").map((piece) =>
    typeof piece !== "string" && "break" in piece ? " " : piece
  );
  if (added.length === 0) {
    announce(store, fragment, false);
    return false;
  }
  const before = list.node.pieces(list.field);
  const next = joined([...slice(before, 0, from), ...added, ...slice(before, to)]);
  if (!fitsText(next, list.kind.max)) {
    store.say(TOO_LARGE);
    return false;
  }
  const at = from + length(added);
  const target = { node: list.node, field: list.field, at };
  store.change(new Map([[list.node, withValues(list.node.state, { [list.field]: next })]]), {
    from: { ...target, at: from },
    focus: target,
    typed: true
  });
  announce(store, fragment, true);
  return true;
}

type Destination = {
  list: List;
  index: number;
  selected: ReadonlyArray<EditorNode>;
  range?: TextRange;
  after?: EditorNode;
};

/** Paste whole blocks beside a focused block. */
export function pasteBeside(
  store: EditorStore,
  list: List,
  index: number,
  clip: ExternalClip
): boolean {
  if (list.kind.kind === "inline") {
    const at = length(store.items(list).slice(0, index));
    return pasteInline(store, list, clip, at, at);
  }
  return pasteBlocks(store, { list, index, selected: [] }, clip);
}

/** Replace a selection in a writing run, keeping the text on either side. */
export function pasteRun(
  store: EditorStore,
  list: List,
  run: ReadonlyArray<EditorNode>,
  range: TextRange,
  clip: ExternalClip,
  after?: EditorNode
): void {
  const selected = run.slice(range.line, range.endLine + 1);
  const first = selected[0];
  const items = store.items(list);
  const index = first ? items.indexOf(first) : after ? items.indexOf(after) + 1 : 0;
  pasteBlocks(store, { list, index, selected, range, ...(after ? { after } : {}) }, clip);
}

function pasteBlocks(store: EditorStore, destination: Destination, clip: ExternalClip): boolean {
  const fragment = read(store, clip);
  if (!fragment) {
    return false;
  }
  const { list, index, selected, range } = destination;
  const items = store.items(list);
  const room = list.kind.max - items.length + selected.length;
  const takes = (block: EditorNode) =>
    !block.state.sealed && store.refusal(list, block, { replacing: selected.length }) === null;
  const [first] = selected;
  const last = selected.at(-1);
  const left = first && range ? slice(lineOf(first).pieces, 0, range.from) : [];
  const right = last && range ? slice(lineOf(last).pieces, range.to) : [];

  // A single paragraph inside a line is an inline replacement, even in a heading.
  if (first && fragment.blocks.length === 1 && fragment.blocks[0]?.type === "paragraph@1") {
    const added = pieces(fragment.blocks[0].text);
    return replaceInline(store, destination, first, left, added, right, fragment);
  }

  let flattened = false;
  const { rootData } = store;
  const level = depthOf(list.node) + 1;
  const blocks = fragment.blocks.flatMap((raw) => {
    const node = store.loader.block(raw);
    if (takes(node)) {
      return [node];
    }
    flattened = true;
    const narrowed =
      rootData &&
      narrow(
        raw,
        level,
        (type, depth) => depth <= rootData.maxDepth && store.declarations.allowed(rootData, type)
      );
    if (narrowed) {
      const available = store.loader.block(narrowed);
      if (takes(available)) {
        return [available];
      }
    }
    return words(raw)
      .filter((line) => line.length > 0)
      .map((line) => paragraph(store, line));
  });
  if (blocks.length === 0) {
    announce(store, { ...fragment, omitted: fragment.omitted || flattened }, false);
    return false;
  }

  const states = new Map<EditorNode, NodeState>();
  const opening = blocks[0];
  const closing = blocks.at(-1);
  const before =
    first && range
      ? ({ node: first, at: range.from } as const)
      : destination.after
        ? ({ node: destination.after, at: "after" } as const)
        : undefined;
  let focus: FocusTarget | undefined;

  if (first && left.length > 0) {
    if (opening?.state.type === "paragraph@1") {
      editText(states, first, joined([...left, ...lineOf(opening).pieces]));
      blocks[0] = first;
    } else {
      editText(states, first, left);
      blocks.unshift(first);
    }
  }
  if (closing?.state.type === "paragraph@1") {
    const text = lineOf(closing).pieces;
    const end = first && closing === opening && blocks[0] === first ? first : closing;
    const prefix = end === first ? left : [];
    const at = length(prefix) + length(text);
    const target =
      right.length > 0 &&
      last &&
      (last !== first || blocks[0] !== first) &&
      closing.state.type === last.state.type
        ? last
        : end;
    editText(states, target, joined([...prefix, ...text, ...right]));
    blocks[blocks.length - 1] = target;
    focus = { node: target, at };
  } else if (last && right.length > 0) {
    const tail = blocks.includes(last)
      ? new EditorNode("block", { ...last.state, id: undefined })
      : last;
    editText(states, tail, right);
    blocks.push(tail);
    focus = { node: tail, at: 0 };
  }
  if (!focus && closing?.state.type === "heading@1" && right.length === 0) {
    focus = { node: closing, at: "end" };
  }
  const after = items[index + selected.length];
  if (!focus && closing) {
    const canWrite = takes(paragraph(store, [""])) && blocks.length < room;
    focus =
      after instanceof EditorNode && isText(after)
        ? { node: after, at: "start" }
        : { node: closing, at: canWrite ? "after" : "block" };
  }

  if (
    blocks.length > room ||
    blocks.some(
      (block) => (!selected.includes(block) && !takes(block)) || !fitsBlock(block, states)
    )
  ) {
    // If the structure or the number of lines won't fit, try one inline sentence.
    const text = intersperse(fragment.blocks.flatMap(words), " ");
    if (text.length > 0 && first) {
      return replaceInline(store, destination, first, left, text, right, fragment, true);
    }
    if (text.length > 0 && room > 0) {
      const one = paragraph(store, text);
      if (takes(one) && fitsBlock(one, new Map())) {
        return commit(store, destination, [one], new Map(), fragment, true, {
          node: one,
          at: "end"
        });
      }
    }
    store.say(
      fragment.omitted ? `This paste won't fit here. ${OMITTED}` : "This paste won't fit here."
    );
    return false;
  }
  return commit(store, destination, blocks, states, fragment, flattened, focus, before);
}

function fitsBlock(block: EditorNode, states: ReadonlyMap<EditorNode, NodeState>): boolean {
  const { fields, values } = states.get(block) ?? block.state;
  return fields.every(({ name, kind }) => {
    const value = values[name];
    if (!Array.isArray(value)) {
      return true;
    }
    if (kind.kind === "inline") {
      return fitsText(value as ReadonlyArray<Piece>, kind.max);
    }
    // The staged nodes, not the block's current ones, are what the paste will store.
    const staged = value.filter((item): item is EditorNode => item instanceof EditorNode);
    return (
      !("max" in kind) ||
      (value.length <= kind.max &&
        ((kind.kind !== "children" && kind.kind !== "parts") ||
          staged.every((node) => fitsBlock(node, states))))
    );
  });
}

function editText(
  states: Map<EditorNode, NodeState>,
  node: EditorNode,
  text: ReadonlyArray<Piece>
): void {
  states.set(node, withValues(node.state, { text }));
}

function replaceInline(
  store: EditorStore,
  destination: Destination,
  node: EditorNode,
  left: ReadonlyArray<Piece>,
  added: ReadonlyArray<Piece>,
  right: ReadonlyArray<Piece>,
  fragment: Fragment,
  flattened = false
): boolean {
  const states = new Map<EditorNode, NodeState>();
  editText(states, node, joined([...left, ...added, ...right]));
  if (!fitsBlock(node, states)) {
    store.say(TOO_LARGE);
    return false;
  }
  return commit(
    store,
    destination,
    [node],
    states,
    fragment,
    flattened,
    { node, at: length(left) + length(added) },
    { node, at: length(left) }
  );
}

function commit(
  store: EditorStore,
  { list, index, selected }: Destination,
  blocks: ReadonlyArray<EditorNode>,
  states: Map<EditorNode, NodeState>,
  fragment: Fragment,
  flattened: boolean,
  focus?: FocusTarget,
  from?: FocusTarget
): boolean {
  const all = [...store.items(list)];
  all.splice(index, selected.length, ...blocks);
  states.set(list.node, withValues(list.node.state, { [list.field]: all }));
  store.change(states, { ...(focus ? { focus } : {}), ...(from ? { from } : {}) });
  announce(store, fragment, true, flattened);
  return true;
}
