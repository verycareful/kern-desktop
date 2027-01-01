// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type {
  SlideContent,
  SlideControl,
  SlideLayer,
  SlidesChanged,
  TextRange,
  WirePath,
} from "../ipc";

const ipc = vi.hoisted(() => ({
  systemDateFormat: vi.fn(),
  slidesOpen: vi.fn(),
  slidesClose: vi.fn(),
  slidesSections: vi.fn(),
  slidesSlide: vi.fn(),
  slidesRender: vi.fn(),
  slidesThumbnail: vi.fn(),
  slidesSearch: vi.fn(),
  slidesCancel: vi.fn(),
  slidesEdit: vi.fn(),
  slidesCopy: vi.fn(),
  slidesGuides: vi.fn(),
  slidesInsertPicture: vi.fn(),
  pickPicture: vi.fn(),
  pickModel: vi.fn(),
  pickMedia: vi.fn(),
  slidesInsertMedia: vi.fn(),
  slidesPictureBullet: vi.fn(),
  slidesInsertModel: vi.fn(),
  slidesModelInfo: vi.fn(),
  slidesModelPicture: vi.fn(),
  pastePictureStage: vi.fn(),
  pastePictureDiscard: vi.fn(),
  slidesUndo: vi.fn(),
  slidesRedo: vi.fn(),
  slidesCompose: vi.fn(),
  slidesCommit: vi.fn(),
  slidesParagraphs: vi.fn(),
  slidesCaret: vi.fn(),
  slidesHit: vi.fn(),
  slidesHitLayer: vi.fn(),
  slidesSelection: vi.fn(),
  slidesMoveCaret: vi.fn(),
  slidesSelectionStyle: vi.fn(),
  slidesObjects: vi.fn(),
  slidesObjectDetails: vi.fn(),
  slidesSave: vi.fn(),
  slidesFind: vi.fn(),
  docOpened: vi.fn(),
  docClosed: vi.fn(),
  on: vi.fn(),
  entryOf: vi.fn(),
  watchDir: vi.fn(),
  unwatchDir: vi.fn(),
  recentTouch: vi.fn(),
  placeGet: vi.fn(),
  placePut: vi.fn(),
  slidesSpelling: vi.fn(),
  spellSuggest: vi.fn(),
}));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));
vi.mock("./system-fonts", () => ({ ensureSlideFonts: () => Promise.resolve() }));

import { docController } from "../editor/doc-controller";
import { currentContext, getAction, isEnabled, runAction } from "../keys/actions";
import { useViewSettings } from "../files/view-settings";
import { useShortcuts } from "../keys/useShortcuts";
import { useOps } from "../ops/useOps";
import { useTabs } from "../store/tabs";
import { useSlidesView } from "./slides-view";
import { SlideViewer } from "./SlideViewer";

const p = (v: string): WirePath => ({ k: "Utf8", v });
const FILE = p("/home/a/talk.pptx");
/** The layer of shape `shape` among the slide's own objects. */
const own = (shape: number) => 3 * 2 ** 32 + shape;
const BOX = own(2);

const layer = (over: Partial<SlideLayer> = {}): SlideLayer => ({
  id: BOX,
  revision: 1,
  rect: [0, 0, 200, 100],
  bounds: [0, 0, 200, 100],
  rotation: 0,
  flip: [false, false],
  kind: "shape",
  name: "Box",
  alt: "",
  ...over,
});

const content = (layers: SlideLayer[] = [layer()]): SlideContent => ({
  background: null,
  layers,
  notes: "",
  replacedFonts: [],
  problems: [],
});

const TARGET = { slide: 256, shape: 2, cell: null };
/** The text the engine is made to hold. */
let text: string[];

const answer = (over: Partial<SlidesChanged> = {}): SlidesChanged => ({
  redrawn: [],
  layers: [{ slide: 256, layer: BOX, revision: 2 }],
  slides: null,
  caret: null,
  modified: true,
  undo: "typing",
  redo: null,
  ...over,
});

const caretAt = (offset: number, paragraph = 0) => ({
  target: TARGET,
  paragraph,
  offset,
});

/** Types over a range of one paragraph, as the engine does. */
const typeInto = (range: TextRange, typed: string): number => {
  const was = text[range.from.paragraph]!;
  text[range.from.paragraph] = was.slice(0, range.from.offset) + typed + was.slice(range.to.offset);
  return range.from.offset + typed.length;
};

