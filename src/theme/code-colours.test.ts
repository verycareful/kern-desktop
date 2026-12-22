// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { expect, test } from "vitest";
import { CODE_CONTRAST, CODE_HUES, codeColourCss, contrast, readableOn } from "./code-colours";

const rgbOf = (hex: string) =>
  [0, 2, 4].map((i) => parseInt(hex.slice(1 + i, 3 + i), 16)) as [number, number, number];

test("kerns_own_light_and_dark_backgrounds_take_the_tones_unchanged", () => {
  const light = codeColourCss({ scheme: "light", bg: "#ffffffff", text: "#17181cff" });
  const dark = codeColourCss({ scheme: "dark", bg: "#000000ff", text: "#ededf0ff" });
  for (const [kind, [l, d]] of Object.entries(CODE_HUES)) {
    expect(light).toContain(`--kern-code-${kind}:${l};`);
    expect(dark).toContain(`--kern-code-${kind}:${d};`);
  }
});

test("each_kind_has_its_own_colour_in_both_schemes", () => {
  const tones = Object.values(CODE_HUES);
  expect(new Set(tones.map(([l]) => l)).size).toBe(tones.length);
  expect(new Set(tones.map(([, d]) => d)).size).toBe(tones.length);
});

test("on_a_theme_background_where_a_tone_is_faint_it_is_mixed_toward_the_text_until_it_reads", () => {
  // A mid-grey dark theme: the dark comment tone is too close to it.
  const bg = "#5a5a5aff";
  const mixed = readableOn(CODE_HUES.comment[1], bg, "#ffffffff");
  expect(mixed).not.toBe(CODE_HUES.comment[1]);
  expect(contrast(rgbOf(mixed), rgbOf(bg))).toBeGreaterThanOrEqual(CODE_CONTRAST);
});

test("a_colour_that_is_not_hex_is_left_as_it_is", () => {
  expect(readableOn("#7a3bb0", "transparent", "#000")).toBe("#7a3bb0");
});
