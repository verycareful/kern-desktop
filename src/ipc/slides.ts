// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { invoke, invokeBytes, toWireError } from "./invoke";
import type { JobId } from "./pdf";
import type { RichEdit } from "./slides-rich";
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
  /** The deck is saved with a password. */
  protected: boolean;
  /** Read from an old binary presentation, which is never written. */
  converted: boolean;
  /** The deck holds macros, which only a `.pptm`, `.ppsm` or `.potm` keeps. */
  macros: boolean;
  /** What that old presentation held that the deck does not. */
  notCarried: SlideProblem[];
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
  /** An ActiveX control: a label, a button or a text box. */
  | "control"
  | "model"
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

/** An ActiveX control of a slide. */
export interface SlideControl {
  shape: number;
  name: string;
  kind: "label" | "commandButton" | "textBox";
  caption: string;
  text: string;
  /** `OLE_COLOR`: `0x00BBGGRR`, or from `0x80000000` a colour of the system. */
  foreColour: number;
  backColour: number;
  opaque: boolean;
  wraps: boolean;
  multiLine: boolean;
  /** On the slide, in points; `rotation` in degrees about its middle. */
  bounds: {
    x: number;
    y: number;
    width: number;
    height: number;
    rotation: number;
    flipHorizontal: boolean;
    flipVertical: boolean;
  };
  align: "left" | "right" | "centre";
  font: { name: string; size: number; bold: boolean; italic: boolean; underline: boolean };
}

export interface SlideContent {
  background: SlideLayer | null;
  layers: SlideLayer[];
  /** The controls among the layers. */
  controls?: SlideControl[];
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

/**
 * `dateFormat` is the system's short date pattern, which a chart's dates follow. A protected deck
 * opens only with its `password`: without it the error is `PasswordNeeded`, and `WrongPassword`
 * where it is not the one.
 */
export const slidesOpen = (
  path: WirePath,
  job?: JobId,
  dateFormat?: string | null,
  password?: string
) => invoke<SlidesOpened>(cmd("slides_open"), { path, job, dateFormat, password });

/** Sets the password the next save writes the deck with, or with null removes it. */
export const slidesSetPassword = (handle: SlidesHandle, password: string | null) =>
  invoke<{ protected: boolean; modified: boolean }>(cmd("slides_set_password"), {
    request: { handle, password },
  });

/** The system's short date pattern in `d`, `M`, `y`; null where its date is not all numbers. */
export const systemDateFormat = () => invoke<string | null>("system_date_format");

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

// Editing. A place in text is a paragraph and an offset in UTF-16 code units, as a JavaScript
// string counts them; a line break inside a paragraph is `LINE_BREAK`. Points are slide points in
// the layer's own frame, before it is turned and mirrored.

/** What `slides_paragraphs` holds for a line break that does not end its paragraph. */
export const LINE_BREAK = "\u000b";

export interface TextPos {
  paragraph: number;
  offset: number;
}

/** A text body: a shape's, or a table cell's at `[row, column]`. */
export interface TextTarget {
  slide: number;
  shape: number;
  cell: [row: number, column: number] | null;
}

export interface TextRange {
  target: TextTarget;
  from: TextPos;
  to: TextPos;
}

export type SlideColour = { rgb: string } | { theme: string } | "none";

export interface RunStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  /** Points. */
  size?: number;
  /** How far above the baseline, as a percentage of the size. */
  baseline?: number;
  colour?: SlideColour;
  highlight?: SlideColour;
  typeface?: string;
  caps?: "none" | "small" | "all";
  /** A kind of underline, such as `wavy`, in place of `underline`. */
  underlineStyle?: string;
  /** In place of `strike`. */
  strikeStyle?: "none" | "single" | "double";
  /** The letters' own outline; null takes it away. */
  outline?: { colour: ColourChoice; width: number } | null;
  /** The letters' own shadow, glow and reflection. */
  effects?: ShapeEffects;
  /** Points added between characters. */
  spacing?: number;
}

export type SlideAlign = "left" | "center" | "right" | "justify" | "distributed";

