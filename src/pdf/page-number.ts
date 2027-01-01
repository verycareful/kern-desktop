// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

/** What is counted: the pages of a PDF or the slides of a deck. */
export type Counted = "page" | "slide";

/** The page a typed value names, counted from 1, or why it names none. Never clamped. */
export function parsePage(
  text: string,
  pages: number,
  noun: Counted = "page"
): { page: number } | { problem: string } {
  const value = text.trim();
  if (value === "") return { problem: `Enter a ${noun} number.` };
  if (!/^\d+$/.test(value)) return { problem: `A ${noun} number is digits only.` };
  const page = Number(value);
  if (page < 1 || page > pages) {
    return { problem: `This file has ${noun}s 1 to ${pages.toLocaleString("en-US")}.` };
  }
  return { page };
}
