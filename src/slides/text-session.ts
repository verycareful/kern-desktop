// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import {
  slidesCaret,
  slidesCommit,
  slidesCompose,
  slidesCopyStyle,
  slidesEdit,
  slidesHit,
  slidesHitLayer,
  slidesMoveCaret,
  slidesObjectDetails,
  slidesParagraphs,
  slidesRedo,
  slidesSelection,
  slidesSelectionStyle,
  slidesCopy,
  slidesGuides,
  slidesInsertPicture,
  slidesInsertModel,
  slidesModelInfo,
  pickMedia,
  pickModel,
  slidesInsertMedia,
  slidesApplyThemeFile,
  slidesPictureBullet,
  slidesPictureFill,
  displayPath,
  type Turns,
  pickPicture,
  pictureSize,
  pastePictureStage,
  pastePictureDiscard,
  type WirePath,
  slidesSlide,
  slidesUndo,
  toWireError,
  type CaretMovement,
  type CaretShape,
  type ListKind,
  type ParagraphChange,
  type Point,
  type RunStyle,
  type SelectionStyle,
  type SlideEdit,
  type SlideControl,
  type SlideLayer,
  type SlideLink,
  type SlidesChanged,
  type SlidesHandle,
  type TextPos,
  type TextRange,
  type TextTarget,
  LINE_BREAK,
  type CellBlock,
  type TableOp,
  type Depth,
  type Guide,
  type Edge,
  type MergeKind,
  type ObjectOp,
  type SlideBox,
} from "../ipc";
import { errorText } from "../ops/error-text";
import {
  clampPos,
  endOf,
  isOwnLayer,
  onEdge,
  ordered,
  ownLayerAt,
  samePos,
  noText,
  shapeOf,
  textBetween,
  toLayer,
  wordAt,
} from "./text-model";
import {
  endAt,
  endChange,
  joinable,
  nearestSite,
  sitesOf,
  type Ending,
  type Site,
} from "./connector-model";
import {
  HANDLE_PT,
  ARROWS,
  type Arrow,
  DRAG_SLOP_PT,
  FINE_NUDGE_PT,
  grown,
  type Handle,
  handleAt,
  NUDGE_PT,
  resized,
  byRotateHandle,
  bySpinHandle,
  spunBy,
  ROTATE_STEP_DEG,
  turnedBy,
  heldIds,
  holding,
  snapped,
} from "./object-model";
import {
  insertion,
  mediaBox,
  modelBox,
  pictureBox,
  type Insertion,
  type SlideSize,
} from "./insert-model";
import { extensionOf } from "../files/file-type";
/** The endings of the files a clip shows as a picture that moves. */
const VIDEO_ENDINGS = ["mp4", "m4v", "mov", "wmv", "avi", "webm", "mkv"];
import {
  blockOf,
  inCell,
  neighbour,
  tableChange,
  type Cell,
  type TableAction,
} from "./table-model";

// Typing and selection on one deck. Everything a key, the pointer or a toolbar asks for is a job,
// run one after the other in the order asked: each reads the caret the one before left, so keys
// struck faster than the engine answers still land in order. Where the caret and the selection are
// drawn comes from the engine's answers, read once the jobs waiting are done.

/** The sizes the size steps go through, in points, as PowerPoint's list. */
export const FONT_SIZES = [
  8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 66, 72, 80, 88, 96,
] as const;
/** The deepest paragraph level a list has (ECMA-376 21.1.2.2.7, `lvl` 0 to 8). */
const DEEPEST_LEVEL = 8;
const SUPERSCRIPT_PERCENT = 30;
const SUBSCRIPT_PERCENT = -25;
const BULLET = "•";
/** How far each further dropped picture lands from the one before it. */
const DROP_STEP_PT = 12;
const NUMBERING = "arabicPeriod";

export type Selection =
  | { kind: "none" }
  /** Objects picked whole: the one in hand, and `also` the others picked with it. */
  | { kind: "object"; layer: number; also: readonly number[] }
  | {
      kind: "text";
      layer: number;
      target: TextTarget;
      anchor: TextPos;
      focus: TextPos;
      upstream: boolean;
      /** What moving up and down keeps to, until the caret moves otherwise. */
      column: number | null;
      /** In a table, the far corner of a block of cells picked with the caret's own. */
      block?: Cell;
    };

/** A 3-D model under the hand, drawn apart from the slide until the slide shows the turn. */
export interface Spin {
  layer: number;
  shape: number;
  /** The revision of the layer the drag started on: its pictures show the view before it. */
  revision: number;
  /** The turns the model stood at when the drag started. */
  turns: Turns;
  /** Degrees about the screen's vertical and horizontal. */
  drag: [aboutUp: number, aboutRight: number];
  /** Let go: the turn is being made on the slide. */
  done: boolean;
}

/** A spot on the picked shape that can be dragged: an adjustment handle, or a point of it. */
export interface Adjuster {
  at: Point;
  /** Which point of a freeform's outline it is; null for an adjustment handle. */
  point: { path: number; command: number; point: number } | null;
}

export interface TextView {
  selection: Selection;
  /** Where the caret stands, in the layer's own frame. */
  caret: CaretShape | null;
  quads: readonly (readonly Point[])[];
  /** The look of the selected text, or of the object's text. */
  style: SelectionStyle | null;
  /** Asked for at the caret, and taken by the next typed text. */
  pending: RunStyle;
  /** The format painter holds a style, given to the next selection. */
  painting: boolean;
  /** The box the picked object is being dragged to, upright; null when it is not dragged. */
  ghost: SlideBox | null;
  /** How far the picked object is being turned, in degrees; null when it is not. */
  turn: number | null;
  /** The lines the dragged object has snapped to. */
  lines: readonly Guide[];
  /** Where the picked shape's adjustment handles, or its points, stand from its box's corner. */
  adjusters: readonly Adjuster[];
  /** The adjustment handle being dragged, and where it is now; null when none is. */
  adjusting: { handle: number; at: Point } | null;
  /** The model being turned by the pointer; null when none is. */
  spin: Spin | null;
  /** Where the picked connector starts and finishes on the slide; null for anything else. */
  ends: readonly [Point, Point] | null;
  /** The connector's end being dragged; null when none is. */
  ending: Ending | null;
  /** The text box control being typed in, by its shape; null when none is. */
  typing: number | null;
}

export const NO_TEXT_VIEW: TextView = {
  selection: { kind: "none" },
  caret: null,
  quads: [],
  style: null,
  pending: {},
  painting: false,
  ghost: null,
  turn: null,
  lines: [],
  adjusters: [],
  adjusting: null,
  spin: null,
  ends: null,
  ending: null,
  typing: null,
};

export interface TextHost {
  handle: SlidesHandle;
  /** The slide in view. */
  slide(): number;
  /** The size of a slide in points. */
  size(): SlideSize;
  /** The grid shows over the slide. */
  grid(): boolean;
  /** Its layers, the back most first. */
  layers(): readonly SlideLayer[];
  /** The controls among them. */
  controls(): readonly SlideControl[];
  /** The deck changed: draw again, and say whether there is something to save. */
  changed(answer: SlidesChanged): void;
  say(text: string): void;
  /** The file cannot be written, so it is not changed either. */
  readOnly(): boolean;
  /** Brings a slide into view. */
  show(slide: number): void;
}

export interface Press {
  shift: boolean;
  ctrl: boolean;
  /** 1 for a click, 2 for a double and 3 or more for a triple click. */
  count: number;
}

export interface SlideDraft {
  /** Draws the edit; rejects with why it cannot be made, and changes nothing then. */
  apply(edit: SlideEdit): Promise<SlidesChanged | null>;
  /** Ends the draft, leaving `edit`, the same change in its final form. */
  keep(edit: SlideEdit): Promise<void>;
  /** Ends the draft, taking back what it drew. */
  drop(): Promise<void>;
}

/** How long the typing of notes rests before they go to the deck, in milliseconds. */
const NOTES_REST_MS = 1000;

type Job =
  | { kind: "type"; text: string }
  | { kind: "drag"; at: Point; keys: DragKeys }
  | { kind: "compose"; text: string }
  | { kind: "notes"; slide: number; text: string }
  | { kind: "run"; run: () => Promise<void> };

/** The keys held while the pointer drags. */
export interface DragKeys {
  shift: boolean;
  ctrl: boolean;
  /** Held to move freely, past lines and grid. */
  alt?: boolean;
}

const NO_KEYS: DragKeys = { shift: false, ctrl: false };

/**
 * An object held by the pointer: by a handle to size, turn or reshape it, else to move it.
 */