export interface ParagraphChange {
  align?: SlideAlign;
  level?: number;
  line?: LineSpacing;
  before?: LineSpacing;
  after?: LineSpacing;
  rtl?: boolean;
  /** Points from the box's left inset to where the paragraph's lines start. */
  marginLeft?: number;
  /** Points the first line starts to the right of the others; negative for a hanging list. */
  indent?: number;
  /** The paragraph's tab stops, in place of those it has; points from its left edge. */
  tabs?: { position: number; align: "left" | "center" | "right" | "decimal" }[];
}

/** A percentage of the line's height, or points. */
export type LineSpacing = { percent: number } | { points: number };

export type ListKind =
  "none" | { bullet: string } | { numbered: { scheme: string; start: number } };

export type SlideLink =
  { url: string } | { slide: number } | "nextSlide" | "previousSlide" | "firstSlide" | "lastSlide";

/** How shapes are made into one, as PowerPoint names it. */
export type MergeKind = "union" | "combine" | "fragment" | "intersect" | "subtract";

/** Where an object goes among the others. */
export type Depth = "front" | "back" | "forward" | "backward";

/** The side or middle objects are lined up by. */
export type Edge = "left" | "centre" | "right" | "top" | "middle" | "bottom";

/** Where a new connector's end is. */
/** A place on the slide, or a connection site of an object, which the connector then stays on. */
export type ConnectorEnd = { at: Point } | { site: { shape: number; site: number } };

/** A block of a table's cells, rows and columns counted from 0. */
export interface CellBlock {
  row: number;
  column: number;
  rows: number;
  columns: number;
}

export type CellFill =
  "none" | "inherited" | { solid: { colour: ColourChoice; transparency: number } };

/** Changes to a line; what is left out stays as it is. */
export interface LineChange {
  fill?: CellFill;
  /** In points. */
  width?: number;
  /** An `ST_PresetLineDashVal`. */
  dash?: string;
  /** An `ST_LineEndType`, at the line's start and end. */
  start?: string;
  end?: string;
}

export type ShapeFill = CellFill | { gradient: { stops: [number, ColourChoice][]; angle: number } };

/** An object's effects, replacing what it had. */
export interface ShapeEffects {
  shadow: {
    colour: ColourChoice;
    transparency: number;
    blur: number;
    distance: number;
    direction: number;
  } | null;
  glow: [ColourChoice, number] | null;
  softEdge: number | null;
  reflection: boolean;
  /** The radius of a blur, in points. */
  blur?: number | null;
}

/** Shares of one: light from -1 to 1, the rest from 0. */
export type PictureChange =
  | { crop: { left: number; top: number; right: number; bottom: number } }
  | { light: { brightness: number; contrast: number } }
  | { transparency: number }
  | { recolour: "grayscale" | "washout" | null };

/** A colour as given: `RRGGBB` or one of the theme's. */
export type ColourChoice = { rgb: string } | { theme: string };

/** Which parts of a table its style picks out. */
export interface TableStyleOptions {
  firstRow: boolean;
  lastRow: boolean;
  firstColumn: boolean;
  lastColumn: boolean;
  bandedRows: boolean;
  bandedColumns: boolean;
}

export type TableOp =
  /** Before the row or column numbered `at`, or after the last. */
  | { type: "insertRows"; at: number; count: number }
  | { type: "insertColumns"; at: number; count: number }
  | { type: "deleteRows"; at: number; count: number }
  | { type: "deleteColumns"; at: number; count: number }
  | ({ type: "mergeCells" } & CellBlock)
  | { type: "splitCell"; row: number; column: number; rows: number; columns: number }
  | {
      type: "setBorders";
      cells: CellBlock;
      sides: Record<"left" | "right" | "top" | "bottom" | "insideAcross" | "insideDown", boolean>;
      line: LineChange;
    }
  | { type: "setCellFill"; cells: CellBlock; fill: CellFill }
  /** How the cells' text stands in them; what is left out stays. Margins in points. */
  | {
      type: "setCellText";
      cells: CellBlock;
      margins?: [number, number, number, number];
      anchor?: TextAnchor;
      direction?: TextDirection;
    }
  /** `id` names a style of the deck's style list, or is null for none. */
  | { type: "setStyle"; id: string | null; options: TableStyleOptions }
  /** Sizes in points. */
  | { type: "resizeRow"; row: number; height: number }
  | { type: "resizeColumn"; column: number; width: number }
  /** Text as a spreadsheet puts it on the clipboard, from the given cell on. */
  | { type: "paste"; row: number; column: number; text: string };

