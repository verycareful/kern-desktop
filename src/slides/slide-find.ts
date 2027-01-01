// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { create } from "zustand";
import type { SlideMatch } from "../ipc";

// The find bar of a deck tab: the question, the matches the engine answered and the one in view.
// useSlideSearch runs the search.

export interface SlideFind {
  open: boolean;
  /** Raised to focus the field again. */
  focus: number;
  query: string;
  matchCase: boolean;
  matches: readonly SlideMatch[];
  /** The match in view, or -1. */
  current: number;
  searching: boolean;
  error: string | null;
}

export const SLIDE_FIND_START: SlideFind = {
  open: false,
  focus: 0,
  query: "",
  matchCase: false,
  matches: [],
  current: -1,
  searching: false,
  error: null,
};

interface SlideFindState {
  byTab: Record<string, SlideFind>;
  open(tabId: string): void;
  close(tabId: string): void;
  patch(tabId: string, patch: Partial<SlideFind>): void;
  /** The next (`1`) or previous (`-1`) match, going round at either end. */
  step(tabId: string, direction: 1 | -1): void;
  clear(tabId: string): void;
}

export const useSlideFind = create<SlideFindState>()((set, get) => ({
  byTab: {},
  open: (tabId) => {
    const old = get().byTab[tabId] ?? SLIDE_FIND_START;
    get().patch(tabId, { open: true, focus: old.focus + 1 });
  },
  close: (tabId) => get().patch(tabId, { open: false }),
  patch: (tabId, patch) =>
    set((s) => ({
      byTab: { ...s.byTab, [tabId]: { ...(s.byTab[tabId] ?? SLIDE_FIND_START), ...patch } },
    })),
  step: (tabId, direction) => {
    const find = get().byTab[tabId];
    if (!find || find.matches.length === 0) return;
    const count = find.matches.length;
    const from = find.current < 0 ? (direction === 1 ? -1 : 0) : find.current;
    get().patch(tabId, { current: (from + direction + count) % count });
  },
  clear: (tabId) =>
    set((s) => {
      if (!(tabId in s.byTab)) return s;
      const rest = { ...s.byTab };
      delete rest[tabId];
      return { byTab: rest };
    }),
}));

/** The first match on the slide at position `from` or after it, else the first of the deck. */
export function firstMatchFrom(
  matches: readonly SlideMatch[],
  positions: ReadonlyMap<number, number>,
  from: number
): number {
  if (matches.length === 0) return -1;
  const at = matches.findIndex((m) => (positions.get(m.slide) ?? -1) >= from);
  return at < 0 ? 0 : at;
}
