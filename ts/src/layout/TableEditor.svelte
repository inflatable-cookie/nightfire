<script lang="ts">
  import "../styles.css";
  import { createStableId } from "../dom";
  import { tick } from "svelte";
  import { Button, Select, TextInput } from "@inflatable-cookie/poodle-svelte";
  import { renderSafeMarkdownPreview } from "../markup/markdown-preview";

  import { emptyCell, entryAt, entriesForSelection, isHeaderRow, layoutRows, lineHasContent, mergeCells, mergeHasDiscardedContent, normalizedRows as normalize, insertRow as insertModelRow, insertColumn as insertModelColumn, removeLine, splitCell as splitModelCell, toggleHeaderRow as toggleModelHeaderRow } from './table-model';
import type { Edge, GridEntry, TableCell, TableRow } from './table-model';

  type TableBlock = Record<string, unknown> & {
    type?: string;
    version?: string;
    data?: Record<string, unknown> & { caption?: string | null; rows?: Array<TableRow> };
  };

  interface Props {
    block: TableBlock;
    onChange?: (block: TableBlock) => void;
  }

  let { block, onChange = () => {} }: Props = $props();
  const inputId = createStableId("nightfire-table");

  let focusRow = $state(0);
  let focusColumn = $state(0);
  let anchorRow = $state(0);
  let anchorColumn = $state(0);
  let editing = $state(false);
  let rootElement = $state<HTMLElement | null>(null);
  let confirmation = $state<
    { kind: "row" | "column"; index: number } | { kind: "merge" } | null
  >(null);

  const horizontalOptions = [
    { value: "", label: "Default" },
    { value: "left", label: "Left" },
    { value: "center", label: "Centre" },
    { value: "right", label: "Right" },
    { value: "justify", label: "Justify" },
  ];
  const verticalOptions = [
    { value: "", label: "Default" },
    { value: "top", label: "Top" },
    { value: "middle", label: "Middle" },
    { value: "bottom", label: "Bottom" },
    { value: "baseline", label: "Baseline" },
  ];

  function startingRows(): Array<TableRow> {
    return [
      { cells: [emptyCell(true), emptyCell(true)] },
      { cells: [emptyCell(), emptyCell()] },
    ];
  }

  function sourceRows(): Array<TableRow> {
    return Array.isArray(block?.data?.rows) && block.data.rows.length > 0
      ? block.data.rows
      : startingRows();
  }

  const rows = $derived(sourceRows());
  const layout = $derived(layoutRows(rows));
  const columnCount = $derived(layout.width);
  const requestedRow = $derived(Math.max(0, Math.min(focusRow, rows.length - 1)));
  const requestedColumn = $derived(Math.max(0, Math.min(focusColumn, columnCount - 1)));
  const focusedEntry = $derived(entryAt(layout, requestedRow, requestedColumn));
  const activeRow = $derived(focusedEntry?.row ?? requestedRow);
  const activeColumn = $derived(focusedEntry?.column ?? requestedColumn);
  const clampedAnchorRow = $derived(Math.max(0, Math.min(anchorRow, rows.length - 1)));
  const clampedAnchorColumn = $derived(Math.max(0, Math.min(anchorColumn, columnCount - 1)));
  const focusedCell = $derived(focusedEntry?.cell ?? emptyCell());
  const selection = $derived(selectionBounds());
  const mergeEntries = $derived(entriesForSelection(layout, selection));
  const canMerge = $derived(mergeEntries !== null && mergeEntries.length > 1);
  const canSplit = $derived(
    focusedEntry !== undefined && (focusedEntry.colspan > 1 || focusedEntry.rowspan > 1),
  );

  function normalizedRows(): Array<TableRow> {
    return normalize(rows);
  }

  function emit(
    nextRows: Array<TableRow>,
    nextData: Record<string, unknown> = { ...(block?.data ?? {}) },
  ): void {
    confirmation = null;
    confirmationOpener = null;
    onChange({
      ...block,
      type: block?.type ?? "table",
      version: block?.version ?? "initial",
      data: {
        ...nextData,
        rows: nextRows,
      },
    });
  }

  function updateCell(
    rowIndex: number,
    columnIndex: number,
    update: (cell: TableCell) => TableCell,
  ): void {
    const nextRows = normalizedRows();
    const entry = entryAt(layoutRows(nextRows), rowIndex, columnIndex);
    if (!entry) {return;}
    const row = nextRows[entry.row];
    if (!row || !Array.isArray(row.cells)) {return;}
    row.cells[entry.cellIndex] = update({ ...row.cells[entry.cellIndex] });
    emit(nextRows);
  }

  function selectionBounds(): {
    top: number;
    right: number;
    bottom: number;
    left: number;
  } {
    const anchor = entryAt(layout, clampedAnchorRow, clampedAnchorColumn);
    const focus = focusedEntry;
    const anchorBottom = anchor ? anchor.row + anchor.rowspan - 1 : clampedAnchorRow;
    const anchorRight = anchor ? anchor.column + anchor.colspan - 1 : clampedAnchorColumn;
    const focusBottom = focus ? focus.row + focus.rowspan - 1 : activeRow;
    const focusRight = focus ? focus.column + focus.colspan - 1 : activeColumn;
    return {
      top: Math.min(anchor?.row ?? clampedAnchorRow, focus?.row ?? activeRow),
      right: Math.max(anchorRight, focusRight),
      bottom: Math.max(anchorBottom, focusBottom),
      left: Math.min(anchor?.column ?? clampedAnchorColumn, focus?.column ?? activeColumn),
    };
  }

  function isSelected(entry: GridEntry): boolean {
    return (
      entry.row >= selection.top &&
      entry.column >= selection.left &&
      entry.row + entry.rowspan - 1 <= selection.bottom &&
      entry.column + entry.colspan - 1 <= selection.right
    );
  }

  function requestMerge(): void {
    if (!canMerge || !mergeEntries) {return;}
    if (mergeHasDiscardedContent(mergeEntries, selection)) {
      confirmationOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      confirmation = { kind: "merge" };
    }
    else {mergeSelection();}
  }

  function mergeSelection(): void {
    const nextRows = mergeCells(rows, selection);
    confirmation = null;
    anchorRow = selection.top;
    anchorColumn = selection.left;
    focusRow = selection.top;
    focusColumn = selection.left;
    emit(nextRows);
    focusCell();
  }

  function splitCell(): void {
    // Splitting a 1x1 cell changes nothing. Guarding here keeps a stray
    // Ctrl/Cmd+Shift+S (or a disabled button click) from emitting an
    // unchanged block and clearing a pending confirmation.
    if (!canSplit) {return;}
    const entry = focusedEntry;
    if (!entry) {return;}
    const nextRows = splitModelCell(rows, activeRow, activeColumn);
    anchorRow = focusRow = entry.row;
    anchorColumn = focusColumn = entry.column;
    emit(nextRows);
    focusCell();
  }

  function setCaption(caption: string): void {
    const nextData = { ...(block?.data ?? {}) };
    if (caption.length > 0) {nextData.caption = caption;}
    else {delete nextData.caption;}
    emit(normalizedRows(), nextData);
  }

  function setMarkdown(rowIndex: number, columnIndex: number, markdown: string): void {
    updateCell(rowIndex, columnIndex, (cell) => ({ ...cell, markdown }));
  }

  function setAlignment(field: "horizontal_align" | "vertical_align", value: string): void {
    updateCell(activeRow, activeColumn, (cell) => {
      if (value.length > 0) {cell[field] = value;}
      else {delete cell[field];}
      return cell;
    });
  }

  function toggleBorder(edge: Edge): void {
    updateCell(activeRow, activeColumn, (cell) => {
      const borders = { ...(cell.borders ?? {}) };
      if (borders[edge]) {delete borders[edge];}
      else {borders[edge] = true;}
      if (Object.keys(borders).length > 0) {cell.borders = borders;}
      else {delete cell.borders;}
      return cell;
    });
  }

  function clearBorders(): void {
    updateCell(activeRow, activeColumn, (cell) => {
      delete cell.borders;
      return cell;
    });
  }

  function toggleHeaderRow(): void {
    emit(toggleModelHeaderRow(rows, activeRow));
  }

  function selectAfterChange(nextRows: Array<TableRow>, row: number, column: number): void {
    const entry = entryAt(layoutRows(nextRows), row, column);
    anchorRow = focusRow = entry?.row ?? row;
    anchorColumn = focusColumn = entry?.column ?? column;
  }

  function insertRow(offset: 0 | 1): void {
    const index = activeRow + offset;
    const nextRows = insertModelRow(rows, index);
    selectAfterChange(nextRows, index, activeColumn);
    emit(nextRows);
    focusCell();
  }

  // Tab off the last cell appends a row and lands on its first cell, so the
  // next Tab walks the new row instead of appending another one.
  function appendRowAtTab(): void {
    const index = rows.length;
    const nextRows = insertModelRow(rows, index);
    selectAfterChange(nextRows, index, 0);
    emit(nextRows);
    focusCell();
  }

  function insertColumn(offset: 0 | 1): void {
    const index = activeColumn + offset;
    const nextRows = insertModelColumn(rows, index);
    selectAfterChange(nextRows, activeRow, index);
    emit(nextRows);
    focusCell();
  }

  let confirmationOpener: HTMLElement | null = null;

  function requestRemove(kind: "row" | "column"): void {
    if (kind === "row" ? rows.length <= 1 : columnCount <= 1) {return;}
    const index = kind === "row" ? activeRow : activeColumn;
    if (lineHasContent(rows, kind, index)) {
      confirmationOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      confirmation = { kind, index };
    }
    else {remove(kind, index);}
  }

  // A pending confirmation belongs to the grid as it was: when the block
  // shrinks underneath it (an external edit, or the last line gone), the
  // dialog drops instead of pointing at a line that no longer exists.
  $effect(() => {
    if (confirmation !== null) {
      if (confirmation.kind === "merge") {
        if (!canMerge) {confirmation = null; confirmationOpener = null;}
      } else {
        const limit = confirmation.kind === "row" ? rows.length : columnCount;
        if (confirmation.index >= limit) {confirmation = null; confirmationOpener = null;}
      }
    }
  });

  function remove(kind: "row" | "column", index: number): void {
    if (kind === "row" ? rows.length <= 1 : columnCount <= 1) {
      confirmation = null;
      confirmationOpener = null;
      return;
    }
    const nextRows = removeLine(rows, kind, index);
    const row = kind === "row" ? Math.min(index, nextRows.length - 1) : activeRow;
    const column = kind === "column" ? Math.min(index, columnCount - 2) : activeColumn;
    selectAfterChange(nextRows, row, column);
    confirmation = null;
    emit(nextRows);
    focusCell();
  }

  async function focusCell(): Promise<void> {
    editing = false;
    await tick();
    // The rendered cell carries clamped coordinates: the stored row can outlive
    // a block that shrank underneath it.
    rootElement
      ?.querySelector<HTMLElement>(
        `[data-table-cell="${activeRow}-${activeColumn}"]`,
      )
      ?.focus();
  }

  async function enterEdit(initial?: string): Promise<void> {
    editing = true;
    if (initial !== undefined) {setMarkdown(activeRow, activeColumn, initial);}
    await tick();
    rootElement
      ?.querySelector<HTMLTextAreaElement>(
        `[data-table-input="${activeRow}-${activeColumn}"]`,
      )
      ?.focus();
  }

  function move(row: number, column: number, extend = false): void {
    const targetRow = Math.max(0, Math.min(row, rows.length - 1));
    const targetColumn = Math.max(0, Math.min(column, columnCount - 1));
    const target = entryAt(layout, targetRow, targetColumn);
    if (!target) {return;}
    focusRow = target.row;
    focusColumn = target.column;
    if (!extend) {
      anchorRow = target.row;
      anchorColumn = target.column;
    }
    focusCell();
  }

  function moveByTab(direction: -1 | 1): void {
    const entries = layout.entries;
    const index = focusedEntry ? entries.indexOf(focusedEntry) : -1;
    const nextIndex = index + direction;
    if (nextIndex < 0) {move(entries[0]?.row ?? 0, entries[0]?.column ?? 0);}
    else if (nextIndex >= entries.length) {appendRowAtTab();}
    else {
      const nextEntry = entries[nextIndex];
      if (nextEntry) {move(nextEntry.row, nextEntry.column);}
    }
  }

  function handleCellKeydown(event: KeyboardEvent): void {
    const entry = focusedEntry;
    if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === "m") {
      requestMerge();
    } else if (
      (event.ctrlKey || event.metaKey) &&
      event.shiftKey &&
      event.key.toLowerCase() === "s"
    ) {
      splitCell();
    } else if (event.key === "ArrowUp") {move(activeRow - 1, activeColumn, event.shiftKey);}
    else if (event.key === "ArrowDown") {
      move(activeRow + (entry?.rowspan ?? 1), activeColumn, event.shiftKey);
    } else if (event.key === "ArrowLeft") {move(activeRow, activeColumn - 1, event.shiftKey);}
    else if (event.key === "ArrowRight") {
      move(activeRow, activeColumn + (entry?.colspan ?? 1), event.shiftKey);
    }
    else if (event.key === "Enter") {enterEdit();}
    else if (event.key === "Tab") {
      event.preventDefault();
      moveByTab(event.shiftKey ? -1 : 1);
      return;
    } else if (
      event.key.length === 1 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      enterEdit(event.key);
    } else {
      return;
    }
    event.preventDefault();
  }

  function handleEditorKeydown(event: KeyboardEvent): void {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      focusCell();
      return;
    }
    if (event.key !== "Tab") {return;}

    event.preventDefault();
    moveByTab(event.shiftKey ? -1 : 1);
  }

  function cellLabel(rowIndex: number, columnIndex: number): string {
    return `Row ${rowIndex + 1}, column ${columnIndex + 1}`;
  }
