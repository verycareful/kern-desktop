// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

/**
 * The source line (1-based) of the heading or raw HTML anchor named `id` in `body`, a render of
 * kernkraft's, whose blocks carry their place in the source; null when it has none of that name.
 * An anchor outside any such block stands for the block after it. The body is parsed into a
 * document of its own that runs and loads nothing.
 */
export function headingLine(body: string, id: string): number | null {
  const page = new DOMParser().parseFromString(body, "text/html");
  const named = page.getElementById(id) ?? page.getElementsByName(id)[0];
  if (!named) return null;
  const block =
    named.closest("[data-sourcepos]") ??
    [...page.querySelectorAll("[data-sourcepos]")].find(
      (el) => named.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING
    );
  const line = Number.parseInt(block?.getAttribute("data-sourcepos") ?? "", 10);
  return Number.isNaN(line) ? null : line;
}
