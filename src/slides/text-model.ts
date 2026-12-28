// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { LINE_BREAK, toWireError, type Point, type SlideLayer, type TextPos } from "../ipc";

// Pure helpers for text on a slide: places in a body, and the way between a point of the slide as
// seen and a point of a layer's own frame.

export const samePos = (a: TextPos, b: TextPos): boolean =>
  a.paragraph === b.paragraph && a.offset === b.offset;

export const comparePos = (a: TextPos, b: TextPos): number =>
  a.paragraph !== b.paragraph ? a.paragraph - b.paragraph : a.offset - b.offset;

/** The two ends of a selection, the earlier first. */
export const ordered = (a: TextPos, b: TextPos): [from: TextPos, to: TextPos] =>
  comparePos(a, b) <= 0 ? [a, b] : [b, a];

/** The end of a body, from its paragraphs. */
export function endOf(paragraphs: readonly string[]): TextPos {
  const last = Math.max(0, paragraphs.length - 1);
  return { paragraph: last, offset: paragraphs[last]?.length ?? 0 };
}

/** The nearest place of `paragraphs` to `pos`, for a place an undo may have taken away. */
export function clampPos(paragraphs: readonly string[], pos: TextPos): TextPos {
  const end = endOf(paragraphs);
  if (pos.paragraph > end.paragraph) return end;
  return {
    paragraph: pos.paragraph,
    offset: Math.min(pos.offset, paragraphs[pos.paragraph]?.length ?? 0),
  };
}

/** The text between two places, as the clipboard holds it: a newline between paragraphs and for a
 *  line break. */
export function textBetween(paragraphs: readonly string[], a: TextPos, b: TextPos): string {
  const [from, to] = ordered(a, b);
  const out: string[] = [];
  for (let p = from.paragraph; p <= to.paragraph; p++) {
    const text = paragraphs[p] ?? "";
    out.push(
      text.slice(p === from.paragraph ? from.offset : 0, p === to.paragraph ? to.offset : undefined)
    );
  }
  return out.join("\n").split(LINE_BREAK).join("\n");
}

/** The word around a place, as a double click selects it, trailing spaces included. */
export function wordAt(text: string, offset: number): [from: number, to: number] {
  const words = [...new Intl.Segmenter(undefined, { granularity: "word" }).segment(text)];
  let at = words.findIndex((w) => offset < w.index + w.segment.length);
  if (at < 0) at = words.length - 1;
  const found = words[at];
  if (!found) return [0, 0];
  let to = found.index + found.segment.length;
  const next = words[at + 1];
  if (found.isWordLike && next && /^ +$/.test(next.segment)) to += next.segment.length;
  return [found.index, to];
}

/** Where the turn and the mirroring of a layer are about. */
const middle = ({ rect: [x, y, w, h] }: SlideLayer): Point => [x + w / 2, y + h / 2];

/** A point of the slide as seen, in the layer's own upright frame. */
export function toLayer(layer: SlideLayer, [px, py]: Point): Point {
  const [cx, cy] = middle(layer);
  const turn = (layer.rotation * Math.PI) / 180;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const [dx, dy] = [px - cx, py - cy];
  return [
    cx + (layer.flip[0] ? -1 : 1) * (dx * cos + dy * sin),
    cy + (layer.flip[1] ? -1 : 1) * (dy * cos - dx * sin),
  ];
}

/** How far inside the edge of an object, in points, a press takes the object and not its text. */
export const EDGE_PT = 4;

/** Whether a point of the layer's own frame is in its box, grown by `slack` points. */
export function inBox(layer: SlideLayer, [x, y]: Point, slack = 0): boolean {
  const [left, top, width, height] = layer.rect;
  return (
    x >= left - slack && x <= left + width + slack && y >= top - slack && y <= top + height + slack
  );
}

/** Whether a point of the layer's own frame is by the edge of its box. */
export const onEdge = (layer: SlideLayer, at: Point): boolean =>
  inBox(layer, at, EDGE_PT) && !inBox(layer, at, -EDGE_PT);

// A layer's id carries where its object stands in its high half: the slide's own objects are the
// only ones that can be picked and typed in (kernkraft-pptx `Origin`, `draw.rs` `layer_id`).
const ORIGIN_UNIT = 2 ** 32;
const SLIDE_ORIGIN = 3;

export const isOwnLayer = (id: number): boolean => Math.floor(id / ORIGIN_UNIT) === SLIDE_ORIGIN;

/** The engine found no text where one was asked for. */
export const noText = (e: unknown): boolean => {
  const kind = toWireError(e).kind;
  return kind === "NoText" || kind === "BadPosition" || kind === "NoShape";
};

/** The shape a layer of the slide's own draws. */
export const shapeOf = (id: number): number => id % ORIGIN_UNIT;

/** The front most of the slide's own objects under a point of the slide. */
export function ownLayerAt(layers: readonly SlideLayer[], at: Point): SlideLayer | null {
  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i]!;
    if (isOwnLayer(layer.id) && inBox(layer, toLayer(layer, at), EDGE_PT)) return layer;
  }
  return null;
}

/** A point of the layer's own frame, on the slide as seen. */
export function fromLayer(layer: SlideLayer, [px, py]: Point): Point {
  const [cx, cy] = middle(layer);
  const turn = (layer.rotation * Math.PI) / 180;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const [dx, dy] = [(layer.flip[0] ? -1 : 1) * (px - cx), (layer.flip[1] ? -1 : 1) * (py - cy)];
  return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
}

/** The SVG transform that turns and mirrors the layer's own frame as the layer is shown. */
export function layerTransform(layer: SlideLayer): string | undefined {
  if (!layer.rotation && !layer.flip[0] && !layer.flip[1]) return undefined;
  const [cx, cy] = middle(layer);
  const flips = `scale(${layer.flip[0] ? -1 : 1} ${layer.flip[1] ? -1 : 1})`;
  return `translate(${cx} ${cy}) rotate(${layer.rotation}) ${flips} translate(${-cx} ${-cy})`;
}
