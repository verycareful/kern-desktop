// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { fireEvent, render } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";

vi.mock("../ipc", async (orig) => ({
  ...(await orig<typeof import("../ipc")>()),
  settingsSet: vi.fn(),
}));
import { settingsSet, type WirePath } from "../ipc";
import { markdownViewOf } from "../editor/markdown-view";
import { openPreviewFind, registerMarkdownFind, usePreviewFind } from "../editor/preview-find";
import { useViewSettings } from "../files/view-settings";
import { DEFAULT_PANELS } from "../pdf/panel-placement";
import { registerPdf } from "../pdf/pdf-controller";
import { testController } from "../pdf/test-doc";
import { holdersOf, whereOf } from "../settings/keys-model";
import { activeTab, useTabs } from "../store/tabs";
import {
  actionsOverlap,
  currentContext,
  findDuplicateBindings,
  getAction,
  isEnabled,
  menuSections,
  runAction,
} from "./actions";
import { useBinds } from "./binds";
import { useShortcuts } from "./useShortcuts";

const p = (v: string): WirePath => ({ k: "Utf8", v });
const VIEWS = ["editor.markdown.edit", "editor.markdown.preview", "editor.markdown.split"];

beforeEach(() => {
  useTabs.setState({ tabs: [], activeId: null });
  useBinds.setState({ loaded: true, overrides: {}, error: null });
  useViewSettings.setState({ pdfLayout: "scroll", pdfGridAcross: 4, pdfPanels: DEFAULT_PANELS });
  vi.mocked(settingsSet).mockReset();
});

const open = (path: string, format?: "pdf") => {
  useTabs.getState().openDoc(p(path), format);
  return useTabs.getState().activeId as string;
};

function Host() {
  useShortcuts();
  return <div data-testid="host" />;
}

test("the_views_are_on_ctrl_alt_1_to_3_and_share_them_with_the_pdf_layouts_only", () => {
  expect(VIEWS.map((id) => getAction(id).keys)).toEqual([
    ["Ctrl+Alt+1"],
    ["Ctrl+Alt+2"],
    ["Ctrl+Alt+3"],
  ]);
  expect(findDuplicateBindings()).toEqual([]);
  expect(actionsOverlap(getAction("editor.markdown.edit"), getAction("pdf.layout.scroll"))).toBe(
    false
  );
  // Settings names no clash between the two, and says where each is in force.
  expect(holdersOf("Ctrl+Alt+1", getAction("editor.markdown.edit"), {})).toEqual([]);
  expect(whereOf(getAction("editor.markdown.edit"))).toBe("Markdown documents");
  expect(whereOf(getAction("pdf.layout.scroll"))).toBe("PDF documents");
});

test("each_view_is_chosen_for_the_tab_and_marked_in_the_menu", () => {
  const id = open("/a/notes.md");
  expect(markdownViewOf(activeTab(useTabs.getState()))).toBe("split");
  expect(getAction("editor.markdown.split").checked?.()).toBe(true);
  runAction(getAction("editor.markdown.preview"), currentContext());
  expect(markdownViewOf(useTabs.getState().tabs.find((t) => t.id === id))).toBe("preview");
  expect(getAction("editor.markdown.preview").checked?.()).toBe(true);
  expect(getAction("editor.markdown.split").checked?.()).toBe(false);
  const view = menuSections(activeTab(useTabs.getState())).find((s) => s.title === "View")!;
  const ids = view.actions.map((a) => a.id);
  expect(ids).toEqual(expect.arrayContaining(VIEWS));
  expect(ids.some((i) => i.startsWith("pdf.layout."))).toBe(false);
});

test("the_views_are_off_and_out_of_the_menu_for_other_documents", () => {
  open("/a/notes.txt");
  for (const id of VIEWS) expect(isEnabled(getAction(id), currentContext()), id).toBe(false);
  const textMenu = menuSections(activeTab(useTabs.getState())).flatMap((s) => s.actions);
  expect(textMenu.some((a) => VIEWS.includes(a.id))).toBe(false);
  open("/a/book.pdf", "pdf");
  const pdfMenu = menuSections(activeTab(useTabs.getState())).flatMap((s) => s.actions);
  expect(pdfMenu.some((a) => VIEWS.includes(a.id))).toBe(false);
  expect(pdfMenu.some((a) => a.id === "pdf.layout.scroll")).toBe(true);
});

test("the_shared_keys_run_the_view_in_a_markdown_tab_and_the_layout_in_a_pdf", () => {
  const { getByTestId } = render(<Host />);
  const md = open("/a/notes.md");
  fireEvent.keyDown(getByTestId("host"), { key: "1", ctrlKey: true, altKey: true });
  expect(markdownViewOf(useTabs.getState().tabs.find((t) => t.id === md))).toBe("edit");
  expect(settingsSet).not.toHaveBeenCalled();

  const pdf = open("/a/book.pdf", "pdf");
  const off = registerPdf(pdf, testController());
  fireEvent.keyDown(getByTestId("host"), { key: "2", ctrlKey: true, altKey: true });
  expect(settingsSet).toHaveBeenCalledWith({ pdf_layout: "single" });
  expect(markdownViewOf(useTabs.getState().tabs.find((t) => t.id === md))).toBe("edit");
  off();
});

test("ctrl_f_and_f3_in_a_markdown_tab_are_its_find_and_not_the_pdfs", async () => {
  const { getByTestId } = render(<Host />);
  const md = open("/a/notes.md");
  usePreviewFind.setState({ byTab: {} });
  const find = vi.fn();
  const handle = {
    find: vi.fn(async () => ({ total: 2 })),
    findStep: vi.fn(async () => ({ current: 1, total: 2 })),
    findClear: vi.fn(async () => undefined),
  };
  const off = registerMarkdownFind(md, { preview: () => handle as never, find });
  fireEvent.keyDown(getByTestId("host"), { key: "f", ctrlKey: true });
  expect(find).toHaveBeenCalledTimes(1);
  // F3 moves through the preview's matches only while its find bar is open.
  expect(isEnabled(getAction("editor.markdown.findNext"), currentContext())).toBe(false);
  openPreviewFind(md);
  usePreviewFind.setState((s) => ({ byTab: { [md]: { ...s.byTab[md]!, total: 2, query: "k" } } }));
  expect(isEnabled(getAction("editor.markdown.findNext"), currentContext())).toBe(true);
  fireEvent.keyDown(getByTestId("host"), { key: "F3", shiftKey: true });
  await Promise.resolve();
  expect(handle.findStep).toHaveBeenCalledWith(-1);
  expect(getAction("pdf.find").docKind).toBe("pdf");
  expect(findDuplicateBindings()).toEqual([]);
  off();
});
