// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { Guide, Point, SlideBox, SlideLayer } from "../ipc";
import { fromLayer } from "./text-model";
import type { Selection, TextView } from "./text-session";

/** How far an arrow key moves or sizes an object, in points, and how far with Ctrl. */
export const NUDGE_PT = 6;
export const FINE_NUDGE_PT = 1;
/** The least width or height an object is sized to, in points. */
export const LEAST_SIDE_PT = 1;

/** The way each arrow key points. */
export const ARROWS = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
} as const satisfies Record<string, Point>;

export type Arrow = keyof typeof ARROWS;

export const isArrow = (key: string): key is Arrow => key in ARROWS;

/** The box with its right and bottom sides moved, its top left corner kept. */
export const grown = ([x, y, width, height]: SlideBox, [dx, dy]: Point): SlideBox => [
  x,
  y,
  Math.max(LEAST_SIDE_PT, width + dx),
  Math.max(LEAST_SIDE_PT, height + dy),
];

/** How far the pointer goes, in points, before a press becomes a drag. */
export const DRAG_SLOP_PT = 2;
/** The side of a sizing handle, and how near its middle a press takes it, in points. */
export const HANDLE_PT = 6;

/** A sizing handle: which sides of the box it moves, -1 the left or top one, 1 the other. */
export type Handle = readonly [x: -1 | 0 | 1, y: -1 | 0 | 1];

export const HANDLES: readonly Handle[] = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];

export const handlePoint = ([x, y, width, height]: SlideBox, [hx, hy]: Handle): Point => [
  x + ((hx + 1) / 2) * width,
  y + ((hy + 1) / 2) * height,
];

/** The handle of the box by a point of the layer's own frame. */
export const handleAt = (box: SlideBox, [px, py]: Point): Handle | null =>
  HANDLES.find((handle) => {
    const [x, y] = handlePoint(box, handle);
    return Math.abs(px - x) <= HANDLE_PT && Math.abs(py - y) <= HANDLE_PT;
  }) ?? null;

/** One side of the box after a drag: where it starts and how long it is. */
const side = (start: number, length: number, to: number, way: number, centred: boolean) => {
  if (way === 0) return length;
  const still = centred ? start + length / 2 : way > 0 ? start : start + length;
  return Math.max(LEAST_SIDE_PT, way * (to - still) * (centred ? 2 : 1));
};

const placed = (start: number, length: number, next: number, way: number, centred: boolean) =>
  centred || way === 0 ? start + (length - next) / 2 : way > 0 ? start : start + length - next;

/**
 * The box a handle dragged to `to`, a point of the layer's own frame, gives the layer. `keep`
 * holds the proportion at a corner, and `centred` the middle. The answer is the upright box:
 * a turned object's middle moves with its sides.
 */
export function resized(
  layer: SlideLayer,
  [hx, hy]: Handle,
  [px, py]: Point,
  { keep, centred }: { keep: boolean; centred: boolean }
): SlideBox {
  const [x, y, width, height] = layer.rect;
  let w = side(x, width, px, hx, centred);
  let h = side(y, height, py, hy, centred);
  if (keep && hx !== 0 && hy !== 0 && width > 0 && height > 0) {
    const by = Math.max(w / width, h / height);
    [w, h] = [width * by, height * by];
  }
  const left = placed(x, width, w, hx, centred);
  const top = placed(y, height, h, hy, centred);
  const [cx, cy] = fromLayer(layer, [left + w / 2, top + h / 2]);
  return [cx - w / 2, cy - h / 2, w, h];
}

/** How far above the box the turning handle stands, in points. */
export const ROTATE_REACH_PT = 18;
/** One step of turning, for the keys and with Shift held by the pointer, in degrees. */
export const ROTATE_STEP_DEG = 15;

export const rotateHandle = ([x, y, width]: SlideBox): Point => [
  x + width / 2,
  y - ROTATE_REACH_PT,
];

export const byRotateHandle = (box: SlideBox, [px, py]: Point): boolean => {
  const [x, y] = rotateHandle(box);
  return Math.abs(px - x) <= HANDLE_PT && Math.abs(py - y) <= HANDLE_PT;
};

