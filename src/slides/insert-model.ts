// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { ObjectOp, SlideBox } from "../ipc";

/** The side of a new shape, in points: an inch. */
const SHAPE_SIDE_PT = 72;
const TEXT_BOX_PT = [216, 36] as const;
const LINE_PT = 144;
/** The share of the slide's width a new table takes, and the height of each of its rows. */
const TABLE_SHARE = 2 / 3;
export const TABLE_ROW_PT = 29;

/** The preset outlines the Insert menu offers, by their DrawingML names (20.1.10.56). */
export const SHAPES = [
  ["rect", "Rectangle"],
  ["roundRect", "Rounded rectangle"],
  ["ellipse", "Ellipse"],
  ["triangle", "Triangle"],
  ["diamond", "Diamond"],
  ["rightArrow", "Block arrow"],
] as const;

export type Insertion =
  | { kind: "shape"; preset: string }
  | { kind: "textBox" }
  | { kind: "line" }
  | { kind: "table"; rows: number; columns: number };

export interface SlideSize {
  width: number;
  height: number;
}

/** A CSS pixel in points: a picture's pixels are taken at 96 to the inch. */
const PT_PER_PIXEL = 0.75;

/** The box of a new picture: its own size, shrunk to the slide where it is larger, mid slide. */
export function pictureBox(slide: SlideSize, width: number, height: number): SlideBox {
  const [w, h] = [width * PT_PER_PIXEL, height * PT_PER_PIXEL];
  const by = Math.min(1, slide.width / w, slide.height / h);
  return middle(slide, w * by, h * by);
}

/** The share of the slide's shorter side the box of a new 3-D model takes. */
const MODEL_SHARE = 1 / 2;
const MEDIA_SHARE = 1 / 2;
const SOUND_ICON_PT = 48;

/** The box of a new 3-D model: a square mid slide, which the engine fits the model into. */
export function modelBox(slide: SlideSize): SlideBox {
  const side = Math.min(slide.width, slide.height) * MODEL_SHARE;
  return middle(slide, side, side);
}

/** The box of a new video: 16:9 and `MEDIA_SHARE` of the slide's width. A sound is an icon. */
export function mediaBox(slide: SlideSize, video: boolean): SlideBox {
  if (!video) return middle(slide, SOUND_ICON_PT, SOUND_ICON_PT);
  const width = slide.width * MEDIA_SHARE;
  return middle(slide, width, (width * 9) / 16);
}

const middle = (slide: SlideSize, width: number, height: number): SlideBox => [
  (slide.width - width) / 2,
  (slide.height - height) / 2,
  width,
  height,
];

/** The change that puts a new object in the middle of the slide. */
export function insertion(what: Insertion, slide: SlideSize): ObjectOp {
  switch (what.kind) {
    case "shape": {
      const at = middle(slide, SHAPE_SIDE_PT, SHAPE_SIDE_PT);
      return { type: "insertShape", geometry: { preset: what.preset }, at };
    }
    case "textBox":
      return { type: "insertTextBox", at: middle(slide, ...TEXT_BOX_PT) };
    case "line": {
      const [x, y] = middle(slide, LINE_PT, 0);
      return {
        type: "insertConnector",
        preset: "straightConnector1",
        from: { at: [x, y] },
        to: { at: [x + LINE_PT, y] },
      };
    }
    case "table": {
      const { rows, columns } = what;
      const at = middle(slide, slide.width * TABLE_SHARE, rows * TABLE_ROW_PT);
      return { type: "insertTable", rows, columns, at };
    }
  }
}
