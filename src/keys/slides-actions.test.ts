// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { beforeEach, expect, test, vi } from "vitest";
import type { WirePath } from "../ipc";
import { registerSlides, type SlidesController } from "../slides/slides-controller";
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
  reload: vi.fn(),
  canReload: () => true,
  canView: () => true,
  openFind: vi.fn(),
  findStep: vi.fn(),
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
