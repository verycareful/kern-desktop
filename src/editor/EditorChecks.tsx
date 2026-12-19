// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect } from "react";
import type { EditorView } from "@codemirror/view";
import { displayPath, type WirePath } from "../ipc";
import { errorText } from "../ops/error-text";
import { useOps } from "../ops/useOps";
import { setExternalDiagnostics } from "./diagnostics";
import { languageFor } from "./language";
import { useEditorDoc } from "./useEditorDoc";
import { problemDiagnostics, useRendered } from "./useRendered";
import { useSyntaxCheck } from "./useSyntaxCheck";

// The checks of a document that kernkraft makes after a pause in typing:
// the exact JSON, TOML, YAML or XML errors (useSyntaxCheck), and for a
// Markdown file the problems of its render (useRendered), marked on the lines
// they are about. It draws nothing; it is a component of its own so that the
// text it follows renders it, and not the editor.

export function EditorChecks(props: { view: EditorView; path: WirePath; name: string }) {
  const { view, path, name } = props;
  useSyntaxCheck(view, path);
  const markdown = languageFor(displayPath(path))?.name === "Markdown";
  const doc = useEditorDoc(markdown ? view : null);
  const { rendered, error } = useRendered(markdown ? path : null, doc);

  useEffect(() => {
    if (!view.dom.isConnected) return;
    const list =
      markdown && rendered ? problemDiagnostics(view.state.doc, rendered.problems) : null;
    view.dispatch({ effects: setExternalDiagnostics.of({ source: "markdown", list }) });
  }, [rendered, markdown, view]);

  const why = error ? errorText(error) : null;
  useEffect(() => {
    if (why) useOps.getState().notify(`${name} could not be checked for problems: ${why}`);
    // Said once for each new reason.
  }, [why]); // eslint-disable-line react-hooks/exhaustive-deps

  return null;
}
