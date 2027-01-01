// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

import { isEditable } from "./text-selection";

// The keys of the file operations (Delete, Ctrl+C, F2 and the others of an action
// with `scope: "view"`) belong to the folder view and the tab row above it. The
// elements that hold them carry this attribute; the same key in another pane
// (the Places strip, Pinned and Recent) is that pane's, and does nothing to the
// folder's selection. A part of the view that shows something other than the
// folder's items (the results of a search) carries NO_FILE_KEYS_ATTR, and the
// nearer of the two attributes decides: the folder's selection is not on show
// there, so no key may act on it.
export const FILE_KEYS_ATTR = "data-file-keys";
export const NO_FILE_KEYS_ATTR = "data-no-file-keys";

/** True when a key aimed at `target` may run a file operation: inside the view or the tab row, or aimed at nothing in particular (the window, the page body). */
export function inFileKeysArea(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return true;
  if (target === document.body || target === document.documentElement) return true;
  const zone = target.closest(`[${FILE_KEYS_ATTR}], [${NO_FILE_KEYS_ATTR}]`);
  return zone !== null && zone.hasAttribute(FILE_KEYS_ATTR);
}

/** True when `target` is inside the folder tree (its element has the ARIA role `tree`). */
export function inTreeKeysArea(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[role="tree"]') !== null;
}

// The keys that change a slide's text (an action with `scope: "slide"`) are the slide's own, and
// act from there or from outside any field: in the find box Ctrl+Z is the box's.
export const SLIDE_KEYS_ATTR = "data-slide-keys";

/** True when the keyboard is on a slide's text. */
export function onSlideText(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(`[${SLIDE_KEYS_ATTR}]`) !== null;
}

/** Marks a book's text, whose editing keys are the book's. */
export const BOOK_KEYS_ATTR = "data-book-keys";

/** True when the keyboard is on a book's text. */
export function onBookText(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(`[${BOOK_KEYS_ATTR}]`) !== null;
}

function inSlideKeysArea(target: EventTarget | null): boolean {
  return onSlideText(target) || !isEditable(target);
}

/** True when a key or mouse button aimed at `target` is in the area an action of `scope` belongs to. */
export function inScope(
  scope: "view" | "tree" | "slide" | "book" | undefined,
  target: EventTarget | null
): boolean {
  if (scope === "slide") return inSlideKeysArea(target);
  if (scope === "book") return onBookText(target) || !isEditable(target);
  if (scope === "view") return inFileKeysArea(target);
  if (scope === "tree") return inTreeKeysArea(target);
  return true;
}
