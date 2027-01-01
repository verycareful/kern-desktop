// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ShowMove, Standing } from "../../ipc";

const ipc = vi.hoisted(() => ({
  showInfo: vi.fn(),
  showEnd: vi.fn(),
  slidesShow: vi.fn(),
  slidesFrame: vi.fn(),
  slidesSlide: vi.fn(),
  slidesParagraphs: vi.fn(),
  slidesRenderPart: vi.fn(),
  slidesStill: vi.fn(),
  slidesTransition: vi.fn(),
  openUrl: vi.fn(),
  tellShow: vi.fn(),
  onShow: vi.fn(),
  slidesMedia: vi.fn(),
  slidesMediaBytes: vi.fn(),
  slidesCaption: vi.fn(),
  slidesModelInfo: vi.fn(),
  slidesModelPicture: vi.fn(),
  slidesMacros: vi.fn(),
  slidesRunMacro: vi.fn(),
  slidesStopMacro: vi.fn(),
  showType: vi.fn(),
}));
vi.mock("../../ipc", async (orig) => ({ ...(await orig<typeof import("../../ipc")>()), ...ipc }));

import { clickCommand, keyCommand } from "./show-input";
import { restingMatrix, triangleMatrix } from "./show-geometry";
import { forgetMacros } from "../macros/consent";
import { ShowWindow } from "./ShowWindow";

const SLIDES = [
  { id: 256, name: "Title", hidden: false },
  { id: 257, name: "Plan", hidden: true },
  { id: 258, name: "End", hidden: false },
];

const standing = (move: ShowMove, over: Partial<Standing> = {}): Standing => ({
  move,
  slide: 256,
  step: 0,
  clicks: 0,
  duration: 0,
  fired: [],
  triggers: [],
  following: null,
  advanceAfter: null,
  transition: null,
  blank: null,
  presenter: false,
  kiosk: false,
  ...over,
});

const arrive = standing({ type: "slide", from: null, to: 256, forward: true });

afterEach(cleanup);

beforeEach(() => {
  vi.clearAllMocks();
  ipc.showInfo.mockResolvedValue({
    handle: 7,
    from: null,
    presenter: false,
    width: 960,
    height: 540,
    slides: SLIDES,
  });
  ipc.showEnd.mockResolvedValue(undefined);
  ipc.slidesMedia.mockResolvedValue({ clips: [] });
  ipc.tellShow.mockResolvedValue(undefined);
  ipc.onShow.mockResolvedValue(() => undefined);
  ipc.slidesFrame.mockResolvedValue({ duration: 0, layers: [] });
  ipc.slidesSlide.mockResolvedValue({ background: null, layers: [], notes: "" });
  ipc.slidesShow.mockReset().mockResolvedValueOnce(arrive);
});

const press = async (key: string) => {
  await act(async () => {
    fireEvent.keyDown(window, { key });
  });
};

const start = async () => {
  await act(async () => {
    render(<ShowWindow />);
  });
};

test("the last click ends on a black slide then leaves", async () => {
  await start();
  ipc.slidesShow.mockResolvedValueOnce(standing({ type: "end" }, { slide: null }));
  await press(" ");
  expect(screen.getByTestId("show-end")).toHaveTextContent("End of slide show");
  expect(ipc.showEnd).not.toHaveBeenCalled();
  ipc.slidesShow.mockResolvedValueOnce(standing({ type: "exit" }, { slide: null }));
  await press(" ");
  expect(ipc.showEnd).toHaveBeenCalledWith(7);
});

test("escape ends the show", async () => {
  await start();
  await press("Escape");
  expect(ipc.showEnd).toHaveBeenCalledWith(7);
});

test("a link asks before it opens, and a program is never run", async () => {
  await start();
  ipc.slidesShow.mockResolvedValueOnce(standing({ type: "url", url: "https://example.org/a" }));
  await press(" ");
  expect(screen.getByRole("alertdialog")).toHaveTextContent("https://example.org/a");
  expect(ipc.openUrl).not.toHaveBeenCalled();
  await press("Escape");
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(ipc.showEnd).not.toHaveBeenCalled();
  ipc.slidesShow.mockResolvedValueOnce(standing({ type: "refused", why: "program", macro: null }));
  await press(" ");
  expect(screen.getByRole("status")).toHaveTextContent("Kern does not run programs");
});

