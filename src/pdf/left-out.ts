// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { PdfLeftOut } from "../ipc";

// What a page's render left out (kernkraft's `left_out`), as one note on the page. A page drawn in
// tiles answers a list per tile, so the lists are joined first, each font named once per kind.

/** `into` with every entry of `more` it does not already hold, in the order first met. */
export function mergeLeftOut(into: PdfLeftOut[], more: PdfLeftOut[]): PdfLeftOut[] {
  const merged = [...into];
  for (const entry of more) {
    if (!merged.some((held) => held.kind === entry.kind && held.resource === entry.resource)) {
      merged.push(entry);
    }
  }
  return merged;
}

/** "F1", "F1 and F2", "F1, F2, and F3". */
function listed(names: string[]): string {
  if (names.length <= 2) return names.join(" and ");
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

/** The note for a page: "Some text on this page is not shown: no font for F1." */
export function leftOutText(leftOut: PdfLeftOut[]): string {
  const fonts = (kind: PdfLeftOut["kind"]) =>
    leftOut.filter((entry) => entry.kind === kind).map((entry) => entry.resource);
  const unavailable = fonts("font_unavailable");
  const missing = fonts("glyph_missing");
  const parts: string[] = [];
  if (unavailable.length > 0) parts.push(`no font for ${listed(unavailable)}`);
  if (missing.length > 0) {
    const verb = missing.length === 1 ? "has" : "have";
    parts.push(`${listed(missing)} ${verb} no shape for some characters`);
  }
  return `Some text on this page is not shown: ${parts.join("; ")}.`;
}
