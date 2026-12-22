// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { WirePath } from "../ipc";

const ipc = vi.hoisted(() => ({
  detachDoc: vi.fn(),
  moveDocToMain: vi.fn(),
  currentWindowLabel: vi.fn(),
  isMainWindow: vi.fn(),
  isDocumentWindow: vi.fn(),
  handDoc: vi.fn(),
  handRefused: vi.fn(),
}));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));

import { registerDoc, type DocController } from "../editor/doc-controller";
import type { HandedDoc } from "../editor/handed-doc";
import { currentContext, getAction, isEnabled } from "../keys/actions";
import { useOps } from "../ops/useOps";
import * as places from "../store/file-places";
import { useTabs } from "../store/tabs";
import { HAND_WAIT_MS, handTo, moveDocHome, moveTabToWindow } from "./move-doc";
import { useCloseGuard } from "./useCloseGuard";

const p = (v: string): WirePath => ({ k: "Utf8", v });
const DOC = p("/home/a/n.md");
const STATE: HandedDoc = {
  text: "mine",
  saved: "hello",
  stamp: "s",
  ending: "lf",
  bom: false,
  read_only: null,
};

let moving: boolean[];
let off: () => void;
const controller = (over: Partial<DocController> = {}): DocController => ({
  save: vi.fn(),
  askSaveAs: vi.fn(),
  canSave: () => true,
  canSaveAs: () => true,
  whySaveRefused: () => null,
  // Unsaved text: closing it the ordinary way would ask.
  closeRisk: () => ({ dirty: true, deleted: false, readOnly: false }),
  saveForClose: () => Promise.resolve(true),
  snapshot: () => STATE,
  setMoving: (m) => moving.push(m),
  busy: () => moving[moving.length - 1] === true,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  moving = [];
  useOps.setState({ notice: null });
  useCloseGuard.getState().reset();
  ipc.isMainWindow.mockReturnValue(true);
  ipc.currentWindowLabel.mockReturnValue("doc-1");
  ipc.isDocumentWindow.mockReturnValue(false);
  ipc.handRefused.mockResolvedValue(undefined);
  useTabs.setState({
    tabs: [
      { id: "f", kind: "folder", path: p("/home/a"), history: [p("/home/a")], cursor: 0 },
      { id: "d", kind: "doc", path: DOC, dirty: true },
    ],
    activeId: "d",
  });
});
afterEach(() => {
  off?.();
  vi.useRealTimers();
});

test("the_markdown_view_of_the_tab_goes_with_it_to_the_new_window", async () => {
  useTabs.getState().setMarkdownView("d", "preview");
  off = registerDoc("d", controller());
  ipc.detachDoc.mockResolvedValue("doc-1");
  await moveTabToWindow("d");
  expect(ipc.detachDoc).toHaveBeenCalledWith(
    "d",
    DOC,
    { ...STATE, markdown_view: "preview" },
    undefined
  );
});

test("move_to_new_window_hands_over_the_text_and_closes_the_tab_without_asking", async () => {
  off = registerDoc("d", controller());
  ipc.detachDoc.mockResolvedValue("doc-1");
  await moveTabToWindow("d");
  expect(ipc.detachDoc).toHaveBeenCalledWith("d", DOC, STATE, undefined);
  expect(moving).toEqual([true]);
  // The window holds the text now: no question, and the tab goes.
  expect(useCloseGuard.getState().question).toBeNull();
  expect(useTabs.getState().tabs.map((t) => t.id)).toEqual(["f"]);
});

test("a_pdf_tab_moves_with_its_format_and_no_text", async () => {
  const pdf = p("/home/a/b.pdf");
  useTabs.setState({
    tabs: [{ id: "q", kind: "doc", path: pdf, dirty: false, format: "pdf" }],
    activeId: "q",
  });
  ipc.detachDoc.mockResolvedValue("doc-1");
  await moveTabToWindow("q");
  expect(ipc.detachDoc).toHaveBeenCalledWith("q", pdf, null, "pdf");
  expect(useTabs.getState().tabs).toEqual([]);
});

