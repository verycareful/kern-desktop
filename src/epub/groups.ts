// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { BookBlock } from "../ipc";

// The engine gives a chapter as a flat list of blocks, each saying what it stands in: a quote, a
// list and its depth, a table's cell. This puts the blocks that stand in the same thing back
// together, in order, so they are shown as quotes, lists and tables. A block keeps its number,
// which is how the engine knows it.

export interface Numbered {
  index: number;
  block: BookBlock;
}

export interface ListItem extends Numbered {
  /** The lists under this item. */
  lists: ListPiece[];
}

export interface ListPiece {
  type: "list";
  ordered: boolean;
  items: ListItem[];
}

export interface CellPiece {
  column: number;
  header: boolean;
  blocks: Numbered[];
}

export type Piece =
  | ({ type: "block" } & Numbered)
  | ListPiece
  | { type: "quote"; pieces: Piece[] }
  | { type: "table"; rows: { row: number; cells: CellPiece[] }[] };

/** The blocks from `from` on for which `stays` holds. */
function run(blocks: readonly Numbered[], from: number, stays: (b: BookBlock) => boolean) {
  let end = from;
  while (end < blocks.length && stays(blocks[end]!.block)) end += 1;
  return blocks.slice(from, end);
}

function table(cells: readonly Numbered[]): Piece {
  const rows: { row: number; cells: CellPiece[] }[] = [];
  for (const one of cells) {
    const cell = one.block.cell!;
    let row = rows[rows.length - 1];
    if (!row || row.row !== cell.row) {
      row = { row: cell.row, cells: [] };
      rows.push(row);
    }
    const last = row.cells[row.cells.length - 1];
    if (last && last.column === cell.column) last.blocks.push(one);
    else row.cells.push({ column: cell.column, header: cell.header, blocks: [one] });
  }
  return { type: "table", rows };
}

function lists(items: readonly Numbered[]): ListPiece[] {
  const top: ListPiece[] = [];
  const open: { level: number; list: ListPiece }[] = [];
  for (const one of items) {
    const { level, ordered } = one.block.list!;
    while (open.length > 0 && open[open.length - 1]!.level > level) open.pop();
    const at = open[open.length - 1];
    if (at && at.level === level && at.list.ordered !== ordered) open.pop();
    let into = open[open.length - 1];
    if (!into || into.level < level) {
      const list: ListPiece = { type: "list", ordered, items: [] };
      const parent = into?.list.items[into.list.items.length - 1];
      if (parent) parent.lists.push(list);
      else top.push(list);
      into = { level, list };
      open.push(into);
    }
    into.list.items.push({ ...one, lists: [] });
  }
  return top;
}

function group(blocks: readonly Numbered[], inQuote: boolean): Piece[] {
  const pieces: Piece[] = [];
  let at = 0;
  while (at < blocks.length) {
    const one = blocks[at]!;
    let taken: readonly Numbered[];
    if (!inQuote && one.block.quote) {
      taken = run(blocks, at, (b) => b.quote);
      pieces.push({ type: "quote", pieces: group(taken, true) });
    } else if (one.block.cell) {
      const id = one.block.cell.table;
      taken = run(blocks, at, (b) => b.cell?.table === id && (inQuote || !b.quote));
      pieces.push(table(taken));
    } else if (one.block.list) {
      taken = run(blocks, at, (b) => b.list !== null && b.cell === null && (inQuote || !b.quote));
      pieces.push(...lists(taken));
    } else {
      taken = [one];
      pieces.push({ type: "block", ...one });
    }
    at += taken.length;
  }
  return pieces;
}

export function groupBlocks(blocks: readonly BookBlock[]): Piece[] {
  return group(
    blocks.map((block, index) => ({ index, block })),
    false
  );
}