test("keys ask for moves, numbers go to a slide and Home skips hidden ones", () => {
  const state = { digits: "" };
  expect(keyCommand("PageDown", state, SLIDES)).toEqual({ type: "next" });
  expect(keyCommand("PageUp", state, SLIDES)).toEqual({ type: "previous" });
  expect(keyCommand(".", state, SLIDES)).toEqual({ type: "blank", colour: "black" });
  expect(keyCommand("w", state, SLIDES)).toEqual({ type: "blank", colour: "white" });
  expect(keyCommand("2", state, SLIDES)).toBeNull();
  expect(keyCommand("Enter", state, SLIDES)).toEqual({ type: "goTo", slide: 257 });
  expect(keyCommand("Enter", state, SLIDES)).toEqual({ type: "next" });
  expect(keyCommand("End", state, SLIDES)).toEqual({ type: "goTo", slide: 258 });
});

test("a click names the front most object under it", () => {
  const layer = (id: number) => ({
    id,
    revision: 1,
    rect: [10, 10, 100, 100] as [number, number, number, number],
    bounds: [10, 10, 100, 100] as [number, number, number, number],
    rotation: 0,
    flip: [false, false] as [boolean, boolean],
    kind: "shape" as const,
    name: "",
    alt: "",
  });
  const layers = [layer(2 ** 32 + 4), layer(3 * 2 ** 32 + 9)];
  expect(clickCommand(layers, [50, 50])).toEqual({
    type: "click",
    origin: "slide",
    shape: 9,
    at: [50, 50],
  });
  expect(clickCommand(layers, [500, 50])).toEqual({ type: "clickThrough" });
});

test("a turned layer and a transition triangle map as drawn", () => {
  const turned = restingMatrix({
    id: 1,
    revision: 1,
    rect: [0, 0, 10, 10],
    bounds: [0, 0, 10, 10],
    rotation: 90,
    flip: [false, false],
    kind: "shape",
    name: "",
    alt: "",
  });
  [0, 1, -1, 0, 10, 0].forEach((v, i) => expect(turned[i]).toBeCloseTo(v));
  const moved = triangleMatrix(
    [
      [0, 0],
      [1, 0],
      [0, 1],
    ],
    [
      [5, 5],
      [7, 5],
      [5, 8],
    ]
  );
  expect(moved).toEqual([2, 0, 0, 3, 5, 5]);
});

