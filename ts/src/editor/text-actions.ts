import { spliced } from "./arrays";
import type { Caret } from "./caret";
import { nameOf } from "./declarations";
import { joined, withValues } from "./nodes.svelte";
import type { EditorNode, NodeState, Piece } from "./nodes.svelte";
import type { EditorStore, FocusTarget } from "./store.svelte";
import { isText, length, slice } from "./writing";
import { blockOf, listOf } from "./tree";
import type { List } from "./tree";

/** A list item, seen from the child field inside it. */
type Item = { part: EditorNode; items: List["node"]; field: string; index: number };

function itemOf(store: EditorStore, list: List): Item | null {
  const { node: part } = list;
  const around = part.parent;
  if (part.kind !== "part" || !around || nameOf(around.node.state.type) !== "list") {
    return null;
  }
  const index = around.node.nodes(around.field).indexOf(part);
  return store.isHere(part) ? { part, items: around.node, field: around.field, index } : null;
}

function withItems(node: EditorNode, field: string, items: ReadonlyArray<EditorNode>): NodeState {
  return withValues(node.state, { [field]: items });
}

function paragraph(store: EditorStore, pieces: ReadonlyArray<Piece>): EditorNode {
  const made = store.create(store.declarations.current("paragraph"));
  made.state = withValues(made.state, { text: pieces });
  made.adopt();
  return made;
}

/** Where to go once an empty field may be all there is. */
function enter(store: EditorStore, list: List, target: FocusTarget | null): void {
  if (target) {
    store.focus(target);
  } else {
    store.enterEmpty(list);
  }
}

/**
 * Enter in a list item that holds one paragraph starts the next item, and in an
 * empty last item leaves the list.
 */
function enterInItem(
  store: EditorStore,
  list: List,
  node: EditorNode | null,
  from: number,
  to: number
): boolean {
  const item = itemOf(store, list);
  const held = list.node.nodes(list.field);
  if (!item || held.length > 1) {
    return false;
  }
  const items = item.items.nodes(item.field);
  const pieces = node?.pieces("text") ?? [];
  if (pieces.length === 0 && item.index === items.length - 1) {
    return leaveList(store, item, items);
  }
  const kind = item.items.field(item.field)?.kind;
  if (kind?.kind !== "parts" || items.length >= kind.max) {
    return false;
  }
  const next = store.createPart(kind, item.field);
  const rest = slice(pieces, to);
  const moved = rest.length > 0 ? paragraph(store, rest) : null;
  if (moved) {
    next.state = withItems(next, list.field, [moved]);
    next.adopt();
  }
  const states = new Map([
    [item.items, withItems(item.items, item.field, spliced(items, item.index + 1, 0, next))]
  ]);
  if (node) {
    const kept = slice(pieces, 0, from);
    if (kept.length > 0) {
      states.set(node, withValues(node.state, { text: kept }));
    } else {
      states.set(list.node, withItems(list.node, list.field, []));
    }
  }
  store.change(states, { from: node && { node, at: from } });
  enter(store, { ...list, node: next }, moved && { node: moved, at: 0 });
  return true;
}

function leaveList(store: EditorStore, item: Item, items: ReadonlyArray<EditorNode>): boolean {
  const outer = listOf(item.items);
  const after = paragraph(store, []);
  if (!outer || store.refusal(outer, after) !== null) {
    return false;
  }
  const around = [...store.items(outer)];
  const at = around.indexOf(item.items);
  const states = new Map<EditorNode, NodeState>();
  if (items.length === 1) {
    around.splice(at, 1, after);
  } else {
    around.splice(at + 1, 0, after);
    states.set(item.items, withItems(item.items, item.field, items.slice(0, -1)));
  }
  states.set(outer.node, withValues(outer.node.state, { [outer.field]: around }));
  store.change(states, { focus: { node: after, at: 0 } });
  return true;
}

/** Splits a paragraph that is edited on its own. */
export function splitParagraph(store: EditorStore, text: List, from: number, to: number): boolean {
  const { node } = text;
  const list = isText(node) ? listOf(node) : null;
  if (!list || list.kind.kind !== "children") {
    return false;
  }
  if (enterInItem(store, list, node, from, to)) {
    return true;
  }
  const rest = paragraph(store, slice(node.pieces("text"), to));
  if (store.refusal(list, rest) !== null) {
    return false;
  }
  const items = [...store.items(list)];
  items.splice(items.indexOf(node) + 1, 0, rest);
  store.change(
    new Map([
      [node, withValues(node.state, { text: slice(node.pieces("text"), 0, from) })],
      [list.node, withValues(list.node.state, { [list.field]: items })]
    ]),
    { from: { node, at: from }, focus: { node: rest, at: 0 } }
  );
  return true;
}

/**
 * Backspace at the start of a text block, or in an empty field. Joins the text above,
 * a list item to the one before it, or leaves the list from its first item.
 */