/** How far the pointer went round the middle of the box, clockwise in degrees. */
export function turnedBy(
  [x, y, width, height]: SlideBox,
  from: Point,
  to: Point,
  stepped: boolean
): number {
  const angle = ([px, py]: Point) =>
    (Math.atan2(py - y - height / 2, px - x - width / 2) * 180) / Math.PI;
  const by = ((angle(to) - angle(from) + 540) % 360) - 180;
  return stepped ? Math.round(by / ROTATE_STEP_DEG) * ROTATE_STEP_DEG : by;
}

/** The side of the handle in the middle of a 3-D model that turns it, in points. */
export const SPIN_HANDLE_PT = 24;
/** How far a drag across the whole of a model's box turns it, in degrees. */
export const SPIN_DEG_PER_BOX = 180;
/** One step of turning a model from the menu, in degrees. */
export const SPIN_STEP_DEG = 15;

export const bySpinHandle = ([x, y, width, height]: SlideBox, [px, py]: Point): boolean =>
  Math.hypot(px - x - width / 2, py - y - height / 2) <= SPIN_HANDLE_PT / 2;

/**
 * The degrees about the screen's vertical and horizontal a drag from `from` to `to`, points of
 * the layer's own frame, turns a model: right and down are positive.
 */
export const spunBy = (
  [, , width, height]: SlideBox,
  from: Point,
  to: Point
): [aboutUp: number, aboutRight: number] => [
  ((to[0] - from[0]) / Math.max(LEAST_SIDE_PT, width)) * SPIN_DEG_PER_BOX,
  ((to[1] - from[1]) / Math.max(LEAST_SIDE_PT, height)) * SPIN_DEG_PER_BOX,
];

/** The selection that holds these layers, the last of them first in hand; none for no layers. */
export const holding = (ids: readonly number[]): Selection => {
  const layer = ids[ids.length - 1];
  return layer === undefined ? { kind: "none" } : { kind: "object", layer, also: ids.slice(0, -1) };
};

/** Every layer a selection holds, the one in hand last. */
export const heldIds = (selection: Selection): number[] => {
  if (selection.kind === "none") return [];
  if (selection.kind === "text") return [selection.layer];
  return [...selection.also, selection.layer];
};

/** How far the objects being dragged have gone, in points; null while none is moved. */
export function moveOf(
  { ghost, selection }: Pick<TextView, "ghost" | "selection">,
  layers: readonly SlideLayer[]
): Point | null {
  if (!ghost || selection.kind === "none") return null;
  const inHand = layers.find((l) => l.id === selection.layer);
  if (!inHand) return null;
  const [x, y, width, height] = inHand.rect;
  return ghost[2] === width && ghost[3] === height ? [ghost[0] - x, ghost[1] - y] : null;
}

/** How near a line a dragged object's side or middle snaps to it, in points. */
export const SNAP_PT = 4;
/** The grid's drawn lines, and the steps a dragged object takes while it shows, in points. */
export const GRID_LINE_PT = 36;
export const GRID_SNAP_PT = 6;

/** How far one axis of a box is from the nearest line in reach, and that line. */
function nearest(start: number, length: number, lines: readonly number[]) {
  let best: { off: number; at: number } | null = null;
  for (const at of lines) {
    for (const side of [start, start + length / 2, start + length]) {
      const off = at - side;
      if (Math.abs(off) <= SNAP_PT && (!best || Math.abs(off) < Math.abs(best.off))) {
        best = { off, at };
      }
    }
  }
  return best;
}

/**
 * A moved box pulled onto the lines in reach, each axis by itself, with the lines taken. An axis
 * no line takes keeps to the grid where one shows.
 */
export function snapped(
  [x, y, width, height]: SlideBox,
  guides: readonly Guide[],
  grid: boolean
): { box: SlideBox; lines: Guide[] } {
  const lines: Guide[] = [];
  const axis = (vertical: boolean, start: number, length: number) => {
    const found = nearest(
      start,
      length,
      guides.filter((g) => g.vertical === vertical).map((g) => g.at)
    );
    if (found) {
      lines.push({ vertical, at: found.at });
      return start + found.off;
    }
    return grid ? Math.round(start / GRID_SNAP_PT) * GRID_SNAP_PT : start;
  };
  return { box: [axis(true, x, width), axis(false, y, height), width, height], lines };
}
