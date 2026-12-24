// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  slidesCancel,
  slidesThumbnail,
  type SlideInfo,
  type SlidePicture,
  type SlidesHandle,
} from "../ipc";
import { errorText } from "../ops/error-text";
import { wantKey, PictureQueue } from "./picture-queue";
import { paintSlidePixels } from "./pixels";

/** The width of a thumbnail on screen, in CSS pixels. */
const THUMB_WIDTH = 160;
/** More changes than a slide can have between two openings of its file. */
const VERSIONS_PER_OPENING = 1_000_000_000;
/** A thumbnail is drawn while it is within this many pixels of the list's view. */
const NEAR_PX = 240;

// The slides of a deck as small pictures, one under the other. A thumbnail is drawn while it is
// near the list's view. The slide in view is marked and kept in view; a click, or an arrow with
// the focus in the list, shows another.
export function SlideStrip(props: {
  handle: SlidesHandle;
  /** Counts the openings of the file; a new one draws every thumbnail again. */
  opening: number;
  slides: readonly SlideInfo[];
  /** The size of every slide, in points. */
  width: number;
  height: number;
  /** The position of the slide in view. */
  current: number;
  /** How often each slide was changed; a slide not in it was not. */
  versions: ReadonlyMap<number, number>;
  onChoose(index: number): void;
}) {
  const { handle, opening, slides, current, versions, onChoose } = props;
  const list = useRef<HTMLOListElement>(null);
  const [near, setNear] = useState<ReadonlySet<number>>(() => new Set());
  // The newest picture of each slide, and what it was asked as: a changed slide's old picture
  // stays until the new one is drawn.
  const [drawn, setDrawn] = useState<ReadonlyMap<number, { key: string; picture: SlidePicture }>>(
    () => new Map()
  );
  const [failed, setFailed] = useState<ReadonlyMap<string, string>>(() => new Map());

  const elements = useRef(new Map<Element, number>());
  const observer = useRef<IntersectionObserver | null>(null);
  const observe = useCallback((el: Element | null, id: number) => {
    if (!el) return;
    elements.current.set(el, id);
    observer.current?.observe(el);
  }, []);
  useEffect(() => {
    const root = list.current;
    if (!root) return;
    const io = new IntersectionObserver(
      (entries) =>
        setNear((before) => {
          const next = new Set(before);
          for (const entry of entries) {
            const id = elements.current.get(entry.target);
            if (id === undefined) continue;
            if (entry.isIntersecting) next.add(id);
            else next.delete(id);
          }
          return next.size === before.size && [...next].every((p) => before.has(p)) ? before : next;
        }),
      { root, rootMargin: `${NEAR_PX}px` }
    );
    observer.current = io;
    for (const el of elements.current.keys()) io.observe(el);
    return () => {
      io.disconnect();
      observer.current = null;
    };
  }, []);

  const dpr = window.devicePixelRatio || 1;
  const widthPx = Math.round(THUMB_WIDTH * dpr);
  const [queue, setQueue] = useState<PictureQueue | null>(null);
  useEffect(() => {
    // The queue's wants name a thumbnail by its slide, its opening and its width in pixels.
    const made = new PictureQueue({
      draw: (want, job) => slidesThumbnail(handle, want.layer, want.scale, job),
      cancel: slidesCancel,
      drawn: (want, picture) =>
        setDrawn((old) => new Map(old).set(want.layer, { key: wantKey(want), picture })),
      failed: (want, error) =>
        setFailed((old) => new Map(old).set(wantKey(want), errorText(error))),
    });
    setQueue(made);
    return () => made.close();
  }, [handle]);
  // A change counts past every change of an earlier opening.
  const wantOf = useCallback(
    (id: number) => ({
      layer: id,
      revision: opening * VERSIONS_PER_OPENING + (versions.get(id) ?? 0),
      scale: widthPx,
      area: null,
    }),
    [opening, widthPx, versions]
  );
  useEffect(() => {
    if (!queue) return;
    queue.set(
      slides
        .filter((s) => near.has(s.id))
        .map((s) => wantOf(s.id))
        .filter((w) => drawn.get(w.layer)?.key !== wantKey(w) && !failed.has(wantKey(w)))
    );
  }, [queue, slides, near, wantOf, drawn, failed]);

  // The slide in view stays in view in the list.
  useLayoutEffect(() => {
    const el = list.current?.querySelector<HTMLElement>(`[data-index="${current}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [current]);

  const move = (e: React.KeyboardEvent, index: number) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    const to =
      e.key === "ArrowDown"
        ? index + 1
        : e.key === "ArrowUp"
          ? index - 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? slides.length - 1
              : null;
    if (to === null || to < 0 || to >= slides.length) return;
    e.preventDefault();
    onChoose(to);
    list.current?.querySelector<HTMLElement>(`[data-index="${to}"] button`)?.focus();
  };

  return (
    <ol ref={list} className="kern-slide-strip" aria-label="Slides" data-testid="slide-strip">
      {slides.map((slide, index) => {
        const key = wantKey(wantOf(slide.id));
        const picture = drawn.get(slide.id)?.picture;
        const problem = failed.get(key);
        const name = slide.name ? `: ${slide.name}` : "";
        return (
          <li key={slide.id} data-index={index} ref={(el) => observe(el, slide.id)}>
            <button
              type="button"
              className="kern-slide-thumb"
              aria-current={index === current ? "page" : undefined}
              aria-label={`Slide ${index + 1}${name}${slide.hidden ? " (hidden)" : ""}`}
              title={problem}
              tabIndex={index === current ? 0 : -1}
              onClick={() => onChoose(index)}
              onKeyDown={(e) => move(e, index)}
            >
              <span className="kern-slide-number">{index + 1}</span>
              <span
                className="kern-slide-thumb-frame"
                data-hidden={slide.hidden ? "true" : undefined}
                style={{ width: THUMB_WIDTH, aspectRatio: `${props.width} / ${props.height}` }}
              >
                {picture && near.has(slide.id) && <ThumbCanvas picture={picture} />}
                {problem && <span aria-hidden>!</span>}
              </span>
              {slide.hidden && <span className="kern-slide-hidden">Hidden</span>}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function ThumbCanvas({ picture }: { picture: SlidePicture }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const el = canvas.current;
    if (el) paintSlidePixels(el, picture.width, picture.height, picture.pixels);
  }, [picture]);
  return <canvas ref={canvas} />;
}
