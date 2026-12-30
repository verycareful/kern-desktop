// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  EVENT_DIR_CHANGED,
  type Backend,
  type SlideContent,
  type SlideLayer,
  type SlidePicture,
  type SlidesOpened,
  type WireError,
  type WirePath,
} from "../ipc";

const ipc = vi.hoisted(() => ({
  systemDateFormat: vi.fn(),
  slidesOpen: vi.fn(),
  slidesClose: vi.fn(),
  slidesSections: vi.fn(),
  slidesSlide: vi.fn(),
  slidesParagraphs: vi.fn(),
  slidesRender: vi.fn(),
  slidesThumbnail: vi.fn(),
  slidesSearch: vi.fn(),
  slidesCancel: vi.fn(),
  slidesTryGpuAgain: vi.fn(),
  docOpened: vi.fn(),
  docClosed: vi.fn(),
  on: vi.fn(),
  entryOf: vi.fn(),
  watchDir: vi.fn(),
  unwatchDir: vi.fn(),
  recentTouch: vi.fn(),
  placeGet: vi.fn(),
  placePut: vi.fn(),
}));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));
vi.mock("./system-fonts", () => ({ ensureSlideFonts: () => Promise.resolve() }));

import { docController } from "../editor/doc-controller";
import { useOps } from "../ops/useOps";
import { flushPlaces } from "../store/file-places";
import { useTabs } from "../store/tabs";
import { useProcessorNotice } from "./notice-text";
import { useSlideFind } from "./slide-find";
import { slidesController } from "./slides-controller";
import { useSlidesView } from "./slides-view";
import { SlideViewer } from "./SlideViewer";

const p = (v: string): WirePath => ({ k: "Utf8", v });
const FILE = p("/home/a/talk.pptx");

const GPU: Backend = { gpu: true, api: "vulkan", chip: "A chip" };

/** A 16:9 slide of 13.333 by 7.5 inches, in points. */
const SLIDE = { width: 960, height: 540 };

const opened = (over: Partial<SlidesOpened> = {}): SlidesOpened => ({
  handle: 7,
  slides: [
    { id: 256, name: "Title", hidden: false },
    { id: 257, name: "Plan", hidden: false },
    { id: 258, name: "", hidden: true },
  ],
  ...SLIDE,
  readOnly: false,
  replacedFonts: [],
  problems: [],
  backend: GPU,
  protected: false,
  converted: false,
  macros: false,
  notCarried: [],
  ...over,
});

const layer = (over: Partial<SlideLayer> = {}): SlideLayer => ({
  id: 2,
  revision: 1,
  rect: [0, 0, 100, 50],
  bounds: [0, 0, 100, 50],
  rotation: 0,
  flip: [false, false],
  kind: "shape",
  name: "Box",
  alt: "",
  ...over,
});

const content = (layers: SlideLayer[], over: Partial<SlideContent> = {}): SlideContent => ({
  background: null,
  layers,
  notes: "",
  replacedFonts: [],
  problems: [],
  ...over,
});

const picture = (over: Partial<SlidePicture> = {}): SlidePicture => ({
  width: 2,
  height: 1,
  left: 0,
  top: 0,
  backend: GPU,
  pixels: new Uint8Array(8),
  ...over,
});

const wireError = (kind: string, message = kind): WireError => ({
  kind,
  message,
  path: null,
  details: null,
});

let handlers: Record<string, (payload: unknown) => void>;
const emit = (name: string, payload?: unknown) => act(async () => handlers[name]?.(payload));

/** The size the view of the slide has; jsdom measures nothing. */
let view = { width: 1000, height: 700 };