interface Grab {
  layer: number;
  from: Point;
  handle: Handle | "turn" | "spin" | { adjust: number } | { end: 0 | 1 } | null;
  /** The sites of each object an end has been dragged over, by layer. */
  sites?: Map<number, readonly Site[]>;
  /** The turns a model stood at when its drag started, asked for on the first move. */
  turns?: Turns;
  /** Pressed among several objects: a press that was no drag leaves only this one picked. */
  narrow?: boolean;
  /** The lines to snap to, asked for when the move starts. */
  guides?: readonly Guide[];
}

const isAdjust = (handle: Grab["handle"]): handle is { adjust: number } =>
  handle !== null && typeof handle === "object" && "adjust" in handle;

const isEnd = (handle: Grab["handle"]): handle is { end: 0 | 1 } =>
  handle !== null && typeof handle === "object" && "end" in handle;

const shapesOf = (layers: readonly SlideLayer[]) => layers.map((l) => shapeOf(l.id));

const styled = (style: RunStyle) => Object.keys(style).length > 0;

export class TextSession {
  private view: TextView = NO_TEXT_VIEW;
  private readonly listeners = new Set<() => void>();
  private jobs: Job[] = [];
  private running: Promise<void> | null = null;
  /** The range an input method composes now. */
  private composing: TextRange | null = null;
  /** The job being done. */
  private job: Job | null = null;
  /** The paragraphs of the body in hand, as of the last refresh. */
  private paragraphs: readonly string[] = [];
  private closed = false;
  /** The layer whose points are being edited; null when none is. */
  private pointsOf: number | null = null;
  /** The point last pressed while editing points, which point actions work on. */
  private pressed: { layer: number; path: number; command: number } | null = null;
  private grab: Grab | null = null;
  private copied = false;
  /** The sizes last asked for by key, until a layer's revision moves on. */
  private readonly sized = new Map<number, { revision: number; rect: SlideBox }>();
  /** The layers read after objects were added, until the view has them too. */
  private added: readonly SlideLayer[] = [];

  private notesDue: {
    slide: number;
    text: string;
    timer: ReturnType<typeof setTimeout>;
  } | null = null;

  private readonly host: TextHost;
  /** How many changes to the deck have been told to the host. */
  private made = 0;

  constructor(host: TextHost) {
    this.host = {
      ...host,
      changed: (answer) => {
        this.made += 1;
        host.changed(answer);
      },
    };
  }

  /** The deck this types in, as the engine names it. */
  get handle(): SlidesHandle {
    return this.host.handle;
  }

  snapshot = (): TextView => this.view;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Typed or composed text, or notes, are still on their way to the deck. */
  changing(): boolean {
    return (
      this.notesDue !== null ||
      [this.job, ...this.jobs].some(
        (j) => j?.kind === "type" || j?.kind === "compose" || j?.kind === "notes"
      )
    );
  }

  /** Resolves once every job asked for is done, the notes typed last among them. */
  idle(): Promise<void> {
    this.flushNotes();
    return this.running ?? Promise.resolve();
  }

  open(): void {
    this.closed = false;
  }

  close(): void {
    this.closed = true;
    this.jobs = [];
    this.dropNotesDue();
  }

  /** The notes of `slide` as typed now; they go to the deck when the typing rests. */
  typeNotes(slide: number, text: string): void {
    if (this.closed || this.refused()) return;
    if (this.notesDue && this.notesDue.slide !== slide) this.flushNotes();
    this.dropNotesDue();
    this.notesDue = { slide, text, timer: setTimeout(() => this.flushNotes(), NOTES_REST_MS) };
  }

  /** Sends the notes still waiting for the typing to rest. */
  flushNotes(): void {
    const due = this.notesDue;
    if (!due) return;
    this.dropNotesDue();
    this.push({ kind: "notes", slide: due.slide, text: due.text });
  }

  private dropNotesDue(): void {
    if (this.notesDue) clearTimeout(this.notesDue.timer);
    this.notesDue = null;
  }

  // What the pointer asks.

  press(at: Point, press: Press): void {
    this.run(() => this.onPress(at, press));
  }

  /** A right click: picks the object under it, unless it is picked or typed in already. */
  pickAt(at: Point): void {
    this.run(async () => {
      const layer = ownLayerAt(this.host.layers(), at);
      if (layer && !heldIds(this.view.selection).includes(layer.id)) {
        this.select(holding([layer.id]));
      }
    });
  }

  drag(at: Point, keys: DragKeys = NO_KEYS): void {
    const last = this.jobs[this.jobs.length - 1];
    if (last?.kind === "drag") Object.assign(last, { at, keys });
    else this.push({ kind: "drag", at, keys });
  }

  /** The button came up: the format painter gives its style to what is selected now. */
  release(): void {
    this.run(async () => {
      await this.drop();
      const selection = this.view.selection;
      if (!this.view.painting || selection.kind !== "text") return;
      this.patch({ painting: false });
      await this.edit([{ type: "applyStyle", range: this.wordRange(await this.selected()) }]);
    });
  }

  /** Leaves the text and the object alone, as another slide comes into view. */
  leave(): void {
    this.run(async () => {
      this.select({ kind: "none" });
      // Another slide has layers of the same ids.
      this.patch({ spin: null });
    });
  }

  // What keys ask.

  type(text: string): void {
    if (text === "") return;
    const last = this.jobs[this.jobs.length - 1];
    if (last?.kind === "type") last.text += text;
    else this.push({ kind: "type", text });
  }

  /** A new paragraph, or with `soft` a line break inside this one. */
  newLine(soft: boolean): void {
    this.run(async () => {
      if (this.view.selection.kind === "object") await this.enterText(this.view.selection.layer);
      else await this.insert(soft ? LINE_BREAK : "\n");
    });
  }

  compose(text: string): void {
    const last = this.jobs[this.jobs.length - 1];
    if (last?.kind === "compose") last.text = text;
    else this.push({ kind: "compose", text });
  }

  commit(): void {
    this.run(async () => this.endComposing());
  }

  erase(forward: boolean, word: boolean): void {
    this.run(() => this.onErase(forward, word));
  }

  move(movement: CaretMovement | "lineUp" | "lineDown", extend: boolean): void {
    this.run(() => this.onMove(movement, extend));
  }

  /** To the start of this paragraph or the one before, or of the one after. */
  moveParagraph(direction: 1 | -1, extend: boolean): void {
    this.run(async () => {
      const s = this.view.selection;
      if (s.kind !== "text") return;
      const paragraphs = await this.read(s.target);
      const { paragraph, offset } = s.focus;
      let to: TextPos;
      if (direction === -1) {
        to = { paragraph: offset > 0 ? paragraph : Math.max(0, paragraph - 1), offset: 0 };
      } else if (paragraph + 1 < paragraphs.length) {
        to = { paragraph: paragraph + 1, offset: 0 };
      } else {
        to = endOf(paragraphs);
      }
      this.moveTo(to, extend, false);
    });
  }

  /** To the first or the last place of the body. */
  moveBody(end: boolean, extend: boolean): void {
    this.run(async () => {
      const s = this.view.selection;
      if (s.kind !== "text") return;
      const paragraphs = await this.read(s.target);
      this.moveTo(end ? endOf(paragraphs) : { paragraph: 0, offset: 0 }, extend, false);
    });
  }

  selectAll(): void {
    this.run(async () => {
      const s = this.view.selection;
      if (s.kind === "object") await this.enterText(s.layer);
      const now = this.view.selection;
      if (now.kind !== "text") return;
      const paragraphs = await this.read(now.target);
      this.select({
        ...now,
        anchor: { paragraph: 0, offset: 0 },
        focus: endOf(paragraphs),
        upstream: false,
        column: null,
      });
    });
  }

  /** Tab: a list level at the start of a list paragraph, a tab in text, else the next object. */
  tab(shift: boolean): void {
    this.run(() => this.onTab(shift));
  }

  /** An arrow key with objects picked: moves them, or with `size` sizes each. */
  nudge(arrow: Arrow, fine: boolean, size: boolean): void {
    this.run(async () => {
      const layers = this.chosen();
      if (layers.length === 0) return;
      const step = fine ? FINE_NUDGE_PT : NUDGE_PT;
      const [x, y] = ARROWS[arrow];
      const by: Point = [x * step, y * step];
      if (!size) {
        await this.objects({ type: "move", shapes: shapesOf(layers), by });
        return;
      }
      const slide = this.host.slide();
      // A held key asks again before the slide is read again: grow from what was last asked for.
      const sizes = layers.map((layer) => {
        const asked = this.sized.get(layer.id);
        const to = grown(asked?.revision === layer.revision ? asked.rect : layer.rect, by);
        this.sized.set(layer.id, { revision: layer.revision, rect: to });
        return { shape: shapeOf(layer.id), to };
      });
      await this.edit(
        sizes.map((size) => ({ type: "object", slide, op: { type: "resize", ...size } })),
        "resize"
      );
    });
  }

