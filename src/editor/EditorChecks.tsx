// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useRef } from "react";
import type { EditorView } from "@codemirror/view";
import type { WireCodeLanguage, WirePath } from "../ipc";
import { baseName } from "../ops/labels";
import { useOps } from "../ops/useOps";
import { useSyntaxCheck } from "./useSyntaxCheck";

// The exact JSON, TOML, YAML or XML errors of a document, or a code file's,
// from kernkraft after a pause in typing (useSyntaxCheck). It draws nothing; it is a component of
// its own so that the text it follows renders it, and not the editor. A
// Markdown file's problems come with its render (MarkdownSide.tsx).

export function EditorChecks(props: {
  view: EditorView;
  path: WirePath;
  /** The file's language as kernkraft names it, or null. */
  language: WireCodeLanguage | null;
}) {
  const name = baseName(props.path);
  // Said once, until a check reads the whole text again.
  const partial = useRef(false);
  useSyntaxCheck(props.view, props.language, (complete) => {
    if (!complete && !partial.current) {
      useOps
        .getState()
        .notify(
          `${name} is checked for errors only in part: reading all of it takes too long, so some may not be shown`
        );
    }
    partial.current = !complete;
  });
  return null;
}
