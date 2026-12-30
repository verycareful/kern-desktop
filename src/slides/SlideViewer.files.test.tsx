// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { PageChoice, SlidesOpened, WireError, WirePath } from "../ipc";

const ipc = vi.hoisted(() => ({
  slidesOpen: vi.fn(),
  slidesClose: vi.fn(),
  slidesSections: vi.fn(),
  slidesSlide: vi.fn(),
  slidesRender: vi.fn(),
  slidesThumbnail: vi.fn(),
  slidesSearch: vi.fn(),
  slidesCancel: vi.fn(),
  slidesSetPassword: vi.fn(),
  slidesExportPdf: vi.fn(),
  slidesPrint: vi.fn(),
  slidesExportPicture: vi.fn(),
  slidesSave: vi.fn(),
  docOpenElsewhere: vi.fn(),
  docOpened: vi.fn(),
  docClosed: vi.fn(),
  on: vi.fn(),
  entryOf: vi.fn(),
  watchDir: vi.fn(),
  unwatchDir: vi.fn(),
  recentTouch: vi.fn(),
  placeGet: vi.fn(),
  placePut: vi.fn(),
  systemDateFormat: vi.fn(),
  slidesMacros: vi.fn(),
  slidesRunMacro: vi.fn(),
}));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));
vi.mock("./system-fonts", () => ({ ensureSlideFonts: () => Promise.resolve() }));

import { docController } from "../editor/doc-controller";
import { exportPdf, exportPictures } from "./output/export";
import { useOps } from "../ops/useOps";
import { useTabs } from "../store/tabs";
import { slidesController } from "./slides-controller";
import { useSlidesView } from "./slides-view";
import { allowMacros, macrosAllowed } from "./macros/consent";
import { SlideViewer } from "./SlideViewer";

const FILE: WirePath = { k: "Utf8", v: "/home/a/talk.pptx" };
/** An old presentation, and the new one it is saved as. */
const OLD: WirePath = { k: "Utf8", v: "/home/a/lecture.ppt" };
const COPY: WirePath = { k: "Utf8", v: "/home/a/lecture.pptx" };

const opened = (over: Partial<SlidesOpened> = {}): SlidesOpened => ({
  handle: 7,
  slides: [{ id: 256, name: "Title", hidden: false }],
  width: 960,
  height: 540,
  readOnly: false,
  replacedFonts: [],
  problems: [],
  backend: { gpu: true, api: "vulkan", chip: "A chip" },
  protected: false,
  converted: false,
  macros: false,
  notCarried: [],
  ...over,
});

const wireError = (kind: string, message = kind): WireError => ({
  kind,
  message,
  path: null,
  details: null,
});

const settled = vi.fn();
/** The paths where a file is. */
let there: Set<unknown>;