/** A change to the objects of a slide; boxes and distances are in slide points. */
/** A change of a shape's 3-D; what is not named stays as it is. Lengths in points. */
export type ThreeDChange =
  | { type: "clear" }
  | {
      type: "set";
      bevel?: { type: "none" } | { type: "preset"; preset: string; width: number; height: number };
      depth?: number;
      depthColour?: { type: "automatic" } | { type: "colour"; colour: ColourChoice };
      material?: string;
      camera?: { preset: string; rotation?: [number, number, number]; fieldOfView?: number };
      light?: string;
    };

/** A shape's 3-D as the file has it. */
export interface ThreeDShown {
  own: boolean;
  bevel: { preset: string; width: number; height: number } | null;
  depth: number;
  depthColour: ShownColour | null;
  material: string | null;
  camera: {
    preset: string;
    rotation: [number, number, number] | null;
    fieldOfView: number | null;
    /** The turn and field of view the camera stands at, its own or its preset's. */
    effectiveRotation: [number, number, number] | null;
    effectiveFieldOfView: number | null;
  } | null;
  light: string | null;
}

export type ObjectOp =
  | { type: "setThreeD"; shapes: number[]; change: ThreeDChange }
  | { type: "setFill"; shapes: number[]; fill: ShapeFill }
  | { type: "setLine"; shapes: number[]; line: LineChange }
  | { type: "setEffects"; shapes: number[]; effects: ShapeEffects }
  | { type: "setPicture"; shape: number; change: PictureChange }
  | { type: "rename"; shape: number; name: string }
  | { type: "setAlt"; shape: number; title: string; description: string }
  | { type: "setHidden"; shapes: number[]; hidden: boolean }
  | { type: "setTextBox"; shapes: number[]; change: TextBoxChange }
  /** Sets one adjustment of a preset shape, by its guide's name. */
  | { type: "setAdjust"; shape: number; guide: string; value: number }
  /** Puts handle `handle` of `ObjectDetails.handles` at `to`, in the same points. */
  | { type: "dragHandle"; shape: number; handle: number; to: Point }
  /** Gives an object the outline of a preset shape; a picture is cropped to it. */
  | { type: "setGeometry"; shape: number; geometry: { preset: string } }
  /** Puts a point of `ObjectDetails.points` at `to`, in the same points. */
  | { type: "movePoint"; shape: number; path: number; command: number; point: number; to: Point }
  /** Turns a preset shape's outline into points of its own; connection sites stay. */
  | { type: "makeFreeform"; shape: number }
  /** Halves the segment that command `command` draws; the outline stays as it was. */
  | { type: "addPoint"; shape: number; path: number; command: number }
  /** Takes out command `command` and the point it ends at. */
  | { type: "removePoint"; shape: number; path: number; command: number }
  | { type: "table"; shape: number; op: TableOp }
  /** Writes what was typed into a text box control. */
  | { type: "setControl"; shape: number; change: { text: string } }
  | { type: "insertShape"; geometry: { preset: string }; at: SlideBox }
  | { type: "insertTextBox"; at: SlideBox }
  | { type: "insertTable"; rows: number; columns: number; at: SlideBox }
  | { type: "insertConnector"; preset: string; from: ConnectorEnd; to: ConnectorEnd }
  /** Moves a connector's ends; one left out stays as it is. */
  | { type: "setConnectorEnds"; shape: number; from?: ConnectorEnd; to?: ConnectorEnd }
  | { type: "move"; shapes: number[]; by: Point }
  | { type: "resize"; shape: number; to: SlideBox }
  | { type: "delete"; shapes: number[] }
  | { type: "order"; shapes: number[]; to: Depth }
  | { type: "flip"; shapes: number[]; horizontal: boolean }
  /** One object alone is lined up with the slide. */
  | { type: "align"; shapes: number[]; edge: Edge; toSlide: boolean }
  | { type: "distribute"; shapes: number[]; across: boolean; toSlide: boolean }
  | { type: "group"; shapes: number[] }
  | { type: "merge"; shapes: number[]; how: MergeKind }
  /** Keeps no more of each picture than `dpi` pixels to the inch of what is shown. */
  | { type: "compressPictures"; shapes: number[]; dpi: number }
  | { type: "ungroup"; shape: number }
  /** Degrees clockwise, about each object's own middle. */
  | { type: "rotate"; shapes: number[]; by: number }
  /** Turns a 3-D model as a drag does: about the screen's vertical, then its horizontal. */
  | { type: "rotateModel"; shape: number; aboutUp: number; aboutRight: number }
  /** Sets a 3-D model's turns about x, y and z, in degrees. */
  | { type: "setView"; shape: number; turns: Turns };

