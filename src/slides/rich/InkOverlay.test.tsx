// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import type { TextSession } from "../text-session";
import { InkOverlay } from "./InkOverlay";
import { INK_START, useInk } from "./ink-tool";

const send = vi.fn();
const show = () => {
  render(
    <InkOverlay session={{ send } as unknown as TextSession} slide={256} width={200} height={100} />
  );
  const overlay = screen.getByTestId("slide-ink");
  // The slide shown at twice its size in points.
  overlay.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 200 }) as DOMRect;
  return overlay;
};

const stroke = (
  on: Element,
  pointerType: string,
  pointerId: number,
  from: [number, number],
  to: [number, number]
) => {
  const at = ([clientX, clientY]: [number, number]) => ({
    pointerType,
    pointerId,
    clientX,
    clientY,
    pressure: 0.5,
    button: 0,
  });
  fireEvent.pointerDown(on, at(from));
  fireEvent.pointerMove(on, at(to));
  fireEvent.pointerUp(on, at(to));
};
const drawn = () => send.mock.calls.map((c) => c[0].op);

beforeEach(() => {
  send.mockReset().mockResolvedValue({});
  useInk.setState(INK_START);
});

test("a mouse and a finger draw in slide points", () => {
  const overlay = show();
  stroke(overlay, "mouse", 1, [20, 20], [40, 60]);
  stroke(overlay, "touch", 2, [0, 0], [2, 2]);
  expect(drawn()).toEqual([
    {
      type: "addStroke",
      points: [
        [10, 10],
        [20, 30],
      ],
      colour: "000000",
      width: 2,
      highlighter: false,
    },
    expect.objectContaining({ type: "addStroke" }),
  ]);
});

test("a palm touch does not draw when a pen is used", () => {
  const overlay = show();
  // The palm lands first, then the pen: the palm's line is let go.
  fireEvent.pointerDown(overlay, { pointerType: "touch", pointerId: 9, button: 0 });
  stroke(overlay, "pen", 3, [20, 20], [40, 40]);
  fireEvent.pointerUp(overlay, { pointerType: "touch", pointerId: 9 });
  // And it draws nothing while the pen is up again.
  stroke(overlay, "touch", 10, [80, 80], [90, 90]);
  expect(drawn()).toHaveLength(1);
  expect(drawn()[0].points).toEqual([
    [10, 10, 0.5],
    [20, 20, 0.5],
  ]);
});

test("the eraser sends the path it went over", () => {
  useInk.setState({ mode: "eraser", whole: true });
  const overlay = show();
  stroke(overlay, "mouse", 1, [20, 20], [40, 20]);
  expect(drawn()).toEqual([
    {
      type: "eraseStroke",
      path: [
        [10, 10],
        [20, 10],
      ],
      radius: 5,
      whole: true,
    },
  ]);
});
