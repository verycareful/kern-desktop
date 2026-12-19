// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

// Side by side, the text and the preview are kept scrolled in step: the source line at the top
// of the side the user scrolls is brought to the top of the other side (the preview finds it by
// its blocks' data-sourcepos, so it lands within one block). A side scrolled to follow fires
// scroll events of its own; those are not taken as the user's for a short while, or the two
// would chase each other.

import { EditorView } from "@codemirror/view";

/** How long a side scrolled to follow the other is not followed in turn. */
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

  private follow(from: "text" | "preview", line: number) {
    if (!Number.isInteger(line) || line < 1) return;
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

/** The source line at the top of the text's visible part (1-based). */
export function textTopLine(view: EditorView): number {
  const top = view.scrollDOM.getBoundingClientRect().top - view.documentTop;
  return view.state.doc.lineAt(view.lineBlockAtHeight(Math.max(0, top)).from).number;
}

/** Scrolls the text so that source line `line` (1-based, clamped) is at its top. */
export function scrollTextToLine(view: EditorView, line: number): void {
  const doc = view.state.doc;
  const at = doc.line(Math.min(Math.max(line, 1), doc.lines)).from;
  view.dispatch({ effects: EditorView.scrollIntoView(at, { y: "start" }) });
}
