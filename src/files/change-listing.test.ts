// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { expect, test } from "vitest";
import { changeListing } from "./change-listing";

/** A listing that lands when the test says so. */
function held() {
  const landing: (() => void)[] = [];
  let started = 0;
  const list = () => {
    started += 1;
    return new Promise<void>((r) => landing.push(r));
  };
  const land = async () => {
    landing.shift()!();
    await new Promise((r) => setTimeout(r, 0));
  };
  return { list, land, started: () => started, waiting: () => landing.length };
}

test("changes_during_a_listing_wait_for_it_and_are_listed_once_after", async () => {
  const h = held();
  const changed = changeListing(h.list, () => true);
  changed();
  changed();
  changed();
  expect(h.started()).toBe(1);
  await h.land();
  expect(h.started()).toBe(2);
  await h.land();
  expect(h.started()).toBe(2);
  expect(h.waiting()).toBe(0);
});

test("a_change_after_the_listing_landed_lists_again", async () => {
  const h = held();
  const changed = changeListing(h.list, () => true);
  changed();
  await h.land();
  changed();
  expect(h.started()).toBe(2);
});

test("nothing_more_is_listed_once_the_folder_is_not_wanted", async () => {
  const h = held();
  let wanted = true;
  const changed = changeListing(h.list, () => wanted);
  changed();
  changed();
  wanted = false;
  await h.land();
  expect(h.started()).toBe(1);
});

test("a_failed_listing_still_lets_the_next_change_list", async () => {
  let started = 0;
  const changed = changeListing(
    () => {
      started += 1;
      return Promise.reject(new Error("no"));
    },
    () => true
  );
  changed();
  await new Promise((r) => setTimeout(r, 0));
  changed();
  expect(started).toBe(2);
});