beforeEach(() => {
  vi.clearAllMocks();
  text = ["Hello world"];
  useOps.setState({ notice: null });
  useSlidesView.setState({ byTab: {} });
  useTabs.setState({
    tabs: [{ id: "t1", kind: "doc", path: FILE, dirty: false, format: "slides" }],
    activeId: "t1",
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(1000);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(700);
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
  ipc.slidesOpen.mockResolvedValue({
    handle: 7,
    slides: [{ id: 256, name: "Title", hidden: false }],
    width: 960,
    height: 540,
    readOnly: false,
    replacedFonts: [],
    problems: [],
    backend: { gpu: true, api: "vulkan", chip: "A chip" },
  });
  ipc.slidesClose.mockResolvedValue({ closed: true });
  ipc.slidesSections.mockResolvedValue([]);
  ipc.slidesSlide.mockResolvedValue(content());
  ipc.slidesRender.mockResolvedValue({
    width: 2,
    height: 1,
    left: 0,
    top: 0,
    backend: { gpu: true, api: "vulkan", chip: "A chip" },
    pixels: new Uint8Array(8),
  });
  ipc.slidesThumbnail.mockReturnValue(new Promise(() => undefined));
  ipc.slidesCancel.mockResolvedValue({ running: true });
  ipc.slidesGuides.mockResolvedValue({ guides: [] });
  ipc.slidesParagraphs.mockImplementation(async () => ({ paragraphs: [...text] }));
  ipc.slidesHitLayer.mockResolvedValue({
    target: TARGET,
    at: { paragraph: 0, offset: 5 },
    upstream: false,
  });
  ipc.slidesCaret.mockResolvedValue({ top: [10, 10], bottom: [10, 24], column: 10 });
  ipc.slidesSelection.mockResolvedValue({
    quads: [
      [
        [10, 10],
        [40, 10],
        [40, 24],
        [10, 24],
      ],
    ],
  });
  ipc.slidesSelectionStyle.mockResolvedValue({
    bold: "off",
    italic: "off",
    underline: "off",
    strike: "off",
    size: 18,
    typeface: "Carlito",
    align: "left",
    level: 0,
    bullet: "off",
    numbered: "off",
  });
  ipc.slidesEdit.mockImplementation(async (_h: number, edits: { type: string }[]) => {
    const edit = edits[0] as { type: string; range?: TextRange; text?: string };
    if (edit.type === "insertText" || edit.type === "deleteText") {
      const offset = typeInto(edit.range!, edit.text ?? "");
      return answer({ caret: caretAt(offset) });
    }
    return answer();
  });
  ipc.slidesUndo.mockResolvedValue(answer({ modified: false, undo: null, redo: "typing" }));
  ipc.slidesCommit.mockResolvedValue({});
  ipc.slidesSave.mockResolvedValue({ saved: true, asks: [], modified: false });
  ipc.docOpened.mockResolvedValue(undefined);
  ipc.docClosed.mockResolvedValue(undefined);
  ipc.entryOf.mockResolvedValue({ kind: "file", len: 10, modified_ms: 1000 });
  ipc.watchDir.mockResolvedValue(undefined);
  ipc.unwatchDir.mockResolvedValue(undefined);
  ipc.recentTouch.mockResolvedValue({ entries: [] });
  ipc.placeGet.mockResolvedValue(null);
  ipc.placePut.mockResolvedValue(undefined);
  ipc.on.mockResolvedValue(() => undefined);
  useViewSettings.setState({ loaded: false, spelling: true, spellingLanguage: "en-US" });
  ipc.slidesSpelling.mockResolvedValue({ marks: [], missing: [] });
  ipc.spellSuggest.mockResolvedValue(["Hallo"]);
  ipc.slidesObjects.mockResolvedValue({ objects: [] });
  ipc.slidesObjectDetails.mockResolvedValue({ shape: -1, adjustments: [], handles: [] });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function Window() {
  useShortcuts();
  return <SlideViewer tabId="t1" path={FILE} active />;
}

/** Opens the deck and clicks into the text of its box. */
async function intoText(press: { detail?: number } = {}) {
  const view = render(<Window />);
  await waitFor(() => expect(view.container.querySelector("canvas")).not.toBeNull());
  fireEvent.mouseDown(screen.getByTestId("slide-scroll"), {
    clientX: 50,
    clientY: 40,
    detail: press.detail ?? 1,
  });
  fireEvent.mouseUp(window);
  await screen.findByTestId("slide-picked");
  return { ...view, input: screen.getByTestId<HTMLTextAreaElement>("slide-input") };
}

const enter = (input: HTMLTextAreaElement, value: string, inputType = "insertText") => {
  input.value = value;
  fireEvent.input(input, { inputType });
};

const settled = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

test("a_click_puts_the_caret_in_the_text_and_takes_the_keys", async () => {
  const { input, unmount } = await intoText();
  expect(ipc.slidesHitLayer).toHaveBeenCalledWith(
    7,
    256,
    BOX,
    expect.closeTo(49.6, 0),
    expect.closeTo(39.7, 0)
  );
  expect(await screen.findByTestId("slide-caret")).toBeInTheDocument();
  expect(input).toHaveFocus();
  unmount();
});

test("composition_shows_in_place_and_commits_once", async () => {
  ipc.slidesCompose.mockImplementation(async (_h: number, range: TextRange, typed: string) => {
    const offset = typeInto(range, typed);
    return {
      ...answer({ caret: caretAt(offset) }),
      composing: { target: TARGET, from: range.from, to: { paragraph: 0, offset } },
    };
  });
  const { input, unmount } = await intoText();
  fireEvent.compositionStart(input, { data: "" });
  for (const data of ["か", "かん"]) {
    fireEvent.compositionUpdate(input, { data });
    enter(input, data, "insertCompositionText");
    await settled();
  }
  fireEvent.compositionEnd(input, { data: "漢" });
  enter(input, "漢", "insertFromComposition");
  await waitFor(() => expect(ipc.slidesCommit).toHaveBeenCalledTimes(1));
  await settled();
  // Each composition replaces what the one before wrote, and nothing is typed a second time.
  expect(text).toEqual(["Hello漢 world"]);
  expect(ipc.slidesEdit).not.toHaveBeenCalled();
  expect(input.value).toBe("");
  unmount();
});

test("keys_typed_faster_than_answers_arrive_in_order", async () => {
  const held: (() => void)[] = [];
  const act_ = ipc.slidesEdit.getMockImplementation()!;
  ipc.slidesEdit.mockImplementation(async (...args: unknown[]) => {
    await new Promise<void>((resolve) => held.push(resolve));
    return (act_ as (...a: unknown[]) => Promise<SlidesChanged>)(...args);
  });
  const { input, unmount } = await intoText();
  enter(input, "a");
  await waitFor(() => expect(held).toHaveLength(1));
  // Typed while the first edit is still with the engine.
  enter(input, "b");
  enter(input, "c");
  fireEvent.keyDown(input, { key: "Backspace" });
  enter(input, "d");
  expect(ipc.slidesEdit).toHaveBeenCalledTimes(1);
  ipc.slidesMoveCaret.mockImplementation(
    async (_h: number, _t: unknown, at: { offset: number }) => ({
      at: { paragraph: 0, offset: at.offset - 1 },
      upstream: false,
    })
  );
  for (let i = 0; i < 4; i++) {
    await waitFor(() => expect(held.length).toBeGreaterThan(i));
    await act(async () => held[i]!());
  }
  await settled();
  expect(text).toEqual(["Helloabd world"]);
  unmount();
});

test("ctrl_z_reaches_the_deck_not_the_text_area", async () => {
  const { input, unmount } = await intoText();
  enter(input, "a");
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalled());
  await settled();
  const taken = !fireEvent.keyDown(input, { key: "z", code: "KeyZ", ctrlKey: true });
  // The key is claimed, so the area's own undo does not run.
  expect(taken).toBe(true);
  await waitFor(() => expect(ipc.slidesUndo).toHaveBeenCalledWith(7));
  unmount();
});

test("a_double_click_selects_the_word_and_copy_takes_it", async () => {
  ipc.slidesHitLayer.mockResolvedValue({
    target: TARGET,
    at: { paragraph: 0, offset: 8 },
    upstream: false,
  });
  const { input, unmount } = await intoText({ detail: 2 });
  await screen.findByTestId("slide-selection");
  const setData = vi.fn();
  fireEvent.copy(input, { clipboardData: { setData } });
  expect(setData).toHaveBeenCalledWith("text/plain", "world");
  unmount();
});

async function textSettings() {
  ipc.slidesHitLayer.mockResolvedValue({
    target: TARGET,
    at: { paragraph: 0, offset: 8 },
    upstream: false,
  });
  const found = await intoText({ detail: 2 });
  await screen.findByTestId("slide-selection");
  act(() => void runAction(getAction("slides.text.settings"), currentContext()));
  await screen.findByTestId("slide-text-settings");
  const set = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const apply = () => fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  return { ...found, set, apply };
}

test("spacing_direction_capitals_and_the_list_are_set_from_one_dialog", async () => {
  const { set, apply, unmount } = await textSettings();
  set("Line spacing (lines)", "1.5");
  set("Space after (pt)", "6");
  set("First line (pt)", "-18");
  set("Direction", "rtl");
  set("Character spacing (pt)", "1");
  set("Capitals", "small");
  set("List", "arabicParenR");
  set("Start numbering at", "3");
  apply();
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(3));
  expect(ipc.slidesEdit.mock.calls.flatMap((c) => c[1])).toMatchObject([
    {
      type: "setParagraphStyle",
      change: { rtl: true, indent: -18, line: { percent: 150 }, after: { points: 6 } },
    },
    { type: "setRunStyle", style: { spacing: 1, caps: "small" } },
    { type: "setList", list: { numbered: { scheme: "arabicParenR", start: 3 } } },
  ]);
  expect(screen.queryByTestId("slide-text-settings")).toBeNull();
  unmount();
});

test("an_untouched_text_dialog_changes_nothing", async () => {
  const { apply, unmount } = await textSettings();
  apply();
  await settled();
  expect(ipc.slidesEdit).not.toHaveBeenCalled();
  unmount();
});

test("escape_goes_out_from_the_text_to_the_object_and_tab_between_objects", async () => {
  ipc.slidesSlide.mockResolvedValue(
    content([layer(), layer({ id: own(3), rect: [300, 0, 50, 50] })])
  );
  const { input, unmount } = await intoText();
  const picked = () => screen.queryByTestId("slide-picked");
  expect(picked()).toHaveAttribute("data-mode", "text");
  fireEvent.keyDown(input, { key: "Escape" });
  await waitFor(() => expect(picked()).toHaveAttribute("data-mode", "object"));
  fireEvent.keyDown(input, { key: "Tab" });
  await waitFor(() => expect(picked()).toHaveAttribute("x", "300"));
  fireEvent.keyDown(input, { key: "Tab", shiftKey: true });
  await waitFor(() => expect(picked()).toHaveAttribute("x", "0"));
  fireEvent.keyDown(input, { key: "Escape" });
  await waitFor(() => expect(picked()).toBeNull());
  unmount();
});

test("typed_text_is_a_change_that_ctrl_s_saves", async () => {
  const { input, unmount } = await intoText();
  const doc = docController("t1")!;
  expect(doc.closeRisk()).toBeNull();
  enter(input, "a");
  // Still on its way to the engine, and already something a close would lose.
  expect(doc.closeRisk()).toMatchObject({ dirty: true });
  await waitFor(() => expect(useTabs.getState().tabs[0]).toMatchObject({ dirty: true }));
  expect(doc.whyNotMovable?.()).toContain("not saved");
  fireEvent.keyDown(input, { key: "s", code: "KeyS", ctrlKey: true });
  await waitFor(() => expect(ipc.slidesSave).toHaveBeenCalledWith(7, []));
  await waitFor(() => expect(doc.closeRisk()).toBeNull());
  expect(useTabs.getState().tabs[0]).toMatchObject({ dirty: false });
  unmount();
});

test("a_save_that_would_lose_something_asks_first", async () => {
  ipc.slidesSave.mockResolvedValueOnce({
    saved: false,
    asks: ["removesSignature"],
    modified: true,
  });
  const { input, unmount } = await intoText();
  enter(input, "a");
  await settled();
  await act(async () => expect(await docController("t1")!.saveForClose()).toBe(false));
  expect(screen.getByTestId("save-questions")).toHaveTextContent("signed");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(ipc.slidesSave).toHaveBeenLastCalledWith(7, ["removesSignature"]));
  unmount();
});

test("the_picture_before_a_change_made_here_stays_until_the_new_one", async () => {
  const { input, container, unmount } = await intoText();
  const revisions = () => [...container.querySelectorAll("canvas")].map((c) => c.dataset.revision);
  await waitFor(() => expect(revisions()).toContain("1"));
  ipc.slidesRender.mockReturnValue(new Promise(() => undefined));
  ipc.slidesSlide.mockResolvedValue(content([layer({ revision: 2 })]));
  enter(input, "a");
  await waitFor(() => expect(ipc.slidesSlide).toHaveBeenCalledTimes(2));
  await settled();
  expect(revisions()).toContain("1");
  unmount();
});

test("the_find_keys_work_from_the_text_of_a_slide", async () => {
  const { input, unmount } = await intoText();
  fireEvent.keyDown(input, { key: "f", code: "KeyF", ctrlKey: true });
  expect(await screen.findByTestId("slide-find")).toBeInTheDocument();
  unmount();
});

test("a_match_shown_by_replace_leaves_the_keyboard_in_the_replace_bar", async () => {
  ipc.slidesFind.mockResolvedValue({
    matches: [
      { target: TARGET, from: { paragraph: 0, offset: 6 }, to: { paragraph: 0, offset: 11 } },
    ],
  });
  const view = render(<Window />);
  await waitFor(() => expect(view.container.querySelector("canvas")).not.toBeNull());
  fireEvent.keyDown(screen.getByTestId("slide-scroll"), { key: "h", code: "KeyH", ctrlKey: true });
  const what = await screen.findByRole("searchbox", { name: "Find what" });
  fireEvent.change(what, { target: { value: "world" } });
  fireEvent.keyDown(what, { key: "Enter" });
  await screen.findByTestId("slide-selection");
  await settled();
  // A second Enter must find again, not type a new paragraph over the match.
  expect(what).toHaveFocus();
  view.unmount();
});

test("copy_takes_a_selection_made_with_the_keys", async () => {
  ipc.slidesMoveCaret.mockResolvedValue({ at: { paragraph: 0, offset: 11 }, upstream: false });
  const { input, unmount } = await intoText();
  await settled();
  fireEvent.keyDown(input, { key: "End", shiftKey: true });
  await screen.findByTestId("slide-selection");
  const setData = vi.fn();
  fireEvent.copy(input, { clipboardData: { setData } });
  expect(setData).toHaveBeenCalledWith("text/plain", " world");
  unmount();
});

test("an_undo_of_another_slides_change_shows_that_slide", async () => {
  ipc.slidesOpen.mockResolvedValue({
    handle: 7,
    slides: [
      { id: 256, name: "Title", hidden: false },
      { id: 257, name: "Plan", hidden: false },
    ],
    width: 960,
    height: 540,
    readOnly: false,
    replacedFonts: [],
    problems: [],
    backend: { gpu: true, api: "vulkan", chip: "A chip" },
  });
  ipc.slidesUndo.mockResolvedValue(
    answer({ layers: [{ slide: 257, layer: BOX, revision: 3 }], undo: null })
  );
  const { input, unmount } = await intoText();
  enter(input, "a");
  await settled();
  fireEvent.keyDown(input, { key: "z", code: "KeyZ", ctrlKey: true });
  await waitFor(() => expect(useSlidesView.getState().byTab.t1).toMatchObject({ slide: 1 }));
  unmount();
});

test("the_slide_list_draws_a_changed_slide_again", async () => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(private readonly seen: (entries: unknown[]) => void) {}
      observe(target: Element) {
        this.seen([{ target, isIntersecting: true }]);
      }
      disconnect() {}
    }
  );
  ipc.slidesThumbnail.mockResolvedValue({
    width: 2,
    height: 1,
    left: 0,
    top: 0,
    backend: { gpu: true, api: "vulkan", chip: "A chip" },
    pixels: new Uint8Array(8),
  });
  const { input, unmount } = await intoText();
  await waitFor(() => expect(ipc.slidesThumbnail).toHaveBeenCalledTimes(1));
  enter(input, "a");
  enter(input, "b");
  // Once the typing rests, and once for all of it.
  await waitFor(() => expect(ipc.slidesThumbnail).toHaveBeenCalledTimes(2), { timeout: 3000 });
  unmount();
});

