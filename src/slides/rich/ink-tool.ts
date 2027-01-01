// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { create } from "zustand";

export type InkMode = "pen" | "highlighter" | "eraser";

export interface InkTool {
  mode: InkMode;
  /** "RRGGBB", for the pen and for the highlighter. */
  pen: string;
  marker: string;
  /** The pen's width in points; the highlighter and the eraser go by their own. */
  width: number;
  /** The eraser takes every stroke it touches, not only the part under it. */
  whole: boolean;
}

export const INK_START: InkTool = {
  mode: "pen",
  pen: "000000",
  marker: "FFFF00",
  width: 2,
  whole: false,
};

/** How wide the highlighter draws, and how far the eraser reaches, in points. */
export const MARKER_WIDTH_PT = 14;
export const ERASER_RADIUS_PT = 5;

export const useInk = create<InkTool>(() => INK_START);
