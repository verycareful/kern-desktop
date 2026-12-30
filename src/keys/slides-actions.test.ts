// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { beforeEach, expect, test, vi } from "vitest";
import type { WirePath } from "../ipc";
import { registerSlides, type SlidesController } from "../slides/slides-controller";
import { inScope, SLIDE_KEYS_ATTR } from "./file-keys";
import { useTabs } from "../store/tabs";
import {
  currentContext,
  findDuplicateBindings,
  getAction,
  isEnabled,
  menuSections,
  runAction,
} from "./actions";

const p = (v: string): WirePath => ({ k: "Utf8", v });

const controller = (): SlidesController => ({
  zoomIn: vi.fn(),
  zoomOut: vi.fn(),
  zoomFit: vi.fn(),
  askGoToSlide: vi.fn(),
  step: vi.fn(),
  toggleStrip: vi.fn(),
  toggleNotes: vi.fn(),
  toggleGrid: vi.fn(),
  reload: vi.fn(),
  canReload: () => true,
  canView: () => true,
  openFind: vi.fn(),
  findStep: vi.fn(),
  text: () => null,
  picked: () => false,
  typing: () => false,
  canEdit: () => false,
  undoName: () => null,
  redoName: () => null,
  openReplace: vi.fn(),
  openLink: vi.fn(),
  openTable: vi.fn(),
  togglePanel: vi.fn(),
  openRich: vi.fn(),
  focusTool: vi.fn(),
  slide: vi.fn(),
  canSlide: vi.fn(() => true),
  present: vi.fn(),
  askPassword: vi.fn(),
  openOutput: vi.fn(),
  removePassword: vi.fn(),
  hasPassword: vi.fn(() => false),
  openShapes: vi.fn(),
  openTextSettings: vi.fn(),
  openCustomShows: vi.fn(),
  openCrop: vi.fn(),
});

const IDS = [
  "slides.zoomIn",
  "slides.zoomOut",
  "slides.zoomFit",
  "slides.goToSlide",
  "slides.next",
  "slides.previous",
  "slides.strip.toggle",
  "slides.notes.toggle",
  "slides.find",
  "slides.findNext",
  "slides.findPrevious",
  "slides.reload",
];

beforeEach(() => useTabs.setState({ tabs: [], activeId: null }));

const openDeck = () => {
  useTabs.getState().openDoc(p("/a/talk.pptx"), "slides");
  return useTabs.getState().activeId as string;
};

test("f5_shows_the_deck_from_the_start_and_shift_f5_from_this_slide", () => {
  useTabs.getState().openDoc(p("/a/talk.pptx"), "slides");
  const id = useTabs.getState().activeId as string;
  const c = controller();
  const off = registerSlides(id, c);
  expect(getAction("slides.show.start")!.keys).toEqual(["F5"]);
  expect(getAction("slides.show.current")!.keys).toEqual(["Shift+F5"]);
  runAction(getAction("slides.show.start")!, currentContext());
  runAction(getAction("slides.show.current")!, currentContext());
  expect(c.present).toHaveBeenNthCalledWith(1, "start");
  expect(c.present).toHaveBeenNthCalledWith(2, "current");
  expect(findDuplicateBindings()).toEqual([]);
  off();
});

test("the_deck_actions_run_on_the_viewer_of_the_active_deck", () => {
  const id = openDeck();
  const c = controller();
  const off = registerSlides(id, c);
  for (const action of IDS) runAction(getAction(action), currentContext());
  expect(c.zoomIn).toHaveBeenCalledTimes(1);
  expect(c.zoomOut).toHaveBeenCalledTimes(1);
  expect(c.zoomFit).toHaveBeenCalledTimes(1);
  expect(c.askGoToSlide).toHaveBeenCalledTimes(1);
  expect(c.step).toHaveBeenNthCalledWith(1, 1);
  expect(c.step).toHaveBeenNthCalledWith(2, -1);
  expect(c.toggleStrip).toHaveBeenCalledTimes(1);
  expect(c.toggleNotes).toHaveBeenCalledTimes(1);
  expect(c.openFind).toHaveBeenCalledTimes(1);
  expect(c.findStep).toHaveBeenNthCalledWith(1, 1);
  expect(c.findStep).toHaveBeenNthCalledWith(2, -1);
  expect(c.reload).toHaveBeenCalledTimes(1);
  off();
});