  /** Turns each picked object by one step. */
  rotate(direction: 1 | -1): void {
    const by = direction * ROTATE_STEP_DEG;
    this.onChosen((shapes) => ({ type: "rotate", shapes, by }));
  }

  /** Turns the picked model by this many degrees about the screen's vertical and horizontal. */
  turnModel(aboutUp: number, aboutRight: number): void {
    this.run(async () => {
      const layer = this.picked();
      if (layer?.kind !== "model") return;
      await this.objects({ type: "rotateModel", shape: shapeOf(layer.id), aboutUp, aboutRight });
    });
  }

  /** One object is picked, and it is a 3-D model. */
  holdsModel(): boolean {
    return this.picked()?.kind === "model";
  }

  /** The slide shows the model as it was let go: the picture that stood for it may go. */
  spun(spin: Spin): void {
    if (this.view.spin === spin) this.patch({ spin: null });
  }

  /** How many objects are picked whole. */
  chosenCount(): number {
    return this.chosen().length;
  }

  /** One object is picked, and it is a group. */
  holdsGroup(): boolean {
    return this.picked()?.kind === "group";
  }

  /** Picks every object of the slide's own. */
  selectObjects(): void {
    this.run(async () => {
      const own = this.host.layers().filter((l) => isOwnLayer(l.id));
      this.select(holding(own.map((l) => l.id)));
    });
  }

  /** Puts the picked objects in front of or behind the others. */
  order(to: Depth): void {
    this.onChosen((shapes) => ({ type: "order", shapes, to }));
  }

  /** Mirrors the picked objects. */
  flip(horizontal: boolean): void {
    this.onChosen((shapes) => ({ type: "flip", shapes, horizontal }));
  }

  /** Makes the picked shapes into one, or into the pieces they cut one another into. */
  merge(how: MergeKind): void {
    this.run(async () => {
      const layers = this.chosen();
      if (layers.length < 2) return;
      const op: ObjectOp = { type: "merge", shapes: shapesOf(layers), how };
      if (await this.objects(op)) this.select({ kind: "none" });
    });
  }

  /** Lines the picked objects up; one alone with the slide. */
  align(edge: Edge): void {
    this.onChosen((shapes) => ({ type: "align", shapes, edge, toSlide: shapes.length === 1 }));
  }

  /** Makes the gaps between the picked objects equal. */
  distribute(across: boolean): void {
    this.onChosen((shapes) => ({ type: "distribute", shapes, across, toSlide: false }));
  }

  group(): void {
    this.run(async () => {
      const layers = this.chosen();
      if (layers.length < 2) return;
      const op: ObjectOp = { type: "group", shapes: shapesOf(layers) };
      if (await this.objects(op)) this.select({ kind: "none" });
    });
  }

  ungroup(): void {
    this.run(async () => {
      const layer = this.picked();
      if (layer?.kind !== "group") return;
      const op: ObjectOp = { type: "ungroup", shape: shapeOf(layer.id) };
      if (await this.objects(op)) this.select({ kind: "none" });
    });
  }

  /** Takes the picked objects off the slide. */
  remove(): void {
    this.run(async () => {
      const layers = this.chosen();
      if (layers.length === 0) return;
      const op: ObjectOp = { type: "delete", shapes: shapesOf(layers) };
      if (await this.objects(op)) this.select({ kind: "none" });
    });
  }

  /** Objects were copied in this deck, so there is something to paste. */
  canPasteObjects(): boolean {
    return this.copied;
  }

  copyObjects(): void {
    this.run(async () => {
      await this.takeCopy();
    });
  }

  cutObjects(): void {
    this.run(async () => {
      if (this.refused() || !(await this.takeCopy())) return;
      const op: ObjectOp = { type: "delete", shapes: shapesOf(this.chosen()) };
      if (await this.objects(op)) this.select({ kind: "none" });
    });
  }

  /** Puts the copied objects on the slide in view, and picks them. */
  pasteObjects(): void {
    this.run(async () => this.putCopy());
  }

  /** Copies the picked objects and pastes them in one go. */
  duplicate(): void {
    this.run(async () => {
      if (!this.refused() && (await this.takeCopy())) await this.putCopy();
    });
  }

  private async takeCopy(): Promise<boolean> {
    const layers = this.chosen();
    if (layers.length === 0) return false;
    await slidesCopy(this.host.handle, this.host.slide(), shapesOf(layers));
    this.copied = true;
    return true;
  }

  private async putCopy(): Promise<void> {
    if (!this.copied) return;
    await this.add({ type: "paste", slide: this.host.slide() });
  }

  /** Puts a new object in the middle of the slide in view, and picks it. */
  insertObject(what: Insertion): void {
    this.run(async () => {
      const op = insertion(what, this.host.size());
      await this.add({ type: "object", slide: this.host.slide(), op });
    });
  }

  /** One object is picked, and it is a picture. */
  holdsPicture(): boolean {
    return this.picked()?.kind === "picture";
  }

  /** Cuts the picked picture to the outline of a preset shape. */
  cropToShape(preset: string): void {
    this.run(async () => {
      if (this.refused()) return;
      const layer = this.picked();
      if (layer?.kind !== "picture") return;
      await this.objects({ type: "setGeometry", shape: shapeOf(layer.id), geometry: { preset } });
    });
  }