test("a_drag_and_a_shift_click_select_from_the_caret", async () => {
  ipc.slidesHit.mockResolvedValue({ at: { paragraph: 0, offset: 9 }, upstream: false });
  const { input, unmount } = await intoText();
  const scroll = screen.getByTestId("slide-scroll");
  const copied = () => {
    const setData = vi.fn();
    fireEvent.copy(input, { clipboardData: { setData } });
    return setData.mock.calls[0]?.[1] as string | undefined;
  };
  fireEvent.mouseDown(scroll, { clientX: 50, clientY: 40, detail: 1 });
  fireEvent.mouseMove(window, { clientX: 80, clientY: 40 });
  fireEvent.mouseUp(window);
  await settled();
  expect(copied()).toBe(" wor");
  ipc.slidesHit.mockResolvedValue({ at: { paragraph: 0, offset: 0 }, upstream: false });
  fireEvent.mouseDown(scroll, { clientX: 20, clientY: 40, detail: 1, shiftKey: true });
  fireEvent.mouseUp(window);
  await settled();
  expect(copied()).toBe("Hello");
  unmount();
});

/** Picks the box itself, its text left alone. */
async function intoObject() {
  const found = await intoText();
  fireEvent.keyDown(found.input, { key: "Escape" });
  await waitFor(() =>
    expect(screen.getByTestId("slide-picked")).toHaveAttribute("data-mode", "object")
  );
  return found;
}

/** The object changes asked of the engine, in order. */
const ops = () => ipc.slidesEdit.mock.calls.map((call) => (call[1] as { op: unknown }[])[0]!.op);

test("arrows_move_a_picked_object_and_shift_sizes_it", async () => {
  const { input, unmount } = await intoObject();
  fireEvent.keyDown(input, { key: "ArrowRight" });
  fireEvent.keyDown(input, { key: "ArrowDown", ctrlKey: true });
  fireEvent.keyDown(input, { key: "ArrowRight", shiftKey: true });
  fireEvent.keyDown(input, { key: "ArrowUp", shiftKey: true, ctrlKey: true });
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(4));
  expect(ops()).toEqual([
    { type: "move", shapes: [2], by: [6, 0] },
    { type: "move", shapes: [2], by: [0, 1] },
    { type: "resize", shape: 2, to: [0, 0, 206, 100] },
    { type: "resize", shape: 2, to: [0, 0, 206, 99] },
  ]);
  expect(ipc.slidesEdit.mock.calls[0]![1]).toMatchObject([{ type: "object", slide: 256 }]);
  unmount();
});

test("delete_takes_a_picked_object_off_the_slide", async () => {
  const { input, unmount } = await intoObject();
  fireEvent.keyDown(input, { key: "Delete" });
  await waitFor(() => expect(screen.queryByTestId("slide-picked")).toBeNull());
  expect(ops()).toEqual([{ type: "delete", shapes: [2] }]);
  unmount();
});

const picture = () => {
  ipc.slidesSlide.mockResolvedValue(content([layer({ kind: "picture" })]));
  ipc.slidesHitLayer.mockRejectedValue({ kind: "NoText", message: "no text" });
};

const layerStyle = () =>
  document.querySelector<HTMLElement>(`[data-layer="${BOX}"]`)!.style.transform;

function dragFrom(x: number, y: number, ...to: [number, number][]) {
  const view = screen.getByTestId("slide-scroll");
  fireEvent.mouseDown(view, { clientX: x, clientY: y, detail: 1 });
  for (const [clientX, clientY] of to) fireEvent.mouseMove(window, { clientX, clientY });
}

test("a_drag_moves_the_picture_and_sends_one_operation", async () => {
  picture();
  const { unmount } = await intoText();
  dragFrom(50, 40, [80, 40], [150, 90]);
  await waitFor(() => expect(layerStyle()).toContain("translate("));
  expect(ipc.slidesEdit).not.toHaveBeenCalled();
  fireEvent.mouseUp(window);
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(1));
  await settled();
  expect(ops()).toEqual([
    { type: "move", shapes: [2], by: [expect.closeTo(99.2, 0), expect.closeTo(49.6, 0)] },
  ]);
  unmount();
});

test("a_dragged_handle_sizes_the_object_and_the_keys_stay", async () => {
  picture();
  const { input, unmount } = await intoText();
  dragFrom(202, 101, [303, 101]);
  await screen.findByTestId("slide-ghost");
  await waitFor(() => expect(input).toHaveFocus());
  fireEvent.mouseUp(window);
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(1));
  expect(ops()).toEqual([
    { type: "resize", shape: 2, to: [0, 0, expect.closeTo(300, 0), expect.closeTo(100, 0)] },
  ]);
  unmount();
});

test("a_refused_operation_puts_the_object_back", async () => {
  picture();
  ipc.slidesEdit.mockRejectedValue({ kind: "Unsupported", message: "not this one" });
  const { unmount } = await intoText();
  dragFrom(50, 40, [150, 90]);
  await screen.findByTestId("slide-ghost");
  fireEvent.mouseUp(window);
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(1));
  await settled();
  expect(JSON.stringify(useOps.getState().notice)).toContain("could not be done");
  expect(screen.queryByTestId("slide-ghost")).toBeNull();
  expect(layerStyle()).toBe("");
  unmount();
});

test("the_turning_handle_and_alt_arrows_turn_the_object", async () => {
  picture();
  const { input, unmount } = await intoText();
  // The handle stands 18 pt above the box's middle; the pointer goes to the right of the middle.
  dragFrom(101, -18, [170, 50]);
  await waitFor(() => expect(layerStyle()).toContain("rotate("));
  fireEvent.mouseUp(window);
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(1));
  fireEvent.keyDown(input, { key: "ArrowRight", altKey: true });
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(2));
  expect(ops()).toEqual([
    { type: "rotate", shapes: [2], by: expect.closeTo(90, -1) },
    { type: "rotate", shapes: [2], by: 15 },
  ]);
  unmount();
});

test("ctrl_b_bolds_while_typing_and_is_the_left_panels_elsewhere", async () => {
  const panel = vi.spyOn(getAction("panel.left.toggle"), "run").mockImplementation(() => undefined);
  const { input, unmount } = await intoText({ detail: 2 });
  await screen.findByTestId("slide-selection");
  const ctrlB = { key: "b", code: "KeyB", ctrlKey: true };
  fireEvent.keyDown(input, ctrlB);
  await waitFor(() =>
    expect(ipc.slidesEdit).toHaveBeenCalledWith(
      7,
      [expect.objectContaining({ type: "setRunStyle", style: { bold: true } })],
      undefined
    )
  );
  expect(panel).not.toHaveBeenCalled();
  // Outside the slide's text, with the text still selected, the key is the panel's.
  fireEvent.keyDown(document.body, ctrlB);
  expect(panel).toHaveBeenCalledTimes(1);
  // With the object picked and no caret in its text, too.
  fireEvent.keyDown(input, { key: "Escape" });
  await waitFor(() =>
    expect(screen.getByTestId("slide-picked")).toHaveAttribute("data-mode", "object")
  );
  fireEvent.keyDown(input, ctrlB);
  expect(panel).toHaveBeenCalledTimes(2);
  expect(ipc.slidesEdit).toHaveBeenCalledTimes(1);
  unmount();
});

