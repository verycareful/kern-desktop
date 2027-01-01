// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  onShow,
  showInfo,
  showSwap,
  slidesSlide,
  slidesStill,
  tellShow,
  toWireError,
  type PointerMode,
  type PresenterAsk,
  type ShowConfig,
  type ShowState,
  type ShowStroke,
  type SlidePicture,
} from "../../ipc";
import { errorText } from "../../ops/error-text";
import { useTheme } from "../../theme/useTheme";
import { paintSlidePixels } from "../pixels";
import { ShowInk } from "./ShowInk";
import { keyCommand, penStroke } from "./show-input";
import { clockText } from "./clock-text";
import { SlideSpeech } from "./SlideSpeech";
import "./show.css";

/** How wide the pictures of the current and next slide are painted, in pixels. */
const CURRENT_PX = 960;
const NEXT_PX = 480;
const NOTES_START_PX = 18;
const NOTES_STEP_PX = 2;
const NOTES_MIN_PX = 10;
const NOTES_MAX_PX = 40;
const SECOND_MS = 1000;

// The speaker's own screen: the slide on show, the one after it, the notes, the time and the
// controls. It asks the show's window to do what is pressed here.
export function PresenterView() {
  useTheme();
  const [config, setConfig] = useState<ShowConfig | null>(null);
  const [state, setState] = useState<ShowState | null>(null);
  const [notes, setNotes] = useState("");
  const [notesPx, setNotesPx] = useState(NOTES_START_PX);
  const [mode, setMode] = useState<PointerMode>("arrow");
  const [live, setLive] = useState<ShowStroke | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  // The time shown is what had passed when last paused, and what has passed since.
  const [timer, setTimer] = useState(() => ({ held: 0, since: Date.now() as number | null }));
  const say = useCallback((e: unknown) => setProblem(errorText(toWireError(e))), []);
  const ask = useCallback(
    (message: PresenterAsk) => {
      void tellShow("show", "kern://show-ask", message)?.catch(say);
    },
    [say]
  );

  useEffect(() => {
    showInfo().then(setConfig, say);
    const heard = onShow("kern://show-state", setState);
    // Asked once listening, so that the answer is not sent before anyone hears it.
    heard?.then(() => ask({ type: "hello" }), say);
    return () => void heard?.then((stop) => stop()).catch(() => undefined);
  }, [ask, say]);
  useEffect(() => {
    const ticking = setInterval(() => setNow(Date.now()), SECOND_MS);
    return () => clearInterval(ticking);
  }, []);

  const slide = state?.slide;
  useEffect(() => {
    if (!config || slide === undefined) return;
    let current = true;
    slidesSlide(config.handle, slide).then((c) => current && setNotes(c.notes), say);
    return () => {
      current = false;
    };
  }, [config, slide, say]);

  const keys = useRef({ config });
  useLayoutEffect(() => {
    keys.current = { config };
  });
  const digits = useRef({ digits: "" });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if ((e.target as Element | null)?.closest?.("button, select") && e.key === " ") return;
      const command = keyCommand(e.key, digits.current, keys.current.config?.slides ?? []);
      if (!command) return;
      e.preventDefault();
      ask({ type: "command", op: command });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ask]);

  const preview = useRef<HTMLDivElement>(null);
  const drawing = useRef<ShowStroke | null>(null);
  const slidePoint = (e: React.PointerEvent): [number, number] => {
    const box = preview.current!.getBoundingClientRect();
    return [
      ((e.clientX - box.left) / box.width) * config!.width,
      ((e.clientY - box.top) / box.height) * config!.height,
    ];
  };

  if (!config || !state) {
    return (
      <div className="kern-presenter" role="status">
        <p>{problem ?? "Waiting for the show…"}</p>
      </div>
    );
  }
  const { standing } = state;
  const elapsed = timer.held + (timer.since === null ? 0 : now - timer.since);
  const at = config.slides.findIndex((s) => s.id === state.slide);
  const move = (type: "next" | "previous") => ask({ type: "command", op: { type } });
  const pointerButton = (to: PointerMode, label: string) => (
    <button
      type="button"
      className="kern-button"
      aria-pressed={mode === to}
      onClick={() => {
        setMode(to);
        ask({ type: "laser", at: null });
      }}
    >
      {label}
    </button>
  );
  const button = (label: string, run: () => void) => (
    <button type="button" className="kern-button" onClick={run}>
      {label}
    </button>
  );
  return (
    <div className="kern-presenter">
      <div className="kern-presenter-bar">
        <span data-testid="presenter-timer">{clockText(elapsed)}</span>
        {button(timer.since === null ? "Resume timer" : "Pause timer", () =>
          setTimer(
            timer.since === null
              ? { held: timer.held, since: Date.now() }
              : { held: elapsed, since: null }
          )
        )}
        {button("Restart timer", () => setTimer({ held: 0, since: Date.now() }))}
        <span>{new Date(now).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
        <span>
          Slide {at + 1} of {config.slides.length}
        </span>
        {button("Previous", () => move("previous"))}
        {button("Next", () => move("next"))}
        {button("Black screen", () =>
          ask({ type: "command", op: { type: "blank", colour: "black" } })
        )}
        {button("White screen", () =>
          ask({ type: "command", op: { type: "blank", colour: "white" } })
        )}
        {pointerButton("arrow", "Arrow")}
        {pointerButton("pen", "Pen")}
        {pointerButton("laser", "Laser pointer")}
        {button("Erase ink", () => ask({ type: "erase" }))}
        {button("Swap screens", () => void showSwap().catch(say))}
        {button("End show", () => ask({ type: "command", op: { type: "end" } }))}
      </div>
      <div
        ref={preview}
        className={`kern-presenter-slide kern-show-${mode}`}
        data-testid="presenter-current"
        onPointerDown={(e) => {
          if (mode === "pen") drawing.current = penStroke(state.slide, slidePoint(e));
        }}
        onPointerMove={(e) => {
          if (mode === "laser") ask({ type: "laser", at: slidePoint(e) });
          const line = drawing.current;
          if (!line) return;
          drawing.current = { ...line, points: [...line.points, slidePoint(e)] };
          setLive(drawing.current);
        }}
        onPointerUp={() => {
          const line = drawing.current;
          drawing.current = null;
          setLive(null);
          if (line) ask({ type: "stroke", stroke: line });
        }}
      >
        <Still
          config={config}
          slide={state.slide}
          step={standing.step}
          width={CURRENT_PX}
          onError={say}
        />
        <ShowInk
          width={config.width}
          height={config.height}
          strokes={[...state.ink, ...(live ? [live] : [])]}
          laser={null}
        />
      </div>
      <div className="kern-presenter-side">
        <div className="kern-presenter-slide" data-testid="presenter-next">
          {standing.following === null || state.over ? (
            <p style={{ color: "black" }}>End of slide show</p>
          ) : (
            <Still
              config={config}
              slide={standing.following}
              step={0}
              width={NEXT_PX}
              onError={say}
            />
          )}
        </div>
        <div>
          {button("Smaller notes", () =>
            setNotesPx((n) => Math.max(NOTES_MIN_PX, n - NOTES_STEP_PX))
          )}{" "}
          {button("Larger notes", () =>
            setNotesPx((n) => Math.min(NOTES_MAX_PX, n + NOTES_STEP_PX))
          )}
        </div>
        <div
          className="kern-presenter-notes"
          data-testid="presenter-notes"
          style={{ fontSize: notesPx }}
        >
          {notes}
        </div>
        {problem && <p role="alert">{problem}</p>}
      </div>
      <ol className="kern-presenter-list" aria-label="Slides">
        {config.slides.map((s, i) => (
          <li key={s.id}>
            <button
              type="button"
              className="kern-button"
              aria-current={s.id === state.slide ? "page" : undefined}
              onClick={() => ask({ type: "command", op: { type: "goTo", slide: s.id } })}
            >
              {s.name || `Slide ${i + 1}`}
              {s.hidden ? " (hidden)" : ""}
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Still(props: {
  config: ShowConfig;
  slide: number;
  step: number;
  width: number;
  onError(e: unknown): void;
}) {
  const { config, slide, step, width, onError } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let current = true;
    slidesStill(config.handle, slide, width, step).then((found: SlidePicture) => {
      if (!current || !canvas.current || found.width === 0 || found.height === 0) return;
      try {
        paintSlidePixels(canvas.current, found.width, found.height, found.pixels);
      } catch (e) {
        onError(e);
      }
    }, onError);
    return () => {
      current = false;
    };
  }, [config, slide, step, width, onError]);
  return (
    <>
      <canvas
        ref={canvas}
        aria-hidden="true"
        width={width}
        height={(width * config.height) / config.width}
      />
      <SlideSpeech key={slide} handle={config.handle} slide={slide} onError={onError} />
    </>
  );
}
