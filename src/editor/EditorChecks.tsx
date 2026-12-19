// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { EditorView } from "@codemirror/view";
import type { WirePath } from "../ipc";
import { useSyntaxCheck } from "./useSyntaxCheck";

// The exact JSON, TOML, YAML or XML errors of a document, from kernkraft after
// a pause in typing (useSyntaxCheck). It draws nothing; it is a component of
// its own so that the text it follows renders it, and not the editor. A
// Markdown file's problems come with its render (MarkdownSide.tsx).

export function EditorChecks(props: { view: EditorView; path: WirePath }) {
  useSyntaxCheck(props.view, props.path);
  return null;
}
