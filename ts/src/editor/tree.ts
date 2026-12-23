// Questions about where nodes are. Nothing here changes one.
import { isObject } from "./declarations";
import type { KindOf } from "./declarations";
import { EditorNode } from "./nodes.svelte";
import type { Place } from "./nodes.svelte";

/** A child field or sentence, and the block or part that holds it. */
export type List = Place & { kind: KindOf<"children"> | KindOf<"inline"> };

/** Whether a node is still in the document under `root`. */
export function isUnder(root: EditorNode | null, node: EditorNode): boolean {
  let at = node;
  while (at.parent) {
    const { node: parent, field } = at.parent;
    if (placeIn(parent, field, at) === undefined) {
      return false;
    }
    at = parent;
  }
  return at === root;
}

/** The nearest block that holds this node, or the node itself if it is one. */
export function blockOf(node: EditorNode): EditorNode | null {
  let at: EditorNode | null = node;
  while (at && at.kind !== "block") {
    at = at.parent?.node ?? null;
  }
  return at;
}

export function parentBlock(node: EditorNode): EditorNode | null {
  return node.parent ? blockOf(node.parent.node) : null;
}

/** The child field or sentence a block sits in. */
export function listOf(node: EditorNode): List | null {
  if (!node.parent) {
    return null;
  }
  const kind = node.parent.node.field(node.parent.field)?.kind;
  return kind?.kind === "children" || kind?.kind === "inline" ? { ...node.parent, kind } : null;
}

/** Every block directly inside a node, through its parts, in order. */
export function blocksIn(node: EditorNode): Array<EditorNode> {
  return node.state.fields.flatMap(({ name }) =>
    node.nodes(name).flatMap((inner) => (inner.kind === "block" ? [inner] : blocksIn(inner)))
  );
}

/** Every block at any depth inside a node, as the page reads. */
export function everyBlock(node: EditorNode): Array<EditorNode> {
  return blocksIn(node).flatMap((block) => [block, ...everyBlock(block)]);
}

/** The child fields of one block, through its parts, in order. */
export function listsIn(node: EditorNode): Array<List> {
  return node.state.fields.flatMap(({ name, kind }) => {
    if (kind.kind === "children") {
      return [{ node, field: name, kind }];
    }
    return kind.kind === "parts" || kind.kind === "variants"
      ? node.nodes(name).flatMap(listsIn)
      : [];
  });
}

/** How many blocks deep a node is. A block at the top is 1. */
export function depthOf(node: EditorNode): number {
  let depth = 0;
  for (let at = blockOf(node); at; at = parentBlock(at)) {
    depth += 1;
  }
  return depth;
}

/** How many levels a block and what it holds take up. */
export function heightOf(node: EditorNode): number {
  const inner = node.state.sealed
    ? sealedHeight(node.state.sealed)
    : Math.max(0, ...blocksIn(node).map(heightOf));
  return inner + 1;
}

type Places = { of: ReadonlyMap<EditorNode, number>; count: number };

// A field's value is replaced and never changed, so its places are worked out once.
const known = new WeakMap<object, Places>();

function placesIn(node: EditorNode, field: string): Places {
  const value = node.state.values[field];
  const found = typeof value === "object" ? known.get(value) : undefined;
  if (found) {
    return found;
  }
  const nodes = node.nodes(field);
  const places = { of: new Map(nodes.map((each, at) => [each, at])), count: nodes.length };
  if (typeof value === "object") {
    known.set(value, places);
  }
  return places;
}

function placeIn(node: EditorNode, field: string, inner: EditorNode): number | undefined {
  return placesIn(node, field).of.get(inner);
}

/** Which one a node is of those in its field, counted from 1. */
export function countOf(node: EditorNode): { at: number; of: number } {
  if (!node.parent) {
    return { at: 1, of: 1 };
  }
  const { of, count } = placesIn(node.parent.node, node.parent.field);
  return { at: (of.get(node) ?? -1) + 1, of: count };
}

/** The node some steps lead to, or the nearest one that holds it. */
export function nodeAt(root: EditorNode, steps: ReadonlyArray<string>): EditorNode {
  let node = root;
  for (let index = 0; index < steps.length; index += 1) {
    const value = node.state.values[steps[index] ?? ""];
    if (value instanceof EditorNode) {
      node = value;
      continue;
    }
    const item: unknown = Array.isArray(value) ? value[Number(steps[index + 1])] : undefined;
    if (!(item instanceof EditorNode)) {
      // A short part is a string, so a cause about its words stops here.
      break;
    }
    node = item;
    index += 1;
  }
  return node;
}

/** Every ID in use, including those inside blocks kept as they are. */
export function idsIn(root: EditorNode | null): Set<string> {
  const found = new Set<string>();
  const visit = (node: EditorNode): void => {
    if (node.state.sealed) {
      sealedIds(node.state.sealed, found);
      return;
    }
    if (node.state.id !== undefined) {
      found.add(node.state.id);
    }
    for (const { name } of node.state.fields) {
      node.nodes(name).forEach(visit);
    }
  };
  if (root) {
    visit(root);
  }
  return found;
}

function sealedHeight(json: unknown): number {
  const inner = Array.isArray(json) ? json : isObject(json) ? Object.values(json) : [];
  return Math.max(
    0,
    ...inner.map((item) => sealedHeight(item) + (isObject(item) && "type" in item ? 1 : 0))
  );
}

function sealedIds(json: unknown, found: Set<string>): void {
  if (Array.isArray(json)) {
    json.forEach((item) => {
      sealedIds(item, found);
    });
  } else if (isObject(json)) {
    if (typeof json.id === "string") {
      found.add(json.id);
    }
    Object.values(json).forEach((item) => {
      sealedIds(item, found);
    });
  }
}
