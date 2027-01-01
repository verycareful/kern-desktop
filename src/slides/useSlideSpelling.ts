// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useMemo, useState } from "react";
import {
  slidesSelection,
  slidesSpelling,
  type Point,
  type SlideLayer,
  type SlideMisspelling,
  type SlidesHandle,
} from "../ipc";
import {
  sayCheckFailed,
  sayMissingDictionary,
  SPELL_PAUSE_MS,
  useSpelling,
} from "../spell/spelling";
import { isOwnLayer, samePos, shapeOf, toLayer } from "./text-model";
import type { Selection } from "./text-session";

// The unknown words of the slide in view, checked after each change of the slide once it has
// rested. The engine finds them, each in the language the deck gives its text, and says where
// they are drawn. The speaker notes are marked by their own box (SlideNotes.tsx).

/** An unknown word of the slide, and the boxes over it in the frame of its layer. */
export interface SlideMark extends SlideMisspelling {
  layer: number;
  quads: readonly (readonly Point[])[];
}

const NONE: readonly SlideMark[] = [];

/** The layer that draws a shape's text: its own, else the first group, which holds it. */
export function layerOfShape(layers: readonly SlideLayer[], shape: number): number | undefined {
  const own = layers.find((l) => isOwnLayer(l.id) && shapeOf(l.id) === shape);
  return (own ?? layers.find((l) => isOwnLayer(l.id) && l.kind === "group"))?.id;
}

export function useSlideSpelling(
  handle: SlidesHandle | undefined,
  slide: number,
  /** The slide as read, a new object after each change of it. */
  content: { layers: readonly SlideLayer[] } | null | undefined,
  document: string,
  /** What is selected: the marks of the text being typed in wait while the slide is read again. */
  selection: Selection
): readonly SlideMark[] {
  const { on, language, words, ignored } = useSpelling(document);
  const [checked, setChecked] = useState<{
    slide: number;
    content: unknown;
    marks: readonly SlideMark[];
  }>({ slide, content: null, marks: NONE });

  useEffect(() => {
    if (!on || handle === undefined || !content) return;
    let current = true;
    const check = async () => {
      const found = await slidesSpelling(handle, slide, language);
      found.missing.forEach(sayMissingDictionary);
      const marks: SlideMark[] = [];
      for (const mark of found.marks) {
        if (!current) return;
        const layer = layerOfShape(content.layers, mark.target.shape);
        if (layer === undefined) continue;
        const { target, from, to } = mark;
        const { quads } = await slidesSelection(handle, { target, from, to });
        marks.push({ ...mark, layer, quads });
      }
      if (current) setChecked({ slide, content, marks });
    };
    const timer = setTimeout(() => {
      check().catch((e: unknown) => {
        // A slide that changed under the check is checked again for its new content.
        if (current) sayCheckFailed(e, language);
      });
    }, SPELL_PAUSE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [handle, slide, content, on, language, words]);

  const typedIn = selection.kind === "text" ? selection.layer : null;
  const stale = checked.content !== content;
  return useMemo(() => {
    if (!on || checked.slide !== slide) return NONE;
    return checked.marks.filter((m) => !ignored.has(m.word) && !(stale && m.layer === typedIn));
  }, [on, checked, slide, ignored, stale, typedIn]);
}

/** How far under a word's box a point still counts as on it: its underline is drawn there. */
const UNDERLINE_PT = 2;

/** The mark whose word or underline is at a point of the slide, if any. */
export function markAtPoint(
  marks: readonly SlideMark[],
  layers: readonly SlideLayer[],
  at: Point
): SlideMark | undefined {
  return marks.find((mark) => {
    const layer = layers.find((l) => l.id === mark.layer);
    if (!layer) return false;
    const [x, y] = toLayer(layer, at);
    return mark.quads.some((quad) => {
      const xs = quad.map((p) => p[0]);
      const ys = quad.map((p) => p[1]);
      return (
        x >= Math.min(...xs) &&
        x <= Math.max(...xs) &&
        y >= Math.min(...ys) &&
        y <= Math.max(...ys) + UNDERLINE_PT
      );
    });
  });
}

/** The mark the caret stands in or at an end of, if any. */
export function markAtCaret(
  marks: readonly SlideMark[],
  selection: Selection
): SlideMark | undefined {
  if (selection.kind !== "text") return undefined;
  const { target, focus } = selection;
  return marks.find(
    (m) =>
      m.target.shape === target.shape &&
      `${m.target.cell}` === `${target.cell}` &&
      m.from.paragraph === focus.paragraph &&
      (samePos(m.from, focus) ||
        samePos(m.to, focus) ||
        (m.from.offset < focus.offset && focus.offset < m.to.offset))
  );
}
