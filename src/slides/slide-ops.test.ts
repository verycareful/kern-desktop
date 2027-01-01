// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { expect, test } from "vitest";
import { movePlace, sectionOf } from "./slide-ops";

const DECK = [1, 2, 3, 4, 5];
const chosen = (...ids: number[]) => new Set(ids);

test("one_slide_moves_a_step_up_or_down", () => {
  expect(movePlace(DECK, chosen(3), "up")).toBe(1);
  expect(movePlace(DECK, chosen(3), "down")).toBe(3);
});

test("slides_apart_move_together_past_the_first_of_them", () => {
  // 2 and 4 go before 1: place 0 among the slides 1, 3 and 5 that stay.
  expect(movePlace(DECK, chosen(2, 4), "up")).toBe(0);
  expect(movePlace(DECK, chosen(2, 4), "bottom")).toBe(3);
});

test("a_move_that_changes_nothing_is_none", () => {
  expect(movePlace(DECK, chosen(1), "up")).toBeNull();
  expect(movePlace(DECK, chosen(5), "down")).toBeNull();
  expect(movePlace(DECK, chosen(1, 2), "top")).toBeNull();
  expect(movePlace(DECK, chosen(), "top")).toBeNull();
});

test("a_slide_names_its_section", () => {
  const sections = [
    { name: "Start", slides: [1, 2] },
    { name: "End", slides: [3] },
  ];
  expect(sectionOf(sections, 3)?.name).toBe("End");
  expect(sectionOf([], 3)).toBeUndefined();
});
