// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, renderHook } from "@testing-library/react";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { ensureSyntaxTree } from "@codemirror/language";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { WireDiagnostic, WirePath } from "../ipc";

const ipc = vi.hoisted(() => ({ syntaxCheck: vi.fn(), codeCheck: vi.fn() }));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));

import { allDiagnostics, diagnosticsSource } from "./diagnostics";
import { languageFor, loadLanguage } from "./language";
import {
  CHECK_PAUSE_MS,
  codeErrorMessage,
  syntaxFormatFor,
  useSyntaxCheck,
} from "./useSyntaxCheck";

const p = (v: string): WirePath => ({ k: "Utf8", v });

describe("syntaxFormatFor", () => {
  test("the_four_formats_kernkraft_checks", () => {
    expect(syntaxFormatFor("/a/data.json")).toBe("json");
    expect(syntaxFormatFor("/a/Cargo.toml")).toBe("toml");
    expect(syntaxFormatFor("/a/ci.yml")).toBe("yaml");
    expect(syntaxFormatFor("/a/feed.xml")).toBe("xml");
  });

  test("json_with_comments_and_other_files_keep_the_parser", () => {
    expect(syntaxFormatFor("/a/settings.jsonc")).toBeNull();
    expect(syntaxFormatFor("/a/tsconfig.json")).toBeNull();
    expect(syntaxFormatFor("/a/tsconfig.node.json")).toBeNull();
    expect(syntaxFormatFor("/a/main.rs")).toBeNull();
    expect(syntaxFormatFor("/a/notes.md")).toBeNull();
  });
});

async function editorFor(name: string, doc: string): Promise<EditorView> {
  const ext = await loadLanguage(languageFor(name)!);
  const state = EditorState.create({ doc, extensions: [ext, diagnosticsSource()] });
  ensureSyntaxTree(state, doc.length, 5000);
  const view = new EditorView({ state, parent: document.body });
  return view;
}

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

  test("the_exact_errors_replace_the_parsers_once_the_text_rests", async () => {
    // A trailing comma after an emoji: kernkraft answers in UTF-16 code units, used as they are.
    const text = '{"😄": 1,}';
    view = await editorFor("data.json", text);
    ipc.syntaxCheck.mockResolvedValue([{ from: 9, to: 10, message: "key must be a string" }]);
    renderHook(() => useSyntaxCheck(view, p("/a/data.json")));
    expect(sources(view)).toEqual(["parser"]);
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
    renderHook(() => useSyntaxCheck(view, p("/a/data.json")));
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
    renderHook(() => useSyntaxCheck(view, p("/a/data.json")));
    await act(() => vi.advanceTimersByTimeAsync(CHECK_PAUSE_MS));
    // An edit React has not seen yet, as when CodeMirror flushes typed text outside an event:
    // the effect's cleanup has not run when the answer for the old text arrives.
    view.dispatch({ changes: { from: 2, to: 3 } });
    first.resolve([{ from: 3, to: 3, message: "at the end" }]);
    for (let i = 0; i < 5; i += 1) await Promise.resolve();
    expect(() => view!.dispatch({ changes: { from: 2, insert: "]" } })).not.toThrow();
    expect(allDiagnostics(view.state).map((d) => d.message)).not.toContain("at the end");
  });

  test("a_check_that_fails_leaves_the_parsers_marks", async () => {
    view = await editorFor("data.json", '{"a": 1,, "b": 2}');
    ipc.syntaxCheck.mockRejectedValue({ kind: "Ipc", message: "gone", path: null, details: null });
    renderHook(() => useSyntaxCheck(view, p("/a/data.json")));
    await act(() => vi.advanceTimersByTimeAsync(CHECK_PAUSE_MS));
    expect(sources(view)).toEqual(["parser"]);
  });

  test("a_file_kernkraft_does_not_check_is_never_sent", async () => {
    view = await editorFor("tsconfig.json", '{ "a": 1, // note\n}');
    renderHook(() => useSyntaxCheck(view, p("/a/tsconfig.json")));
    await act(() => vi.advanceTimersByTimeAsync(CHECK_PAUSE_MS * 2));
    expect(ipc.syntaxCheck).not.toHaveBeenCalled();
  });
});

describe("code files", () => {
  let view: EditorView | null = null;
  beforeEach(() => {
    vi.useFakeTimers();
    ipc.codeCheck.mockReset();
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
      state: EditorState.create({ doc: text, extensions: [diagnosticsSource()] }),
      parent: document.body,
    });
    ipc.codeCheck.mockResolvedValue([{ from: 21, to: 21, kind: "missing", symbol: ";" }]);
    renderHook(() => useSyntaxCheck(view, p("/a/main.rs"), "rust"));
    await act(() => vi.advanceTimersByTimeAsync(CHECK_PAUSE_MS));
    expect(ipc.codeCheck).toHaveBeenCalledWith("rust", text);
    expect(ipc.syntaxCheck).not.toHaveBeenCalled();
    const found = allDiagnostics(view.state);
    expect(found.map((d) => [d.from, d.message, d.source])).toEqual([
      [21, "Missing ;", "kernkraft"],
    ]);
  });

  test("a_check_format_wins_over_the_code_language", async () => {
    view = new EditorView({
      state: EditorState.create({ doc: "[]", extensions: [diagnosticsSource()] }),
      parent: document.body,
    });
    ipc.syntaxCheck.mockResolvedValue([]);
    renderHook(() => useSyntaxCheck(view, p("/a/data.json"), "json"));
    await act(() => vi.advanceTimersByTimeAsync(CHECK_PAUSE_MS));
    expect(ipc.syntaxCheck).toHaveBeenCalledWith("json", "[]");
    expect(ipc.codeCheck).not.toHaveBeenCalled();
  });
});
