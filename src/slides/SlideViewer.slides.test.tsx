// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  type Backend,
  type SlideContent,
  type SlideLayer,
  type SlidePicture,
  type SlidesOpened,
  type WireEntry,
  type WireError,
  type WirePath,
} from "../ipc";

const ipc = vi.hoisted(() => ({
  systemDateFormat: vi.fn(),
  slidesOpen: vi.fn(),
  slidesPictureFill: vi.fn(),
  pickPicture: vi.fn(),
  slidesClose: vi.fn(),
  slidesSections: vi.fn(),
  slidesSlide: vi.fn(),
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
  slidesSave: vi.fn(),
  slidesUndo: vi.fn(),
  docOpenElsewhere: vi.fn(),
  slidesEdit: vi.fn(),
  slidesLayouts: vi.fn(),
  slidesCopySlides: vi.fn(),
  slidesDesign: vi.fn(),
  slidesThemes: vi.fn(),
}));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));
vi.mock("./system-fonts", () => ({ ensureSlideFonts: () => Promise.resolve() }));

import { useOps } from "../ops/useOps";
import { useTabs } from "../store/tabs";
import { useProcessorNotice } from "./notice-text";
import { useSlideFind } from "./slide-find";
import { slidesController } from "./slides-controller";
import { useSlidesView } from "./slides-view";
import { SlideViewer } from "./SlideViewer";

const p = (v: string): WirePath => ({ k: "Utf8", v });
const UNCHANGED = {
  redrawn: [],
  layers: [],
  slides: null,
  caret: null,
  modified: false,
  undo: null,
  redo: null,
};
const ENTRY = { kind: "file", len: 10, modified_ms: 1000 } as WireEntry;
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
  ipc.slidesSections.mockResolvedValue([
    { name: "Start", slides: [256, 257] },
    { name: "End", slides: [258] },
  ]);
  ipc.slidesSlide.mockResolvedValue(content([layer()]));
  ipc.slidesRender.mockResolvedValue(picture());
  ipc.slidesThumbnail.mockResolvedValue(picture());
  ipc.slidesCancel.mockResolvedValue({ running: true });
  ipc.slidesSearch.mockResolvedValue({ matches: [] });
  ipc.docOpened.mockResolvedValue(undefined);
  ipc.docClosed.mockResolvedValue(undefined);
  ipc.watchDir.mockResolvedValue(undefined);
  ipc.unwatchDir.mockResolvedValue(undefined);
  ipc.recentTouch.mockResolvedValue({ entries: [] });
  ipc.placeGet.mockResolvedValue(null);
  ipc.placePut.mockResolvedValue(undefined);
  ipc.docOpenElsewhere.mockResolvedValue({ state: "free" });
  ipc.slidesEdit.mockResolvedValue({ ...UNCHANGED, modified: true });
  ipc.slidesCopySlides.mockResolvedValue({});
  ipc.slidesLayouts.mockResolvedValue({
    layouts: [
      { id: "l1", name: "Title Slide", kind: "title" },
      { id: "l2", name: "Title and Content", kind: "obj" },
    ],
  });
  ipc.slidesSave.mockResolvedValue({ saved: true, asks: [], modified: false });
  ipc.slidesUndo.mockResolvedValue({
    redrawn: [],
    layers: [],
    slides: null,
    caret: null,
    modified: true,
    undo: null,
    redo: null,
  });
  // The deck's own file is there as it was opened; nothing is at any other path.
  ipc.entryOf.mockImplementation(async (path: WirePath) => {
    if (path.v !== FILE.v) throw wireError("NotFound");
    return ENTRY;
  });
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

const settled = () => act(async () => undefined);

const ready = async () => {
  render(<SlideViewer tabId="t1" path={FILE} active />);
  await waitFor(() => expect(ipc.slidesSlide).toHaveBeenCalled());
  await settled();
};
const thumb = (n: number) =>
  screen.getByRole("button", { name: new RegExp(`^Slide ${n}(:| \\(|$)`) });
