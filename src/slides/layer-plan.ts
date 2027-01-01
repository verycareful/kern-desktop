// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { SlideBox, SlideLayer } from "../ipc";
import { CSS_PX_PER_PT, PAGE_MARGIN } from "../pdf/page-geometry";

// Which parts of which layers are worth drawing for what the view shows. Everything here is in
// slide points; a layer's `bounds` and the areas asked for are in its upright frame, before it
// is turned and mirrored about the middle of its `rect`.

/** A whole layer of up to this many pixels is drawn in one picture: 64 MB of RGBA. */
export const MAX_WHOLE_PIXELS = 16_000_000;

/** A picture to ask for. `area` is null for the whole layer. */
export interface Want {
  layer: number;
  revision: number;
  /** Pixels to the point. */
  scale: number;
  area: SlideBox | null;
}

/** The part both boxes cover, or null when they share none. */
export function intersect(a: SlideBox, b: SlideBox): SlideBox | null {
  const left = Math.max(a[0], b[0]);
  const top = Math.max(a[1], b[1]);
  const right = Math.min(a[0] + a[2], b[0] + b[2]);
  const bottom = Math.min(a[1] + a[3], b[1] + b[3]);
  return right > left && bottom > top ? [left, top, right - left, bottom - top] : null;
}

/** Rounding of pixels and turns, in points, that does not count as sticking out. */
const SLACK = 0.01;

export function contains(outer: SlideBox, inner: SlideBox): boolean {
  return (
    inner[0] >= outer[0] - SLACK &&
    inner[1] >= outer[1] - SLACK &&
    inner[0] + inner[2] <= outer[0] + outer[2] + SLACK &&
    inner[1] + inner[3] <= outer[1] + outer[3] + SLACK
  );
}

/**
 * The part of a layer's upright frame that shows in `view`, a box of the slide as seen: the box
 * around `view` turned and mirrored back, inside the layer's bounds. Null when none of the layer
 * is in it.
 */
export function uprightPart(layer: SlideLayer, view: SlideBox): SlideBox | null {
  const [x, y, width, height] = layer.rect;
  const cx = x + width / 2;
  const cy = y + height / 2;
  const turn = (layer.rotation * Math.PI) / 180;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const [mx, my] = [layer.flip[0] ? -1 : 1, layer.flip[1] ? -1 : 1];
  const corners = [
    [view[0], view[1]],
    [view[0] + view[2], view[1]],
    [view[0], view[1] + view[3]],
    [view[0] + view[2], view[1] + view[3]],
  ].map(([px, py]) => {
    const dx = px! - cx;
    const dy = py! - cy;
    return [cx + mx * (dx * cos + dy * sin), cy + my * (dy * cos - dx * sin)] as const;
  });
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  return intersect([left, top, Math.max(...xs) - left, Math.max(...ys) - top], layer.bounds);
}

/**
 * What to ask for of one layer, the first first: the part in view ahead of the rest, and only
 * parts of a layer too large to draw whole. `visible` is what the view shows of the slide and
 * `near` what it may show after a small scroll; a layer outside `near` is not asked for.
 */
export function wantsOf(
  layer: SlideLayer,
  visible: SlideBox | null,
  near: SlideBox,
  scale: number
): Want[] {
  const around = uprightPart(layer, near);
  if (!around) return [];
  const want = (area: SlideBox | null): Want => ({
    layer: layer.id,
    revision: layer.revision,
    scale,
    area,
  });
  const inView = visible ? uprightPart(layer, visible) : null;
  const whole = layer.bounds[2] * scale * (layer.bounds[3] * scale) <= MAX_WHOLE_PIXELS;
  if (whole) {
    return inView && !contains(inView, layer.bounds) ? [want(inView), want(null)] : [want(null)];
  }
  if (inView && !contains(inView, around)) return [want(inView), want(around)];
  return [want(around)];
}

/** A picture already held, as far as it decides what is still to be asked for. */
export interface Held {
  revision: number;
  scale: number;
  area: SlideBox | null;
}

/** Whether `held` shows everything `want` asks for. */
export function satisfies(held: Held | undefined, want: Want): boolean {
  if (!held || held.revision !== want.revision || held.scale !== want.scale) return false;
  if (held.area === null) return true;
  return want.area !== null && contains(held.area, want.area);
}

/** The factor at which the slide fits the view with its margin. */
export function fitFactor(width: number, height: number, view: { width: number; height: number }) {
  if (width <= 0 || height <= 0 || view.width <= 0 || view.height <= 0) return 1;
  const room = (space: number, size: number) =>
    Math.max(1, space - 2 * PAGE_MARGIN) / (size * CSS_PX_PER_PT);
  return Math.min(room(view.width, width), room(view.height, height));
}
