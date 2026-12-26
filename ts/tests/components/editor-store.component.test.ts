import { describe, expect, it } from "bun:test";
import type { Clip } from "../../src/editor/clipboard";
import { Opaque } from "../../src/editor";
import { joined } from "../../src/editor/nodes.svelte";
import type { EditorNode } from "../../src/editor/nodes.svelte";
import { addPart, movePart, removePart } from "../../src/editor/parts";
import { EditorStore } from "../../src/editor/store.svelte";
import { gridOf, mergeCells } from "../../src/editor/table-actions";
import { Layout } from "../../src/editor/table-model";
import { joinBefore, splitParagraph } from "../../src/editor/text-actions";
import { depthOf, everyBlock, listOf } from "../../src/editor/tree";
import type { List } from "../../src/editor/tree";
import { isText, length, slice } from "../../src/editor/writing";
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

function anyPart(among: EditorNode, next: (below: number) => number) {
  const fields = among.state.fields.filter(({ kind }) => kind.kind === "parts");
  const field = fields[next(Math.max(1, fields.length))];
  const parts = field ? among.nodes(field.name) : [];
  return field && { field: field.name, part: parts[next(Math.max(1, parts.length))] };
}

/** One change someone could make in a block's own fields, or null where it has none. */
function edit(
  store: EditorStore,
  block: EditorNode,
  next: (below: number) => number
): string | null {
  const name = block.state.type.split("@")[0];
  const by = next(2) === 0 ? -1 : 1;
  switch (next(6)) {
    case 0:
    case 1:
      if (isText(block)) {
        const pieces = block.pieces("text");
        const at = next(length(pieces) + 1);
        const typed = [...slice(pieces, 0, at), "xyz"[next(3)] ?? "", ...slice(pieces, at)];
        store.set(block, "text", joined(typed), { merge: true });
        return "type";
      }
      return null;
    case 2: {
      const list = listOf(block);
      if (!isText(block) || !list) {
        return null;
      }
      if (next(2) === 0) {
        return joinBefore(store, list, block) ? "join" : null;
      }
      const text = { node: block, field: "text", kind: block.field("text")?.kind };
      return splitParagraph(store, text as List, next(3), 3) ? "split" : null;
    }
    case 3:
      if (block.state.sealed) {
        return null;
      }
      if (block.state.id === undefined) {
        store.giveId(block);
      } else {
        store.setId(block, next(3) === 0 ? undefined : `${block.state.id}x`);
      }
      return "id";
    case 4: {
      const found = anyPart(block, next);
      if (!found) {
        return null;
      }
      const { part } = found;
      if (!part || next(3) === 0) {
        return addPart(store, block, found.field) ? "part" : null;
      }
      if (next(2) === 0) {
        movePart(store, part, by);
      } else {
        removePart(store, part);
      }
      return "part";
    }
    default: {
      if (name !== "table") {
        return null;
      }
      const { cells } = new Layout(gridOf(block));
      const [one, other] = [cells[next(cells.length)]?.cell, cells[next(cells.length)]?.cell];
      return one && other && one !== other && mergeCells(store, block, one, other) ? "merge" : null;
    }
  }
}

describe("any run of changes", () => {
  const seeds = Array.from({ length: 12 }, (_, at) => at + 1);
  const done = new Map<number, ReadonlySet<string>>();

  /** Makes a hundred changes, and tells which kinds. Each seed is run once. */
  function run(seed: number): ReadonlySet<string> {
    const before = done.get(seed);
    if (before) {
      return before;
    }
    const made = new Set<string>();
    const next = seeded(seed * 7919);
    const store = new EditorStore({ catalogue });
    store.open(START);
    const first = JSON.stringify(store.content());
    expect(holograms(first)).toHaveLength(1);
    // Every step on the way, by how much history it has.
    const states = [first];
    let clip: Clip | null = null;
    for (let turn = 0; turn < 100; turn += 1) {
      const blocks = store.root ? everyBlock(store.root) : [];
      const block = blocks[next(Math.max(1, blocks.length))];
      if (!block) {
        break;
      }
      const by = next(2) === 0 ? -1 : 1;
      const list = listOf(block);
      switch (next(14)) {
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
        case 6:
          if (clip) {
            store.paste(clip, block);
          } else if (list) {
            const types = store.choices(list);
            const type = types[next(Math.max(1, types.length))];
            if (type) {
              store.insert(list, 0, [store.create(type)]);
            }
          }
          break;
        case 7:
          // Back a little and on again, in the middle of everything else.
          if (store.undo()) {
            store.redo();
          }
          break;
        default:
          made.add(edit(store, block, next) ?? "nothing");
      }
      // Whatever happened, each block is where its parent says, and it opens as it is.
      for (const each of store.root ? everyBlock(store.root) : []) {
        expect(store.isHere(each)).toBe(true);
        expect(depthOf(each)).toBeLessThanOrEqual(32);
      }
      const now = JSON.stringify(store.content());
      const again = new EditorStore({ catalogue });
      again.open(JSON.parse(now));
      expect(JSON.stringify(again.content())).toBe(now);
      again.close();
      states.push(now);
    }
    const last = JSON.stringify(store.content());
    const back: Array<string> = [last];
    while (store.undo()) {
      back.push(JSON.stringify(store.content()));
    }
    expect(back.at(-1)).toBe(first);
    // Undo stops only at states that were really there.
    expect(back.filter((state) => !states.includes(state))).toEqual([]);
    const forward = [first];
    while (store.redo()) {
      forward.push(JSON.stringify(store.content()));
    }
    expect(forward).toEqual([...back].reverse());
    expect(forward.at(-1)).toBe(last);
    store.close();
    done.set(seed, made);
    return made;
  }

  it.each(seeds)("undoes and redoes exactly (seed %d)", (seed) => {
    run(seed);
  });

  it("makes every kind of change", () => {
    const made = new Set(seeds.flatMap((seed) => [...run(seed)]));
    expect([...made].sort()).toEqual(["id", "join", "merge", "nothing", "part", "split", "type"]);
  });
});

describe("opaque fields", () => {
  it("reads and writes raw JSON through typed helpers", () => {
    const sheet = { type: "demo.sheet@1", workbook: { sheets: [{ name: "Tides" }] } };
    const store = new EditorStore({ catalogue });
    store.open(lesson(sheet));
    const block = store.root ? everyBlock(store.root)[0] : undefined;
    if (!block) {
      throw new Error("the sheet block is missing");
    }
    expect(block.state.values.workbook).toBeInstanceOf(Opaque);
    expect(block.opaque("workbook")).toEqual({ sheets: [{ name: "Tides" }] });
    expect(block.opaque("body")).toBeUndefined();

    store.setOpaque(block, "workbook", { sheets: [{ name: "Waves" }] }, { merge: true });
    expect(block.opaque("workbook")).toEqual({ sheets: [{ name: "Waves" }] });
    expect(store.content()).toEqual({
      schema: "demo.lesson@1",
      body: [{ type: "demo.sheet@1", workbook: { sheets: [{ name: "Waves" }] } }]
    });
    expect(store.check()).toBe(true);

    store.setOpaque(block, "workbook", undefined);
    expect(block.opaque("workbook")).toBeUndefined();
    expect(store.content()).toEqual({
      schema: "demo.lesson@1",
      body: [{ type: "demo.sheet@1" }]
    });
    expect(store.check()).toBe(false);
    store.close();
  });
});
