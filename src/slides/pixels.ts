// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { paintPixels } from "../pdf/pixels";

const BYTES_PER_PIXEL = 4;
const OPAQUE = 255;

/**
 * Turns premultiplied RGBA8 into the straight RGBA8 a canvas takes. An opaque or empty pixel is
 * the same in both, and a slide is mostly those, so only the others are worked on.
 */
export function unpremultiply(pixels: Uint8Array): Uint8Array {
  const straight = new Uint8Array(pixels);
  for (let at = 0; at < straight.length; at += BYTES_PER_PIXEL) {
    const alpha = straight[at + 3]!;
    if (alpha === OPAQUE || alpha === 0) continue;
    for (let channel = at; channel < at + 3; channel += 1) {
      straight[channel] = Math.min(OPAQUE, Math.round((straight[channel]! * OPAQUE) / alpha));
    }
  }
  return straight;
}

/** Puts a picture from the slides engine, premultiplied, on `canvas`. */
export function paintSlidePixels(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  pixels: Uint8Array
): void {
  paintPixels(canvas, width, height, unpremultiply(pixels));
}