test("the_menu_orders_and_flips_a_picked_object_only", async () => {
  const { input, unmount } = await intoText();
  const front = getAction("slides.object.front");
  expect(isEnabled(front, currentContext())).toBe(false);
  fireEvent.keyDown(input, { key: "Escape" });
  await waitFor(() => expect(isEnabled(front, currentContext())).toBe(true));
  for (const id of ["front", "forward", "backward", "back", "flipHorizontal", "flipVertical"]) {
    act(() => void runAction(getAction(`slides.object.${id}`), currentContext()));
  }
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(6));
  expect(ops()).toEqual([
    { type: "order", shapes: [2], to: "front" },
    { type: "order", shapes: [2], to: "forward" },
    { type: "order", shapes: [2], to: "backward" },
    { type: "order", shapes: [2], to: "back" },
    { type: "flip", shapes: [2], horizontal: true },
    { type: "flip", shapes: [2], horizontal: false },
  ]);
  unmount();
});

/** Two boxes side by side, neither with text under the pointer. */
const two = () => {
  ipc.slidesSlide.mockResolvedValue(
    content([
      layer({ kind: "picture" }),
      layer({ id: own(3), kind: "picture", rect: [300, 200, 100, 100], name: "Other" }),
    ])
  );
  ipc.slidesHitLayer.mockRejectedValue({ kind: "NoText", message: "no text" });
};

/** Picks the first box and, with Shift, the second. */
async function intoBoth() {
  two();
  const found = await intoText();
  fireEvent.mouseDown(screen.getByTestId("slide-scroll"), {
    clientX: 353,
    clientY: 252,
    detail: 1,
    shiftKey: true,
  });
  fireEvent.mouseUp(window);
  await screen.findByTestId("slide-also-picked");
  return found;
}

test("shift_click_picks_several_and_keys_act_on_all_of_them", async () => {
  const { input, unmount } = await intoBoth();
  expect(screen.queryByTestId("slide-handle")).toBeNull();
  fireEvent.keyDown(input, { key: "ArrowLeft" });
  fireEvent.keyDown(input, { key: "ArrowDown", shiftKey: true });
  fireEvent.keyDown(input, { key: "g", ctrlKey: true });
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(3));
  expect(ops()[0]).toEqual({ type: "move", shapes: [2, 3], by: [-6, 0] });
  // Sizing several is one step of undo.
  expect(ipc.slidesEdit.mock.calls[1]![1]).toHaveLength(2);
  expect(ipc.slidesEdit.mock.calls[1]![2]).toBe("resize");
  expect(ops()[2]).toEqual({ type: "group", shapes: [2, 3] });
  await waitFor(() => expect(screen.queryByTestId("slide-picked")).toBeNull());
  unmount();
});

test("dragging_one_of_several_moves_them_all", async () => {
  const { unmount } = await intoBoth();
  dragFrom(50, 40, [150, 40]);
  await screen.findByTestId("slide-ghost");
  expect(screen.getByTestId("slide-also-picked").getAttribute("x")).not.toBe("300");
  fireEvent.mouseUp(window);
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(1));
  expect(ops()).toEqual([
    { type: "move", shapes: [2, 3], by: [expect.closeTo(99.2, 0), expect.closeTo(0, 0)] },
  ]);
  unmount();
});

test("a_click_on_one_of_several_leaves_it_alone_picked", async () => {
  const { unmount } = await intoBoth();
  dragFrom(50, 40);
  fireEvent.mouseUp(window);
  await waitFor(() => expect(screen.queryByTestId("slide-also-picked")).toBeNull());
  expect(screen.getByTestId("slide-picked")).toHaveAttribute("x", "0");
  expect(ipc.slidesEdit).not.toHaveBeenCalled();
  unmount();
});

test("the_menu_aligns_and_distributes_what_is_picked", async () => {
  const { unmount } = await intoBoth();
  const enabled = (id: string) => isEnabled(getAction(id), currentContext());
  expect(enabled("slides.object.distribute.across")).toBe(false);
  expect(enabled("slides.object.ungroup")).toBe(false);
  act(() => void runAction(getAction("slides.object.align.top"), currentContext()));
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(1));
  expect(ops()).toEqual([{ type: "align", shapes: [2, 3], edge: "top", toSlide: false }]);
  unmount();
});

test("the_menu_merges_the_picked_objects_as_asked", async () => {
  const { unmount } = await intoBoth();
  act(() => void runAction(getAction("slides.object.merge.subtract"), currentContext()));
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(1));
  expect(ops()).toEqual([{ type: "merge", shapes: [2, 3], how: "subtract" }]);
  unmount();
});

test("any_preset_shape_is_inserted_from_the_gallery", async () => {
  const { unmount } = await intoText();
  act(() => void runAction(getAction("slides.insert.gallery"), currentContext()));
  fireEvent.click(await screen.findByRole("button", { name: "Cloud" }));
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(1));
  expect(ops()).toEqual([
    { type: "insertShape", geometry: { preset: "cloud" }, at: [444, 234, 72, 72] },
  ]);
  expect(screen.queryByTestId("slide-shape-gallery")).toBeNull();
  unmount();
});

test("ctrl_c_and_ctrl_v_copy_objects_and_pick_what_is_pasted", async () => {
  ipc.slidesCopy.mockResolvedValue({});
  const { input, unmount } = await intoObject();
  fireEvent.keyDown(input, { key: "c", ctrlKey: true });
  await waitFor(() => expect(ipc.slidesCopy).toHaveBeenCalledWith(7, 256, [2]));
  // The deck holds one more object once it is pasted.
  ipc.slidesSlide.mockResolvedValue(
    content([layer(), layer({ id: own(9), rect: [20, 20, 200, 100] })])
  );
  fireEvent.keyDown(input, { key: "v", ctrlKey: true });
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(1));
  expect(ipc.slidesEdit.mock.calls[0]![1]).toEqual([{ type: "paste", slide: 256 }]);
  await waitFor(() => expect(screen.getByTestId("slide-picked")).toHaveAttribute("x", "20"));
  unmount();
});

test("ctrl_x_cuts_and_ctrl_d_duplicates", async () => {
  ipc.slidesCopy.mockResolvedValue({});
  const { input, unmount } = await intoObject();
  fireEvent.keyDown(input, { key: "d", ctrlKey: true });
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(1));
  expect(ipc.slidesEdit.mock.calls[0]![1]).toEqual([{ type: "paste", slide: 256 }]);
  fireEvent.keyDown(input, { key: "Escape" });
  fireEvent.keyDown(input, { key: "Tab" });
  await waitFor(() => expect(screen.getByTestId("slide-picked")).toBeInTheDocument());
  fireEvent.keyDown(input, { key: "x", ctrlKey: true });
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(2));
  expect(ops()[1]).toEqual({ type: "delete", shapes: [2] });
  expect(ipc.slidesCopy).toHaveBeenCalledTimes(2);
  unmount();
});

const INSERTED = own(9);

test("the_insert_menu_puts_a_new_object_mid_slide_and_picks_it", async () => {
  const { unmount } = await intoText();
  ipc.slidesSlide.mockResolvedValue(
    content([layer(), layer({ id: INSERTED, rect: [444, 234, 72, 72] })])
  );
  const run = (id: string) => act(() => void runAction(getAction(id), currentContext()));
  run("slides.insert.shape.ellipse");
  await waitFor(() => expect(screen.getByTestId("slide-picked")).toHaveAttribute("x", "444"));
  run("slides.insert.textBox");
  run("slides.insert.line");
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(3));
  expect(ops()).toEqual([
    { type: "insertShape", geometry: { preset: "ellipse" }, at: [444, 234, 72, 72] },
    { type: "insertTextBox", at: [372, 252, 216, 36] },
    {
      type: "insertConnector",
      preset: "straightConnector1",
      from: { at: [408, 270] },
      to: { at: [552, 270] },
    },
  ]);
  unmount();
});

test("a_table_is_inserted_at_the_size_asked_for", async () => {
  const { unmount } = await intoText();
  act(() => void runAction(getAction("slides.insert.table"), currentContext()));
  const dialog = await screen.findByTestId("slide-table-size");
  const [columns, rows] = Array.from(dialog.querySelectorAll("input"));
  fireEvent.change(columns!, { target: { value: "3" } });
  fireEvent.change(rows!, { target: { value: "0" } });
  expect(screen.getByRole("button", { name: "Insert" })).toBeDisabled();
  fireEvent.change(rows!, { target: { value: "2" } });
  fireEvent.click(screen.getByRole("button", { name: "Insert" }));
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(1));
  expect(ops()).toEqual([{ type: "insertTable", rows: 2, columns: 3, at: [160, 241, 640, 58] }]);
  unmount();
});

test("a_chosen_picture_goes_mid_slide_in_its_own_proportion", async () => {
  const file = p("/home/a/photo.png");
  // 2000 by 1000 pixels is 1500 by 750 pt, wider than the slide's 960.
  ipc.pickPicture.mockResolvedValue({ path: file, width: 2000, height: 1000 });
  ipc.slidesInsertPicture.mockResolvedValue(answer());
  const { unmount } = await intoText();
  act(() => void runAction(getAction("slides.insert.picture"), currentContext()));
  await waitFor(() => expect(ipc.slidesInsertPicture).toHaveBeenCalledTimes(1));
  expect(ipc.slidesInsertPicture).toHaveBeenCalledWith(7, 256, file, [0, 30, 960, 480]);
  unmount();
});

