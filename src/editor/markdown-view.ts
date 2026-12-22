// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { displayPath, type WirePath } from "../ipc";
import type { Tab } from "../store/tabs";

// How a Markdown tab shows its file: the text alone (Edit), the preview alone (Preview) or the
// two beside each other (Side by side). The choice is kept per tab (DocTab.markdownView), goes
// with the tab when it moves to another window (handed-doc.ts), and is kept with the place in the
// file (file-places.ts), which opens as it was last shown.

export type MarkdownView = "edit" | "preview" | "split";

export const MARKDOWN_VIEWS: readonly MarkdownView[] = ["edit", "preview", "split"];

/** The view of a Markdown tab that has not chosen one: both sides. */
export const DEFAULT_MARKDOWN_VIEW: MarkdownView = "split";

export const isMarkdownView = (v: unknown): v is MarkdownView =>
  typeof v === "string" && (MARKDOWN_VIEWS as readonly string[]).includes(v);

/** The extensions of Markdown files, as kernkraft's language table has them. */
const MARKDOWN_EXTENSIONS = new Set(["md", "markdown", "mkd"]);

/** Whether `path` is a Markdown file, by its extension (case does not matter). */
export function isMarkdownPath(path: WirePath): boolean {
  const name = displayPath(path).slice(displayPath(path).lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 && MARKDOWN_EXTENSIONS.has(name.slice(dot + 1).toLowerCase());
}

/** Whether `tab` is a document tab that shows a Markdown file as text. */
export function isMarkdownTab(tab: Tab | null | undefined): boolean {
  return tab?.kind === "doc" && tab.format === undefined && isMarkdownPath(tab.path);
}

/** The view of `tab`, for a Markdown tab. */
export function markdownViewOf(tab: Tab | null | undefined): MarkdownView {
  return tab?.kind === "doc" ? (tab.markdownView ?? DEFAULT_MARKDOWN_VIEW) : DEFAULT_MARKDOWN_VIEW;
}
