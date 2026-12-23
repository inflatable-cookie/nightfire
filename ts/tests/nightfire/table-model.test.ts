import { describe, expect, it } from "bun:test";
import {
  areaOf,
  insertColumn,
  insertRow,
  Layout,
  merge,
  removeColumn,
  removeRow,
  split,
  squared
} from "../../src/editor/table-model";
import type { Grid } from "../../src/editor/table-model";

/** `"a"`, or `"a 2x1"` for a cell two columns wide and one row tall. */
function grid(...rows: Array<string>): Grid<string, string> {
  return rows.map((row, at) => ({
    row: `r${at}`,
    cells: row.split(", ").map((written) => {
      const [cell = "", size = "1x1"] = written.split(" ");
      const [colspan = 1, rowspan = 1] = size.split("x").map(Number);
      return { cell, colspan, rowspan };
    })
  }));
}

/** Each slot's cell, with `.` for a new one. Throws if a slot is empty or a row is short. */
function drawn(table: Grid<string, string>): Array<string> {
  const layout = new Layout(table);
  return Array.from({ length: layout.height }, (_, row) =>
    Array.from({ length: layout.width }, (__, column) => {
      const cell = layout.at(row, column);
      if (!cell) {
        throw new Error(`nothing at ${row}, ${column}`);
      }
      return cell.cell ?? ".";
    }).join("")
  );
}

const spanned = grid("a 2x1, b", "c 1x2, d, e", "f, g");

describe("table model", () => {
  it("lays cells out round the spans above them", () => {
    expect(drawn(spanned)).toEqual(["aab", "cde", "cfg"]);
    expect(drawn(squared(grid("a, b", "c")))).toEqual(["ab", "c."]);
  });

  it("stretches a cell that a new line crosses", () => {
    expect(drawn(insertRow(spanned, 2))).toEqual(["aab", "cde", "c..", "cfg"]);
    expect(drawn(insertRow(spanned, 1))).toEqual(["aab", "...", "cde", "cfg"]);
    expect(drawn(insertColumn(spanned, 1, () => false))).toEqual(["aaab", "c.de", "c.fg"]);
  });

  it("shrinks a cell that loses a line, and drops one that only sat there", () => {
    expect(drawn(removeRow(spanned, 1))).toEqual(["aab", "cfg"]);
    expect(drawn(removeColumn(spanned, 0))).toEqual(["ab", "de", "fg"]);
    expect(drawn(removeColumn(spanned, 2))).toEqual(["aa", "cd", "cf"]);
  });

  it("keeps a heading row whole when a column goes in", () => {
    const wide = insertColumn(grid("h, i", "a, b"), 1, (cell) => "hi".includes(cell));
    expect(wide[0]?.cells.map(({ header = false }) => header)).toEqual([false, true, false]);
    expect(wide[1]?.cells.some(({ header }) => header)).toBe(false);
  });

  it("does not mark an empty row as a heading row when adding the first column", () => {
    const first = insertColumn([{ row: "r0", cells: [] }], 0, () => true);
    expect(first[0]?.cells).toHaveLength(1);
    expect(first[0]?.cells[0]?.header).toBeUndefined();
    expect(first[0]?.cells[0]?.cell).toBeNull();
  });

  it("merges without cutting another cell in half, and splits back", () => {
    const layout = new Layout(spanned);
    const [c, d] = [layout.of("c"), layout.of("d")];
    if (!c || !d) {
      throw new Error("the grid lost a cell");
    }
    const area = areaOf(layout, c, d);
    expect(area).toEqual({ top: 1, left: 0, bottom: 3, right: 2 });
    const merged = merge(spanned, area);
    expect(merged.into).toBe("c");
    expect(merged.from).toEqual(["d", "f"]);
    expect(drawn(merged.grid)).toEqual(["aab", "cce", "ccg"]);
    expect(drawn(split(merged.grid, "c"))).toEqual(["aab", "c.e", "..g"]);
  });
});
