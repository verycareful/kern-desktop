// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { PICTURE_DROP_ATTR } from "./picture-drop";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  slidesCancel,
  slidesRender,
  type Backend,
  type Point,
  type SlideBox,
  type SlideContent,
  type SlideLayer,
  type SlidePicture,
  type SlidesHandle,
  type WireError,
} from "../ipc";
import { errorText } from "../ops/error-text";
import { clampZoom, CSS_PX_PER_PT, factorOf, PAGE_MARGIN, type Zoom } from "../pdf/page-geometry";
import { fitFactor, intersect, satisfies, wantsOf, type Held, type Want } from "./layer-plan";
import { fromLayer } from "./text-model";
import type { Spin, TextSession, TextView } from "./text-session";
import { heldIds, moveOf } from "./object-model";
import { SlideGrid } from "./SlideGrid";
import { TextInput } from "./TextInput";
import { SlideSpellMarks } from "./SlideSpellMarks";
import { ModelFrame } from "./ModelFrame";
import { useModelPicture } from "./useModelPicture";
import { ControlField } from "./ControlField";
import { captionSaid } from "./control-speech";
import { TextOverlay } from "./TextOverlay";
import { SlideText } from "./SlideText";
import { layerSpeech, type Spoken } from "./slide-text";
import { useSlideText } from "./useSlideText";
import type { SlideMark } from "./useSlideSpelling";
import { PictureQueue, wantKey } from "./picture-queue";
import { paintSlidePixels } from "./pixels";

/** A wheel turn of this many pixels with Ctrl held is one zoom step. */
const WHEEL_PER_STEP = 100;
/** A wheel that counts lines, not pixels, is this many pixels a line. */
const WHEEL_LINE_PX = 16;
const DOM_DELTA_LINE = 1;
/** How far past each edge of the view layers are drawn ahead, as a share of the view. */
const NEAR_SHARE = 0.25;
/** Scales are rounded to this many steps a pixel, so that one view asks for one scale. */
const SCALE_STEPS = 1000;

interface Drawn extends Held {
  picture: SlidePicture;
}

/** The newest picture of the whole of a layer and of a part of it. */
interface Pictures {
  whole?: Drawn;
  part?: Drawn;
}

