// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

/** The first letter of each word of a name, as PowerPoint makes initials. */
export function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter((word) => word !== "")
    .map((word) => [...word][0]!.toUpperCase())
    .join("");
}

/** A comment's time in the user's own zone and form; the text itself when it is no time. */
export function shownDate(created: string): string {
  // A time with no zone mark is UTC, not the local time `Date` would take it for.
  const marked = /(Z|[+-]\d\d:?\d\d)$/i.test(created) ? created : `${created}Z`;
  const date = new Date(marked);
  return Number.isNaN(date.getTime()) ? created : date.toLocaleString();
}
