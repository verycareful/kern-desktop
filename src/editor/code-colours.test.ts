// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { EditorView } from "@codemirror/view";
import type { WireSpan } from "../ipc";
import { codeColours, COLOUR_PAUSE_MS, spanDecorations } from "./code-colours";

/** The text of each coloured mark in the view, with its class. */
function coloured(view: EditorView): string[] {
  return [...view.contentDOM.querySelectorAll("[class^='tok-']")].map(
    (e) => `${e.className}:${e.textContent ?? ""}`
  );
}

describe("codeColours", () => {
  let view: EditorView | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    view?.destroy();
    view = undefined;
    vi.useRealTimers();
  });

  test("colours_the_text_with_kernkrafts_classes", async () => {
    const highlight = vi.fn(async (): Promise<WireSpan[]> => [
      { start: 0, end: 2, class: "keyword" },
      { start: 3, end: 4, class: "function" },
    ]);
    view = new EditorView({ doc: "fn a() {}", extensions: codeColours("rust", highlight) });
    await vi.advanceTimersByTimeAsync(0);
    expect(highlight).toHaveBeenCalledWith("rust", "fn a() {}", 0, 9);
    expect(coloured(view)).toEqual(["tok-keyword:fn", "tok-function:a"]);
  });

  test("drops_an_answer_for_text_that_has_changed_since", async () => {
    let answer: (spans: WireSpan[]) => void = () => {};
    const highlight = vi.fn(
      () =>
        new Promise<WireSpan[]>((resolve) => {
          answer = resolve;
        })
    );
    view = new EditorView({ doc: "fn a() {}", extensions: codeColours("rust", highlight) });
    await vi.advanceTimersByTimeAsync(0);
    const first = answer;
    view.dispatch({ changes: { from: 0, insert: "  " } });
    first([{ start: 0, end: 2, class: "keyword" }]);
    await vi.advanceTimersByTimeAsync(0);
    expect(coloured(view)).toEqual([]);
    await vi.advanceTimersByTimeAsync(COLOUR_PAUSE_MS);
    answer([{ start: 2, end: 4, class: "keyword" }]);
    await vi.advanceTimersByTimeAsync(0);
    expect(coloured(view)).toEqual(["tok-keyword:fn"]);
  });

  test("keeps_the_colours_shown_when_a_call_fails", async () => {
    const highlight = vi
      .fn<() => Promise<WireSpan[]>>()
      .mockResolvedValueOnce([{ start: 0, end: 2, class: "keyword" }])
      .mockRejectedValueOnce(new Error("gone"));
    view = new EditorView({ doc: "fn a() {}", extensions: codeColours("rust", highlight) });
    await vi.advanceTimersByTimeAsync(0);
    view.dispatch({ changes: { from: 9, insert: "\n" } });
    await vi.advanceTimersByTimeAsync(COLOUR_PAUSE_MS);
    expect(highlight).toHaveBeenCalledTimes(2);
    expect(coloured(view)).toEqual(["tok-keyword:fn"]);
  });
});

describe("spanDecorations", () => {
  test("cuts_spans_to_the_text_and_skips_empty_ones", () => {
    const set = spanDecorations(
      [
        { start: 0, end: 2, class: "keyword" },
        { start: 3, end: 3, class: "string" },
        { start: 4, end: 99, class: "comment" },
      ],
      6
    );
    const found: string[] = [];
    set.between(0, 6, (from, to) => {
      found.push(`${from}-${to}`);
    });
    expect(found).toEqual(["0-2", "4-6"]);
  });
});
