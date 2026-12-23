<script lang="ts">
  import { Button, Select } from "@inflatable-cookie/poodle-svelte";
  import ChildField from "./ChildField.svelte";
  import { getEditor } from "./context";
  import Field from "./Field.svelte";
  import { withValues } from "./nodes.svelte";
  import type { EditorNode, NodeState } from "./nodes.svelte";
  import {
    areaOf,
    insertColumn,
    insertRow,
    Layout,
    merge,
    removeColumn,
    removeRow,
    split
  } from "./table-model";
  import type { Grid as GridOf, Placed } from "./table-model";

  type Grid = GridOf<EditorNode, EditorNode>;

  let { block }: { block: EditorNode } = $props();
  const store = getEditor();

  const span = (cell: EditorNode, field: string): number => {
    const value = cell.state.values[field];
    return typeof value === "number" ? value : 1;
  };
  const rows = $derived(block.nodes("rows"));
  const grid = $derived<Grid>(
    rows.map((row) => ({
      row,
      cells: row.nodes("cells").map((cell) => ({
        cell,
        colspan: span(cell, "colspan"),
        rowspan: span(cell, "rowspan")
      }))
    }))
  );
  const layout = $derived(new Layout(grid));

  let last = $state.raw<EditorNode | null>(null);
  /** The cell the buttons act on: the one with the focus, or the last that had it. */
  const active = $derived((last && layout.of(last)) ?? layout.cells[0]);
  const near = $derived(
    active && {
      right: layout.at(active.top, active.left + active.colspan),
      below: layout.at(active.top + active.rowspan, active.left)
    }
  );
  let table: HTMLTableElement;

  const isHeader = (cell: EditorNode): boolean => cell.state.values.header !== undefined;

  function apply(next: Grid, more = new Map<EditorNode, NodeState>()): void {
    const states = new Map(more);
    const rowsKind = block.field("rows")?.kind;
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
          each.state = withValues(each.state, { ...spans, header: header ? "column" : undefined });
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
    states.set(block, withValues(block.state, { rows: made }));
    store.change(states);
  }

  function enter(cell: EditorNode | null | undefined): void {
    const kind = cell?.field("body")?.kind;
    const [first] = cell ? store.blocksIn(cell) : [];
    if (first) {
      store.focus({ node: first, at: "start" });
    } else if (cell && kind?.kind === "children") {
      store.enterEmpty({ node: cell, field: "body", kind });
    }
  }

  function addRow(at: number): void {
    apply(insertRow(grid, at));
    enter(layout.at(at, active?.left ?? 0)?.cell);
  }

  function addColumn(at: number): void {
    apply(insertColumn(grid, at, isHeader));
    enter(layout.at(active?.top ?? 0, at)?.cell);
  }

  function join(other: Placed<EditorNode> | undefined): void {
    if (!active || !other) {
      return;
    }
    const merged = merge(grid, areaOf(layout, active, other));
    if (!merged.into) {
      return;
    }
    // Nothing is lost: the first cell takes in what the others held.
    const body = [merged.into, ...merged.from].flatMap((cell) => cell.nodes("body"));
    const states = new Map([[merged.into, withValues(merged.into.state, { body })]]);
    for (const cell of merged.from) {
      states.set(cell, withValues(cell.state, { body: undefined }));
    }
    apply(merged.grid, states);
    last = merged.into;
    enter(merged.into);
  }

  function remove(line: "row" | "column"): void {
    if (active) {
      const { top, left } = active;
      apply(line === "row" ? removeRow(grid, top) : removeColumn(grid, left));
      enter(layout.at(Math.min(top, layout.height - 1), Math.min(left, layout.width - 1))?.cell);
    }
  }

  function setHeader(cells: ReadonlyArray<EditorNode>, header: string | undefined): void {
    store.change(new Map(cells.map((cell) => [cell, withValues(cell.state, { header })])));
  }

  const headings = $derived(
    layout.cells.flatMap(({ cell, top }) => (cell && top === 0 ? [cell] : []))
  );

  function follow(event: FocusEvent): void {
    const element = event.target instanceof Element ? event.target.closest("[data-cell]") : null;
    const key = element?.getAttribute("data-cell");
    const found = layout.cells.find(({ cell }) => cell?.key === key)?.cell;
    // Not a cell of a table inside this one.
    if (found && element?.closest("table") === table) {
      last = found;
    }
  }

  function keydown(event: KeyboardEvent): void {
    if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    const element = target?.closest("[data-cell]");
    if (!element || element.closest("table") !== table || target?.closest("[data-nightfire-table-tools]")) {
      return;
    }
    const cells = layout.cells.map(({ cell }) => cell);
    const at = cells.findIndex((cell) => cell?.key === element.getAttribute("data-cell"));
    const next = at + (event.shiftKey ? -1 : 1);
    if (next < 0) {
      return;
    }
    event.preventDefault();
    if (next < cells.length) {
      enter(cells[next]);
    } else {
      addRow(layout.height);
      enter(layout.at(layout.height - 1, 0)?.cell);
    }
  }
