// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { linter, lintGutter, type Diagnostic } from "@codemirror/lint";
import { StateEffect, StateField, type EditorState, type Extension } from "@codemirror/state";
import type { ViewUpdate } from "@codemirror/view";

// Syntax errors in the editor, drawn by @codemirror/lint: an underline, a
// gutter marker and the message on hover. Every kind of error goes through
// the one lint source here:
// - "kernkraft": exact errors from the backend, for JSON, TOML, YAML and XML
//   and for the code files it parses (useSyntaxCheck.ts).
// - "markdown" and "preview": problems the renderer and the preview page
//   report for a Markdown file.
// Each list arrives through `setExternalDiagnostics`, which replaces the list
// of that source and keeps the others; each list then moves with the text as
// it is edited.
//
// lint's own keymap (lintKeymap: Ctrl+Shift+M, F8) is not installed: Kern's
// actions own those keys, so they stay rebindable.

export type DiagnosticSource = "kernkraft" | "markdown" | "preview";

export type EditorDiagnostic = {
  from: number;
  to: number;
  message: string;
  source: DiagnosticSource;
};

/**
 * How long the text must rest before the marks are drawn again, so that they do not come and go
 * under the hands of someone typing: @codemirror/lint's own default.
 */
export const LINT_DELAY_MS = 750;

/** Replaces the diagnostics of one source with `list`; null takes the source's list away. */
export const setExternalDiagnostics = StateEffect.define<{
  source: DiagnosticSource;
  list: EditorDiagnostic[] | null;
}>();

type External = Partial<Record<DiagnosticSource, EditorDiagnostic[]>>;

const externalField = StateField.define<External>({
  create: () => ({}),
  update(lists, tr) {
    let next = lists;
    if (tr.docChanged) {
      next = {};
      for (const [source, list] of Object.entries(lists) as [
        keyof External,
        EditorDiagnostic[],
      ][]) {
        next[source] = list.map((d) => mapThrough(d, tr.changes.mapPos.bind(tr.changes)));
      }
    }
    for (const e of tr.effects) {
      if (!e.is(setExternalDiagnostics)) continue;
      next = { ...next };
      // No list may hold a position past the end of the text, or the next edit's mapping
      // throws.
      if (e.value.list) next[e.value.source] = clampTo(e.value.list, tr.state.doc.length);
      else delete next[e.value.source];
    }
    return next;
  },
});

function clampTo(list: EditorDiagnostic[], length: number): EditorDiagnostic[] {
  return list.map((d) => {
    const from = Math.min(Math.max(d.from, 0), length);
    const to = Math.min(Math.max(d.to, from), length);
    return from === d.from && to === d.to ? d : { ...d, from, to };
  });
}

function mapThrough(d: EditorDiagnostic, map: (pos: number, assoc: number) => number) {
  const from = map(d.from, 1);
  return { ...d, from, to: Math.max(from, map(d.to, -1)) };
}

/** Every diagnostic of `state` that the lint source would give now, sorted. */
export function allDiagnostics(state: EditorState): EditorDiagnostic[] {
  const external = state.field(externalField, false) ?? {};
  return Object.values(external)
    .flat()
    .sort((a, b) => a.from - b.from || a.to - b.to);
}

const toLint = (d: EditorDiagnostic): Diagnostic => ({
  from: d.from,
  to: d.to,
  severity: "error",
  message: d.message,
  source: d.source,
});

const refresh = (u: ViewUpdate) =>
  u.transactions.some((tr) => tr.effects.some((e) => e.is(setExternalDiagnostics)));

/**
 * The outside lists alone, without the lint source. An editor that can turn its lint source off
 * keeps this outside that switch, so the lists sent while it was off are there when it comes back
 * on.
 */
export function externalDiagnostics(): Extension {
  return externalField;
}

/**
 * The lint source of the editor, with its gutter. It looks again after the text has rested for
 * LINT_DELAY_MS, and at once when a list arrives.
 */
export function diagnosticsSource(): Extension {
  return [
    externalField,
    linter((view) => allDiagnostics(view.state).map(toLint), {
      delay: LINT_DELAY_MS,
      needsRefresh: refresh,
    }),
    lintGutter(),
  ];
}
