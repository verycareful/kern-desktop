// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { bandIndices, type Layout, type Rect } from "./band";
import type { Sel } from "./selection";

// Dragging on the empty part of the list or grid draws a band that selects
// what it touches. Ctrl held at the start adds to the selection.
// A press that does not move is a click on the background: it clears the
// selection unless Ctrl is held.

/** Pointer travel before a press becomes a drag, in CSS pixels (the usual slop of desktop toolkits). */
const DRAG_THRESHOLD = 4;

function sameIndices(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((i, k) => i === b[k]);
}

export function useRubberBand(props: {
  /** The scrolling element the pointer goes down in. */
  scroller: RefObject<HTMLElement | null>;
  /** The element whose top-left is the origin of the layout's coordinates. */
  inner: RefObject<HTMLElement | null>;
  layout: Layout;
  /** The items the layout sets out, a new array for each listing. */
  items: readonly unknown[];
  sel: Sel;
  onBand(indices: number[], additive: boolean, base: Sel): void;
  onBackgroundClick(): void;
}): { onPointerDown(e: React.PointerEvent): void; band: Rect | null } {
  const [band, setBand] = useState<Rect | null>(null);
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    const { scroller, inner } = latest.current;
    const target = e.target as Element;
    if (e.button !== 0 || target.closest("[data-item], button, input")) return;
    const el = scroller.current;
    const box = inner.current;
    if (!el || !box) return;
    // The scrollbar is part of the scroller but not of the content.
    if (e.clientX >= el.getBoundingClientRect().left + el.clientWidth) return;
    const base = latest.current.sel;
    const additive = e.ctrlKey;
    const start = { x: e.clientX, y: e.clientY };
    let dragging = false;

    const local = (x: number, y: number) => {
      const r = box.getBoundingClientRect();
      return { x: x - r.left, y: y - r.top };
    };
    // In content coordinates from the start: the content may scroll under a
    // held pointer, and the corner where the press began scrolls with it.
    const origin = local(start.x, start.y);
    // The band follows the pointer once a frame, not once a pointer event, and the selection
    // changes only when the band covers other items: a pointer moves 60 to 120 times a second,
    // and each new selection draws the whole folder view again.
    let at = start;
    let frame: number | null = null;
    let covered: { items: readonly unknown[]; indices: number[] } | null = null;
    const draw = () => {
      frame = null;
      const a = origin;
      const b = local(at.x, at.y);
      const rect = {
        left: Math.min(a.x, b.x),
        top: Math.min(a.y, b.y),
        right: Math.max(a.x, b.x),
        bottom: Math.max(a.y, b.y),
      };
      setBand(rect);
      const { layout, items } = latest.current;
      const indices = bandIndices(layout, rect);
      // A new listing can put other items in the same places.
      if (covered !== null && covered.items === items && sameIndices(indices, covered.indices))
        return;
      covered = { items, indices };
      latest.current.onBand(indices, additive, base);
    };
    const onMove = (m: PointerEvent) => {
      if (!dragging && Math.hypot(m.clientX - start.x, m.clientY - start.y) < DRAG_THRESHOLD)
        return;
      dragging = true;
      at = { x: m.clientX, y: m.clientY };
      frame ??= requestAnimationFrame(draw);
    };
    const end = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", end);
      stop.current = null;
      setBand(null);
    };
    const onUp = () => {
      // The last place the pointer moved to is where the band ends, drawn or not.
      if (frame !== null) draw();
      if (!dragging && !additive) latest.current.onBackgroundClick();
      end();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", end);
    stop.current = end;
  }, []);

  return { onPointerDown, band };
}