const key = (n: number, init: KeyboardEventInit) =>
  act(async () => void fireEvent.keyDown(thumb(n), init));
const sent = () => ipc.slidesEdit.mock.calls.map((c) => c[1]);
const op = (o: object) => [{ type: "slides", op: o }];

test("delete_in_the_list_takes_the_slide_in_view_away", async () => {
  await ready();
  await key(1, { key: "Delete" });
  expect(sent()).toEqual([op({ type: "delete", slides: [256] })]);
});

test("ctrl_with_an_arrow_moves_the_slide", async () => {
  await ready();
  await key(1, { key: "ArrowDown", code: "ArrowDown", ctrlKey: true });
  expect(sent()).toEqual([op({ type: "move", slides: [256], to: 1 })]);
});

test("shift_click_chooses_a_run_of_slides_and_hide_acts_on_all", async () => {
  await ready();
  await act(async () => void fireEvent.click(thumb(2), { shiftKey: true }));
  await act(async () => slidesController("t1")!.slide("hide"));
  expect(sent()).toEqual([op({ type: "hide", slides: [256, 257], hidden: true })]);
});

test("a_new_slide_takes_the_layout_picked_and_follows_the_one_in_view", async () => {
  await ready();
  await act(async () => slidesController("t1")!.slide("new"));
  await act(
    async () =>
      void fireEvent.click(await screen.findByRole("button", { name: "Title and Content" }))
  );
  expect(sent()).toEqual([op({ type: "add", at: 1, layout: "l2" })]);
});

test("sections_stand_over_their_first_slide_and_can_be_named_and_removed", async () => {
  await ready();
  expect(screen.getByText("End")).toBeTruthy();
  await act(async () => slidesController("t1")!.slide("removeSection"));
  expect(sent()).toEqual([op({ type: "setSection", at: 256, name: null })]);
  await act(async () => slidesController("t1")!.slide("section"));
  fireEvent.change(screen.getByLabelText("Name of the section"), { target: { value: "New" } });
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "OK" })));
  expect(sent()[1]).toEqual(op({ type: "setSection", at: 256, name: "New" }));
});

test("copied_slides_paste_after_the_one_in_view", async () => {
  await ready();
  expect(slidesController("t1")!.canSlide("paste")).toBe(false);
  await key(2, { key: "c", code: "KeyC", ctrlKey: true });
  expect(ipc.slidesCopySlides).toHaveBeenCalledWith(7, [256]);
  await act(async () => slidesController("t1")!.slide("paste"));
  expect(sent()).toEqual([[{ type: "pasteSlides", at: 1, look: "target" }]]);
});

test("a_read_only_deck_changes_no_slides_and_can_still_copy_them", async () => {
  ipc.slidesOpen.mockResolvedValue(opened({ readOnly: true }));
  await ready();
  await key(1, { key: "Delete" });
  expect(sent()).toEqual([]);
  expect(slidesController("t1")!.canSlide("copy")).toBe(true);
});

test("ctrl_shift_d_in_the_list_duplicates_the_slide", async () => {
  await ready();
  await key(1, { key: "d", code: "KeyD", ctrlKey: true });
  expect(sent()).toEqual([]);
  await key(1, { key: "D", code: "KeyD", ctrlKey: true, shiftKey: true });
  expect(sent()).toEqual([op({ type: "duplicate", slides: [256] })]);
});

const press = (name: string) =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

test("the_slide_size_is_changed_and_the_objects_scaled_to_it", async () => {
  await ready();
  await act(async () => slidesController("t1")!.slide("size"));
  change("Slide shape", "standard");
  await press("OK");
  expect(sent()).toEqual([op({ type: "setSize", width: 720, height: 540, scale: true })]);
});

