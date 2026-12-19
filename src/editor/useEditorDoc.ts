// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useState } from "react";
import { Compartment, StateEffect, type Text } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

// The text of an editor as React state, for the work that follows the text
// after a pause (useSyntaxCheck, useRendered). It is CodeMirror's immutable
// document, not a string: a keystroke hands over a reference, and only the
// work that runs after the pause turns it into text. The component that uses
// this renders on every edit, so it should be a small one, never the editor.

/** The document of `view`, updated on each change; null without a view. */
export function useEditorDoc(view: EditorView | null): Text | null {
  const [doc, setDoc] = useState<Text | null>(view?.state.doc ?? null);
  useEffect(() => {
    setDoc(view?.state.doc ?? null);
    if (!view) return;
    const part = new Compartment();
    const follow = EditorView.updateListener.of((u) => {
      if (u.docChanged) setDoc(u.state.doc);
    });
    view.dispatch({ effects: StateEffect.appendConfig.of(part.of(follow)) });
    return () => {
      // The editor may already be gone (its tab closed): then there is nothing to take out.
      if (view.dom.isConnected) view.dispatch({ effects: part.reconfigure([]) });
    };
  }, [view]);
  return doc;
}
