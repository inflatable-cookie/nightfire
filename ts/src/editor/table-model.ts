// The table grid. Cells are stored in rows with spans, so where a cell sits is only
// known once the rows above it are laid out. `T` is whatever stands for a cell.

import { spliced } from "./arrays";

/** A cell and its spans, or a new one where `cell` is null. */
export type GridCell<T> = { cell: T | null; colspan: number; rowspan: number; header?: boolean };
/** A row and its cells, or a new row where `row` is null. */
type GridRow<R, T> = { row: R | null; cells: ReadonlyArray<GridCell<T>> };
export type Grid<R, T> = ReadonlyArray<GridRow<R, T>>;

export type Placed<T> = GridCell<T> & { top: number; left: number };
export type Area = { top: number; left: number; bottom: number; right: number };

export class Layout<T> {
  readonly cells: ReadonlyArray<Placed<T>>;
  readonly width: number;
  readonly height: number;
  readonly #slots = new Map<string, Placed<T>>();

  constructor(rows: ReadonlyArray<{ cells: ReadonlyArray<GridCell<T>> }>) {
    const placed: Array<Placed<T>> = [];
    let width = 0;
    this.height = rows.length;
    for (const [top, { cells }] of rows.entries()) {
      let left = 0;
      for (const cell of cells) {
        while (this.at(top, left)) {
          left += 1;
        }
        // A span can't pass the last row, whatever is stored.
        const rowspan = Math.min(cell.rowspan, rows.length - top);
        const found = { ...cell, rowspan, top, left };
        placed.push(found);
        for (let row = top; row < top + rowspan; row += 1) {
          for (let column = left; column < left + cell.colspan; column += 1) {
            this.#slots.set(`${row}:${column}`, found);
          }
        }
        left += cell.colspan;
        width = Math.max(width, left);
      }
    }
    this.cells = placed;
    this.width = width;
  }

  at(row: number, column: number): Placed<T> | undefined {
    return this.#slots.get(`${row}:${column}`);
  }

  of(cell: T): Placed<T> | undefined {
    return this.cells.find((placed) => placed.cell === cell);
  }
}

/** Puts placed cells back into rows, with new cells in any gap. */
function rowsOf<R, T>(
  rows: ReadonlyArray<R | null>,
  cells: ReadonlyArray<Placed<T>>,
  width: number
): Grid<R, T> {
  const taken = new Set<string>();
  for (const cell of cells) {
    for (let row = cell.top; row < cell.top + cell.rowspan; row += 1) {
      for (let column = cell.left; column < cell.left + cell.colspan; column += 1) {
        taken.add(`${row}:${column}`);
      }
    }
  }
  return rows.map((row, top) => {
    const here = cells.filter((cell) => cell.top === top);
    for (let left = 0; left < width; left += 1) {
      if (!taken.has(`${top}:${left}`)) {
        here.push({ cell: null, colspan: 1, rowspan: 1, top, left });
      }
    }
    return { row, cells: here.sort((a, b) => a.left - b.left) };
  });
}

const rowKeys = <R, T>(grid: Grid<R, T>): Array<R | null> => grid.map(({ row }) => row);

/** Every row as wide as the widest. */
export function squared<R, T>(grid: Grid<R, T>): Grid<R, T> {
  const layout = new Layout(grid);
  return rowsOf(rowKeys(grid), layout.cells, Math.max(1, layout.width));
}

export function insertRow<R, T>(grid: Grid<R, T>, at: number): Grid<R, T> {
  const layout = new Layout(grid);
  const cells = layout.cells.map((cell) => {
    if (cell.top >= at) {
      return { ...cell, top: cell.top + 1 };
    }
    return cell.top + cell.rowspan > at ? { ...cell, rowspan: cell.rowspan + 1 } : cell;
  });
  return rowsOf(spliced(rowKeys(grid), at, 0, null), cells, layout.width);
}

