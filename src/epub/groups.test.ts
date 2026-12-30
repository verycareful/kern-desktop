// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { expect, test } from "vitest";
import type { BookBlock } from "../ipc";
import { groupBlocks, type Piece } from "./groups";

const block = (over: Partial<BookBlock> = {}): BookBlock => ({
  kind: "paragraph",
  level: null,
  text: "",
  runs: [],
  rtl: null,
  list: null,
  quote: false,
  cell: null,
  picture: null,
  anchors: [],
  ...over,
});

const item = (level: number, ordered = false) =>
  block({ kind: "listItem", list: { level, ordered } });
const cell = (table: number, row: number, column: number) =>
  block({ kind: "tableCell", cell: { table, row, column, header: row === 0 } });

/** The shape of the pieces, with each block by its number. */
function shape(pieces: readonly Piece[]): unknown {
  return pieces.map((piece): unknown => {
    switch (piece.type) {
      case "block":
        return piece.index;
      case "quote":
        return { quote: shape(piece.pieces) };
      case "table":
        return {
          table: piece.rows.map((r) => r.cells.map((c) => c.blocks.map((b) => b.index))),
        };
      case "list":
        return {
          [piece.ordered ? "ol" : "ul"]: piece.items.map((i) =>
            i.lists.length === 0 ? i.index : [i.index, ...(shape(i.lists as Piece[]) as unknown[])]
          ),
        };
    }
  });
}

test("list_items_nest_by_their_depth", () => {
  const blocks = [item(0), item(1, true), item(1, true), item(0), block(), item(0, true)];
  expect(shape(groupBlocks(blocks))).toEqual([{ ul: [[0, { ol: [1, 2] }], 3] }, 4, { ol: [5] }]);
});

test("a_change_of_numbering_starts_another_list", () => {
  expect(shape(groupBlocks([item(0), item(0, true)]))).toEqual([{ ul: [0] }, { ol: [1] }]);
});

test("a_quote_holds_its_blocks_and_their_lists", () => {
  const blocks = [block({ quote: true }), { ...item(0), quote: true }, block()];
  expect(shape(groupBlocks(blocks))).toEqual([{ quote: [0, { ul: [1] }] }, 2]);
});

test("cells_of_one_table_make_its_rows", () => {
  const blocks = [cell(0, 0, 0), cell(0, 0, 1), cell(0, 1, 0), cell(0, 1, 0), cell(1, 0, 0)];
  expect(shape(groupBlocks(blocks))).toEqual([
    { table: [[[0], [1]], [[2, 3]]] },
    { table: [[[4]]] },
  ]);
});
