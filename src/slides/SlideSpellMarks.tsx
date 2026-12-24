// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { Point, SlideLayer } from "../ipc";
import { layerTransform } from "./text-model";
import type { SlideMark } from "./useSlideSpelling";

/** The length of one wave of the underline and its height, in slide points. */
const WAVE_PT = 4;
const AMPLITUDE_PT = 1.2;

/** A wavy line from `a` to `b`. */
export function wave([ax, ay]: Point, [bx, by]: Point): string {
  const length = Math.hypot(bx - ax, by - ay);
  if (length === 0) return "";
  const [ux, uy] = [(bx - ax) / length, (by - ay) / length];
  const half = WAVE_PT / 2;
  let path = `M${ax} ${ay}`;
  for (let done = 0, side = 1; done < length; done += half, side = -side) {
    const end = Math.min(done + half, length);
    const mid = (done + end) / 2;
    const off = AMPLITUDE_PT * side;
    path += ` Q${ax + ux * mid - uy * off} ${ay + uy * mid + ux * off} ${ax + ux * end} ${ay + uy * end}`;
  }
  return path;
}

// The underlines of the unknown words, over the slide in slide points and turned with their
// layers. A box's corners run from its top left, clockwise, so its bottom edge is the last two.
export function SlideSpellMarks(props: {
  marks: readonly SlideMark[];
  layers: readonly SlideLayer[];
  width: number;
  height: number;
}) {
  if (props.marks.length === 0) return null;
  return (
    <svg
      className="kern-slide-overlay"
      viewBox={`0 0 ${props.width} ${props.height}`}
      preserveAspectRatio="none"
      aria-hidden
    >
      {props.marks.map((mark, i) => {
        const layer = props.layers.find((l) => l.id === mark.layer);
        if (!layer) return null;
        return (
          <g
            key={i}
            transform={layerTransform(layer)}
            data-testid="slide-misspelled"
            data-mark={i}
            data-word={mark.word}
          >
            {mark.quads.map((quad, q) => (
              <path key={q} className="kern-slide-misspelled" d={wave(quad[3]!, quad[2]!)} />
            ))}
          </g>
        );
      })}
    </svg>
  );
}
