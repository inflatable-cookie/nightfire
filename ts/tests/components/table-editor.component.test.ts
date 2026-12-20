import { afterEach, describe, expect, it, mock } from "bun:test";
import { flushSync, tick } from "svelte";
import { cleanup, fireEvent, render, within } from "../render";
import TableEditorHarness from "./TableEditorHarness.svelte";

import "../../src/editor-registrations";
import { getBlockEditor, isBlockContentEmpty } from "../../src/editor-registry";

const EditorComponent = getBlockEditor(undefined, "table");

afterEach(cleanup);

function tableBlock(rows?: Array<unknown>): {
  id: string;
  type: string;
  version: string;
  data: { caption?: string; rows?: Array<unknown> };
} {
  return {
    id: "nf_table",
    type: "table",
    version: "initial",
    data: rows ? { caption: "Quarterly **figures**", rows } : {}
  };
}

type TableBlockShape = {
  id?: string;
  data: {
    caption?: string;
    rows: Array<{
      section?: string;
      row_extension?: unknown;
      cells: Array<Record<string, any>>;
    }>;
  };
};

function lastBlock(onChange: ReturnType<typeof mock>): TableBlockShape {
  return onChange.mock.calls.at(-1)![0] as TableBlockShape;
}

function expectRectangular(
  rows: Array<{ cells: Array<{ colspan?: number; rowspan?: number }> }>,
  width: number
) {
  const occupied = new Set<string>();
  rows.forEach((row, rowIndex) => {
    let column = 0;
    row.cells.forEach((cell) => {
      while (occupied.has(`${rowIndex}:${column}`)) {
        column += 1;
      }
      const colspan = cell.colspan ?? 1;
      const rowspan = cell.rowspan ?? 1;
      for (let rowOffset = 0; rowOffset < rowspan; rowOffset += 1) {
        for (let columnOffset = 0; columnOffset < colspan; columnOffset += 1) {
          const key = `${rowIndex + rowOffset}:${column + columnOffset}`;
          expect(occupied.has(key), `overlapping slot ${key}`).toBe(false);
          occupied.add(key);
        }
      }
      column += colspan;
    });
  });
  rows.forEach((_, rowIndex) => {
    expect(
      Array.from({ length: width }, (_unused, column) => occupied.has(`${rowIndex}:${column}`))
    ).toEqual(Array.from({ length: width }, () => true));
  });
}

