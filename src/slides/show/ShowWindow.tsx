// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  openUrl,
  showEnd,
  showInfo,
  slidesFrame,
  slidesShow,
  slidesSlide,
  toWireError,
  type ShowConfig,
  type ShowOp,
  type SlideContent,
  type SlideFrame,
  type Standing,
} from "../../ipc";
import { errorText } from "../../ops/error-text";
import { SlideChange } from "./SlideChange";
import { ShowStage } from "./ShowStage";
import { plays, type Change } from "./show-geometry";
import { Pictures } from "./show-pictures";
import { clickCommand, keyCommand, type ShowCommand } from "./show-input";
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
  macro: "This button runs a macro. Kern does not run it from a show.",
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
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  const stage = useRef<HTMLDivElement>(null);
  const shownNow = useRef<Shown | null>(null);
  const configNow = useRef<ShowConfig | null>(null);
  /** Moves are made one at a time, in the order asked. */
  const queue = useRef<Promise<void>>(Promise.resolve());

  const say = useCallback((e: unknown) => setSaid(errorText(toWireError(e))), []);
  const leave = useCallback(() => {
    const at = configNow.current;
    if (at) showEnd(at.handle).catch(say);
  }, [say]);

  const take = useCallback(
    async (next: Standing) => {
      const move = next.move;
      setStanding(next);
      setSaid(move.type === "refused" ? refusals[move.why] : null);
      if (move.type === "url") setAsked(move.url);
      if (move.type === "exit") leave();
      if (move.type === "end") {
        setOver(true);
        setChange(null);
        return;
      }
      const at = configNow.current;
      if (!at || next.slide === null || move.type === "exit") return;
      setOver(false);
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
    [leave]
  );

  const send = useCallback(
    (op: ShowOp) => {
      const at = configNow.current;
      if (!at) return;
      queue.current = queue.current.then(() => slidesShow(at.handle, op).then(take)).catch(say);
    },
    [take, say]
  );

  useEffect(() => {
    let live = true;
    showInfo().then((found) => {
      if (!live) return;
      configNow.current = found;
      setConfig(found);
      send({ type: "start", from: found.from, custom: null, presenter: found.presenter });
    }, say);
    return () => {
      live = false;
    };
  }, [send, say]);

  // The animations of the step, and those a click on an object started, played by the clock.
  const slide = shown?.slide;
  const clock = useRef({ key: "", step: 0, fired: new Map<number, number>() });
  useEffect(() => {
    const at = configNow.current;
    if (!at || !standing || slide === undefined || standing.slide !== slide || change) return;
    let live = true;
    let next = 0;
    const key = `${slide}/${standing.step}`;
    const held = clock.current;
    const now = performance.now();
    if (held.key !== key) {
      held.key = key;
      held.step = shownNow.current?.ended ? -Infinity : now;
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
    if (!standing || standing.advanceAfter === null || standing.blank || change || asked) return;
    const timer = setTimeout(
      () => send({ type: "next" }),
      (standing.duration ?? 0) + standing.advanceAfter
    );
    return () => clearTimeout(timer);
  }, [standing, change, asked, send]);

  const run = useCallback(
    (command: ShowCommand | null) => {
      if (!command) return;
      if (command.type === "end") leave();
      else send(command);
    },
    [leave, send]
  );

  const keys = useRef({ digits: "" });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      // With a question up, keys are the question's.
      if (asked) {
        if (e.key === "Escape") setAsked(null);
        return;
      }
      e.preventDefault();
      run(keyCommand(e.key, keys.current, configNow.current?.slides ?? []));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [run, asked]);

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

  const stageSize = config && {
    width: config.width * cssPerPt,
    height: config.height * cssPerPt,
  };
  return (
    <div
      className="kern-show"
      data-testid="show"
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (e.button === 0) press.current = e.clientX;
      }}
      onPointerUp={onPointerUp}
      onWheel={(e) => {
        if (e.timeStamp - turned.current < WHEEL_REST_MS || e.deltaY === 0) return;
        turned.current = e.timeStamp;
        send({ type: e.deltaY > 0 ? "next" : "previous" });
      }}
    >
      {stageSize && shown && pictures && !over && (
        <div ref={stage} className="kern-show-stage" style={stageSize} data-testid="show-stage">
          <ShowStage
            key={shown.slide}
            slide={shown.slide}
            content={shown.content}
            frame={frame}
            pictures={pictures}
            cssPerPt={cssPerPt}
            onError={setSaid}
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
