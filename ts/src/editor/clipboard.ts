import { isObject, nameOf } from "./declarations";
import type { FieldData } from "./declarations";
import { newId } from "./blank";
import { EditorNode, toJson, withValues } from "./nodes.svelte";
import type { FieldValue, NodeState, Piece } from "./nodes.svelte";
import type { EditorStore } from "./store.svelte";
import { plainWords } from "./writing";
import { blocksIn } from "./tree";

/** Whole blocks, beside the plain words other apps take. */
export const BLOCKS_TYPE = "application/x-nightfire-blocks+json";

export type Clip = { blocks: string; words: string };

export function clipOf(node: EditorNode): Clip {
  return { blocks: JSON.stringify([toJson(node)]), words: words(node).join("\n") };
}

function words(node: EditorNode): Array<string> {
  return node.state.fields.flatMap(({ name, kind }) => {
    if (kind.kind === "inline") {
      return [plainWords(node.pieces(name))];
    }
    if (["plain", "code", "tex", "markdown"].includes(kind.kind)) {
      return node.text(name) === "" ? [] : [node.text(name)];
    }
    return node.nodes(name).flatMap(words);
  });
}

/** The blocks on a clipboard. Plain words become a paragraph for each line. */
export function blocksFrom(store: EditorStore, clip: Partial<Clip>): Array<EditorNode> {
  if (clip.blocks) {
    let written: unknown;
    try {
      written = JSON.parse(clip.blocks);
    } catch {
      return [];
    }
    const blocks = Array.isArray(written) ? written : [];
    return blocks.filter(isObject).map((block) => store.loader.block(block));
  }
  return (clip.words ?? "")
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "")
    .map((line) =>
      store.loader.block({ type: store.declarations.current("paragraph"), text: line })
    );
}

/**
 * Gives copied blocks IDs of their own where theirs are taken, and points
 * references and links inside the copy at the new ones.
 */
export function renameIds(blocks: ReadonlyArray<EditorNode>, taken: Set<string>): void {
  const renamed = new Map<string, string>();
  const name = (node: EditorNode): void => {
    const { id } = node.state;
    if (id !== undefined) {
      if (taken.has(id)) {
        const fresh = newId(id.replace(/-\d+$/, ""), taken);
        renamed.set(id, fresh);
        node.state = { ...node.state, id: fresh };
      } else {
        taken.add(id);
      }
    }
    inside(node).forEach(name);
  };
  const point = (node: EditorNode): void => {
    node.state = pointed(node.state, renamed);
    inside(node).forEach(point);
  };
  blocks.forEach(name);
  if (renamed.size > 0) {
    blocks.forEach(point);
  }
}

function inside(node: EditorNode): Array<EditorNode> {
  return node.state.fields.flatMap(({ name }) => node.nodes(name));
}

function pointed(state: NodeState, renamed: ReadonlyMap<string, string>): NodeState {
  const changes: Record<string, FieldValue> = {};
  for (const { name, kind } of state.fields) {
    const value = state.values[name];
    if (kind.kind === "reference" && typeof value === "string") {
      changes[name] = renamed.get(value) ?? value;
    } else if (kind.kind === "link" && typeof value === "string") {
      changes[name] = address(value, renamed);
    } else if (kind.kind === "inline" && Array.isArray(value)) {
      changes[name] = (value as ReadonlyArray<Piece>).map((piece) =>
        typeof piece !== "string" && !(piece instanceof EditorNode) && "link" in piece
          ? { ...piece, link: address(piece.link, renamed) }
          : piece
      );
    }
  }
  return withValues(state, changes);
}

function address(link: string, renamed: ReadonlyMap<string, string>): string {
  const id = link.startsWith("#") ? renamed.get(link.slice(1)) : undefined;
  return id === undefined ? link : `#${id}`;
}

export type Target = { id: string; label: string };

/** What a reference field can name. */
export function targets(store: EditorStore, field: FieldData): Array<Target> {
  if (field.kind.kind !== "reference" || !store.root) {
    return [];
  }
  const { target } = field.kind;
  const found: Array<Target> = [];
  const add = (node: EditorNode): void => {
    if (node.state.id !== undefined) {
      const text = words(node).join(" ").trim().slice(0, 40);
      found.push({ id: node.state.id, label: text ? `${text} (${node.state.id})` : node.state.id });
    }
  };
  const visit = (block: EditorNode): void => {
    const name = nameOf(block.state.type);
    if ("block" in target) {
      if (target.block === name) {
        add(block);
      }
    } else if (target.part.owner === name) {
      partsAt(block, target.part.path.split(".")).forEach(add);
    }
    blocksIn(block).forEach(visit);
  };
  blocksIn(store.root).forEach(visit);
  return found;
}

function partsAt(node: EditorNode, [first, ...rest]: ReadonlyArray<string>): Array<EditorNode> {
  return first === undefined ? [node] : node.nodes(first).flatMap((part) => partsAt(part, rest));
}
