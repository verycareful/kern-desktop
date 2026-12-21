// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { Extension } from "@codemirror/state";

// CodeMirror's Markdown support, for its editing keys alone: a list item or a quote carried on to
// the next line, and the markup taken back with Backspace. kernkraft names every file's language
// and colours it (code-colours.ts); the code loads only when a Markdown file opens, from a chunk
// bundled with the app, so nothing comes from the network.

/** The Markdown editing keys, with GitHub's additions (tables, task lists, strikethrough). */
export async function loadMarkdownKeys(): Promise<Extension> {
  const { markdown, markdownLanguage } = await import("@codemirror/lang-markdown");
  return markdown({ base: markdownLanguage });
}