test("with the pen a drag draws and hands the stroke on, and moves nothing", async () => {
  ipc.showInfo.mockResolvedValue({
    handle: 7,
    from: null,
    presenter: false,
    owner: "doc-1",
    readOnly: false,
    width: 960,
    height: 540,
    slides: SLIDES,
  });
  await start();
  await act(async () => {
    fireEvent.keyDown(window, { key: "p", ctrlKey: true });
  });
  const show = screen.getByTestId("show");
  await act(async () => {
    fireEvent.pointerDown(show, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(show, { clientX: 40, clientY: 30 });
    fireEvent.pointerUp(show, { button: 0, clientX: 40, clientY: 30 });
  });
  expect(ipc.tellShow).toHaveBeenCalledWith("doc-1", "kern://show-stroke", expect.anything());
  expect(ipc.slidesShow).toHaveBeenCalledTimes(1);
});

test("a slide change never waits for media", async () => {
  ipc.slidesMedia.mockReturnValue(new Promise(() => undefined));
  await start();
  ipc.slidesShow.mockResolvedValueOnce(
    standing({ type: "slide", from: 256, to: 258, forward: true }, { slide: 258 })
  );
  await press(" ");
  expect(ipc.slidesMedia).toHaveBeenLastCalledWith(7, 258);
  expect(screen.getByTestId("show-stage")).toBeInTheDocument();
});

test("a step gone back to shows as it ended and is not played again", async () => {
  await start();
  ipc.slidesShow.mockResolvedValueOnce(
    standing({ type: "step" }, { step: 1, clicks: 1, duration: 5000 })
  );
  await press(" ");
  ipc.slidesShow.mockResolvedValueOnce(
    standing({ type: "step" }, { step: 0, clicks: 1, duration: 5000 })
  );
  await press("ArrowLeft");
  expect(ipc.slidesFrame).toHaveBeenLastCalledWith(7, 256, 0, undefined, []);
});

test("a clip is read into the page and played from there", async () => {
  const made = vi.fn(() => "blob:clip");
  const revoked = vi.fn();
  Object.assign(URL, { createObjectURL: made, revokeObjectURL: revoked });
  ipc.slidesMedia.mockResolvedValue({
    clips: [
      {
        shape: 9,
        name: "Chime",
        kind: "audio",
        source: { embedded: true, contentType: "audio/wav", size: 3 },
        trimStart: 0,
        trimEnd: 0,
        volume: 1,
        mute: false,
        start: "whenClicked",
        loop: false,
        acrossSlides: false,
        captions: [],
      },
    ],
  });
  ipc.slidesMediaBytes.mockResolvedValue(new Uint8Array([1, 2, 3]));
  await start();
  expect(ipc.slidesMediaBytes).toHaveBeenCalledWith(7, 256, 9, 3);
  expect(screen.getByTestId("show-media")).toHaveAttribute("src", "blob:clip");
  cleanup();
  expect(revoked).toHaveBeenCalledWith("blob:clip");
});

test("a clip's first captions are read, and C turns them off and on", async () => {
  const made = vi.fn((blob: Blob) => (blob.type === "text/vtt" ? "blob:vtt" : "blob:clip"));
  Object.assign(URL, { createObjectURL: made, revokeObjectURL: vi.fn() });
  ipc.slidesMedia.mockResolvedValue({
    clips: [
      {
        shape: 9,
        name: "Chime",
        kind: "video",
        source: { embedded: true, contentType: "video/mp4", size: 3 },
        trimStart: 0,
        trimEnd: 0,
        volume: 1,
        mute: false,
        start: "whenClicked",
        loop: false,
        acrossSlides: false,
        captions: [{ label: "English", language: "en" }],
      },
    ],
  });
  ipc.slidesMediaBytes.mockResolvedValue(new Uint8Array([1]));
  ipc.slidesCaption.mockResolvedValue(new Uint8Array([2]));
  await start();
  expect(ipc.slidesCaption).toHaveBeenCalledWith(7, 256, 9, 0);
  const track = () => screen.getByTestId("show-media").querySelector("track");
  expect(track()).toHaveAttribute("src", "blob:vtt");
  await press("c");
  expect(track()).toBeNull();
  await press("c");
  expect(track()).toHaveAttribute("src", "blob:vtt");
});

/** A slide with one 3-D model, which carries these animations. */
const modelSlide = (animations: { name: string; ms: number }[]) => {
  ipc.slidesSlide.mockResolvedValue({
    background: null,
    layers: [
      {
        id: 3 * 2 ** 32 + 9,
        revision: 1,
        rect: [10, 10, 100, 100],
        bounds: [10, 10, 100, 100],
        rotation: 0,
        flip: [false, false],
        kind: "model",
        name: "Duck",
        alt: "",
      },
    ],
    notes: "",
  });
  ipc.slidesRenderPart.mockReturnValue(new Promise(() => undefined));
  ipc.slidesModelInfo.mockResolvedValue({ turns: [0, 0, 0], animations });
  ipc.slidesModelPicture.mockResolvedValue({
    width: 0,
    height: 0,
    left: 0,
    top: 0,
    backend: { gpu: false, reason: "NoGpu", detail: "" },
    pixels: new Uint8Array(0),
    size: [120, 100],
    turns: [0, 0, 0],
  });
};

test("a model's first animation plays over and over while its slide is shown", async () => {
  modelSlide([
    { name: "Waddle", ms: 40 },
    { name: "Jump", ms: 900 },
  ]);
  await start();
  await waitFor(() => expect(ipc.slidesModelPicture.mock.calls.length).toBeGreaterThan(8));
  const asks = ipc.slidesModelPicture.mock.calls.map((c) => c[0] as { ms: number });
  expect(asks[0]).toMatchObject({
    handle: 7,
    slide: 256,
    shape: 9,
    animation: 0,
    moving: true,
  });
  expect(asks.every((a) => a.ms >= 0 && a.ms < 40)).toBe(true);
  expect(screen.getByTestId("show-model")).toBeInTheDocument();
});

test("a model with no animation is drawn with the slide and nothing more", async () => {
  modelSlide([]);
  await start();
  await waitFor(() => expect(ipc.slidesModelInfo).toHaveBeenCalledWith(7, 256, 9));
  expect(ipc.slidesModelPicture).not.toHaveBeenCalled();
});

test("opening or starting a show runs nothing", async () => {
  ipc.slidesShow.mockResolvedValue(standing({ type: "step" }));
  await start();
  await press("ArrowRight");
  expect(ipc.slidesMacros).not.toHaveBeenCalled();
  expect(ipc.slidesRunMacro).not.toHaveBeenCalled();
});

test("a macro button asks before it runs, and the deck's window is told", async () => {
  forgetMacros(7);
  ipc.showInfo.mockResolvedValue({
    handle: 7,
    owner: "editor-1",
    from: null,
    presenter: false,
    readOnly: false,
    macrosAllowed: false,
    width: 960,
    height: 540,
    slides: SLIDES,
  });
  ipc.slidesShow.mockResolvedValue(
    standing({ type: "refused", why: "macro", macro: "Module1.Score" })
  );
  ipc.slidesMacros.mockResolvedValue({ modules: [], macros: [], notices: [], problem: null });
  const changed = { redrawn: [256], layers: [], slides: null, modified: true };
  ipc.slidesRunMacro.mockResolvedValue({ ...changed, error: null, kept: false });
  await start();
  await press("ArrowRight");
  expect(screen.getByTestId("macro-ask")).toHaveTextContent("Run Module1.Score?");
  expect(ipc.slidesRunMacro).not.toHaveBeenCalled();
  // Keys are the question's while it is up.
  const moves = ipc.slidesShow.mock.calls.length;
  await press("ArrowRight");
  expect(ipc.slidesShow).toHaveBeenCalledTimes(moves);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Run" }));
  });
  expect(ipc.slidesRunMacro).toHaveBeenCalledWith(
    7,
    { name: "Module1.Score", shape: undefined, slide: 256 },
    expect.any(Function)
  );
  expect(ipc.tellShow).toHaveBeenCalledWith("editor-1", "kern://show-macros-allowed", {
    handle: 7,
  });
  expect(ipc.tellShow).toHaveBeenCalledWith(
    "editor-1",
    "kern://show-changed",
    expect.objectContaining({ handle: 7 })
  );
  expect(screen.queryByTestId("macro-ask")).toBeNull();
});

