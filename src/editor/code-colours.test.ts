// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { EditorView } from "@codemirror/view";
import type { WireError, WireSpan } from "../ipc";

const ipc = vi.hoisted(() => ({
  codeOpen: vi.fn(),
  codeEdit: vi.fn(),
  codeHighlight: vi.fn(),
  codeClose: vi.fn(),
}));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));

import {
  codeColours,
  colourOutcome,
  type ColourProblem,
  COLOUR_PAUSE_MS,
  MAX_CODE_UNITS,
  mergeColours,
  spanDecorations,
} from "./code-colours";
import { MAX_ASKS } from "./code-session";

/** Answers the code calls: the text opens and changes, and `highlight` colours it. */
function answerWith(highlight: () => Promise<WireSpan[]>) {
  let revision = 0;
  ipc.codeOpen
    .mockReset()
    .mockImplementation(async () => ({ handle: 1, revision: (revision = 0) }));
  ipc.codeEdit.mockReset().mockImplementation(async () => ++revision);
  ipc.codeHighlight
    .mockReset()
    .mockImplementation(async () => ({ spans: await highlight(), complete: true }));
  ipc.codeClose.mockReset().mockResolvedValue(null);
}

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
    answerWith(highlight);
    view = new EditorView({ doc: "fn a() {}", extensions: codeColours("rust") });
    await vi.advanceTimersByTimeAsync(0);
    expect(ipc.codeOpen).toHaveBeenCalledWith("rust", "fn a() {}");
    expect(ipc.codeHighlight).toHaveBeenCalledWith(1, 0, 0, 9);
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
    answerWith(highlight);
    view = new EditorView({ doc: "fn a() {}", extensions: codeColours("rust") });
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
    answerWith(highlight);
    view = new EditorView({ doc: "fn a() {}", extensions: codeColours("rust") });
    await vi.advanceTimersByTimeAsync(0);
    view.dispatch({ changes: { from: 9, insert: "\n" } });
    await vi.advanceTimersByTimeAsync(COLOUR_PAUSE_MS);
    expect(highlight).toHaveBeenCalledTimes(2);
    expect(coloured(view)).toEqual(["tok-keyword:fn"]);
  });
});

