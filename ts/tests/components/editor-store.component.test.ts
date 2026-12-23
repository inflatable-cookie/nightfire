import { describe, expect, it } from "bun:test";
import type { Clip } from "../../src/editor/clipboard";
import type { EditorNode } from "../../src/editor/nodes.svelte";
import { EditorStore } from "../../src/editor/store.svelte";
import { catalogue, lesson } from "../editor";

const START = lesson(
  "One",
  { type: "quote@1", body: ["Two", { type: "list@1", items: ["Three", { body: ["Four"] }] }] },
  { type: "demo.hologram@4", id: "holo", beam: [1, { type: "x@1" }] },
  { type: "table@1", rows: [{ cells: ["A", "B"] }, { cells: ["C", { body: ["D", "E"] }] }] },
  {
    type: "demo.tip@2",
    tone: "note",
    body: [{ type: "heading@1", id: "top", level: 2, text: "Top" }]
  }
);

/** Each copy of the unknown block that is still exactly what was stored. */
function holograms(json: string): RegExpMatchArray | null {
  return json.match(/\{"beam":\[1,\{"type":"x@1"\}\],"id":"holo","type":"demo\.hologram@4"\}/g);
}

/** The same numbers every run. */
function seeded(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state * 48_271) % 2_147_483_647;
    return state % below;
  };
}

function everyBlock(store: EditorStore, node: EditorNode): Array<EditorNode> {
  return store.blocksIn(node).flatMap((block) => [block, ...everyBlock(store, block)]);
}

describe("any run of changes", () => {
  it.each([1, 2, 3, 4, 5, 6])("undoes and redoes exactly (seed %d)", (seed) => {
    const next = seeded(seed * 7919);
    const store = new EditorStore({ catalogue });
    store.open(START);
    const first = JSON.stringify(store.content());
    expect(holograms(first)).toHaveLength(1);
    let clip: Clip | null = null;
    for (let turn = 0; turn < 80; turn += 1) {
      const { root } = store;
      const blocks = root ? everyBlock(store, root) : [];
      const block = blocks[next(Math.max(1, blocks.length))];
      if (!block) {
        break;
      }
      const by = next(2) === 0 ? -1 : 1;
      const list = store.listOf(block);
      switch (next(7)) {
        case 0:
          store.move(block, by);
          break;
        case 1:
        case 2:
          store.step(block, by);
          break;
        case 3:
          store.duplicate(block);
          break;
        case 4:
          store.remove(block);
          break;
        case 5:
          clip = store.copy(block);
          break;
        default:
          if (clip) {
            store.paste(clip, block);
          } else if (list) {
            const types = store.choices(list);
            const type = types[next(Math.max(1, types.length))];
            if (type) {
              store.insert(list, 0, [store.create(type)]);
            }
          }
      }
      // Whatever happened, each block is where its parent says, and it opens as it is.
      for (const each of store.root ? everyBlock(store, store.root) : []) {
        expect(store.isHere(each)).toBe(true);
        expect(store.depth(each)).toBeLessThanOrEqual(32);
      }
      const now = JSON.stringify(store.content());
      const again = new EditorStore({ catalogue });
      again.open(JSON.parse(now));
      expect(JSON.stringify(again.content())).toBe(now);
      again.close();
    }
    const last = JSON.stringify(store.content());
    while (store.undo()) {
      // Back to the start.
    }
    expect(JSON.stringify(store.content())).toBe(first);
    while (store.redo()) {
      // And forward again.
    }
    expect(JSON.stringify(store.content())).toBe(last);
    store.close();
  });
});
