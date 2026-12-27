// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { Point, ShowOp, ShowStroke, SlideInfo, SlideLayer } from "../../ipc";
import { inBox, shapeOf, toLayer, EDGE_PT } from "../text-model";

// What a key, a click or a swipe asks of a running show. A presenter remote sends the same keys
// as a keyboard: Page Up and Page Down, B or full stop, F5 and Escape.

export type ShowCommand = ShowOp | { type: "end" };

const NEXT = new Set(["ArrowRight", "ArrowDown", "PageDown", " ", "Enter", "n", "N"]);
const PREVIOUS = new Set(["ArrowLeft", "ArrowUp", "PageUp", "Backspace", "p", "P"]);
const END = new Set(["Escape", "-"]);
const BLACK = new Set(["b", "B", "."]);
const WHITE = new Set(["w", "W", ","]);

/** Digits typed so far, which Enter takes as the number of the slide to go to. */
export interface KeyState {
  digits: string;
}

/** The command `key` gives, with the digits to remember; null where it gives none. */
export function keyCommand(
  key: string,
  state: KeyState,
  slides: readonly SlideInfo[]
): ShowCommand | null {
  if (/^[0-9]$/.test(key)) {
    state.digits += key;
    return null;
  }
  const typed = state.digits;
  state.digits = "";
  if (key === "Enter" && typed) {
    const to = slides[Number(typed) - 1];
    return to ? { type: "goTo", slide: to.id } : null;
  }
  if (NEXT.has(key)) return { type: "next" };
  if (PREVIOUS.has(key)) return { type: "previous" };
  if (END.has(key)) return { type: "end" };
  if (BLACK.has(key)) return { type: "blank", colour: "black" };
  if (WHITE.has(key)) return { type: "blank", colour: "white" };
  if (key === "Home" || key === "End") {
    const shown = slides.filter((s) => !s.hidden);
    const to = key === "Home" ? shown[0] : shown[shown.length - 1];
    return to ? { type: "goTo", slide: to.id } : null;
  }
  return null;
}

/** The layer id's high half: where its object stands (kernkraft-pptx `Origin`). */
const ORIGIN_UNIT = 2 ** 32;
const ORIGINS = [null, "master", "layout", "slide"] as const;

/** A click at `at` in slide points: on the front most object there, or on none. */
export function clickCommand(layers: readonly SlideLayer[], at: Point): ShowOp {
  for (let i = layers.length - 1; i >= 0; i--) {
    const layer = layers[i]!;
    const origin = ORIGINS[Math.floor(layer.id / ORIGIN_UNIT)];
    if (origin && inBox(layer, toLayer(layer, at), EDGE_PT)) {
      return { type: "click", origin, shape: shapeOf(layer.id), at };
    }
  }
  return { type: "clickThrough" };
}

const PEN_COLOUR = "FF0000";
const PEN_WIDTH_PT = 2;

/** A stroke of the show's pen, begun at `at`. */
export const penStroke = (slide: number, at: [number, number]): ShowStroke => ({
  slide,
  points: [at],
  colour: PEN_COLOUR,
  width: PEN_WIDTH_PT,
});
