// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { expect, test } from "vitest";
import type { WirePath } from "../ipc";
import { renamedTo } from "./follow-rename";

const p = (v: string): WirePath => ({ k: "Utf8", v });
const A = p("/home/a/a.txt");
const B = p("/home/a/b.txt");
const C = p("/home/a/c.txt");
const ev = (renamed?: [WirePath, WirePath][], renamed_overflow?: boolean) => ({
  key: "doc:t1",
  renamed,
  renamed_overflow,
});

test("renames_of_other_files_leave_the_path_where_it_is", () => {
  expect(renamedTo(A, ev([[B, C]]))).toBeNull();
  expect(renamedTo(A, ev())).toBeNull();
});

test("a_chain_of_renames_is_followed_in_the_order_it_happened", () => {
  expect(renamedTo(A, ev([[A, B]]))).toEqual(B);
  expect(
    renamedTo(
      A,
      ev([
        [A, B],
        [B, C],
      ])
    )
  ).toEqual(C);
  // The later pair names a file that was at C before A got there: it is not the document.
  expect(
    renamedTo(
      A,
      ev([
        [C, B],
        [A, C],
      ])
    )
  ).toEqual(C);
});

test("a_file_renamed_away_and_back_stays_where_it_is", () => {
  expect(
    renamedTo(
      A,
      ev([
        [A, B],
        [B, A],
      ])
    )
  ).toBeNull();
});

test("renames_past_what_one_event_holds_are_not_followed", () => {
  expect(renamedTo(A, ev([[A, B]], true))).toBeNull();
});
