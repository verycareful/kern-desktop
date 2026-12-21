// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useRef } from "react";
import type { EditorView } from "@codemirror/view";
import {
  codeCheck,
  displayPath,
  syntaxCheck,
  type SyntaxFormat,
  type WireCodeError,
  type WireCodeLanguage,
  type WirePath,
} from "../ipc";
import { setExternalDiagnostics } from "./diagnostics";
import { useEditorDoc } from "./useEditorDoc";

// Exact syntax errors for JSON, TOML, YAML and XML, from kernkraft
// (syntax_check), and for code files kernkraft parses (code_check, worded
// here), once the text has rested for CHECK_PAUSE_MS. They replace
// the file's earlier marks (diagnostics.ts). An answer for text that has
// changed since it was asked for is dropped; a check that fails clears them.

/** How long the text must rest before it is checked again. */
export const CHECK_PAUSE_MS = 500;

/** The editor's message for a syntax error kernkraft found in a code file. */
export function codeErrorMessage(e: Pick<WireCodeError, "kind" | "symbol">): string {
  return e.kind === "missing" ? `Missing ${e.symbol}` : `Unexpected ${e.symbol}`;
}

/** The errors of `text` as kernkraft reads it: as `format`, else as the code `language`. */
async function exactErrors(
  format: SyntaxFormat | null,
  language: string | null,
  text: string
): Promise<{ from: number; to: number; message: string }[]> {
  if (format) return syntaxCheck(format, text);
  if (!language) return [];
  const found = await codeCheck(language, text);
  return found.map((e) => ({ from: e.from, to: e.to, message: codeErrorMessage(e) }));
}

/**
 * Checks the text of `view`, the file at `path`, after each pause in typing, as kernkraft names
 * its `language`: by its check format where it has one, else by its code language. Nothing is
 * checked for a file with no language.
 */
export function useSyntaxCheck(
  view: EditorView | null,
  path: WirePath,
  language: WireCodeLanguage | null
): void {
  const doc = useEditorDoc(view);
  const format = language?.syntax_format ?? null;
  const code = language?.id ?? null;
  // Read so that a rename re-runs the check: the language follows the name.
  const shown = displayPath(path);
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
      const text = doc.toString();
      exactErrors(format, code, text).then(
        (found) =>
          settle(
            found.map((d) => ({
              from: Math.min(d.from, text.length),
              to: Math.min(Math.max(d.to, d.from), text.length),
              message: d.message,
              source: "kernkraft" as const,
            }))
          ),
        () => settle(null)
      );
    }, CHECK_PAUSE_MS);
    return () => {
      clearTimeout(timer);
      current = false;
    };
  }, [view, doc, format, code, shown]);
}