beforeEach(() => {
  vi.clearAllMocks();
  handlers = {};
  view = { width: 1000, height: 700 };
  useOps.setState({ notice: null });
  useProcessorNotice.setState({ said: false });
  useSlidesView.setState({ byTab: {} });
  useSlideFind.setState({ byTab: {} });
  useTabs.setState({
    tabs: [{ id: "t1", kind: "doc", path: FILE, dirty: false, format: "slides" }],
    activeId: "t1",
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => view.width);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => view.height);
  vi.stubGlobal(
    "ImageData",
    class {
      constructor(
        public data: Uint8ClampedArray,
        public width: number,
        public height: number
      ) {}
    }
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    putImageData: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  ipc.systemDateFormat.mockResolvedValue("dd/MM/yyyy");
  ipc.slidesOpen.mockResolvedValue(opened());
  ipc.slidesClose.mockResolvedValue({ closed: true });
  ipc.slidesSections.mockResolvedValue([]);
  ipc.slidesSlide.mockResolvedValue(content([layer()]));
  ipc.slidesParagraphs.mockResolvedValue({ paragraphs: [""], equations: [] });
  ipc.slidesRender.mockResolvedValue(picture());
  ipc.slidesThumbnail.mockResolvedValue(picture());
  ipc.slidesCancel.mockResolvedValue({ running: true });
  ipc.slidesSearch.mockResolvedValue({ matches: [] });
  ipc.docOpened.mockResolvedValue(undefined);
  ipc.docClosed.mockResolvedValue(undefined);
  ipc.entryOf.mockResolvedValue({ kind: "file", len: 10, modified_ms: 1000 });
  ipc.watchDir.mockResolvedValue(undefined);
  ipc.unwatchDir.mockResolvedValue(undefined);
  ipc.recentTouch.mockResolvedValue({ entries: [] });
  ipc.placeGet.mockResolvedValue(null);
  ipc.placePut.mockResolvedValue(undefined);
  ipc.on.mockImplementation(async (name: string, handler: (payload: unknown) => void) => {
    handlers[name] = handler;
    return () => {
      delete handlers[name];
    };
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const mount = () => render(<SlideViewer tabId="t1" path={FILE} active />);
const canvases = (container: HTMLElement) => [
  ...container.querySelectorAll<HTMLCanvasElement>(".kern-slide-layer canvas"),
];
const scales = (container: HTMLElement) => canvases(container).map((c) => Number(c.dataset.scale));
const settled = () => act(async () => undefined);

test("a_deck_opens_on_its_first_slide_and_draws_its_layers", async () => {
  const { container, unmount } = mount();
  await waitFor(() => expect(canvases(container)).toHaveLength(1));
  expect(ipc.slidesOpen).toHaveBeenCalledWith(FILE, undefined, "dd/MM/yyyy", undefined);
  expect(ipc.slidesSlide).toHaveBeenCalledWith(7, 256);
  // Fitted to the view with a margin of 16 pixels: the width, (1000 - 32) / (960 x 4/3), is
  // the tighter of the two.
  const factor = (1000 - 32) / 1280;
  expect(useSlidesView.getState().byTab.t1).toMatchObject({ slide: 0, slides: 3 });
  expect(useSlidesView.getState().byTab.t1!.zoom).toBeCloseTo(factor, 6);
  expect(ipc.slidesRender).toHaveBeenCalledWith(
    7,
    256,
    2,
    1,
    expect.closeTo((factor * 4) / 3, 2),
    null,
    expect.any(Number)
  );
  await waitFor(() => expect(ipc.recentTouch).toHaveBeenCalledWith(FILE));
  unmount();
  expect(ipc.slidesClose).toHaveBeenCalledWith(7);
});

test("only_layers_near_the_view_are_asked_for", async () => {
  view = { width: 400, height: 300 };
  ipc.placeGet.mockResolvedValue({ slides: { slide: 256, zoom: 5 } });
  ipc.slidesSlide.mockResolvedValue(
    content([
      layer({ id: 2, rect: [0, 0, 40, 30], bounds: [0, 0, 40, 30] }),
      layer({ id: 3, rect: [600, 400, 40, 30], bounds: [600, 400, 40, 30] }),
    ])
  );
  const { container, unmount } = mount();
  await waitFor(() => expect(canvases(container)).toHaveLength(1));
  await settled();
  expect(ipc.slidesRender.mock.calls.map((c) => c[2])).toEqual([2]);
  unmount();
});

test("zoom_shows_the_old_picture_until_the_new_one", async () => {
  const { container, unmount } = mount();
  await waitFor(() => expect(canvases(container)).toHaveLength(1));
  const before = scales(container)[0]!;
  let answer: (p: SlidePicture) => void = () => undefined;
  ipc.slidesRender.mockImplementation(
    () => new Promise<SlidePicture>((resolve) => (answer = resolve))
  );
  act(() => slidesController("t1")!.zoomIn());
  await waitFor(() => expect(ipc.slidesRender).toHaveBeenCalledTimes(2));
  // The picture of the old scale is still there, stretched.
  expect(scales(container)).toEqual([before]);
  await act(async () => answer(picture({ width: 4, height: 2, pixels: new Uint8Array(32) })));
  expect(scales(container)).toHaveLength(1);
  expect(scales(container)[0]).toBeGreaterThan(before);
  unmount();
});

test("an_outdated_picture_is_never_shown", async () => {
  const answers: ((p: SlidePicture) => void)[] = [];
  ipc.slidesRender.mockImplementation(
    () => new Promise<SlidePicture>((resolve) => answers.push(resolve))
  );
  const { container, unmount } = mount();
  await waitFor(() => expect(ipc.slidesRender).toHaveBeenCalledTimes(1));
  // The deck's slides are drawn anew while the picture is on its way.
  ipc.slidesSlide.mockResolvedValue(content([layer({ revision: 2 })]));
  ipc.slidesRender.mockImplementationOnce(async () => {
    throw wireError("Outdated", "the layer was asked for at revision 1 and the deck is at 2");
  });
  act(() => slidesController("t1")!.zoomIn());
  await act(async () => answers[0]!(picture()));
  await waitFor(() => expect(ipc.slidesSlide).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(answers).toHaveLength(2));
  expect(canvases(container).map((c) => c.dataset.revision)).not.toContain("1");
  await act(async () => answers[1]!(picture()));
  expect(canvases(container).map((c) => c.dataset.revision)).toEqual(["2"]);
  unmount();
});

test("places_return_to_the_slide", async () => {
  ipc.placeGet.mockResolvedValue({ slides: { slide: 257, zoom: null } });
  const { unmount } = mount();
  await waitFor(() => expect(ipc.slidesSlide).toHaveBeenCalledWith(7, 257));
  expect(ipc.slidesSlide).not.toHaveBeenCalledWith(7, 256);
  expect(useSlidesView.getState().byTab.t1).toMatchObject({ slide: 1 });
  act(() => slidesController("t1")!.step(1));
  await act(() => flushPlaces("t1"));
  expect(ipc.placePut).toHaveBeenLastCalledWith(FILE, { slides: { slide: 258, zoom: null } });
  unmount();
});

test("a_part_in_view_is_asked_before_the_whole_of_a_layer_that_sticks_out", async () => {
  view = { width: 400, height: 300 };
  ipc.placeGet.mockResolvedValue({ slides: { slide: 256, zoom: 1 } });
  ipc.slidesSlide.mockResolvedValue(
    content([layer({ rect: [0, 0, 960, 540], bounds: [0, 0, 960, 540] })])
  );
  const { unmount } = mount();
  await waitFor(() => expect(ipc.slidesRender).toHaveBeenCalledTimes(2));
  // 400 by 300 pixels at 4/3 a point from the slide's corner, less the margin of 16 pixels.
  const part = ipc.slidesRender.mock.calls[0]![5] as number[];
  expect(part.map((n) => Math.round(n))).toEqual([0, 0, 288, 213]);
  expect(ipc.slidesRender.mock.calls[1]![5]).toBeNull();
  unmount();
});

test("the_keys_on_the_slide_step_through_the_deck", async () => {
  const { unmount } = mount();
  const slide = await screen.findByTestId("slide-scroll");
  fireEvent.keyDown(slide, { key: "PageDown" });
  await waitFor(() => expect(useSlidesView.getState().byTab.t1!.slide).toBe(1));
  fireEvent.keyDown(screen.getByTestId("slide-scroll"), { key: "End" });
  await waitFor(() => expect(useSlidesView.getState().byTab.t1!.slide).toBe(2));
  fireEvent.keyDown(screen.getByTestId("slide-scroll"), { key: "PageDown" });
  fireEvent.keyDown(screen.getByTestId("slide-scroll"), { key: "ArrowUp" });
  await waitFor(() => expect(useSlidesView.getState().byTab.t1!.slide).toBe(1));
  unmount();
});

test("go_to_slide_takes_a_number_and_the_list_shows_the_slides", async () => {
  const { unmount } = mount();
  await screen.findByTestId("slide-strip");
  expect(screen.getByRole("button", { name: "Slide 3 (hidden)" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Slide 2: Plan" }));
  await waitFor(() => expect(ipc.slidesSlide).toHaveBeenCalledWith(7, 257));
  act(() => slidesController("t1")!.askGoToSlide());
  const box = screen.getByRole("textbox", { name: "Slide (1 to 3)" });
  fireEvent.change(box, { target: { value: "3" } });
  fireEvent.keyDown(box, { key: "Enter" });
  await waitFor(() => expect(ipc.slidesSlide).toHaveBeenCalledWith(7, 258));
  unmount();
});

test("the_speaker_notes_are_under_the_slide_and_can_be_hidden", async () => {
  ipc.slidesSlide.mockResolvedValue(content([layer()], { notes: "Say hello." }));
  const { unmount } = mount();
  expect(await screen.findByText("Say hello.")).toBeInTheDocument();
  act(() => slidesController("t1")!.toggleNotes());
  expect(screen.queryByTestId("slide-notes")).toBeNull();
  unmount();
});

test("find_goes_to_the_slide_of_a_match_and_outlines_its_layer", async () => {
  ipc.slidesSearch.mockResolvedValue({
    matches: [{ slide: 257, layer: 2, cell: null, text: "The plan" }],
  });
  const { unmount } = mount();
  await screen.findByTestId("slide-scroll");
  act(() => slidesController("t1")!.openFind());
  fireEvent.change(screen.getByRole("searchbox", { name: "Find" }), {
    target: { value: "plan" },
  });
  await waitFor(() => expect(screen.getByTestId("slide-find-count")).toHaveTextContent("1 of 1"));
  expect(ipc.slidesSearch).toHaveBeenLastCalledWith(7, "plan", false, expect.any(Number));
  await waitFor(() => expect(useSlidesView.getState().byTab.t1!.slide).toBe(1));
  expect(await screen.findByTestId("slide-match")).toBeInTheDocument();
  unmount();
});

test("the_processor_is_said_with_why_and_the_graphics_card_can_be_tried_again", async () => {
  ipc.slidesOpen.mockResolvedValue(
    opened({ backend: { gpu: false, reason: "AfterCrash", detail: "" } })
  );
  ipc.slidesTryGpuAgain.mockResolvedValue({ backend: GPU });
  // Its pictures say the same: one that said otherwise would take the notice away.
  ipc.slidesRender.mockResolvedValue(
    picture({ backend: { gpu: false, reason: "AfterCrash", detail: "" } })
  );
  const { unmount } = mount();
  expect(await screen.findByTestId("slides-processor")).toHaveTextContent(
    "Kern stopped while drawing on the graphics card last time."
  );
  await settled();
  fireEvent.click(screen.getByRole("button", { name: "Try the graphics card again" }));
  await waitFor(() => expect(ipc.slidesTryGpuAgain).toHaveBeenCalled());
  unmount();
});

test("replaced_fonts_and_what_is_not_shown_are_named", async () => {
  const told = {
    replacedFonts: [{ family: "Calibri", by: "Carlito" }],
    problems: [{ slide: 257, what: "a chart is shown as its outline" }],
  };
  ipc.slidesOpen.mockResolvedValue(opened(told));
  // The engine tells what it knows of the whole deck with each slide.
  ipc.slidesSlide.mockResolvedValue(content([layer()], told));
  const { unmount } = mount();
  expect(await screen.findByTestId("slides-fonts")).toHaveTextContent("Calibri (as Carlito)");
  expect(screen.getByTestId("slides-problems")).toHaveTextContent(
    "Slide 2: a chart is shown as its outline"
  );
  unmount();
});

test("a_change_on_disk_offers_to_reload", async () => {
  const { unmount } = mount();
  await screen.findByTestId("slide-scroll");
  await waitFor(() => expect(ipc.watchDir).toHaveBeenCalled());
  ipc.entryOf.mockResolvedValue({ kind: "file", len: 11, modified_ms: 2000 });
  await emit(EVENT_DIR_CHANGED, { key: ipc.watchDir.mock.calls[0]![0] });
  ipc.slidesOpen.mockResolvedValue(opened({ handle: 8 }));
  fireEvent.click(await screen.findByRole("button", { name: "Reload" }));
  await waitFor(() => expect(ipc.slidesSlide).toHaveBeenCalledWith(8, 256));
  expect(ipc.slidesClose).toHaveBeenCalledWith(7);
  expect(screen.queryByTestId("slides-changed")).toBeNull();
  unmount();
});

test("an_unchanged_deck_has_nothing_to_save_and_loses_nothing_on_closing", async () => {
  const { unmount } = mount();
  await screen.findByTestId("slide-scroll");
  const doc = docController("t1")!;
  expect(doc.canSave()).toBe(false);
  expect(doc.canSaveAs()).toBe(true);
  expect(doc.closeRisk()).toBeNull();
  expect(doc.whySaveRefused()).toBeNull();
  unmount();
});

/** A layer id of the slide's own shape, and one of the layout's. */
const own = (shape: number) => 3 * 2 ** 32 + shape;
const ofLayout = (shape: number) => 2 ** 32 + shape;

test("a_screen_reader_hears_the_slide_in_reading_order", async () => {
  ipc.slidesSlide.mockResolvedValue(
    content([
      layer({ id: ofLayout(9), name: "Layout bar" }),
      layer({ id: own(2), name: "Title 1" }),
      layer({ id: own(3), name: "Picture 2", kind: "picture", alt: "A chart of sales" }),
      layer({ id: own(4), name: "Body" }),
    ])
  );
  ipc.slidesParagraphs.mockImplementation((_h: number, target: { shape: number }) =>
    Promise.resolve({
      paragraphs: target.shape === 2 ? ["Plan for May"] : ["First", "Second"],
      equations: [],
    })
  );
  mount();
  const stage = await screen.findByTestId("slide-stage");
  await waitFor(() => expect(stage).toHaveTextContent("Plan for May"));
  await waitFor(() => expect(stage).toHaveTextContent("Second"));
  const heard = [...stage.querySelectorAll('[role="group"], [role="img"]')].map((el) => [
    el.getAttribute("aria-label"),
    [...el.querySelectorAll("p")].map((p) => p.textContent),
  ]);
  expect(heard).toEqual([
    ["Title 1", ["Plan for May"]],
    ["A chart of sales", []],
    ["Body", ["First", "Second"]],
  ]);
  // The layout's decoration is not read out.
  expect(stage.querySelector(`[data-layer="${ofLayout(9)}"]`)).toHaveAttribute(
    "aria-hidden",
    "true"
  );
});

test("a_screen_reader_is_told_which_slide_is_shown", async () => {
  mount();
  const scroll = await screen.findByRole("document", { name: "Slide 1 of 3: Title" });
  const said = screen.getByTestId("slide-announced");
  expect(said).toHaveAttribute("aria-live", "polite");
  expect(said).toHaveTextContent("Slide 1 of 3: Title");
  await act(async () => {
    fireEvent.keyDown(scroll, { key: "PageDown" });
  });
  await waitFor(() => expect(said).toHaveTextContent("Slide 2 of 3: Plan"));
});