export interface SlideLayout {
  id: string;
  name: string;
  kind: string;
}

/** A change to the list of slides, or to slides as a whole. */
export type SlideOp =
  | { type: "add"; at: number; layout: string }
  | { type: "duplicate"; slides: number[] }
  | { type: "delete"; slides: number[] }
  /** Puts the slides at place `to` among those that stay. */
  | { type: "move"; slides: number[]; to: number }
  | { type: "hide"; slides: number[]; hidden: boolean }
  | { type: "changeLayout"; slides: number[]; layout: string }
  | { type: "reset"; slides: number[] }
  /**
   * The slide size in points. With `scale`, objects keep their proportions and the middle of
   * the slide; text sizes stay.
   */
  | { type: "setSize"; width: number; height: number; scale: boolean }
  /** Null follows the layout again. */
  | { type: "setBackground"; slides: number[]; fill: ShapeFill | null }
  /** The notes as plain text, a line for each paragraph. */
  | { type: "setNotes"; slide: number; text: string }
  /** Names the section that starts at this slide; null takes it into the one before. */
  | { type: "setSection"; at: number; name: string | null };

export type SlideEdit =
  | { type: "slides"; op: SlideOp }
  /** Puts the slides last copied at place `at`, keeping their look or taking this deck's. */
  | { type: "pasteSlides"; at: number; look: "source" | "target" }
  | { type: "object"; slide: number; op: ObjectOp }
  /** Puts the objects last copied on a slide. */
  | { type: "paste"; slide: number }
  | { type: "insertText"; range: TextRange; text: string; style?: RunStyle }
  | { type: "deleteText"; range: TextRange }
  | { type: "joinParagraph"; target: TextTarget; paragraph: number }
  | { type: "setRunStyle"; range: TextRange; style: RunStyle }
  | { type: "setParagraphStyle"; range: TextRange; change: ParagraphChange }
  | { type: "setList"; range: TextRange; list: ListKind }
  | { type: "setLink"; range: TextRange; link: SlideLink | null }
  | { type: "replaceAll"; query: string; matchCase: boolean; wholeWord: boolean; with: string }
  | { type: "applyStyle"; range: TextRange }
  | RichEdit;

/** What a change answers: what to draw again and where the deck and the caret stand. */
export interface SlidesChanged {
  /** Slides to be drawn again as a whole. */
  redrawn: number[];
  /** The shapes an edit of objects made or changed. */
  shapes?: number[];
  layers: { slide: number; layer: number; revision: number }[];
  slides: SlideInfo[] | null;
  caret: (TextPos & { target: TextTarget }) | null;
  modified: boolean;
  /** What undo and redo would take back and make again; null when there is nothing. */
  undo: string | null;
  redo: string | null;
  /** The size of a slide and the deck's sections, as they stand now. */
  width?: number;
  height?: number;
  sections?: { name: string; slides: number[] }[];
}

export interface SlidesComposed extends SlidesChanged {
  composing: TextRange;
}

export type CaretMovement =
  | "clusterBack"
  | "clusterForward"
  | "wordBack"
  | "wordForward"
  | "lineStart"
  | "lineEnd"
  | { lineUp: number }
  | { lineDown: number };

export type Point = [x: number, y: number];

export interface CaretShape {
  top: Point;
  bottom: Point;
  /** What moving up and down keeps to. */
  column: number;
}

export interface TextPlace {
  at: TextPos;
  /** The place is the end of the line before, where the two sides stand apart. */
  upstream: boolean;
}

export type StyleState = "off" | "on" | "mixed";

