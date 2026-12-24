// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

/** Extensions of files that are plain prose, whatever type the system gives them. */
const PLAIN = new Set(["txt", "text"]);

/**
 * What spelling reads a file in the text editor as: Markdown, plain text, or null for code and
 * anything else. `language` is kernkraft's code language of the file, null where it has none;
 * `mime` is the type asked for when the name told none.
 */
export function isProse(
  path: string,
  language: string | null,
  mime: string | null
): "markdown" | "plain" | null {
  if (language === "markdown") return "markdown";
  if (language !== null) return null;
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  return PLAIN.has(extension) || mime === "text/plain" ? "plain" : null;
}
