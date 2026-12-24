// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { Point, SlideBox } from "../ipc";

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
