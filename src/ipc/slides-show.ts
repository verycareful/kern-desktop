// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { invoke, invokeBytes } from "./invoke";
import { readSlideFrame, type SlideInfo, type SlidePicture, type SlidesHandle } from "./slides";

// The slide show: Kern's own commands for its windows, and the engine's commands for the moves,
// the frames of animations and transitions, and pictures of a slide at any moment.

const cmd = (name: string) => `plugin:kernkraft-tauri|${name}`;

export interface ShowConfig {
  handle: SlidesHandle;
  /** The slide to begin on; null for the first shown. */
  from: number | null;
  presenter: boolean;
  /** The size of every slide, in points. */
  width: number;
  height: number;
  slides: readonly SlideInfo[];
}

export const showStart = (config: ShowConfig) => invoke<void>("show_start", { config });
export const showInfo = () => invoke<ShowConfig>("show_info");
export const showEnd = (handle: SlidesHandle) => invoke<void>("show_end", { handle });

export type ShowOp =
  | { type: "start"; from: number | null; custom: number | null; presenter: boolean }
  | { type: "next" | "previous" | "clickThrough" | "stop" }
  | { type: "goTo"; slide: number }
  | { type: "click"; origin: "master" | "layout" | "slide"; shape: number; at: [number, number] }
  | { type: "blank"; colour: "black" | "white" };

export type ShowMove =
  | { type: "stay" | "step" | "fired" | "end" | "exit" }
  | { type: "slide"; from: number | null; to: number; forward: boolean }
  | { type: "url"; url: string }
  | { type: "media"; shape: number }
  | { type: "blank"; colour: "black" | "white" | null }
  | { type: "refused"; why: "program" | "macro" | "file" | "unknown"; macro: string | null };

export interface TransitionInfo {
  kind: string;
  duration: number;
  onClick: boolean;
  after: number | null;
  morph: boolean;
}

export interface Fired {
  sequence: number;
  clicks: number;
  /** Null where it runs until the next click. */
  duration: number | null;
}

export interface Standing {
  move: ShowMove;
  slide: number | null;
  step: number;
  clicks: number;
  duration: number | null;
  fired: Fired[];
  triggers: { shape: number; clicks: number }[];
  following: number | null;
  advanceAfter: number | null;
  transition: TransitionInfo | null;
  blank: "black" | "white" | null;
  presenter: boolean;
  kiosk: boolean;
}

export type PiecePart =
  { type: "background" } | { type: "paragraphs" | "characters"; from: number; to: number };

export type Matrix = [a: number, b: number, c: number, d: number, e: number, f: number];

export interface FramePiece {
  part: PiecePart | null;
  visible: boolean;
  opacity: number;
  transform: Matrix;
  clip: [number, number][][] | null;
}

export interface FrameLayer {
  layer: number;
  shape: number;
  pieces: FramePiece[];
}

export interface SlideFrame {
  duration: number | null;
  layers: FrameLayer[];
}

export interface FiredAt {
  sequence: number;
  clicks: number;
  ms: number;
}

export const slidesShow = (handle: SlidesHandle, op: ShowOp) =>
  invoke<Standing>(cmd("slides_show"), { request: { handle, op } });

/** What the animations change `ms` into step `step`; finished where `ms` is not given. */
export const slidesFrame = (
  handle: SlidesHandle,
  slide: number,
  step: number,
  ms?: number,
  fired: FiredAt[] = []
) => invoke<SlideFrame>(cmd("slides_frame"), { request: { handle, slide, step, ms, fired } });

export interface TransitionPiece {
  side: "from" | "to";
  /** `[source x, source y, x, y]`, in fractions of the slide. */
  vertices: [number, number, number, number][];
  opacity: number;
  shade: number;
}

export const slidesTransition = (handle: SlidesHandle, slide: number, ms: number) =>
  invoke<{ pieces: TransitionPiece[]; flash: number }>(cmd("slides_transition"), {
    request: { handle, slide, ms },
  });

/** The whole slide `width` pixels wide: at the start of step `step`, or after its last. */
export const slidesStill = async (
  handle: SlidesHandle,
  slide: number,
  width: number,
  step?: number
): Promise<SlidePicture> =>
  readSlideFrame(
    await invokeBytes(cmd("slides_still"), { request: { handle, slide, width, step } })
  );

export const slidesMorphPicture = async (
  handle: SlidesHandle,
  from: number,
  to: number,
  ms: number,
  width: number
): Promise<SlidePicture> =>
  readSlideFrame(
    await invokeBytes(cmd("slides_morph_picture"), { request: { handle, from, to, ms, width } })
  );

/** One layer, or one part of it, drawn at `scale` pixels to the point. */
export const slidesRenderPart = async (
  handle: SlidesHandle,
  slide: number,
  layer: number,
  revision: number,
  scale: number,
  part: PiecePart | null
): Promise<SlidePicture> =>
  readSlideFrame(
    await invokeBytes(cmd("slides_render"), {
      handle,
      slide,
      layer,
      revision,
      scale,
      area: null,
      part,
    })
  );
