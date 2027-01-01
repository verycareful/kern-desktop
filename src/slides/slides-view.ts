// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { create } from "zustand";

// What the status bar and the actions see of a deck tab: the slide in view out of the deck's
// slides, the zoom, whether the Go to slide box is open, and which panes are shown. Keyed by tab
// id, so a change re-renders what shows it and not the viewer (pdf/pdf-view.ts).

export interface SlidesViewStatus {
  /** The slide in view, by its position, counted from 0. */
  slide: number;
  slides: number;
  /** The zoom as a factor of the printed size (1 is 100%), 0 before it is known. */
  zoom: number;
  goTo: boolean;
  /** The list of slides beside the slide. */
  strip: boolean;
  /** The speaker notes under the slide. */
  notes: boolean;
  /** The grid over the slide, which dragged objects then step along. */
  grid: boolean;
}

interface SlidesViewState {
  byTab: Record<string, SlidesViewStatus>;
  patch(tabId: string, patch: Partial<SlidesViewStatus>): void;
  clear(tabId: string): void;
}

export const SLIDES_VIEW_START: SlidesViewStatus = {
  slide: 0,
  slides: 0,
  zoom: 0,
  goTo: false,
  strip: true,
  notes: true,
  grid: false,
};

export const useSlidesView = create<SlidesViewState>()((set) => ({
  byTab: {},
  patch: (tabId, patch) =>
    set((s) => {
      const old = s.byTab[tabId] ?? SLIDES_VIEW_START;
      const next = { ...old, ...patch };
      const same = (Object.keys(next) as (keyof SlidesViewStatus)[]).every(
        (k) => old[k] === next[k]
      );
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
