// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import {
  displayPath,
  epubClose,
  epubOpen,
  epubSave,
  type BookChapter,
  type ContentsEntry,
  type BookHandle,
  type BookQuestion,
  type WirePath,
} from "../ipc";
import {
  useEngineDoc,
  type DocEngine,
  type EngineDoc,
  type EngineDocOptions,
} from "../editor/useEngineDoc";
import { extensionOf } from "../files/file-type";

// One open book: the engine document (editor/useEngineDoc) with a book's title, authors,
// language and chapters. The text of a chapter is read when it is shown (BookPage).

export interface BookData {
  title: string;
  authors: readonly string[];
  language: string;
  rightToLeft: boolean;
  chapters: readonly BookChapter[];
  contents: readonly ContentsEntry[];
  canUndo: boolean;
  canRedo: boolean;
}

export type Book = EngineDoc<BookHandle, BookData, BookQuestion>;

export const BOOK_NAME_NOTE = "A book is saved as a .epub file.";

const BOOK_ENGINE: DocEngine<BookHandle, BookData, BookQuestion> = {
  noun: "book",
  async open(path) {
    const { handle, modified: _modified, ...data } = await epubOpen(path);
    // The engine says nothing of the file's permissions: a save that cannot write says so.
    return { handle, readOnly: false, data };
  },
  close: (handle) => epubClose(handle),
  save: (...args) => epubSave(...args),
  saveable: (path: WirePath) => extensionOf(displayPath(path)) === "epub",
  wrongName: BOOK_NAME_NOTE,
};

export function useBook(tabId: string, path: WirePath, opts: EngineDocOptions = {}): Book {
  return useEngineDoc(tabId, path, BOOK_ENGINE, opts);
}