test("a_closed_chooser_inserts_nothing", async () => {
  ipc.pickPicture.mockResolvedValue(null);
  const { unmount } = await intoText();
  act(() => void runAction(getAction("slides.insert.picture"), currentContext()));
  await waitFor(() => expect(ipc.pickPicture).toHaveBeenCalled());
  await settled();
  expect(ipc.slidesInsertPicture).not.toHaveBeenCalled();
  unmount();
});

test("a_chosen_model_goes_mid_slide_half_as_high_as_the_slide", async () => {
  const file = p("/home/a/duck.glb");
  ipc.pickModel.mockResolvedValue(file);
  ipc.slidesInsertModel.mockResolvedValue(answer({ undo: "insertModel" }));
  const { unmount } = await intoText();
  act(() => void runAction(getAction("slides.insert.model"), currentContext()));
  await waitFor(() => expect(ipc.slidesInsertModel).toHaveBeenCalledTimes(1));
  // A square half as high as the 960 by 540 slide, in its middle.
  expect(ipc.slidesInsertModel).toHaveBeenCalledWith(7, 256, file, [345, 135, 270, 270]);
  unmount();
});

test("a_chosen_video_goes_mid_slide_half_as_wide_as_the_slide", async () => {
  const file = p("/home/a/clip.MP4");
  ipc.pickMedia.mockResolvedValue(file);
  ipc.slidesInsertMedia.mockResolvedValue(answer({ undo: "insertMedia" }));
  const { unmount } = await intoText();
  act(() => void runAction(getAction("slides.insert.media"), currentContext()));
  await waitFor(() => expect(ipc.slidesInsertMedia).toHaveBeenCalledTimes(1));
  // 16:9, half the width of the 960 by 540 slide, in its middle.
  expect(ipc.slidesInsertMedia).toHaveBeenCalledWith(7, 256, file, [240, 135, 480, 270]);
  unmount();
});

test("a_chosen_sound_goes_mid_slide_as_an_icon", async () => {
  ipc.pickMedia.mockResolvedValue(p("/home/a/chime.mp3"));
  ipc.slidesInsertMedia.mockResolvedValue(answer({ undo: "insertMedia" }));
  const { unmount } = await intoText();
  act(() => void runAction(getAction("slides.insert.media"), currentContext()));
  await waitFor(() => expect(ipc.slidesInsertMedia).toHaveBeenCalledTimes(1));
  expect(ipc.slidesInsertMedia.mock.calls[0]![3]).toEqual([456, 246, 48, 48]);
  unmount();
});

test("a_closed_model_chooser_inserts_nothing", async () => {
  ipc.pickModel.mockResolvedValue(null);
  const { unmount } = await intoText();
  act(() => void runAction(getAction("slides.insert.model"), currentContext()));
  await waitFor(() => expect(ipc.pickModel).toHaveBeenCalled());
  await settled();
  expect(ipc.slidesInsertModel).not.toHaveBeenCalled();
  unmount();
});

/** A CSS pixel of the pointer in slide points, as the view fits the 960 by 540 slide. */
const PX_PER_PT = 50 / 49.6;
const px = (x: number, y: number) => ({ clientX: x * PX_PER_PT, clientY: y * PX_PER_PT });

/** The deck with one 3-D model at the left top, 200 by 100 pt, picked. */
async function intoModel() {
  ipc.slidesSlide.mockResolvedValue(content([layer({ kind: "model" })]));
  ipc.slidesHitLayer.mockRejectedValue({ kind: "NoText", message: "no text" });
  ipc.slidesModelInfo.mockResolvedValue({ turns: [0, 0, 0], animations: [] });
  ipc.slidesModelPicture.mockResolvedValue({
    width: 2,
    height: 1,
    left: 0,
    top: 0,
    backend: { gpu: true, api: "vulkan", chip: "A chip" },
    pixels: new Uint8Array(8),
    size: [200, 100],
    turns: [0, 45, 0],
  });
  const view = render(<Window />);
  await waitFor(() => expect(view.container.querySelector("canvas")).not.toBeNull());
  const slide = screen.getByTestId("slide-scroll");
  fireEvent.mouseDown(slide, { ...px(20, 20), detail: 1 });
  fireEvent.mouseUp(window);
  await screen.findByTestId("slide-model-handle");
  return { ...view, slide };
}

const modelAsks = () =>
  ipc.slidesModelPicture.mock.calls.map(
    (c) => c[0] as { drag: [number, number]; moving: boolean; turns: number[] }
  );

test("turning_draws_small_and_settles_sharp", async () => {
  const { slide, unmount } = await intoModel();
  fireEvent.mouseDown(slide, { ...px(100, 50), detail: 1 });
  // A quarter of the width to the right and a tenth of the height down.
  fireEvent.mouseMove(window, px(150, 60));
  await screen.findByTestId("slide-model-preview");
  expect(modelAsks()).toEqual([
    {
      handle: 7,
      slide: 256,
      shape: 2,
      turns: [0, 0, 0],
      drag: [expect.closeTo(45, 1), expect.closeTo(18, 1)],
      moving: true,
    },
  ]);
  expect(ipc.slidesEdit).not.toHaveBeenCalled();
  fireEvent.mouseUp(window);
  await waitFor(() => expect(modelAsks().slice(-1)[0]!.moving).toBe(false));
  expect(modelAsks().slice(-1)[0]!.drag).toEqual([expect.closeTo(45, 1), expect.closeTo(18, 1)]);
  unmount();
});

test("a_turn_is_one_undo_step_and_its_preview_goes_once_the_slide_shows_it", async () => {
  const { slide, unmount } = await intoModel();
  fireEvent.mouseDown(slide, { ...px(100, 50), detail: 1 });
  for (const x of [120, 160, 200]) {
    fireEvent.mouseMove(window, px(x, 50));
    await settled();
  }
  ipc.slidesSlide.mockResolvedValue(content([layer({ kind: "model", revision: 2 })]));
  fireEvent.mouseUp(window);
  await waitFor(() => expect(screen.queryByTestId("slide-model-preview")).toBeNull());
  expect(ipc.slidesEdit).toHaveBeenCalledTimes(1);
  expect(ops()).toEqual([
    { type: "rotateModel", shape: 2, aboutUp: expect.closeTo(90, 1), aboutRight: 0 },
  ]);
  unmount();
});

test("a_drag_off_the_middle_of_a_model_moves_it", async () => {
  const { slide, unmount } = await intoModel();
  fireEvent.mouseDown(slide, { ...px(20, 20), detail: 1 });
  fireEvent.mouseMove(window, px(20, 80));
  await screen.findByTestId("slide-ghost");
  fireEvent.mouseUp(window);
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(1));
  expect(ops()[0]).toMatchObject({ type: "move", shapes: [2] });
  expect(ipc.slidesModelPicture).not.toHaveBeenCalled();
  unmount();
});

test("the_menu_turns_a_picked_model_a_step_each_way", async () => {
  const { unmount } = await intoModel();
  for (const way of ["Left", "Right", "Up", "Down"]) {
    act(() => void runAction(getAction(`slides.object.model.turn${way}`), currentContext()));
  }
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(4));
  expect(ops()).toEqual(
    [
      [-15, 0],
      [15, 0],
      [0, -15],
      [0, 15],
    ].map(([aboutUp, aboutRight]) => ({ type: "rotateModel", shape: 2, aboutUp, aboutRight }))
  );
  unmount();
});

test("a_shape_has_no_turn_handle_and_no_model_entries", async () => {
  const { unmount } = await intoText();
  expect(screen.queryByTestId("slide-model-handle")).toBeNull();
  expect(isEnabled(getAction("slides.object.model.turnLeft"), currentContext())).toBe(false);
  unmount();
});

test("a_right_click_picks_the_object_and_offers_what_can_be_done", async () => {
  picture();
  const view = render(<Window />);
  await waitFor(() => expect(view.container.querySelector("canvas")).not.toBeNull());
  fireEvent.contextMenu(screen.getByTestId("slide-scroll"), { clientX: 50, clientY: 40 });
  const front = await screen.findByRole("menuitem", { name: /Bring to front/ });
  await waitFor(() => expect(front).toBeEnabled());
  expect(screen.getByRole("menuitem", { name: /Insert picture/ })).toBeEnabled();
  // Entries with no key of their own, which a document window has nowhere else.
  for (const name of [/Custom shows/, /Rehearse timings/, /Spacing, capitals and lists/]) {
    expect(screen.getByRole("menuitem", { name })).toBeTruthy();
  }
  expect(screen.queryByRole("menuitem", { name: /Select all the text/ })).toBeNull();
  fireEvent.click(front);
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(1));
  expect(ops()).toEqual([{ type: "order", shapes: [2], to: "front" }]);
  view.unmount();
});

/** A 2 by 2 table under the pointer, the caret in the given cell. */
async function intoCell(cell: [number, number]) {
  ipc.slidesSlide.mockResolvedValue(content([layer({ kind: "table" })]));
  ipc.slidesHitLayer.mockResolvedValue({
    target: { ...TARGET, cell },
    at: { paragraph: 0, offset: 0 },
    upstream: false,
  });
  ipc.slidesParagraphs.mockImplementation(
    async (_h: number, target: { cell: [number, number] }) => {
      const [row, column] = target.cell;
      if (row > 1 || column > 1) throw { kind: "BadPosition", message: "no such cell" };
      return { paragraphs: [`r${row}c${column}`] };
    }
  );
  return intoText();
}

