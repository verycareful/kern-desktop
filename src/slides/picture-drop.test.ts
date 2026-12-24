// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { expect, test } from "vitest";
import type { DropPayload, WirePath } from "../ipc";
import { droppedOnSlide, PICTURE_DROP_ATTR } from "./picture-drop";

const p = (v: string): WirePath => ({ k: "Utf8", v });

const stage = () => {
  const el = document.createElement("div");
  el.setAttribute(PICTURE_DROP_ATTR, "t1");
  el.getBoundingClientRect = () =>
    ({ left: 100, top: 50, width: 480, height: 270 }) as unknown as DOMRect;
  return el;
};

const drop = (paths: WirePath[]): DropPayload => ({
  paths,
  // The page measures the same as the webview, so the point is in CSS pixels already.
  position: { x: 340, y: 185 },
  view: { width: window.innerWidth, height: window.innerHeight },
  offered: ["copy"],
  modifier: null,
  drag: 1,
});

const SLIDE = { width: 960, height: 540 };

test("a_picture_dropped_on_the_slide_lands_where_it_was_let_go_in_slide_points", () => {
  const el = stage();
  const at = droppedOnSlide(drop([p("/a/x.PNG")]), "t1", SLIDE, () => el);
  expect(at).toEqual({ x: 480, y: 270 });
});

test("other_files_and_other_places_take_nothing", () => {
  const el = stage();
  expect(droppedOnSlide(drop([p("/a/x.png"), p("/a/y.txt")]), "t1", SLIDE, () => el)).toBeNull();
  expect(droppedOnSlide(drop([p("/a/x.png")]), "t2", SLIDE, () => el)).toBeNull();
  expect(droppedOnSlide(drop([p("/a/x.png")]), "t1", SLIDE, () => null)).toBeNull();
});
