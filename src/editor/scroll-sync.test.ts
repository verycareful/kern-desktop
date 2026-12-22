// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { beforeEach, expect, test, vi } from "vitest";
import { FOLLOW_QUIET_MS, ScrollSync } from "./scroll-sync";

let clock: number;
const text = vi.fn();
const preview = vi.fn();
let sync: ScrollSync;

beforeEach(() => {
  clock = 1000;
  text.mockReset();
  preview.mockReset();
  sync = new ScrollSync({ scrollText: text, scrollPreview: preview }, () => clock);
});

test("scrolling_the_text_to_line_40_brings_the_previews_line_40_to_the_top_and_back", () => {
  sync.textScrolled(40);
  expect(preview).toHaveBeenCalledWith(40);
  clock += FOLLOW_QUIET_MS + 1;
  sync.previewScrolled(12);
  expect(text).toHaveBeenCalledWith(12);
});

test("a_side_scrolled_to_follow_is_not_followed_back", () => {
  sync.textScrolled(40);
  // The preview's own scroll events from following, with lines near 40, are not the user's.
  sync.previewScrolled(39);
  sync.previewScrolled(40);
  clock += FOLLOW_QUIET_MS - 1;
  sync.previewScrolled(41);
  expect(text).not.toHaveBeenCalled();
  expect(preview).toHaveBeenCalledTimes(1);
});

test("the_same_line_again_moves_nothing_and_nonsense_is_ignored", () => {
  sync.textScrolled(5);
  sync.textScrolled(5);
  sync.textScrolled(0);
  sync.textScrolled(Number.NaN);
  expect(preview).toHaveBeenCalledTimes(1);
});

test("a_fraction_of_a_line_is_followed_so_a_long_paragraph_moves_smoothly", () => {
  sync.textScrolled(7.25);
  sync.textScrolled(7.5);
  expect(preview.mock.calls).toEqual([[7.25], [7.5]]);
});
