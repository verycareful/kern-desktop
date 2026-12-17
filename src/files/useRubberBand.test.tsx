// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, renderHook } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Layout } from "./band";
import { empty } from "./selection";
import { useRubberBand } from "./useRubberBand";

const ROW = 20;
const layout: Layout = { kind: "list", rowHeight: ROW, count: 100 };

/** An element at the top left of the page, 400 by 2000. */
function box(): HTMLElement {
  const el = document.createElement("div");
  el.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: 400, bottom: 2000, width: 400, height: 2000 }) as DOMRect;
  Object.defineProperty(el, "clientWidth", { value: 400 });
  return el;
}

let frames: FrameRequestCallback[];
beforeEach(() => {
  frames = [];
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((f) => frames.push(f));
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
    frames[id - 1] = () => {};
  });
});
afterEach(() => vi.restoreAllMocks());

const frame = () =>
  act(() => {
    const now = frames;
    frames = [];
    now.forEach((f) => f(0));
  });

function band() {
  const onBand = vi.fn();
  const scroller = { current: box() };
  const inner = { current: box() };
  const hook = renderHook(
    ({ items }) =>
      useRubberBand({
        scroller,
        inner,
        layout,
        items,
        sel: empty,
        onBand,
        onBackgroundClick: vi.fn(),
      }),
    { initialProps: { items: ["first listing"] } }
  );
  const down = (y: number) =>
    act(() =>
      hook.result.current.onPointerDown({
        button: 0,
        clientX: 10,
        clientY: y,
        ctrlKey: false,
        target: scroller.current,
      } as unknown as React.PointerEvent)
    );
  const move = (y: number) =>
    act(() => {
      window.dispatchEvent(new MouseEvent("pointermove", { clientX: 200, clientY: y }));
    });
  const up = () => act(() => void window.dispatchEvent(new MouseEvent("pointerup")));
  return { onBand, down, move, up, hook };
}

test("the_band_follows_the_pointer_once_a_frame", async () => {
  const b = band();
  b.down(5);
  b.move(30);
  b.move(50);
  b.move(70);
  expect(b.onBand).not.toHaveBeenCalled();
  frame();
  expect(b.onBand).toHaveBeenCalledOnce();
  expect(b.onBand.mock.calls[0]![0]).toEqual([0, 1, 2, 3]);
  expect(b.hook.result.current.band).toEqual({ left: 10, top: 5, right: 200, bottom: 70 });
});

test("moves_that_cover_the_same_items_leave_the_selection_alone", async () => {
  const b = band();
  b.down(5);
  b.move(30);
  frame();
  b.move(32);
  frame();
  b.move(38);
  frame();
  expect(b.onBand).toHaveBeenCalledOnce();
  b.move(45);
  frame();
  expect(b.onBand).toHaveBeenCalledTimes(2);
  expect(b.onBand.mock.calls[1]![0]).toEqual([0, 1, 2]);
});

test("a_new_listing_under_the_band_is_selected_again_though_the_same_rows_are_covered", async () => {
  const b = band();
  b.down(5);
  b.move(30);
  frame();
  // Another item takes one of the covered rows: the selection follows the band, not the old item.
  b.hook.rerender({ items: ["second listing"] });
  b.move(32);
  frame();
  expect(b.onBand).toHaveBeenCalledTimes(2);
  expect(b.onBand.mock.calls[1]![0]).toEqual([0, 1]);
});

test("letting_go_before_the_frame_ends_the_band_where_the_pointer_last_was", async () => {
  const b = band();
  b.down(5);
  b.move(30);
  frame();
  b.move(90);
  b.up();
  expect(b.onBand).toHaveBeenCalledTimes(2);
  expect(b.onBand.mock.calls[1]![0]).toEqual([0, 1, 2, 3, 4]);
  expect(b.hook.result.current.band).toBeNull();
  // The frame asked for before letting go draws nothing.
  frame();
  expect(b.onBand).toHaveBeenCalledTimes(2);
});

test("a_band_that_covers_nothing_is_still_sent_so_the_selection_clears", async () => {
  const b = band();
  b.down(2000);
  b.move(2010);
  frame();
  expect(b.onBand).toHaveBeenCalledExactlyOnceWith([], false, empty);
});
