// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect } from "react";
import type { EditorView } from "@codemirror/view";
import type { WirePath } from "../ipc";
import { errorText } from "../ops/error-text";
import { useOps } from "../ops/useOps";
import { setExternalDiagnostics } from "./diagnostics";
import { MarkdownPreview } from "./MarkdownPreview";
import { useEditorDoc } from "./useEditorDoc";
import { problemDiagnostics, useRendered } from "./useRendered";

// The Markdown side of a Markdown file's editor: kernkraft renders the text
// after each pause in typing (useRendered); the render is shown in the
// preview, and its problems are marked on the lines they are about while
// errors are shown. It is a component of its own so that the text it follows
// renders it, and not the editor.

export function MarkdownSide(props: {
  view: EditorView;
  path: WirePath;
  name: string;
  showErrors: boolean;
}) {
  const { view, path, name, showErrors } = props;
  const doc = useEditorDoc(view);
  const { rendered, error } = useRendered(path, doc);

  useEffect(() => {
    if (!view.dom.isConnected) return;
    const list =
      showErrors && rendered ? problemDiagnostics(view.state.doc, rendered.problems) : null;
    view.dispatch({ effects: setExternalDiagnostics.of({ source: "markdown", list }) });
  }, [rendered, showErrors, view]);

  const why = error ? errorText(error) : null;
  useEffect(() => {
    if (why) useOps.getState().notify(`${name} could not be rendered: ${why}`);
    // Said once for each new reason.
  }, [why]); // eslint-disable-line react-hooks/exhaustive-deps

  return <MarkdownPreview rendered={rendered} name={name} />;
}