describe("colourOutcome", () => {
  test("is_told_why_a_call_failed_and_when_one_works_again", async () => {
    vi.useFakeTimers();
    const gone: WireError = { kind: "Ipc", message: "gone", path: null, details: null };
    const highlight = vi
      .fn(async (): Promise<WireSpan[]> => [])
      .mockRejectedValueOnce(gone)
      .mockResolvedValue([{ start: 0, end: 2, class: "keyword" }]);
    answerWith(highlight);
    const told: (ColourProblem | null)[] = [];
    const view = new EditorView({
      doc: "fn a() {}",
      extensions: [codeColours("rust"), colourOutcome.of((failure) => told.push(failure))],
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(told).toEqual([gone]);
    view.dispatch({ changes: { from: 9, insert: "\n" } });
    await vi.advanceTimersByTimeAsync(COLOUR_PAUSE_MS);
    expect(told).toEqual([gone, null]);
    expect(coloured(view)).toEqual(["tok-keyword:fn"]);
    view.destroy();
    vi.useRealTimers();
  });
});

describe("an answer that stops short", () => {
  const KEYWORD: WireSpan = { start: 0, end: 2, class: "keyword" };
  const FUNCTION: WireSpan = { start: 3, end: 4, class: "function" };
  let view: EditorView;
  let told: (ColourProblem | null)[];
  beforeEach(() => {
    vi.useFakeTimers();
    answerWith(async () => [KEYWORD, FUNCTION]);
    told = [];
  });
  afterEach(() => {
    view.destroy();
    vi.useRealTimers();
  });
  const open = () => {
    view = new EditorView({
      doc: "fn a() {}",
      extensions: [codeColours("rust"), colourOutcome.of((problem) => told.push(problem))],
    });
    return vi.advanceTimersByTimeAsync(0);
  };

  test("is_asked_for_again_until_it_is_whole", async () => {
    ipc.codeHighlight.mockResolvedValueOnce({ spans: [KEYWORD], complete: false });
    await open();
    await vi.advanceTimersByTimeAsync(COLOUR_PAUSE_MS);
    expect(ipc.codeHighlight).toHaveBeenCalledTimes(2);
    expect(coloured(view)).toEqual(["tok-keyword:fn", "tok-function:a"]);
    expect(told).toEqual([null]);
  });

  test("keeps_the_colours_past_it_and_is_told_after_a_few_asks", async () => {
    await open();
    ipc.codeHighlight.mockClear().mockResolvedValue({ spans: [KEYWORD], complete: false });
    view.dispatch({ changes: { from: 9, insert: "\n" } });
    await vi.advanceTimersByTimeAsync(COLOUR_PAUSE_MS * 10);
    expect(ipc.codeHighlight).toHaveBeenCalledTimes(MAX_ASKS);
    expect(coloured(view)).toEqual(["tok-keyword:fn", "tok-function:a"]);
    expect(told).toEqual([null, "partial"]);
  });
});

describe("codeColours, more", () => {
  let view: EditorView | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    view?.destroy();
    view = undefined;
    vi.useRealTimers();
  });

  test("keeps_at_most_one_call_in_flight", async () => {
    const answers: ((spans: WireSpan[]) => void)[] = [];
    const highlight = vi.fn(
      () =>
        new Promise<WireSpan[]>((resolve) => {
          answers.push(resolve);
        })
    );
    answerWith(highlight);
    view = new EditorView({ doc: "fn a() {}", extensions: codeColours("rust") });
    await vi.advanceTimersByTimeAsync(0);
    for (let i = 0; i < 3; i++) {
      view.dispatch({ changes: { from: 0, insert: " " } });
      await vi.advanceTimersByTimeAsync(COLOUR_PAUSE_MS);
    }
    expect(highlight).toHaveBeenCalledTimes(1);
    answers[0]!([]);
    await vi.advanceTimersByTimeAsync(COLOUR_PAUSE_MS);
    expect(highlight).toHaveBeenCalledTimes(2);
    answers[1]!([{ start: 3, end: 5, class: "keyword" }]);
    await vi.advanceTimersByTimeAsync(0);
    expect(coloured(view)).toEqual(["tok-keyword:fn"]);
  });

  test("a_view_closed_before_its_answer_takes_nothing", async () => {
    let answer: (spans: WireSpan[]) => void = () => {};
    const highlight = vi.fn(
      () =>
        new Promise<WireSpan[]>((resolve) => {
          answer = resolve;
        })
    );
    answerWith(highlight);
    const closing = new EditorView({
      doc: "fn a() {}",
      extensions: codeColours("rust"),
    });
    await vi.advanceTimersByTimeAsync(0);
    closing.destroy();
    answer([{ start: 0, end: 2, class: "keyword" }]);
    await vi.advanceTimersByTimeAsync(COLOUR_PAUSE_MS);
    expect(highlight).toHaveBeenCalledTimes(1);
  });

  test("a_text_past_the_limit_is_never_sent", async () => {
    const highlight = vi.fn(async (): Promise<WireSpan[]> => []);
    answerWith(highlight);
    view = new EditorView({
      doc: "x".repeat(MAX_CODE_UNITS + 1),
      extensions: codeColours("rust"),
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(ipc.codeOpen).not.toHaveBeenCalled();
    expect(highlight).not.toHaveBeenCalled();
  });

  test("the_same_language_gives_the_same_extension", () => {
    expect(codeColours("markdown")).toBe(codeColours("markdown"));
    expect(codeColours("rust")).not.toBe(codeColours("markdown"));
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

  test("leaves_out_a_span_that_overlaps_the_one_before", () => {
    const set = spanDecorations(
      [
        { start: 0, end: 4, class: "keyword" },
        { start: 2, end: 6, class: "string" },
        { start: 1, end: 2, class: "comment" },
      ],
      10
    );
    const found: string[] = [];
    set.between(0, 10, (from, to) => {
      found.push(`${from}-${to}`);
    });
    expect(found).toEqual(["0-4", "4-6"]);
  });

  test("a_mark_reaching_past_either_end_of_a_new_answer_keeps_its_outside_part", () => {
    const marks = (set: ReturnType<typeof spanDecorations>) => {
      const out: string[] = [];
      set.between(0, 100, (from, to, value) => {
        out.push(`${from}-${to}:${String(value.spec.class)}`);
      });
      return out;
    };
    // A comment shown from 0 to 60 and a string from 70 to 90; the new answer covers 40 to 80.
    const shown = spanDecorations(
      [
        { start: 0, end: 60, class: "comment" },
        { start: 70, end: 90, class: "string" },
      ],
      100
    );
    const merged = mergeColours(
      shown,
      40,
      80,
      [
        { start: 40, end: 60, class: "comment" },
        { start: 70, end: 80, class: "string" },
      ],
      100
    );
    expect(marks(merged)).toEqual([
      "0-40:tok-comment",
      "40-60:tok-comment",
      "70-80:tok-string",
      "80-90:tok-string",
    ]);
  });
});
