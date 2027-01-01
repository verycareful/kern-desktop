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
  slidesOpen: vi.fn(),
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
  systemDateFormat: vi.fn(),
}));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));
vi.mock("./system-fonts", () => ({ ensureSlideFonts: () => Promise.resolve() }));

import { docController } from "../editor/doc-controller";
import { useOps } from "../ops/useOps";
import { useTabs } from "../store/tabs";
import { useProcessorNotice } from "./notice-text";
import { useSlideFind } from "./slide-find";
import { slidesController } from "./slides-controller";
import { useSlidesView } from "./slides-view";
import { SlideViewer } from "./SlideViewer";

const p = (v: string): WirePath => ({ k: "Utf8", v });
const OTHER = p("/home/a/copy.pptx");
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
  ipc.slidesOpen.mockResolvedValue(opened());
  ipc.slidesClose.mockResolvedValue({ closed: true });
  ipc.slidesSections.mockResolvedValue([]);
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
  ipc.systemDateFormat.mockResolvedValue("dd/MM/yyyy");
  ipc.slidesEdit.mockResolvedValue({
    redrawn: [],
    layers: [],
    slides: null,
    caret: null,
    modified: true,
    undo: "notes",
    redo: null,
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
const controller = () => docController("t1")!;
const askSaveAs = async (path: string) => {
  await act(async () => controller().askSaveAs());
  const input = await screen.findByLabelText("Path of the new file");
  fireEvent.change(input, { target: { value: path } });
  await act(async () => void fireEvent.keyDown(input, { key: "Enter" }));
};
const click = (name: string) =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name })));
/** Makes the deck hold a change, as an undo the engine answers does. */
const change = () => act(async () => slidesController("t1")!.text()!.undo());
const tabPath = () => (useTabs.getState().tabs[0] as { path: WirePath }).path;

test("save_as_writes_the_new_file_and_the_tab_follows_it", async () => {
  await ready();
  await askSaveAs(OTHER.v);
  expect(ipc.slidesSave).toHaveBeenCalledWith(7, [], { path: OTHER, replace: false });
  expect(tabPath()).toEqual(OTHER);
  expect(screen.queryByTestId("save-as-dialog")).toBeNull();
  // The same deck under a new name: it is not opened again.
  expect(ipc.slidesOpen).toHaveBeenCalledTimes(1);
});

test("save_as_replaces_a_file_only_after_being_told_to", async () => {
  ipc.entryOf.mockResolvedValue(ENTRY);
  await ready();
  await askSaveAs(OTHER.v);
  expect(screen.getByTestId("replace-prompt")).toBeTruthy();
  expect(ipc.slidesSave).not.toHaveBeenCalled();
  await click("Replace");
  expect(ipc.slidesSave).toHaveBeenCalledWith(7, [], { path: OTHER, replace: true });
});

test("save_as_never_writes_a_file_open_elsewhere", async () => {
  ipc.docOpenElsewhere.mockResolvedValue({
    state: "elsewhere",
    location: { window: "w2", tab: "t9" },
  });
  await ready();
  await askSaveAs(OTHER.v);
  expect(ipc.slidesSave).not.toHaveBeenCalled();
  expect(tabPath()).toEqual(FILE);
});

test("save_as_takes_only_the_names_of_decks", async () => {
  await ready();
  await askSaveAs("/home/a/talk.odp");
  expect(screen.getByRole("alert").textContent).toContain(".pptx");
  expect(ipc.slidesSave).not.toHaveBeenCalled();
});

test("a_file_changed_outside_is_written_over_only_on_overwrite", async () => {
  await ready();
  ipc.entryOf.mockResolvedValue({ ...ENTRY, len: 99 });
  ipc.slidesSave.mockRejectedValueOnce(wireError("Package", "changed on disk"));
  await act(async () => controller().save());
  expect(screen.getByTestId("external-prompt")).toBeTruthy();
  expect(ipc.slidesSave).toHaveBeenCalledTimes(1);
  await click("Overwrite");
  expect(ipc.slidesSave).toHaveBeenLastCalledWith(7, [], { path: FILE, replace: true });
});

test("a_deleted_file_is_created_again_only_when_agreed", async () => {
  await ready();
  ipc.entryOf.mockRejectedValue(wireError("NotFound"));
  ipc.slidesSave.mockRejectedValueOnce(wireError("Package", "changed on disk"));
  await act(async () => controller().save());
  expect(screen.getByTestId("recreate-prompt")).toBeTruthy();
  await click("Create the file again");
  expect(ipc.slidesSave).toHaveBeenLastCalledWith(7, [], { path: FILE, replace: false });
});

