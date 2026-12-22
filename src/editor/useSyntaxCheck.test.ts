// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, renderHook } from "@testing-library/react";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { WireDiagnostic } from "../ipc";

const ipc = vi.hoisted(() => ({
  syntaxCheck: vi.fn(),
  codeOpen: vi.fn(),
  codeCheck: vi.fn(),
  codeClose: vi.fn(),
}));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));

import { allDiagnostics, diagnosticsSource } from "./diagnostics";
import { MAX_CODE_UNITS } from "./code-colours";
import { codeSession, MAX_ASKS } from "./code-session";
import { CHECK_PAUSE_MS, codeErrorMessage, useSyntaxCheck, widen } from "./useSyntaxCheck";

async function editorFor(_name: string, doc: string): Promise<EditorView> {
  const state = EditorState.create({ doc, extensions: diagnosticsSource() });
  return new EditorView({ state, parent: document.body });
}

/** kernkraft's names for the files these tests check. */
const JSON_FILE = { id: "json", name: "JSON", syntax_format: "json" } as const;
const JSONC_FILE = { id: "json", name: "JSON", syntax_format: null };
const RUST_FILE = { id: "rust", name: "Rust", syntax_format: null };

function later<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => (resolve = res));
  return { promise, resolve };
}

const sources = (view: EditorView) => allDiagnostics(view.state).map((d) => d.source);

describe("useSyntaxCheck", () => {
  let view: EditorView | null = null;
  beforeEach(() => {
    vi.useFakeTimers();
    ipc.syntaxCheck.mockReset();
    ipc.codeCheck.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
    view?.destroy();
    view = null;
  });

  test("the_exact_errors_are_marked_once_the_text_rests", async () => {
    // A trailing comma after an emoji: kernkraft answers in UTF-16 code units, used as they are.
    const text = '{"😄": 1,}';
    view = await editorFor("data.json", text);
    ipc.syntaxCheck.mockResolvedValue([{ from: 9, to: 10, message: "key must be a string" }]);
    renderHook(() => useSyntaxCheck(view, JSON_FILE));
    expect(sources(view)).toEqual([]);
    await act(() => vi.advanceTimersByTimeAsync(CHECK_PAUSE_MS));
    expect(ipc.syntaxCheck).toHaveBeenCalledWith("json", text);
    const [d] = allDiagnostics(view.state);
    expect(d).toMatchObject({ source: "kernkraft", message: "key must be a string" });
    expect(view.state.sliceDoc(d!.from, d!.to)).toBe("}");
  });

  test("stale_check_is_dropped", async () => {
    view = await editorFor("data.json", "[1]");
    const first = later<WireDiagnostic[]>();
    const second = later<WireDiagnostic[]>();
    ipc.syntaxCheck.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    renderHook(() => useSyntaxCheck(view, JSON_FILE));
    await act(() => vi.advanceTimersByTimeAsync(CHECK_PAUSE_MS));
    act(() => view!.dispatch({ changes: { from: 2, insert: ",2" } }));
    await act(() => vi.advanceTimersByTimeAsync(CHECK_PAUSE_MS));
    expect(ipc.syntaxCheck.mock.calls.map((c) => c[1])).toEqual(["[1]", "[1,2]"]);
    // The answer for the newer text arrives first, then the stale one: only the newer counts.
    await act(async () => second.resolve([]));
    await act(async () => first.resolve([{ from: 0, to: 1, message: "stale" }]));
    expect(allDiagnostics(view.state)).toEqual([]);
  });

  test("an_answer_landing_before_react_sees_the_edit_is_dropped", async () => {
    view = await editorFor("data.json", "[1,");
    const first = later<WireDiagnostic[]>();
    ipc.syntaxCheck.mockReturnValueOnce(first.promise).mockResolvedValue([]);
    renderHook(() => useSyntaxCheck(view, JSON_FILE));
    await act(() => vi.advanceTimersByTimeAsync(CHECK_PAUSE_MS));
    // An edit React has not seen yet, as when CodeMirror flushes typed text outside an event:
    // the effect's cleanup has not run when the answer for the old text arrives.
    view.dispatch({ changes: { from: 2, to: 3 } });
    first.resolve([{ from: 3, to: 3, message: "at the end" }]);
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
    expect(() => view!.dispatch({ changes: { from: 2, insert: "]" } })).not.toThrow();
    expect(allDiagnostics(view.state).map((d) => d.message)).not.toContain("at the end");
  });

  test("a_check_that_fails_leaves_no_marks", async () => {
    view = await editorFor("data.json", '{"a": 1,, "b": 2}');
    ipc.syntaxCheck.mockRejectedValue({ kind: "Ipc", message: "gone", path: null, details: null });
    renderHook(() => useSyntaxCheck(view, JSON_FILE));
    await act(() => vi.advanceTimersByTimeAsync(CHECK_PAUSE_MS));
    expect(sources(view)).toEqual([]);
  });

  test("a_file_kernkraft_does_not_check_is_never_sent", async () => {
    view = await editorFor("tsconfig.json", '{ "a": 1, // note\n}');
    renderHook(() => useSyntaxCheck(view, JSONC_FILE));
    await act(() => vi.advanceTimersByTimeAsync(CHECK_PAUSE_MS * 2));
    expect(ipc.syntaxCheck).not.toHaveBeenCalled();
  });
});