describe("nightfire/table editor", () => {
  it("returns focus to the removal control after cancellation", async () => {
    const view = render(EditorComponent as any, {
      block: tableBlock([
        { cells: [{ markdown: "A" }, { markdown: "B" }] },
        { cells: [{ markdown: "C" }, { markdown: "D" }] }
      ]),
      onChange: mock()
    });
    const button = within(view.container).getByRole("button", { name: "Remove row" });
    button.focus();
    await fireEvent.click(button);
    const cancel = within(view.container).getByRole("button", { name: "Cancel" });
    cancel.focus();
    await fireEvent.click(cancel);
    await tick();
    expect(document.activeElement).toBe(button);
  });

  for (const kind of ["row", "column"] as const) {
    it(`restores focus after cancelling or confirming ${kind} removal`, async () => {
      const view = render(TableEditorHarness, {
        initial: tableBlock([
          { cells: [{ markdown: "A" }, { markdown: "B" }] },
          { cells: [{ markdown: "C" }, { markdown: "D" }] }
        ])
      });
      const button = within(view.container).getByRole("button", { name: `Remove ${kind}` });
      button.focus();
      await fireEvent.click(button);
      const cancel = within(view.container).getByRole("button", { name: "Cancel" });
      cancel.focus();
      await fireEvent.click(cancel);
      await tick();
      expect(document.activeElement).toBe(button);
      await fireEvent.click(button);
      const confirm = within(view.container).getByRole("button", { name: "Confirm removal" });
      confirm.focus();
      await fireEvent.click(confirm);
      await tick();
      expect(
        within(view.container)
          .getByRole("grid", { name: "Table cells" })
          .contains(document.activeElement)
      ).toBe(true);
    });
  }

  it("registers the editor and answers emptiness from caption and cell markdown", () => {
    expect(EditorComponent).toBeTruthy();
    expect(isBlockContentEmpty(tableBlock())).toBe(true);
    expect(isBlockContentEmpty({ type: "table", data: { caption: "  caption  ", rows: [] } })).toBe(
      false
    );
    expect(
      isBlockContentEmpty({
        type: "table",
        data: { rows: [{ cells: [{ markdown: "  " }, { markdown: "value" }] }] }
      })
    ).toBe(false);
  });

  it("starts empty data as a two-by-two grid with one roving tab stop", () => {
    const view = render(EditorComponent as any, { block: tableBlock(), onChange: mock() });
    const grid = within(view.container).getByRole("grid", { name: "Table cells" });
    const cells = [
      ...within(grid).getAllByRole("columnheader"),
      ...within(grid).getAllByRole("gridcell")
    ];

    expect(grid.getAttribute("aria-rowcount")).toBe("2");
    expect(grid.getAttribute("aria-colcount")).toBe("2");
    expect(cells).toHaveLength(4);
    expect(within(grid).getAllByRole("columnheader")).toHaveLength(2);
    expect(cells.filter((cell) => cell.getAttribute("tabindex") === "0")).toHaveLength(1);
    expect(cells.filter((cell) => cell.getAttribute("tabindex") === "-1")).toHaveLength(3);
  });

  it("moves by keyboard, enters raw markdown editing, and adds a row on final Tab", async () => {
    const onChange = mock();
    const view = render(EditorComponent as any, { block: tableBlock(), onChange });
    const first = within(view.container).getByRole("columnheader", {
      name: "Row 1, column 1"
    });

    first.focus();
    await fireEvent.keyDown(first, { key: "ArrowRight" });
    expect(document.activeElement).toBe(
      within(view.container).getByRole("columnheader", { name: "Row 1, column 2" })
    );

    await fireEvent.keyDown(document.activeElement as HTMLElement, { key: "H" });
    const input = within(view.container).getByRole<HTMLTextAreaElement>("textbox", {
      name: "Edit Row 1, column 2"
    });
    expect(document.activeElement).toBe(input);
    expect(lastBlock(onChange).data.rows[0]!.cells[1]!.markdown).toBe("H");

    await fireEvent.keyDown(input, { key: "Tab" });
    expect((document.activeElement as HTMLElement).dataset.tableCell).toBe("1-0");

    await fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowUp" });
    await fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Enter" });
    const reopened = within(view.container).getByRole("textbox", {
      name: "Edit Row 1, column 1"
    });
    await fireEvent.keyDown(reopened, { key: "Escape" });
    expect(document.activeElement).toBe(
      within(view.container).getByRole("columnheader", { name: "Row 1, column 1" })
    );

    const last = within(view.container).getByRole("gridcell", { name: "Row 2, column 2" });
    last.focus();
    await fireEvent.keyDown(last, { key: "Tab" });
    expect(lastBlock(onChange).data.rows).toHaveLength(3);
    expect(lastBlock(onChange).data.rows[2]!.cells).toHaveLength(2);
    expect(lastBlock(onChange).data.rows[2]).not.toHaveProperty("section");
  });

  it("renders sanitized markdown when a cell is not being edited", () => {
    const view = render(EditorComponent as any, {
      block: tableBlock([
        {
          cells: [
            {
              markdown:
                '<img src=x onerror="window.__tablePwned = true"><script>window.__tablePwned = true;</script>\n\n**Safe**'
            }
          ]
        }
      ]),
      onChange: mock()
    });

    const cell = within(view.container).getByRole("gridcell", { name: "Row 1, column 1" });
    expect(cell.innerHTML).not.toContain("onerror");
    expect(cell.querySelector("script")).toBeNull();
    expect(cell.querySelector("strong")?.textContent).toBe("Safe");
    expect((window as unknown as { __tablePwned?: boolean }).__tablePwned).toBeUndefined();
  });

  it("preserves unmanaged row and cell fields through structural and cell updates", async () => {
    const originalRows = [
      {
        section: "retained-section",
        row_extension: { retained: true },
        cells: [
          {
            markdown: "A",
            colspan: 2,
            cell_extension: "retained",
            borders: { top: true }
          },
          { markdown: "B" }
        ]
      },
      {
        section: "body",
        cells: [{ markdown: "" }, { markdown: "" }]
      }
    ];
    const onChange = mock();
    const view = render(EditorComponent as any, {
      block: tableBlock(originalRows),
      onChange
    });

    await fireEvent.click(within(view.container).getByRole("button", { name: "Bottom edge" }));
    const afterBorder = lastBlock(onChange);
    expect(afterBorder.id).toBe("nf_table");
    expect(afterBorder.data.rows[0]!.section).toBe("retained-section");
    expect(afterBorder.data.rows[0]!.row_extension).toEqual({ retained: true });
    expect(afterBorder.data.rows[0]!.cells[0]).toMatchObject({
      markdown: "A",
      colspan: 2,
      cell_extension: "retained",
      borders: { top: true, bottom: true }
    });

    await fireEvent.click(
      within(view.container).getByRole("button", { name: "Insert column right" })
    );
    const afterColumn = lastBlock(onChange);
    expect(afterColumn.data.rows[0]!.section).toBe("retained-section");
    expect(afterColumn.data.rows[0]!.cells[0]!.cell_extension).toBe("retained");
    expect(afterColumn.data.rows[0]!.cells).toHaveLength(2);
    expect(afterColumn.data.rows[0]!.cells[0]!.colspan).toBe(3);
  });

  it("writes row headers, alignment, and borders for the focused cell", async () => {
    const block = tableBlock([
      {
        cells: [
          { markdown: "Header", is_header: true },
          { markdown: "Amount", is_header: true }
        ]
      },
      { cells: [{ markdown: "Body" }, { markdown: "10" }] }
    ]);
    const onChange = mock();
    const view = render(EditorComponent as any, { block, onChange });
    const target = within(view.container).getByRole("gridcell", { name: "Row 2, column 1" });
    await fireEvent.focus(target);

    await fireEvent.click(within(view.container).getByRole("button", { name: "Mark header row" }));
    expect(lastBlock(onChange).data.rows[1]!.cells.every((cell) => Boolean(cell.is_header))).toBe(
      true
    );

    const horizontal = within(view.container).getByLabelText("Horizontal alignment");
    await fireEvent.change(horizontal, { target: { value: "center" } });
    expect(lastBlock(onChange).data.rows[1]!.cells[0]!.horizontal_align).toBe("center");

    const vertical = within(view.container).getByLabelText("Vertical alignment");
    await fireEvent.change(vertical, { target: { value: "middle" } });
    expect(lastBlock(onChange).data.rows[1]!.cells[0]!.vertical_align).toBe("middle");

    await fireEvent.click(within(view.container).getByRole("button", { name: "Left edge" }));
    expect(lastBlock(onChange).data.rows[1]!.cells[0]!.borders).toEqual({ left: true });
  });

  it("removes empty structure immediately and confirms content-bearing removal in-page", async () => {
    const block = tableBlock([
      { cells: [{ markdown: "Keep" }, { markdown: "" }] },
      { cells: [{ markdown: "" }, { markdown: "" }] }
    ]);
    const onChange = mock();
    const view = render(EditorComponent as any, { block, onChange });

    const emptyRowCell = within(view.container).getByRole("gridcell", {
      name: "Row 2, column 1"
    });
    emptyRowCell.focus();
    await fireEvent.click(within(view.container).getByRole("button", { name: "Remove row" }));
    expect(lastBlock(onChange).data.rows).toHaveLength(1);
    expect(within(view.container).queryByRole("alertdialog")).toBeNull();

    const contentView = render(EditorComponent as any, { block, onChange });
    const contentCell = within(contentView.container).getByRole("gridcell", {
      name: "Row 1, column 1"
    });
    contentCell.focus();
    const callCount = onChange.mock.calls.length;
    await fireEvent.click(
      within(contentView.container).getByRole("button", { name: "Remove row" })
    );
    expect(onChange).toHaveBeenCalledTimes(callCount);
    const dialog = within(contentView.container).getByRole("alertdialog");
    expect(dialog.textContent).toContain("cannot be undone");

    await fireEvent.click(within(dialog).getByRole("button", { name: "Confirm removal" }));
    expect(lastBlock(onChange).data.rows).toHaveLength(1);
    expect(lastBlock(onChange).data.rows[0]!.cells[0]!.markdown).toBe("");
  });

  it("extends a rectangular selection by keyboard, merges it, and preserves row sections", async () => {
    const block = tableBlock([
      { section: "head", cells: [{ markdown: "" }, { markdown: "" }] },
      { section: "body", cells: [{ markdown: "" }, { markdown: "" }] }
    ]);
    const onChange = mock();
    const view = render(EditorComponent as any, { block, onChange });
    const first = within(view.container).getByRole("gridcell", { name: "Row 1, column 1" });

    first.focus();
    await fireEvent.keyDown(first, { key: "ArrowRight", shiftKey: true });
    await fireEvent.keyDown(document.activeElement as HTMLElement, {
      key: "ArrowDown",
      shiftKey: true
    });
    await fireEvent.keyDown(document.activeElement as HTMLElement, {
      key: "M",
      ctrlKey: true,
      shiftKey: true
    });

    const merged = lastBlock(onChange);
    expect(merged.data.rows.map((row) => row.section)).toEqual(["head", "body"]);
    expect(merged.data.rows[0]!.cells).toEqual([
      expect.objectContaining({ markdown: "", colspan: 2, rowspan: 2 })
    ]);
    expect(merged.data.rows[1]!.cells).toEqual([]);
    expectRectangular(merged.data.rows, 2);
  });

  it("round-trips both spans and splits back to a well-formed grid from the keyboard", async () => {
    const mergedBlock = tableBlock([
      {
        section: "head",
        cells: [
          { markdown: "Kept", is_header: true, colspan: 2, rowspan: 2 },
          { markdown: "Right", is_header: true }
        ]
      },
      { section: "body", cells: [{ markdown: "Below right" }] }
    ]);
    const onChange = mock();
    const view = render(EditorComponent as any, { block: mergedBlock, onChange });
    const mergedCell = within(view.container).getByRole("columnheader", {
      name: "Row 1, column 1"
    });

    expect(mergedCell.getAttribute("aria-colspan")).toBe("2");
    expect(mergedCell.getAttribute("aria-rowspan")).toBe("2");
    await fireEvent.click(within(view.container).getByRole("button", { name: "Top edge" }));
    expect(lastBlock(onChange).data.rows[0]!.cells[0]).toMatchObject({
      colspan: 2,
      rowspan: 2,
      borders: { top: true }
    });
    mergedCell.focus();
    await fireEvent.keyDown(mergedCell, {
      key: "S",
      ctrlKey: true,
      shiftKey: true
    });

    const split = lastBlock(onChange);
    expect(split.data.rows.map((row) => row.section)).toEqual(["head", "body"]);
    expect(split.data.rows[0]!.cells).toHaveLength(3);
    expect(split.data.rows[1]!.cells).toHaveLength(3);
    expect(split.data.rows[0]!.cells[0]).toMatchObject({ markdown: "Kept", is_header: true });
    expect(split.data.rows[0]!.cells.map((cell) => cell.markdown as string)).toEqual([
      "Kept",
      "",
      "Right"
    ]);
    expect(split.data.rows[1]!.cells.map((cell) => cell.markdown as string)).toEqual([
      "",
      "",
      "Below right"
    ]);
    expect(split.data.rows[0]!.cells[0]).not.toHaveProperty("colspan");
    expect(split.data.rows[0]!.cells[0]).not.toHaveProperty("rowspan");
    expectRectangular(split.data.rows, 3);
  });

  it("requires in-page confirmation before a merge can discard cell content", async () => {
    const block = tableBlock([
      { cells: [{ markdown: "Keep" }, { markdown: "Discard" }] },
      { cells: [{ markdown: "" }, { markdown: "" }] }
    ]);
    const onChange = mock();
    const view = render(EditorComponent as any, { block, onChange });
    const first = within(view.container).getByRole("gridcell", { name: "Row 1, column 1" });

    first.focus();
    await fireEvent.keyDown(first, { key: "ArrowRight", shiftKey: true });
    await fireEvent.keyDown(document.activeElement as HTMLElement, {
      key: "M",
      ctrlKey: true,
      shiftKey: true
    });

    expect(onChange).not.toHaveBeenCalled();
    const dialog = within(view.container).getByRole("alertdialog");
    expect(dialog.textContent).toContain("cannot be recovered");
    await fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(onChange).not.toHaveBeenCalled();
    expect((block.data.rows as Array<{ cells: Array<unknown> }>)[0]!.cells).toHaveLength(2);

    await fireEvent.keyDown(document.activeElement as HTMLElement, {
      key: "M",
      ctrlKey: true,
      shiftKey: true
    });
    await fireEvent.click(within(view.container).getByRole("button", { name: "Confirm merge" }));
    expect(lastBlock(onChange).data.rows[0]!.cells).toEqual([
      expect.objectContaining({ markdown: "Keep", colspan: 2 })
    ]);
    expectRectangular(lastBlock(onChange).data.rows, 2);
  });

  it("sets and clears the table caption in emitted block data", async () => {
    const onChange = mock();
    let current = tableBlock([{ cells: [{ markdown: "A" }] }]);
    const view = render(EditorComponent as any, {
      block: current,
      onChange: (next: any) => {
        current = next;
        onChange(next);
      }
    });

    const captionInput = within(view.container).getByPlaceholderText<HTMLInputElement>(
      "Table caption (optional)"
    );
    await fireEvent.input(captionInput, { target: { value: "Updated caption" } });
    expect(lastBlock(onChange).data.caption).toBe("Updated caption");

    const updatedView = render(EditorComponent as any, {
      block: current,
      onChange: (next: any) => {
        current = next;
        onChange(next);
      }
    });
    await fireEvent.input(
      within(updatedView.container).getByPlaceholderText("Table caption (optional)"),
      { target: { value: "" } }
    );
    expect(lastBlock(onChange).data).not.toHaveProperty("caption");
    expect("caption" in lastBlock(onChange).data).toBe(false);
  });

  it("clears pending confirmation when rows or columns change or cells split", async () => {
    const block = tableBlock([
      {
        cells: [{ markdown: "Keep", colspan: 2 }, { markdown: "Other" }]
      },
      {
        cells: [{ markdown: "" }, { markdown: "" }, { markdown: "" }]
      }
    ]);
    const onChange = mock();
    const view = render(EditorComponent as any, { block, onChange });

    const row1Cell = within(view.container).getByRole("gridcell", { name: "Row 1, column 1" });
    row1Cell.focus();
    await fireEvent.click(within(view.container).getByRole("button", { name: "Remove row" }));
    expect(within(view.container).getByRole("alertdialog")).toBeTruthy();

    await fireEvent.click(within(view.container).getByRole("button", { name: "Insert row above" }));
    expect(within(view.container).queryByRole("alertdialog")).toBeNull();

    const col3Cell = within(view.container).getByRole("gridcell", { name: "Row 1, column 3" });
    col3Cell.focus();
    await fireEvent.click(within(view.container).getByRole("button", { name: "Remove column" }));
    expect(within(view.container).getByRole("alertdialog")).toBeTruthy();

    await fireEvent.click(
      within(view.container).getByRole("button", { name: "Insert column left" })
    );
    expect(within(view.container).queryByRole("alertdialog")).toBeNull();

    row1Cell.focus();
    await fireEvent.click(within(view.container).getByRole("button", { name: "Remove row" }));
    expect(within(view.container).getByRole("alertdialog")).toBeTruthy();

    await fireEvent.click(within(view.container).getByRole("button", { name: "Split cell" }));
    expect(within(view.container).queryByRole("alertdialog")).toBeNull();
  });

  it("offers justify horizontal and baseline vertical alignment options", async () => {
    const onChange = mock();
    const view = render(EditorComponent as any, {
      block: tableBlock([{ cells: [{ markdown: "A" }] }]),
      onChange
    });

    const horizontal = within(view.container).getByLabelText<HTMLSelectElement>(
      "Horizontal alignment"
    );
    const vertical = within(view.container).getByLabelText<HTMLSelectElement>("Vertical alignment");

    expect(Array.from(horizontal.options).map((option) => option.value)).toEqual([
      "",
      "left",
      "center",
      "right",
      "justify"
    ]);
    expect(Array.from(vertical.options).map((option) => option.value)).toEqual([
      "",
      "top",
      "middle",
      "bottom",
      "baseline"
    ]);

    await fireEvent.change(horizontal, { target: { value: "justify" } });
    expect(lastBlock(onChange).data.rows[0]!.cells[0]!.horizontal_align).toBe("justify");

    await fireEvent.change(vertical, { target: { value: "baseline" } });
    expect(lastBlock(onChange).data.rows[0]!.cells[0]!.vertical_align).toBe("baseline");
  });

  it("clamps anchor coordinates alongside active coordinates when block shrinks externally", async () => {
    const view = render(TableEditorHarness, {
      initial: tableBlock([
        { cells: [{ markdown: "1,1" }, { markdown: "1,2" }, { markdown: "1,3" }] },
        { cells: [{ markdown: "2,1" }, { markdown: "2,2" }, { markdown: "2,3" }] },
        { cells: [{ markdown: "3,1" }, { markdown: "3,2" }, { markdown: "3,3" }] }
      ])
    });

    const bottomRight = within(view.container).getByRole("gridcell", {
      name: "Row 3, column 3"
    });
    await fireEvent.pointerDown(bottomRight);
    await fireEvent.focus(bottomRight);
    expect(view.container.textContent).toContain("Selected rows 3–3, columns 3–3");

    (view.component as { setBlock: (next: unknown) => void }).setBlock(
      tableBlock([
        { cells: [{ markdown: "1,1" }, { markdown: "1,2" }] },
        { cells: [{ markdown: "2,1" }, { markdown: "2,2" }] }
      ])
    );
    flushSync();

    expect(view.container.textContent).toContain("Selected rows 2–2, columns 2–2");

    const clampedCell = within(view.container).getByRole("gridcell", {
      name: "Row 2, column 2"
    });
    await fireEvent.keyDown(clampedCell, { key: "ArrowLeft", shiftKey: true });
    expect(view.container.textContent).toContain("Selected rows 2–2, columns 1–2");
  });

  it("keeps one focusable cell when an external merge covers the active coordinate", async () => {
    const view = render(TableEditorHarness, {
      initial: tableBlock([
        { cells: [{ markdown: "A" }, { markdown: "B" }] },
        { cells: [{ markdown: "C" }, { markdown: "D" }] }
      ])
    });

    const bottomRight = within(view.container).getByRole("gridcell", {
      name: "Row 2, column 2"
    });
    await fireEvent.focus(bottomRight);

    (view.component as { setBlock: (next: unknown) => void }).setBlock(
      tableBlock([{ cells: [{ markdown: "merged", colspan: 2, rowspan: 2 }] }, { cells: [] }])
    );
    flushSync();

    const focusableCells = Array.from(
      view.container.querySelectorAll<HTMLElement>(
        '[role="gridcell"][tabindex="0"], [role="columnheader"][tabindex="0"]'
      )
    );
    expect(focusableCells).toHaveLength(1);
    expect(focusableCells[0]?.getAttribute("aria-label")).toBe("Row 1, column 1");
    await fireEvent.keyDown(focusableCells[0]!, { key: "Enter" });
    expect(
      within(view.container).getByRole("textbox", { name: "Edit Row 1, column 1" })
    ).toBeTruthy();
  });

  it("clears merge confirmation when an external edit makes merging unavailable", async () => {
    const view = render(TableEditorHarness, {
      initial: tableBlock([
        { cells: [{ markdown: "A" }, { markdown: "B" }] },
        { cells: [{ markdown: "C" }, { markdown: "D" }] }
      ])
    });

    const first = within(view.container).getByRole("gridcell", {
      name: "Row 1, column 1"
    });
    await fireEvent.focus(first);
    await fireEvent.keyDown(first, { key: "ArrowRight", shiftKey: true });
    await fireEvent.click(within(view.container).getByRole("button", { name: "Merge cells" }));
    expect(within(view.container).getByRole("alertdialog")).toBeTruthy();

    (view.component as { setBlock: (next: unknown) => void }).setBlock(
      tableBlock([{ cells: [{ markdown: "merged", colspan: 2, rowspan: 2 }] }, { cells: [] }])
    );
    flushSync();

    expect(within(view.container).queryByRole("alertdialog")).toBeNull();
  });

  it("clears editing mode when focus moves to another cell", async () => {
    const view = render(EditorComponent as any, {
      block: tableBlock([{ cells: [{ markdown: "One" }, { markdown: "Two" }] }]),
      onChange: mock()
    });

    const firstCell = within(view.container).getByRole("gridcell", {
      name: "Row 1, column 1"
    });
    await fireEvent.focus(firstCell);
    await fireEvent.keyDown(firstCell, { key: "Enter" });
    expect(
      within(view.container).getByRole("textbox", { name: "Edit Row 1, column 1" })
    ).toBeTruthy();

    const secondCell = within(view.container).getByRole("gridcell", {
      name: "Row 1, column 2"
    });
    await fireEvent.focus(secondCell);

    expect(view.container.querySelector("textarea")).toBeNull();
  });

  it("lands on the first cell of the appended row when tabbing off the last cell", async () => {
    const onChange = mock();
    const view = render(TableEditorHarness, {
      initial: tableBlock([
        { cells: [{ markdown: "A" }, { markdown: "B" }] },
        { cells: [{ markdown: "C" }, { markdown: "D" }] }
      ]),
      onChange
    });

    const last = within(view.container).getByRole("gridcell", { name: "Row 2, column 2" });
    last.focus();
    await fireEvent.keyDown(last, { key: "Tab" });

    expect(lastBlock(onChange).data.rows).toHaveLength(3);
    expect((document.activeElement as HTMLElement).dataset.tableCell).toBe("2-0");

    // The next Tab walks the new row instead of appending another one.
    await fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Tab" });
    expect(lastBlock(onChange).data.rows).toHaveLength(3);
    expect((document.activeElement as HTMLElement).dataset.tableCell).toBe("2-1");
  });

  it("ignores the split shortcut on a single cell without touching pending state", async () => {
    const onChange = mock();
    const view = render(EditorComponent as any, {
      block: tableBlock([
        { cells: [{ markdown: "Only" }, { markdown: "" }] },
        { cells: [{ markdown: "" }, { markdown: "" }] }
      ]),
      onChange
    });

    const only = within(view.container).getByRole("gridcell", { name: "Row 1, column 1" });
    only.focus();
    await fireEvent.click(within(view.container).getByRole("button", { name: "Remove row" }));
    expect(within(view.container).getByRole("alertdialog")).toBeTruthy();

    await fireEvent.keyDown(only, { key: "S", ctrlKey: true, shiftKey: true });

    expect(onChange).not.toHaveBeenCalled();
    expect(within(view.container).getByRole("alertdialog")).toBeTruthy();
  });

  it("never opens a removal dialog on a 1-row or 1-column table", async () => {
    const oneRow = tableBlock([{ cells: [{ markdown: "Only" }, { markdown: "" }] }]);
    const rowChange = mock();
    const rowView = render(EditorComponent as any, { block: oneRow, onChange: rowChange });
    const onlyCell = within(rowView.container).getByRole("gridcell", {
      name: "Row 1, column 1"
    });
    onlyCell.focus();
    await fireEvent.click(within(rowView.container).getByRole("button", { name: "Remove row" }));
    expect(within(rowView.container).queryByRole("alertdialog")).toBeNull();
    expect(rowChange).not.toHaveBeenCalled();

    const oneColumn = tableBlock([
      { cells: [{ markdown: "Only" }] },
      { cells: [{ markdown: "" }] }
    ]);
    const columnChange = mock();
    const columnView = render(EditorComponent as any, {
      block: oneColumn,
      onChange: columnChange
    });
    const topCell = within(columnView.container).getByRole("gridcell", {
      name: "Row 1, column 1"
    });
    topCell.focus();
    await fireEvent.click(
      within(columnView.container).getByRole("button", { name: "Remove column" })
    );
    expect(within(columnView.container).queryByRole("alertdialog")).toBeNull();
    expect(columnChange).not.toHaveBeenCalled();
  });

  it("drops a pending removal dialog when the block shrinks past its line", async () => {
    const view = render(TableEditorHarness, {
      initial: tableBlock([
        { cells: [{ markdown: "Keep" }, { markdown: "" }] },
        { cells: [{ markdown: "Drop" }, { markdown: "" }] }
      ])
    });

    const secondCell = within(view.container).getByRole("gridcell", {
      name: "Row 2, column 1"
    });
    secondCell.focus();
    await fireEvent.click(within(view.container).getByRole("button", { name: "Remove row" }));
    expect(within(view.container).getByRole("alertdialog")).toBeTruthy();

    (view.component as { setBlock: (next: unknown) => void }).setBlock(
      tableBlock([{ cells: [{ markdown: "Keep" }, { markdown: "" }] }])
    );
    flushSync();
    await tick();
    expect(within(view.container).queryByRole("alertdialog")).toBeNull();
  });

  it("focuses the clamped cell after the block shrinks underneath the focus", async () => {
    const view = render(TableEditorHarness, {
      initial: tableBlock([
        { cells: [{ markdown: "1,1" }, { markdown: "1,2" }, { markdown: "1,3" }] },
        { cells: [{ markdown: "2,1" }, { markdown: "2,2" }, { markdown: "2,3" }] },
        { cells: [{ markdown: "3,1" }, { markdown: "3,2" }, { markdown: "3,3" }] }
      ])
    });

    const bottomRight = within(view.container).getByRole("gridcell", {
      name: "Row 3, column 3"
    });
    await fireEvent.focus(bottomRight);

    (view.component as { setBlock: (next: unknown) => void }).setBlock(
      tableBlock([
        { cells: [{ markdown: "1,1" }, { markdown: "1,2" }] },
        { cells: [{ markdown: "2,1" }, { markdown: "2,2" }] }
      ])
    );
    flushSync();

    await fireEvent.click(within(view.container).getByRole("button", { name: "Insert row above" }));

    const focused = document.activeElement as HTMLElement;
    expect(focused.dataset.tableCell).toBe("1-1");
    expect(view.container.contains(focused)).toBe(true);
  });
});
