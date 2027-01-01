// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { emitTo, listen, type UnlistenFn } from "@tauri-apps/api/event";
import { invoke, invokeBytes } from "./invoke";
import type { SlidesChanged, SlideBox, TextRange } from "./slides";
import type { StrokePoint } from "./slides-rich";
import { currentWindowLabel } from "./window-label";
import type { WirePath } from "./wire-path";
import { readSlideFrame, type SlideInfo, type SlidePicture, type SlidesHandle } from "./slides";

// The slide show: Kern's own commands for its windows, and the engine's commands for the moves,
// the frames of animations and transitions, and pictures of a slide at any moment.

const cmd = (name: string) => `plugin:kernkraft-tauri|${name}`;

/** The bytes of the little-endian length at the head of an answer of bytes. */
const FRAME_LENGTH_BYTES = 4;

export interface ShowConfig {
  handle: SlidesHandle;
  /** The slide to begin on; null for the first shown. */
  from: number | null;
  /** The custom show to play, by its id; null plays the deck. */
  custom: number | null;
  /** The show is a rehearsal, which times each slide. */
  rehearse: boolean;
  presenter: boolean;
  /** The window that holds the deck; Kern fills it in. */
  owner?: string;
  /** The deck cannot be changed, so ink drawn in the show cannot be kept. */
  readOnly: boolean;
  /** The person has agreed to run this deck's macros since it was opened. */
  macrosAllowed: boolean;
  /** The size of every slide, in points. */
  width: number;
  height: number;
  slides: readonly SlideInfo[];
}

export const showStart = (config: ShowConfig) => invoke<void>("show_start", { config });
export const showInfo = () => invoke<ShowConfig>("show_info");
export const showSwap = () => invoke<void>("show_swap");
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
  | { type: "background" }
  | { type: "paragraphs" | "characters"; from: number; to: number }
  /** A shape inside a group, cut out so that it can move on its own. */
  | { type: "member"; shape: number };

export type Matrix = [a: number, b: number, c: number, d: number, e: number, f: number];

/** A colour change under way, passed back to the renderer as the frame gave it. */
export interface Tint {
  attribute: string;
  from: number[] | null;
  to: number[] | null;
  shift: [number, number, number];
  progress: number;
}

/** The colours and letter styles an emphasis effect gives a shape, for a render to draw. */
export interface Emphasis {
  tints: Tint[];
  styles: Record<string, string>;
}

export interface FramePiece extends Emphasis {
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
  part: PiecePart | null,
  emphasis?: Emphasis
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
      emphasis,
    })
  );

// What the windows of a show say to each other. The show's window holds the show; the presenter
// view asks it to move, draw and point, and is told where it stands. Each stroke goes to the
// window that holds the deck as it is drawn, so that it is there however the show ends.

export interface ShowStroke {
  slide: number;
  points: StrokePoint[];
  /** "RRGGBB". */
  colour: string;
  /** In points. */
  width: number;
}

export type PointerMode = "arrow" | "pen" | "laser";

export type PresenterAsk =
  | { type: "hello" | "erase" }
  | { type: "command"; op: ShowOp | { type: "end" } }
  | { type: "stroke"; stroke: ShowStroke }
  | { type: "laser"; at: [number, number] | null };

export interface ShowState {
  standing: Standing;
  /** The slide on screen, which the end screen leaves behind it. */
  slide: number;
  over: boolean;
  ink: ShowStroke[];
}

export interface ShowMessages {
  /** To the show's window, from the presenter view. */
  "kern://show-ask": PresenterAsk;
  /** To the presenter view. */
  "kern://show-state": ShowState;
  /** To the window that holds the deck. */
  "kern://show-stroke": { handle: SlidesHandle; stroke: ShowStroke };
  "kern://show-erased": { handle: SlidesHandle; slide: number };
  "kern://show-ended": { handle: SlidesHandle };
  /** How long a rehearsal has spent on each slide so far, `[slide, milliseconds]`. */
  "kern://show-timings": { handle: SlidesHandle; timings: [number, number][] };
  "kern://show-macros-allowed": { handle: SlidesHandle };
  /** A macro run in the show changed the deck. */
  "kern://show-changed": { handle: SlidesHandle; changed: SlidesChanged };
}