test("a_deck_menu_lists_its_actions_and_not_the_pdf_ones_that_share_their_keys", () => {
  const id = openDeck();
  registerSlides(id, controller());
  const tab = useTabs.getState().tabs.find((t) => t.id === id)!;
  const listed = menuSections(tab).flatMap((s) => s.actions.map((a) => a.id));
  expect(listed).toEqual(expect.arrayContaining(IDS));
  for (const shared of ["pdf.zoomIn", "pdf.zoomFit", "pdf.find", "pdf.goToPage", "pdf.reload"]) {
    expect(listed).not.toContain(shared);
  }
});

test("deck_actions_are_off_for_other_documents_and_share_keys_with_no_one_else", () => {
  useTabs.getState().openDoc(p("/a/book.pdf"), "pdf");
  registerSlides(useTabs.getState().activeId as string, controller());
  for (const id of IDS) expect(isEnabled(getAction(id), currentContext()), id).toBe(false);
  expect(findDuplicateBindings()).toEqual([]);
});

const TEXT_IDS = [
  "slides.undo",
  "slides.redo",
  "slides.replace",
  ...[
    "selectAll",
    "bold",
    "italic",
    "underline",
    "strike",
    "superscript",
    "subscript",
    "baseline",
    "larger",
    "smaller",
    "font",
    "size",
    "colour",
    "highlight",
    "noHighlight",
    "alignLeft",
    "alignCenter",
    "alignRight",
    "justify",
    "bullets",
    "numbering",
    "indent",
    "outdent",
    "spacing100",
    "spacing150",
    "spacing200",
    "copyFormat",
    "pasteFormat",
    "link",
    "settings",
    "unlink",
  ].map((id) => `slides.text.${id}`),
];

test("the_slide_keys_leave_every_other_field_its_own", () => {
  const slide = document.createElement("textarea");
  slide.setAttribute(SLIDE_KEYS_ATTR, "true");
  const find = document.createElement("input");
  expect(inScope("slide", slide)).toBe(true);
  expect(inScope("slide", document.body)).toBe(true);
  expect(inScope("slide", find)).toBe(false);
  for (const id of TEXT_IDS) expect(getAction(id).scope, id).toBe("slide");
});

test("every_text_action_has_a_menu_entry_or_shortcut", () => {
  const id = openDeck();
  registerSlides(id, controller());
  const tab = useTabs.getState().tabs.find((t) => t.id === id)!;
  const listed = menuSections(tab).flatMap((s) => s.actions.map((a) => a.id));
  expect(listed).toEqual(expect.arrayContaining(TEXT_IDS));
  // Nothing of the table's deck actions is left out of this list.
  expect(listed.filter((a) => a.startsWith("slides.text."))).toEqual(
    TEXT_IDS.filter((a) => a.startsWith("slides.text."))
  );
  expect(findDuplicateBindings()).toEqual([]);
});

test("rehearsing starts a timed show and custom shows open their dialog", () => {
  openDeck();
  const id = useTabs.getState().activeId as string;
  const c = { ...controller(), canEdit: () => true };
  const off = registerSlides(id, c);
  runAction(getAction("slides.show.rehearse")!, currentContext());
  expect(c.present).toHaveBeenCalledWith("start", false, { rehearse: true });
  runAction(getAction("slides.show.custom")!, currentContext());
  expect(c.openCustomShows).toHaveBeenCalledTimes(1);
  off();
});
