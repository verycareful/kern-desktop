// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { expect, test } from "vitest";
import type { SlideLayer } from "../ipc";
import { handleAt, resized, snapped, turnedBy } from "./object-model";

const layer = (over: Partial<SlideLayer> = {}): SlideLayer => ({
  id: 1,
  revision: 1,
  rect: [0, 0, 200, 100],
  bounds: [0, 0, 200, 100],
  rotation: 0,
  flip: [false, false],
  kind: "shape",
  name: "Box",
  alt: "",
  ...over,
});

const free = { keep: false, centred: false };

test("shift_keeps_proportion_and_ctrl_the_centre", () => {
  const corner = [1, 1] as const;
  expect(resized(layer(), corner, [300, 100], free)).toEqual([0, 0, 300, 100]);
  expect(resized(layer(), corner, [300, 100], { ...free, keep: true })).toEqual([0, 0, 300, 150]);
  expect(resized(layer(), corner, [300, 100], { ...free, centred: true })).toEqual([
    -100, 0, 400, 100,
  ]);
  expect(resized(layer(), [-1, 0], [50, 999], free)).toEqual([50, 0, 150, 100]);
});

test("a_turned_box_keeps_its_far_side_where_it_is", () => {
  // Turned a quarter, the right side points down: widening it moves the middle down.
  const [x, y, w, h] = resized(layer({ rotation: 90 }), [1, 0], [300, 50], free);
  expect([w, h]).toEqual([300, 100]);
  expect(x + w / 2).toBeCloseTo(100);
  expect(y + h / 2).toBeCloseTo(100);
});

test("a_handle_is_taken_only_near_its_middle", () => {
  expect(handleAt([0, 0, 200, 100], [203, 97])).toEqual([1, 1]);
  expect(handleAt([0, 0, 200, 100], [60, 0])).toBeNull();
});

test("the_turning_handle_goes_round_the_middle_and_shift_steps_it", () => {
  const box = [0, 0, 200, 100] as const;
  expect(turnedBy([...box], [100, -18], [168, 50], false)).toBeCloseTo(90);
  expect(turnedBy([...box], [100, -18], [32, 50], false)).toBeCloseTo(-90);
  expect(turnedBy([...box], [100, -18], [112, -18], true)).toBe(15);
});

test("a_moved_box_snaps_its_side_or_middle_to_a_line_in_reach_and_else_to_the_grid", () => {
  const guides = [
    { vertical: true, at: 360 },
    { vertical: false, at: 100 },
  ];
  // The middle is 3 pt short of the upright line; no level line is in reach.
  expect(snapped([307, 200, 100, 50], guides, false)).toEqual({
    box: [310, 200, 100, 50],
    lines: [{ vertical: true, at: 360 }],
  });
  expect(snapped([20, 98, 100, 50], guides, false).box).toEqual([20, 100, 100, 50]);
  expect(snapped([20, 200, 100, 50], guides, true).box).toEqual([18, 198, 100, 50]);
});
