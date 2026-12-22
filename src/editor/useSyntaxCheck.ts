// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useRef } from "react";
import type { Text } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import {
  codeCheck,
  syntaxCheck,
  type SyntaxFormat,
  type WireCodeError,
  type WireCodeLanguage,
} from "../ipc";
import { MAX_CODE_UNITS } from "./code-colours";
import { codeSession, MAX_ASKS } from "./code-session";
import { setExternalDiagnostics } from "./diagnostics";
import { useEditorDoc } from "./useEditorDoc";

// Exact syntax errors for JSON, TOML, YAML and XML, from kernkraft
// (syntax_check), and for code files kernkraft parses (code_check, worded
// here), once the text has rested for CHECK_PAUSE_MS. They replace
// the file's earlier marks (diagnostics.ts). An answer for text that has
// changed since it was asked for is dropped; a check that fails clears them.

/**
 * How long the text must rest before it is checked again. A check may read the whole text, and what
 * is half typed is nearly always an error. Reasoned, not measured: longer than the gap between two
 * keys, and shorter than the LINT_DELAY_MS that marks wait for after an edit.
 */
export const CHECK_PAUSE_MS = 500;

/** The editor's message for a syntax error kernkraft found in a code file. */
export function codeErrorMessage(e: Pick<WireCodeError, "kind" | "symbol">): string {
  return e.kind === "missing" ? `Missing ${e.symbol}` : `Unexpected ${e.symbol}`;
}

/**
 * A range to underline for an error at `from..to` of `text`: a missing symbol is reported at one
 * place, which the editor would draw as a dot. It takes the word or character before it on its
 * line, else the next character, else the last one of the text.
 */
export function widen(text: string, from: number, to: number): { from: number; to: number } {
  if (to > from || text.length === 0) return { from, to };
  const at = Math.min(from, text.length);
  let end = at;
  while (end > 0 && (text[end - 1] === " " || text[end - 1] === "\t")) end--;
  if (end > 0 && text[end - 1] !== "\n" && text[end - 1] !== "\r") {
    let start = end - 1;
    while (start > 0 && /\w/.test(text[start - 1]!) && /\w/.test(text[end - 1]!)) start--;
    return { from: start, to: end };
  }
  if (at < text.length) return { from: at, to: at + 1 };
  return { from: text.length - 1, to: text.length };
}

interface Found {
  errors: { from: number; to: number; message: string }[];
  /** False when kernkraft could not read all of the text: there may be more errors. */
  complete: boolean;
}

/**
 * The errors of `doc`, the text of `view`, as kernkraft reads it: as `format`, else as the code
 * `language` it is open in (code-session.ts). Null when the editor has moved on from `doc`.
 */
async function exactErrors(
  view: EditorView,
  format: SyntaxFormat | null,
  language: string | null,
  doc: Text
): Promise<Found | null> {
  if (format) return { errors: await syntaxCheck(format, doc.toString()), complete: true };
  if (!language || doc.length > MAX_CODE_UNITS) return { errors: [], complete: true };
  const session = view.plugin(codeSession(language));
  let found = await session?.ask(doc, codeCheck);
  for (let asked = 1; found && !found.complete && asked < MAX_ASKS; asked += 1) {
    found = await session?.ask(doc, codeCheck);
  }
  if (!found) return null;
  const text = doc.toString();
  const errors = found.errors.map((e) => ({
    ...widen(text, e.from, e.to),
    message: codeErrorMessage(e),
  }));
  return { errors, complete: found.complete };
}

/**
 * Checks the text of `view` after each pause in typing, as kernkraft names
 * its `language`: by its check format where it has one, else by its code language. Nothing is
 * checked for a file with no language. `onChecked` is told of each check that ended for the text
 * as it is, and whether it read all of it.
 */
export function useSyntaxCheck(
  view: EditorView | null,
  language: WireCodeLanguage | null,
  onChecked: (complete: boolean) => void = () => undefined
): void {
  const told = useRef(onChecked);
  useEffect(() => {
    told.current = onChecked;
  });
  const doc = useEditorDoc(view);
  const format = language?.syntax_format ?? null;
  const code = language?.id ?? null;
  const listSet = useRef(false);

  useEffect(() => {
    if (!view || !doc) return;
    // Cleared when the text changes: an answer for this text is then stale.
    let current = true;
    const settle = (list: Parameters<typeof setExternalDiagnostics.of>[0]["list"]) => {
      if (!current || !view.dom.isConnected) return;
      // The editor can change the text before React runs this effect's cleanup: a list for
      // other text than the editor holds now is stale, even while `current` is still true.
      if (list !== null && view.state.doc !== doc) return;
      view.dispatch({ effects: setExternalDiagnostics.of({ source: "kernkraft", list }) });
      listSet.current = list !== null;
    };
    if (!format && !code) {
      // No check for this file (or no longer, after a rename): its marks go.
      if (listSet.current) settle(null);
      return;
    }
    const timer = setTimeout(() => {
      exactErrors(view, format, code, doc).then(
        (found) => {
          if (!found) return;
          if (current && view.state.doc === doc) told.current(found.complete);
          settle(
            found.errors.map((d) => ({
              from: Math.min(d.from, doc.length),
              to: Math.min(Math.max(d.to, d.from), doc.length),
              message: d.message,
              source: "kernkraft" as const,
            }))
          );
        },
        () => settle(null)
      );
    }, CHECK_PAUSE_MS);
    return () => {
      clearTimeout(timer);
      current = false;
    };
  }, [view, doc, format, code]);
}
