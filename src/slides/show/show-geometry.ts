// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { Matrix, SlideLayer, TransitionInfo, TransitionPiece } from "../../ipc";

// The transforms a show draws by, in slide points as the engine gives them.

/** What turns and mirrors a layer's upright picture to where the slide shows it. */
export function restingMatrix(layer: SlideLayer): Matrix {
  const [x, y, w, h] = layer.rect;
  const [cx, cy] = [x + w / 2, y + h / 2];
  const turn = (layer.rotation * Math.PI) / 180;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const [mx, my] = [layer.flip[0] ? -1 : 1, layer.flip[1] ? -1 : 1];
  const [a, b, c, d] = [cos * mx, sin * mx, -sin * my, cos * my];
  return [a, b, c, d, cx - a * cx - c * cy, cy - b * cx - d * cy];
}

/** `matrix` as CSS takes it, on a box laid at `cssPerPt` CSS pixels to the point. */
export const cssMatrix = ([a, b, c, d, e, f]: Matrix, cssPerPt: number): string =>
  `matrix(${a}, ${b}, ${c}, ${d}, ${e * cssPerPt}, ${f * cssPerPt})`;

/** A CSS clip path round each of the areas; none of them shows nothing. */
export function cssClip(areas: [number, number][][] | null, cssPerPt: number): string | undefined {
  if (areas === null) return undefined;
  const paths = areas.map(
    (area) => `M${area.map(([x, y]) => `${x * cssPerPt} ${y * cssPerPt}`).join(" L")} Z`
  );
  return `path("${paths.join(" ") || "M0 0 Z"}")`;
}

/**
 * The canvas transform that carries the triangle `from` of a picture onto `to`; null for a
 * triangle with no area.
 */
export function triangleMatrix(
  from: readonly (readonly [number, number])[],
  to: readonly (readonly [number, number])[]
): Matrix | null {
  const [[x0, y0], [x1, y1], [x2, y2]] = from as [
    [number, number],
    [number, number],
    [number, number],
  ];
  const [[u0, v0], [u1, v1], [u2, v2]] = to as [
    [number, number],
    [number, number],
    [number, number],
  ];
  const det = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
  if (Math.abs(det) < 1e-9) return null;
  const a = ((u1 - u0) * (y2 - y0) - (u2 - u0) * (y1 - y0)) / det;
  const c = ((u2 - u0) * (x1 - x0) - (u1 - u0) * (x2 - x0)) / det;
  const b = ((v1 - v0) * (y2 - y0) - (v2 - v0) * (y1 - y0)) / det;
  const d = ((v2 - v0) * (x1 - x0) - (v1 - v0) * (x2 - x0)) / det;
  return [a, b, c, d, u0 - a * x0 - c * y0, v0 - b * x0 - d * y0];
}

/** Paints the pieces of a transition's moment: the two slides' pictures, in paint order. */
export function paintTransition(
  ctx: CanvasRenderingContext2D,
  from: CanvasImageSource,
  to: CanvasImageSource,
  width: number,
  height: number,
  frame: { pieces: readonly TransitionPiece[]; flash: number }
): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = "black";
  ctx.fillRect(0, 0, width, height);
  for (const piece of frame.pieces) {
    const source = piece.side === "from" ? from : to;
    const points = piece.vertices.map(([sx, sy, x, y]) => ({
      s: [sx * width, sy * height] as const,
      at: [x * width, y * height] as const,
    }));
    for (let i = 1; i + 1 < points.length; i++) {
      const triangle = [points[0]!, points[i]!, points[i + 1]!];
      const matrix = triangleMatrix(
        triangle.map((p) => p.s),
        triangle.map((p) => p.at)
      );
      if (!matrix) continue;
      ctx.save();
      ctx.beginPath();
      triangle.forEach((p, n) => (n ? ctx.lineTo(...p.at) : ctx.moveTo(...p.at)));
      ctx.closePath();
      ctx.clip();
      ctx.globalAlpha = piece.opacity;
      ctx.setTransform(...matrix);
      ctx.drawImage(source, 0, 0, width, height);
      if (piece.shade > 0) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = piece.opacity * piece.shade;
        ctx.fillRect(0, 0, width, height);
      }
      ctx.restore();
    }
  }
  if (frame.flash > 0) {
    ctx.save();
    ctx.globalAlpha = frame.flash;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
}

/** A slide arriving: the one left, the one arriving and how it arrives. */
export interface Change {
  from: number;
  to: number;
  transition: TransitionInfo;
}

/** Whether a transition has anything to play. */
export const plays = (t: TransitionInfo | null): t is TransitionInfo =>
  t !== null && t.duration > 0 && t.kind !== "none" && t.kind !== "cut";