test("a_slide_size_the_file_cannot_hold_is_not_applied", async () => {
  await ready();
  await act(async () => slidesController("t1")!.slide("size"));
  change("Width (pt)", "71");
  expect(screen.getByRole("button", { name: "OK" }).hasAttribute("disabled")).toBe(true);
  change("Width (pt)", "4032");
  await act(async () => void fireEvent.click(screen.getByLabelText("Scale the objects to fit")));
  await press("OK");
  expect(sent()).toEqual([op({ type: "setSize", width: 4032, height: 540, scale: false })]);
});

test("a_background_colour_goes_on_the_chosen_slides", async () => {
  await ready();
  await act(async () => slidesController("t1")!.slide("background"));
  change("Colour", "#ff0000");
  change("Transparency (%)", "25");
  await press("Apply");
  const fill = { solid: { colour: { rgb: "FF0000" }, transparency: 0.25 } };
  expect(sent()).toEqual([op({ type: "setBackground", slides: [256], fill })]);
});

test("the_layouts_background_can_be_given_back_to_every_slide", async () => {
  await ready();
  await act(async () => slidesController("t1")!.slide("background"));
  change("Fill", "layout");
  await press("Apply to all slides");
  expect(sent()).toEqual([op({ type: "setBackground", slides: [256, 257, 258], fill: null })]);
});

test("a_picture_fills_the_background_of_the_chosen_slides", async () => {
  ipc.pickPicture.mockResolvedValue({ path: p("/home/a/sky.png"), width: 4, height: 4 });
  ipc.slidesPictureFill.mockResolvedValue({ changed: [256], undo: "setBackground" });
  await ready();
  await act(async () => slidesController("t1")!.slide("background"));
  change("Fill", "picture");
  await act(async () => void fireEvent.click(screen.getByLabelText("Tile the picture")));
  await press("Apply");
  await waitFor(() =>
    expect(ipc.slidesPictureFill).toHaveBeenCalledWith(
      expect.anything(),
      256,
      [],
      p("/home/a/sky.png"),
      true
    )
  );
});

test("a_read_only_deck_offers_no_size_or_background", async () => {
  ipc.slidesOpen.mockResolvedValue(opened({ readOnly: true }));
  await ready();
  expect(slidesController("t1")!.canSlide("size")).toBe(false);
  expect(slidesController("t1")!.canSlide("background")).toBe(false);
});

const MASTER = 2 ** 31;
const DESIGN = {
  masters: [
    {
      page: MASTER,
      name: "Office",
      colours: { dk1: "000000", lt1: "FFFFFF" },
      heading: "Carlito",
      body: "Carlito",
      layouts: [{ page: MASTER + 1, layout: "l1", name: "Title Slide", kind: "title", slides: 1 }],
    },
  ],
};

test("escape or back leaves master view without loss", async () => {
  ipc.slidesDesign.mockResolvedValue(DESIGN);
  ipc.slidesThemes.mockResolvedValue({ themes: [] });
  await ready();
  await act(async () => slidesController("t1")!.step(1));
  await settled();
  await act(async () => slidesController("t1")!.openRich("master"));
  await waitFor(() => expect(ipc.slidesSlide).toHaveBeenCalledWith(7, MASTER));
  // A change made there is in the deck, and leaving takes nothing back.
  const name = await screen.findByLabelText("Name of this master or layout");
  fireEvent.change(name, { target: { value: "Mine" } });
  await act(async () => void fireEvent.submit(name.closest("form")!));
  await settled();
  await act(async () => void fireEvent.keyDown(document.body, { key: "Escape" }));
  await settled();
  expect(screen.queryByLabelText("Name of this master or layout")).toBeNull();
  expect(thumb(2).getAttribute("aria-current")).toBeTruthy();
  expect(sent()).toEqual([
    [{ type: "design", op: { type: "rename", page: MASTER, name: "Mine" } }],
  ]);
  expect(ipc.slidesUndo).not.toHaveBeenCalled();
});
