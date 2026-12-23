import { spliced } from "./arrays";
import { withValues } from "./nodes.svelte";
import type { EditorNode } from "./nodes.svelte";
import type { EditorStore } from "./store.svelte";
import { blockOf } from "./tree";

/** Parts belong to their block, so these are changes to the block that has them. */
export function movePart(store: EditorStore, part: EditorNode, by: -1 | 1): void {
  const { parent } = part;
  if (!parent) {
    return;
  }
  const parts = parent.node.nodes(parent.field);
  const from = parts.indexOf(part);
  const to = from + by;
  if (to < 0 || to >= parts.length) {
    return;
  }
  store.set(parent.node, parent.field, spliced(spliced(parts, from, 1), to, 0, part));
  store.say(`Moved to ${to + 1} of ${parts.length}`);
}

export function removePart(store: EditorStore, part: EditorNode): void {
  const { parent } = part;
  if (parent) {
    const parts = parent.node.nodes(parent.field);
    store.set(parent.node, parent.field, spliced(parts, parts.indexOf(part), 1));
    store.focusBlock(blockOf(parent.node));
    store.say("Deleted");
  }
}

export function addPart(
  store: EditorStore,
  owner: EditorNode,
  field: string,
  index = owner.nodes(field).length
): EditorNode | null {
  const kind = owner.field(field)?.kind;
  if (kind?.kind !== "parts" || owner.nodes(field).length >= kind.max) {
    return null;
  }
  const part = store.createPart(kind, field);
  const parts = spliced(owner.nodes(field), index, 0, part);
  store.change(new Map([[owner, withValues(owner.state, { [field]: parts })]]));
  return part;
}