const tableOps = () => ops().map((op) => (op as { op: unknown }).op);

test("tab_in_the_last_cell_adds_a_row", async () => {
  const { input, unmount } = await intoCell([1, 0]);
  fireEvent.keyDown(input, { key: "Tab" });
  await settled();
  expect(ipc.slidesEdit).not.toHaveBeenCalled();
  fireEvent.keyDown(input, { key: "Tab" });
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(1));
  expect(ops()).toEqual([{ type: "table", shape: 2, op: { type: "insertRows", at: 2, count: 1 } }]);
  unmount();
});

test("shift_tab_goes_back_to_the_end_of_the_row_above", async () => {
  const { input, unmount } = await intoCell([1, 0]);
  fireEvent.keyDown(input, { key: "Tab", shiftKey: true });
  await waitFor(() =>
    expect(ipc.slidesSelection.mock.lastCall![1]).toMatchObject({
      target: { cell: [0, 1] },
      to: { paragraph: 0, offset: 4 },
    })
  );
  unmount();
});

test("the_menu_works_on_the_cell_or_the_block_in_hand", async () => {
  const { unmount } = await intoCell([0, 0]);
  const enabled = (id: string) => isEnabled(getAction(id), currentContext());
  await waitFor(() => expect(enabled("slides.table.rowBelow")).toBe(true));
  expect(enabled("slides.table.merge")).toBe(false);
  ipc.slidesHitLayer.mockResolvedValue({
    target: { ...TARGET, cell: [1, 1] },
    at: { paragraph: 0, offset: 0 },
    upstream: false,
  });
  fireEvent.mouseDown(screen.getByTestId("slide-scroll"), {
    clientX: 90,
    clientY: 60,
    detail: 1,
    shiftKey: true,
  });
  fireEvent.mouseUp(window);
  await waitFor(() => expect(enabled("slides.table.merge")).toBe(true));
  act(() => void runAction(getAction("slides.table.merge"), currentContext()));
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(1));
  expect(tableOps()).toEqual([{ type: "mergeCells", row: 0, column: 0, rows: 2, columns: 2 }]);
  unmount();
});

test("cells_pasted_from_a_spreadsheet_fill_the_table", async () => {
  const { input, unmount } = await intoCell([0, 1]);
  fireEvent.paste(input, { clipboardData: { getData: () => "a\tb\r\nc\td" } });
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(1));
  expect(tableOps()).toEqual([{ type: "paste", row: 0, column: 1, text: "a\tb\nc\td" }]);
  unmount();
});

/** Opens the panel and answers a section of it, by its title. */
async function panelSection(title: string) {
  act(() => void runAction(getAction("slides.insert.panel"), currentContext()));
  return await screen.findByRole("form", { name: title });
}

const inSection = (form: HTMLElement, label: string) =>
  Array.from(form.querySelectorAll("label"))
    .find((l) => l.textContent!.startsWith(label))!
    .querySelector<HTMLInputElement>("input, select")!;

const press = (form: HTMLElement, name: string) =>
  fireEvent.click(Array.from(form.querySelectorAll("button")).find((b) => b.textContent === name)!);

const sent = async (times: number) => {
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(times));
  return ops()[times - 1];
};

test("the_panel_sets_fill_line_and_effects_of_what_is_picked", async () => {
  const { unmount } = await intoObject();
  const fill = await panelSection("Fill");
  fireEvent.change(inSection(fill, "Fill colour"), { target: { value: "#ff0000" } });
  fireEvent.change(inSection(fill, "Fill transparency"), { target: { value: "25" } });
  press(fill, "Apply");
  expect(await sent(1)).toEqual({
    type: "setFill",
    shapes: [2],
    fill: { solid: { colour: { rgb: "FF0000" }, transparency: 0.25 } },
  });
  press(fill, "Gradient");
  expect(await sent(2)).toMatchObject({ fill: { gradient: { angle: 90 } } });
  press(screen.getByRole("form", { name: "Line" }), "No line");
  expect(await sent(3)).toEqual({ type: "setLine", shapes: [2], line: { fill: "none" } });
  const effects = screen.getByRole("form", { name: "Effects" });
  fireEvent.click(inSection(effects, "Shadow"));
  fireEvent.change(inSection(effects, "Soft edges"), { target: { value: "5" } });
  press(effects, "Apply");
  expect(await sent(4)).toMatchObject({
    type: "setEffects",
    effects: { shadow: { distance: 3 }, glow: null, softEdge: 5, reflection: false },
  });
  unmount();
});

test("the_panel_sets_size_turn_and_name", async () => {
  const { unmount } = await intoObject();
  const size = await panelSection("Size and position");
  fireEvent.change(inSection(size, "Width"), { target: { value: "150" } });
  fireEvent.change(inSection(size, "Rotation"), { target: { value: "30" } });
  press(size, "Apply");
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(1));
  expect((ipc.slidesEdit.mock.calls[0]![1] as { op: unknown }[]).map((e) => e.op)).toEqual([
    { type: "resize", shape: 2, to: [0, 0, 150, 100] },
    { type: "rotate", shapes: [2], by: 30 },
  ]);
  const name = screen.getByRole("form", { name: "Name" });
  fireEvent.change(inSection(name, "Object name"), { target: { value: "Logo" } });
  press(name, "Apply");
  expect(await sent(2)).toEqual({ type: "rename", shape: 2, name: "Logo" });
  expect(screen.queryByRole("form", { name: "Alt text" })).toBeNull();
  unmount();
});

test("the_panel_changes_a_picture_and_lists_the_objects_front_first", async () => {
  picture();
  const listedAs = (shape: number, name: string) => ({
    shape,
    name,
    kind: "picture",
    hidden: false,
    group: null,
  });
  ipc.slidesObjects.mockResolvedValue({ objects: [listedAs(2, "Back"), listedAs(3, "Front")] });
  ipc.slidesObjectDetails.mockResolvedValue({
    shape: 2,
    title: "",
    description: "",
    fill: null,
    line: null,
    effects: null,
    textBox: null,
    adjustments: [],
    handles: [],
  });
  ipc.slidesSlide.mockResolvedValue(
    content([
      layer({ kind: "picture", name: "Back" }),
      layer({ id: own(3), kind: "picture", rect: [300, 200, 100, 100], name: "Front" }),
    ])
  );
  const { unmount } = await intoText();
  const crop = await panelSection("Crop");
  fireEvent.change(inSection(crop, "From the left"), { target: { value: "10" } });
  press(crop, "Apply");
  expect(await sent(1)).toEqual({
    type: "setPicture",
    shape: 2,
    change: { crop: { left: 0.1, top: 0, right: 0, bottom: 0 } },
  });
  const listed = screen
    .getByRole("list", { name: /front most first/ })
    .querySelectorAll(".kern-slide-object");
  expect(Array.from(listed, (b) => b.textContent)).toEqual(["Front", "Back"]);
  fireEvent.click(listed[0]!);
  await waitFor(() => expect(screen.getByTestId("slide-picked")).toHaveAttribute("x", "300"));
  unmount();
});

test("borders_name_their_sides_as_the_engine_reads_them", async () => {
  const { unmount } = await intoCell([0, 0]);
  await waitFor(() =>
    expect(isEnabled(getAction("slides.table.borders"), currentContext())).toBe(true)
  );
  act(() => void runAction(getAction("slides.table.borders"), currentContext()));
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(1));
  expect(Object.keys((tableOps()[0] as { sides: object }).sides).sort()).toEqual([
    "bottom",
    "insideAcross",
    "insideDown",
    "left",
    "right",
    "top",
  ]);
  unmount();
});

test("a_drag_snaps_to_a_line_of_the_slide_and_alt_moves_freely", async () => {
  picture();
  ipc.slidesGuides.mockResolvedValue({ guides: [{ vertical: true, at: 102 }] });
  const { unmount } = await intoText();
  dragFrom(50, 40, [150, 40]);
  await screen.findByTestId("slide-guide");
  expect(ipc.slidesGuides).toHaveBeenCalledWith(7, 256, [2]);
  fireEvent.mouseUp(window);
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(1));
  expect(ops()).toEqual([{ type: "move", shapes: [2], by: [102, 0] }]);
  await settled();
  dragFrom(50, 40);
  fireEvent.mouseMove(window, { clientX: 150, clientY: 40, altKey: true });
  fireEvent.mouseUp(window);
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(2));
  expect(ops()[1]).toMatchObject({ by: [expect.closeTo(99.2, 0), 0] });
  unmount();
});

test("shift_f9_shows_the_grid_and_hides_it_again", async () => {
  const { input, unmount } = await intoText();
  expect(screen.queryByTestId("slide-grid")).toBeNull();
  fireEvent.keyDown(input, { key: "F9", shiftKey: true });
  await screen.findByTestId("slide-grid");
  fireEvent.keyDown(input, { key: "F9", shiftKey: true });
  await waitFor(() => expect(screen.queryByTestId("slide-grid")).toBeNull());
  unmount();
});

