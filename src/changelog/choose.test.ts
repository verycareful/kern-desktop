// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { chooseReleases, compareLabels } from "./choose";
import type { Release } from "./convert";

const release = (version: string, empty = false): Release => ({
  version,
  date: "2026-12-01",
  time: "21:23 IST",
  sections: empty ? [] : [{ title: "Added", blocks: [] }],
});

const ALL = ["0.2.10.0", "0.2.9.0", "0.2.2.0", "0.2.1.2", "0.2.0.0"].map((v) => release(v));

const versions = (current: string, previous: string | null, all = ALL) => {
  const chosen = chooseReleases(all, current, previous);
  return chosen && chosen.map((r) => r.version);
};

test("labels_compare_part_by_part_as_numbers_a_missing_part_being_zero", () => {
  expect(compareLabels("0.2.10.0", "0.2.9.0")).toBeGreaterThan(0);
  expect(compareLabels("0.2.2.0", "0.2.2.0.0.0")).toBe(0);
  expect(compareLabels("0.2.2.0.0.1", "0.2.2.0")).toBeGreaterThan(0);
  expect(compareLabels("0.2.1.2", "0.2.2.0")).toBeLessThan(0);
});

test("everything_after_the_previous_version_up_to_the_current_one", () => {
  expect(versions("0.2.9.0", "0.2.0.0")).toEqual(["0.2.9.0", "0.2.2.0", "0.2.1.2"]);
});

test("a_previous_version_with_no_entry_of_its_own_still_bounds_the_range", () => {
  expect(versions("0.2.2.0", "0.2.1.5")).toEqual(["0.2.2.0"]);
});

test("without_a_record_the_current_version_alone", () => {
  expect(versions("0.2.9.0", null)).toEqual(["0.2.9.0"]);
});

test("nothing_to_show_after_the_same_version_or_a_downgrade", () => {
  expect(versions("0.2.2.0", "0.2.2.0")).toEqual([]);
  expect(versions("0.2.2.0", "0.2.9.0")).toEqual([]);
});

test("a_build_whose_version_has_no_entry_gives_null_so_nothing_is_recorded", () => {
  expect(versions("0.2.3.0", "0.2.0.0")).toBeNull();
  expect(versions("0.2.2.0.0.1", null)).toBeNull();
  expect(versions("0.2.2.0", "0.2.0.0", [release("0.2.2.0", true)])).toBeNull();
});

test("a_release_left_with_no_sections_is_not_listed", () => {
  const all = [release("0.3.0.0"), release("0.2.9.0", true), release("0.2.0.0")];
  expect(versions("0.3.0.0", "0.2.0.0", all)).toEqual(["0.3.0.0"]);
});
