// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { MarkdownPreviewHandle } from "./MarkdownPreview";
import {
  closePreviewFind,
  findInMarkdown,
  openPreviewFind,
  registerMarkdownFind,
  setPreviewOption,
  setPreviewQuery,
  stepPreviewFind,
  usePreviewFind,
} from "./preview-find";

/** A promise and the function that settles it, for answers that arrive in a chosen order. */
function later<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

let handle: {
  find: ReturnType<typeof vi.fn>;
  findStep: ReturnType<typeof vi.fn>;
  findClear: ReturnType<typeof vi.fn>;
};
const find = vi.fn();
let off: () => void;
const state = () => usePreviewFind.getState().byTab.t1!;
const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  usePreviewFind.setState({ byTab: {} });
  handle = {
    find: vi.fn(async () => ({ total: 3 })),
    findStep: vi.fn(async (step: number) => ({ current: step === 1 ? 1 : 3, total: 3 })),
    findClear: vi.fn(async () => undefined),
  };
  find.mockReset();
  off = registerMarkdownFind("t1", {
    preview: () => handle as unknown as MarkdownPreviewHandle,
    find,
  });
});
afterEach(() => off());

test("ctrl_f_goes_to_the_editors_find_and_nowhere_without_one", () => {
  expect(findInMarkdown("t1")).toBe(true);
  expect(find).toHaveBeenCalledTimes(1);
  expect(findInMarkdown("other")).toBe(false);
});

test("a_question_marks_the_matches_and_shows_the_first", async () => {
  openPreviewFind("t1");
  expect(state()).toMatchObject({ open: true, focus: 1 });
  setPreviewQuery("t1", "kern");
  await settle();
  expect(handle.find).toHaveBeenCalledWith("kern", { matchCase: false, wholeWord: false });
  expect(handle.findStep).toHaveBeenCalledWith(1);
  expect(state()).toMatchObject({ total: 3, current: 1 });
  setPreviewOption("t1", "wholeWord", true);
  await settle();
  expect(handle.find).toHaveBeenLastCalledWith("kern", { matchCase: false, wholeWord: true });
  await stepPreviewFind("t1", -1);
  expect(state().current).toBe(3);
});

test("an_answer_to_an_older_question_is_dropped", async () => {
  const first = later<{ total: number }>();
  handle.find.mockImplementationOnce(() => first.promise);
  openPreviewFind("t1");
  setPreviewQuery("t1", "a");
  handle.find.mockResolvedValueOnce({ total: 0 });
  setPreviewQuery("t1", "ab");
  await settle();
  expect(state()).toMatchObject({ query: "ab", total: 0, current: 0 });
  first.resolve({ total: 9 });
  await settle();
  expect(state().total).toBe(0);
});

test("an_empty_question_clears_the_marks_and_closing_keeps_the_question", async () => {
  openPreviewFind("t1");
  setPreviewQuery("t1", "kern");
  await settle();
  setPreviewQuery("t1", "");
  await settle();
  expect(handle.findClear).toHaveBeenCalled();
  expect(state()).toMatchObject({ total: null, current: 0 });
  setPreviewQuery("t1", "kern");
  await settle();
  handle.findClear.mockClear();
  closePreviewFind("t1");
  expect(handle.findClear).toHaveBeenCalledTimes(1);
  expect(state()).toMatchObject({ open: false, query: "kern" });
  // Opened again, the kept question is searched at once.
  handle.find.mockClear();
  openPreviewFind("t1");
  await settle();
  expect(handle.find).toHaveBeenCalledWith("kern", expect.anything());
});

test("a_page_that_cannot_answer_shows_no_count", async () => {
  handle.find.mockResolvedValueOnce(null);
  openPreviewFind("t1");
  setPreviewQuery("t1", "x");
  await settle();
  expect(state()).toMatchObject({ total: null, current: 0 });
});
