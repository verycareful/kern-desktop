// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useRef, useState } from "react";
import type { Text } from "@codemirror/state";
import {
  markdownRender,
  pathKey,
  toWireError,
  type WireError,
  type WirePath,
  type WireRendered,
} from "../ipc";
import type { EditorDiagnostic } from "./diagnostics";

// A Markdown document rendered by kernkraft (markdown_render) for the
// preview, again once the text has rested for RENDER_PAUSE_MS. The first
// render runs at once. An answer for text that has changed since it was asked
// for is dropped, so a slow render never replaces a newer one. A render that
// fails keeps the last good one on show and says why.

/** How long the text must rest before it is rendered again. */
export const RENDER_PAUSE_MS = 300;

export interface RenderState {
  rendered: WireRendered | null;
  /** Why the last render failed; null once one succeeds. */
  error: WireError | null;
}

/** The render of `doc`, the text of the Markdown file at `path`; nothing while either is null. */
export function useRendered(path: WirePath | null, doc: Text | null): RenderState {
  const [state, setState] = useState<RenderState>({ rendered: null, error: null });
  const shown = useRef(false);
  const key = path ? pathKey(path) : null;

  useEffect(() => {
    if (!path || !doc) return;
    // Cleared when the text or the path changes: an answer for this text is then stale.
    let current = true;
    const timer = setTimeout(
      () => {
        markdownRender(path, doc.toString()).then(
          (rendered) => {
            if (!current) return;
            shown.current = true;
            setState({ rendered, error: null });
          },
          (e: unknown) => {
            if (!current) return;
            setState((s) => ({ rendered: s.rendered, error: toWireError(e) }));
          }
        );
      },
      shown.current ? RENDER_PAUSE_MS : 0
    );
    return () => {
      clearTimeout(timer);
      current = false;
    };
    // `path` is read through `key`, which names the same path.
  }, [key, doc]); // eslint-disable-line react-hooks/exhaustive-deps

  return state;
}

/**
 * The problems of a render (or of the page that finished it) as marks of `source` on the lines of
 * `doc` they are about: from the start of the first line to the end of the last, clamped to the
 * text as it is now.
 */
export function problemDiagnostics(
  doc: Text,
  problems: readonly { lines: [number, number]; kind: string; message: string }[],
  source: "markdown" | "preview" = "markdown"
): EditorDiagnostic[] {
  return problems.map((p) => {
    const first = doc.line(Math.min(Math.max(p.lines[0], 1), doc.lines));
    const last = doc.line(Math.min(Math.max(p.lines[1], p.lines[0], 1), doc.lines));
    const to = last.to > first.from ? last.to : Math.min(first.from + 1, doc.length);
    return { from: first.from, to, message: p.message, source };
  });
}
