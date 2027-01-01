// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ShowState } from "../../ipc";

const ipc = vi.hoisted(() => ({
  showInfo: vi.fn(),
  showSwap: vi.fn(),
  slidesSlide: vi.fn(),
  slidesStill: vi.fn(),
  slidesParagraphs: vi.fn(),
  tellShow: vi.fn(),
  onShow: vi.fn(),
}));
vi.mock("../../ipc", async (orig) => ({ ...(await orig<typeof import("../../ipc")>()), ...ipc }));
vi.mock("../../theme/useTheme", () => ({ useTheme: () => ({ error: null, problems: [] }) }));

import { KeepShowInk } from "./KeepShowInk";
import { PresenterView } from "./PresenterView";

const heard = new Map<string, (payload: unknown) => void>();
afterEach(cleanup);

beforeEach(() => {
  vi.clearAllMocks();
  heard.clear();
  ipc.onShow.mockImplementation((name: string, listener: (payload: unknown) => void) => {
    heard.set(name, listener);
    return Promise.resolve(() => undefined);
  });
  ipc.tellShow.mockResolvedValue(undefined);
  ipc.slidesStill.mockReturnValue(new Promise(() => undefined));
});

const tell = async (name: string, payload: unknown) => {
  await act(async () => heard.get(name)!(payload));
};

const stroke = { slide: 256, points: [[1, 2] as [number, number]], colour: "FF0000", width: 2 };

test("pen marks become ink only when kept", async () => {
  const send = vi.fn().mockResolvedValue(null);
  render(<KeepShowInk handle={7} session={{ send }} readOnly={false} />);
  await tell("kern://show-stroke", { handle: 7, stroke });
  await tell("kern://show-ended", { handle: 7 });
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Discard" }));
  expect(send).not.toHaveBeenCalled();

  await tell("kern://show-stroke", { handle: 7, stroke });
  await tell("kern://show-ended", { handle: 7 });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
  });
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith({
    type: "object",
    slide: 256,
    op: {
      type: "addStroke",
      points: [[1, 2]],
      colour: "FF0000",
      width: 2,
      highlighter: false,
    },
  });
});

test("the presenter view shows the notes and asks the show to move", async () => {
  ipc.showInfo.mockResolvedValue({
    handle: 7,
    width: 960,
    height: 540,
    slides: [
      { id: 256, name: "Title", hidden: false },
      { id: 257, name: "Plan", hidden: false },
    ],
  });
  ipc.slidesSlide.mockResolvedValue({ layers: [], notes: "Say hello." });
  await act(async () => {
    render(<PresenterView />);
  });
  expect(ipc.tellShow).toHaveBeenCalledWith("show", "kern://show-ask", { type: "hello" });
  const state: ShowState = {
    slide: 256,
    over: false,
    ink: [],
    standing: {
      move: { type: "stay" },
      slide: 256,
      step: 0,
      clicks: 0,
      duration: 0,
      fired: [],
      triggers: [],
      following: 257,
      advanceAfter: null,
      transition: null,
      blank: null,
      presenter: true,
      kiosk: false,
    },
  };
  await tell("kern://show-state", state);
  expect(screen.getByTestId("presenter-notes")).toHaveTextContent("Say hello.");
  expect(screen.getByText("Slide 1 of 2")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(ipc.tellShow).toHaveBeenLastCalledWith("show", "kern://show-ask", {
    type: "command",
    op: { type: "next" },
  });
});

test("the presenter view's slide pictures carry the slides' words", async () => {
  ipc.showInfo.mockResolvedValue({
    handle: 7,
    width: 960,
    height: 540,
    slides: [
      { id: 256, name: "Title", hidden: false },
      { id: 257, name: "Plan", hidden: false },
    ],
  });
  ipc.slidesSlide.mockImplementation((_handle: number, slide: number) =>
    Promise.resolve({
      background: null,
      notes: "",
      layers: [
        {
          id: 3 * 2 ** 32 + slide,
          revision: 1,
          rect: [0, 0, 10, 10],
          bounds: [0, 0, 10, 10],
          rotation: 0,
          flip: [false, false],
          kind: "shape",
          name: "Box",
          alt: "",
        },
      ],
    })
  );
  ipc.slidesParagraphs.mockImplementation((_handle: number, target: { slide: number }) =>
    Promise.resolve({ paragraphs: [`Words of ${target.slide}`], equations: [] })
  );
  await act(async () => {
    render(<PresenterView />);
  });
  await tell("kern://show-state", {
    slide: 256,
    over: false,
    ink: [],
    standing: { slide: 256, step: 0, following: 257, move: { type: "stay" }, blank: null },
  });
  await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(screen.getByText("Words of 256")).toBeTruthy();
  expect(screen.getByTestId("presenter-next").textContent).toContain("Words of 257");
});
