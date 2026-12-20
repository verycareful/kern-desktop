// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { syntaxTree } from "@codemirror/language";
import { linter, lintGutter, type Diagnostic } from "@codemirror/lint";
import { StateEffect, StateField, type EditorState, type Extension } from "@codemirror/state";
import type { ViewUpdate } from "@codemirror/view";

// Syntax errors in the editor, drawn by @codemirror/lint: an underline, a
// gutter marker and the message on hover. Every kind of error goes through
// the one lint source here:
// - "parser": where the language's lezer parser gave up, found by walking its
//   tree. It knows the place, not the cause, so the message is only "Syntax
//   error". Languages without a lezer tree (the legacy modes) give none.
// - "kernkraft": exact errors for JSON, TOML, YAML and XML from the backend;
//   once a list of these is set, it replaces the parser's for the file.
// - "markdown" and "preview": problems the renderer and the preview page
//   report for a Markdown file.
// Lists other than the parser's arrive through `setExternalDiagnostics`,
// which replaces the list of that source and keeps the others; each list then
// moves with the text as it is edited.
//
// lint's own keymap (lintKeymap: Ctrl+Shift+M, F8) is not installed: Kern's
// actions own those keys, so they stay rebindable.

export type DiagnosticSource = "parser" | "kernkraft" | "markdown" | "preview";

export type EditorDiagnostic = {
  from: number;
  to: number;
  message: string;
  source: DiagnosticSource;
};

/** The message of a parser error: the parser knows where, not why. */
export const SYNTAX_ERROR = "Syntax error";

/** How long the text must rest before the parser's errors are looked for again. */
export const LINT_DELAY_MS = 750;

/**
 * Replaces the diagnostics of one source (any but "parser") with `list`; null takes the source's
 * list away, which for "kernkraft" brings the parser's marks back.
 */
export const setExternalDiagnostics = StateEffect.define<{
  source: Exclude<DiagnosticSource, "parser">;
  list: EditorDiagnostic[] | null;
}>();

type External = Partial<Record<Exclude<DiagnosticSource, "parser">, EditorDiagnostic[]>>;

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

const isSpace = (c: string) => c === " " || c === "\t" || c === "\r" || c === "\n";

/** The UTF-16 length of the character at `pos` (2 for a surrogate pair). */
function charLength(text: string, pos: number): number {
  const code = text.charCodeAt(pos);
  return code >= 0xd800 && code <= 0xdbff && pos + 1 < text.length ? 2 : 1;
}

/**
 * The parser's errors in `state`, where its tree has been built so far. An error the parser marks
 * at zero width is widened to something to underline: the token at its place; at the end of a
 * line, the token before it on that line; in blank space, the next token, or at the end of the
 * text the last one.
 */
export function parserDiagnostics(state: EditorState): EditorDiagnostic[] {
  const text = state.doc.toString();
  if (text.length === 0) return [];
  const tree = syntaxTree(state);
  const seen = new Set<string>();
  const found: EditorDiagnostic[] = [];
  tree.iterate({
    enter(node) {
      if (!node.type.isError) return;
      const range = node.from < node.to ? { from: node.from, to: node.to } : widen(node.from);
      const key = `${range.from}:${range.to}`;
      if (seen.has(key)) return;
      seen.add(key);
      found.push({ ...range, message: SYNTAX_ERROR, source: "parser" });
    },
  });
  return found.sort((a, b) => a.from - b.from || a.to - b.to);

  function tokenAfter(pos: number): { from: number; to: number } {
    const line = state.doc.lineAt(pos);
    const leaf = tree.resolveInner(pos, 1);
    const end = leaf.firstChild === null && leaf.from <= pos && leaf.to > pos ? leaf.to : 0;
    return { from: pos, to: Math.min(Math.max(end, pos + charLength(text, pos)), line.to) };
  }

  function tokenBefore(pos: number): { from: number; to: number } {
    const line = state.doc.lineAt(pos - 1);
    const leaf = tree.resolveInner(pos, -1);
    const start = leaf.firstChild === null && leaf.to >= pos && leaf.from < pos ? leaf.from : pos;
    const back = pos - (pos >= 2 && charLength(text, pos - 2) === 2 ? 2 : 1);
    return { from: Math.max(Math.min(start, back), line.from), to: pos };
  }

  function lastToken(pos: number): { from: number; to: number } {
    let end = pos;
    while (end > 0 && isSpace(text[end - 1]!)) end--;
    return end > 0 ? tokenBefore(end) : { from: 0, to: charLength(text, 0) };
  }

  function widen(pos: number): { from: number; to: number } {
    if (pos < text.length && !isSpace(text[pos]!)) return tokenAfter(pos);
    const line = state.doc.lineAt(pos);
    const atLineEnd = pos === line.to || /^[ \t\r]*$/.test(text.slice(pos, line.to));
    if (atLineEnd && /\S/.test(text.slice(line.from, pos))) {
      let end = pos;
      while (end > line.from && isSpace(text[end - 1]!)) end--;
      return tokenBefore(end);
    }
    let next = pos;
    while (next < text.length && isSpace(text[next]!)) next++;
    return next < text.length ? tokenAfter(next) : lastToken(pos);
  }
}

/** Every diagnostic of `state` that the lint source would give now, sorted. */
export function allDiagnostics(state: EditorState): EditorDiagnostic[] {
  const external = state.field(externalField, false) ?? {};
  // The backend's exact errors replace the parser's for the file once they are known.
  const parser = external.kernkraft ? [] : parserDiagnostics(state);
  const lists = [parser, ...Object.values(external)];
  return lists.flat().sort((a, b) => a.from - b.from || a.to - b.to);
}

const toLint = (d: EditorDiagnostic): Diagnostic => ({
  from: d.from,
  to: d.to,
  severity: "error",
  message: d.message,
  source: d.source,
});

const refresh = (u: ViewUpdate) =>
  syntaxTree(u.startState) !== syntaxTree(u.state) ||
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
 * LINT_DELAY_MS, as the parse finishes, and at once when an outside list arrives.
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
