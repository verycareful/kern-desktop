// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { LanguageDescription } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { languages } from "@codemirror/language-data";

// The language of a file in the editor, for its colouring. Chosen from the
// file's name (Dockerfile, CMakeLists.txt), then its extension, then its MIME
// type; a file that matches none stays plain. Each language's code is loaded
// only when a file of that language opens: Vite puts every language in a
// chunk of its own, bundled with the app, so nothing comes from the network.

/**
 * The language-data name for MIME types (Shared MIME-info Database names)
 * whose files often have no telling name or extension: scripts and data
 * without one. Only types a language-data language covers.
 */
const BY_MIME: Readonly<Record<string, string>> = {
  "application/x-shellscript": "Shell",
  "text/x-shellscript": "Shell",
  "text/x-python": "Python",
  "text/x-python3": "Python",
  "application/x-python": "Python",
  "text/x-rust": "Rust",
  "application/json": "JSON",
  "application/xml": "XML",
  "text/xml": "XML",
  "application/toml": "TOML",
  "application/yaml": "YAML",
  "application/x-yaml": "YAML",
  "text/x-yaml": "YAML",
  "text/markdown": "Markdown",
  "text/x-markdown": "Markdown",
  "text/x-csrc": "C",
  "text/x-chdr": "C",
  "text/x-c++src": "C++",
  "text/x-c++hdr": "C++",
  "text/javascript": "JavaScript",
  "application/javascript": "JavaScript",
  "application/x-javascript": "JavaScript",
  "application/x-perl": "Perl",
  "text/x-perl": "Perl",
  "application/x-ruby": "Ruby",
  "text/x-ruby": "Ruby",
  "text/x-java": "Java",
  "text/css": "CSS",
  "text/html": "HTML",
  "application/sql": "SQL",
  "text/x-sql": "SQL",
  "text/x-go": "Go",
  "text/x-lua": "Lua",
};

/** The last component of a path. */
function fileName(path: string): string {
  const trimmed = path.replace(/\/+$/, "");
  return trimmed.slice(trimmed.lastIndexOf("/") + 1);
}

/**
 * The language of the file at `path` (a display path or a bare name), or null
 * when it has none: by the file's name, then by its extension (case does not
 * matter, and the longest one wins, so `x.cmake.in` is CMake), then by `mime`.
 */
export function languageFor(path: string, mime?: string): LanguageDescription | null {
  const name = fileName(path);
  for (const d of languages) {
    if (d.filename?.test(name)) return d;
  }
  const lower = name.toLowerCase();
  // Every suffix after a dot that is not the first character, longest first.
  for (let dot = lower.indexOf(".", 1); dot !== -1; dot = lower.indexOf(".", dot + 1)) {
    const ext = lower.slice(dot + 1);
    if (ext === "") break;
    const found = languages.find((d) => d.extensions.some((e) => e.toLowerCase() === ext));
    if (found) return found;
  }
  const byMime = mime ? BY_MIME[mime.toLowerCase()] : undefined;
  return byMime ? LanguageDescription.matchLanguageName(languages, byMime, false) : null;
}

/**
 * The editor extension of `d`, loading its code on first use. Markdown comes
 * with GitHub's additions (tables, task lists, strikethrough, autolinks) and
 * colours each fenced code block by the language its info string names,
 * loading that language too.
 */
export async function loadLanguage(d: LanguageDescription): Promise<Extension> {
  if (d.name === "Markdown") {
    const { markdown, markdownLanguage } = await import("@codemirror/lang-markdown");
    return markdown({ base: markdownLanguage, codeLanguages: languages });
  }
  return d.support ?? (await d.load());
}
