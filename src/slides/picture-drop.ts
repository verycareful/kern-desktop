// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { displayPath, type DropPayload, type WirePath } from "../ipc";
import { extensionOf } from "../files/file-type";
import { toCssPoint } from "../ops/dnd";

// Pictures dragged from another application onto a slide, in every window that shows one. The
// slide of a deck that can be changed carries `PICTURE_DROP_ATTR` with its tab's id.

export const PICTURE_DROP_ATTR = "data-picture-drop";

/** The kinds of picture a presentation takes as they are (pick.rs `PICTURE_EXTENSIONS`). */
const PICTURES = ["png", "jpg", "jpeg", "gif", "bmp", "tif", "tiff", "svg", "emf", "wmf"];

export const REASON_NOT_PICTURES = "Only pictures can be dropped on a slide.";

export const isPicture = (path: WirePath) => PICTURES.includes(extensionOf(displayPath(path)));

type Point = { x: number; y: number };
type Size = { width: number; height: number };

const under = (x: number, y: number) => document.elementFromPoint(x, y);

/** The slide under a point of a drag, given in the webview's units; null when there is none. */
export function slideAt(
  point: Point,
  view: Size,
  elementAt: (x: number, y: number) => Element | null = under
): { el: Element; css: Point } | null {
  let css: Point;
  try {
    css = toCssPoint(point, view, { width: window.innerWidth, height: window.innerHeight });
  } catch {
    return null;
  }
  const el = elementAt(css.x, css.y)?.closest(`[${PICTURE_DROP_ATTR}]`);
  return el ? { el, css } : null;
}

/**
 * The place in slide points of a drop of pictures on the slide of tab `tabId`, of a slide
 * `slide` big; null when the drop is not on it or is not of pictures.
 */
export function droppedOnSlide(
  drop: DropPayload,
  tabId: string,
  slide: Size,
  elementAt?: (x: number, y: number) => Element | null
): Point | null {
  const hit = slideAt(drop.position, drop.view, elementAt);
  if (!hit || hit.el.getAttribute(PICTURE_DROP_ATTR) !== tabId) return null;
  if (drop.paths.length === 0 || !drop.paths.every(isPicture)) return null;
  const box = hit.el.getBoundingClientRect();
  if (!(box.width > 0 && box.height > 0)) return null;
  return {
    x: ((hit.css.x - box.left) / box.width) * slide.width,
    y: ((hit.css.y - box.top) / box.height) * slide.height,
  };
}