// One slide: its layers as canvases, placed and turned by CSS. A layer is drawn at the scale the
// view shows it at, the part in view first when it sticks out of the view. Until a picture of the
// new scale arrives, the one held is stretched. A picture of an older revision is not shown,
// except after a change made here: the object as it was stays until it is drawn as it is.
export function SlideCanvas(props: {
  handle: SlidesHandle;
  slide: number;
  /** The size of the slide in points. */
  width: number;
  height: number;
  content?: SlideContent;
  /** What a screen reader calls the slide. */
  label: string;
  /** What lies over the slide and takes the pointer, such as the ink being drawn. */
  overlay?: ReactNode;
  error?: WireError;
  zoom: Zoom;
  /** What the status bar shows and a step of the zoom starts from. */
  onFactor(factor: number): void;
  onZoomBy(direction: 1 | -1): void;
  /** The next or previous slide, asked by a key. */
  onStep(to: "next" | "previous" | "first" | "last"): void;
  onBackend(backend: Backend): void;
  /** Set when pictures may be dropped on the slide: the tab it is shown in. */
  dropTab?: string;
  /** A right click, at this place of the window and, where it was on the slide, of the slide. */
  onMenu(x: number, y: number, at: Point | null): void;
  /** The unknown words of the slide. */
  marks: readonly SlideMark[];
  /** The grid shows over the slide. */
  grid: boolean;
  /** A picture was refused as out of date: the slide is to be read again. */
  onOutdated(): void;
  /** The layer of the match in view, outlined. */
  highlight?: number;
  /** Typing and selection on the slide. */
  session: TextSession;
  view: TextView;
  /** The deck was changed here since it was opened. */
  edited: boolean;
}) {
  const { handle, slide, width, height, content, zoom, session } = props;
  const scroll = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ width: 0, height: 0, left: 0, top: 0 });
  const [pictures, setPictures] = useState<ReadonlyMap<number, Pictures>>(() => new Map());
  const [failed, setFailed] = useState<ReadonlyMap<string, [number, WireError]>>(() => new Map());

  const measure = useCallback(() => {
    const el = scroll.current;
    if (!el) return;
    const next = {
      width: el.clientWidth,
      height: el.clientHeight,
      left: el.scrollLeft,
      top: el.scrollTop,
    };
    setView((v) =>
      v.width === next.width &&
      v.height === next.height &&
      v.left === next.left &&
      v.top === next.top
        ? v
        : next
    );
  }, []);
  useLayoutEffect(() => {
    const el = scroll.current;
    if (!el) return;
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [measure]);

  const factor = zoom.fit ? fitFactor(width, height, view) : clampZoom(zoom.factor);
  const cssPerPt = factor * CSS_PX_PER_PT;
  const dpr = window.devicePixelRatio || 1;
  const scale = Math.round(cssPerPt * dpr * SCALE_STEPS) / SCALE_STEPS;
  const stageWidth = width * cssPerPt;
  const stageHeight = height * cssPerPt;
  const contentWidth = Math.max(view.width, stageWidth + 2 * PAGE_MARGIN);
  const contentHeight = Math.max(view.height, stageHeight + 2 * PAGE_MARGIN);
  const stageLeft = (contentWidth - stageWidth) / 2;
  const stageTop = (contentHeight - stageHeight) / 2;

  const { onFactor } = props;
  useEffect(() => {
    if (view.width > 0) onFactor(factorOf(cssPerPt));
  }, [cssPerPt, view.width, onFactor]);

  // What the view shows of the slide, and what a small scroll would show, in points.
  const [visible, near] = useMemo((): [SlideBox | null, SlideBox | null] => {
    if (view.width <= 0 || view.height <= 0) return [null, null];
    const whole: SlideBox = [0, 0, width, height];
    const box = (share: number): SlideBox => [
      (view.left - stageLeft - share * view.width) / cssPerPt,
      (view.top - stageTop - share * view.height) / cssPerPt,
      ((1 + 2 * share) * view.width) / cssPerPt,
      ((1 + 2 * share) * view.height) / cssPerPt,
    ];
    return [intersect(box(0), whole), intersect(box(NEAR_SHARE), whole)];
  }, [view, width, height, cssPerPt, stageLeft, stageTop]);

  const layers = useMemo(
    () => (content ? [...(content.background ? [content.background] : []), ...content.layers] : []),
    [content]
  );

  const spokenOf = useSlideText(handle, slide, layers);

  const latest = useRef({ onBackend: props.onBackend, onOutdated: props.onOutdated });
  useLayoutEffect(() => {
    latest.current = { onBackend: props.onBackend, onOutdated: props.onOutdated };
  });
  const [queue, setQueue] = useState<PictureQueue | null>(null);
  useEffect(() => {
    const made = new PictureQueue({
      draw: (want, job) =>
        slidesRender(handle, slide, want.layer, want.revision, want.scale, want.area, job),
      cancel: slidesCancel,
      drawn: (want, picture) => {
        latest.current.onBackend(picture.backend);
        const drawn = { revision: want.revision, scale: want.scale, area: want.area, picture };
        setPictures((old) => {
          const held = old.get(want.layer) ?? {};
          const next: Pictures =
            want.area === null
              ? { whole: drawn, part: held.part?.scale === want.scale ? undefined : held.part }
              : { ...held, part: drawn };
          return new Map(old).set(want.layer, next);
        });
      },
      failed: (want, error) => {
        if (error.kind === "Outdated") latest.current.onOutdated();
        else setFailed((old) => new Map(old).set(wantKey(want), [want.layer, error]));
      },
    });
    setQueue(made);
    return () => made.close();
  }, [handle, slide]);

  useEffect(() => {
    if (!queue) return;
    const wants = near
      ? layers.map((l) =>
          wantsOf(l, visible, near, scale).filter((w) => {
            const held = pictures.get(l.id);
            return (
              !satisfies(held?.whole, w) && !satisfies(held?.part, w) && !failed.has(wantKey(w))
            );
          })
        )
      : [];
    // The parts in view of every layer ahead of the rest of any.
    const first = wants.map((w) => w[0]).filter((w): w is Want => w !== undefined);
    queue.set([...first, ...wants.flatMap((w) => w.slice(1))]);
  }, [queue, layers, visible, near, scale, pictures, failed]);

  const { onZoomBy } = props;
  useEffect(() => {
    const el = scroll.current;
    if (!el) return;
    let turned = 0;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      turned += e.deltaMode === DOM_DELTA_LINE ? e.deltaY * WHEEL_LINE_PX : e.deltaY;
      while (Math.abs(turned) >= WHEEL_PER_STEP) {
        onZoomBy(turned < 0 ? 1 : -1);
        turned -= Math.sign(turned) * WHEEL_PER_STEP;
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [onZoomBy]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    // Arrows scroll a slide larger than the view and step through the deck otherwise.
    const fits =
      stageWidth + 2 * PAGE_MARGIN <= view.width && stageHeight + 2 * PAGE_MARGIN <= view.height;
    const to =
      e.key === "PageDown" || (fits && (e.key === "ArrowDown" || e.key === "ArrowRight"))
        ? "next"
        : e.key === "PageUp" || (fits && (e.key === "ArrowUp" || e.key === "ArrowLeft"))
          ? "previous"
          : e.key === "Home"
            ? "first"
            : e.key === "End"
              ? "last"
              : null;
    if (!to) return;
    e.preventDefault();
    props.onStep(to);
  };

  const stage = useRef<HTMLDivElement>(null);
  /** Where the pointer is, in slide points. */
  const slidePoint = (e: { clientX: number; clientY: number }): Point | null => {
    const box = stage.current?.getBoundingClientRect();
    if (!box) return null;
    return [(e.clientX - box.left) / cssPerPt, (e.clientY - box.top) / cssPerPt];
  };
  const release = useRef<() => void>(() => undefined);
  useEffect(() => () => release.current(), []);
  const onMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    // Not the main button, or a press on a scroll bar, which lies past the view's own box.
    const onBar =
      e.target === el &&
      (e.nativeEvent.offsetX > el.clientWidth || e.nativeEvent.offsetY > el.clientHeight);
    if (e.button !== 0 || onBar) return;
    const at = slidePoint(e);
    if (!at) return;
    e.preventDefault();
    el.focus({ preventScroll: true });
    session.press(at, { shift: e.shiftKey, ctrl: e.ctrlKey, count: e.detail });
    const move = (m: MouseEvent) => {
      const to = slidePoint(m);
      if (to) session.drag(to, { shift: m.shiftKey, ctrl: m.ctrlKey, alt: m.altKey });
    };
    const up = () => {
      release.current();
      session.release();
    };
    release.current();
    release.current = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      release.current = () => undefined;
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  // The foot of the caret, where the input method's window opens.
  const picked = props.view.selection;
  const held = picked.kind === "none" ? undefined : layers.find((l) => l.id === picked.layer);
  const foot =
    held && props.view.caret ? fromLayer(held, props.view.caret.bottom) : (null as Point | null);

  const broken = [...failed.values()];

  return (
    <div
      ref={scroll}
      className="kern-slide-scroll"
      tabIndex={0}
      role="document"
      aria-label={props.label}
      data-testid="slide-scroll"
      onScroll={measure}
      onKeyDown={onKeyDown}
      onMouseDown={onMouseDown}
      onContextMenu={(e) => {
        e.preventDefault();
        const at = slidePoint(e);
        if (at) session?.pickAt(at);
        props.onMenu(e.clientX, e.clientY, at);
      }}
    >
      {props.error && (
        <div className="kern-doc-note" role="alert" data-testid="slide-failed">
          <p>This slide could not be read.</p>
          <p>{errorText(props.error)}</p>
        </div>
      )}
      {!props.error && !content && (
        <div className="kern-doc-note" role="status" data-testid="slide-reading">
          <p>Reading the slide…</p>
        </div>
      )}
      {content && (
        <div className="kern-slide-content" style={{ width: contentWidth, height: contentHeight }}>
          <div
            ref={stage}
            className="kern-slide-stage"
            style={{ left: stageLeft, top: stageTop, width: stageWidth, height: stageHeight }}
            data-testid="slide-stage"
            {...(props.dropTab ? { [PICTURE_DROP_ATTR]: props.dropTab } : {})}
            data-zoom={factor}
          >
            {layers
              .map((l) => turnedLayer(l, props.view))
              .map((layer) => (
                <LayerView
                  key={layer.id}
                  layer={layer}
                  shift={movedBy(layer, props.view, layers)}
                  pictures={pictures.get(layer.id)}
                  spoken={captionSaid(content.controls, layer.id) ?? spokenOf(layer.id)}
                  scale={scale}
                  cssPerPt={cssPerPt}
                  highlighted={props.highlight === layer.id}
                  keep={props.edited}
                  turning={
                    props.view.spin?.layer === layer.id
                      ? { handle, slide, session, spin: props.view.spin }
                      : undefined
                  }
                />
              ))}
            {props.grid && <SlideGrid width={width} height={height} />}
            <SlideSpellMarks
              marks={props.marks}
              layers={layers.map((l) => turnedLayer(l, props.view))}
              width={width}
              height={height}
            />
            <TextOverlay
              view={props.view}
              layers={layers.map((l) => turnedLayer(l, props.view))}
              width={width}
              height={height}
            />
            {content.controls
              ?.filter((box) => box.shape === props.view.typing)
              .map((box) => (
                <ControlField
                  key={`${slide}/${box.shape}`}
                  control={box}
                  cssPerPt={cssPerPt}
                  focused
                  onType={(text) => session.setControlText(box.shape, text)}
                  onDone={() => session.endTyping()}
                />
              ))}
            <TextInput
              session={session}
              view={props.view}
              at={foot && [foot[0] * cssPerPt, foot[1] * cssPerPt]}
            />
            {props.overlay}
          </div>
        </div>
      )}
      {broken.length > 0 && (
        <div className="kern-doc-banner" role="alert" data-testid="slide-layers-failed">
          <p>
            {broken.length === 1 ? "One object" : `${broken.length} objects`} of this slide could
            not be drawn: {errorText(broken[0]![1])}
          </p>
        </div>
      )}
    </div>
  );
}

// One layer, turned and mirrored about the middle of its box. Its pictures sit where they were
// drawn, scaled from their own scale to the view's.
/** The layer as it looks while the pointer turns it. */
function turnedLayer(layer: SlideLayer, view: TextView): SlideLayer {
  const { turn, selection } = view;
  if (turn === null || !heldIds(selection).includes(layer.id)) return layer;
  return { ...layer, rotation: layer.rotation + turn };
}

/** How far a layer being moved has gone, in points; a layer being sized stays until let go. */
function movedBy(layer: SlideLayer, view: TextView, layers: readonly SlideLayer[]): Point | null {
  const { selection } = view;
  if (!heldIds(selection).includes(layer.id)) return null;
  return moveOf(view, layers);
}

function LayerView(props: {
  layer: SlideLayer;
  shift: Point | null;
  pictures?: Pictures;
  scale: number;
  cssPerPt: number;
  highlighted: boolean;
  /** The layer's words, for a screen reader. */
  spoken: readonly Spoken[];
  /** Pictures of an earlier revision stand in until one of this revision arrives. */
  keep: boolean;
  /** Set when this layer is a model under the hand. */
  turning?: Turning;
}) {
  const { layer, scale, cssPerPt } = props;
  const [x, y, w, h] = layer.rect;
  const flips = `scale(${layer.flip[0] ? -1 : 1}, ${layer.flip[1] ? -1 : 1})`;
  const turned =
    layer.rotation || layer.flip[0] || layer.flip[1]
      ? `rotate(${layer.rotation}deg) ${flips}`
      : undefined;
  const moved =
    props.shift && `translate(${props.shift[0] * cssPerPt}px, ${props.shift[1] * cssPerPt}px)`;
  const transform = [moved, turned].filter(Boolean).join(" ") || undefined;
  const fresh = (d: Drawn | undefined) => (d && d.revision === layer.revision ? d : undefined);
  let whole = fresh(props.pictures?.whole);
  let part = fresh(props.pictures?.part);
  // The slide shows a turn made once it holds a picture of a later revision of the model.
  const { turning } = props;
  const landed = !!turning && layer.revision !== turning.spin.revision && !!(whole ?? part);
  useEffect(() => {
    if (landed) turning.session.spun(turning.spin);
  }, [landed, turning]);
  if (!whole && !part && props.keep) ({ whole, part } = props.pictures ?? {});
  // A part is shown where no whole is held, or where it is sharper than the whole held.
  const shown = part && (!whole || (part.scale === scale && whole.scale !== scale)) ? part : null;
  const hole = shown && whole && shown.area ? holeFor(whole, shown, cssPerPt) : undefined;
  return (
    <div
      className="kern-slide-layer"
      style={{
        transform,
        transformOrigin: `${(x + w / 2) * cssPerPt}px ${(y + h / 2) * cssPerPt}px`,
      }}
      {...layerSpeech(layer, props.spoken)}
      data-layer={layer.id}
    >
      <SlideText spoken={props.spoken} />
      {turning && !landed ? (
        <TurningModel turning={turning} rect={layer.rect} cssPerPt={cssPerPt}>
          {whole && <PictureCanvas drawn={whole} cssPerPt={cssPerPt} clipPath={hole} />}
          {shown && <PictureCanvas drawn={shown} cssPerPt={cssPerPt} />}
        </TurningModel>
      ) : (
        <>
          {whole && <PictureCanvas drawn={whole} cssPerPt={cssPerPt} clipPath={hole} />}
          {shown && <PictureCanvas drawn={shown} cssPerPt={cssPerPt} />}
        </>
      )}
      {props.highlighted && (
        <div
          className="kern-slide-match"
          data-testid="slide-match"
          style={{
            left: x * cssPerPt,
            top: y * cssPerPt,
            width: w * cssPerPt,
            height: h * cssPerPt,
          }}
        />
      )}
    </div>
  );
}

/** A model being turned, and what asks for its pictures. */
interface Turning {
  handle: SlidesHandle;
  slide: number;
  session: TextSession;
  spin: Spin;
}

// The model as the drag has it, in place of the layer's pictures; those stand in until its first
// picture is there. It is drawn small while the pointer moves it and sharp once let go.
function TurningModel(props: {
  turning: Turning;
  rect: SlideBox;
  cssPerPt: number;
  children: ReactNode;
}) {
  const { handle, slide, session, spin } = props.turning;
  const picture = useModelPicture(
    {
      handle,
      slide,
      shape: spin.shape,
      turns: spin.turns,
      drag: spin.drag,
      moving: !spin.done,
    },
    (message) => session.said(message)
  );
  if (!picture) return props.children;
  return (
    <ModelFrame
      picture={picture}
      rect={props.rect}
      cssPerPt={props.cssPerPt}
      testId="slide-model-preview"
    />
  );
}

/** Where a picture sits in the slide as shown, in CSS pixels. */
function placeOf(drawn: Drawn, cssPerPt: number) {
  const css = cssPerPt / drawn.scale;
  const { left, top, width, height } = drawn.picture;
  return { left: left * css, top: top * css, width: width * css, height: height * css };
}

/** A clip that leaves out of `under` the area `over` covers, so nothing is painted twice. */
function holeFor(under: Drawn, over: Drawn, cssPerPt: number): string {
  const a = placeOf(under, cssPerPt);
  const b = placeOf(over, cssPerPt);
  const [l, t] = [b.left - a.left, b.top - a.top];
  const [r, btm] = [l + b.width, t + b.height];
  const at = (px: number, py: number) => `${px}px ${py}px`;
  return `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${at(l, t)}, ${at(l, btm)}, ${at(r, btm)}, ${at(r, t)}, ${at(l, t)})`;
}

function PictureCanvas(props: { drawn: Drawn; cssPerPt: number; clipPath?: string }) {
  const { drawn } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const { picture } = drawn;
  useLayoutEffect(() => {
    const el = canvas.current;
    if (!el) return;
    try {
      paintSlidePixels(el, picture.width, picture.height, picture.pixels);
      setProblem(null);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
  }, [picture]);
  if (picture.width === 0 || picture.height === 0) return null;
  if (problem !== null) {
    return (
      <p className="kern-doc-note" role="alert">
        {problem}
      </p>
    );
  }
  return (
    <canvas
      ref={canvas}
      style={{ ...placeOf(drawn, props.cssPerPt), clipPath: props.clipPath }}
      data-scale={drawn.scale}
      data-revision={drawn.revision}
      data-part={drawn.area ? "true" : undefined}
    />
  );
}
