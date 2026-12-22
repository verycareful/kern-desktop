// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, renderHook } from "@testing-library/react";
import { Text } from "@codemirror/state";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { WirePath, WireRendered } from "../ipc";

const ipc = vi.hoisted(() => ({ markdownRender: vi.fn() }));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));

import { problemDiagnostics, RENDER_PAUSE_MS, useRendered } from "./useRendered";

const PATH: WirePath = { k: "Utf8", v: "/home/a/notes.md" };
const doc = (s: string) => Text.of(s.split("\n"));
const rendered = (body: string): WireRendered => ({
  body,
  has_math: false,
  has_code: false,
  has_mermaid: false,
  problems: [],
});

/** A promise and the functions that settle it, for answers that arrive in a chosen order. */
function later<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.useFakeTimers();
  ipc.markdownRender.mockReset();
});
afterEach(() => vi.useRealTimers());

describe("useRendered", () => {
  test("the_first_render_runs_at_once_and_later_ones_after_the_pause", async () => {
    ipc.markdownRender.mockImplementation(async (_p, s: string) => rendered(`<p>${s}</p>`));
    const { result, rerender } = renderHook(({ d }) => useRendered(PATH, d), {
      initialProps: { d: doc("a") },
    });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.rendered?.body).toBe("<p>a</p>");
    rerender({ d: doc("ab") });
    await act(() => vi.advanceTimersByTimeAsync(RENDER_PAUSE_MS - 1));
    expect(ipc.markdownRender).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(ipc.markdownRender).toHaveBeenLastCalledWith(PATH, "ab");
    expect(result.current.rendered?.body).toBe("<p>ab</p>");
  });

  test("typing_within_the_pause_renders_once", async () => {
    ipc.markdownRender.mockImplementation(async (_p, s: string) => rendered(s));
    const { rerender } = renderHook(({ d }) => useRendered(PATH, d), {
      initialProps: { d: doc("a") },
    });
    await act(() => vi.advanceTimersByTimeAsync(0));
    for (const s of ["ab", "abc", "abcd"]) {
      rerender({ d: doc(s) });
      await act(() => vi.advanceTimersByTimeAsync(RENDER_PAUSE_MS / 3));
    }
    await act(() => vi.advanceTimersByTimeAsync(RENDER_PAUSE_MS));
    expect(ipc.markdownRender.mock.calls.map((c) => c[1])).toEqual(["a", "abcd"]);
  });

  test("a_first_render_that_fails_does_not_take_the_pause_away", async () => {
    ipc.markdownRender.mockRejectedValue({
      kind: "Io",
      message: "gone",
      path: null,
      details: null,
    });
    const { result, rerender } = renderHook(({ d }) => useRendered(PATH, d), {
      initialProps: { d: doc("a") },
    });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(result.current.error?.message).toBe("gone");
    for (const s of ["ab", "abc", "abcd"]) {
      rerender({ d: doc(s) });
      await act(() => vi.advanceTimersByTimeAsync(RENDER_PAUSE_MS / 3));
    }
    expect(ipc.markdownRender).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(RENDER_PAUSE_MS));
    expect(ipc.markdownRender.mock.calls.map((c) => c[1])).toEqual(["a", "abcd"]);
  });

  test("a_render_comes_with_the_text_it_was_made_from", async () => {
    ipc.markdownRender.mockImplementation(async (_p, s: string) => rendered(s));
    const first = doc("a");
    const { result, rerender } = renderHook(({ d }) => useRendered(PATH, d), {
      initialProps: { d: first },
    });
    await act(() => vi.advanceTimersByTimeAsync(0));
    rerender({ d: doc("ab") });
    expect(result.current).toMatchObject({ rendered: { body: "a" }, source: first });
  });

  test("stale_render_is_dropped", async () => {
    const first = later<WireRendered>();
    const second = later<WireRendered>();
    ipc.markdownRender.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const { result, rerender } = renderHook(({ d }) => useRendered(PATH, d), {
      initialProps: { d: doc("old") },
    });
    await act(() => vi.advanceTimersByTimeAsync(0));
    rerender({ d: doc("new") });
    await act(() => vi.advanceTimersByTimeAsync(RENDER_PAUSE_MS));
    expect(ipc.markdownRender).toHaveBeenCalledTimes(2);
    // The newer render answers first, the older one last: the older answer is not shown.
    await act(async () => second.resolve(rendered("new")));
    await act(async () => first.resolve(rendered("old")));
    expect(result.current.rendered?.body).toBe("new");
  });

  test("a_render_error_is_shown_and_the_last_render_stays", async () => {
    ipc.markdownRender.mockResolvedValueOnce(rendered("good")).mockRejectedValueOnce({
      kind: "Io",
      message: "the folder is gone",
      path: null,
      details: null,
    });
    const { result, rerender } = renderHook(({ d }) => useRendered(PATH, d), {
      initialProps: { d: doc("a") },
    });
    await act(() => vi.advanceTimersByTimeAsync(0));
    rerender({ d: doc("b") });
    await act(() => vi.advanceTimersByTimeAsync(RENDER_PAUSE_MS));
    expect(result.current.error?.kind).toBe("Io");
    expect(result.current.rendered?.body).toBe("good");
  });

  test("nothing_is_rendered_without_a_path_or_a_text", async () => {
    renderHook(() => useRendered(null, doc("a")));
    renderHook(() => useRendered(PATH, null));
    await act(() => vi.advanceTimersByTimeAsync(RENDER_PAUSE_MS));
    expect(ipc.markdownRender).not.toHaveBeenCalled();
  });
});

describe("problemDiagnostics", () => {
  const text = doc("# Title\n\n![x](x.png)\n\nend");

  test("a_problem_covers_its_lines", () => {
    const [d] = problemDiagnostics(text, [
      { lines: [3, 3], kind: "image_missing", message: "x.png was not found" },
    ]);
    expect(text.sliceString(d!.from, d!.to)).toBe("![x](x.png)");
    expect(d).toMatchObject({ source: "markdown", message: "x.png was not found" });
  });

  test("lines_past_the_text_are_clamped_and_an_empty_line_still_marks_something", () => {
    const list = problemDiagnostics(text, [
      { lines: [9, 12], kind: "link_missing_file", message: "past" },
      { lines: [2, 2], kind: "front_matter", message: "empty line" },
    ]);
    expect(text.sliceString(list[0]!.from, list[0]!.to)).toBe("end");
    expect(list[1]!.to).toBeGreaterThan(list[1]!.from);
  });
});
