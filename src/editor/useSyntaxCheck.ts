// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useRef } from "react";
import type { EditorView } from "@codemirror/view";
import { displayPath, syntaxCheck, type SyntaxFormat, type WirePath } from "../ipc";
import { setExternalDiagnostics } from "./diagnostics";
import { languageFor } from "./language";
import { useEditorDoc } from "./useEditorDoc";

// Exact syntax errors for JSON, TOML, YAML and XML, from kernkraft
// (syntax_check), once the text has rested for CHECK_PAUSE_MS. They replace
// the parser's position-only marks for the file (diagnostics.ts). An answer
// for text that has changed since it was asked for is dropped; a check that
// fails leaves the parser's marks.

/** How long the text must rest before it is checked again. */
export const CHECK_PAUSE_MS = 500;

/**
 * JSON that allows comments by convention (TypeScript's and JavaScript's project files): the
 * strict JSON check would mark every comment, so these keep the parser's marks.
 */
const JSON_WITH_COMMENTS = /^(tsconfig|jsconfig)(\..*)?\.json$/i;

/** The format kernkraft checks the file at `path` as, or null when it checks none for it. */
export function syntaxFormatFor(path: string): SyntaxFormat | null {
  const name = path.slice(path.lastIndexOf("/") + 1);
  switch (languageFor(path)?.name) {
    case "JSON":
      return JSON_WITH_COMMENTS.test(name) ? null : "json";
    case "TOML":
      return "toml";
    case "YAML":
      return "yaml";
    case "XML":
      return "xml";
    default:
      return null;
  }
}

/** Checks the text of `view`, the file at `path`, after each pause in typing. */
export function useSyntaxCheck(view: EditorView | null, path: WirePath): void {
  const doc = useEditorDoc(view);
  const format = syntaxFormatFor(displayPath(path));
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
    if (!format) {
      // No exact check for this file (or no longer, after a rename): the parser's marks stand.
      if (listSet.current) settle(null);
      return;
    }
    const timer = setTimeout(() => {
      const text = doc.toString();
      syntaxCheck(format, text).then(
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
  }, [view, doc, format]);
}
