// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { BookStyle } from "../ipc";

// The text of a block on the page, and places in it. A place is a count of UTF-16 code units
// from the block's start, as the engine counts. A line break the browser put in as an element
// counts as one, but not the last one of a block, which it keeps there to hold the caret.

const isBreak = (node: Node) => node.nodeName === "BR" && node.nextSibling !== null;

/** The text nodes and line breaks of `block`, in order. */
function leaves(block: Node): Node[] {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_ALL);
  const found: Node[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === Node.TEXT_NODE || isBreak(node)) found.push(node);
  }
  return found;
}

const textIn = (leaf: Node) => (leaf.nodeType === Node.TEXT_NODE ? (leaf.nodeValue ?? "") : "\n");

export const textOf = (block: Node): string => leaves(block).map(textIn).join("");

/** The place in `block` of the point (`node`, `offset`), as a range or a selection gives it. */
export function placeIn(block: Node, node: Node, offset: number): number {
  const before = document.createRange();
  before.setStart(block, 0);
  before.setEnd(node, offset);
  let place = 0;
  for (const leaf of leaves(block)) {
    if (leaf === node) return place + offset;
    const whole = document.createRange();
    whole.selectNode(leaf);
    // The leaf ends before the point: all of it counts.
    if (whole.compareBoundaryPoints(Range.END_TO_END, before) > 0) break;
    place += textIn(leaf).length;
  }
  return place;
}

/** The point of the DOM at `place` in `block`; past its end is the end. */
function pointAt(block: Node, place: number): [Node, number] {
  let left = place;
  for (const leaf of leaves(block)) {
    const length = textIn(leaf).length;
    if (leaf.nodeType === Node.TEXT_NODE && left <= length) return [leaf, left];
    left -= length;
  }
  return [block, block.childNodes.length];
}

/** The stretch of `block` from the place `from` to the place `to`. */
export function rangeIn(block: Node, from: number, to: number): Range {
  const range = document.createRange();
  range.setStart(...pointAt(block, from));
  range.setEnd(...pointAt(block, to));
  return range;
}

export function select(block: HTMLElement, from: number, to: number = from): void {
  const selection = window.getSelection();
  if (!selection) return;
  const range = rangeIn(block, from, to);
  block.focus({ preventScroll: true });
  selection.removeAllRanges();
  selection.addRange(range);
}

export interface Picked {
  element: HTMLElement;
  block: number;
  from: number;
  to: number;
}

const blockOf = (node: Node): HTMLElement | null =>
  (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>(
    "[data-block][contenteditable]"
  ) ?? null;

/** What is selected inside one editable block of `root`; null for anything else. */
export function picked(root: HTMLElement): Picked | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  const element = blockOf(range.startContainer);
  if (!element || !root.contains(element) || blockOf(range.endContainer) !== element) return null;
  return {
    element,
    block: Number(element.dataset.block),
    from: placeIn(element, range.startContainer, range.startOffset),
    to: placeIn(element, range.endContainer, range.endOffset),
  };
}

const STYLE_TAGS: Record<BookStyle, string> = {
  bold: "strong",
  italic: "em",
  underline: "u",
  strike: "s",
};

/** Every character from `from` to `to` of `block` has `style`. */
export function allStyled(block: HTMLElement, from: number, to: number, style: BookStyle): boolean {
  let at = 0;
  for (const leaf of leaves(block)) {
    const end = at + textIn(leaf).length;
    if (end > from && at < to) {
      const styled = leaf.parentElement?.closest(STYLE_TAGS[style]);
      if (!styled || !block.contains(styled)) return false;
    }
    at = end;
  }
  return true;
}
