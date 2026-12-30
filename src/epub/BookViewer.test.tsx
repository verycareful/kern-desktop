// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { BookBlock, BookOpened, BookRun, WireEntry, WireError, WirePath } from "../ipc";

const ipc = vi.hoisted(() => ({
  epubOpen: vi.fn(),
  epubClose: vi.fn(),
  epubBlocks: vi.fn(),
  epubImage: vi.fn(),
  epubSave: vi.fn(),
  docOpened: vi.fn(),
  docClosed: vi.fn(),
  docOpenElsewhere: vi.fn(),
  on: vi.fn(),
  entryOf: vi.fn(),
  watchDir: vi.fn(),
  unwatchDir: vi.fn(),
  recentTouch: vi.fn(),
  placeGet: vi.fn(),
  placePut: vi.fn(),
  openUrl: vi.fn(),
  settingsGet: vi.fn(),
}));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));

import { docController } from "../editor/doc-controller";
import { useOps } from "../ops/useOps";
import { useLinkPrompt } from "../pdf/pdf-link-prompt";
import { useTabs } from "../store/tabs";
import { bookController } from "./book-controller";
import { useBookView } from "./book-view";
import { BookViewer } from "./BookViewer";

const p = (v: string): WirePath => ({ k: "Utf8", v });
const FILE = p("/home/a/tales.epub");
const ENTRY = { kind: "file", len: 10, modified_ms: 1000 } as WireEntry;

const run = (text: string, over: Partial<BookRun> = {}): BookRun => ({
  text,
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  superscript: false,
  subscript: false,
  code: false,
  link: null,
  ...over,
});

const block = (runs: BookRun[], over: Partial<BookBlock> = {}): BookBlock => ({
  kind: "paragraph",
  level: null,
  text: runs.map((r) => r.text).join(""),
  runs,
  rtl: null,
  list: null,
  quote: false,
  cell: null,
  picture: null,
  anchors: [],
  ...over,
});

const say = (text: string, over: Partial<BookBlock> = {}) => block([run(text)], over);

const opened: BookOpened = {
  handle: 3,
  title: "Tales",
  authors: ["A. Writer"],
  language: "en-GB",
  rightToLeft: false,
  chapters: [
    { id: "c1", title: "The start", linear: true, path: "c1.xhtml" },
    { id: "c2", title: "", linear: true, path: "c2.xhtml" },
  ],
  contents: [],
  canUndo: false,
  canRedo: false,
  modified: false,
};

let chapters: Record<string, BookBlock[]>;