export const tellShow = <K extends keyof ShowMessages>(
  window: string,
  name: K,
  payload: ShowMessages[K]
): Promise<void> => emitTo(window, name, payload);

export const onShow = <K extends keyof ShowMessages>(
  name: K,
  heard: (payload: ShowMessages[K]) => void
): Promise<UnlistenFn> => {
  const target = currentWindowLabel();
  // Outside Tauri's webview, as in the browser preview, there is no show to hear from.
  if (target === null) return Promise.resolve(() => undefined);
  return listen<ShowMessages[K]>(name, (e) => heard(e.payload), { target });
};

export interface MediaClip {
  shape: number;
  name: string;
  kind: "audio" | "video";
  source:
    { embedded: true; contentType: string; size: number } | { embedded: false; address: string };
  /** Milliseconds cut from the start and from the end. */
  trimStart: number;
  trimEnd: number;
  volume: number;
  mute: boolean;
  start: "whenClicked" | "inClickSequence" | "automatically";
  loop: boolean;
  acrossSlides: boolean;
  captions: { label: string; language: string }[];
}

/** A change to how a clip plays (`setMedia`); what is left out stays. Times are milliseconds. */
export interface MediaChange {
  trim?: [number, number];
  fade?: [number, number];
  volume?: number;
  mute?: boolean;
  start?: MediaClip["start"];
  loop?: boolean;
  acrossSlides?: number;
  hideWhenStopped?: boolean;
  fullScreen?: boolean;
}

export const slidesMedia = (handle: SlidesHandle, slide: number) =>
  invoke<{ clips: MediaClip[] }>(cmd("slides_media"), { handle, slide });

/** The bytes of an answer that is the length of its head, the head and then the bytes. */
const answered = (frame: Uint8Array<ArrayBufferLike>): Uint8Array<ArrayBuffer> => {
  const head = new DataView(frame.buffer, frame.byteOffset).getUint32(0, true);
  return new Uint8Array(frame.subarray(FRAME_LENGTH_BYTES + head));
};

/** The `size` bytes of a clip the deck holds. */
export const slidesMediaBytes = async (
  handle: SlidesHandle,
  slide: number,
  shape: number,
  size: number
): Promise<Uint8Array<ArrayBuffer>> =>
  answered(
    await invokeBytes(cmd("slides_media_bytes"), {
      request: { handle, slide, shape, from: 0, length: size },
    })
  );

/** The WebVTT bytes of the clip's caption track at `index`, from 0. */
export const slidesCaption = async (
  handle: SlidesHandle,
  slide: number,
  shape: number,
  index: number
): Promise<Uint8Array<ArrayBuffer>> =>
  answered(await invokeBytes(cmd("slides_caption"), { request: { handle, slide, shape, index } }));

/** Adds the WebVTT file at `path` to the clip; the label is the file's name where none is given. */
export const slidesAddCaption = (
  handle: SlidesHandle,
  slide: number,
  shape: number,
  path: WirePath,
  label?: string,
  language?: string
) =>
  invoke<SlidesChanged>(cmd("slides_add_caption"), {
    handle,
    slide,
    shape,
    path,
    label,
    language,
  });

/** Asks for a file of captions. Null when the chooser is closed. */
export const pickCaptions = (title: string) => invoke<WirePath | null>("pick_captions", { title });

/** Gives the paragraphs of `range` the picture in a file as their bullet. */
export const slidesPictureBullet = (handle: SlidesHandle, range: TextRange, path: WirePath) =>
  invoke<SlidesChanged>(cmd("slides_picture_bullet"), { handle, range, path });

/** Fills the shapes with the picture in a file, or the slide's background where none is named. */
export const slidesPictureFill = (
  handle: SlidesHandle,
  slide: number,
  shapes: readonly number[],
  path: WirePath,
  tile: boolean
) => invoke<SlidesChanged>(cmd("slides_picture_fill"), { handle, slide, shapes, path, tile });