test("a_failed_move_keeps_the_tab_editable_and_says_why", async () => {
  off = registerDoc("d", controller());
  ipc.detachDoc.mockRejectedValue({ kind: "AlreadyOpen", message: "in doc-2", path: null });
  await moveTabToWindow("d");
  expect(moving).toEqual([true, false]);
  expect(useTabs.getState().tabs.map((t) => t.id)).toEqual(["f", "d"]);
  expect(useOps.getState().notice?.text).toMatch(
    /n\.md could not be moved to a new window: .*in doc-2/
  );
});

test("a_move_the_new_window_did_not_acknowledge_keeps_the_tab_and_its_text_and_says_why", async () => {
  off = registerDoc("d", controller());
  ipc.detachDoc.mockRejectedValue({
    kind: "DetachTimeout",
    message: "the new window did not take the document; it stays in its tab",
    path: null,
  });
  await moveTabToWindow("d");
  // The tab is still there with its text, editable again; nothing closed it.
  expect(useTabs.getState().tabs.map((t) => t.id)).toEqual(["f", "d"]);
  expect(moving).toEqual([true, false]);
  expect(useOps.getState().notice?.text).toMatch(/stays in its tab/);
});

test("the_tab_closes_only_after_the_move_has_been_acknowledged", async () => {
  off = registerDoc("d", controller());
  let acknowledge!: (label: string) => void;
  ipc.detachDoc.mockImplementation(() => new Promise<string>((r) => (acknowledge = r)));
  const moved = moveTabToWindow("d");
  await vi.waitFor(() => expect(ipc.detachDoc).toHaveBeenCalled());
  // The backend has not answered: the window may not hold the text yet.
  expect(useTabs.getState().tabs.map((t) => t.id)).toEqual(["f", "d"]);
  acknowledge("doc-1");
  await moved;
  expect(useTabs.getState().tabs.map((t) => t.id)).toEqual(["f"]);
});

test("a_document_that_holds_no_text_moves_without_a_state_and_the_window_reads_it", async () => {
  off = registerDoc("d", controller({ snapshot: () => null }));
  ipc.detachDoc.mockResolvedValue("doc-1");
  await moveTabToWindow("d");
  expect(ipc.detachDoc).toHaveBeenCalledWith("d", DOC, null, undefined);
});

test("home_sends_the_window_state_and_on_failure_gives_editing_back", async () => {
  off = registerDoc("doc-1", controller());
  ipc.moveDocToMain.mockRejectedValue({
    kind: "AdoptRefused",
    message: "already open",
    path: null,
  });
  expect(await moveDocHome()).toMatch(/stays here: .*already open/);
  expect(ipc.moveDocToMain).toHaveBeenCalledWith("doc-1", STATE, undefined);
  expect(moving).toEqual([true, false]);

  ipc.moveDocToMain.mockResolvedValue(undefined);
  expect(await moveDocHome()).toBeNull();
  // On success the backend closes the window; editing is not given back.
  expect(moving).toEqual([true, false, true]);
});

test("home_gives_a_pdf_to_main_with_its_format", async () => {
  const pdf = p("/home/a/b.pdf");
  useTabs.setState({
    tabs: [{ id: "doc-1", kind: "doc", path: pdf, dirty: false, format: "pdf" }],
    activeId: "doc-1",
  });
  ipc.moveDocToMain.mockResolvedValue(undefined);
  expect(await moveDocHome()).toBeNull();
  expect(ipc.moveDocToMain).toHaveBeenCalledWith("doc-1", null, "pdf");
});

test("a_second_move_while_one_is_under_way_is_refused_and_leaves_the_first_alone", async () => {
  off = registerDoc("d", controller());
  let finish!: (label: string) => void;
  ipc.detachDoc.mockImplementation(() => new Promise((r) => (finish = r)));
  const first = moveTabToWindow("d");
  expect(isEnabled(getAction("tab.detach"), currentContext("d"))).toBe(false);
  await moveTabToWindow("d");
  await vi.waitFor(() => expect(ipc.detachDoc).toHaveBeenCalled());
  expect(ipc.detachDoc).toHaveBeenCalledTimes(1);
  expect(useOps.getState().notice?.text).toMatch(
    /n\.md was not moved to a new window: it is being saved or moved/
  );
  // The first move is not unfrozen by the refused one.
  expect(moving).toEqual([true]);
  finish("doc-1");
  await first;
  expect(useTabs.getState().tabs.map((t) => t.id)).toEqual(["f"]);
  expect(await moveDocHome()).toBeNull();
});