beforeEach(() => {
  vi.clearAllMocks();
  chapters = { c1: [say("Once")], c2: [say("Twice")] };
  useOps.setState({ notice: null });
  useBookView.setState({ byTab: {} });
  useLinkPrompt.setState({ byTab: {} });
  useTabs.setState({
    tabs: [{ id: "t1", kind: "doc", path: FILE, dirty: false, format: "epub" }],
    activeId: "t1",
  });
  ipc.epubOpen.mockResolvedValue(opened);
  ipc.epubClose.mockResolvedValue({ closed: true });
  ipc.epubBlocks.mockImplementation((_: number, id: string) =>
    Promise.resolve({ blocks: chapters[id] ?? [] })
  );
  ipc.docOpened.mockResolvedValue({ readOnly: null });
  ipc.docClosed.mockResolvedValue(undefined);
  ipc.on.mockResolvedValue(() => undefined);
  ipc.entryOf.mockResolvedValue(ENTRY);
  ipc.watchDir.mockResolvedValue({ id: 1 });
  ipc.unwatchDir.mockResolvedValue(undefined);
  ipc.recentTouch.mockResolvedValue(undefined);
  ipc.placeGet.mockResolvedValue({});
  ipc.placePut.mockResolvedValue(undefined);
  ipc.openUrl.mockResolvedValue(undefined);
  ipc.settingsGet.mockResolvedValue({ terminal: null });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const show = async () => {
  const view = render(<BookViewer tabId="t1" path={FILE} active />);
  await waitFor(() => expect(ipc.epubBlocks).toHaveBeenCalled());
  await act(async () => undefined);
  return view;
};

test("markup_in_a_book_is_text_never_html", async () => {
  const hostile = '<img src=x onerror="alert(1)"><script>alert(2)</script>';
  chapters.c1 = [
    say(hostile),
    say(hostile, { kind: "heading", level: 2 }),
    say(hostile, { kind: "listItem", list: { level: 0, ordered: false } }),
    block([run(hostile, { bold: true })], {
      kind: "tableCell",
      cell: { table: 0, row: 0, column: 0, header: false },
    }),
    block([], { kind: "picture", picture: { entry: null, alt: hostile } }),
  ];
  const { container } = await show();
  const page = screen.getByRole("article");
  expect(container.querySelectorAll("script, img, iframe, [onerror]")).toHaveLength(0);
  expect(page.querySelector("p[data-block='0']")!.textContent).toBe(hostile);
  expect(page.querySelector("h2")!.textContent).toBe(hostile);
  expect(page.querySelector("li")!.textContent).toBe(hostile);
  expect(page.querySelector("td strong")!.textContent).toBe(hostile);
  expect(page.querySelector("figcaption")!.textContent).toBe(hostile);
});

test("a_web_link_asks_first", async () => {
  chapters.c1 = [block([run("see "), run("this", { link: "https://example.org/a" })])];
  await show();
  const link = screen.getByRole("link", { name: "this" });
  // No address the page could follow by itself.
  expect(link.getAttribute("href")).toBeNull();
  await act(async () => void fireEvent.click(link));
  expect(ipc.openUrl).not.toHaveBeenCalled();
  expect(screen.getByTestId("link-address").textContent).toBe("https://example.org/a");
  expect(screen.getByTestId("link-prompt").textContent).toContain("This book");
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Open" })));
  expect(ipc.openUrl).toHaveBeenCalledWith("https://example.org/a", undefined);
});

test("a_link_inside_the_book_or_to_a_file_is_not_followed", async () => {
  chapters.c1 = [
    block([run("here", { link: "chapter2.xhtml#x" }), run(" there", { link: "file:///etc" })]),
  ];
  await show();
  for (const link of screen.getAllByRole("link")) {
    useOps.setState({ notice: null });
    await act(async () => void fireEvent.keyDown(link, { key: "Enter" }));
    expect(useOps.getState().notice).not.toBeNull();
  }
  expect(screen.queryByTestId("link-prompt")).toBeNull();
  expect(ipc.openUrl).not.toHaveBeenCalled();
});

test("the_chapters_are_listed_and_each_is_read_when_shown", async () => {
  await show();
  expect(screen.getByRole("article").textContent).toBe("Once");
  expect(useBookView.getState().byTab.t1).toMatchObject({ chapter: 0, chapters: 2 });
  // A chapter the contents do not name is named by its place.
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Chapter 2" })));
  expect(ipc.epubBlocks).toHaveBeenLastCalledWith(3, "c2");
  expect(screen.getByRole("article").textContent).toBe("Twice");
  expect(bookController("t1")!.canStep(1)).toBe(false);
  await act(async () => bookController("t1")!.step(-1));
  expect(screen.getByRole("article").textContent).toBe("Once");
  await act(async () => bookController("t1")!.toggleChapters());
  expect(screen.queryByRole("navigation", { name: "Chapters" })).toBeNull();
});

test("a_book_opens_where_it_was_left", async () => {
  ipc.placeGet.mockResolvedValue({ book: { chapter: "c2", block: 0, zoom: 1.5 } });
  await show();
  expect(ipc.epubBlocks).toHaveBeenCalledWith(3, "c2");
  expect(screen.getByRole("article").style.fontSize).toBe("1.5em");
});

test("a_picture_is_drawn_from_the_books_own_bytes_and_let_go", async () => {
  const made = vi.fn(() => "blob:one");
  const freed = vi.fn();
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: made, revokeObjectURL: freed }));
  ipc.epubImage.mockResolvedValue({ type: "image/png", bytes: new Uint8Array([1, 2]) });
  chapters.c1 = [block([], { kind: "picture", picture: { entry: "a.png", alt: "A map" } })];
  await show();
  expect(ipc.epubImage).toHaveBeenCalledWith(3, "a.png");
  expect(screen.getByRole("img", { name: "A map" }).getAttribute("src")).toBe("blob:one");
  await act(async () => bookController("t1")!.step(1));
  expect(freed).toHaveBeenCalledWith("blob:one");
});

test("a_protected_book_is_refused_with_a_message", async () => {
  const error: WireError = {
    kind: "Drm",
    message: "the book is protected by DRM (x) and cannot be opened",
    path: null,
    details: null,
  };
  ipc.epubOpen.mockRejectedValue(error);
  render(<BookViewer tabId="t1" path={FILE} active />);
  expect((await screen.findByTestId("book-failed")).textContent).toContain("copying (DRM)");
});

test("save_as_takes_only_the_names_of_books", async () => {
  await show();
  await act(async () => docController("t1")!.askSaveAs());
  const input = await screen.findByLabelText("Path of the new file");
  fireEvent.change(input, { target: { value: "/home/a/tales.zip" } });
  await act(async () => void fireEvent.keyDown(input, { key: "Enter" }));
  expect(screen.getByRole("alert").textContent).toContain(".epub");
  expect(ipc.epubSave).not.toHaveBeenCalled();
});

test("a_screen_reader_is_told_which_chapter_is_shown", async () => {
  await show();
  expect(screen.getByRole("document", { name: "Chapter 1 of 2: The start" })).toHaveTextContent(
    "Once"
  );
  const said = screen.getByTestId("book-announced");
  expect(said).toHaveAttribute("aria-live", "polite");
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Next chapter" }));
  });
  expect(said).toHaveTextContent("Chapter 2 of 2");
  expect(screen.getByRole("document", { name: "Chapter 2 of 2" })).toBeInTheDocument();
});
