// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { create } from "zustand";
import { forEachDiagnostic } from "@codemirror/lint";
import type { EditorState } from "@codemirror/state";
import { columnOf } from "./doc-status";

// The syntax errors of each document tab, as the error panel (ErrorPanel.tsx)
// and the status bar show them. The editor publishes the list here, keyed by
// tab id, whenever the marks change, so neither a keystroke nor a cursor move
// renders the panel or the editor for it. The actions (Show errors, Next and
// Previous error) reach the editor of a tab through the controller it
// registers here, as the document actions reach doc-controller.ts.

export interface ErrorEntry {
  from: number;
  to: number;
  /** 1-based line of the start. */
  line: number;
  /** 1-based column of the start, counted in characters. */
  col: number;
  message: string;
}

/** The errors marked in `state` now, in the order of the text. */
export function errorEntries(state: EditorState): ErrorEntry[] {
  const entries: ErrorEntry[] = [];
  forEachDiagnostic(state, (d, from, to) => {
    const line = state.doc.lineAt(from);
    entries.push({
      from,
      to,
      line: line.number,
      col: columnOf(line.text, from, line.from),
      message: d.message,
    });
  });
  return entries.sort((a, b) => a.from - b.from || a.to - b.to);
}

const same = (a: readonly ErrorEntry[], b: readonly ErrorEntry[]) =>
  a.length === b.length &&
  a.every(
    (e, i) =>
      e.from === b[i]!.from &&
      e.to === b[i]!.to &&
      e.message === b[i]!.message &&
      e.line === b[i]!.line &&
      e.col === b[i]!.col
  );

interface DocErrorsState {
  byTab: Record<string, readonly ErrorEntry[]>;
  /** Tabs whose error panel is open. */
  panelOpen: Record<string, true>;
  set(tabId: string, entries: readonly ErrorEntry[]): void;
  setPanel(tabId: string, open: boolean): void;
  clear(tabId: string): void;
}

const NONE: readonly ErrorEntry[] = [];

export const useDocErrors = create<DocErrorsState>()((set) => ({
  byTab: {},
  panelOpen: {},
  set: (tabId, entries) =>
    set((s) => {
      const old = s.byTab[tabId];
      if (old ? same(old, entries) : entries.length === 0) return s;
      return { byTab: { ...s.byTab, [tabId]: entries.length ? entries : NONE } };
    }),
  setPanel: (tabId, open) =>
    set((s) => {
      if (Boolean(s.panelOpen[tabId]) === open) return s;
      const panelOpen = { ...s.panelOpen };
      if (open) panelOpen[tabId] = true;
      else delete panelOpen[tabId];
      return { panelOpen };
    }),
  clear: (tabId) =>
    set((s) => {
      if (!(tabId in s.byTab) && !(tabId in s.panelOpen)) return s;
      const byTab = { ...s.byTab };
      const panelOpen = { ...s.panelOpen };
      delete byTab[tabId];
      delete panelOpen[tabId];
      return { byTab, panelOpen };
    }),
}));

/** The errors of tab `tabId`; none for a tab that has published nothing. */
export const errorsOf = (tabId: string): readonly ErrorEntry[] =>
  useDocErrors.getState().byTab[tabId] ?? NONE;

/** What the error actions reach in the editor of a tab. */
export interface ErrorController {
  /** Selects the next error after the cursor, from the first after the last. */
  next(): void;
  /** Selects the error before the cursor, from the last before the first. */
  previous(): void;
  /** Moves the cursor to `entry` and gives the editor the focus. */
  goTo(entry: ErrorEntry): void;
}

const controllers = new Map<string, ErrorController>();

/** Registers the error controller of tab `tabId`; the returned function removes it. */
export function registerErrors(tabId: string, controller: ErrorController): () => void {
  controllers.set(tabId, controller);
  return () => {
    if (controllers.get(tabId) === controller) controllers.delete(tabId);
  };
}

export function errorController(tabId: string): ErrorController | undefined {
  return controllers.get(tabId);
}

/** The words of the refusal when a file has no errors to show or go to. */
export const NO_ERRORS = "No errors in this file";
