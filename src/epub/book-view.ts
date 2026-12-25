// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { create } from "zustand";
import { pathKey, type WirePath } from "../ipc";

// Books just made, which open ready to type in.
const made = new Set<string>();

export const editNewBook = (path: WirePath) => void made.add(pathKey(path));

/** True once for a book `editNewBook` named. */
export const takeNewBook = (path: WirePath): boolean => made.delete(pathKey(path));

// What the status bar and the actions see of a book tab: the chapter in view out of the book's
// chapters, how large its text is, and whether the list of chapters is shown. Keyed by tab id
// (pdf/pdf-view.ts).

export interface BookViewStatus {
  /** The chapter in view, by its position, counted from 0. */
  chapter: number;
  chapters: number;
  /** The size of the text as a factor of Kern's own (1 is 100%). */
  zoom: number;
  /** The list of chapters beside the text. */
  panel: boolean;
  /** The text can be typed in. */
  editing: boolean;
}

interface BookViewState {
  byTab: Record<string, BookViewStatus>;
  patch(tabId: string, patch: Partial<BookViewStatus>): void;
  clear(tabId: string): void;
}

export const BOOK_VIEW_START: BookViewStatus = {
  chapter: 0,
  chapters: 0,
  zoom: 1,
  panel: true,
  editing: false,
};

export const useBookView = create<BookViewState>()((set) => ({
  byTab: {},
  patch: (tabId, patch) =>
    set((s) => {
      const old = s.byTab[tabId] ?? BOOK_VIEW_START;
      const next = { ...old, ...patch };
      const same = (Object.keys(next) as (keyof BookViewStatus)[]).every((k) => old[k] === next[k]);
      if (s.byTab[tabId] && same) return s;
      return { byTab: { ...s.byTab, [tabId]: next } };
    }),
  clear: (tabId) =>
    set((s) => {
      if (!(tabId in s.byTab)) return s;
      const rest = { ...s.byTab };
      delete rest[tabId];
      return { byTab: rest };
    }),
}));