export function joinBefore(store: EditorStore, list: List, node: EditorNode | null): boolean {
  const held = list.node.nodes(list.field);
  const index = node ? held.indexOf(node) : 0;
  const above = held[index - 1];
  if (node && above) {
    const rest = spliced(held, index, 1);
    const pieces = node.pieces("text");
    if (isText(above)) {
      join(store, new Map([[list.node, withItems(list.node, list.field, rest)]]), above, node);
    } else if (pieces.length === 0) {
      store.change(new Map([[list.node, withItems(list.node, list.field, rest)]]), {
        from: { node, at: 0 },
        focus: { node: above, at: "block" }
      });
    } else {
      store.focusBlock(above);
    }
    return true;
  }
  const item = itemOf(store, list);
  if (!item) {
    return false;
  }
  const items = item.items.nodes(item.field);
  const rest = spliced(items, item.index, 1);
  const previous = items[item.index - 1];
  if (previous) {
    const before = previous.nodes(list.field);
    const last = before.at(-1);
    const states = new Map([[item.items, withItems(item.items, item.field, rest)]]);
    if (last && node && isText(last)) {
      states.set(
        previous,
        withItems(previous, list.field, [...before, ...held.filter((block) => block !== node)])
      );
      join(store, states, last, node);
      return true;
    }
    states.set(previous, withItems(previous, list.field, [...before, ...held]));
    store.change(states, { from: node && { node, at: 0 } });
    enter(
      store,
      { ...list, node: previous },
      node ? { node, at: 0 } : last ? { node: last, at: "end" } : null
    );
    return true;
  }
  return leaveFirst(store, list, item, rest, held);
}

function leaveFirst(
  store: EditorStore,
  list: List,
  item: Item,
  rest: ReadonlyArray<EditorNode>,
  held: ReadonlyArray<EditorNode>
): boolean {
  const outer = listOf(item.items);
  const blocks = held.length > 0 ? held : [paragraph(store, [])];
  const [first] = blocks;
  if (!outer || !first || blocks.some((block) => store.refusal(outer, block) !== null)) {
    return false;
  }
  const around = [...store.items(outer)];
  around.splice(around.indexOf(item.items), rest.length === 0 ? 1 : 0, ...blocks);
  const states = new Map([
    [outer.node, withValues(outer.node.state, { [outer.field]: around })],
    [list.node, withItems(list.node, list.field, [])]
  ]);
  if (rest.length > 0) {
    states.set(item.items, withItems(item.items, item.field, rest));
  }
  store.change(states, { focus: { node: first, at: 0 } });
  return true;
}

function join(
  store: EditorStore,
  states: Map<EditorNode, NodeState>,
  above: EditorNode,
  node: EditorNode
): void {
  const before = above.pieces("text");
  states.set(above, withValues(above.state, { text: joined([...before, ...node.pieces("text")]) }));
  store.change(states, {
    from: { node, at: 0 },
    focus: { node: above, at: length(before) }
  });
}

export type Key = Pick<KeyboardEvent, "key" | "altKey" | "ctrlKey" | "metaKey" | "shiftKey">;

const MEANT: Readonly<Record<string, { key: string; shiftKey: boolean }>> = {
  insertParagraph: { key: "Enter", shiftKey: false },
  insertLineBreak: { key: "Enter", shiftKey: true },
  deleteContentBackward: { key: "Backspace", shiftKey: false }
};

/**
 * The key behind an edit the browser is about to make. An on-screen keyboard sends its
 * keys without names, so only the edit says which one it was.
 */
export function keyBehind(event: InputEvent): Key | null {
  if (event.isComposing) {
    return null;
  }
  const meant = MEANT[event.inputType];
  const key =
    meant ??
    (event.inputType === "insertText" && event.data === "/"
      ? { key: "/", shiftKey: false }
      : undefined);
  return key
    ? { key: key.key, altKey: false, ctrlKey: false, metaKey: false, shiftKey: key.shiftKey }
    : null;
}

/**
 * The keys a writing surface adds to ordinary typing. `node` is the paragraph with the
 * caret, or null in an empty field.
 */
export function textKey(
  store: EditorStore,
  list: List,
  node: EditorNode | null,
  caret: Caret,
  /** How many lines the surface has. */
  lines: number,
  event: Key
): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey) {
    return false;
  }
  const size = node ? length(node.pieces("text")) : 0;
  const blocks = list.node.nodes(list.field);
  const collapsed = caret.from === caret.to;
  if (event.key === "Enter" && !event.shiftKey) {
    return enterInItem(store, list, node, caret.from, caret.to);
  }
  if (event.key === "Backspace" && collapsed && caret.from === 0) {
    const above = node && blocks[blocks.indexOf(node) - 1];
    // Inside one surface, the surface joins its own lines.
    return above && isText(above) && caret.line > 0 ? false : joinBefore(store, list, node);
  }
  if (event.shiftKey || !collapsed) {
    return false;
  }
  if (event.key === "ArrowUp" && caret.line === 0 && caret.from === 0) {
    return leaveText(store, node ?? blockOf(list.node), -1);
  }
  if (event.key === "ArrowDown" && caret.line === lines - 1 && caret.from === size) {
    return leaveText(store, node ?? blockOf(list.node), 1);
  }
  return false;
}

function leaveText(store: EditorStore, node: EditorNode | null, by: -1 | 1): boolean {
  const next = node && store.beside(node, by);
  if (!next) {
    return false;
  }
  store.focus({ node: next, at: isText(next) ? (by < 0 ? "end" : "start") : "block" });
  return true;
}
