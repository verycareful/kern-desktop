// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { SlideInfo } from "../../ipc";
import { pagesOf, parseRanges } from "../../pdf/page-range";

// Which slides an export or a print takes.

export type Which = "all" | "current" | "selected" | "range";

export interface SlidePick {
  which: Which;
  /** What was typed for a range, as `1-3,5`. */
  range: string;
  /** Only for all slides: slides picked any other way are taken hidden or not. */
  hidden: boolean;
}

export interface DeckSlides {
  slides: readonly SlideInfo[];
  /** The slide in view. */
  current: number;
  /** The slides chosen in the list. */
  selected: ReadonlySet<number>;
}

export type Taken =
  /** `ids` is absent for the whole deck, as the engine takes it. */
  { ok: true; ids?: number[]; hidden: boolean } | { ok: false; error: string };

const SLIDE_WORDS = { one: "slide", many: "slides", whole: "presentation" };

export function takenSlides(deck: DeckSlides, pick: SlidePick): Taken {
  if (pick.which === "all") return { ok: true, hidden: pick.hidden };
  if (pick.which === "current") return { ok: true, ids: [deck.current], hidden: true };
  if (pick.which === "selected") {
    const ids = deck.slides.filter((s) => deck.selected.has(s.id)).map((s) => s.id);
    return { ok: true, ids, hidden: true };
  }
  const parsed = parseRanges(pick.range, deck.slides.length, SLIDE_WORDS);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const places = [...new Set(pagesOf(parsed.ranges))].sort((a, b) => a - b);
  return { ok: true, ids: places.map((at) => deck.slides[at]!.id), hidden: true };
}

/** The slides a list of ids names, or all that are shown, each with its number in the deck. */
export function numbered(deck: DeckSlides, taken: { ids?: number[]; hidden: boolean }) {
  return deck.slides
    .map((s, i) => ({ id: s.id, number: i + 1, hidden: s.hidden }))
    .filter((s) => (taken.ids ? taken.ids.includes(s.id) : taken.hidden || !s.hidden));
}