test("a_tab_whose_text_changed_during_the_move_stays", async () => {
  let text = "mine";
  off = registerDoc("d", controller({ snapshot: () => ({ ...STATE, text }) }));
  ipc.detachDoc.mockImplementation(async () => {
    text = "mine and more";
    return "doc-1";
  });
  await moveTabToWindow("d");
  expect(useTabs.getState().tabs.map((t) => t.id)).toEqual(["f", "d"]);
  expect(moving).toEqual([true, false]);
  expect(useOps.getState().notice?.text).toMatch(/keeps the changes made since/);
});

test("a_state_that_would_not_arrive_whole_is_not_sent", async () => {
  // A field JSON does not carry: an undefined value is dropped on the way.
  off = registerDoc("d", controller({ snapshot: () => ({ ...STATE, stamp: undefined as never }) }));
  await moveTabToWindow("d");
  expect(ipc.detachDoc).not.toHaveBeenCalled();
  expect(moving).toEqual([]);
  expect(useOps.getState().notice?.text).toMatch(/could not be prepared for the other window/);
  expect(useTabs.getState().tabs.map((t) => t.id)).toEqual(["f", "d"]);
});

test("move_to_new_window_is_offered_for_a_document_tab_of_the_main_window_only", () => {
  const detach = getAction("tab.detach");
  expect(detach.keys).toEqual([]);
  expect(isEnabled(detach, currentContext("d"))).toBe(true);
  expect(isEnabled(detach, currentContext("f"))).toBe(false);
  ipc.isMainWindow.mockReturnValue(false);
  expect(isEnabled(detach, currentContext("d"))).toBe(false);
});

// ---- a document asked for by an editor window ----

test("a_tab_asked_for_by_an_editor_hands_over_its_text_and_closes_once_taken", async () => {
  off = registerDoc("d", controller());
  ipc.handDoc.mockResolvedValue(undefined);
  await handTo(DOC, "editor-2");
  expect(ipc.handDoc).toHaveBeenCalledExactlyOnceWith("d", DOC, STATE, "editor-2", undefined);
  expect(moving).toEqual([true]);
  expect(useCloseGuard.getState().question).toBeNull();
  expect(useTabs.getState().tabs.map((t) => t.id)).toEqual(["f"]);
  expect(ipc.handRefused).not.toHaveBeenCalled();
});

// A PDF holds no state to hand over: its snapshot is always null, and it is settled once open.
const pdfController = (over: Partial<DocController> = {}): DocController =>
  controller({
    closeRisk: () => null,
    snapshot: () => null,
    settled: () => true,
    busy: () => false,
    ...over,
  });

test("an_open_pdf_that_is_unchanged_is_handed_over_at_once_with_no_state", async () => {
  vi.useFakeTimers();
  const pdf = p("/home/a/b.pdf");
  useTabs.setState({
    tabs: [{ id: "q", kind: "doc", path: pdf, dirty: false, format: "pdf" }],
    activeId: "q",
  });
  off = registerDoc("q", pdfController());
  ipc.handDoc.mockResolvedValue(undefined);
  await handTo(pdf, "editor-2");
  // Not the fifteen seconds a document with no state yet is waited for.
  expect(ipc.handDoc).toHaveBeenCalledExactlyOnceWith("q", pdf, null, "editor-2", "pdf");
  expect(ipc.handRefused).not.toHaveBeenCalled();
  expect(useTabs.getState().tabs).toEqual([]);
});

test("a_changed_pdf_is_refused_at_once_and_stays_where_it_is", async () => {
  vi.useFakeTimers();
  const pdf = p("/home/a/b.pdf");
  useTabs.setState({
    tabs: [{ id: "q", kind: "doc", path: pdf, dirty: true, format: "pdf" }],
    activeId: "q",
  });
  off = registerDoc(
    "q",
    pdfController({
      whyNotMovable: () =>
        "it has changes that are not saved (save this PDF before moving it to another window)",
    })
  );
  await handTo(pdf, "editor-2");
  expect(ipc.handDoc).not.toHaveBeenCalled();
  expect(ipc.handRefused).toHaveBeenCalledExactlyOnceWith(
    pdf,
    "editor-2",
    expect.stringMatching(/save this PDF before moving it to another window/)
  );
  expect(useTabs.getState().tabs.map((t) => t.id)).toEqual(["q"]);
});

