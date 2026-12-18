// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { describe, expect, test } from "vitest";
import type { PdfLeftOut } from "../ipc";
import { leftOutText, mergeLeftOut } from "./left-out";

const unavailable = (font: string): PdfLeftOut => ({
  kind: "font_unavailable",
  resource: font,
  base_font: null,
});
const missing = (font: string): PdfLeftOut => ({
  kind: "glyph_missing",
  resource: font,
  base_font: null,
});

describe("mergeLeftOut", () => {
  test("names_each_font_once_per_kind_in_the_order_first_met", () => {
    const merged = mergeLeftOut(
      [unavailable("F1"), missing("F2")],
      [missing("F2"), unavailable("F3"), unavailable("F1")]
    );
    expect(merged).toEqual([unavailable("F1"), missing("F2"), unavailable("F3")]);
  });

  test("keeps_one_font_under_both_kinds", () => {
    expect(mergeLeftOut([unavailable("F1")], [missing("F1")])).toEqual([
      unavailable("F1"),
      missing("F1"),
    ]);
  });

  test("leaves_the_first_list_as_it_was", () => {
    const into = [unavailable("F1")];
    mergeLeftOut(into, [missing("F2")]);
    expect(into).toEqual([unavailable("F1")]);
  });
});

describe("leftOutText", () => {
  test("one_font_with_no_face", () => {
    expect(leftOutText([unavailable("F1")])).toBe(
      "Some text on this page is not shown: no font for F1."
    );
  });

  test("several_fonts_with_no_face", () => {
    expect(leftOutText([unavailable("F1"), unavailable("F2"), unavailable("F3")])).toBe(
      "Some text on this page is not shown: no font for F1, F2, and F3."
    );
  });

  test("one_font_missing_glyphs", () => {
    expect(leftOutText([missing("F2")])).toBe(
      "Some text on this page is not shown: F2 has no shape for some characters."
    );
  });

  test("two_fonts_missing_glyphs", () => {
    expect(leftOutText([missing("F2"), missing("F4")])).toBe(
      "Some text on this page is not shown: F2 and F4 have no shape for some characters."
    );
  });

  test("both_kinds_in_one_note", () => {
    expect(leftOutText([missing("F2"), unavailable("F1")])).toBe(
      "Some text on this page is not shown: no font for F1; F2 has no shape for some characters."
    );
  });
});
