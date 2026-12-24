<script lang="ts">
  import { Button, Select } from "@inflatable-cookie/poodle-svelte";
  import { onMount } from "svelte";
  import ChildField from "./ChildField.svelte";
  import { getEditor } from "./context";
  import Field from "./Field.svelte";
  import { withValues } from "./nodes.svelte";
  import type { EditorNode } from "./nodes.svelte";
  import {
    insertColumn,
    insertRow,
    Layout,
    removeColumn,
    removeRow,
    split
  } from "./table-model";
  import { applyGrid, gridOf, mergeCells } from "./table-actions";
  import type { Grid } from "./table-actions";
  import type { Placed } from "./table-model";
  import { blocksIn } from "./tree";

  let { block }: { block: EditorNode } = $props();
  const store = getEditor();

  const rows = $derived(block.nodes("rows"));
  const grid = $derived(gridOf(block));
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
  let wrap: HTMLElement;
  let toolsTop = $state(0);
  let toolsLeft = $state(0);
  let toolsWidth = $state(0);

  // The tools float below the table, over what follows it, lifted out of the
  // flow with position: fixed so no ancestor's scroll box can clip them — an
  // enclosing table's .nf-table clips anything hanging below a nested table
  // near its bottom edge. Coordinates follow the wrap on every move that can
  // shift it: scrolling (page or container), resizing, focus entering this
  // block's frame, and size changes of the wrap, its frame or the editor.
  function place(): void {
    if (!wrap || !wrap.querySelector(".nf-table__tools")) {
      return;
    }
    const box = wrap.getBoundingClientRect();
    toolsTop = box.bottom + 8;
    toolsLeft = box.left;
    toolsWidth = box.width;
  }

  function again(): void {
    if (wrap?.closest("[data-nightfire-frame]")?.contains(document.activeElement)) {
      place();
    }
  }

  onMount(() => {
    window.addEventListener("scroll", again, { capture: true, passive: true });
    window.addEventListener("resize", again);
    return () => {
      window.removeEventListener("scroll", again, { capture: true });
      window.removeEventListener("resize", again);
    };
  });

  $effect(() => {
    if (typeof ResizeObserver === "undefined" || !wrap) {
      return;
    }
    const watch = new ResizeObserver(again);
    watch.observe(wrap);
    const frame = wrap.closest("[data-nightfire-frame]");
    if (frame) {
      watch.observe(frame);
    }
    const root = wrap.closest("[data-nightfire-editor]");
    if (root) {
      watch.observe(root);
    }
    return () => {
      watch.disconnect();
    };
  });

  $effect(() => {
    if (store.current === block) {
      place();
    }
  });

  const isHeader = (cell: EditorNode): boolean => cell.state.values.header !== undefined;

  const apply = (next: Grid): void => {
    applyGrid(store, block, next);
  };

  function enter(cell: EditorNode | null | undefined): void {
    const kind = cell?.field("body")?.kind;
    const [first] = cell ? blocksIn(cell) : [];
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

  $effect(() =>
    store.places.registerEntry(block, (at) => {
      const cell = at === "end" ? layout.cells.at(-1)?.cell : layout.cells[0]?.cell;
      const kind = cell?.field("body")?.kind;
      if (!cell || kind?.kind !== "children") {
        return false;
      }
      enter(cell);
      return true;
    })
  );

  function addColumn(at: number): void {
    const base = grid.length === 0 ? insertRow(grid, 0) : grid;
    apply(insertColumn(base, at, isHeader));
    enter(layout.at(active?.top ?? 0, at)?.cell);
  }

  function join(other: Placed<EditorNode> | undefined): void {
    const into = active?.cell && other?.cell && mergeCells(store, block, active.cell, other.cell);
    if (into) {
      last = into;
      enter(into);
    }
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
<div
  class="nf-table-wrap"
  bind:this={wrap}
  onfocusin={(event) => {
    follow(event);
    place();
  }}
>
  <div class="nf-table">
    <table bind:this={table} aria-label={store.label(block)} onkeydown={keydown}>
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
    style:--nf-tools-top={`${toolsTop}px`}
    style:--nf-tools-left={`${toolsLeft}px`}
    style:--nf-tools-width={`${toolsWidth}px`}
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
{:else}
  <div class="nf-table__empty" role="group" aria-label="Table" data-nightfire-table-tools>
    <Button size="xs" variant="secondary" onClick={() => { addColumn(0); }}>Add column</Button>
  </div>
{/if}
</div>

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
  /* Out of flow, so an unfocused table leaves no blank space where the tools
     will be. Fixed, placed below the wrap from measured coordinates, so no
     ancestor's scroll box can clip it. One row that scrolls sideways keeps
     the panel short at any width, where the wrapped tools took several rows
     on a narrow screen. The panel itself takes no clicks, so what follows
     the table can still be clicked between its controls while they show. */
  .nf-table-wrap {
    position: relative;
  }
  .nf-table__tools {
    align-items: center;
    background: var(--_nf-color-surface);
    border: 1px solid var(--_nf-color-border-strong);
    border-radius: var(--_nf-radius-control);
    box-shadow: 0 4px 16px var(--_nf-palette-shadow-color);
    display: flex;
    font-size: var(--_nf-font-size-sm);
    gap: var(--_nf-space-1);
    inset-block-start: var(--nf-tools-top, 0px);
    inset-inline-start: var(--nf-tools-left, 0px);
    overflow-x: auto;
    padding: var(--_nf-space-1) var(--_nf-space-2);
    pointer-events: none;
    position: fixed;
    visibility: hidden;
    width: var(--nf-tools-width, auto);
    z-index: 6;
  }
  .nf-table__tools > * {
    flex: none;
  }
  .nf-table__tools :global(button),
  .nf-table__tools :global(select),
  .nf-table__tools :global(input),
  .nf-table__tools :global(label) {
    pointer-events: auto;
  }
  :global([data-nightfire-frame]:focus-within) > :global([data-nightfire-fields]) > .nf-table-wrap >
    .nf-table__tools {
    visibility: visible;
  }
  /* Only the innermost table holding focus shows its tools. An enclosing
     table's panel would paint over the nested one where they overlap. Focus
     anywhere in the nested frame counts — caption and ID field included,
     not only its cells. */
  :global([data-nightfire-frame]:focus-within)
    > :global([data-nightfire-fields])
    > .nf-table-wrap:has(
      :global([data-nightfire-frame][data-nightfire-block="table"]:focus-within)
    )
    > .nf-table__tools {
    visibility: hidden;
  }
  .nf-table__empty {
    align-items: center;
    display: flex;
    gap: var(--_nf-space-1);
  }
</style>