beforeEach(() => {
  vi.clearAllMocks();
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
  const picture = { width: 2, height: 1, left: 0, top: 0, pixels: new Uint8Array(8) };
  ipc.slidesOpen.mockResolvedValue(opened());
  ipc.slidesClose.mockResolvedValue({ closed: true });
  ipc.slidesSections.mockResolvedValue([]);
  ipc.slidesSlide.mockResolvedValue({
    background: null,
    layers: [],
    notes: "",
    replacedFonts: [],
    problems: [],
  });
  ipc.slidesRender.mockResolvedValue(picture);
  ipc.slidesThumbnail.mockResolvedValue(picture);
  ipc.slidesCancel.mockResolvedValue({ running: false });
  ipc.slidesSearch.mockResolvedValue({ matches: [] });
  ipc.slidesSetPassword.mockResolvedValue({ protected: true, modified: true });
  ipc.slidesSave.mockResolvedValue({ saved: true, asks: [], modified: false });
  ipc.slidesExportPdf.mockResolvedValue({});
  ipc.slidesPrint.mockResolvedValue("sent");
  ipc.slidesExportPicture.mockResolvedValue({});
  ipc.docOpenElsewhere.mockResolvedValue({ state: "free" });
  ipc.docOpened.mockResolvedValue(undefined);
  ipc.docClosed.mockResolvedValue(undefined);
  ipc.watchDir.mockResolvedValue(undefined);
  ipc.unwatchDir.mockResolvedValue(undefined);
  ipc.recentTouch.mockResolvedValue({ entries: [] });
  ipc.placeGet.mockResolvedValue(null);
  ipc.placePut.mockResolvedValue(undefined);
  ipc.systemDateFormat.mockResolvedValue("dd/MM/yyyy");
  // The deck's own file is there; nothing is at any other path until a save writes it.
  there = new Set<unknown>([FILE.v, OLD.v]);
  ipc.entryOf.mockImplementation(async (path: WirePath) => {
    if (!there.has(path.v)) throw wireError("NotFound");
    return { kind: "file", len: 10, modified_ms: 1000 };
  });
  ipc.on.mockResolvedValue(() => undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = async () => {
  for (let i = 0; i < 8; i++) await act(async () => Promise.resolve());
};

async function show(path: WirePath = FILE) {
  useTabs.setState({
    tabs: [{ id: "t1", kind: "doc", path, dirty: false, format: "slides" }],
    activeId: "t1",
  });
  render(<SlideViewer tabId="t1" path={path} active onSettled={settled} />);
  await settle();
}

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

async function click(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
  await settle();
}

const opensWith = (password: string | undefined) =>
  expect(ipc.slidesOpen).toHaveBeenLastCalledWith(FILE, undefined, "dd/MM/yyyy", password);

test("a_protected_deck_asks_for_its_password_and_opens_with_it", async () => {
  ipc.slidesOpen.mockRejectedValueOnce(wireError("PasswordNeeded"));
  await show();
  expect(screen.getByTestId("password-prompt")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
  type("Password", "open sesame");
  await click("Open");
  opensWith("open sesame");
  expect(screen.queryByTestId("password-prompt")).toBeNull();
  expect(screen.getByTestId("slide-viewer").textContent).not.toContain("could not be opened");
});

test("a_wrong_password_is_said_and_asked_again", async () => {
  ipc.slidesOpen
    .mockRejectedValueOnce(wireError("PasswordNeeded"))
    .mockRejectedValueOnce(wireError("WrongPassword"));
  await show();
  type("Password", "guess");
  await click("Open");
  expect(screen.getByRole("alert").textContent).toBe("That password does not open the file.");
  expect(screen.getByLabelText<HTMLInputElement>("Password").value).toBe("");
  type("Password", "right");
  await click("Open");
  opensWith("right");
  expect(screen.queryByTestId("password-prompt")).toBeNull();
});

test("giving_no_password_leaves_the_deck_unopened", async () => {
  ipc.slidesOpen.mockRejectedValueOnce(wireError("PasswordNeeded"));
  await show();
  await click("Cancel");
  expect(screen.getByTestId("slides-failed").textContent).toContain(
    "talk.pptx is protected and no password was given."
  );
  expect(settled).toHaveBeenCalledWith(expect.objectContaining({ ok: false }));
});

test("reload_opens_a_protected_deck_with_the_password_it_was_opened_with", async () => {
  ipc.slidesOpen.mockRejectedValueOnce(wireError("PasswordNeeded"));
  await show();
  type("Password", "open sesame");
  await click("Open");
  ipc.slidesOpen.mockClear();
  await act(async () => slidesController("t1")!.reload());
  await settle();
  opensWith("open sesame");
});

test("an_altered_protected_deck_says_why_it_is_not_opened", async () => {
  ipc.slidesOpen.mockRejectedValue(wireError("Altered"));
  await show();
  expect(screen.queryByTestId("password-prompt")).toBeNull();
  expect(screen.getByTestId("slides-failed").textContent).toContain(
    "changed or damaged after it was protected"
  );
});

test("a_password_is_set_only_when_typed_the_same_twice", async () => {
  await show();
  await act(async () => slidesController("t1")!.askPassword());
  type("Password", "one");
  type("Password again", "two");
  await click("Set password");
  expect(screen.getByRole("alert").textContent).toBe("The two passwords are not the same.");
  expect(ipc.slidesSetPassword).not.toHaveBeenCalled();
  type("Password again", "one");
  await click("Set password");
  expect(ipc.slidesSetPassword).toHaveBeenCalledWith(7, "one");
  expect(screen.queryByTestId("set-password")).toBeNull();
  expect(useTabs.getState().tabs[0]).toMatchObject({ dirty: true });
  expect(slidesController("t1")!.hasPassword()).toBe(true);
});

test("removing_the_password_marks_the_deck_changed", async () => {
  ipc.slidesOpen.mockResolvedValue(opened({ protected: true }));
  ipc.slidesSetPassword.mockResolvedValue({ protected: false, modified: true });
  await show();
  expect(slidesController("t1")!.hasPassword()).toBe(true);
  await act(async () => slidesController("t1")!.removePassword());
  await settle();
  expect(ipc.slidesSetPassword).toHaveBeenCalledWith(7, null);
  expect(slidesController("t1")!.hasPassword()).toBe(false);
  expect(useTabs.getState().tabs[0]).toMatchObject({ dirty: true });
});

const old = (over: Partial<SlidesOpened> = {}) =>
  opened({ converted: true, notCarried: [{ slide: 256, what: "a WordArt effect" }], ...over });

const changeSomething = async () => {
  await act(async () => slidesController("t1")!.removePassword());
  await settle();
};

test("an_old_deck_with_macros_is_offered_as_pptm", async () => {
  ipc.slidesOpen.mockResolvedValue(old({ macros: true }));
  await show(OLD);
  await changeSomething();
  await act(async () => docController("t1")!.save());
  await settle();
  expect(screen.getByLabelText<HTMLInputElement>("Path of the new file").value).toBe(
    "/home/a/lecture.pptm"
  );
});

test("saving_a_ppt_never_writes_the_original", async () => {
  ipc.slidesOpen.mockResolvedValue(old());
  await show(OLD);
  await changeSomething();
  await act(async () => docController("t1")!.save());
  await settle();
  expect(ipc.slidesSave).not.toHaveBeenCalled();
  const field = screen.getByLabelText<HTMLInputElement>("Path of the new file");
  expect(field.value).toBe(COPY.v);
  await click("Save");
  expect(ipc.slidesSave.mock.calls).toEqual([[7, [], { path: COPY, replace: false }]]);
  // The new file is the deck's own now, and a save writes it.
  await changeSomething();
  await act(async () => docController("t1")!.save());
  await settle();
  expect(ipc.slidesSave).toHaveBeenLastCalledWith(7, []);
});

test("an_old_deck_can_be_saved_before_anything_is_changed", async () => {
  ipc.slidesOpen.mockResolvedValue(old());
  await show(OLD);
  expect(docController("t1")!.canSave()).toBe(true);
});

test("closing_an_old_deck_writes_nothing_and_says_to_use_save_as", async () => {
  ipc.slidesOpen.mockResolvedValue(old());
  await show(OLD);
  await changeSomething();
  expect(docController("t1")!.closeRisk()).toMatchObject({ dirty: true, readOnly: true });
  let done = true;
  await act(async () => {
    done = await docController("t1")!.saveForClose();
  });
  expect(done).toBe(false);
  expect(ipc.slidesSave).not.toHaveBeenCalled();
  expect(useOps.getState().notice?.text).toContain("never written over");
});

test("an_old_deck_says_what_was_not_carried_over", async () => {
  ipc.slidesOpen.mockResolvedValue(old());
  await show(OLD);
  const notice = screen.getByTestId("slides-converted");
  expect(notice.textContent).toContain("The .ppt file is never written over");
  expect(notice.textContent).toContain("Slide 1: a WordArt effect");
});

const DECK = opened({
  slides: [
    { id: 256, name: "Title", hidden: false },
    { id: 257, name: "Plan", hidden: true },
    { id: 258, name: "End", hidden: false },
  ],
});

async function choose(label: string, value: string) {
  type(label, value);
  await settle();
}

async function exportPdfDialog() {
  ipc.slidesOpen.mockResolvedValue(DECK);
  await show();
  await act(async () => slidesController("t1")!.openOutput("pdf"));
}

const pdfChoice = {
  layout: "slides",
  perPage: 6,
  slides: undefined,
  hidden: false,
  frames: false,
  grey: false,
  paper: "a4",
};

test("export_as_pdf_writes_what_was_chosen_beside_the_deck", async () => {
  await exportPdfDialog();
  await choose("Layout", "handouts");
  await choose("Slides a page", "3");
  await choose("Which slides", "range");
  await choose("Slide numbers", "3,1-2,2");
  await click("Choose file…");
  expect(screen.getByLabelText<HTMLInputElement>("Path of the new file").value).toBe(
    "/home/a/talk.pdf"
  );
  await click("Save");
  expect(ipc.slidesExportPdf).toHaveBeenCalledWith(
    7,
    { ...pdfChoice, layout: "handouts", perPage: 3, slides: [256, 257, 258], hidden: true },
    { k: "Utf8", v: "/home/a/talk.pdf" },
    false,
    expect.any(Number)
  );
  expect(screen.queryByTestId("save-as-dialog")).toBeNull();
});

test("a_range_of_slides_that_are_not_there_is_refused_in_the_dialog", async () => {
  await exportPdfDialog();
  await choose("Which slides", "range");
  await choose("Slide numbers", "2-9");
  expect(screen.getByRole("alert").textContent).toBe(
    "Slide 9 does not exist. Slides run from 1 to 3."
  );
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Choose file…" }).disabled).toBe(
    true
  );
});

test("export_never_replaces_without_asking", async () => {
  there.add("/home/a/talk.pdf");
  await exportPdfDialog();
  await click("Choose file…");
  await click("Save");
  expect(ipc.slidesExportPdf).not.toHaveBeenCalled();
  await click("Replace");
  expect(ipc.slidesExportPdf.mock.calls.map((c) => c.slice(2, 4))).toEqual([
    [{ k: "Utf8", v: "/home/a/talk.pdf" }, true],
  ]);
});

test("a_file_that_appears_while_exporting_is_asked_about", async () => {
  ipc.slidesExportPdf.mockImplementation(async () => {
    there.add("/home/a/talk.pdf");
    throw wireError("Exists");
  });
  await exportPdfDialog();
  await click("Choose file…");
  await click("Save");
  expect(screen.getByRole("button", { name: "Replace" })).toBeTruthy();
});

async function exportAllPictures() {
  ipc.slidesOpen.mockResolvedValue(DECK);
  await show();
  await act(async () => slidesController("t1")!.openOutput("pictures"));
  await choose("Which slides", "all");
  await click("Choose file…");
  await click("Save");
}

test("pictures_of_several_slides_are_numbered_after_the_name_given", async () => {
  await exportAllPictures();
  // The hidden slide is left out, and the others keep their numbers.
  expect(ipc.slidesExportPicture.mock.calls.map((c) => c.slice(0, 5))).toEqual([
    [7, 256, { k: "Utf8", v: "/home/a/talk-1.png" }, 1920, false],
    [7, 258, { k: "Utf8", v: "/home/a/talk-3.png" }, 1920, false],
  ]);
});

test("pictures_are_not_written_over_files_that_are_there", async () => {
  there.add("/home/a/talk-3.png");
  await exportAllPictures();
  expect(ipc.slidesExportPicture).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toContain("talk-3.png");
});

async function printDialog() {
  await show();
  await act(async () => slidesController("t1")!.openOutput("print"));
  await click("Print");
}

test("print_hands_the_chosen_pages_to_the_portal", async () => {
  await printDialog();
  expect(ipc.slidesPrint).toHaveBeenCalledWith(7, pdfChoice, "talk.pptx");
  expect(screen.queryByTestId("slide-pages")).toBeNull();
  expect(useOps.getState().notice?.text).toBe("talk.pptx was sent to print.");
});

test("a_desktop_that_cannot_print_is_said", async () => {
  ipc.slidesPrint.mockRejectedValue(wireError("NoPrintPortal", "nothing provides a print dialog"));
  await printDialog();
  expect(useOps.getState().notice?.text).toContain("Not printed: nothing provides a print dialog");
});

// A document window has no main menu, so the slide's own menu offers these.
test("the_slides_menu_offers_export_print_and_the_password", async () => {
  await show();
  fireEvent.contextMenu(screen.getByTestId("slide-stage"));
  await settle();
  const offered = screen.getAllByRole("menuitem").map((m) => m.textContent);
  for (const label of ["Export as PDF…", "Export as pictures…", "Print…", "Set password…"]) {
    expect(offered.some((o) => o?.includes(label))).toBe(true);
  }
});

test("export_does_not_write_over_a_file_open_in_an_editor", async () => {
  there.add("/home/a/talk.pdf");
  ipc.docOpenElsewhere.mockResolvedValue({
    state: "elsewhere",
    location: { kind: "window", label: "doc-2" },
  });
  await exportPdfDialog();
  await click("Choose file…");
  await click("Save");
  await click("Replace");
  expect(ipc.slidesExportPdf).not.toHaveBeenCalled();
  expect(screen.getByTestId("open-elsewhere").textContent).toContain("talk.pdf is open");
});

test("the_answer_is_not_kept_after_closing", async () => {
  await show();
  // Opening a deck runs none of its macros.
  expect(ipc.slidesRunMacro).not.toHaveBeenCalled();
  allowMacros(7);
  cleanup();
  await settle();
  expect(macrosAllowed(7)).toBe(false);
});

test("an_export_goes_to_a_name_with_bytes_that_are_not_text", async () => {
  ipc.slidesExportPdf.mockResolvedValue({});
  ipc.slidesExportPicture.mockResolvedValue({});
  const named = (name: string): WirePath => ({ k: "Bytes", v: btoa(`/home/a/\xff${name}`) });
  const here = { kind: "tab" as const, window: "main", tab_id: "t1" };
  await exportPdf(here, 7, pdfChoice as PageChoice, named(".pdf"), null, 1);
  expect(ipc.slidesExportPdf).toHaveBeenCalledWith(7, pdfChoice, named(".pdf"), false, 1);
  const two = [
    { id: 256, number: 1 },
    { id: 257, number: 2 },
  ];
  await exportPictures(here, 7, two, 2, 800, "png", named(".png"), null, 2);
  expect(ipc.slidesExportPicture.mock.calls.map((c) => c[2])).toEqual([
    named("-1.png"),
    named("-2.png"),
  ]);
});
