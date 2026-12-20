// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { describe, expect, test } from "vitest";
import { EditorState, type Extension } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import { languageFor, loadLanguage } from "./language";
import {
  allDiagnostics,
  diagnosticsSource,
  parserDiagnostics,
  setExternalDiagnostics,
  SYNTAX_ERROR,
  type EditorDiagnostic,
} from "./diagnostics";

// The cases of the design's section 7.1 (the lezer survey of 2026-11-27): where each parser marks
// a broken file, and that a valid file of each language gives nothing.

async function parsed(name: string, doc: string, extra: Extension = []): Promise<EditorState> {
  const ext = await loadLanguage(languageFor(name)!);
  const state = EditorState.create({ doc, extensions: [ext, extra] });
  ensureSyntaxTree(state, doc.length, 5000);
  return state;
}

/** Each diagnostic as its line and underlined text. */
function marks(state: EditorState, list: EditorDiagnostic[]) {
  return list.map((d) => ({
    line: state.doc.lineAt(d.from).number,
    text: state.sliceDoc(d.from, d.to),
  }));
}

async function errorsIn(name: string, doc: string) {
  const state = await parsed(name, doc);
  const list = parserDiagnostics(state);
  for (const d of list) {
    expect(d.message).toBe(SYNTAX_ERROR);
    expect(d.source).toBe("parser");
    expect(d.to).toBeGreaterThan(d.from);
  }
  return marks(state, list);
}

describe("parserDiagnostics", () => {
  test("Rust: a missing semicolon is marked on the next statement, line 3", async () => {
    expect(await errorsIn("a.rs", "fn main() {\n    let x = 1\n    let y = 2;\n}\n")).toEqual([
      { line: 3, text: "let" },
    ]);
  });

  test("Rust: a missing closing brace at the end widens back to the last character", async () => {
    expect(await errorsIn("a.rs", "fn main() {\n    let x = 1;\n")).toEqual([
      { line: 2, text: ";" },
    ]);
  });

  test("Rust: a type error is valid syntax and is not found", async () => {
    expect(await errorsIn("a.rs", 'fn main() {\n    let x: u8 = "s";\n}\n')).toEqual([]);
  });

  test("Python: a missing colon is marked at the end of its line", async () => {
    expect(await errorsIn("a.py", "def f(x)\n    return x\n")).toEqual([{ line: 1, text: ")" }]);
  });

  test("Python: a bad indent is marked on the statement", async () => {
    const doc = "def f(x):\n    if x:\n        return 1\n      return 2\n";
    expect(await errorsIn("a.py", doc)).toEqual([{ line: 4, text: "return" }]);
  });

  test("Python: an unclosed parenthesis is found", async () => {
    expect(await errorsIn("a.py", "print((1, 2)\n")).toHaveLength(1);
  });

  test("JSON, JavaScript and C++ errors are found", async () => {
    expect(await errorsIn("a.json", '{"a": 1,, "b": 2}\n')).toEqual([{ line: 1, text: "," }]);
    expect((await errorsIn("a.js", "function f( {\n  return 1;\n}\n")).length).toBeGreaterThan(0);
    expect(await errorsIn("a.cpp", "int main() {\n  int x = 1\n  return x;\n}\n")).toEqual([
      { line: 3, text: "return" },
    ]);
  });

  test("valid files give no errors", async () => {
    expect(await errorsIn("a.rs", "fn main() {\n    let x = 1;\n}\n")).toEqual([]);
    expect(await errorsIn("a.py", "def f(x):\n    return x\n")).toEqual([]);
    expect(await errorsIn("a.json", '{"a": [1, 2]}\n')).toEqual([]);
    expect(await errorsIn("a.js", "const a = 1;\n")).toEqual([]);
    expect(await errorsIn("a.cpp", "int main() { return 0; }\n")).toEqual([]);
  });

  test("an error after an emoji is underlined on whole characters", async () => {
    const marked = await errorsIn("a.rs", 'fn main() {\n    let s = "😄" let y = 2;\n}\n');
    expect(marked).toEqual([{ line: 2, text: "let" }]);
  });

  test("a parser that marks one place several times gives one diagnostic", async () => {
    const state = await parsed("a.js", "function f( {\n  return 1;\n}\n");
    const list = parserDiagnostics(state);
    const keys = list.map((d) => `${d.from}:${d.to}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  test("a file with no language, or no text, gives none", () => {
    expect(parserDiagnostics(EditorState.create({ doc: "fn main() {" }))).toEqual([]);
    expect(parserDiagnostics(EditorState.create({ doc: "" }))).toEqual([]);
  });
});

describe("external lists", () => {
  const ext = (from: number, to: number, source: "kernkraft" | "markdown"): EditorDiagnostic => ({
    from,
    to,
    message: `${source} at ${from}`,
    source,
  });

  test("a list replaces the one of its source and keeps the others", async () => {
    let state = await parsed("notes.md", "# A\n\n![x](x.png)\n", diagnosticsSource());
    state = state.update({
      effects: setExternalDiagnostics.of({ source: "markdown", list: [ext(5, 16, "markdown")] }),
    }).state;
    state = state.update({
      effects: setExternalDiagnostics.of({ source: "markdown", list: [ext(0, 3, "markdown")] }),
    }).state;
    expect(allDiagnostics(state).map((d) => d.message)).toEqual(["markdown at 0"]);
  });

  test("a list moves with the text as it is edited", async () => {
    let state = await parsed("notes.md", "# A\n\nbad\n", diagnosticsSource());
    state = state.update({
      effects: setExternalDiagnostics.of({ source: "markdown", list: [ext(5, 8, "markdown")] }),
    }).state;
    state = state.update({ changes: { from: 0, insert: "xx" } }).state;
    const [d] = allDiagnostics(state);
    expect(state.sliceDoc(d!.from, d!.to)).toBe("bad");
  });

  test("a list past the end of the text is clamped, so later edits still map it", async () => {
    let state = await parsed("notes.md", "abc", diagnosticsSource());
    state = state.update({
      effects: setExternalDiagnostics.of({ source: "markdown", list: [ext(2, 9, "markdown")] }),
    }).state;
    const [d] = allDiagnostics(state);
    expect([d!.from, d!.to]).toEqual([2, 3]);
    expect(() => state.update({ changes: { from: 0, to: 3 } })).not.toThrow();
  });

  test("the backend's exact errors replace the parser's", async () => {
    let state = await parsed("a.json", '{"a": 1,, "b": 2}\n', diagnosticsSource());
    expect(allDiagnostics(state).map((d) => d.source)).toEqual(["parser"]);
    state = state.update({
      effects: setExternalDiagnostics.of({ source: "kernkraft", list: [ext(8, 9, "kernkraft")] }),
    }).state;
    expect(allDiagnostics(state).map((d) => d.source)).toEqual(["kernkraft"]);
    // An empty exact list says the file is valid: the parser's marks stay away too.
    state = state.update({
      effects: setExternalDiagnostics.of({ source: "kernkraft", list: [] }),
    }).state;
    expect(allDiagnostics(state)).toEqual([]);
  });
});