export interface SelectionStyle {
  bold: StyleState;
  italic: StyleState;
  underline: StyleState;
  strike: StyleState;
  size: number | null;
  typeface: string | null;
  align: SlideAlign | null;
  level: number | null;
  bullet: StyleState;
  numbered: StyleState;
}

export type SaveQuestion = "removesSignature" | "dropsMacros";

export interface SlidesSaved {
  saved: boolean;
  /** What the person has to agree to before anything is written. */
  asks: SaveQuestion[];
  modified: boolean;
}

export const slidesEdit = (handle: SlidesHandle, edits: SlideEdit[], name?: string) =>
  invoke<SlidesChanged>(cmd("slides_edit"), { request: { handle, edits, name } });

/** Holds the objects for a later `paste` edit. */
export const slidesCopy = (handle: SlidesHandle, slide: number, shapes: number[]) =>
  invoke<Record<string, never>>(cmd("slides_copy"), { request: { handle, slide, shapes } });

/** Puts the picture file on a slide, stretched to the box. */
export const slidesInsertPicture = (
  handle: SlidesHandle,
  slide: number,
  path: WirePath,
  at: SlideBox
) => invoke<SlidesChanged>(cmd("slides_insert_picture"), { handle, slide, path, at });

/** Asks for a 3-D model file (binary glTF). Null when the chooser is closed. */
export const pickModel = (title: string) => invoke<WirePath | null>("pick_model", { title });

/** Puts the `.glb` model on a slide, fitted into the box. */
export const slidesInsertModel = (
  handle: SlidesHandle,
  slide: number,
  path: WirePath,
  at: SlideBox
) => invoke<SlidesChanged>(cmd("slides_insert_model"), { handle, slide, path, at });

/** Turns about x, y and z, in degrees. */
export type Turns = [x: number, y: number, z: number];

export interface ModelInfo {
  /** How the slide shows the model now. */
  turns: Turns;
  /** The animations the model's file carries. */
  animations: { name: string; ms: number }[];
}

export const slidesModelInfo = (handle: SlidesHandle, slide: number, shape: number) =>
  invoke<ModelInfo>(cmd("slides_model_info"), { handle, slide, shape });

/** What to draw a model as, without changing the slide. */
export interface ModelLook {
  handle: SlidesHandle;
  slide: number;
  shape: number;
  /** The turns to start from; the stored ones where absent. */
  turns?: Turns;
  /** Degrees dragged about the screen's vertical and horizontal. */
  drag?: [aboutUp: number, aboutRight: number];
  /** The place of an animation in `ModelInfo.animations`, and how far into it. */
  animation?: number;
  ms?: number;
  /** Drawn small, for a model on the move. */
  moving: boolean;
}

/** A model alone, as a frame of `size` points about the middle of its box. */
export interface ModelPicture extends SlidePicture {
  size: [width: number, height: number];
  turns: Turns;
}

export const slidesModelPicture = async (request: ModelLook): Promise<ModelPicture> => {
  const frame = await invokeBytes(cmd("slides_model_picture"), { request });
  const { picture, answer } = readFrame(frame);
  const { size, turns } = answer;
  const numbers = (v: unknown, n: number) =>
    Array.isArray(v) && v.length === n && v.every(Number.isFinite);
  if (!numbers(size, 2) || !numbers(turns, 3)) {
    throw toWireError("slides_model_picture answered a broken frame: it has no size or turns");
  }
  return { ...picture, size: size as ModelPicture["size"], turns: turns as Turns };
};

/** A line a dragged object snaps to: the slide's edges and middles and other objects'. */
export interface Guide {
  vertical: boolean;
  at: number;
}

/** The lines the objects of `moving` can snap to. */
export const slidesGuides = (handle: SlidesHandle, slide: number, moving: number[]) =>
  invoke<{ guides: Guide[] }>(cmd("slides_guides"), { request: { handle, slide, moving } });

export const slidesLayouts = (handle: SlidesHandle) =>
  invoke<{ layouts: SlideLayout[] }>(cmd("slides_layouts"), { request: { handle } });

/** Holds whole slides for a later `pasteSlides` edit, in this deck or another. */
export const slidesCopySlides = (handle: SlidesHandle, slides: number[]) =>
  invoke<Record<string, never>>(cmd("slides_copy"), {
    request: { handle, slide: null, slides },
  });

