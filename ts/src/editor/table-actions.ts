import { withValues } from "./nodes.svelte";
import type { EditorNode, NodeState } from "./nodes.svelte";
import type { EditorStore } from "./store.svelte";
import { areaOf, Layout, merge } from "./table-model";
import type { Grid as GridOf } from "./table-model";

export type Grid = GridOf<EditorNode, EditorNode>;

function span(cell: EditorNode, field: string): number {
  const value = cell.state.values[field];
  return typeof value === "number" ? value : 1;
}

/** A table block's rows and cells, as the table model takes them. */
export function gridOf(table: EditorNode): Grid {
  return table.nodes("rows").map((row) => ({
    row,
    cells: row.nodes("cells").map((cell) => ({
      cell,
      colspan: span(cell, "colspan"),
      rowspan: span(cell, "rowspan")
    }))
  }));
}

/** Makes a table match a grid, with any other changes to its cells, as one step. */
export function applyGrid(
  store: EditorStore,
  table: EditorNode,
  next: Grid,
  more: ReadonlyMap<EditorNode, NodeState> = new Map()
): void {
  const states = new Map(more);
  const rowsKind = table.field("rows")?.kind;
  const made = next.flatMap(({ row, cells }) => {
    const node = row ?? (rowsKind?.kind === "parts" ? store.createPart(rowsKind, "rows") : null);
    if (!node) {
      return [];
    }
    const kind = node.field("cells")?.kind;
    const held = cells.flatMap(({ cell, colspan, rowspan, header }) => {
      const each = cell ?? (kind?.kind === "parts" ? store.createPart(kind, "cells") : null);
      if (!each) {
        return [];
      }
      const spans = {
        colspan: colspan > 1 ? colspan : undefined,
        rowspan: rowspan > 1 ? rowspan : undefined
      };
      if (!cell) {
        each.state = withValues(each.state, {
          ...spans,
          ...(header ? { header: "column" } : {})
        });
      } else if (span(cell, "colspan") !== colspan || span(cell, "rowspan") !== rowspan) {
        states.set(cell, withValues(states.get(cell) ?? cell.state, spans));
      }
      return [each];
    });
    if (!row) {
      node.state = withValues(node.state, { cells: held });
      node.adopt();
    } else {
      states.set(row, withValues(row.state, { cells: held }));
    }
    return [node];
  });
  states.set(table, withValues(table.state, { rows: made }));
  store.change(states);
}

/** Merges the cells between two, and gives the one that is left. */
export function mergeCells(
  store: EditorStore,
  table: EditorNode,
  one: EditorNode,
  other: EditorNode
): EditorNode | null {
  const grid = gridOf(table);
  const layout = new Layout(grid);
  const [from, to] = [layout.of(one), layout.of(other)];
  const merged = from && to ? merge(grid, areaOf(layout, from, to)) : null;
  if (!merged?.into) {
    return null;
  }
  // Nothing is lost: the first cell takes in what the others held.
  const body = [merged.into, ...merged.from].flatMap((cell) => cell.nodes("body"));
  const states = new Map([[merged.into, withValues(merged.into.state, { body })]]);
  for (const cell of merged.from) {
    states.set(cell, withValues(cell.state, { body: undefined }));
  }
  applyGrid(store, table, merged.grid, states);
  return merged.into;
}
