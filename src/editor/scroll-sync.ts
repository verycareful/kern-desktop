// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

// Side by side, the text and the preview are kept scrolled in step: the source line at the top
// of the side the user scrolls is brought to the top of the other side. Lines are fractional,
// 12.25 being a quarter of the way through line 12, so a long paragraph moves on both sides in
// proportion rather than a line or a block at a time (the preview goes by its blocks'
// data-sourcepos). A side scrolled to follow fires
// scroll events of its own; those are not taken as the user's for a short while, or the two
// would chase each other.

import { EditorView } from "@codemirror/view";

/**
 * How long a side scrolled to follow the other is not followed in turn. It keeps a side's own
 * scroll events, which come some frames later and from the preview by message, from being taken as
 * the user's. Reasoned, not measured: 15 frames at 60 a second, and short enough that a user who
 * goes over to the other side is followed at once.
 */
export const FOLLOW_QUIET_MS = 250;

export interface ScrollSides {
  /** Scrolls the text so that source line `line` (1-based) is at the top. */
  scrollText(line: number): void;
  /** Scrolls the preview so that the block of source line `line` is at the top. */
  scrollPreview(line: number): void;
}

/** Keeps two sides in step; tell it each time a side has scrolled. */
export class ScrollSync {
  private readonly sides: ScrollSides;
  private readonly now: () => number;
  private quietUntil = { text: 0, preview: 0 };
  private last = { text: 0, preview: 0 };

  constructor(sides: ScrollSides, now: () => number = () => performance.now()) {
    this.sides = sides;
    this.now = now;
  }

  /** The text has scrolled; `line` is the source line now at its top. */
  textScrolled(line: number): void {
    this.follow("text", line);
  }

  /** The preview has scrolled; `line` is the source line of the block now at its top. */
  previewScrolled(line: number): void {
    this.follow("preview", line);
  }

  /** Brings the preview to `line`, where the text is, though the text has not scrolled. */
  placePreview(line: number): void {
    this.last = { text: line, preview: line };
    this.quietUntil.preview = this.now() + FOLLOW_QUIET_MS;
    this.sides.scrollPreview(line);
  }

  private follow(from: "text" | "preview", line: number) {
    if (!Number.isFinite(line) || line < 1) return;
    const to = from === "text" ? "preview" : "text";
    const at = this.now();
    // The side was scrolled to follow the other: its own event is not the user's.
    if (at < this.quietUntil[from]) {
      this.last[from] = line;
      return;
    }
    if (line === this.last[from]) return;
    this.last[from] = line;
    this.last[to] = line;
    this.quietUntil[to] = at + FOLLOW_QUIET_MS;
    if (to === "preview") this.sides.scrollPreview(line);
    else this.sides.scrollText(line);
  }
}

/**
 * The furthest into a line its top part is said to be: a whole 1 would name the next line. A
 * thousandth of a line is less than a pixel of any line under 1,000 pixels tall.
 */
const LINE_END = 0.999;

/**
 * The source line at the top of the text's visible part (1-based), with how far into that line
 * the top is: a line wrapped over ten rows, scrolled three rows in, gives its number plus 0.3.
 */
export function textTopLine(view: EditorView): number {
  const top = Math.max(0, view.scrollDOM.getBoundingClientRect().top - view.documentTop);
  const block = view.lineBlockAtHeight(top);
  const into =
    block.height > 0 ? Math.min(Math.max((top - block.top) / block.height, 0), LINE_END) : 0;
  return view.state.doc.lineAt(block.from).number + into;
}

/** Scrolls the text so that source line `line` (1-based, clamped, maybe fractional) is at its top. */
export function scrollTextToLine(view: EditorView, line: number): void {
  const doc = view.state.doc;
  const whole = Math.min(Math.max(Math.floor(line), 1), doc.lines);
  const at = doc.line(whole).from;
  const part = whole === Math.floor(line) ? line - whole : 0;
  if (part <= 0) {
    view.dispatch({ effects: EditorView.scrollIntoView(at, { y: "start", yMargin: 0 }) });
    return;
  }
  // Where the document starts inside the scroller, so a height in the document is a scroll top.
  const start =
    view.documentTop - view.scrollDOM.getBoundingClientRect().top + view.scrollDOM.scrollTop;
  const block = view.lineBlockAt(at);
  view.scrollDOM.scrollTop = start + block.top + part * block.height;
}

/**
 * Frames a text is given to settle on a line: line heights are estimates until they are drawn, and
 * each frame draws the lines the last one scrolled to. It keeps a text that never comes to rest
 * from being scrolled for ever. Reasoned, not measured: a tenth of a second at 60 frames a second,
 * over before the user can scroll in earnest.
 */
const SETTLE_FRAMES = 6;
/**
 * The part of a line within which the text counts as being on the line asked for. A scroll offset
 * may be rounded to a whole pixel, half of one off; this is that half on a line 25 pixels tall.
 */
const ON_LINE = 0.02;

/**
 * Brings source line `line` to the top of a text just shown, again on the next frames while
 * drawing it moves the line, then calls `settled`. The answer stops it.
 */
export function placeText(view: EditorView, line: number, settled: () => void): () => void {
  let frames = 0;
  let next = 0;
  scrollTextToLine(view, line);
  const look = () => {
    if (!view.dom.isConnected) return;
    frames += 1;
    if (Math.abs(textTopLine(view) - line) > ON_LINE && frames < SETTLE_FRAMES) {
      scrollTextToLine(view, line);
      next = requestAnimationFrame(look);
    } else settled();
  };
  next = requestAnimationFrame(look);
  return () => cancelAnimationFrame(next);
}