/** The deck's sections: `slides_open` names none, and a change of nothing answers them. */
export const slidesSections = async (handle: SlidesHandle) =>
  (await slidesEdit(handle, [])).sections ?? [];

export interface SlideTheme {
  name: string;
  dark: boolean;
  /** `RRGGBB`, the theme's colours in the order the file lists them. */
  colours: string[];
}

export const slidesThemes = () => invoke<{ themes: SlideTheme[] }>(cmd("slides_themes"));

/** Writes a new deck at `path`, where nothing may be yet. Width and height in points. */
export const slidesNew = (path: WirePath, theme: string, width: number, height: number) =>
  invoke<Record<string, never>>(cmd("slides_new"), { path, theme, width, height });

export type TextAnchor = "top" | "middle" | "bottom";
export type TextDirection = "horizontal" | "vertical" | "vertical270" | "stacked";
export type TextFit = "none" | "shrink" | "grow";

/** A text box's settings; lengths in points, insets left, top, right, bottom. */
export interface TextBox {
  insets: [number, number, number, number];
  anchor: TextAnchor;
  wrap: boolean;
  direction: TextDirection;
  columns: number;
  columnSpacing: number;
  fit: TextFit;
  /** The preset shape the text is warped to (WordArt); `textNoShape` removes it. */
  warp: string | null;
}

/** Changes to a text box; what is left out stays. */
export type TextBoxChange = Partial<TextBox>;

/** An object of a slide, hidden ones and those inside groups included. */
export interface SlideObject {
  shape: number;
  kind: string;
  name: string;
  hidden: boolean;
  /** The group that holds it, if one does. */
  group: number | null;
}

/** A colour as the object shows it: `rgb` is a number. */
export interface ShownColour {
  rgb: number;
  theme: string | null;
  transparency: number;
}

export type ShownPaint =
  | { kind: "none" | "picture" | "group" }
  | { kind: "solid"; colour: ShownColour }
  | { kind: "gradient"; stops: { at: number; colour: ShownColour }[]; angle: number | null }
  | { kind: "pattern"; foreground: ShownColour; background: ShownColour };

/** What one object shows now. */
export interface ObjectDetails {
  shape: number;
  title: string;
  description: string;
  fill: { own: boolean; paint: ShownPaint } | null;
  line: {
    own: boolean;
    paint: ShownPaint;
    width: number;
    dash: string;
    start: string;
    end: string;
  } | null;
  effects: {
    own: boolean;
    shadow: { colour: ShownColour } | null;
    glow: { colour: ShownColour; radius: number } | null;
    softEdge: number | null;
    reflection: boolean;
    blur?: number | null;
  } | null;
  threeD: ThreeDShown | null;
  textBox: TextBox | null;
  adjustments: { name: string; value: number }[];
  /**
   * Where the handles that change the adjustments stand: points from the box's corner, before
   * it is turned or mirrored. A `dragHandle` operation names one by its place here.
   */
  handles: { at: Point; polar: boolean; first: string | null; second: string | null }[];
  /** The points of a freeform's outline, from the box's corner as the handles are. */
  points: { path: number; command: number; point: number; at: Point }[];
  /** Where a connector can join, from the box's corner; an end names one by its place here. */
  connections: Point[];
  /** Null for what is not a connector: where it starts and finishes, and what it is joined to. */
  connector: {
    ends: [Point, Point];
    from: { shape: number; site: number } | null;
    to: { shape: number; site: number } | null;
  } | null;
  /** Null for what is not a table. Sizes in points. */
  table: {
    rows: number;
    columns: number;
    columnWidths: number[];
    /** Each the least its row stands: text can make it taller. */
    rowHeights: number[];
  } | null;
}

export const slidesObjects = (handle: SlidesHandle, slide: number) =>
  invoke<{ objects: SlideObject[] }>(cmd("slides_objects"), { request: { handle, slide } });

export const slidesObjectDetails = (handle: SlidesHandle, slide: number, shape: number) =>
  invoke<ObjectDetails>(cmd("slides_object_details"), { request: { handle, slide, shape } });