test("with_nothing_picked_the_object_keys_are_left_alone", async () => {
  const { input, unmount } = await intoObject();
  fireEvent.keyDown(input, { key: "Escape" });
  await waitFor(() => expect(screen.queryByTestId("slide-picked")).toBeNull());
  // Ctrl+G is Go to slide again, not Group.
  fireEvent.keyDown(input, { key: "g", ctrlKey: true });
  await waitFor(() => expect(useSlidesView.getState().byTab.t1?.goTo).toBe(true));
  expect(ipc.slidesEdit).not.toHaveBeenCalled();
  unmount();
});

test("a_held_sizing_key_grows_from_what_was_last_asked", async () => {
  const { input, unmount } = await intoObject();
  fireEvent.keyDown(input, { key: "ArrowRight", shiftKey: true });
  fireEvent.keyDown(input, { key: "ArrowRight", shiftKey: true });
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(2));
  expect(ops()).toEqual([
    { type: "resize", shape: 2, to: [0, 0, 206, 100] },
    { type: "resize", shape: 2, to: [0, 0, 212, 100] },
  ]);
  unmount();
});

test("a_line_change_sends_only_the_fields_that_were_set", async () => {
  const { unmount } = await intoObject();
  const line = await panelSection("Line");
  press(line, "Apply");
  expect(await sent(1)).toEqual({
    type: "setLine",
    shapes: [2],
    line: { fill: { solid: { colour: { rgb: "000000" }, transparency: 0 } } },
  });
  unmount();
});

test("a_paste_with_no_text_puts_the_clipboards_picture_on_the_slide_and_drops_the_staged_file", async () => {
  const staged = { k: "Utf8", v: "/cache/kern/staging/1.png" };
  ipc.pastePictureStage.mockResolvedValue({ path: staged, width: 96, height: 96 });
  ipc.pastePictureDiscard.mockResolvedValue(undefined);
  ipc.slidesInsertPicture.mockResolvedValue(answer());
  const { input, unmount } = await intoText();
  fireEvent.paste(input, { clipboardData: { getData: () => "" } });
  await waitFor(() => expect(ipc.pastePictureDiscard).toHaveBeenCalledWith(staged));
  // 96 pixels at 96 to the inch are 72 points, in the middle of the 960 by 540 point slide.
  expect(ipc.slidesInsertPicture).toHaveBeenCalledWith(7, 256, staged, [444, 234, 72, 72]);
  unmount();
});

/** The first word of the box is unknown to the dictionary of the deck's language. */
const unknownHello = () => {
  useViewSettings.setState({ loaded: true });
  ipc.slidesSpelling.mockResolvedValue({
    marks: [
      {
        target: TARGET,
        from: { paragraph: 0, offset: 0 },
        to: { paragraph: 0, offset: 5 },
        word: "Hello",
        language: "de-DE",
      },
    ],
    missing: [],
  });
};

test("an unknown word of a slide is underlined and replaced from the right click menu", async () => {
  unknownHello();
  render(<Window />);
  const mark = await screen.findByTestId("slide-misspelled", {}, { timeout: 5000 });
  expect(mark).toHaveAttribute("data-word", "Hello");
  expect(ipc.slidesSpelling).toHaveBeenLastCalledWith(7, 256, "en-US");
  fireEvent.contextMenu(screen.getByTestId("slide-scroll"), { clientX: 25, clientY: 18 });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Hallo" }));
  expect(ipc.spellSuggest).toHaveBeenCalledWith("Hello", "de-DE", expect.any(Number));
  await waitFor(() => expect(text).toEqual(["Hallo world"]));
});

test("the menu key over an unknown word at the caret offers its spelling", async () => {
  unknownHello();
  const { input } = await intoText();
  await screen.findByTestId("slide-misspelled", {}, { timeout: 5000 });
  fireEvent.keyDown(input, { key: "F10", code: "F10", shiftKey: true });
  fireEvent.click(await screen.findByRole("menuitem", { name: "Ignore" }));
  expect(screen.queryByTestId("slide-misspelled")).toBeNull();
});

/** A box away from the slide's corner with one adjustment handle on its top side. */
const withHandle = () => {
  ipc.slidesSlide.mockResolvedValue(content([layer({ rect: [20, 10, 200, 100] })]));
  ipc.slidesObjectDetails.mockResolvedValue({
    shape: 2,
    adjustments: [{ name: "adj", value: 16667 }],
    handles: [{ at: [50, 0], polar: false, first: "adj", second: null }],
    points: [],
  });
};

test("a_dragged_adjustment_handle_sends_where_it_was_let_go", async () => {
  withHandle();
  const { input, unmount } = await intoText();
  fireEvent.keyDown(input, { key: "Escape" });
  await screen.findByTestId("slide-adjust-handle");
  dragFrom(70.5, 10, [100.5, 10]);
  await waitFor(() =>
    expect(screen.getByTestId("slide-adjust-handle").getAttribute("data-moving")).toBe("true")
  );
  expect(ipc.slidesEdit).not.toHaveBeenCalled();
  fireEvent.mouseUp(window);
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(1));
  await settled();
  // In the points `slides_object_details` gives handles in: from the box's corner.
  expect(ops()).toEqual([
    {
      type: "dragHandle",
      shape: 2,
      handle: 0,
      to: [expect.closeTo(79.7, 0), expect.closeTo(0, 0)],
    },
  ]);
  unmount();
});

test("a_press_on_a_handle_without_a_drag_changes_nothing", async () => {
  withHandle();
  const { input, unmount } = await intoText();
  fireEvent.keyDown(input, { key: "Escape" });
  await screen.findByTestId("slide-adjust-handle");
  dragFrom(70.5, 10, [71, 10]);
  fireEvent.mouseUp(window);
  await settled();
  expect(ipc.slidesEdit).not.toHaveBeenCalled();
  unmount();
});

/** A freeform box away from the slide's corner with one point on its top side. */
const freeform = () => {
  ipc.slidesSlide.mockResolvedValue(content([layer({ rect: [20, 10, 200, 100] })]));
  ipc.slidesObjectDetails.mockResolvedValue({
    shape: 2,
    adjustments: [],
    handles: [],
    points: [{ path: 0, command: 1, point: 0, at: [50, 0] }],
  });
};

test("a_dragged_point_of_a_freeform_sends_where_it_was_let_go", async () => {
  freeform();
  const { input, unmount } = await intoText();
  fireEvent.keyDown(input, { key: "Escape" });
  await settled();
  expect(screen.queryByTestId("slide-adjust-handle")).toBeNull();
  act(() => void runAction(getAction("slides.object.editPoints")!, currentContext()));
  await screen.findByTestId("slide-adjust-handle");
  dragFrom(70.5, 10, [100.5, 10]);
  fireEvent.mouseUp(window);
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(1));
  await settled();
  expect(ops()).toEqual([
    {
      type: "movePoint",
      shape: 2,
      path: 0,
      command: 1,
      point: 0,
      to: [expect.closeTo(79.7, 0), expect.closeTo(0, 0)],
    },
  ]);
  unmount();
});

test("editing_the_points_of_a_preset_shape_makes_it_a_freeform_first", async () => {
  withHandle();
  const { input, unmount } = await intoText();
  fireEvent.keyDown(input, { key: "Escape" });
  await screen.findByTestId("slide-adjust-handle");
  ipc.slidesEdit.mockImplementation(async () => {
    freeform();
    return answer({ undo: "makeFreeform" });
  });
  act(() => void runAction(getAction("slides.object.editPoints")!, currentContext()));
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalled());
  await settled();
  expect(ops()).toEqual([{ type: "makeFreeform", shape: 2 }]);
  expect(isEnabled(getAction("slides.object.removePoint")!, currentContext())).toBe(false);
  unmount();
});

test("a_connector_has_no_points_to_edit", async () => {
  withHandle();
  ipc.slidesSlide.mockResolvedValue(
    content([layer({ rect: [20, 10, 200, 100], kind: "connector" })])
  );
  const { input, unmount } = await intoText();
  fireEvent.keyDown(input, { key: "Escape" });
  await settled();
  act(() => void runAction(getAction("slides.object.editPoints")!, currentContext()));
  await settled();
  expect(ipc.slidesEdit).not.toHaveBeenCalled();
  expect(JSON.stringify(useOps.getState().notice)).toContain("has no points to move");
  unmount();
});

test.each([
  ["slides.object.addPoint", "addPoint"],
  ["slides.object.removePoint", "removePoint"],
])("%s_acts_on_the_point_last_pressed", async (action, type) => {
  freeform();
  const { input, unmount } = await intoText();
  fireEvent.keyDown(input, { key: "Escape" });
  await settled();
  act(() => void runAction(getAction("slides.object.editPoints")!, currentContext()));
  await screen.findByTestId("slide-adjust-handle");
  expect(isEnabled(getAction(action)!, currentContext())).toBe(false);
  dragFrom(70.5, 10, [70.5, 10]);
  fireEvent.mouseUp(window);
  await settled();
  act(() => void runAction(getAction(action)!, currentContext()));
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(1));
  await settled();
  expect(ops()).toEqual([{ type, shape: 2, path: 0, command: 1 }]);
  unmount();
});

