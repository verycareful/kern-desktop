// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { create } from "zustand";
import type { MarkdownPreviewHandle } from "./MarkdownPreview";

// Find in the Markdown preview: the find bar's state for each tab, and the search it runs on the
// preview page (kernkraft's find, findStep, findClear). The text side keeps CodeMirror's own find.
// The page marks every match and moves between them; the bar shows where it is. An answer that
// arrives after the question or an option changed again is dropped.

export interface PreviewFind {
  open: boolean;
  query: string;
  matchCase: boolean;
  wholeWord: boolean;
  /** Matches on the page; null until the page has answered or when it could not. */
  total: number | null;
  /** The match shown, counted from 1; 0 for none. */
  current: number;
  /** Bumped to put the focus in the bar's field again. */
  focus: number;
}

const CLOSED: PreviewFind = {
  open: false,
  query: "",
  matchCase: false,
  wholeWord: false,
  total: null,
  current: 0,
  focus: 0,
};

interface PreviewFindState {
  byTab: Record<string, PreviewFind>;
}

export const usePreviewFind = create<PreviewFindState>()(() => ({ byTab: {} }));

/** What a Markdown tab's editor gives its find: the preview, and Ctrl+F for the side in use. */
export interface MarkdownFindSides {
  preview(): MarkdownPreviewHandle | null;
  /** Opens find on the side that has the focus: this bar, or the text's own. */
  find(): void;
}

const sides = new Map<string, MarkdownFindSides>();
const handleOf = (tabId: string) => sides.get(tabId)?.preview() ?? null;
const asked = new Map<string, number>();

/** Lets tab `tabId`'s find reach its editor; returns the way to undo it. */
export function registerMarkdownFind(tabId: string, given: MarkdownFindSides): () => void {
  sides.set(tabId, given);
  return () => {
    if (sides.get(tabId) === given) sides.delete(tabId);
  };
}

/** Ctrl+F in Markdown tab `tabId`: find on the side in use. False when no editor is there. */
export function findInMarkdown(tabId: string): boolean {
  const s = sides.get(tabId);
  if (!s) return false;
  s.find();
  return true;
}

const stateOf = (tabId: string): PreviewFind => usePreviewFind.getState().byTab[tabId] ?? CLOSED;

function patch(tabId: string, change: Partial<PreviewFind>): PreviewFind {
  const next = { ...stateOf(tabId), ...change };
  usePreviewFind.setState((s) => ({ byTab: { ...s.byTab, [tabId]: next } }));
  return next;
}

/** Whether tab `tabId` has its preview's find bar open. */
export const previewFindOpen = (tabId: string): boolean => stateOf(tabId).open;

/** Runs the bar's question on the page again (after a change, or a new render). */
export async function searchPreview(tabId: string): Promise<void> {
  const handle = handleOf(tabId);
  const f = stateOf(tabId);
  const ticket = (asked.get(tabId) ?? 0) + 1;
  asked.set(tabId, ticket);
  if (!handle || !f.open) return;
  if (f.query === "") {
    await handle.findClear();
    if (asked.get(tabId) === ticket) patch(tabId, { total: null, current: 0 });
    return;
  }
  const found = await handle.find(f.query, { matchCase: f.matchCase, wholeWord: f.wholeWord });
  if (asked.get(tabId) !== ticket) return;
  if (!found || found.total === 0) {
    patch(tabId, { total: found ? 0 : null, current: 0 });
    return;
  }
  const at = await handle.findStep(1);
  if (asked.get(tabId) !== ticket) return;
  patch(tabId, { total: at?.total ?? found.total, current: at?.current ?? 0 });
}

/** Opens tab `tabId`'s find bar, or puts the focus in it again. */
export function openPreviewFind(tabId: string): void {
  const f = stateOf(tabId);
  patch(tabId, { open: true, focus: f.focus + 1 });
  if (!f.open && f.query !== "") void searchPreview(tabId);
}

export function setPreviewQuery(tabId: string, query: string): void {
  patch(tabId, { query });
  void searchPreview(tabId);
}

export function setPreviewOption(tabId: string, option: "matchCase" | "wholeWord", on: boolean) {
  patch(tabId, { [option]: on });
  void searchPreview(tabId);
}

/** Moves to the next (1) or previous (-1) match. */
export async function stepPreviewFind(tabId: string, step: 1 | -1): Promise<void> {
  const handle = handleOf(tabId);
  const f = stateOf(tabId);
  if (!handle || !f.open || !f.total) return;
  const ticket = asked.get(tabId) ?? 0;
  const at = await handle.findStep(step);
  if (at && asked.get(tabId) === ticket) patch(tabId, { total: at.total, current: at.current });
}

/** Closes the bar and takes the marks off the page; the question is kept for next time. */
export function closePreviewFind(tabId: string): void {
  if (!stateOf(tabId).open) return;
  asked.set(tabId, (asked.get(tabId) ?? 0) + 1);
  patch(tabId, { open: false, total: null, current: 0 });
  void handleOf(tabId)?.findClear();
}

/** Forgets tab `tabId` (its editor is gone). */
export function forgetPreviewFind(tabId: string): void {
  asked.delete(tabId);
  usePreviewFind.setState((s) => {
    if (!(tabId in s.byTab)) return s;
    const rest = { ...s.byTab };
    delete rest[tabId];
    return { byTab: rest };
  });
}
