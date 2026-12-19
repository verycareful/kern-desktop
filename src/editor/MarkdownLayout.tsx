// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { ReactNode } from "react";
import type { MarkdownView } from "./markdown-view";

// The body of a document tab: the editor and, for a Markdown file, its preview. The view says
// which of the two shows (editor.css): both side by side, the text alone or the preview alone.
// Both stay mounted whatever the view, so the text keeps its undo history and scroll and the
// preview its page.

export function MarkdownLayout(props: {
  /** The Markdown view; null for a file that is not Markdown, which shows its text alone. */
  view: MarkdownView | null;
  hidden: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className="kern-doc-body"
      data-md-view={props.view ?? undefined}
      data-testid="doc-body"
      hidden={props.hidden}
    >
      {props.children}
    </div>
  );
}