export function insertColumn<R, T>(
  grid: Grid<R, T>,
  at: number,
  isHeader: (cell: T) => boolean
): Grid<R, T> {
  const layout = new Layout(grid);
  const cells = layout.cells.map((cell) => {
    if (cell.left >= at) {
      return { ...cell, left: cell.left + 1 };
    }
    return cell.left + cell.colspan > at ? { ...cell, colspan: cell.colspan + 1 } : cell;
  });
  // A header row stays one.
  for (let top = 0; top < layout.height; top += 1) {
    const row = Array.from({ length: layout.width }, (_, left) => layout.at(top, left));
    const crossed =
      (layout.at(top, at - 1)?.left ?? at) + (layout.at(top, at - 1)?.colspan ?? 0) > at;
    if (
      !crossed &&
      row.length > 0 &&
      row.every((cell) => cell !== undefined && cell.cell !== null && isHeader(cell.cell))
    ) {
      cells.push({ cell: null, colspan: 1, rowspan: 1, header: true, top, left: at });
    }
  }
  return rowsOf(rowKeys(grid), cells, layout.width + 1);
}

export function removeRow<R, T>(grid: Grid<R, T>, at: number): Grid<R, T> {
  const layout = new Layout(grid);
  const cells = layout.cells.flatMap((cell) => {
    if (cell.top > at) {
      return [{ ...cell, top: cell.top - 1 }];
    }
    if (cell.top + cell.rowspan <= at) {
      return [cell];
    }
    return cell.rowspan === 1 ? [] : [{ ...cell, rowspan: cell.rowspan - 1 }];
  });
  return rowsOf(spliced(rowKeys(grid), at, 1), cells, layout.width);
}

export function removeColumn<R, T>(grid: Grid<R, T>, at: number): Grid<R, T> {
  const layout = new Layout(grid);
  const cells = layout.cells.flatMap((cell) => {
    if (cell.left > at) {
      return [{ ...cell, left: cell.left - 1 }];
    }
    if (cell.left + cell.colspan <= at) {
      return [cell];
    }
    return cell.colspan === 1 ? [] : [{ ...cell, colspan: cell.colspan - 1 }];
  });
  return rowsOf(rowKeys(grid), cells, layout.width - 1);
}

/** The smallest area that holds two cells without cutting any other in half. */
export function areaOf<T>(layout: Layout<T>, one: Placed<T>, other: Placed<T>): Area {
  let area: Area = join(edges(one), edges(other));
  for (;;) {
    const grown = layout.cells
      .map(edges)
      .filter((cell) => overlaps(cell, area))
      .reduce(join, area);
    if (JSON.stringify(grown) === JSON.stringify(area)) {
      return area;
    }
    area = grown;
  }
}

function edges({ top, left, rowspan, colspan }: Placed<unknown>): Area {
  return { top, left, bottom: top + rowspan, right: left + colspan };
}

function join(one: Area, other: Area): Area {
  return {
    top: Math.min(one.top, other.top),
    left: Math.min(one.left, other.left),
    bottom: Math.max(one.bottom, other.bottom),
    right: Math.max(one.right, other.right)
  };
}

function overlaps(one: Area, other: Area): boolean {
  return (
    one.top < other.bottom &&
    other.top < one.bottom &&
    one.left < other.right &&
    other.left < one.right
  );
}

/** One cell in place of an area, and the cells it took in, in reading order. */
export function merge<R, T>(
  grid: Grid<R, T>,
  area: Area
): { grid: Grid<R, T>; into: T | null; from: Array<T> } {
  const layout = new Layout(grid);
  const inside = layout.cells.filter((cell) => overlaps(edges(cell), area));
  const [first, ...rest] = inside;
  if (!first) {
    return { grid, into: null, from: [] };
  }
  const merged = {
    ...first,
    rowspan: area.bottom - area.top,
    colspan: area.right - area.left
  };
  const cells = [...layout.cells.filter((cell) => !inside.includes(cell)), merged];
  return {
    grid: rowsOf(rowKeys(grid), cells, layout.width),
    into: first.cell,
    from: rest.flatMap(({ cell }) => (cell === null ? [] : [cell]))
  };
}

export function split<R, T>(grid: Grid<R, T>, cell: T): Grid<R, T> {
  const layout = new Layout(grid);
  const cells = layout.cells.map((placed) =>
    placed.cell === cell ? { ...placed, colspan: 1, rowspan: 1 } : placed
  );
  return rowsOf(rowKeys(grid), cells, layout.width);
}