</script>

<Field of={block} name="caption" />
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="nf-table" onfocusin={follow}>
  <table bind:this={table} onkeydown={keydown}>
    <tbody>
      {#each rows as row, top (row.key)}
        <tr>
          {#each row.nodes("cells") as cell (cell.key)}
            {@const placed = layout.of(cell)}
            <svelte:element
              this={isHeader(cell) ? "th" : "td"}
              class="nf-table__cell"
              class:nf-table__cell--active={active?.cell === cell}
              colspan={placed?.colspan ?? 1}
              rowspan={placed?.rowspan ?? 1}
              data-cell={cell.key}
              style:text-align={cell.text("align") || undefined}
              style:vertical-align={cell.text("valign") || undefined}
            >
              <ChildField
                of={cell}
                name="body"
                label={`Row ${top + 1}, column ${(placed?.left ?? 0) + 1}`}
              />
            </svelte:element>
          {/each}
        </tr>
      {/each}
    </tbody>
  </table>
</div>
{#if active?.cell}
  {@const cell = active.cell}
  <!-- A button leaves the focus in the cell. A list needs it. -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="nf-table__tools"
    role="group"
    aria-label="Table"
    data-nightfire-table-tools
    onmousedown={(event) => {
      if (event.target instanceof Element && event.target.closest("button")) {
        event.preventDefault();
      }
    }}
  >
    <span>Row {active.top + 1}, column {active.left + 1}</span>
    <Button size="xs" variant="ghost" onClick={() => { addRow(active.top); }}>Row above</Button>
    <Button size="xs" variant="ghost" onClick={() => { addRow(active.top + active.rowspan); }}>
      Row below
    </Button>
    <Button size="xs" variant="ghost" disabled={layout.height < 2}
      onClick={() => { remove("row"); }}>Delete row</Button>
    <Button size="xs" variant="ghost" onClick={() => { addColumn(active.left); }}>
      Column before
    </Button>
    <Button size="xs" variant="ghost" onClick={() => { addColumn(active.left + active.colspan); }}>
      Column after
    </Button>
    <Button size="xs" variant="ghost" disabled={layout.width < 2}
      onClick={() => { remove("column"); }}>Delete column</Button>
    <Button size="xs" variant="ghost" disabled={!near?.right}
      onClick={() => { join(near?.right); }}>Merge right</Button>
    <Button size="xs" variant="ghost" disabled={!near?.below}
      onClick={() => { join(near?.below); }}>Merge down</Button>
    <Button size="xs" variant="ghost" disabled={active.colspan === 1 && active.rowspan === 1}
      onClick={() => { apply(split(grid, cell)); }}>Split</Button>
    <Button size="xs" variant="ghost" pressed={headings.every(isHeader)}
      onClick={() => { setHeader(headings, headings.every(isHeader) ? undefined : "column"); }}>
      Heading row
    </Button>
    <Select
      native
      size="xs"
      ariaLabel="Cell heading"
      value={cell.text("header")}
      options={[
        { value: "", label: "Ordinary cell" },
        { value: "column", label: "Heads its column" },
        { value: "row", label: "Heads its row" }
      ]}
      onValueChange={(header) => { setHeader([cell], header === "" ? undefined : header); }}
    />
    <Field of={cell} name="align" />
    <Field of={cell} name="valign" label="Vertical" />
    <Field of={cell} name="borders" />
  </div>
{/if}

<style>
  .nf-table {
    overflow-x: auto;
  }
  table {
    border-collapse: collapse;
    width: 100%;
  }
  .nf-table__cell {
    border: 1px solid var(--_nf-color-border-subtle);
    font-weight: inherit;
    min-width: 6rem;
    padding: var(--_nf-space-1) var(--_nf-space-2);
    text-align: start;
    vertical-align: top;
  }
  th.nf-table__cell {
    background: var(--_nf-color-surface-secondary);
    font-weight: 600;
  }
  .nf-table__cell--active {
    box-shadow: inset 0 0 0 1px var(--_nf-color-border-strong);
  }
  .nf-table__tools {
    align-items: center;
    display: none;
    flex-wrap: wrap;
    font-size: var(--_nf-font-size-sm);
    gap: var(--_nf-space-1);
  }
  :global([data-nightfire-frame]:focus-within) > :global([data-nightfire-fields]) > .nf-table__tools {
    display: flex;
  }
</style>