/** A connector from [20, 10] to [220, 110], and a box beside it with four sites. */
const connector = async () => {
  const beside = layer({ id: own(3), rect: [300, 100, 100, 60], bounds: [300, 100, 100, 60] });
  ipc.slidesSlide.mockResolvedValue(
    content([layer({ rect: [20, 10, 200, 100], kind: "connector" }), beside])
  );
  ipc.slidesObjectDetails.mockImplementation(async (_handle, _slide, shape: number) => ({
    shape,
    adjustments: [],
    handles: [],
    points: [],
    connections:
      shape === 3
        ? [
            [50, 0],
            [0, 30],
            [50, 60],
            [100, 30],
          ]
        : [],
    connector:
      shape === 3
        ? null
        : {
            ends: [
              [20, 10],
              [220, 110],
            ],
            from: null,
            to: null,
          },
  }));
  const found = await intoText();
  fireEvent.keyDown(found.input, { key: "Escape" });
  await waitFor(() => expect(screen.getAllByTestId("slide-connector-end")).toHaveLength(2));
  return found;
};

test("a_connectors_end_dragged_onto_a_site_joins_that_shape", async () => {
  const { unmount } = await connector();
  // Its ends take the place of the handles that size a box.
  expect(screen.queryByTestId("slide-handle")).toBeNull();
  dragFrom(222, 111, [303, 131]);
  await waitFor(() => expect(screen.getAllByTestId("slide-connection-site")).toHaveLength(4));
  expect(ipc.slidesEdit).not.toHaveBeenCalled();
  fireEvent.mouseUp(window);
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(1));
  await settled();
  expect(ops()).toEqual([
    { type: "setConnectorEnds", shape: 2, to: { site: { shape: 3, site: 1 } } },
  ]);
  expect(screen.queryByTestId("slide-connection-site")).toBeNull();
  unmount();
});

test("a_connectors_end_let_go_away_from_any_shape_stays_there", async () => {
  const { unmount } = await connector();
  dragFrom(21, 11, [30, 150], [252, 202]);
  await screen.findByTestId("slide-connector-ghost");
  fireEvent.mouseUp(window);
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(1));
  await settled();
  expect(ops()).toEqual([
    {
      type: "setConnectorEnds",
      shape: 2,
      from: { at: [expect.closeTo(250, -1), expect.closeTo(200, -1)] },
    },
  ]);
  unmount();
});

test("a_press_on_a_connectors_end_without_a_drag_changes_nothing", async () => {
  const { unmount } = await connector();
  dragFrom(222, 111);
  fireEvent.mouseUp(window);
  await settled();
  expect(ipc.slidesEdit).not.toHaveBeenCalled();
  unmount();
});

/** A text box control over the box of layer 2. */
const control = (over: Partial<SlideControl> = {}): SlideControl => ({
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
    x: 0,
    y: 0,
    width: 200,
    height: 100,
    rotation: 0,
    flipHorizontal: false,
    flipVertical: false,
  },
  align: "left",
  font: { name: "Arial", size: 12, bold: false, italic: false, underline: false },
  ...over,
});

/** A slide with one control, picked by a double click on it. */
const controlSlide = async (held: SlideControl) => {
  ipc.slidesSlide.mockResolvedValue({
    ...content([layer({ kind: "control" })]),
    controls: [held],
  });
  ipc.slidesHitLayer.mockRejectedValue({ kind: "NoText", message: "no text" });
  const found = await intoText({ detail: 2 });
  await settled();
  return found;
};

test("a_text_box_control_takes_typing_after_a_double_click", async () => {
  const { unmount } = await controlSlide(control());
  const field = await screen.findByRole("textbox", { name: "TextBox1" });
  expect(field).toHaveValue("old");
  expect(field).toHaveFocus();
  fireEvent.change(field, { target: { value: "new" } });
  fireEvent.blur(field);
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(1));
  await settled();
  expect(ops()).toEqual([{ type: "setControl", shape: 2, change: { text: "new" } }]);
  expect(screen.queryByRole("textbox", { name: "TextBox1" })).toBeNull();
  unmount();
});

test("escape_leaves_a_controls_text_as_it_was", async () => {
  const { unmount } = await controlSlide(control({ multiLine: true, text: "one\r\ntwo" }));
  const field = await screen.findByRole("textbox", { name: "TextBox1" });
  fireEvent.change(field, { target: { value: "other" } });
  fireEvent.keyDown(field, { key: "Escape" });
  await settled();
  expect(ipc.slidesEdit).not.toHaveBeenCalled();
  expect(screen.queryByRole("textbox", { name: "TextBox1" })).toBeNull();
  unmount();
});

test("a_button_control_takes_no_typing", async () => {
  const button = control({ kind: "commandButton", name: "CommandButton1", caption: "Go" });
  const { unmount } = await controlSlide(button);
  expect(screen.queryByRole("textbox", { name: "CommandButton1" })).toBeNull();
  unmount();
});

test("a_picture_is_cropped_to_the_shape_chosen", async () => {
  picture();
  const { unmount } = await intoText();
  dragFrom(50, 40);
  fireEvent.mouseUp(window);
  await settled();
  act(() => void runAction(getAction("slides.object.cropShape")!, currentContext()));
  fireEvent.click(await screen.findByRole("button", { name: "Oval" }));
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(1));
  await settled();
  expect(ops()).toEqual([{ type: "setGeometry", shape: 2, geometry: { preset: "ellipse" } }]);
  unmount();
});

test("two_picked_objects_are_joined_at_their_nearest_sites", async () => {
  ipc.slidesSlide.mockResolvedValue(
    content([
      layer({ rect: [0, 0, 100, 50] }),
      layer({ id: BOX + 1, rect: [300, 0, 100, 50], name: "Other" }),
    ])
  );
  ipc.slidesObjectDetails.mockResolvedValue({
    shape: 2,
    adjustments: [],
    handles: [],
    points: [],
    connections: [
      [0, 25],
      [100, 25],
    ],
  });
  const { unmount } = await intoText();
  dragFrom(50, 40);
  fireEvent.mouseUp(window);
  fireEvent.mouseDown(screen.getByTestId("slide-scroll"), {
    clientX: 355,
    clientY: 30,
    shiftKey: true,
    detail: 1,
  });
  fireEvent.mouseUp(window);
  await settled();
  act(() => void runAction(getAction("slides.object.connect")!, currentContext()));
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalled());
  await settled();
  expect(ops()[ops().length - 1]).toEqual({
    type: "insertConnector",
    preset: "straightConnector1",
    from: { site: { shape: 2, site: 1 } },
    to: { site: { shape: 3, site: 0 } },
  });
  unmount();
});

test("a_turned_object_is_joined_at_the_site_that_is_seen_nearest", async () => {
  ipc.slidesSlide.mockResolvedValue(
    content([
      layer({ rect: [0, 0, 100, 50] }),
      layer({ id: BOX + 1, rect: [300, 0, 100, 50], rotation: 180, name: "Other" }),
    ])
  );
  ipc.slidesObjectDetails.mockResolvedValue({
    shape: 2,
    adjustments: [],
    handles: [],
    points: [],
    connections: [
      [0, 25],
      [100, 25],
    ],
  });
  const { unmount } = await intoText();
  dragFrom(50, 40);
  fireEvent.mouseUp(window);
  fireEvent.mouseDown(screen.getByTestId("slide-scroll"), {
    clientX: 355,
    clientY: 30,
    shiftKey: true,
    detail: 1,
  });
  fireEvent.mouseUp(window);
  await settled();
  act(() => void runAction(getAction("slides.object.connect")!, currentContext()));
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalled());
  await settled();
  expect(ops()[ops().length - 1]).toEqual({
    type: "insertConnector",
    preset: "straightConnector1",
    from: { site: { shape: 2, site: 1 } },
    to: { site: { shape: 3, site: 1 } },
  });
  unmount();
});

test("underline_strike_outline_shadow_and_tab_stops_are_set_from_the_dialog", async () => {
  const { set, apply, unmount } = await textSettings();
  set("Underline", "wavy");
  set("Strike through", "double");
  set("Outline", "colour");
  set("Outline colour", "#ff0000");
  set("Outline width (pt)", "2");
  set("Shadow", "shadow");
  set("Tab stops", "72 left\n\n144 decimal\n200");
  apply();
  await waitFor(() => expect(ipc.slidesEdit).toHaveBeenCalledTimes(2));
  expect(ipc.slidesEdit.mock.calls.flatMap((c) => c[1])).toMatchObject([
    {
      type: "setParagraphStyle",
      change: {
        tabs: [
          { position: 72, align: "left" },
          { position: 144, align: "decimal" },
          { position: 200, align: "left" },
        ],
      },
    },
    {
      type: "setRunStyle",
      style: {
        underlineStyle: "wavy",
        strikeStyle: "double",
        outline: { colour: { rgb: "FF0000" }, width: 2 },
        effects: { shadow: { colour: { rgb: "000000" } }, glow: null, reflection: false },
      },
    },
  ]);
  unmount();
});

test("a_chosen_picture_becomes_the_bullet_of_the_selected_paragraphs", async () => {
  const file = p("/home/a/dot.png");
  ipc.pickPicture.mockResolvedValue({ path: file, width: 8, height: 8 });
  ipc.slidesPictureBullet.mockResolvedValue(answer({ undo: "setList" }));
  const { unmount } = await textSettings();
  fireEvent.click(screen.getByRole("button", { name: "Picture bullet…" }));
  await waitFor(() => expect(ipc.slidesPictureBullet).toHaveBeenCalledTimes(1));
  expect(ipc.slidesPictureBullet).toHaveBeenCalledWith(
    7,
    expect.objectContaining({ target: TARGET }),
    file
  );
  expect(screen.queryByTestId("slide-text-settings")).toBeNull();
  unmount();
});
