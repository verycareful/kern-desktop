// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { describe, expect, test } from "vitest";
import { EditorState } from "@codemirror/state";
import {
  allDiagnostics,
  diagnosticsSource,
  setExternalDiagnostics,
  type EditorDiagnostic,
} from "./diagnostics";

const parsed = async (_name: string, doc: string) =>
  EditorState.create({ doc, extensions: diagnosticsSource() });

describe("external lists", () => {
  const ext = (from: number, to: number, source: "kernkraft" | "markdown"): EditorDiagnostic => ({
    from,
    to,
    message: `${source} at ${from}`,
    source,
  });

  test("a list replaces the one of its source and keeps the others", async () => {
    let state = await parsed("notes.md", "# A\n\n![x](x.png)\n");
    state = state.update({
      effects: setExternalDiagnostics.of({ source: "markdown", list: [ext(5, 16, "markdown")] }),
    }).state;
    state = state.update({
      effects: setExternalDiagnostics.of({ source: "markdown", list: [ext(0, 3, "markdown")] }),
    }).state;
    expect(allDiagnostics(state).map((d) => d.message)).toEqual(["markdown at 0"]);
  });

  test("a list moves with the text as it is edited", async () => {
    let state = await parsed("notes.md", "# A\n\nbad\n");
    state = state.update({
      effects: setExternalDiagnostics.of({ source: "markdown", list: [ext(5, 8, "markdown")] }),
    }).state;
    state = state.update({ changes: { from: 0, insert: "xx" } }).state;
    const [d] = allDiagnostics(state);
    expect(state.sliceDoc(d!.from, d!.to)).toBe("bad");
  });

  test("a list past the end of the text is clamped, so later edits still map it", async () => {
    let state = await parsed("notes.md", "abc");
    state = state.update({
      effects: setExternalDiagnostics.of({ source: "markdown", list: [ext(2, 9, "markdown")] }),
    }).state;
    const [d] = allDiagnostics(state);
    expect([d!.from, d!.to]).toEqual([2, 3]);
    expect(() => state.update({ changes: { from: 0, to: 3 } })).not.toThrow();
  });

  test("an_empty_exact_list_clears_the_backends_marks", async () => {
    let state = await parsed("a.json", '{"a": 1,, "b": 2}\n');
    expect(allDiagnostics(state)).toEqual([]);
    state = state.update({
      effects: setExternalDiagnostics.of({ source: "kernkraft", list: [ext(8, 9, "kernkraft")] }),
    }).state;
    expect(allDiagnostics(state).map((d) => d.source)).toEqual(["kernkraft"]);
    // An empty exact list says the file is valid.
    state = state.update({
      effects: setExternalDiagnostics.of({ source: "kernkraft", list: [] }),
    }).state;
    expect(allDiagnostics(state)).toEqual([]);
  });
});
