// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useLayoutEffect, useRef } from "react";
import {
  slidesMorphPicture,
  slidesStill,
  slidesTransition,
  toWireError,
  type SlidesHandle,
} from "../../ipc";
import { errorText } from "../../ops/error-text";
import { paintSlidePixels } from "../pixels";
import { paintTransition, type Change } from "./show-geometry";

// The transition, painted over the stage while the arriving slide is laid out beneath it. A
// frame is asked for when the last one is painted, so a slow one drops frames and keeps time.
export function SlideChange(props: {
  handle: SlidesHandle;
  change: Change;
  /** The picture's size in pixels. */
  width: number;
  height: number;
  onDone(problem?: string): void;
}) {
  const { handle, change, width, height } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const done = useRef(props.onDone);
  useLayoutEffect(() => {
    done.current = props.onDone;
  });
  useEffect(() => {
    let live = true;
    let frame = 0;
    const { from, to, transition } = change;
    const picture = async (slide: number, step?: number) => {
      const found = await slidesStill(handle, slide, width, step);
      const held = document.createElement("canvas");
      paintSlidePixels(held, found.width, found.height, found.pixels);
      return held;
    };
    const play = async () => {
      // A Morph is painted by the engine whole; every other kind moves the two slides' pictures.
      const stills = transition.morph ? null : await Promise.all([picture(from), picture(to, 0)]);
      const started = performance.now();
      const tick = async () => {
        const ms = performance.now() - started;
        const el = canvas.current;
        if (!live || !el) return;
        if (ms >= transition.duration) return done.current();
        if (stills) {
          const moment = await slidesTransition(handle, to, ms);
          const ctx = el.getContext("2d");
          if (!live || !ctx) return;
          paintTransition(ctx, stills[0], stills[1], el.width, el.height, moment);
        } else {
          const found = await slidesMorphPicture(handle, from, to, ms, width);
          if (!live) return;
          paintSlidePixels(el, found.width, found.height, found.pixels);
        }
        frame = requestAnimationFrame(() => void tick().catch(failed));
      };
      await tick();
    };
    const failed = (e: unknown) => {
      if (live) done.current(errorText(toWireError(e)));
    };
    void play().catch(failed);
    return () => {
      live = false;
      cancelAnimationFrame(frame);
    };
  }, [handle, change, width]);
  return (
    <canvas
      ref={canvas}
      className="kern-show-change"
      data-testid="show-change"
      width={width}
      height={height}
    />
  );
}
