// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { CellValue } from "../../ipc";

const LETTERS = 26;
const A = "A".charCodeAt(0);

/** A column's letters, from 0: A, B, then AA after Z. */
export function columnName(column: number): string {
  const last = String.fromCharCode(A + (column % LETTERS));
  return column < LETTERS ? last : columnName(Math.floor(column / LETTERS) - 1) + last;
}

export const reference = (row: number, column: number) => `${columnName(column)}${row + 1}`;

/** What a cell typed as `text` holds: a number where it reads as one. */
export function cellValue(text: string): CellValue {
  if (text === "") return null;
  const number = Number(text);
  return text.trim() !== "" && Number.isFinite(number) ? number : text;
}

/** The cells of a block copied from a spreadsheet, put down from `row` and `column`. */
export function pasted(text: string, row: number, column: number) {
  return text
    .replace(/\r?\n$/, "")
    .split(/\r?\n/)
    .flatMap((line, down) =>
      line.split("\t").map((cell, across) => ({
        reference: reference(row + down, column + across),
        value: cellValue(cell),
      }))
    );
}