  /** Joins the two picked objects with a connector, at the two sites nearest each other. */
  connect(): void {
    this.run(async () => {
      if (this.refused()) return;
      const [first, second] = this.chosen();
      if (!first || !second) return;
      const slide = this.host.slide();
      const sites = async (layer: SlideLayer) => {
        const shape = shapeOf(layer.id);
        const { connections } = await slidesObjectDetails(this.host.handle, slide, shape);
        return sitesOf(layer, connections);
      };
      const [from, to] = [await sites(first), await sites(second)];
      const pairs = from.flatMap((a) =>
        to.map((b) => ({ a, b, length: Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) }))
      );
      const nearest = pairs.sort((one, other) => one.length - other.length)[0];
      if (!nearest) {
        this.host.say("One of these objects has no place to join a connector to.");
        return;
      }
      const end = ({ shape, site }: { shape: number; site: number }) => ({ site: { shape, site } });
      const op: ObjectOp = {
        type: "insertConnector",
        preset: "straightConnector1",
        from: end(nearest.a),
        to: end(nearest.b),
      };
      await this.add({ type: "object", slide, op });
    });
  }

  /** Asks for a picture file and puts it in the middle of the slide in view. */
  insertPicture(): void {
    this.run(async () => {
      if (this.refused()) return;
      const picked = await pickPicture("Insert picture");
      if (!picked) return;
      const slide = this.host.slide();
      const at = pictureBox(this.host.size(), picked.width, picked.height);
      await this.adding(slide, () => this.insertFile(slide, picked.path, at));
    });
  }

  /** Asks for a 3-D model file and puts it in the middle of the slide in view. */
  /** Asks for a video or sound file and puts it mid slide. */
  insertMedia(): void {
    this.run(async () => {
      if (this.refused()) return;
      const path = await pickMedia("Insert video or audio");
      if (!path) return;
      const slide = this.host.slide();
      const video = VIDEO_ENDINGS.includes(extensionOf(displayPath(path)));
      const at = mediaBox(this.host.size(), video);
      await this.adding(slide, () =>
        this.put(() => slidesInsertMedia(this.host.handle, slide, path, at))
      );
    });
  }

  insertModel(): void {
    this.run(async () => {
      if (this.refused()) return;
      const path = await pickModel("Insert 3D model");
      if (!path) return;
      const slide = this.host.slide();
      const at = modelBox(this.host.size());
      await this.adding(slide, () =>
        this.put(() => slidesInsertModel(this.host.handle, slide, path, at))
      );
    });
  }

  /** Makes a change that adds objects, and picks what it added. */
  private async add(edit: SlideEdit): Promise<void> {
    await this.adding(this.host.slide(), () => this.edit([edit]));
  }

  private async adding(slide: number, change: () => Promise<SlidesChanged | null>) {
    const before = new Set(this.host.layers().map((l) => l.id));
    if (!(await change())) return;
    const { layers } = await slidesSlide(this.host.handle, slide);
    this.added = layers.filter((l) => !before.has(l.id));
    this.select(holding(this.added.map((l) => l.id)));
  }

  /** Makes changes to objects of the slide in view as one step of undo. */
  changeObjects(ops: readonly ObjectOp[]): void {
    this.run(async () => {
      const slide = this.host.slide();
      await this.edit(
        ops.map((op) => ({ type: "object", slide, op })),
        ops.length > 1 ? "format" : undefined
      );
    });
  }

  /** Changes the table that holds the caret. */
  changeTable(op: TableOp): void {
    this.run(async () => {
      const s = this.view.selection;
      if (s.kind !== "text" || !s.target.cell) return;
      await this.objects({ type: "table", shape: s.target.shape, op });
    });
  }

  /** Picks an object by name from the list, or with `adds` puts it in or out of what is picked. */
  pickLayer(id: number, adds: boolean): void {
    this.run(async () => {
      const ids = heldIds(this.view.selection);
      if (!adds) this.select(holding([id]));
      else this.select(holding(ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]));
    });
  }

  private onChosen(op: (shapes: number[]) => ObjectOp): void {
    this.run(async () => {
      const layers = this.chosen();
      if (layers.length > 0) await this.objects(op(shapesOf(layers)));
    });
  }

  /** Out one step: from the text to its object, from an object to nothing. */
  escape(): void {
    this.run(async () => {
      const s = this.view.selection;
      this.patch({ painting: false });
      if (s.kind === "text") this.select(holding([s.layer]));
      else this.select({ kind: "none" });
    });
  }

  // What the toolbar and the menus ask.

  toggle(property: "bold" | "italic" | "underline" | "strike"): void {
    this.run(async () => {
      const range = await this.formatRange();
      if (!range) return;
      const on =
        this.view.pending[property] ??
        (await slidesSelectionStyle(this.host.handle, range))[property] === "on";
      await this.applyRun(range, { [property]: !on });
    });
  }

  format(style: RunStyle): void {
    this.run(async () => {
      const range = await this.formatRange();
      if (range) await this.applyRun(range, style);
    });
  }

  script(kind: "super" | "sub" | "normal"): void {
    const baseline =
      kind === "super" ? SUPERSCRIPT_PERCENT : kind === "sub" ? SUBSCRIPT_PERCENT : 0;
    this.format({ baseline });
  }

  stepSize(direction: 1 | -1): void {
    this.run(async () => {
      const range = await this.formatRange();
      if (!range) return;
      const first = { ...range, to: range.from };
      const size =
        this.view.pending.size ?? (await slidesSelectionStyle(this.host.handle, first)).size;
      if (size === null) return;
      const next =
        direction === 1
          ? FONT_SIZES.find((s) => s > size)
          : [...FONT_SIZES].reverse().find((s) => s < size);
      if (next !== undefined) await this.applyRun(range, { size: next });
    });
  }

  paragraph(change: ParagraphChange): void {
    this.run(async () => {
      const range = await this.formatRange();
      if (range) await this.edit([{ type: "setParagraphStyle", range, change }]);
    });
  }

  indent(direction: 1 | -1): void {
    this.run(() => this.onIndent(direction));
  }

  /** Asks for a picture and makes it the bullet of the selected paragraphs. */
  pictureBullet(): void {
    this.run(async () => {
      const range = await this.formatRange();
      if (!range) return;
      const picked = await pickPicture("Picture for the bullet");
      if (!picked) return;
      await this.put(() => slidesPictureBullet(this.host.handle, range, picked.path));
    });
  }

  /**
   * Asks for a picture and fills the shapes with it, or the background of each of `slides`
   * where no shape is named.
   */
  pictureFill(shapes: readonly number[], tile: boolean, slides = [this.host.slide()]): void {
    this.run(async () => {
      if (this.refused()) return;
      const picked = await pickPicture("Picture to fill with");
      if (!picked) return;
      for (const slide of slides) {
        await this.put(() => slidesPictureFill(this.host.handle, slide, shapes, picked.path, tile));
      }
    });
  }

  /** Puts a field over a text box control to type in; other controls take no typing. */
  private typeIn(shape: number): void {
    const box = this.host.controls().some((c) => c.shape === shape && c.kind === "textBox");
    if (box && !this.refused()) this.patch({ typing: shape });
  }

  /** The control's field was left. */
  endTyping(): void {
    this.patch({ typing: null });
  }

  /** Writes what was typed into a text box control. */
  setControlText(shape: number, text: string): void {
    this.changeObjects([{ type: "setControl", shape, change: { text } }]);
  }

  /** Gives a master the theme of a file. */
  applyTheme(master: number, path: WirePath): Promise<void> {
    return new Promise((resolve) => {
      if (this.closed) return resolve();
      this.run(async () => {
        try {
          if (this.refused()) return;
          await this.put(() => slidesApplyThemeFile({ handle: this.host.handle, master, path }));
        } finally {
          resolve();
        }
      });
    });
  }

  /** Gives the selected paragraphs this list, or none. */
  setList(list: ListKind): void {
    this.run(async () => {
      const range = await this.formatRange();
      if (range) await this.edit([{ type: "setList", range, list }]);
    });
  }

  list(kind: "bullet" | "numbered"): void {
    this.run(async () => {
      const range = await this.formatRange();
      if (!range) return;
      const style = await slidesSelectionStyle(this.host.handle, range);
      const on = (kind === "bullet" ? style.bullet : style.numbered) === "on";
      const list: ListKind = on
        ? "none"
        : kind === "bullet"
          ? { bullet: BULLET }
          : { numbered: { scheme: NUMBERING, start: 1 } };
      await this.edit([{ type: "setList", range, list }]);
    });
  }

  /** Links the selected text; at a caret, types the address and links that. */
  link(link: SlideLink | null): void {
    this.run(async () => {
      const s = this.view.selection;
      if (s.kind !== "text") {
        this.host.say("Put the caret in text, or select some, to link it.");
        return;
      }
      const [from, to] = ordered(s.anchor, s.focus);
      const range = { target: s.target, from, to };
      if (!samePos(from, to)) {
        await this.edit([{ type: "setLink", range, link }]);
      } else if (link !== null && typeof link === "object" && "url" in link) {
        const end = { paragraph: from.paragraph, offset: from.offset + link.url.length };
        await this.edit(
          [
            { type: "insertText", range, text: link.url },
            { type: "setLink", range: { target: s.target, from, to: end }, link },
          ],
          "link"
        );
      }
    });
  }

  copyFormat(): void {
    this.run(async () => {
      const range = await this.formatRange();
      if (!range) return;
      await slidesCopyStyle(this.host.handle, range);
      this.patch({ painting: true });
    });
  }

  pasteFormat(): void {
    this.run(async () => {
      const range = await this.formatRange();
      if (!range) return;
      this.patch({ painting: false });
      await this.edit([{ type: "applyStyle", range: this.wordRange(range) }]);
    });
  }

  undo(): void {
    this.run(async () => this.afterHistory(await slidesUndo(this.host.handle)));
  }

  redo(): void {
    this.run(async () => this.afterHistory(await slidesRedo(this.host.handle)));
  }

  /** Replaces one match, which `find` answered. */
  replace(range: TextRange, text: string): void {
    this.run(async () => {
      await this.edit([{ type: "insertText", range, text }]);
    });
  }

  replaceAll(query: string, matchCase: boolean, wholeWord: boolean, text: string): Promise<void> {
    this.run(async () => {
      await this.edit([{ type: "replaceAll", query, matchCase, wholeWord, with: text }]);
      const s = this.view.selection;
      if (s.kind === "text") await this.revalidate(s);
    });
    return this.idle();
  }

  /** Selects a range of the slide in view, as a match of find. */
  show(range: TextRange, layer: number): void {
    this.run(async () => {
      this.select({
        kind: "text",
        layer,
        target: range.target,
        anchor: range.from,
        focus: range.to,
        upstream: false,
        column: null,
      });
    });
  }

  /** The selected words, for the clipboard; none while typed text is still on its way. */
  selectedText(): string {
    if (this.changing()) return "";
    const s = this.view.selection;
    return s.kind === "text" ? textBetween(this.paragraphs, s.anchor, s.focus) : "";
  }

  /** Copies were taken to the clipboard; the text itself goes. */
  cut(): void {
    this.run(async () => {
      const s = this.view.selection;
      if (s.kind === "text" && !samePos(s.anchor, s.focus)) await this.onErase(false, false);
    });
  }

  // The jobs.

  private run(run: () => Promise<void>): void {
    this.push({ kind: "run", run });
  }

  private push(job: Job): void {
    if (this.closed) return;
    // Notes typed before this are part of the deck it acts on.
    if (job.kind !== "notes") this.flushNotes();
    this.jobs.push(job);
    this.running ??= this.pump();
  }

  private async pump(): Promise<void> {
    // The first job waits its turn, so that keys asked for together join into one edit.
    await Promise.resolve();
    do {
      for (let job = this.jobs.shift(); job && !this.closed; job = this.jobs.shift()) {
        this.job = job;
        await this.attempt(() => this.perform(job));
        this.job = null;
      }
      if (!this.closed) await this.attempt(() => this.refresh());
    } while (this.jobs.length > 0 && !this.closed);
    this.running = null;
  }

  private async attempt(run: () => Promise<void>): Promise<void> {
    try {
      await run();
    } catch (e) {
      this.host.say(`That could not be done: ${errorText(toWireError(e))}`);
    }
  }

  private async perform(job: Job): Promise<void> {
    if (job.kind !== "compose") await this.endComposing();
    switch (job.kind) {
      case "type":
        if (this.view.selection.kind === "object") {
          await this.enterText(this.view.selection.layer);
        }
        await this.insert(job.text);
        break;
      case "compose":
        await this.onCompose(job.text);
        break;
      case "notes":
        await this.edit([
          { type: "slides", op: { type: "setNotes", slide: job.slide, text: job.text } },
        ]);
        break;
      case "drag":
        await this.onDrag(job.at, job.keys);
        break;
      case "run":
        await job.run();
        break;
    }
  }

  private patch(patch: Partial<TextView>): void {
    this.view = { ...this.view, ...patch };
    this.listeners.forEach((l) => l());
  }

  /** Takes a new selection: what was asked for at the caret before is dropped. */
  private select(selection: Selection): void {
    const old = this.view.selection;
    // Moving within one object keeps what is drawn until the engine says where it is now, so
    // that neither the caret nor the toolbar blinks at every key.
    const within =
      old.kind === selection.kind && old.kind !== "none" && selection.kind !== "none"
        ? old.layer === selection.layer
        : false;
    this.patch({
      selection,
      pending: {},
      caret: within ? this.view.caret : null,
      quads: [],
      style: within ? this.view.style : null,
      adjusters: within ? this.view.adjusters : [],
      ends: within ? this.view.ends : null,
      typing: null,
    });
  }

  private moveTo(to: TextPos, extend: boolean, upstream: boolean, column: number | null = null) {
    const s = this.view.selection;
    if (s.kind !== "text") return;
    // Moving the caret lets a block of cells go.
    const block = undefined;
    this.select({ ...s, anchor: extend ? s.anchor : to, focus: to, upstream, column, block });
  }

  private async read(target: TextTarget): Promise<readonly string[]> {
    this.paragraphs = (await slidesParagraphs(this.host.handle, target)).paragraphs;
    return this.paragraphs;
  }

  private layer(id: number): SlideLayer | undefined {
    return this.host.layers().find((l) => l.id === id);
  }

  /** The layers of the objects picked whole, the back most first. */
  private chosen(): SlideLayer[] {
    const s = this.view.selection;
    if (s.kind !== "object") return [];
    const held = new Set(heldIds(s));
    const seen = this.host.layers();
    const unseen = this.added.filter((l) => !seen.some((x) => x.id === l.id));
    return [...seen, ...unseen].filter((l) => held.has(l.id));
  }

  /** The one object picked, where no other is picked with it. */
  private picked(): SlideLayer | undefined {
    const layers = this.chosen();
    return layers.length === 1 ? layers[0] : undefined;
  }

  private objects(op: ObjectOp): Promise<SlidesChanged | null> {
    return this.edit([{ type: "object", slide: this.host.slide(), op }]);
  }

  /** Puts the caret at the end of an object's text, where it can hold text. */
  private async enterText(id: number): Promise<void> {
    const layer = this.layer(id);
    if (layer?.kind === "control") return this.typeIn(shapeOf(id));
    if (!layer || layer.kind !== "shape") return;
    const target: TextTarget = { slide: this.host.slide(), shape: shapeOf(id), cell: null };
    try {
      const at = endOf(await this.read(target));
      this.select({
        kind: "text",
        layer: id,
        target,
        anchor: at,
        focus: at,
        upstream: false,
        column: null,
      });
    } catch (e) {
      if (!noText(e)) throw e;
    }
  }

  private async onPress(at: Point, press: Press): Promise<void> {
    this.grab = null;
    const held = this.picked();
    const local = held && toLayer(held, at);
    // The adjustment handles stand over the sizing ones.
    const adjust = held && local ? this.adjusterAt(held, local) : -1;
    // A connector's ends stand in place of the handles that size a box, over everything else.
    const end = held && this.view.ends ? endAt(this.view.ends, at) : null;
    const handle =
      end !== null
        ? { end }
        : adjust >= 0
          ? { adjust }
          : held && local
            ? byRotateHandle(held.rect, local)
              ? "turn"
              : ((this.view.ends ? null : handleAt(held.rect, local)) ??
                (held.kind === "model" && !this.host.readOnly() && bySpinHandle(held.rect, local)
                  ? "spin"
                  : null))
            : null;
    const point = adjust >= 0 ? this.view.adjusters[adjust]?.point : null;
    this.pressed =
      held && point ? { layer: held.id, path: point.path, command: point.command } : null;
    if (held && handle) {
      // The press put the keyboard on the slide; saying the selection again takes it back.
      this.patch({ selection: { ...this.view.selection } });
      this.grab = { layer: held.id, from: at, handle };
      return;
    }
    const layer = ownLayerAt(this.host.layers(), at);
    if (!layer) {
      this.select({ kind: "none" });
      return;
    }
    const [x, y] = toLayer(layer, at);
    const s = this.view.selection;
    const adds = press.shift || press.ctrl;
    if (adds && !(s.kind === "text" && s.layer === layer.id)) {
      const ids = heldIds(s);
      this.select(
        holding(ids.includes(layer.id) ? ids.filter((i) => i !== layer.id) : [...ids, layer.id])
      );
      return;
    }
    const held_ = heldIds(s);
    if (press.count === 1 && held_.length > 1 && held_.includes(layer.id)) {
      // The pressed one is taken in hand, so that the drag is measured from its box.
      this.select(holding([...held_.filter((i) => i !== layer.id), layer.id]));
      this.grab = { layer: layer.id, from: at, handle: null, narrow: true };
      return;
    }
    if (press.shift && s.kind === "text" && s.layer === layer.id) {
      if (s.target.cell) {
        const there = await slidesHitLayer(this.host.handle, this.host.slide(), layer.id, x, y);
        const cell = there.target.cell;
        if (cell && `${cell}` !== `${s.target.cell}`) {
          this.select({ ...s, block: cell });
          const { rows, columns } = blockOf(s.target.cell, cell);
          this.host.say(`${rows} by ${columns} cells picked`);
          return;
        }
      }
      const hit = await slidesHit(this.host.handle, s.target, x, y);
      this.moveTo(hit.at, true, hit.upstream);
      return;
    }
    if (press.count === 1 && onEdge(layer, [x, y])) {
      this.select(holding([layer.id]));
      this.grab = { layer: layer.id, from: at, handle: null };
      return;
    }
    let found;
    try {
      found = await slidesHitLayer(this.host.handle, this.host.slide(), layer.id, x, y);
    } catch (e) {
      if (!noText(e)) throw e;
      this.select(holding([layer.id]));
      this.grab = { layer: layer.id, from: at, handle: null };
      // A shape with no text yet takes some on a double click.
      if (press.count > 1) await this.enterText(layer.id);
      return;
    }
    let [anchor, focus] = [found.at, found.at];
    if (press.count > 1) {
      const text = (await this.read(found.target))[found.at.paragraph] ?? "";
      const [from, to] = press.count === 2 ? wordAt(text, found.at.offset) : [0, text.length];
      anchor = { paragraph: found.at.paragraph, offset: from };
      focus = { paragraph: found.at.paragraph, offset: to };
    }
    this.select({
      kind: "text",
      layer: layer.id,
      target: found.target,
      anchor,
      focus,
      upstream: found.upstream,
      column: null,
    });
  }

  /** The adjustment handle of the picked shape by a point of its frame; -1 for none. */
  private adjusterAt(layer: SlideLayer, [px, py]: Point): number {
    const [left, top] = layer.rect;
    return this.view.adjusters.findIndex(
      ({ at: [x, y] }) =>
        Math.abs(px - left - x) <= HANDLE_PT && Math.abs(py - top - y) <= HANDLE_PT
    );
  }

  private async dragObject(at: Point, keys: DragKeys): Promise<void> {
    const grab = this.grab;
    const layer = grab && this.layer(grab.layer);
    if (!grab || !layer) return;
    const by: Point = [at[0] - grab.from[0], at[1] - grab.from[1]];
    const moving =
      this.view.ghost ||
      this.view.turn !== null ||
      this.view.adjusting !== null ||
      this.view.ending !== null ||
      this.view.spin?.done === false;
    if (!moving && Math.hypot(...by) <= DRAG_SLOP_PT) return;
    if (grab.handle === "turn") {
      this.patch({ turn: turnedBy(layer.rect, grab.from, at, keys.shift) });
      return;
    }
    const [x, y, width, height] = layer.rect;
    if (isEnd(grab.handle)) {
      const sites = await this.sitesUnder(grab, at);
      const joined = nearestSite(sites, at);
      const { end } = grab.handle;
      this.patch({ ending: { end, at: joined?.at ?? at, sites, joined } });
      return;
    }
    if (grab.handle === "spin") {
      const shape = shapeOf(layer.id);
      grab.turns ??= (await slidesModelInfo(this.host.handle, this.host.slide(), shape)).turns;
      const drag = spunBy(layer.rect, toLayer(layer, grab.from), toLayer(layer, at));
      const { revision } = layer;
      this.patch({
        spin: { layer: layer.id, shape, revision, turns: grab.turns, drag, done: false },
      });
      return;
    }
    if (isAdjust(grab.handle)) {
      const [px, py] = toLayer(layer, at);
      this.patch({ adjusting: { handle: grab.handle.adjust, at: [px - x, py - y] } });
      return;
    }
    if (grab.handle) {
      const ghost = resized(layer, grab.handle, toLayer(layer, at), {
        keep: keys.shift,
        centred: keys.ctrl,
      });
      this.patch({ ghost });
      return;
    }
    const moved: SlideBox = [x + by[0], y + by[1], width, height];
    if (keys.alt) {
      this.patch({ ghost: moved, lines: [] });
      return;
    }
    grab.guides ??= (
      await slidesGuides(this.host.handle, this.host.slide(), shapesOf(this.chosen()))
    ).guides;
    const { box, lines } = snapped(moved, grab.guides, this.host.grid());
    this.patch({ ghost: box, lines });
  }

  /** The sites of the object the dragged end is over, asked for once a drag. */
  private async sitesUnder(grab: Grab, at: Point): Promise<readonly Site[]> {
    const over = joinable(this.host.layers(), at, grab.layer);
    if (!over) return [];
    grab.sites ??= new Map();
    let sites = grab.sites.get(over.id);
    if (!sites) {
      const slide = this.host.slide();
      const { connections } = await slidesObjectDetails(this.host.handle, slide, shapeOf(over.id));
      sites = sitesOf(over, connections);
      grab.sites.set(over.id, sites);
    }
    return sites;
  }

  /** Lets go of a dragged object: one change, and back where it was if that is refused. */
  private async drop(): Promise<void> {
    const grab = this.grab;
    const { ghost, turn } = this.view;
    this.grab = null;
    const layer = grab && this.layer(grab.layer);
    if (grab?.handle === "turn") {
      try {
        if (layer && turn) {
          await this.objects({ type: "rotate", shapes: [shapeOf(layer.id)], by: turn });
        }
      } finally {
        this.patch({ turn: null });
      }
      return;
    }
    if (grab?.handle === "spin") {
      const spin = this.view.spin;
      if (!spin || spin.done) return;
      const done = { ...spin, done: true };
      this.patch({ spin: done });
      const [aboutUp, aboutRight] = done.drag;
      // Brought back to where it started, which is no change.
      if (aboutUp === 0 && aboutRight === 0) return this.spun(done);
      let made: SlidesChanged | null = null;
      try {
        made = await this.objects({ type: "rotateModel", shape: done.shape, aboutUp, aboutRight });
      } finally {
        // A turn that was not made leaves the slide as it was.
        if (!made) this.spun(done);
      }
      return;
    }
    if (grab && isEnd(grab.handle)) {
      const { ending } = this.view;
      try {
        if (layer && ending) {
          const shape = shapeOf(layer.id);
          await this.objects({ type: "setConnectorEnds", shape, ...endChange(ending) });
        }
      } finally {
        this.patch({ ending: null });
      }
      return;
    }
    if (grab && isAdjust(grab.handle)) {
      const { adjusting } = this.view;
      try {
        if (layer && adjusting) {
          const { handle, at } = adjusting;
          const shape = shapeOf(layer.id);
          const point = this.view.adjusters[handle]?.point;
          await this.objects(
            point
              ? { type: "movePoint", shape, ...point, to: at }
              : { type: "dragHandle", shape, handle, to: at }
          );
        }
      } finally {
        this.patch({ adjusting: null });
      }
      return;
    }
    if (grab && !ghost && grab.narrow) this.select(holding([grab.layer]));
    if (!grab || !ghost) return;
    try {
      if (!layer || ghost.every((side, i) => side === layer.rect[i])) return;
      await this.objects(
        grab.handle
          ? { type: "resize", shape: shapeOf(layer.id), to: ghost }
          : {
              type: "move",
              shapes: shapesOf(this.chosen()),
              by: [ghost[0] - layer.rect[0], ghost[1] - layer.rect[1]],
            }
      );
    } finally {
      this.patch({ ghost: null, lines: [] });
    }
  }

  private async onDrag(at: Point, keys: DragKeys): Promise<void> {
    const s = this.view.selection;
    if (s.kind === "object") await this.dragObject(at, keys);
    if (s.kind !== "text") return;
    const layer = this.layer(s.layer);
    if (!layer) return;
    const hit = await slidesHit(this.host.handle, s.target, ...toLayer(layer, at));
    if (samePos(hit.at, s.focus)) return;
    this.moveTo(hit.at, true, hit.upstream);
  }

  /**
   * Changes slides as a whole; what was picked on the slide is let go first. A slide that the
   * change makes is brought into view.
   */
  deck(edit: SlideEdit, slides: readonly number[]): void {
    this.run(async () => {
      this.select({ kind: "none" });
      const answer = await this.edit([edit]);
      const made = answer?.slides?.find((s) => !slides.includes(s.id));
      if (made) this.host.show(made.id);
    });
  }

  /**
   * One edit from a panel or a dialog, in its turn among the others. Answers null when it was
   * not made; why is said here.
   */
  send(edit: SlideEdit): Promise<SlidesChanged | null> {
    return new Promise((resolve) => {
      if (this.closed) return resolve(null);
      this.run(async () => {
        let answer: SlidesChanged | null = null;
        try {
          answer = await this.edit([edit]);
        } finally {
          resolve(answer);
        }
      });
    });
  }

  /**
   * An edit that is drawn while it is still being written: however often it is applied anew, it
   * ends as one step of undo, or none. A change made to the deck by anything else leaves what was
   * drawn until then in it.
   */
  draft(): SlideDraft {
    let drawn = 0;
    let stamp = 0;
    const inTurn = <T>(run: () => Promise<T>, closed: T) =>
      new Promise<T>((resolve, reject) => {
        if (this.closed) return resolve(closed);
        this.run(() => run().then(resolve, reject));
      });
    const takeBack = async () => {
      if (stamp === this.made) {
        for (; drawn > 0; drawn -= 1) this.host.changed(await slidesUndo(this.host.handle));
      }
      drawn = 0;
    };
    return {
      apply: (edit) =>
        inTurn(async () => {
          if (stamp !== this.made) drawn = 0;
          const answer = await this.edit([edit]);
          if (answer) {
            drawn += 1;
            stamp = this.made;
          }
          return answer;
        }, null),
      keep: (edit) =>
        inTurn(async () => {
          if (drawn < 2 || stamp !== this.made) return;
          await takeBack();
          await this.edit([edit]);
        }, undefined),
      drop: () => inTurn(takeBack, undefined),
    };
  }

  /** Makes a change that adds an object to the slide in view, and picks what it added. */
  addObject(edit: SlideEdit): void {
    this.run(() => this.add(edit));
  }

  /** Puts a picture somewhere by a command of its own, in its turn among the edits. */
  picture(put: () => Promise<SlidesChanged>): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.closed) return resolve();
      this.run(async () => {
        if (this.refused()) return resolve();
        await put().then((answer) => {
          if (!this.closed) this.host.changed(answer);
          resolve();
        }, reject);
      });
    });
  }

  /**
   * A macro's run, in its turn among the edits: the engine takes no other edit while it runs,
   * so what is typed meanwhile waits for it. What the macro changed is drawn as it says so.
   */
  macro<T extends SlidesChanged>(
    run: (changed: (answer: SlidesChanged) => void) => Promise<T>
  ): Promise<T | null> {
    return new Promise((resolve, reject) => {
      if (this.closed || this.refused()) return resolve(null);
      this.flushNotes();
      this.run(async () => {
        this.forget();
        const draw = (answer: SlidesChanged) => {
          if (!this.closed) this.host.changed(answer);
        };
        await run(draw).then((ended) => {
          draw(ended);
          resolve(ended);
        }, reject);
      });
    });
  }

  /** Takes in a change made to the deck from its show. */
  fromShow(changed: SlidesChanged): void {
    if (this.closed) return;
    this.forget();
    this.host.changed(changed);
  }

  /** Drops what is picked, which a change made elsewhere may have taken away. */
  forget(): void {
    this.select({ kind: "none" });
  }

  /** Something that could not be done, to be told to the person. */
  said(text: string): void {
    this.host.say(text);
  }

  slideSize(): SlideSize {
    return this.host.size();
  }

  private refused(): boolean {
    if (!this.host.readOnly()) return false;
    this.host.say("This presentation is read-only, so it is not changed.");
    return true;
  }

  private async edit(edits: SlideEdit[], name?: string): Promise<SlidesChanged | null> {
    if (this.refused()) return null;
    const answer = await slidesEdit(this.host.handle, edits, name);
    // A deck closed or read again meanwhile is another one.
    if (this.closed) return null;
    this.host.changed(answer);
    return answer;
  }

  /** Follows the caret an edit answered. */
  private follow(answer: SlidesChanged): void {
    const s = this.view.selection;
    if (s.kind !== "text" || !answer.caret) return;
    const { paragraph, offset } = answer.caret;
    this.moveTo({ paragraph, offset }, false, false);
  }

  private async insert(text: string): Promise<void> {
    const s = this.view.selection;
    if (s.kind !== "text") return;
    const [from, to] = ordered(s.anchor, s.focus);
    const range = { target: s.target, from, to };
    const style = styled(this.view.pending) ? this.view.pending : undefined;
    const answer = await this.edit([{ type: "insertText", range, text, style }]);
    if (answer) this.follow(answer);
  }

  private async onCompose(text: string): Promise<void> {
    if (this.view.selection.kind === "object") await this.enterText(this.view.selection.layer);
    const s = this.view.selection;
    if (s.kind !== "text" || this.refused()) return;
    const [from, to] = ordered(s.anchor, s.focus);
    const range = this.composing ?? { target: s.target, from, to };
    const answer = await slidesCompose(this.host.handle, range, text);
    this.composing = answer.composing;
    this.host.changed(answer);
    this.moveTo(answer.composing.to, false, false);
  }

  private async endComposing(): Promise<void> {
    if (!this.composing) return;
    this.composing = null;
    await slidesCommit(this.host.handle);
  }

  private async onErase(forward: boolean, word: boolean): Promise<void> {
    const s = this.view.selection;
    if (s.kind !== "text") return;
    let [from, to] = ordered(s.anchor, s.focus);
    let edit: SlideEdit;
    if (samePos(from, to)) {
      const paragraphs = await this.read(s.target);
      const length = paragraphs[from.paragraph]?.length ?? 0;
      if (!forward && from.offset === 0) {
        if (from.paragraph === 0) return;
        edit = { type: "joinParagraph", target: s.target, paragraph: from.paragraph - 1 };
      } else if (forward && from.offset >= length) {
        if (from.paragraph + 1 >= paragraphs.length) return;
        edit = { type: "joinParagraph", target: s.target, paragraph: from.paragraph };
      } else {
        const unit = word ? "word" : "cluster";
        const movement = `${unit}${forward ? "Forward" : "Back"}` as CaretMovement;
        const next = await slidesMoveCaret(this.host.handle, s.target, from, false, movement);
        [from, to] = ordered(from, next.at);
        edit = { type: "deleteText", range: { target: s.target, from, to } };
      }
    } else {
      edit = { type: "deleteText", range: { target: s.target, from, to } };
    }
    const answer = await this.edit([edit]);
    if (answer) this.follow(answer);
  }

  private async onMove(
    movement: CaretMovement | "lineUp" | "lineDown",
    extend: boolean
  ): Promise<void> {
    const s = this.view.selection;
    if (s.kind !== "text") return;
    const spread = !samePos(s.anchor, s.focus);
    // A left or right with a selection goes to that end of it.
    if (!extend && spread && (movement === "clusterBack" || movement === "clusterForward")) {
      const [from, to] = ordered(s.anchor, s.focus);
      this.moveTo(movement === "clusterBack" ? from : to, false, false);
      return;
    }
    let column: number | null = null;
    let asked: CaretMovement;
    if (movement === "lineUp" || movement === "lineDown") {
      column =
        s.column ?? (await slidesCaret(this.host.handle, s.target, s.focus, s.upstream)).column;
      asked = movement === "lineUp" ? { lineUp: column } : { lineDown: column };
    } else {
      asked = movement;
    }
    const next = await slidesMoveCaret(this.host.handle, s.target, s.focus, s.upstream, asked);
    this.moveTo(next.at, extend, next.upstream, column);
  }

  private async onTab(shift: boolean): Promise<void> {
    const s = this.view.selection;
    if (s.kind !== "text") {
      this.pickNext(shift ? -1 : 1);
      return;
    }
    if (s.target.cell) {
      await this.toCell(s.layer, s.target, s.target.cell, shift ? -1 : 1);
      return;
    }
    const [from, to] = ordered(s.anchor, s.focus);
    let listed = from.paragraph !== to.paragraph;
    if (!listed && from.offset === 0 && samePos(from, to)) {
      const style = await slidesSelectionStyle(this.host.handle, { target: s.target, from, to });
      listed = style.bullet === "on" || style.numbered === "on";
    }
    if (listed) await this.onIndent(shift ? -1 : 1);
    else if (!shift) await this.insert("\t");
  }

  /** Tab in a table: on to the next cell, with a new row past the last one. */
  private async toCell(layer: number, target: TextTarget, from: Cell, direction: 1 | -1) {
    let to = await neighbour(from, direction, async (cell) => {
      try {
        await slidesParagraphs(this.host.handle, inCell(target, cell));
        return true;
      } catch (e) {
        if (!noText(e)) throw e;
        return false;
      }
    });
    if (!to) {
      const at = from[0] + 1;
      const op: TableOp = { type: "insertRows", at, count: 1 };
      if (!(await this.objects({ type: "table", shape: target.shape, op }))) return;
      to = [at, 0];
    }
    const next = inCell(target, to);
    const paragraphs = await this.read(next);
    this.select({
      kind: "text",
      layer,
      target: next,
      anchor: { paragraph: 0, offset: 0 },
      focus: endOf(paragraphs),
      upstream: false,
      column: null,
    });
  }

  /** The cells the table entries of the menu act on; none outside a table. */
  cellsInHand(): CellBlock | null {
    const s = this.view.selection;
    if (s.kind !== "text" || !s.target.cell) return null;
    return blockOf(s.target.cell, s.block ?? s.target.cell);
  }

  table(action: TableAction): void {
    this.run(async () => {
      const s = this.view.selection;
      const cells = this.cellsInHand();
      if (s.kind !== "text" || !cells) return;
      const op = tableChange(action, cells);
      if (!(await this.objects({ type: "table", shape: s.target.shape, op }))) return;
      // The cell of the caret may be gone, or be another one now.
      if (op.type !== "setBorders" && op.type !== "setCellFill") this.select(holding([s.layer]));
    });
  }

  /** Pasted text: cells from a spreadsheet fill a table's cells, anything else is typed. */
  /** Puts the clipboard's picture in the middle of the slide in view; nothing without one. */
  pastePicture(): void {
    this.run(async () => {
      if (this.refused()) return;
      const staged = await pastePictureStage();
      if (!staged) return;
      try {
        const slide = this.host.slide();
        const at = pictureBox(this.host.size(), staged.width, staged.height);
        await this.adding(slide, () => this.insertFile(slide, staged.path, at));
      } finally {
        await pastePictureDiscard(staged.path);
      }
    });
  }

  /**
   * Puts dropped picture files on the slide in view, the middle of the first where it was let
   * go and each further one a step further on, all kept on the slide.
   */
  dropPictures(paths: readonly WirePath[], at: Point): void {
    this.run(async () => {
      if (this.refused()) return;
      const slide = this.host.slide();
      for (const [n, path] of paths.entries()) {
        const { width, height } = await pictureSize(path);
        const size = this.host.size();
        const [, , w, h] = pictureBox(size, width, height);
        const on = (middle: number, side: number, room: number) =>
          Math.min(Math.max(0, middle + n * DROP_STEP_PT - side / 2), room - side);
        const box: SlideBox = [on(at[0], w, size.width), on(at[1], h, size.height), w, h];
        await this.adding(slide, () => this.insertFile(slide, path, box));
      }
    });
  }

  private insertFile(slide: number, path: WirePath, at: SlideBox) {
    return this.put(() => slidesInsertPicture(this.host.handle, slide, path, at));
  }

  /** A change made by a command of its own, told to the host unless the deck closed meanwhile. */
  private async put(change: () => Promise<SlidesChanged>): Promise<SlidesChanged | null> {
    const answer = await change();
    if (this.closed) return null;
    this.host.changed(answer);
    return answer;
  }

  paste(text: string): void {
    this.run(async () => {
      const s = this.view.selection;
      if (s.kind === "text" && s.target.cell && text.includes("\t")) {
        const [row, column] = s.target.cell;
        const op: TableOp = { type: "paste", row, column, text };
        await this.objects({ type: "table", shape: s.target.shape, op });
        return;
      }
      this.type(text);
    });
  }

  private pickNext(direction: 1 | -1): void {
    const own = this.host.layers().filter((l) => isOwnLayer(l.id));
    if (own.length === 0) return;
    const s = this.view.selection;
    const at = s.kind === "object" ? own.findIndex((l) => l.id === s.layer) : -1;
    const next =
      at < 0 ? (direction === 1 ? 0 : own.length - 1) : (at + direction + own.length) % own.length;
    this.select(holding([own[next]!.id]));
  }

  private async onIndent(direction: 1 | -1): Promise<void> {
    const range = await this.formatRange();
    if (!range) return;
    // Each paragraph steps from its own level.
    const edits: SlideEdit[] = [];
    for (let p = range.from.paragraph; p <= range.to.paragraph; p++) {
      const at = { paragraph: p, offset: 0 };
      const one = { target: range.target, from: at, to: at };
      const level = (await slidesSelectionStyle(this.host.handle, one)).level ?? 0;
      const next = Math.max(0, Math.min(DEEPEST_LEVEL, level + direction));
      if (next !== level) {
        edits.push({ type: "setParagraphStyle", range: one, change: { level: next } });
      }
    }
    if (edits.length > 0) await this.edit(edits, "paragraphStyle");
  }

  /** What a format applies to: the selection, or all the text of the object picked. */
  private async formatRange(): Promise<TextRange | null> {
    const s = this.view.selection;
    if (s.kind === "text") return this.selected();
    if (s.kind !== "object") return null;
    const layer = this.layer(s.layer);
    if (!layer || layer.kind !== "shape") return null;
    const target: TextTarget = { slide: this.host.slide(), shape: shapeOf(s.layer), cell: null };
    try {
      const to = endOf(await this.read(target));
      return { target, from: { paragraph: 0, offset: 0 }, to };
    } catch (e) {
      if (!noText(e)) throw e;
      return null;
    }
  }

  private async selected(): Promise<TextRange> {
    const s = this.view.selection;
    if (s.kind !== "text") throw new Error("no text is selected");
    const [from, to] = ordered(s.anchor, s.focus);
    return { target: s.target, from, to };
  }

  /** The word under a caret, where the format painter is given no range. */
  private wordRange(range: TextRange): TextRange {
    if (!samePos(range.from, range.to)) return range;
    const { paragraph, offset } = range.from;
    const [from, to] = wordAt(this.paragraphs[paragraph] ?? "", offset);
    return {
      target: range.target,
      from: { paragraph, offset: from },
      to: { paragraph, offset: to },
    };
  }

  private async applyRun(range: TextRange, style: RunStyle): Promise<void> {
    const s = this.view.selection;
    if (s.kind === "text" && samePos(range.from, range.to)) {
      this.patch({ pending: { ...this.view.pending, ...style } });
      return;
    }
    await this.edit([{ type: "setRunStyle", range, style }]);
  }

  private async afterHistory(answer: SlidesChanged): Promise<void> {
    this.host.changed(answer);
    // What was taken back or made again is brought into view, as PowerPoint does.
    const touched = [...answer.redrawn, ...answer.layers.map((l) => l.slide)];
    if (touched.length > 0 && !touched.includes(this.host.slide())) {
      this.select({ kind: "none" });
      this.host.show(touched[0]!);
      return;
    }
    const s = this.view.selection;
    if (s.kind === "text") await this.revalidate(s);
  }

  /** Keeps the selection to places the body still has. */
  private async revalidate(s: Selection & { kind: "text" }): Promise<void> {
    try {
      const paragraphs = await this.read(s.target);
      this.select({
        ...s,
        anchor: clampPos(paragraphs, s.anchor),
        focus: clampPos(paragraphs, s.focus),
        column: null,
      });
    } catch (e) {
      if (!noText(e)) throw e;
      this.select({ kind: "none" });
    }
  }

  /** Reads where the caret and the selection are drawn, and the look of what is selected. */
  /** A point of the shape in hand was pressed while its points are edited. */
  holdsPoint(): boolean {
    return this.pressed !== null && this.pressed.layer === this.pointsOf;
  }

  /** Halves the segment that ends at the pressed point, or takes that point out. */
  changePoint(type: "addPoint" | "removePoint"): void {
    this.run(async () => {
      const layer = this.picked();
      const at = this.pressed;
      if (!layer || !at || at.layer !== layer.id || this.refused()) return;
      // The commands are numbered anew by the change.
      this.pressed = null;
      const { path, command } = at;
      await this.objects({ type, shape: shapeOf(layer.id), path, command });
    });
  }

  /**
   * Shows the points of the picked shape to drag, or its adjustment handles again. A preset
   * shape is made a freeform first, which leaves its outline as it was.
   */
  editPoints(): void {
    this.run(async () => {
      if (this.refused()) return;
      const layer = this.picked();
      if (!layer) return;
      this.pressed = null;
      this.pointsOf = this.pointsOf === layer.id ? null : layer.id;
      await this.readAdjusters(this.view.selection);
      if (this.pointsOf === null || this.view.adjusters.length > 0) return;
      if (layer.kind === "shape") {
        await this.objects({ type: "makeFreeform", shape: shapeOf(layer.id) });
        await this.readAdjusters(this.view.selection);
        return;
      }
      this.pointsOf = null;
      this.host.say("This object has no points to move.");
      await this.readAdjusters(this.view.selection);
    });
  }

  /**
   * The handles of the one shape picked, which change what its outline holds; or its points,
   * while they are being edited. A connector's two ends too.
   */
  private async readAdjusters(s: Selection): Promise<void> {
    const layer = this.picked();
    if (!layer || (layer.kind !== "shape" && layer.kind !== "connector")) return;
    if (this.pointsOf !== layer.id) this.pointsOf = null;
    const details = await slidesObjectDetails(
      this.host.handle,
      this.host.slide(),
      shapeOf(layer.id)
    );
    if (this.view.selection !== s) return;
    this.patch({
      ends: details.connector?.ends ?? null,
      adjusters:
        this.pointsOf === null
          ? details.handles.map((h) => ({ at: h.at, point: null }))
          : details.points.map(({ at, path, command, point }) => ({
              at,
              point: { path, command, point },
            })),
    });
  }

  private async refresh(): Promise<void> {
    const s = this.view.selection;
    if (s.kind === "none") return;
    const handle = this.host.handle;
    // Read for the clipboard, which takes the selection's words at once.
    if (s.kind === "text") {
      try {
        await this.read(s.target);
      } catch (e) {
        if (!noText(e)) throw e;
      }
    }
    if (s.kind === "object") await this.readAdjusters(s);
    // An object picked shows the look of all its text.
    const range = await this.formatRange();
    let caret: CaretShape | null = null;
    let quads: TextView["quads"] = [];
    let style: SelectionStyle | null = null;
    try {
      if (s.kind === "text" && range) {
        if (!samePos(range.from, range.to)) {
          quads = (await slidesSelection(handle, range)).quads;
        }
        caret = await slidesCaret(handle, s.target, s.focus, s.upstream);
      }
      if (range) style = await slidesSelectionStyle(handle, range);
    } catch (e) {
      // A shape with no text yet has no caret to draw until something is typed.
      if (!noText(e)) throw e;
    }
    if (this.view.selection === s) this.patch({ caret, quads, style });
  }
}
