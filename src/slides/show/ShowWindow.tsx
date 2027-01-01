// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  onShow,
  openUrl,
  tellShow,
  showEnd,
  showType,
  showInfo,
  slidesFrame,
  slidesRunMacro,
  slidesShow,
  slidesSlide,
  toWireError,
  type MacroEvent,
  type MacroRequest,
  type ShowConfig,
  type PointerMode,
  type ShowOp,
  type ShowStroke,
  type SlideContent,
  type SlidesChanged,
  type SlideFrame,
  type Standing,
} from "../../ipc";
import { errorText } from "../../ops/error-text";
import { SlideChange } from "./SlideChange";
import { ShowInk } from "./ShowInk";
import { ShowMedia, type MediaPress } from "./ShowMedia";
import { ShowStage } from "./ShowStage";
import { allowMacros } from "../macros/consent";
import { ControlField } from "../ControlField";
import { isOwnLayer, shapeOf } from "../text-model";
import { MacroRun } from "../macros/MacroRun";
import { plays, type Change } from "./show-geometry";
import { Rehearsal } from "./rehearsal";
import { RehearsalClock } from "./RehearsalClock";
import { Pictures } from "./show-pictures";
import { clickCommand, keyCommand, penStroke, type ShowCommand } from "./show-input";
import "./show.css";

/** A swipe of at least this many pixels moves through the show; a shorter press is a click. */
const SWIPE_PX = 60;
/** Wheel turns closer together than this, in milliseconds, count once. */
const WHEEL_REST_MS = 250;

/** The slide on screen, and whether it was come to going back, and so shows finished. */
interface Shown {
  slide: number;
  content: SlideContent;
  ended: boolean;
}

const refusals = {
  program: "This link runs a program. Kern does not run programs.",
  macro: "This button names no macro, so it does nothing.",
  file: "This link opens another file. Kern does not follow it from a show.",
  unknown: "Kern does not know what this link does, so it does nothing.",
} as const;

