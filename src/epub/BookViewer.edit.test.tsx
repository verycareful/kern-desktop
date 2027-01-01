// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import type { BookBlock, BookChanged, BookOpened, WireEntry, WirePath } from "../ipc";

const ipc = vi.hoisted(() => ({
  epubOpen: vi.fn(),
  epubClose: vi.fn(),
  epubBlocks: vi.fn(),
  epubEdit: vi.fn(),
  epubUndo: vi.fn(),
  epubRedo: vi.fn(),
  epubSave: vi.fn(),
  epubFind: vi.fn(),
  epubReplace: vi.fn(),
  spellCheck: vi.fn(),
  spellSuggest: vi.fn(),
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

import { docController } from "../editor/doc-controller";
import { useViewSettings } from "../files/view-settings";
import { useOps } from "../ops/useOps";
import { useTabs } from "../store/tabs";
import { bookController } from "./book-controller";
import { select, textOf } from "./book-text";
import { useBookView } from "./book-view";
import { BookViewer } from "./BookViewer";

const p = (v: string): WirePath => ({ k: "Utf8", v });
const FILE = p("/home/a/tales.epub");
const ENTRY = { kind: "file", len: 10, modified_ms: 1000 } as WireEntry;

const block = (text: string, bold = false): BookBlock => ({
  kind: "paragraph",
  level: null,
  text,
  runs: [
    {
      text,
      bold,
      italic: false,
      underline: false,
      strike: false,
      superscript: false,
      subscript: false,
      code: false,
      link: null,
    },
  ],
  rtl: null,
  list: null,
  quote: false,
  cell: null,
  picture: null,
  anchors: [],
});

const one = { id: "c1", title: "One", linear: true, path: "one.xhtml" };
const two = { id: "c2", title: "Two", linear: true, path: "two.xhtml" };

const opened: BookOpened = {
  handle: 3,
  title: "Tales",
  authors: [],
  language: "en",
  rightToLeft: false,
  chapters: [one, two],
  contents: [],
  canUndo: false,
  canRedo: false,
  modified: false,
};

const changed = (over: Partial<BookChanged> = {}): BookChanged => ({
  chapters: ["c1"],
  structure: false,
  metadata: false,
  added: null,
  canUndo: true,
  canRedo: false,
  modified: true,
  ...over,
});

let blocks: BookBlock[];

beforeEach(() => {
  vi.clearAllMocks();
  blocks = [block("Alpha"), block("Beta")];
  useOps.setState({ notice: null });
  useBookView.setState({ byTab: {} });
  useViewSettings.setState({ loaded: true, spelling: true, spellingLanguage: "en-GB" });
  ipc.spellCheck.mockResolvedValue([]);
  ipc.spellSuggest.mockResolvedValue([]);
  useTabs.setState({
    tabs: [{ id: "t1", kind: "doc", path: FILE, dirty: false, format: "epub" }],
    activeId: "t1",
  });
  ipc.epubOpen.mockResolvedValue(opened);
  ipc.epubClose.mockResolvedValue({ closed: true });
  ipc.epubBlocks.mockImplementation(() => Promise.resolve({ blocks }));
  ipc.epubEdit.mockResolvedValue(changed());
  ipc.epubSave.mockResolvedValue({ saved: true, asks: [], modified: false });
  ipc.docOpened.mockResolvedValue({ readOnly: null });
  ipc.docClosed.mockResolvedValue(undefined);
  ipc.on.mockResolvedValue(() => undefined);
  ipc.entryOf.mockResolvedValue(ENTRY);
  ipc.watchDir.mockResolvedValue({ id: 1 });
  ipc.unwatchDir.mockResolvedValue(undefined);
  ipc.recentTouch.mockResolvedValue(undefined);
  ipc.placeGet.mockResolvedValue({});
  ipc.placePut.mockResolvedValue(undefined);
});

const settle = () => act(async () => undefined);
const controller = () => bookController("t1")!;
const paragraph = (n: number) =>
  screen.getByRole("article").querySelector<HTMLElement>(`[data-block="${n}"]`)!;

const edit = async () => {
  render(<BookViewer tabId="t1" path={FILE} active />);
  await waitFor(() => expect(ipc.epubBlocks).toHaveBeenCalled());
  await settle();
  await act(async () => controller().toggleEditing());
};

const type = async (n: number, text: string) => {
  const element = paragraph(n);
  element.textContent = text;
  await act(async () => void fireEvent.input(element));
};

const press = async (n: number, at: number, key: string) => {
  await act(async () => select(paragraph(n), at));
  await act(async () => void fireEvent.keyDown(paragraph(n), { key }));
  await settle();
};

test("the_text_can_be_typed_in_only_while_editing", async () => {
  render(<BookViewer tabId="t1" path={FILE} active />);
  await waitFor(() => expect(ipc.epubBlocks).toHaveBeenCalled());
  await settle();
  expect(paragraph(0).getAttribute("contenteditable")).toBeNull();
  await act(
    async () => void fireEvent.click(screen.getByRole("button", { name: "Edit the book" }))
  );
  expect(paragraph(0).getAttribute("contenteditable")).toBe("plaintext-only");
});

test("typed_text_is_sent_and_the_book_is_then_unsaved", async () => {
  await edit();
  await type(0, "Alpha!");
  expect(ipc.epubEdit).toHaveBeenCalledWith(3, {
    type: "setText",
    chapter: "c1",
    block: 0,
    text: "Alpha!",
  });
  expect(useTabs.getState().tabs[0]).toMatchObject({ dirty: true });
  // The page holds what was typed: the chapter is not read again under the caret.
  expect(ipc.epubBlocks).toHaveBeenCalledTimes(1);
});

test("a_save_waits_for_what_is_being_typed", async () => {
  await edit();
  let answer!: (a: BookChanged) => void;
  ipc.epubEdit.mockReturnValueOnce(new Promise((done) => (answer = done)));
  await type(0, "A");
  await type(0, "Ab");
  expect(docController("t1")!.closeRisk()).toMatchObject({ dirty: true });
  await act(async () => docController("t1")!.save());
  expect(ipc.epubSave).not.toHaveBeenCalled();
  await act(async () => answer(changed()));
  await settle();
  // What was typed while the first request was away goes as one, before the save.
  expect(ipc.epubEdit).toHaveBeenLastCalledWith(3, expect.objectContaining({ text: "Ab" }));
  expect(ipc.epubSave).toHaveBeenCalledTimes(1);
  expect(ipc.epubEdit.mock.invocationCallOrder[1]!).toBeLessThan(
    ipc.epubSave.mock.invocationCallOrder[0]!
  );
});

test("text_the_book_cannot_hold_is_told_and_keeps_the_tab_open", async () => {
  await edit();
  let refuse!: (e: unknown) => void;
  ipc.epubEdit.mockReturnValueOnce(new Promise((_, no) => (refuse = no)));
  await type(0, "Alpha!");
  let closes: boolean | undefined;
  await act(
    async () =>
      void docController("t1")!
        .saveForClose()
        .then((ok) => (closes = ok))
  );
  await act(async () =>
    refuse({ kind: "NoPlace", message: "no safe place", path: null, details: null })
  );
  await settle();
  expect(closes).toBe(false);
  expect(useOps.getState().notice?.text).toContain("What you typed was not kept");
  // The page shows what the book holds again.
  expect(textOf(paragraph(0))).toBe("Alpha");
});

test("enter_splits_at_the_caret_and_the_caret_follows", async () => {
  await edit();
  ipc.epubEdit.mockImplementationOnce(() => {
    blocks = [block("Al"), block("pha"), block("Beta")];
    return Promise.resolve(changed({ caret: { block: 1, offset: 0 } }));
  });
  await press(0, 2, "Enter");
  expect(ipc.epubEdit).toHaveBeenCalledWith(3, {
    type: "split",
    chapter: "c1",
    block: 0,
    at: 2,
  });
  expect(paragraph(1).textContent).toBe("pha");
  expect(window.getSelection()!.anchorNode!.parentElement!.closest("[data-block]")).toBe(
    paragraph(1)
  );
});

test("backspace_at_a_start_joins_and_delete_at_an_end_joins_the_next", async () => {
  await edit();
  await press(0, 0, "Backspace");
  expect(ipc.epubEdit).not.toHaveBeenCalled();
  await press(1, 0, "Backspace");
  expect(ipc.epubEdit).toHaveBeenLastCalledWith(3, { type: "join", chapter: "c1", block: 1 });
  await press(0, 5, "Delete");
  expect(ipc.epubEdit).toHaveBeenLastCalledWith(3, { type: "join", chapter: "c1", block: 1 });
  expect(ipc.epubEdit).toHaveBeenCalledTimes(2);
});

test("bold_is_turned_on_and_off_for_the_selection", async () => {
  await edit();
  await act(async () => select(paragraph(0), 1, 3));
  await act(async () => controller().format("bold"));
  expect(ipc.epubEdit).toHaveBeenLastCalledWith(3, {
    type: "format",
    chapter: "c1",
    block: 0,
    from: 1,
    to: 3,
    style: "bold",
    on: true,
  });
  blocks = [block("Alpha", true)];
  await act(async () => controller().setKind(2));
  await settle();
  await act(async () => select(paragraph(0), 0, 5));
  await act(async () => controller().format("bold"));
  expect(ipc.epubEdit).toHaveBeenLastCalledWith(3, expect.objectContaining({ on: false }));
});

test("chapter_moves_undo", async () => {
  await edit();
  ipc.epubEdit.mockResolvedValueOnce(changed({ structure: true, chapterList: [two, one] }));
  await act(async () => controller().moveChapter(1));
  await settle();
  expect(ipc.epubEdit).toHaveBeenCalledWith(3, { type: "moveChapter", chapter: "c1", to: 1 });
  const order = () =>
    Array.from(
      screen.getByRole("navigation", { name: "Chapters" }).querySelectorAll("li"),
      (li) => li.textContent
    );
  expect(order()).toEqual(["Two", "One"]);
  ipc.epubUndo.mockResolvedValueOnce(
    changed({ structure: true, chapterList: [one, two], canUndo: false, canRedo: true })
  );
  expect(controller().canUndo()).toBe(true);
  await act(async () => controller().undo());
  await settle();
  expect(order()).toEqual(["One", "Two"]);
  expect(controller().canRedo()).toBe(true);
});

test("an_added_chapter_is_shown_and_the_last_one_is_not_deleted", async () => {
  await edit();
  await act(async () => controller().addChapter());
  fireEvent.change(screen.getByLabelText("Chapter title"), { target: { value: " New " } });
  const three = { id: "c3", title: "New", linear: true, path: "three.xhtml" };
  ipc.epubEdit.mockResolvedValueOnce(
    changed({ chapters: ["c3"], structure: true, added: "c3", chapterList: [one, three, two] })
  );
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Add" })));
  await settle();
  expect(ipc.epubEdit).toHaveBeenCalledWith(3, { type: "addChapter", at: 1, title: "New" });
  expect(ipc.epubBlocks).toHaveBeenLastCalledWith(3, "c3");
  ipc.epubEdit.mockResolvedValueOnce(
    changed({ chapters: [], structure: true, chapterList: [one] })
  );
  await act(async () => controller().deleteChapter());
  await settle();
  expect(ipc.epubBlocks).toHaveBeenLastCalledWith(3, "c1");
  expect(controller().canDeleteChapter()).toBe(false);
});

const match = (chapter: string, n: number, from: number, to: number) => ({
  chapter,
  block: n,
  from,
  to,
});

const ask = async (query: string) => {
  fireEvent.change(screen.getByLabelText("Find"), { target: { value: query } });
  await act(async () => void fireEvent.keyDown(screen.getByLabelText("Find"), { key: "Enter" }));
  await settle();
};

test("find_goes_through_the_matches_of_the_whole_book", async () => {
  await edit();
  ipc.epubFind.mockResolvedValue({ matches: [match("c1", 1, 0, 2), match("c2", 0, 0, 2)] });
  await act(async () => controller().openFind(false));
  await ask("Be");
  expect(ipc.epubFind).toHaveBeenCalledWith(3, "Be", false, false);
  expect(screen.getByRole("search").textContent).toContain("1 of 2");
  await act(async () => controller().findStep(1));
  await settle();
  expect(screen.getByRole("search").textContent).toContain("2 of 2");
  expect(ipc.epubBlocks).toHaveBeenLastCalledWith(3, "c2");
  await act(async () => controller().findStep(1));
  await settle();
  expect(screen.getByRole("search").textContent).toContain("1 of 2");
});

test("replace_changes_the_match_in_view_and_replace_all_every_one", async () => {
  await edit();
  const matches = [match("c1", 0, 0, 2), match("c1", 1, 0, 2)];
  ipc.epubFind.mockResolvedValue({ matches });
  ipc.epubReplace.mockResolvedValue(changed());
  await act(async () => controller().openFind(true));
  fireEvent.change(screen.getByLabelText("Replace with"), { target: { value: "Zo" } });
  await ask("Al");
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Replace" })));
  await settle();
  expect(ipc.epubReplace).toHaveBeenLastCalledWith(3, [matches[0]], "Zo");
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Replace all" })));
  await settle();
  expect(ipc.epubReplace).toHaveBeenLastCalledWith(3, matches, "Zo");
  expect(screen.getByRole("search").textContent).toContain("Replaced 2");
});

test("an_unknown_word_is_offered_its_spellings", async () => {
  // "Beta" starts after "Alpha" and the two breaks between the blocks.
  ipc.spellCheck.mockResolvedValue([{ from: 7, to: 11, word: "Beta" }]);
  ipc.spellSuggest.mockResolvedValue(["Better"]);
  await edit();
  await waitFor(() => expect(ipc.spellCheck).toHaveBeenCalled(), { timeout: 2000 });
  expect(ipc.spellCheck).toHaveBeenCalledWith("Alpha\n\nBeta", "en", false);
  await settle();
  await act(async () => select(paragraph(1), 2));
  await act(async () => void fireEvent.contextMenu(paragraph(1)));
  await act(async () => void fireEvent.click(screen.getByRole("menuitem", { name: "Better" })));
  await settle();
  expect(ipc.epubEdit).toHaveBeenCalledWith(3, {
    type: "setText",
    chapter: "c1",
    block: 1,
    text: "Better",
  });
});

test("book_details_write_only_what_was_changed", async () => {
  await edit();
  await act(async () => controller().details());
  expect(screen.getByLabelText("Title")).toHaveProperty("value", "Tales");
  fireEvent.change(screen.getByLabelText("Authors, one on each line"), {
    target: { value: "Ada Lovelace\n\n Mary Shelley " },
  });
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Save" })));
  await settle();
  expect(ipc.epubEdit).toHaveBeenCalledWith(3, {
    type: "setMetadata",
    authors: ["Ada Lovelace", "Mary Shelley"],
  });
});

test("the_headings_of_the_chapter_in_view_are_listed_under_it", async () => {
  blocks = [
    { ...block("One"), kind: "heading", level: 1 },
    block("Alpha"),
    { ...block("The road"), kind: "heading", level: 2 },
  ];
  await edit();
  const contents = screen.getByRole("navigation", { name: "Chapters" });
  // The chapter's own title is not listed a second time.
  expect(within(contents).getAllByRole("button", { name: "One" })).toHaveLength(1);
  const heading = within(contents).getByRole("button", { name: "The road" });
  const target = paragraph(2);
  target.scrollIntoView = vi.fn();
  fireEvent.click(heading);
  expect(target.scrollIntoView).toHaveBeenCalled();
});

const linked = () => {
  const link = block("See two");
  link.runs[0]!.link = "two.xhtml#sec";
  ipc.epubOpen.mockResolvedValue({
    ...opened,
    chapters: [
      { ...one, path: "OEBPS/one.xhtml" },
      { ...two, path: "OEBPS/two.xhtml" },
    ],
    contents: [{ title: "The road", chapter: "c2", anchor: "sec", level: 2 }],
  });
  ipc.epubBlocks.mockImplementation((_handle: number, chapter: string) =>
    Promise.resolve({
      blocks: chapter === "c1" ? [link] : [block("Alpha"), { ...block("Beta"), anchors: ["sec"] }],
    })
  );
};

const arrivesAtBeta = async (press: () => HTMLElement) => {
  const scrolled: string[] = [];
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolled.push(this.textContent ?? "");
  };
  linked();
  render(<BookViewer tabId="t1" path={FILE} active />);
  await waitFor(() => expect(screen.getByText("See two")).toBeTruthy());
  await act(async () => void fireEvent.click(press()));
  await waitFor(() => expect(scrolled).toContain("Beta"));
};

test("a_link_inside_the_book_goes_to_the_place_it_names", async () => {
  await arrivesAtBeta(() => screen.getByText("See two"));
});

test("the_book_s_own_contents_are_listed_and_followed", async () => {
  await arrivesAtBeta(() => screen.getByRole("button", { name: "The road" }));
});
