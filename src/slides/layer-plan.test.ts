// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { expect, test } from "vitest";
import type { SlideBox, SlideLayer } from "../ipc";
import { fitFactor, satisfies, uprightPart, wantsOf, type Want } from "./layer-plan";

const layer = (over: Partial<SlideLayer> = {}): SlideLayer => ({
  id: 3,
  revision: 1,
  rect: [100, 100, 200, 100],
  bounds: [100, 100, 200, 100],
  rotation: 0,
  flip: [false, false],
  kind: "shape",
  name: "",
  alt: "",
  ...over,
});

const rounded = (box: SlideBox | null) => box?.map((n) => Math.round(n * 1000) / 1000);
const ALL: SlideBox = [0, 0, 960, 540];

test("a_turned_layer_shows_the_part_that_the_view_turns_back_onto", () => {
  // A quarter turn about (200, 150): the slide's right half of the turned box is the upright
  // box's top half, since clockwise takes the top to the right.
  const turned = layer({ rotation: 90 });
  expect(rounded(uprightPart(turned, [200, 0, 300, 540]))).toEqual([100, 100, 200, 50]);
});

test("a_mirrored_layer_shows_the_mirrored_part", () => {
  // Mirrored left to right about x = 200: what is seen on the left is the upright right half.
  const flipped = layer({ flip: [true, false] });
  expect(rounded(uprightPart(flipped, [0, 0, 200, 540]))).toEqual([200, 100, 100, 100]);
});

test("a_layer_the_view_does_not_reach_is_not_asked_for", () => {
  expect(wantsOf(layer(), [0, 0, 50, 50], [0, 0, 60, 60], 2)).toEqual([]);
});

test("a_layer_too_large_to_draw_whole_is_asked_for_in_the_parts_around_the_view", () => {
  const huge = layer({ rect: [0, 0, 960, 540], bounds: [0, 0, 960, 540] });
  // 960 x 540 at 8 pixels a point is 33 million pixels, over what one picture may be.
  const wants = wantsOf(huge, [0, 0, 100, 100], [0, 0, 150, 150], 8);
  expect(wants.map((w) => w.area)).toEqual([
    [0, 0, 100, 100],
    [0, 0, 150, 150],
  ]);
  // At 2 pixels a point it is 2 million: the part in view first, then the whole.
  const small = wantsOf(huge, [0, 0, 100, 100], [0, 0, 150, 150], 2);
  expect(small.map((w) => w.area)).toEqual([[0, 0, 100, 100], null]);
});

test("a_held_picture_answers_only_for_its_revision_scale_and_area", () => {
  const want: Want = { layer: 3, revision: 2, scale: 2, area: [10, 10, 20, 20] };
  const held = { revision: 2, scale: 2, area: null };
  expect(satisfies(held, want)).toBe(true);
  expect(satisfies({ ...held, revision: 1 }, want)).toBe(false);
  expect(satisfies({ ...held, scale: 1 }, want)).toBe(false);
  expect(satisfies({ ...held, area: [0, 0, 30, 30] }, want)).toBe(true);
  expect(satisfies({ ...held, area: [0, 0, 15, 30] }, want)).toBe(false);
  expect(satisfies({ ...held, area: [0, 0, 30, 30] }, { ...want, area: null })).toBe(false);
  expect(uprightPart(layer(), ALL)).toEqual([100, 100, 200, 100]);
});

test("the_slide_fits_by_the_tighter_of_its_width_and_height", () => {
  // 960 x 540 points are 1280 x 720 CSS pixels at 100%, inside margins of 16.
  expect(fitFactor(960, 540, { width: 672, height: 2000 })).toBeCloseTo(0.5, 9);
  expect(fitFactor(960, 540, { width: 4000, height: 392 })).toBeCloseTo(0.5, 9);
});