test("a screen reader is told the slide of the show and hears its text", async () => {
  ipc.slidesSlide.mockResolvedValue({
    background: null,
    layers: [
      {
        id: 3 * 2 ** 32 + 2,
        revision: 1,
        rect: [0, 0, 100, 50],
        bounds: [0, 0, 100, 50],
        rotation: 0,
        flip: [false, false],
        kind: "shape",
        name: "Title 1",
        alt: "",
      },
    ],
    notes: "",
  });
  ipc.slidesParagraphs.mockResolvedValue({ paragraphs: ["Welcome"], equations: [] });
  ipc.slidesRenderPart.mockResolvedValue({
    width: 0,
    height: 0,
    left: 0,
    top: 0,
    pixels: new Uint8Array(),
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(960);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(540);
  await start();
  const stage = await screen.findByTestId("show-stage");
  await waitFor(() => expect(stage).toHaveTextContent("Welcome"));
  expect(stage.querySelector('[role="group"]')).toHaveAttribute("aria-label", "Title 1");
  expect(screen.getByTestId("show-announced")).toHaveTextContent("Slide 1 of 3");
});

test("a piece with an emphasis is drawn again with its colours and letter styles", async () => {
  ipc.slidesSlide.mockResolvedValue({
    background: null,
    layers: [
      {
        id: 3 * 2 ** 32 + 4,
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
    notes: "",
  });
  const tint = { attribute: "fillcolor", from: null, to: [255, 0, 0, 255], shift: [0, 0, 0] };
  ipc.slidesFrame.mockResolvedValue({
    duration: 0,
    layers: [
      {
        layer: 3 * 2 ** 32 + 4,
        shape: 4,
        pieces: [
          {
            part: null,
            visible: true,
            opacity: 1,
            transform: [1, 0, 0, 1, 0, 0],
            clip: null,
            tints: [{ ...tint, progress: 0.52 }],
            styles: { "style.fontWeight": "bold" },
          },
        ],
      },
    ],
  });
  ipc.slidesParagraphs.mockResolvedValue({ paragraphs: [""], equations: [] });
  ipc.slidesRenderPart.mockReturnValue(new Promise(() => undefined));
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(960);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(540);
  await start();
  await waitFor(() =>
    expect(ipc.slidesRenderPart.mock.calls.map((call) => call[6])).toContainEqual({
      // The progress is taken in twentieths, so a running change asks for a bounded few pictures.
      tints: [{ ...tint, progress: 0.5 }],
      styles: { "style.fontWeight": "bold" },
    })
  );
});

const rehearsal = (extra: object) =>
  ipc.showInfo.mockResolvedValue({
    handle: 7,
    from: null,
    custom: null,
    rehearse: false,
    presenter: false,
    owner: "doc-1",
    readOnly: false,
    width: 960,
    height: 540,
    slides: SLIDES,
    ...extra,
  });

test("a custom show is started by its id", async () => {
  rehearsal({ custom: 3 });
  await start();
  expect(ipc.slidesShow).toHaveBeenCalledWith(7, {
    type: "start",
    from: null,
    custom: 3,
    presenter: false,
  });
});

test("a rehearsal hands the time spent on each slide to the deck's window", async () => {
  const clock = vi.spyOn(performance, "now").mockReturnValue(1000);
  rehearsal({ rehearse: true });
  await start();
  clock.mockReturnValue(5000);
  ipc.slidesShow.mockResolvedValueOnce(
    standing({ type: "slide", from: 256, to: 258, forward: true }, { slide: 258 })
  );
  await press(" ");
  expect(ipc.tellShow).toHaveBeenLastCalledWith("doc-1", "kern://show-timings", {
    handle: 7,
    timings: [[256, 4000]],
  });
  clock.mockReturnValue(11000);
  await press("Escape");
  expect(ipc.tellShow).toHaveBeenLastCalledWith("doc-1", "kern://show-timings", {
    handle: 7,
    timings: [
      [256, 4000],
      [258, 6000],
    ],
  });
  expect(ipc.showEnd).toHaveBeenCalledWith(7);
  clock.mockRestore();
});

test("a rehearsal does not move on by the timings the slides have", async () => {
  vi.useFakeTimers();
  rehearsal({ rehearse: true });
  ipc.slidesShow.mockReset().mockResolvedValue({ ...arrive, advanceAfter: 10 });
  await start();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });
  expect(ipc.slidesShow).toHaveBeenCalledTimes(1);
  vi.useRealTimers();
});

test("a text box control takes typing in the show, and its keys do not move the show", async () => {
  ipc.showInfo.mockResolvedValue({
    handle: 7,
    owner: "editor-1",
    from: null,
    presenter: false,
    readOnly: false,
    width: 960,
    height: 540,
    slides: SLIDES,
  });
  ipc.slidesSlide.mockResolvedValue({
    background: null,
    layers: [],
    notes: "",
    controls: [
      {
        shape: 2,
        name: "TextBox1",
        kind: "textBox",
        caption: "",
        text: "old",
        foreColour: 0,
        backColour: 0xffffff,
        opaque: true,
        wraps: true,
        multiLine: false,
        bounds: {
          x: 10,
          y: 20,
          width: 200,
          height: 40,
          rotation: 0,
          flipHorizontal: false,
          flipVertical: false,
        },
        align: "left",
        font: { name: "Arial", size: 12, bold: false, italic: false, underline: false },
      },
    ],
  });
  const changed = { redrawn: [], layers: [], slides: null, modified: true };
  ipc.showType.mockResolvedValue(changed);
  await start();
  const field = await screen.findByRole("textbox", { name: "TextBox1" });
  const moves = ipc.slidesShow.mock.calls.length;
  fireEvent.keyDown(field, { key: " " });
  fireEvent.pointerDown(field, { button: 0 });
  fireEvent.pointerUp(field, { button: 0 });
  fireEvent.change(field, { target: { value: "typed" } });
  await act(async () => {
    fireEvent.keyDown(field, { key: "Enter" });
    fireEvent.blur(field);
  });
  expect(ipc.showType).toHaveBeenCalledTimes(1);
  expect(ipc.showType).toHaveBeenCalledWith(256, 2, "typed");
  expect(ipc.slidesShow).toHaveBeenCalledTimes(moves);
  expect(ipc.tellShow).toHaveBeenCalledWith("editor-1", "kern://show-changed", {
    handle: 7,
    changed,
  });
});
