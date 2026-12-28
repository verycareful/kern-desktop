// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { create } from "zustand";
import { mimeOf, pathKey, type WireEntry, type WirePath } from "../ipc";

// Whether Kern opens a file (text, a PDF, a PowerPoint deck or a book), for greying Open in Kern. A listing types a file
// by its name alone, and opening one also looks at its content, so the answer is asked for.

const PDF_MIME = "application/pdf";
const EPUB_MIME = "application/epub+zip";

/** The PowerPoint types Kern opens (src-tauri/src/open.rs DECK_MIMES). */
export const DECK_MIMES: ReadonlySet<string> = new Set([
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.ms-powerpoint.presentation.macroEnabled.12",
  "application/vnd.openxmlformats-officedocument.presentationml.slideshow",
  "application/vnd.ms-powerpoint.slideshow.macroEnabled.12",
  "application/vnd.openxmlformats-officedocument.presentationml.template",
  "application/vnd.ms-powerpoint.template.macroEnabled.12",
  "application/vnd.ms-powerpoint",
]);

interface KernOpensState {
  /** By file and the time it was changed. */
  answers: Readonly<Record<string, boolean>>;
  /** Drops what was answered about `path`, for a caller that has no time of change for it. */
  forget(path: WirePath): void;
  reset(): void;
}

/** The files asked about and not answered yet. */
const asking = new Set<string>();

export const useKernOpens = create<KernOpensState>()((set) => ({
  answers: {},
  forget: (path) =>
    set((s) => {
      const of = `${pathKey(path)}\n`;
      return {
        answers: Object.fromEntries(Object.entries(s.answers).filter(([k]) => !k.startsWith(of))),
      };
    }),
  reset: () => {
    asking.clear();
    set({ answers: {} });
  },
}));

/**
 * False once the file is known to be nothing Kern opens; the first look at a file asks.
 * A file that cannot be asked about stays offered, and opening it says what is wrong.
 */
export function kernMayOpen(entry: Pick<WireEntry, "path" | "modified_ms">): boolean {
  const key = `${pathKey(entry.path)}\n${entry.modified_ms}`;
  const answer = useKernOpens.getState().answers[key];
  if (answer === undefined && !asking.has(key)) {
    asking.add(key);
    void mimeOf(entry.path)
      .then((m) => {
        const kerns =
          m.is_text || m.mime === PDF_MIME || m.mime === EPUB_MIME || DECK_MIMES.has(m.mime);
        useKernOpens.setState((s) => ({ answers: { ...s.answers, [key]: kerns } }));
      })
      .catch(() => undefined)
      .finally(() => asking.delete(key));
  }
  return answer !== false;
}