describe("code files", () => {
  let view: EditorView | null = null;
  beforeEach(() => {
    vi.useFakeTimers();
    ipc.codeCheck.mockReset();
    ipc.codeOpen.mockReset().mockResolvedValue({ handle: 7, revision: 0 });
    ipc.codeClose.mockReset().mockResolvedValue(null);
    ipc.syntaxCheck.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
    view?.destroy();
    view = null;
  });

  test("errors_are_worded_by_their_kind_and_symbol", () => {
    expect(codeErrorMessage({ kind: "missing", symbol: ";" })).toBe("Missing ;");
    expect(codeErrorMessage({ kind: "unexpected", symbol: "let" })).toBe("Unexpected let");
  });

  test("a_code_language_is_checked_by_code_check_and_worded_here", async () => {
    const text = "fn main() { let x = 1 }\n";
    view = new EditorView({
      state: EditorState.create({
        doc: text,
        extensions: [codeSession("rust"), diagnosticsSource()],
      }),
      parent: document.body,
    });
    ipc.codeCheck.mockResolvedValue({
      errors: [{ from: 21, to: 21, kind: "missing", symbol: ";" }],
      complete: true,
    });
    renderHook(() => useSyntaxCheck(view, RUST_FILE));
    await act(() => vi.advanceTimersByTimeAsync(CHECK_PAUSE_MS));
    expect(ipc.codeOpen).toHaveBeenCalledWith("rust", text);
    expect(ipc.codeCheck).toHaveBeenCalledWith(7, 0);
    expect(ipc.syntaxCheck).not.toHaveBeenCalled();
    const found = allDiagnostics(view.state);
    expect(found.map((d) => [d.from, d.to, d.message, d.source])).toEqual([
      [20, 21, "Missing ;", "kernkraft"],
    ]);
  });

  test("a_check_that_stops_short_is_asked_for_again_and_then_told", async () => {
    view = new EditorView({
      state: EditorState.create({
        doc: "fn main() {}\n",
        extensions: [codeSession("rust"), diagnosticsSource()],
      }),
      parent: document.body,
    });
    const error = { from: 0, to: 2, kind: "unexpected", symbol: "fn" };
    ipc.codeCheck.mockResolvedValue({ errors: [error], complete: false });
    const onChecked = vi.fn();
    renderHook(() => useSyntaxCheck(view, RUST_FILE, onChecked));
    await act(() => vi.advanceTimersByTimeAsync(CHECK_PAUSE_MS));
    expect(ipc.codeCheck).toHaveBeenCalledTimes(MAX_ASKS);
    expect(onChecked.mock.calls).toEqual([[false]]);
    expect(allDiagnostics(view.state).map((d) => d.message)).toEqual(["Unexpected fn"]);
  });

  test("a_missing_error_marks_the_word_or_character_before_it", () => {
    expect(widen("let x = 1 }", 9, 9)).toEqual({ from: 8, to: 9 });
    expect(widen("foo(bar", 7, 7)).toEqual({ from: 4, to: 7 });
    expect(widen("a + )", 4, 4)).toEqual({ from: 2, to: 3 });
    expect(widen("\n)", 0, 0)).toEqual({ from: 0, to: 1 });
    expect(widen("x\n", 2, 2)).toEqual({ from: 1, to: 2 });
    expect(widen("abc", 1, 2)).toEqual({ from: 1, to: 2 });
  });

  test("a_text_past_the_size_cap_is_never_sent", async () => {
    view = new EditorView({
      state: EditorState.create({
        doc: "x".repeat(MAX_CODE_UNITS + 1),
        extensions: [codeSession("rust"), diagnosticsSource()],
      }),
      parent: document.body,
    });
    renderHook(() => useSyntaxCheck(view, RUST_FILE));
    await act(() => vi.advanceTimersByTimeAsync(CHECK_PAUSE_MS));
    expect(ipc.codeOpen).not.toHaveBeenCalled();
    expect(ipc.codeCheck).not.toHaveBeenCalled();
  });

  test("a_check_format_wins_over_the_code_language", async () => {
    view = new EditorView({
      state: EditorState.create({
        doc: "[]",
        extensions: [codeSession("rust"), diagnosticsSource()],
      }),
      parent: document.body,
    });
    ipc.syntaxCheck.mockResolvedValue([]);
    renderHook(() => useSyntaxCheck(view, JSON_FILE));
    await act(() => vi.advanceTimersByTimeAsync(CHECK_PAUSE_MS));
    expect(ipc.syntaxCheck).toHaveBeenCalledWith("json", "[]");
    expect(ipc.codeCheck).not.toHaveBeenCalled();
  });
});