export const slidesUndo = (handle: SlidesHandle) =>
  invoke<SlidesChanged>(cmd("slides_undo"), { request: { handle } });

export const slidesRedo = (handle: SlidesHandle) =>
  invoke<SlidesChanged>(cmd("slides_redo"), { request: { handle } });

export const slidesCompose = (handle: SlidesHandle, range: TextRange, text: string) =>
  invoke<SlidesComposed>(cmd("slides_compose"), { request: { handle, range, text } });

export const slidesCommit = (handle: SlidesHandle) =>
  invoke<Record<string, never>>(cmd("slides_commit"), { request: { handle } });

/** An equation in a shape's text, which holds one U+FFFC for it. */
export interface SlideEquation {
  paragraph: number;
  offset: number;
  /** The equation in UnicodeMath. */
  linear: string;
  /** It stands on a line of its own. */
  display: boolean;
}

export const slidesParagraphs = (handle: SlidesHandle, target: TextTarget) =>
  invoke<{ paragraphs: string[]; equations: SlideEquation[] }>(cmd("slides_paragraphs"), {
    request: { handle, target },
  });

export const slidesCaret = (
  handle: SlidesHandle,
  target: TextTarget,
  at: TextPos,
  upstream: boolean
) => invoke<CaretShape>(cmd("slides_caret"), { request: { handle, target, at, upstream } });

export const slidesHit = (handle: SlidesHandle, target: TextTarget, x: number, y: number) =>
  invoke<TextPlace>(cmd("slides_hit"), { request: { handle, target, x, y } });

/** The text body of a layer, and the place in it, nearest a point. */
export const slidesHitLayer = (
  handle: SlidesHandle,
  slide: number,
  layer: number,
  x: number,
  y: number
) =>
  invoke<TextPlace & { target: TextTarget }>(cmd("slides_hit_layer"), {
    request: { handle, slide, layer, x, y },
  });

export const slidesSelection = (handle: SlidesHandle, range: TextRange) =>
  invoke<{ quads: [Point, Point, Point, Point][] }>(cmd("slides_selection"), {
    request: { handle, range },
  });

export const slidesMoveCaret = (
  handle: SlidesHandle,
  target: TextTarget,
  at: TextPos,
  upstream: boolean,
  movement: CaretMovement
) =>
  invoke<TextPlace>(cmd("slides_move_caret"), {
    request: { handle, target, at, upstream, movement },
  });

export const slidesSelectionStyle = (handle: SlidesHandle, range: TextRange) =>
  invoke<SelectionStyle>(cmd("slides_selection_style"), { request: { handle, range } });

export const slidesCopyStyle = (handle: SlidesHandle, range: TextRange) =>
  invoke<Record<string, never>>(cmd("slides_copy_style"), { request: { handle, range } });

export const slidesFind = (
  handle: SlidesHandle,
  query: string,
  matchCase: boolean,
  wholeWord: boolean
) =>
  invoke<{ matches: TextRange[] }>(cmd("slides_find"), {
    request: { handle, query, matchCase, wholeWord },
  });

/**
 * Saves the deck over its own file, or with `as` as the file at another path, which becomes the
 * deck's; `replace` lets a file already there be written over. `accepted` names what the person
 * agreed to lose.
 */
export const slidesSave = (
  handle: SlidesHandle,
  accepted: SaveQuestion[],
  as?: { path: WirePath; replace: boolean }
) =>
  invoke<SlidesSaved>(cmd("slides_save"), {
    handle,
    path: as?.path ?? null,
    copy: false,
    replace: as?.replace ?? false,
    accepted,
  });

/**
 * Reads a render frame: a 32-bit little-endian length, that many bytes of JSON (`width`,
 * `height`, `left`, `top`, `backend`), then the pixels. A frame of any other shape is a broken
 * bridge and rejects with an `Ipc` error.
 */
export function readSlideFrame(frame: Uint8Array): SlidePicture {
  return readFrame(frame).picture;
}

/** A render frame's picture and the whole of its answer. */
function readFrame(frame: Uint8Array) {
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
  const picture: SlidePicture = {
    width,
    height,
    left: left as number,
    top: top as number,
    backend: backend as Backend,
    pixels,
  };
  return { picture, answer: answer as Record<string, unknown> };
}