test("a_pdf_that_has_not_opened_is_waited_for_then_refused_as_a_text_document_is", async () => {
  vi.useFakeTimers();
  const pdf = p("/home/a/b.pdf");
  useTabs.setState({
    tabs: [{ id: "q", kind: "doc", path: pdf, dirty: false, format: "pdf" }],
    activeId: "q",
  });
  off = registerDoc("q", pdfController({ settled: () => false }));
  const done = handTo(pdf, "editor-2");
  await vi.advanceTimersByTimeAsync(HAND_WAIT_MS + 200);
  await done;
  expect(ipc.handDoc).not.toHaveBeenCalled();
  expect(ipc.handRefused).toHaveBeenCalledExactlyOnceWith(
    pdf,
    "editor-2",
    "it had not finished opening, or could not be opened"
  );
});

test("a_document_window_hands_its_own_document_and_is_closed_by_the_backend", async () => {
  ipc.isDocumentWindow.mockReturnValue(true);
  off = registerDoc("doc-1", controller());
  ipc.handDoc.mockResolvedValue(undefined);
  await handTo(DOC, "editor-2");
  expect(ipc.handDoc).toHaveBeenCalledExactlyOnceWith(null, DOC, STATE, "editor-2", undefined);
});

test("a_document_being_saved_is_waited_for_then_handed", async () => {
  vi.useFakeTimers();
  let saving = true;
  off = registerDoc("d", controller({ busy: () => saving }));
  ipc.handDoc.mockResolvedValue(undefined);
  const done = handTo(DOC, "editor-2");
  await vi.advanceTimersByTimeAsync(1_000);
  expect(ipc.handDoc).not.toHaveBeenCalled();
  saving = false;
  await vi.advanceTimersByTimeAsync(200);
  await done;
  expect(ipc.handDoc).toHaveBeenCalledExactlyOnceWith("d", DOC, STATE, "editor-2", undefined);
});

test("a_document_still_busy_after_the_wait_stays_and_the_editor_is_told", async () => {
  vi.useFakeTimers();
  off = registerDoc("d", controller({ busy: () => true }));
  const done = handTo(DOC, "editor-2");
  await vi.advanceTimersByTimeAsync(HAND_WAIT_MS + 200);
  await done;
  expect(ipc.handDoc).not.toHaveBeenCalled();
  expect(ipc.handRefused).toHaveBeenCalledExactlyOnceWith(
    DOC,
    "editor-2",
    "it was still being saved or moved"
  );
  expect(useTabs.getState().tabs.map((t) => t.id)).toEqual(["f", "d"]);
});

test("a_hand_over_that_fails_keeps_the_tab_editable_and_tells_the_editor", async () => {
  off = registerDoc("d", controller());
  ipc.handDoc.mockRejectedValue({
    kind: "AdoptTimeout",
    message: "window editor-2 did not take the document",
    path: null,
    details: null,
  });
  await handTo(DOC, "editor-2");
  expect(moving).toEqual([true, false]);
  expect(useTabs.getState().tabs.map((t) => t.id)).toEqual(["f", "d"]);
  expect(ipc.handRefused).toHaveBeenCalledExactlyOnceWith(
    DOC,
    "editor-2",
    expect.stringContaining("did not take the document")
  );
});

test("a_document_no_longer_open_here_is_said_to_the_editor", async () => {
  useTabs.setState({ tabs: [], activeId: null });
  await handTo(DOC, "editor-2");
  expect(ipc.handDoc).not.toHaveBeenCalled();
  expect(ipc.handRefused).toHaveBeenCalledExactlyOnceWith(
    DOC,
    "editor-2",
    "it is no longer open there"
  );
});

test("the_place_in_a_document_is_written_before_the_other_window_opens_it", async () => {
  off = registerDoc("d", controller());
  const order: string[] = [];
  const flush = vi.spyOn(places, "flushPlaces").mockImplementation(async (id) => {
    order.push(`place ${id}`);
  });
  ipc.detachDoc.mockImplementation(async () => {
    order.push("detach");
    return "doc-1";
  });
  await moveTabToWindow("d");
  expect(order).toEqual(["place d", "detach"]);
  flush.mockRestore();
});
