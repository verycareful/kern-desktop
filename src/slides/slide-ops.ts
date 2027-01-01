// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

// What the slide list and the Slide menu do to slides as a whole.

export type SlideVerb =
  | "new"
  | "duplicate"
  | "delete"
  | "up"
  | "down"
  | "top"
  | "bottom"
  | "hide"
  | "layout"
  | "reset"
  | "copy"
  | "cut"
  | "paste"
  | "pasteSource"
  | "section"
  | "renameSection"
  | "removeSection"
  | "size"
  | "background";

/** A named run of slides (kernkraft-pptx `Section`). */
export interface Section {
  name: string;
  slides: number[];
}

/**
 * The place, among the slides that stay, that moving `chosen` one step or to an end puts them;
 * null when they are there already. `order` is the deck's slides.
 */
export function movePlace(
  order: readonly number[],
  chosen: ReadonlySet<number>,
  to: "up" | "down" | "top" | "bottom"
): number | null {
  const picked = order.filter((id) => chosen.has(id));
  if (picked.length === 0) return null;
  const stay = order.length - picked.length;
  const first = order.indexOf(picked[0]!);
  const last = order.indexOf(picked[picked.length - 1]!);
  /** How many slides that stay stand before position `at`. */
  const before = (at: number) => order.slice(0, at).filter((id) => !chosen.has(id)).length;
  const place = {
    up: Math.max(0, before(first) - 1),
    down: Math.min(stay, before(last) + 1),
    top: 0,
    bottom: stay,
  }[to];
  const rest = order.filter((id) => !chosen.has(id));
  const made = [...rest.slice(0, place), ...picked, ...rest.slice(place)];
  return made.every((id, i) => id === order[i]) ? null : place;
}

/** The section that holds a slide, when the deck has sections. */
export function sectionOf(sections: readonly Section[], slide: number): Section | undefined {
  return sections.find((s) => s.slides.includes(slide));
}