test("a_save_that_loses_something_waits_for_a_yes", async () => {
  ipc.slidesSave.mockResolvedValueOnce({
    saved: false,
    asks: ["removesSignature"],
    modified: true,
  });
  await ready();
  await act(async () => controller().save());
  expect(screen.getByTestId("save-questions")).toBeTruthy();
  await click("Save");
  expect(ipc.slidesSave).toHaveBeenLastCalledWith(7, ["removesSignature"]);
});

test("save_as_that_drops_macros_waits_for_a_yes_and_then_writes_that_file", async () => {
  ipc.slidesSave.mockResolvedValueOnce({ saved: false, asks: ["dropsMacros"], modified: false });
  await ready();
  await askSaveAs(OTHER.v);
  expect(tabPath()).toEqual(FILE);
  await click("Save");
  await settled();
  expect(ipc.slidesSave).toHaveBeenLastCalledWith(7, ["dropsMacros"], {
    path: OTHER,
    replace: false,
  });
  expect(tabPath()).toEqual(OTHER);
});

test("reload_asks_before_dropping_changes", async () => {
  await ready();
  await change();
  await act(async () => slidesController("t1")!.reload());
  expect(screen.getByTestId("reload-prompt")).toBeTruthy();
  expect(ipc.slidesOpen).toHaveBeenCalledTimes(1);
  await click("Discard my changes and reload");
  expect(ipc.slidesOpen).toHaveBeenCalledTimes(2);
});

test("a_deck_open_elsewhere_is_not_saved_from_here", async () => {
  ipc.docOpened.mockRejectedValue(wireError("AlreadyOpen"));
  await ready();
  expect(screen.getByTestId("slides-held")).toBeTruthy();
  await act(async () => controller().save());
  expect(ipc.slidesSave).not.toHaveBeenCalled();
  expect(controller().canSave()).toBe(false);
  expect(controller().canSaveAs()).toBe(true);
});

const notes = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Speaker notes" });
const typeNotes = (value: string) =>
  act(async () => void fireEvent.change(notes(), { target: { value } }));
const edits = () => ipc.slidesEdit.mock.calls.map((c) => c[1]).filter((e) => e.length > 0);
const setNotes = (text: string) => [{ type: "slides", op: { type: "setNotes", slide: 256, text } }];

test("the_notes_are_sent_when_the_box_is_left", async () => {
  await ready();
  await typeNotes("Say hello\nthen wait");
  expect(edits()).toEqual([]);
  await act(async () => void fireEvent.blur(notes()));
  expect(edits()).toEqual([setNotes("Say hello\nthen wait")]);
});

test("the_notes_are_sent_when_typing_rests", async () => {
  await ready();
  await typeNotes("Rest");
  await waitFor(() => expect(edits()).toEqual([setNotes("Rest")]), { timeout: 3000 });
});

test("notes_typed_and_not_yet_sent_are_unsaved_and_are_saved_first", async () => {
  await ready();
  await typeNotes("Last words");
  expect(controller().closeRisk()?.dirty).toBe(true);
  await act(async () => controller().save());
  await waitFor(() => expect(ipc.slidesSave).toHaveBeenCalled());
  expect(edits()).toEqual([setNotes("Last words")]);
  expect(Math.max(...ipc.slidesEdit.mock.invocationCallOrder)).toBeLessThan(
    ipc.slidesSave.mock.invocationCallOrder[0]!
  );
});

test("breaks_and_control_characters_pasted_into_the_notes_are_kept_as_xml_can", async () => {
  await ready();
  await typeNotes("a\u000bb\u0001c\td");
  await act(async () => void fireEvent.blur(notes()));
  expect(edits()).toEqual([setNotes("a\nbc\td")]);
});

test("the_notes_of_a_read_only_deck_are_not_typed", async () => {
  ipc.slidesOpen.mockResolvedValue(opened({ readOnly: true }));
  ipc.slidesSlide.mockResolvedValue(content([layer()], { notes: "Kept" }));
  await ready();
  await waitFor(() => expect(notes().value).toBe("Kept"));
  expect(notes().readOnly).toBe(true);
});

test("a_deck_is_opened_with_the_systems_date_pattern_for_its_charts", async () => {
  await ready();
  expect(ipc.slidesOpen).toHaveBeenCalledWith(FILE, undefined, "dd/MM/yyyy", undefined);
});
