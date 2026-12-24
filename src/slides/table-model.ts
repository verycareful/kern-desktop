// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { CellBlock, TableOp, TextTarget } from "../ipc";

export type Cell = [row: number, column: number];

/** What the Table entries of the menu do to the cell or block in hand. */
export type TableAction =
  | "rowAbove"
  | "rowBelow"
  | "columnLeft"
  | "columnRight"
  | "deleteRow"
  | "deleteColumn"
  | "merge"
  | "split"
  | "borders"
  | "noBorders"
  | "noFill";

/** The width of a border the menu draws, in points. */
const BORDER_PT = 1;
const EVERY_SIDE = {
  left: true,
  right: true,
  top: true,
  bottom: true,
  inside_across: true,
  inside_down: true,
};

/** The block with these two cells at opposite corners. */
export const blockOf = ([r1, c1]: Cell, [r2, c2]: Cell): CellBlock => ({
  row: Math.min(r1, r2),
  column: Math.min(c1, c2),
  rows: Math.abs(r1 - r2) + 1,
  columns: Math.abs(c1 - c2) + 1,
});

export function tableChange(action: TableAction, cells: CellBlock): TableOp {
  const { row, column, rows, columns } = cells;
  switch (action) {
    case "rowAbove":
      return { type: "insertRows", at: row, count: 1 };
    case "rowBelow":
      return { type: "insertRows", at: row + rows, count: 1 };
    case "columnLeft":
      return { type: "insertColumns", at: column, count: 1 };
    case "columnRight":
      return { type: "insertColumns", at: column + columns, count: 1 };
    case "deleteRow":
      return { type: "deleteRows", at: row, count: rows };
    case "deleteColumn":
      return { type: "deleteColumns", at: column, count: columns };
    case "merge":
      return { type: "mergeCells", ...cells };
    case "split":
      return { type: "splitCell", row, column, rows: 1, columns: 2 };
    case "borders":
      return {
        type: "setBorders",
        cells,
        sides: EVERY_SIDE,
        line: { fill: { solid: { colour: { theme: "tx1" }, transparency: 0 } }, width: BORDER_PT },
      };
    case "noBorders":
      return { type: "setBorders", cells, sides: EVERY_SIDE, line: { fill: "none" } };
    case "noFill":
      return { type: "setCellFill", cells, fill: "none" };
  }
}

/**
 * The cell Tab goes to from `from`, forward or back, row by row. The engine does not say how large
 * a table is, so `has` asks whether a cell is there. Null means past the last cell going forward,
 * and `from` itself before the first going back.
 */
export async function neighbour(
  from: Cell,
  direction: 1 | -1,
  has: (cell: Cell) => Promise<boolean>
): Promise<Cell | null> {
  const [row, column] = from;
  if (direction === 1) {
    if (await has([row, column + 1])) return [row, column + 1];
    return (await has([row + 1, 0])) ? [row + 1, 0] : null;
  }
  if (column > 0) return [row, column - 1];
  if (row === 0) return from;
  let last = 0;
  while (await has([row - 1, last + 1])) last += 1;
  return [row - 1, last];
}

export const inCell = (target: TextTarget, [row, column]: Cell): TextTarget => ({
  ...target,
  cell: [row, column],
});
