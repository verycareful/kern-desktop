// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

/** The paper sizes offered for new pages, upright, in points (72 to the inch). */
export const PAPER_SIZES = [
  { id: "a4", label: "A4 (210 × 297 mm)", width: 595.276, height: 841.89 },
  { id: "letter", label: "Letter (8.5 × 11 in)", width: 612, height: 792 },
  { id: "a5", label: "A5 (148 × 210 mm)", width: 419.528, height: 595.276 },
  { id: "legal", label: "Legal (8.5 × 14 in)", width: 612, height: 1008 },
] as const;

export type PaperId = (typeof PAPER_SIZES)[number]["id"];

/** The most pages made or added at once. */
export const MOST_NEW_PAGES = 1000;

/** `text` as a count of pages from 1 to `MOST_NEW_PAGES`, or null. */
export function pageCount(text: string): number | null {
  const count = /^\d+$/.test(text.trim()) ? Number(text.trim()) : 0;
  return count >= 1 && count <= MOST_NEW_PAGES ? count : null;
}