</script>

<div data-nightfire-editor-tokens class="underlay-table-editor" bind:this={rootElement}>
  <TextInput
    id={`${inputId}-caption`}
    ariaLabel="Table caption (optional)"
    placeholder="Table caption (optional)"
    value={typeof block?.data?.caption === "string" ? block.data.caption : ""}
    onValueChange={setCaption}
  />

  <div class="underlay-table-editor__scroller">
    <div
      class="underlay-table-editor__grid"
      role="grid"
      aria-label="Table cells"
      aria-rowcount={rows.length}
      aria-colcount={columnCount}
      style:--nightfire-table-columns={columnCount}
    >
      {#each rows as _, rowIndex}
        <div class="underlay-table-editor__row" role="row">
          {#each layout.entries.filter((entry) => entry.row === rowIndex) as entry}
            {@const cell = entry.cell}
            {@const isActive = entry.row === activeRow && entry.column === activeColumn}
            <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
            <div
              class="underlay-table-editor__cell"
              class:underlay-table-editor__cell--active={isActive || isSelected(entry)}
              role={cell.is_header === true ? "columnheader" : "gridcell"}
              aria-label={cellLabel(entry.row, entry.column)}
              aria-selected={isSelected(entry)}
              aria-colspan={entry.colspan > 1 ? entry.colspan : undefined}
              aria-rowspan={entry.rowspan > 1 ? entry.rowspan : undefined}
              tabindex={isActive && !editing ? 0 : -1}
              data-table-cell={`${entry.row}-${entry.column}`}
              style={`grid-column: ${entry.column + 1} / span ${entry.colspan}; grid-row: ${entry.row + 1} / span ${entry.rowspan}`}
              onpointerdown={(event) => {
                if (!event.shiftKey) {
                  anchorRow = entry.row;
                  anchorColumn = entry.column;
                }
              }}
              onfocus={() => {
                editing = false;
                focusRow = entry.row;
                focusColumn = entry.column;
              }}
              onkeydown={handleCellKeydown}
              ondblclick={() => enterEdit()}
            >
              {#if isActive && editing}
                <textarea
                  class="underlay-table-editor__cell-input"
                  aria-label={`Edit ${cellLabel(entry.row, entry.column)}`}
                  data-table-input={`${entry.row}-${entry.column}`}
                  value={typeof cell.markdown === "string" ? cell.markdown : ""}
                  oninput={(event) =>
                    setMarkdown(
                      entry.row,
                      entry.column,
                      (event.currentTarget as HTMLTextAreaElement).value,
                    )}
                  onkeydown={handleEditorKeydown}
                ></textarea>
              {:else if typeof cell.markdown === "string" && cell.markdown.length > 0}
                <div class="underlay-table-editor__preview">
                  {@html renderSafeMarkdownPreview(cell.markdown)}
                </div>
              {:else}
                <span class="underlay-table-editor__empty-cell">Empty</span>
              {/if}
            </div>
          {/each}
        </div>
      {/each}
    </div>
  </div>

  <div class="underlay-table-editor__controls" aria-label="Table controls">
    <fieldset>
      <legend>
        Selected rows {selection.top + 1}–{selection.bottom + 1}, columns {selection.left + 1}–{selection.right + 1}
      </legend>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={!canMerge}
        onClick={requestMerge}
      >
        Merge cells
      </Button>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={!canSplit}
        onClick={splitCell}
      >
        Split cell
      </Button>
    </fieldset>

    <fieldset>
      <legend>Focused row {activeRow + 1}</legend>
      <Button type="button" variant="secondary" size="sm" onClick={() => insertRow(0)}>
        Insert row above
      </Button>
      <Button type="button" variant="secondary" size="sm" onClick={() => insertRow(1)}>
        Insert row below
      </Button>
      <Button
        type="button"
        variant="ghost"
        tone="danger"
        size="sm"
        disabled={rows.length <= 1}
        onClick={() => requestRemove("row")}
      >
        Remove row
      </Button>
      <Button type="button" variant="secondary" size="sm" onClick={toggleHeaderRow}>
        {isHeaderRow(layout, activeRow)
          ? "Unmark header row"
          : "Mark header row"}
      </Button>
    </fieldset>

    <fieldset>
      <legend>Focused column {activeColumn + 1}</legend>
      <Button type="button" variant="secondary" size="sm" onClick={() => insertColumn(0)}>
        Insert column left
      </Button>
      <Button type="button" variant="secondary" size="sm" onClick={() => insertColumn(1)}>
        Insert column right
      </Button>
      <Button
        type="button"
        variant="ghost"
        tone="danger"
        size="sm"
        disabled={columnCount <= 1}
        onClick={() => requestRemove("column")}
      >
        Remove column
      </Button>
    </fieldset>

    <fieldset>
      <legend>Cell alignment</legend>
      <Select
        value={typeof focusedCell.horizontal_align === "string" ? focusedCell.horizontal_align : ""}
        options={horizontalOptions}
        ariaLabel="Horizontal alignment"
        onValueChange={(value: string) => setAlignment("horizontal_align", value)}
      />
      <Select
        value={typeof focusedCell.vertical_align === "string" ? focusedCell.vertical_align : ""}
        options={verticalOptions}
        ariaLabel="Vertical alignment"
        onValueChange={(value: string) => setAlignment("vertical_align", value)}
      />
    </fieldset>

    <fieldset>
      <legend>Cell borders</legend>
      {#each ["top", "right", "bottom", "left"] as edge}
        <Button
          type="button"
          variant={focusedCell.borders?.[edge as Edge] ? "primary" : "secondary"}
          size="sm"
          pressed={focusedCell.borders?.[edge as Edge] === true}
          onClick={() => toggleBorder(edge as Edge)}
        >
          {edge.charAt(0).toUpperCase() + edge.slice(1)} edge
        </Button>
      {/each}
      <Button type="button" variant="ghost" size="sm" onClick={clearBorders}>
        Clear borders
      </Button>
    </fieldset>
  </div>

  {#if confirmation}
    <div
      class="underlay-table-editor__confirmation"
      role="alertdialog"
      aria-modal="false"
      aria-labelledby={`${inputId}-confirmation-title`}
    >
      <p id={`${inputId}-confirmation-title`}>
        {#if confirmation.kind === "merge"}
          Merge these cells? Their content cannot be recovered.
        {:else}
          Remove {confirmation.kind} {confirmation.index + 1}? It contains content and cannot be undone.
        {/if}
      </p>
      <div>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            const opener = confirmationOpener;
            confirmation = null;
            confirmationOpener = null;
            void tick().then(() => opener?.focus());
          }}
        >
          Cancel
        </Button>
        <Button
          type="button"
          variant="primary"
          tone="danger"
          onClick={() => {
            if (confirmation?.kind === "merge") mergeSelection();
            else if (confirmation) remove(confirmation.kind, confirmation.index);
          }}
        >
          {confirmation.kind === "merge" ? "Confirm merge" : "Confirm removal"}
        </Button>
      </div>
    </div>
  {/if}
</div>

<style>
  .underlay-table-editor {
    display: grid;
    gap: var(--_nf-space-3);
  }

  .underlay-table-editor__scroller {
    overflow-x: auto;
  }

  .underlay-table-editor__grid {
    display: grid;
    grid-template-columns: repeat(var(--nightfire-table-columns), minmax(10rem, 1fr));
    min-width: 100%;
  }

  .underlay-table-editor__row {
    display: contents;
  }

  .underlay-table-editor__cell {
    min-width: 10rem;
    padding: var(--_nf-space-2);
    border: 1px solid var(--_nf-color-border-subtle);
    vertical-align: top;
    overflow-wrap: anywhere;
    cursor: text;
  }

  .underlay-table-editor__cell:focus,
  .underlay-table-editor__cell--active {
    outline: var(--poodle-border-width-focus, 0.125rem) solid var(--_nf-color-focus);
    outline-offset: calc(-1 * var(--poodle-border-width-focus, 0.125rem));
  }

  .underlay-table-editor__cell-input {
    box-sizing: border-box;
    width: 100%;
    min-height: 5rem;
    resize: vertical;
    font: inherit;
  }

  .underlay-table-editor__preview :global(:first-child) {
    margin-top: 0;
  }

  .underlay-table-editor__preview :global(:last-child) {
    margin-bottom: 0;
  }

  .underlay-table-editor__empty-cell {
    color: var(--_nf-color-text-muted);
    font-style: italic;
  }

  .underlay-table-editor__controls {
    display: grid;
    gap: var(--_nf-space-2);
  }

  .underlay-table-editor__controls fieldset {
    display: flex;
    flex-wrap: wrap;
    gap: var(--_nf-space-2);
    margin: 0;
    padding: var(--_nf-space-2);
    border: 1px solid var(--_nf-color-border-subtle);
  }

  .underlay-table-editor__confirmation {
    display: grid;
    gap: var(--_nf-space-2);
    padding: var(--_nf-space-3);
    border: 1px solid var(--_nf-color-danger);
  }

  .underlay-table-editor__confirmation p {
    margin: 0;
  }

  .underlay-table-editor__confirmation div {
    display: flex;
    gap: var(--_nf-space-2);
  }
</style>