/**
 * Writes what was typed into a text box of the show's slide: the one edit the show makes itself.
 */
export const showType = (slide: number, shape: number, text: string) =>
  invoke<SlidesChanged>("show_type", { slide, shape, text });

export const pickTheme = (title: string) => invoke<WirePath | null>("pick_theme", { title });

/** Gives a master the theme of a theme file, a presentation or a template. */
export const slidesApplyThemeFile = (request: {
  handle: SlidesHandle;
  master: number;
  path: WirePath;
}) => invoke<SlidesChanged>(cmd("slides_apply_theme_file"), { request });

/** The file an object of a slide embeds. */
export interface EmbeddedFile {
  name: string;
  /** The program that made it, as the file names it; empty where it names none. */
  program: string;
  /** In bytes. */
  size: number;
}

export const slidesEmbeddedFile = (handle: SlidesHandle, slide: number, shape: number) =>
  invoke<EmbeddedFile>(cmd("slides_embedded_file"), { handle, slide, shape });

export const slidesSaveEmbedded = (request: {
  handle: SlidesHandle;
  slide: number;
  shape: number;
  path: WirePath;
  replace: boolean;
}) => invoke<unknown>(cmd("slides_save_embedded"), { request });

export const pickMedia = (title: string) => invoke<WirePath | null>("pick_media", { title });

/** Puts a video or sound file on a slide, in the box given. */
export const slidesInsertMedia = (
  handle: SlidesHandle,
  slide: number,
  path: WirePath,
  at: SlideBox
) => invoke<SlidesChanged>(cmd("slides_insert_media"), { handle, slide, path, at });

/** Gives a clip the picture in a file, shown while it does not play. */
export const slidesSetPoster = (
  handle: SlidesHandle,
  slide: number,
  shape: number,
  path: WirePath
) => invoke<SlidesChanged>(cmd("slides_set_poster"), { handle, slide, shape, path });

// The animations and the transition of a slide, as the editor lists and changes them.

export type EffectStart = "onClick" | "withPrevious" | "afterPrevious";
export type EffectClass = "entrance" | "emphasis" | "exit" | "path" | "media";

export interface Effect {
  shape: number;
  /** The shape whose click starts it, where it is not part of the slide's own steps. */
  trigger: number | null;
  start: EffectStart;
  class: EffectClass;
  preset: number | null;
  effect: string | null;
  /** Which way, or how much, where the effect has a choice. */
  option: string | null;
  /** Milliseconds. */
  duration: number | null;
  delay: number;
  path: string | null;
}

export type TimingOp =
  | {
      type: "addEffect";
      shape: number;
      class: EffectClass;
      effect: string;
      start: EffectStart;
      /** One effect for each paragraph, each after the first on a click of its own. */
      byParagraph?: boolean;
    }
  /** Starts the effect on a click of the shape `trigger`, or with the slide's steps. */
  | { type: "setTrigger"; effect: number; trigger: number | null }
  | { type: "removeEffect"; effect: number }
  | { type: "reorderEffect"; effect: number; to: number }
  | { type: "setStart"; effect: number; start: EffectStart }
  | { type: "setDuration" | "setDelay"; effect: number; ms: number }
  | { type: "setPath"; effect: number; path: string }
  | { type: "setOption"; effect: number; option: string }
  | {
      type: "setTransition";
      change: { kind?: string; duration?: number; onClick?: boolean; after?: number | null };
    }
  | { type: "applyToAll" };

/** A named run of slides, in the order it shows them. */
export interface CustomShow {
  id: number;
  name: string;
  slides: number[];
}

export const slidesAnimations = (handle: SlidesHandle, slide: number) =>
  invoke<{ effects: Effect[]; customShows: CustomShow[] }>(cmd("slides_animations"), {
    handle,
    slide,
  });

/** The transition by which the slide arrives. */
export const slidesTransitionOf = (handle: SlidesHandle, slide: number) =>
  invoke<TransitionInfo>(cmd("slides_transition"), { request: { handle, slide } });
