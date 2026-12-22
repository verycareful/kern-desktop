// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { WireCodeChange, WireCodeError, WireSpan } from "../ipc";

// A stand-in for kernkraft's open code documents: it keeps the text of each as the edits leave it
// and refuses a wrong handle or revision by kind, as kernkraft does.

export interface FakeReader {
  highlight?(language: string, text: string, from: number, to: number): Promise<WireSpan[]>;
  check?(language: string, text: string): Promise<WireCodeError[]>;
}

const refusal = (kind: string) => ({ kind, message: kind, path: null, details: null });

export function fakeCodeDocuments(reader: FakeReader = {}) {
  const open = new Map<number, { language: string; text: string; revision: number }>();
  let last = 0;
  const at = (handle: number, revision: number) => {
    const document = open.get(handle);
    if (!document) throw refusal("UnknownHandle");
    if (document.revision !== revision) throw refusal("WrongRevision");
    return document;
  };
  return {
    /** The open documents, by handle. */
    open,
    codeOpen: async (language: string, text: string) => {
      last += 1;
      open.set(last, { language, text, revision: 0 });
      return { handle: last, revision: 0 };
    },
    codeEdit: async (handle: number, revision: number, changes: WireCodeChange[]) => {
      const document = at(handle, revision);
      let text = "";
      let kept = 0;
      for (const c of changes) {
        if (c.from < kept || c.to < c.from || c.to > document.text.length)
          throw refusal("BadChange");
        text += document.text.slice(kept, c.from) + c.text;
        kept = c.to;
      }
      document.text = text + document.text.slice(kept);
      document.revision += 1;
      return document.revision;
    },
    codeHighlight: async (handle: number, revision: number, from: number, to: number) => {
      const { language, text } = at(handle, revision);
      const spans = reader.highlight ? await reader.highlight(language, text, from, to) : [];
      return { spans, complete: true };
    },
    codeCheck: async (handle: number, revision: number) => {
      const { language, text } = at(handle, revision);
      const errors = reader.check ? await reader.check(language, text) : [];
      return { errors, complete: true };
    },
    codeClose: async (handle: number) => {
      if (!open.delete(handle)) throw refusal("UnknownHandle");
      return null;
    },
  };
}
