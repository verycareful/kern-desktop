// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { invoke, invokeBytes, toWireError } from "./invoke";
import type { JobId } from "./pdf";
import type { WirePath } from "./wire-path";

// One typed function per `slides_*` command of the `kernkraft` plugin the app sends
// (kernkraft-tauri, src/slides_cmds.rs and kernkraft-slides-engine). Argument names are the
// camelCase of the Rust parameters; field names inside an answer are the engine's own.
//
// Lengths are slide points and rotations degrees clockwise. A slide is named by the id the deck
// gives it, never by its position.

const cmd = (name: string) => `plugin:kernkraft-tauri|${name}`;

/** The bytes of the little-endian length at the head of a render frame. */
const FRAME_LENGTH_BYTES = 4;
const BYTES_PER_PIXEL = 4;

/** The number `slides_open` answers; every later call names the deck by it. */
export type SlidesHandle = number;

/** `[x, y, width, height]` in slide points. */
export type SlideBox = [x: number, y: number, width: number, height: number];

export type Backend =
  | { gpu: true; api: "vulkan" | "opengl"; chip: string }
  | { gpu: false; reason: "NoGpu" | "SoftwareGpu" | "AfterCrash" | "Lost"; detail: string };

export interface ReplacedFont {
  family: string;
  /** The family that stands in for it. */
  by: string;
}

/** Something the deck holds that is not drawn or not read, on one slide or (null) in the deck. */
export interface SlideProblem {
  slide: number | null;
  what: string;
}

export interface SlideInfo {
  id: number;
  name: string;
  hidden: boolean;
}

export interface SlidesOpened {
  handle: SlidesHandle;
  slides: SlideInfo[];
  width: number;
  height: number;
  readOnly: boolean;
  replacedFonts: ReplacedFont[];
  problems: SlideProblem[];
  backend: Backend;
}

export type LayerKind =
  | "background"
  | "shape"
  | "connector"
  | "picture"
  | "media"
  | "group"
  | "table"
  | "chart"
  | "diagram"
  | "object"
  | "other";

/** One object of a slide, drawn upright; the app turns it about the middle of `rect`. */
export interface SlideLayer {
  id: number;
  /** A picture asked for at another revision is refused as `Outdated`. */
  revision: number;
  rect: SlideBox;
  /** Where its picture is, effects included. */
  bounds: SlideBox;
  rotation: number;
  flip: [horizontal: boolean, vertical: boolean];
  kind: LayerKind;
  name: string;
  alt: string;
}

export interface SlideContent {
  background: SlideLayer | null;
  layers: SlideLayer[];
  notes: string;
  replacedFonts: ReplacedFont[];
  problems: SlideProblem[];
}

/** Premultiplied RGBA8, row by row, placed at `left`, `top` pixels of the slide at its scale. */
export interface SlidePicture {
  width: number;
  height: number;
  left: number;
  top: number;
  backend: Backend;
  pixels: Uint8Array;
}

export interface SlideMatch {
  slide: number;
  layer: number;
  /** `[row, column]` for text in a table cell. */
  cell: [number, number] | null;
  text: string;
}

export const slidesOpen = (path: WirePath, job?: JobId) =>
  invoke<SlidesOpened>(cmd("slides_open"), { path, job });

export const slidesClose = (handle: SlidesHandle) =>
  invoke<{ closed: boolean }>(cmd("slides_close"), { handle });

export const slidesSlide = (handle: SlidesHandle, slide: number) =>
  invoke<SlideContent>(cmd("slides_slide"), { handle, slide });

/** Draws one layer at `scale` pixels to the point; `area` limits it to a part. */
export const slidesRender = async (
  handle: SlidesHandle,
  slide: number,
  layer: number,
  revision: number,
  scale: number,
  area: SlideBox | null,
  job?: JobId
): Promise<SlidePicture> =>
  readSlideFrame(
    await invokeBytes(cmd("slides_render"), {
      handle,
      slide,
      layer,
      revision,
      scale,
      area,
      job,
    })
  );

/** The whole slide as one picture `width` pixels wide. */
export const slidesThumbnail = async (
  handle: SlidesHandle,
  slide: number,
  width: number,
  job?: JobId
): Promise<SlidePicture> =>
  readSlideFrame(await invokeBytes(cmd("slides_thumbnail"), { handle, slide, width, job }));

export const slidesSearch = (
  handle: SlidesHandle,
  query: string,
  matchCase: boolean,
  job?: JobId
) => invoke<{ matches: SlideMatch[] }>(cmd("slides_search"), { handle, query, matchCase, job });

export const slidesCancel = (job: JobId) =>
  invoke<{ running: boolean }>(cmd("slides_cancel"), { job });

export const slidesSetSystemFonts = () =>
  invoke<{ unreadable_dirs: number }>(cmd("slides_set_system_fonts"));

export const slidesTryGpuAgain = () => invoke<{ backend: Backend }>(cmd("slides_try_gpu_again"));

/**
 * Reads a render frame: a 32-bit little-endian length, that many bytes of JSON (`width`,
 * `height`, `left`, `top`, `backend`), then the pixels. A frame of any other shape is a broken
 * bridge and rejects with an `Ipc` error.
 */
export function readSlideFrame(frame: Uint8Array): SlidePicture {
  const broken = (what: string) => toWireError(`slides_render answered a broken frame: ${what}`);
  if (frame.length < FRAME_LENGTH_BYTES) throw broken("it is shorter than its length");
  const view = new DataView(frame.buffer, frame.byteOffset, frame.length);
  const pixelsStart = FRAME_LENGTH_BYTES + view.getUint32(0, true);
  if (pixelsStart > frame.length) throw broken("the answer runs past its end");
  let answer: unknown;
  try {
    answer = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        frame.subarray(FRAME_LENGTH_BYTES, pixelsStart)
      )
    );
  } catch (e) {
    throw broken(`the answer is not JSON (${e instanceof Error ? e.message : String(e)})`);
  }
  if (typeof answer !== "object" || answer === null) throw broken("the answer is not an object");
  const { width, height, left, top, backend } = answer as Record<string, unknown>;
  const count = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;
  if (!count(width) || !count(height) || !Number.isInteger(left) || !Number.isInteger(top)) {
    throw broken("the answer has no size or place");
  }
  if (typeof backend !== "object" || backend === null || !("gpu" in backend)) {
    throw broken("the answer does not say what drew it");
  }
  const pixels = frame.subarray(pixelsStart);
  if (pixels.length !== width * height * BYTES_PER_PIXEL) {
    throw broken(`${pixels.length} bytes of pixels for a picture of ${width} by ${height}`);
  }
  return {
    width,
    height,
    left: left as number,
    top: top as number,
    backend: backend as Backend,
    pixels,
  };
}
