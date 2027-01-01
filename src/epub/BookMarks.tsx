// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useLayoutEffect, useState, type RefObject } from "react";
import { rangeIn } from "./book-text";

// Boxes over stretches of the text: unknown words and the match find is at. They are drawn
// over the page and never put into the text, which stays as the book has it.

export interface Mark {
  block: number;
  from: number;
  to: number;
  kind: "spell" | "match";
}

interface Box {
  kind: Mark["kind"];
  left: number;
  top: number;
  width: number;
  height: number;
}

export function BookMarks(props: {
  /** What the blocks are in; the boxes are placed in it. */
  page: RefObject<HTMLElement | null>;
  marks: readonly Mark[];
  /** A new value whenever the text may have moved. */
  redraw: unknown;
}) {
  const { page, marks, redraw } = props;
  const [boxes, setBoxes] = useState<readonly Box[]>([]);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = page.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => setWidth(element.clientWidth));
    watch.observe(element);
    return () => watch.disconnect();
  }, [page]);
  useLayoutEffect(() => {
    const element = page.current;
    if (!element) return;
    const origin = element.getBoundingClientRect();
    const found: Box[] = [];
    for (const mark of marks) {
      const block = element.querySelector(`[data-block="${mark.block}"]`);
      if (!block) continue;
      const range = rangeIn(block, mark.from, mark.to);
      for (const rect of range.getClientRects?.() ?? []) {
        found.push({
          kind: mark.kind,
          left: rect.left - origin.left,
          top: rect.top - origin.top,
          width: rect.width,
          height: rect.height,
        });
      }
    }
    setBoxes(found);
  }, [page, marks, redraw, width]);
  return (
    <div className="kern-book-marks" aria-hidden="true">
      {boxes.map(({ kind, ...style }, i) => (
        <div key={i} className={`kern-book-mark-${kind}`} style={style} />
      ))}
    </div>
  );
}