export function ShowWindow() {
  const [config, setConfig] = useState<ShowConfig | null>(null);
  const [standing, setStanding] = useState<Standing | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  const [frame, setFrame] = useState<SlideFrame | null>(null);
  const [change, setChange] = useState<Change | null>(null);
  const [over, setOver] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  /** The macro a button of the show asked for, and a count that starts each run afresh. */
  const [macro, setMacro] = useState<{ request: MacroRequest; run: number } | null>(null);
  const runs = useRef(0);
  /** A click on a clip, which plays or pauses it. */
  const [pressed, setPressed] = useState<MediaPress | null>(null);
  const [captions, setCaptions] = useState(0);
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  const stage = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<PointerMode>("arrow");
  const [ink, setInk] = useState<ShowStroke[]>([]);
  const [laser, setLaser] = useState<[number, number] | null>(null);
  const drawing = useRef<ShowStroke | null>(null);
  const [live, setLive] = useState<ShowStroke | null>(null);
  const shownNow = useRef<Shown | null>(null);
  const configNow = useRef<ShowConfig | null>(null);
  /** Moves are made one at a time, in the order asked. */
  const queue = useRef<Promise<void>>(Promise.resolve());

  const say = useCallback((e: unknown) => setSaid(errorText(toWireError(e))), []);
  const rehearsal = useRef(new Rehearsal());
  /** Times a rehearsal's slides, and hands the window that holds the deck what they took. */
  const timed = useCallback(
    async (slide: number | null) => {
      const at = configNow.current;
      if (!at?.rehearse) return;
      const timings = rehearsal.current.now(slide);
      if (timings && at.owner) {
        await tellShow(at.owner, "kern://show-timings", { handle: at.handle, timings })?.catch(say);
      }
    },
    [say]
  );
  const leave = useCallback(() => {
    const at = configNow.current;
    if (!at) return;
    void timed(null).then(() => showEnd(at.handle).catch(say));
  }, [say, timed]);

  /** The show's button named `name`, pressed by `op`, asks for its macro to be run. */
  const askMacro = useCallback((name: string, op: ShowOp | undefined) => {
    const at = configNow.current;
    const slide = shownNow.current?.slide;
    if (!at || slide === undefined) return;
    if (at.readOnly) {
      setSaid("This presentation is read-only, so its macros are not run.");
      return;
    }
    // A button of the slide itself is handed to a macro that takes the shape clicked.
    const shape =
      op?.type === "click" && op.origin === "slide" ? { slide, shape: op.shape } : undefined;
    setMacro({ request: { name, shape, slide }, run: ++runs.current });
  }, []);

  const take = useCallback(
    async (next: Standing, op?: ShowOp) => {
      const move = next.move;
      setStanding(next);
      const button = move.type === "refused" && move.why === "macro" ? move.macro : null;
      setSaid(move.type === "refused" && button === null ? refusals[move.why] : null);
      if (button !== null) askMacro(button, op);
      if (move.type === "url") setAsked(move.url);
      if (move.type === "media") {
        setPressed((old) => ({ shape: move.shape, count: (old?.count ?? 0) + 1 }));
      }
      if (move.type === "exit") leave();
      if (move.type === "end") {
        void timed(null);
        setOver(true);
        setChange(null);
        return;
      }
      const at = configNow.current;
      if (!at || next.slide === null || move.type === "exit") return;
      setOver(false);
      void timed(next.slide);
      const before = shownNow.current;
      if (before?.slide === next.slide && move.type !== "slide") return;
      const content = await slidesSlide(at.handle, next.slide);
      const forward = move.type !== "slide" || move.forward;
      const now = { slide: next.slide, content, ended: !forward };
      shownNow.current = now;
      setChange(
        forward && before && before.slide !== next.slide && plays(next.transition)
          ? { from: before.slide, to: next.slide, transition: next.transition }
          : null
      );
      setFrame(null);
      setShown(now);
    },
    [leave, askMacro, timed]
  );

  /** Draws what a macro changed, and tells the window that holds the deck. */
  const redraw = useCallback(
    (changed: SlidesChanged) => {
      const at = configNow.current;
      if (!at) return;
      if (at.owner) {
        void tellShow(at.owner, "kern://show-changed", { handle: at.handle, changed })?.catch(say);
      }
      if (changed.slides) {
        const next = { ...at, slides: changed.slides };
        configNow.current = next;
        setConfig(next);
      }
      queue.current = queue.current
        .then(async () => {
          const on = shownNow.current;
          if (!on) return;
          const content = await slidesSlide(at.handle, on.slide);
          const now = { ...on, content };
          shownNow.current = now;
          setShown(now);
        })
        .catch(say);
    },
    [say]
  );

  /** Writes what was typed into a text box of the slide, and draws what that changed. */
  const type = useCallback(
    (slide: number, shape: number, text: string) => {
      showType(slide, shape, text).then(redraw, say);
    },
    [redraw, say]
  );

  const runMacro = useCallback(
    async (request: MacroRequest, hear: (event: MacroEvent) => void) => {
      const at = configNow.current;
      if (!at) return null;
      const ended = await slidesRunMacro(at.handle, request, (event) => {
        if (event.type === "changed") redraw(event);
        else if (event.type === "show") {
          queue.current = queue.current.then(() => take(event)).catch(say);
        } else hear(event);
      });
      redraw(ended);
      return ended;
    },
    [redraw, take, say]
  );

  /** Keeps a stroke, and hands it to the window that holds the deck. */
  const draw = useCallback(
    (stroke: ShowStroke) => {
      const at = configNow.current;
      setInk((all) => [...all, stroke]);
      if (at?.owner) {
        void tellShow(at.owner, "kern://show-stroke", { handle: at.handle, stroke })?.catch(say);
      }
    },
    [say]
  );
  const erase = useCallback(() => {
    const at = configNow.current;
    const slide = shownNow.current?.slide;
    if (!at || slide === undefined) return;
    setInk((all) => all.filter((s) => s.slide !== slide));
    if (at.owner) {
      void tellShow(at.owner, "kern://show-erased", { handle: at.handle, slide })?.catch(say);
    }
  }, [say]);

  const send = useCallback(
    (op: ShowOp) => {
      const at = configNow.current;
      if (!at) return;
      queue.current = queue.current
        .then(() => slidesShow(at.handle, op).then((next) => take(next, op)))
        .catch(say);
    },
    [take, say]
  );

  useEffect(() => {
    let live = true;
    showInfo().then((found) => {
      if (!live) return;
      configNow.current = found;
      if (found.macrosAllowed) allowMacros(found.handle);
      setConfig(found);
      send({
        type: "start",
        from: found.from,
        custom: found.custom ?? null,
        presenter: found.presenter,
      });
    }, say);
    return () => {
      live = false;
    };
  }, [send, say]);

  // The animations of the step, and those a click on an object started, played by the clock.
  const slide = shown?.slide;
  const clock = useRef({ slide: 0, at: 0, key: "", step: 0, fired: new Map<number, number>() });
  useEffect(() => {
    const at = configNow.current;
    if (!at || !standing || slide === undefined || standing.slide !== slide || change) return;
    let live = true;
    let next = 0;
    const key = `${slide}/${standing.step}`;
    const held = clock.current;
    const now = performance.now();
    if (held.key !== key) {
      // A step gone back to shows as it ended, as a slide gone back to does.
      const back = held.slide === slide && standing.step < held.at;
      held.key = key;
      held.slide = slide;
      held.at = standing.step;
      held.step = back || shownNow.current?.ended ? -Infinity : now;
      held.fired.clear();
    }
    for (const f of standing.fired) {
      const id = f.sequence * 1000 + f.clicks;
      if (!held.fired.has(id)) held.fired.set(id, now);
    }
    const tick = async () => {
      const t = performance.now();
      const stepDone = standing.duration !== null && t - held.step >= standing.duration;
      let done = stepDone;
      const fired = standing.fired.map((f) => {
        const ms = t - held.fired.get(f.sequence * 1000 + f.clicks)!;
        if (f.duration === null || ms < f.duration) done = false;
        return { sequence: f.sequence, clicks: f.clicks, ms };
      });
      const found = await slidesFrame(
        at.handle,
        slide,
        standing.step,
        stepDone ? undefined : t - held.step,
        fired
      );
      if (!live) return;
      setFrame(found);
      if (!done) next = requestAnimationFrame(() => void tick().catch(say));
    };
    void tick().catch(say);
    return () => {
      live = false;
      cancelAnimationFrame(next);
    };
  }, [standing, slide, change, say]);

  // A slide with a timing moves on by itself once its step has played.
  useEffect(() => {
    if (!standing || standing.advanceAfter === null || standing.blank) return;
    // A rehearsal is moved on by hand, since it is what sets the timings.
    if (change || asked || macro || config?.rehearse) return;
    const timer = setTimeout(
      () => send({ type: "next" }),
      (standing.duration ?? 0) + standing.advanceAfter
    );
    return () => clearTimeout(timer);
  }, [standing, change, asked, macro, send, config]);

  const run = useCallback(
    (command: ShowCommand | null) => {
      if (!command) return;
      if (command.type === "end") leave();
      else send(command);
    },
    [leave, send]
  );

  // The presenter view asks through this window, which holds the show.
  const [asks, setAsks] = useState(0);
  useEffect(() => {
    const heard = onShow("kern://show-ask", (ask) => {
      if (ask.type === "command") run(ask.op);
      else if (ask.type === "stroke") draw(ask.stroke);
      else if (ask.type === "erase") erase();
      else if (ask.type === "laser") setLaser(ask.at);
      else setAsks((n) => n + 1);
    });
    return () => void heard?.then((stop) => stop()).catch(() => undefined);
  }, [run, draw, erase]);
  useEffect(() => {
    if (!config?.presenter || !standing || !shown) return;
    void tellShow("presenter", "kern://show-state", {
      standing,
      slide: shown.slide,
      over,
      ink: ink.filter((s) => s.slide === shown.slide),
    })?.catch(say);
  }, [config, standing, shown, over, ink, asks, say]);

  const keys = useRef({ digits: "" });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // With a macro's box or question up, keys are its own.
      if (macro) return;
      // PowerPoint's keys for the pen, the laser and the arrow.
      if (e.ctrlKey && !e.altKey) {
        const modes: Record<string, PointerMode> = { p: "pen", l: "laser", a: "arrow" };
        const to = modes[e.key.toLowerCase()];
        if (to) {
          e.preventDefault();
          setMode(to);
          setLaser(null);
        }
        return;
      }
      if (e.altKey || e.metaKey) return;
      if ((e.key === "e" || e.key === "E") && !asked) {
        erase();
        return;
      }
      // With a question up, keys are the question's.
      if (asked) {
        if (e.key === "Escape") setAsked(null);
        return;
      }
      e.preventDefault();
      // The next caption track of the clips, then none.
      if (e.key === "c" || e.key === "C") {
        setCaptions((n) => n + 1);
        return;
      }
      run(keyCommand(e.key, keys.current, configNow.current?.slides ?? []));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [run, asked, erase, macro]);

  useEffect(() => {
    const onResize = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const cssPerPt = config ? Math.min(size.width / config.width, size.height / config.height) : 0;
  const dpr = window.devicePixelRatio || 1;
  const pictures = useMemo(
    () => (config && cssPerPt > 0 ? new Pictures(config.handle, cssPerPt * dpr) : null),
    [config, cssPerPt, dpr]
  );

  // The slide that follows is drawn ahead, so that it is there when the show comes to it.
  const following = standing?.following ?? null;
  useEffect(() => {
    if (!config || !pictures || following === null) return;
    slidesSlide(config.handle, following).then(
      (content) => {
        for (const layer of [content.background, ...content.layers]) {
          if (layer) void pictures.get(following, layer, null).catch(() => undefined);
        }
      },
      () => undefined
    );
  }, [config, pictures, following]);

  const press = useRef<number | null>(null);
  const turned = useRef(0);
  const onPointerUp = (e: React.PointerEvent) => {
    const from = press.current;
    press.current = null;
    if (from === null || asked) return;
    const moved = e.clientX - from;
    if (Math.abs(moved) >= SWIPE_PX) {
      send({ type: moved < 0 ? "next" : "previous" });
      return;
    }
    const box = stage.current?.getBoundingClientRect();
    const layers = shownNow.current?.content.layers;
    if (over || !box || !layers) {
      send({ type: "clickThrough" });
      return;
    }
    send(
      clickCommand(layers, [(e.clientX - box.left) / cssPerPt, (e.clientY - box.top) / cssPerPt])
    );
  };

  /** Where the pointer is on the slide, in points. */
  const slidePoint = (e: React.PointerEvent): [number, number] => {
    const box = stage.current?.getBoundingClientRect();
    return [(e.clientX - (box?.left ?? 0)) / cssPerPt, (e.clientY - (box?.top ?? 0)) / cssPerPt];
  };

  const stageSize = config && {
    width: config.width * cssPerPt,
    height: config.height * cssPerPt,
  };
  return (
    <div
      className={`kern-show kern-show-${mode}`}
      data-testid="show"
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        if (mode === "pen" && shown && !over)
          drawing.current = penStroke(shown.slide, slidePoint(e));
        else press.current = e.clientX;
      }}
      onPointerMove={(e) => {
        if (mode === "laser") setLaser(slidePoint(e));
        const line = drawing.current;
        if (!line) return;
        drawing.current = { ...line, points: [...line.points, slidePoint(e)] };
        setLive(drawing.current);
      }}
      onPointerUp={(e) => {
        const line = drawing.current;
        if (!line) return onPointerUp(e);
        drawing.current = null;
        setLive(null);
        draw(line);
      }}
      onWheel={(e) => {
        if (e.timeStamp - turned.current < WHEEL_REST_MS || e.deltaY === 0) return;
        turned.current = e.timeStamp;
        send({ type: e.deltaY > 0 ? "next" : "previous" });
      }}
    >
      <p className="kern-visually-hidden" aria-live="polite" data-testid="show-announced">
        {announced(over, config?.slides ?? [], shown?.slide)}
      </p>
      {stageSize && shown && pictures && !over && (
        <div ref={stage} className="kern-show-stage" style={stageSize} data-testid="show-stage">
          <ShowStage
            key={shown.slide}
            handle={config!.handle}
            slide={shown.slide}
            content={shown.content}
            frame={frame}
            pictures={pictures}
            cssPerPt={cssPerPt}
            onError={setSaid}
          />
          {!change &&
            shown.content.controls
              ?.filter((box) => box.kind === "textBox" && inView(frame, box.shape))
              .map((box) => (
                <ControlField
                  key={`${shown.slide}/${box.shape}/${box.text}`}
                  control={box}
                  cssPerPt={cssPerPt}
                  readOnly={config!.readOnly}
                  onType={(text) => type(shown.slide, box.shape, text)}
                />
              ))}
          <ShowMedia
            handle={config!.handle}
            slide={shown.slide}
            layers={shown.content.layers}
            cssPerPt={cssPerPt}
            pressed={pressed}
            captions={captions}
            onProblem={setSaid}
          />
          <ShowInk
            width={config!.width}
            height={config!.height}
            strokes={[...ink.filter((s) => s.slide === shown.slide), ...(live ? [live] : [])]}
            laser={laser}
          />
          {change && (
            <SlideChange
              handle={config!.handle}
              change={change}
              width={Math.round(stageSize.width * dpr)}
              height={Math.round(stageSize.height * dpr)}
              onDone={(problem) => {
                if (problem) setSaid(problem);
                setChange(null);
              }}
            />
          )}
        </div>
      )}
      {config?.rehearse && !over && <RehearsalClock />}
      {over && (
        <p className="kern-show-over" data-testid="show-end">
          End of slide show, click to exit.
        </p>
      )}
      {standing?.blank && (
        <div
          className="kern-show-blank"
          style={{ background: standing.blank }}
          data-testid="show-blank"
        />
      )}
      {said && (
        <p className="kern-show-said" role="status">
          {said}
        </p>
      )}
      {macro && config && (
        // A press on the macro's box is not a press on the slide.
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
        >
          <MacroRun
            key={macro.run}
            handle={config.handle}
            request={macro.request}
            start={(hear) => runMacro(macro.request, hear)}
            onAllowed={() => {
              if (config.owner) {
                const told = { handle: config.handle };
                void tellShow(config.owner, "kern://show-macros-allowed", told)?.catch(say);
              }
            }}
            onClose={() => setMacro(null)}
          />
        </div>
      )}
      {asked && (
        <div
          className="kern-show-ask"
          role="alertdialog"
          aria-label="Open this link?"
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
        >
          <p>Open this link in your browser?</p>
          <p>{asked}</p>
          <button
            type="button"
            className="kern-button"
            onClick={() => {
              setAsked(null);
              openUrl(asked).catch(say);
            }}
          >
            Open
          </button>{" "}
          <button type="button" className="kern-button" autoFocus onClick={() => setAsked(null)}>
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}

/** What a screen reader is told as the show moves. */
function announced(
  over: boolean,
  slides: readonly { id: number; name: string }[],
  shown: number | undefined
): string {
  if (over) return "End of slide show";
  const index = slides.findIndex((s) => s.id === shown);
  if (index < 0) return "";
  const { name } = slides[index]!;
  return `Slide ${index + 1} of ${slides.length}${name ? `: ${name}` : ""}`;
}

/** Whether the frame of an animation has the slide's own shape `shape` on screen. */
function inView(frame: SlideFrame | null, shape: number): boolean {
  const moved = frame?.layers.find((l) => isOwnLayer(l.layer) && shapeOf(l.layer) === shape);
  return !moved || moved.pieces.some((p) => p.visible);
}
