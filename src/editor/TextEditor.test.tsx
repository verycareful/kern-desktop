// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { Profiler } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { beforeEach, expect, test, vi } from "vitest";
import {
  EVENT_DOC_MOVED,
  type WireCodeError,
  type WireError,
  type WirePath,
  type WireSpan,
  type WireText,
} from "../ipc";

const ipc = vi.hoisted(() => ({
  textOpen: vi.fn(),
  textSave: vi.fn(),
  textCheck: vi.fn(),
  entryOf: vi.fn(),
  linkTarget: vi.fn(),
  watchDir: vi.fn(),
  unwatchDir: vi.fn(),
  docOpened: vi.fn(),
  docClosed: vi.fn(),
  docOpenElsewhere: vi.fn(),
  openPaths: vi.fn(),
  recentTouch: vi.fn(),
  on: vi.fn(),
  settingsGet: vi.fn(),
  openDefault: vi.fn(),
  userDirs: vi.fn(),
  mimeOf: vi.fn(),
  markdownRender: vi.fn(),
  syntaxCheck: vi.fn(),
  codeLanguage: vi.fn(),
  codeOpen: vi.fn(),
  codeEdit: vi.fn(),
  codeHighlight: vi.fn(),
  codeCheck: vi.fn(),
  codeClose: vi.fn(),
  headingTake: vi.fn(),
  placeGet: vi.fn(),
  placePut: vi.fn(),
  spellCheck: vi.fn(),
  spellSuggest: vi.fn(),
}));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));

const lang = vi.hoisted(() => ({ loadMarkdownKeys: vi.fn() }));
vi.mock("./language", async (orig) => {
  const real = await orig<typeof import("./language")>();
  lang.loadMarkdownKeys.mockImplementation(real.loadMarkdownKeys);
  return { ...real, loadMarkdownKeys: lang.loadMarkdownKeys };
});

import { useShortcuts } from "../keys/useShortcuts";
import { useViewSettings } from "../files/view-settings";
import { useUserDirs } from "../shell/user-dirs-store";
import { StatusBar } from "../shell/StatusBar";
import { useOps } from "../ops/useOps";
import { flushPlaces } from "../store/file-places";
import { useTabs, type DocTab } from "../store/tabs";
import { useDocStatus } from "./doc-status";
import { TextEditor } from "./TextEditor";
import { fakeCodeDocuments } from "./test-code-documents";
import { allDiagnostics, LINT_DELAY_MS } from "./diagnostics";
import { useDocErrors } from "./error-list";
import { useLinkPrompt } from "../pdf/pdf-link-prompt";
import { findInMarkdown } from "./preview-find";
import * as scrollSync from "./scroll-sync";

const p = (v: string): WirePath => ({ k: "Utf8", v });
const FILE = p("/home/a/notes.txt");
const S0 = "s1:5:0:1:1:0";
const S1 = "s1:9:0:1:1:1";

const opened = (over: Partial<WireText> = {}): WireText => ({
  path: FILE,
  text: "hello\nworld",
  ending: "lf",
  bom: false,
  read_only: null,
  stamp: S0,
  ...over,
});
// Stand-ins for kernkraft's code calls, enough for these tests: the language by extension or by a
// shell MIME type, `fn` and `let` as keywords and `#` lines as comments, and an unexpected `let`
// after a line that lacks its semicolon.
const LANGUAGES: Record<string, { id: string; name: string }> = {
  rs: { id: "rust", name: "Rust" },
  md: { id: "markdown", name: "Markdown" },
  json: { id: "json", name: "JSON" },
};
async function fakeLanguage(path: string, mime?: string) {
  const ext = path.slice(path.lastIndexOf(".") + 1);
  const known = path.includes(".") ? LANGUAGES[ext] : undefined;
  if (known) return { ...known, syntax_format: known.id === "json" ? "json" : null };
  if (mime === "application/x-shellscript")
    return { id: "shell", name: "Shell", syntax_format: null };
  return null;
}
async function fakeHighlight(language: string, text: string, from: number, to: number) {
  const spans: WireSpan[] = [];
  const pattern = language === "markdown" ? /^# .*$|\*[^*\n]+\*/gm : /^#.*$|\b(fn|let)\b/gm;
  for (const m of text.matchAll(pattern)) {
    const start = m.index;
    const end = start + m[0].length;
    const cls =
      language === "markdown"
        ? m[0].startsWith("#")
          ? "heading"
          : "emphasis"
        : m[0].startsWith("#")
          ? "comment"
          : "keyword";
    if (end > from && start < to) spans.push({ start, end, class: cls });
  }
  return spans;
}
async function fakeCheck(_language: string, text: string) {
  const errors: WireCodeError[] = [];
  let at = 0;
  let open = false;
  for (const line of text.split("\n")) {
    const lead = line.length - line.trimStart().length;
    if (open && line.trimStart().startsWith("let")) {
      errors.push({ from: at + lead, to: at + lead + 3, kind: "unexpected", symbol: "let" });
    }
    open = line.trimStart().startsWith("let") && !line.trimEnd().endsWith(";");
    // A call left open is a missing `)`, reported at one place, as tree-sitter does.
    if (line.endsWith("(")) {
      errors.push({ from: at + line.length, to: at + line.length, kind: "missing", symbol: ")" });
    }
    at += line.length + 1;
  }
  return errors;
}

const wireError = (kind: string, message = kind): WireError => ({
  kind,
  message,
  path: null,
  details: null,
});

let handlers: Record<string, (payload: unknown) => void>;

beforeEach(() => {
  vi.clearAllMocks();
  handlers = {};
  useOps.setState({ notice: null });
  useDocErrors.setState({ byTab: {}, panelOpen: {} });
  useDocStatus.setState({ byTab: {} });
  useUserDirs.getState().reset();
  useViewSettings.setState({ wordWrap: false, editorZoom: 1, showErrors: true, loaded: false });
  ipc.spellCheck.mockResolvedValue([]);
  ipc.spellSuggest.mockResolvedValue(["the"]);
  useTabs.setState({
    tabs: [{ id: "t1", kind: "doc", path: FILE, dirty: false }],
    activeId: "t1",
  });
  ipc.textOpen.mockResolvedValue(opened());
  ipc.textSave.mockResolvedValue(S1);
  ipc.textCheck.mockResolvedValue("same");
  ipc.entryOf.mockRejectedValue(wireError("NotFound"));
  ipc.watchDir.mockResolvedValue(undefined);
  ipc.unwatchDir.mockResolvedValue(undefined);
  ipc.docOpened.mockResolvedValue(undefined);
  ipc.docClosed.mockResolvedValue(undefined);
  ipc.docOpenElsewhere.mockResolvedValue({ state: "free" });
  ipc.recentTouch.mockResolvedValue({ entries: [] });
  ipc.settingsGet.mockResolvedValue({ terminal: "kitty" });
  ipc.openDefault.mockResolvedValue(undefined);
  ipc.userDirs.mockResolvedValue({ home: p("/home/a"), dirs: [] });
  ipc.mimeOf.mockResolvedValue({ mime: "text/plain", is_text: true });
  useLinkPrompt.setState({ byTab: {} });
  ipc.markdownRender.mockResolvedValue({
    body: "",
    has_math: false,
    has_code: false,
    has_mermaid: false,
    problems: [],
  });
  ipc.syntaxCheck.mockResolvedValue([]);
  ipc.placeGet.mockResolvedValue(null);
  ipc.headingTake.mockResolvedValue(null);
  ipc.placePut.mockResolvedValue(undefined);
  ipc.codeLanguage.mockImplementation(fakeLanguage);
  const documents = fakeCodeDocuments({ highlight: fakeHighlight, check: fakeCheck });
  ipc.codeOpen.mockImplementation(documents.codeOpen);
  ipc.codeEdit.mockImplementation(documents.codeEdit);
  ipc.codeHighlight.mockImplementation(documents.codeHighlight);
  ipc.codeCheck.mockImplementation(documents.codeCheck);
  ipc.codeClose.mockImplementation(documents.codeClose);
  ipc.on.mockImplementation((name: string, h: (payload: unknown) => void) => {
    handlers[name] = h;
    return Promise.resolve(() => undefined);
  });
});

/** The editor in a window that has the shortcuts and the status bar. */
function Window(props: { onRender?: () => void }) {
  useShortcuts();
  const path = useTabs(
    (s) => (s.tabs.find((t) => t.id === "t1") as DocTab | undefined)?.path ?? FILE
  );
  return (
    <>
      <Profiler id="editor" onRender={() => props.onRender?.()}>
        <TextEditor tabId="t1" path={path} active />
      </Profiler>
      <StatusBar />
    </>
  );
}

async function mount(onRender?: () => void) {
  const { unmount } = render(<Window onRender={onRender} />);
  const host = await screen.findByTestId("editor-host");
  await waitFor(() => expect(host.querySelector(".cm-content")).not.toBeNull());
  await waitFor(() => expect(ipc.watchDir).toHaveBeenCalled());
  const content = host.querySelector<HTMLElement>(".cm-content")!;
  const view = EditorView.findFromDOM(host)!;
  return { host, content, view, unmount };
}

const key = (el: Element, k: string, mods: Partial<KeyboardEventInit> = {}) =>
  fireEvent.keyDown(el, { key: k, code: `Key${k.toUpperCase()}`, ...mods });

test("shows_line_numbers", async () => {
  const { host, view } = await mount();
  expect(host.querySelector(".cm-lineNumbers")).not.toBeNull();
  const numbers = [...host.querySelectorAll(".cm-lineNumbers .cm-gutterElement")].map(
    (e) => e.textContent
  );
  expect(numbers).toContain("1");
  expect(numbers).toContain("2");
  expect(view.state.doc.toString()).toBe("hello\nworld");
});

test("read_only_banner_for_mixed", async () => {
  ipc.textOpen.mockResolvedValue(
    opened({
      read_only: { kind: "MixedLineEndings", detail: "mixed line endings: 3 LF, 2 CRLF, 0 CR" },
    })
  );
  const { view, content } = await mount();
  const banner = screen.getByTestId("read-only-banner");
  expect(banner).toHaveTextContent(
    "This file mixes Windows and Unix line endings. Kern opens it read-only so none of them change."
  );
  // The backend's detail says more than the sentence and is shown too.
  expect(banner).toHaveTextContent("3 LF, 2 CRLF, 0 CR");
  expect(view.state.readOnly).toBe(true);
  // Typing is refused by the editor itself (programmatic transactions are not user input).
  act(() => view.dispatch({ selection: { anchor: 5 } }));
  key(content, "Enter");
  expect(view.state.doc.toString()).toBe("hello\nworld");
  expect(useTabs.getState().tabs[0]).toMatchObject({ dirty: false });
});

test("a_writable_file_has_no_banner_and_takes_edits", async () => {
  const { view, content } = await mount();
  expect(screen.queryByTestId("read-only-banner")).toBeNull();
  expect(view.state.readOnly).toBe(false);
  // The same key that read-only refuses inserts a line here.
  act(() => view.dispatch({ selection: { anchor: 5 } }));
  key(content, "Enter");
  expect(view.state.doc.toString()).toBe("hello\n\nworld");
});

test("each_reason_has_its_own_sentence", async () => {
  const { readOnlyText } = await import("./read-only-text");
  const kinds = ["NotUtf8", "Utf16", "MixedLineEndings", "TooLarge", "NoWritePermission"];
  const sentences = kinds.map((kind) => readOnlyText({ kind, detail: "" }).sentence);
  expect(new Set(sentences).size).toBe(5);
  for (const s of sentences) expect(s).toMatch(/read-only|read only/i);
  expect(readOnlyText({ kind: "NotUtf8", detail: "from byte 7" }).detail).toBe("from byte 7");
  expect(readOnlyText({ kind: "NotUtf8", detail: " " }).detail).toBeNull();
  // A reason from a newer backend is still said.
  expect(readOnlyText({ kind: "Strange", detail: "why" }).sentence).toMatch(/Strange/);
});

test("an_edit_marks_the_tab_dirty_and_the_status_bar_follows_the_cursor", async () => {
  const { view } = await mount();
  expect(screen.getByTestId("status-position")).toHaveTextContent("Ln 1, Col 1");
  expect(screen.getByTestId("status-encoding")).toHaveTextContent(/^UTF-8$/);
  expect(screen.getByTestId("status-ending")).toHaveTextContent(/^LF$/);
  expect(screen.queryByTestId("status-dirty")).toBeNull();

  act(() => view.dispatch({ changes: { from: 0, insert: "ab" }, selection: { anchor: 9 } }));
  // "abhello\nworld": offset 9 is after the "w" of the second line.
  expect(screen.getByTestId("status-position")).toHaveTextContent("Ln 2, Col 2");
  expect(screen.getByTestId("status-dirty")).toBeInTheDocument();
  expect(useTabs.getState().tabs[0]).toMatchObject({ dirty: true });
});

test("a_cursor_move_updates_the_status_bar_and_does_not_render_the_editor", async () => {
  let renders = 0;
  const { view } = await mount(() => renders++);
  const before = renders;
  act(() => view.dispatch({ selection: { anchor: 3 } }));
  act(() => view.dispatch({ selection: { anchor: 9 } }));
  expect(screen.getByTestId("status-position")).toHaveTextContent("Ln 2, Col 4");
  expect(renders).toBe(before);
});

test("a_character_outside_the_bmp_counts_as_one_column", async () => {
  ipc.textOpen.mockResolvedValue(opened({ text: "a\u{1F600}b" }));
  const { view } = await mount();
  act(() => view.dispatch({ selection: { anchor: 3 } }));
  expect(screen.getByTestId("status-position")).toHaveTextContent("Ln 1, Col 3");
});

test("status_shows_bom_and_crlf", async () => {
  ipc.textOpen.mockResolvedValue(opened({ ending: "crlf", bom: true }));
  await mount();
  expect(screen.getByTestId("status-encoding")).toHaveTextContent("UTF-8 with BOM");
  expect(screen.getByTestId("status-ending")).toHaveTextContent("CRLF");
});

test("ctrl_s_saves_with_the_opened_stamp_and_the_dot_goes", async () => {
  const { view, content } = await mount();
  act(() => view.dispatch({ changes: { from: 0, insert: "x" } }));
  key(content, "s", { ctrlKey: true });
  await waitFor(() => expect(ipc.textSave).toHaveBeenCalledTimes(1));
  expect(ipc.textSave).toHaveBeenCalledWith(FILE, "xhello\nworld", "lf", false, {
    kind: "unchanged",
    stamp: S0,
  });
  await waitFor(() => expect(screen.queryByTestId("status-dirty")).toBeNull());
});

test("ctrl_s_on_a_clean_document_writes_nothing", async () => {
  const { content } = await mount();
  key(content, "s", { ctrlKey: true });
  await Promise.resolve();
  expect(ipc.textSave).not.toHaveBeenCalled();
});

test("ctrl_d_is_not_codemirrors_select_next_occurrence", async () => {
  ipc.textOpen.mockResolvedValue(opened({ text: "foo foo" }));
  const { view, content } = await mount();
  act(() => view.dispatch({ selection: { anchor: 0, head: 3 } }));
  const claimed = !fireEvent.keyDown(content, { key: "d", code: "KeyD", ctrlKey: true });
  // CodeMirror's binding would have extended the selection to the second "foo".
  expect(view.state.selection.ranges).toHaveLength(1);
  expect(view.state.selection.main.to).toBe(3);
  // The window's Ctrl+D (Pin) claimed the key, so it has one meaning.
  expect(claimed).toBe(true);
});

test("codemirror_keeps_its_own_undo_select_all_and_find", async () => {
  const { view, content } = await mount();
  act(() => view.dispatch({ changes: { from: 0, insert: "x" } }));
  expect(view.state.doc.toString()).toBe("xhello\nworld");
  key(content, "z", { ctrlKey: true });
  expect(view.state.doc.toString()).toBe("hello\nworld");
  key(content, "y", { ctrlKey: true });
  expect(view.state.doc.toString()).toBe("xhello\nworld");
  key(content, "a", { ctrlKey: true });
  expect(view.state.selection.main).toMatchObject({ from: 0, to: 12 });
  key(content, "f", { ctrlKey: true });
  await waitFor(() => expect(document.querySelector(".cm-search")).not.toBeNull());
  // Find and replace: the panel has a replace field on a writable document.
  expect(document.querySelector('.cm-search input[name="replace"]')).not.toBeNull();
});

test("word_wrap_and_zoom_follow_the_settings", async () => {
  const { content } = await mount();
  expect(content.classList.contains("cm-lineWrapping")).toBe(false);
  act(() => useViewSettings.setState({ wordWrap: true, editorZoom: 2 }));
  await waitFor(() => expect(content.classList.contains("cm-lineWrapping")).toBe(true));
  const css = [...document.querySelectorAll("style")].map((s) => s.textContent).join("\n");
  expect(css).toContain("* 2)");
});

test("an_inactive_editor_is_hidden_but_keeps_its_text", async () => {
  const { rerender } = render(<TextEditor tabId="t1" path={FILE} active />);
  const host = await screen.findByTestId("editor-host");
  await waitFor(() => expect(host.querySelector(".cm-content")).not.toBeNull());
  const view = EditorView.findFromDOM(host)!;
  act(() => view.dispatch({ changes: { from: 0, insert: "kept " } }));
  rerender(<TextEditor tabId="t1" path={FILE} active={false} />);
  expect(screen.getByTestId("text-editor")).not.toBeVisible();
  rerender(<TextEditor tabId="t1" path={FILE} active />);
  expect(screen.getByTestId("text-editor")).toBeVisible();
  // The same view, with its text and without a second open of the file.
  expect(EditorView.findFromDOM(screen.getByTestId("editor-host"))).toBe(view);
  expect(view.state.doc.toString()).toBe("kept hello\nworld");
  expect(ipc.textOpen).toHaveBeenCalledTimes(1);
});

test("a_file_too_large_to_open_offers_the_default_app", async () => {
  ipc.textOpen.mockRejectedValue(wireError("TooLargeToOpen", "21 MiB is above the limit"));
  render(<Window />);
  const failed = await screen.findByTestId("doc-failed");
  expect(failed).toHaveTextContent("too large");
  expect(ipc.docOpened).not.toHaveBeenCalled();
  fireEvent.click(within(failed).getByRole("button", { name: "Open in default app" }));
  await waitFor(() => expect(ipc.openDefault).toHaveBeenCalledWith([FILE], "kitty"));
  // A file too large to read was never put in Recent; opened in its application, it is.
  await waitFor(() => expect(ipc.recentTouch).toHaveBeenCalledExactlyOnceWith(FILE));
});

test("opening_in_the_default_app_says_when_it_fails", async () => {
  ipc.textOpen.mockRejectedValue(wireError("TooLargeToOpen"));
  ipc.openDefault.mockRejectedValue(wireError("NoDefaultApp", "no application"));
  render(<Window />);
  const failed = await screen.findByTestId("doc-failed");
  fireEvent.click(within(failed).getByRole("button", { name: "Open in default app" }));
  await waitFor(() => expect(failed).toHaveTextContent(/no application/));
  expect(ipc.recentTouch).not.toHaveBeenCalled();
});

test("another_open_failure_names_the_error_and_offers_no_default_app", async () => {
  ipc.textOpen.mockRejectedValue(wireError("NotFound", "gone"));
  render(<Window />);
  const failed = await screen.findByTestId("doc-failed");
  expect(failed).toHaveTextContent(/could not be opened/);
  expect(failed).toHaveTextContent(/NotFound: gone/);
  expect(within(failed).queryByRole("button")).toBeNull();
});

// ---- the questions of a save ----

test("an_outside_change_asks_reload_overwrite_save_as_or_cancel", async () => {
  const { view, content } = await mount();
  ipc.textSave.mockRejectedValueOnce(wireError("ExternalModification"));
  ipc.textCheck.mockResolvedValue("changed");
  act(() => view.dispatch({ changes: { from: 0, insert: "mine " } }));
  key(content, "s", { ctrlKey: true });
  const prompt = await screen.findByTestId("external-prompt");
  for (const name of ["Reload", "Overwrite", "Save As…", "Cancel"]) {
    expect(within(prompt).getByRole("button", { name })).toBeInTheDocument();
  }
  // Cancel has the focus and writes nothing.
  await waitFor(() => expect(within(prompt).getByRole("button", { name: "Cancel" })).toHaveFocus());
  expect(ipc.textSave).toHaveBeenCalledTimes(1);

  fireEvent.click(within(prompt).getByRole("button", { name: "Overwrite" }));
  await waitFor(() => expect(ipc.textSave).toHaveBeenCalledTimes(2));
  expect(ipc.textSave).toHaveBeenLastCalledWith(FILE, "mine hello\nworld", "lf", false, {
    kind: "anything",
  });
  await waitFor(() => expect(screen.queryByTestId("external-prompt")).toBeNull());
});

test("reload_in_the_prompt_loads_the_disk_text_into_the_editor", async () => {
  const { view, content } = await mount();
  ipc.textSave.mockRejectedValueOnce(wireError("ExternalModification"));
  ipc.textCheck.mockResolvedValue("changed");
  act(() => view.dispatch({ changes: { from: 0, insert: "mine " } }));
  key(content, "s", { ctrlKey: true });
  const prompt = await screen.findByTestId("external-prompt");
  ipc.textOpen.mockResolvedValue(opened({ text: "theirs", stamp: S1 }));
  fireEvent.click(within(prompt).getByRole("button", { name: "Reload" }));
  await waitFor(() =>
    expect(EditorView.findFromDOM(screen.getByTestId("editor-host"))).not.toBeNull()
  );
  await waitFor(() =>
    expect(EditorView.findFromDOM(screen.getByTestId("editor-host"))!.state.doc.toString()).toBe(
      "theirs"
    )
  );
  expect(screen.queryByTestId("status-dirty")).toBeNull();
});

test("a_file_deleted_on_disk_shows_the_banner_and_save_asks_before_recreating", async () => {
  const { view, content } = await mount();
  ipc.textCheck.mockResolvedValue("deleted");
  await act(async () => handlers["kernkraft://dir-changed"]?.({ key: "doc:t1" }));
  const banner = await screen.findByTestId("deleted-banner");
  // A move out of the folder looks the same as a delete from here, so the words say either.
  expect(banner).toHaveTextContent(/moved or deleted/);
  expect(banner).toHaveTextContent(/creates the file again/);

  act(() => view.dispatch({ changes: { from: 0, insert: "mine " } }));
  key(content, "s", { ctrlKey: true });
  const prompt = await screen.findByTestId("recreate-prompt");
  expect(prompt).toHaveTextContent("/home/a/notes.txt");
  expect(prompt).toHaveTextContent(/notes\.txt was moved or deleted/);
  expect(ipc.textSave).not.toHaveBeenCalled();
  fireEvent.click(within(prompt).getByRole("button", { name: "Create the file again" }));
  await waitFor(() => expect(ipc.textSave).toHaveBeenCalledTimes(1));
  expect(ipc.textSave).toHaveBeenCalledWith(FILE, "mine hello\nworld", "lf", false, {
    kind: "nothing",
  });
  await waitFor(() => expect(screen.queryByTestId("deleted-banner")).toBeNull());
});

test("a_name_that_became_a_link_to_nothing_says_so_and_creates_its_target_only_when_told", async () => {
  const { view, content } = await mount();
  ipc.textCheck.mockResolvedValue("deleted");
  await act(async () => handlers["kernkraft://dir-changed"]?.({ key: "doc:t1" }));
  await screen.findByTestId("deleted-banner");
  act(() => view.dispatch({ changes: { from: 0, insert: "mine " } }));
  key(content, "s", { ctrlKey: true });
  const recreate = await screen.findByTestId("recreate-prompt");
  // A link took the name before the file was created, and it points to a file that is not there.
  ipc.textSave.mockRejectedValueOnce(wireError("Exists"));
  ipc.entryOf.mockResolvedValue({ path: FILE, name: "notes.txt", kind: "symlink", len: 9 });
  fireEvent.click(within(recreate).getByRole("button", { name: "Create the file again" }));
  const prompt = await screen.findByTestId("dangling-prompt");
  expect(prompt).toHaveTextContent(/now points to a file that does not exist/);
  expect(prompt).toHaveTextContent(/Create the file the link points to puts your text/);
  expect(prompt).toHaveTextContent(/link stays/);
  // The safe answer has the focus, and nothing was written but the attempt that was refused.
  await waitFor(() => expect(within(prompt).getByRole("button", { name: "Cancel" })).toHaveFocus());
  expect(ipc.textSave).toHaveBeenCalledTimes(1);
  ipc.textSave.mockResolvedValueOnce(S1);
  const pointsTo = p("/home/a/elsewhere/made.txt");
  ipc.linkTarget.mockResolvedValue(pointsTo);
  fireEvent.click(
    within(prompt).getByRole("button", { name: "Create the file the link points to" })
  );
  await waitFor(() => expect(ipc.textSave).toHaveBeenCalledTimes(2));
  // Created where the link points, and only if nothing is there by then.
  expect(ipc.textSave).toHaveBeenLastCalledWith(pointsTo, "mine hello\nworld", "lf", false, {
    kind: "nothing",
  });
});

test("replace_on_a_link_says_it_replaces_what_the_link_points_to", async () => {
  const { content } = await mount();
  ipc.entryOf.mockResolvedValue({
    path: p("/home/a/alias.txt"),
    name: "alias.txt",
    kind: "symlink",
    len: 9,
    modified_ms: 1,
  });
  key(content, "s", { ctrlKey: true, shiftKey: true });
  const dialog = await screen.findByTestId("save-as-dialog");
  fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "/home/a/alias.txt" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  const replace = await screen.findByTestId("replace-prompt");
  expect(replace).toHaveTextContent(/A link with this name/);
  expect(replace).toHaveTextContent(/writes this document to the file the link points to/);
  expect(replace).toHaveTextContent(/the link itself stays/);
  expect(replace).not.toHaveTextContent(/Replacing it overwrites it/);
});

test("a_changed_file_shows_a_banner_that_names_what_reload_discards", async () => {
  const { view } = await mount();
  ipc.textCheck.mockResolvedValue("changed");
  await act(async () => handlers["kernkraft://dir-changed"]?.({ key: "doc:t1" }));
  const banner = await screen.findByTestId("changed-banner");
  expect(within(banner).getByRole("button", { name: "Reload" })).toBeInTheDocument();
  act(() => view.dispatch({ changes: { from: 0, insert: "mine " } }));
  expect(
    within(screen.getByTestId("changed-banner")).getByRole("button", {
      name: "Discard my changes and reload",
    })
  ).toBeInTheDocument();
});

test("a_watch_that_cannot_be_set_is_said_in_the_editor", async () => {
  ipc.watchDir.mockRejectedValue(wireError("Io", "no inotify watches left"));
  render(<Window />);
  const banner = await screen.findByTestId("watch-banner");
  expect(banner).toHaveTextContent(/will not notice/);
  expect(banner).toHaveTextContent(/no inotify watches left/);
});

test("save_as_asks_for_a_path_and_creates_a_new_file_only_if_nothing_is_there", async () => {
  const { view, content } = await mount();
  act(() => view.dispatch({ changes: { from: 0, insert: "mine " } }));
  key(content, "s", { ctrlKey: true, shiftKey: true });
  const dialog = await screen.findByTestId("save-as-dialog");
  const field = within(dialog).getByRole("textbox");
  expect(field).toHaveValue("/home/a/notes.txt");
  fireEvent.change(field, { target: { value: "~/copy.txt" } });
  ipc.textOpen.mockResolvedValue(opened({ path: p("/home/a/copy.txt"), stamp: S1 }));
  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(ipc.textSave).toHaveBeenCalledTimes(1));
  expect(ipc.textSave).toHaveBeenCalledWith(
    p("/home/a/copy.txt"),
    "mine hello\nworld",
    "lf",
    false,
    { kind: "nothing" }
  );
  await waitFor(() => expect(screen.queryByTestId("save-as-dialog")).toBeNull());
  // The tab follows the new file.
  expect(useTabs.getState().tabs[0]).toMatchObject({ path: p("/home/a/copy.txt"), dirty: false });
  expect(screen.getByTestId("status-bar")).toHaveTextContent("/home/a/copy.txt");
});

test("save_as_onto_an_existing_file_says_what_is_lost_and_waits_for_replace", async () => {
  const { content } = await mount();
  ipc.entryOf.mockResolvedValue({
    path: p("/home/a/other.txt"),
    name: "other.txt",
    kind: "file",
    len: 2048,
    modified_ms: Date.now(),
  });
  key(content, "s", { ctrlKey: true, shiftKey: true });
  const dialog = await screen.findByTestId("save-as-dialog");
  fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "/home/a/other.txt" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  const replace = await screen.findByTestId("replace-prompt");
  expect(replace).toHaveTextContent("/home/a/other.txt");
  expect(replace).toHaveTextContent("2 KB");
  expect(replace).toHaveTextContent(/what it holds now is lost/);
  // Nothing was written, and the question opens on the choice that writes nothing.
  expect(ipc.textSave).not.toHaveBeenCalled();
  await waitFor(() =>
    expect(within(replace).getByRole("button", { name: "Choose another name" })).toHaveFocus()
  );

  ipc.textOpen.mockResolvedValue(opened({ path: p("/home/a/other.txt"), stamp: S1 }));
  fireEvent.click(within(replace).getByRole("button", { name: "Replace" }));
  await waitFor(() => expect(ipc.textSave).toHaveBeenCalledTimes(1));
  expect(ipc.textSave.mock.calls[0]![0]).toEqual(p("/home/a/other.txt"));
  expect(ipc.textSave.mock.calls[0]![4]).toEqual({ kind: "anything" });
});

test("replace_asks_again_with_the_new_facts_when_the_target_changed_since", async () => {
  const { content } = await mount();
  const shown = {
    path: p("/home/a/other.txt"),
    name: "other.txt",
    kind: "file",
    len: 2048,
    modified_ms: 1000,
  };
  ipc.entryOf.mockResolvedValue(shown);
  key(content, "s", { ctrlKey: true, shiftKey: true });
  const dialog = await screen.findByTestId("save-as-dialog");
  fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "/home/a/other.txt" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  await screen.findByTestId("replace-prompt");
  // Another program rewrote it while the question was open.
  ipc.entryOf.mockResolvedValue({ ...shown, len: 4096, modified_ms: 2000 });
  fireEvent.click(screen.getByRole("button", { name: "Replace" }));
  await waitFor(() =>
    expect(screen.getByTestId("replace-prompt")).toHaveTextContent(
      "It changed since you were asked. This is what is there now."
    )
  );
  expect(screen.getByTestId("replace-prompt")).toHaveTextContent("4 KB");
  expect(ipc.textSave).not.toHaveBeenCalled();
});

test("save_as_cancelled_at_the_replace_question_writes_nothing", async () => {
  const { content } = await mount();
  ipc.entryOf.mockResolvedValue({
    path: p("/home/a/other.txt"),
    name: "other.txt",
    kind: "file",
    len: 1,
    modified_ms: null,
  });
  key(content, "s", { ctrlKey: true, shiftKey: true });
  const dialog = await screen.findByTestId("save-as-dialog");
  fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "/home/a/other.txt" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  const replace = await screen.findByTestId("replace-prompt");
  fireEvent.click(within(replace).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByTestId("replace-prompt")).toBeNull());
  expect(ipc.textSave).not.toHaveBeenCalled();
  expect(useTabs.getState().tabs[0]).toMatchObject({ path: FILE });
});

test("save_as_refuses_a_relative_path_in_the_dialog", async () => {
  const { content } = await mount();
  key(content, "s", { ctrlKey: true, shiftKey: true });
  const dialog = await screen.findByTestId("save-as-dialog");
  fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "copy.txt" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent(/absolute path/);
  expect(ipc.textSave).not.toHaveBeenCalled();
});

test("save_as_is_the_way_out_of_a_read_only_file", async () => {
  ipc.textOpen.mockResolvedValue(opened({ read_only: { kind: "NotUtf8", detail: "from byte 3" } }));
  const { content } = await mount();
  key(content, "s", { ctrlKey: true });
  await Promise.resolve();
  expect(ipc.textSave).not.toHaveBeenCalled();
  key(content, "s", { ctrlKey: true, shiftKey: true });
  const dialog = await screen.findByTestId("save-as-dialog");
  expect(dialog).toHaveTextContent(/lossy copy/);
});

test("save_as_into_a_file_open_in_another_window_says_where_and_offers_to_show_it", async () => {
  const { content } = await mount();
  ipc.docOpenElsewhere.mockResolvedValue({
    state: "elsewhere",
    location: { kind: "tab", window: "editor-1", tab_id: "t7" },
  });
  ipc.openPaths.mockResolvedValue([
    { path: p("/home/a/other.txt"), action: "focus", location: null, error: null },
  ]);
  key(content, "s", { ctrlKey: true, shiftKey: true });
  const dialog = await screen.findByTestId("save-as-dialog");
  fireEvent.change(within(dialog).getByRole("textbox"), { target: { value: "/home/a/other.txt" } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
  const note = await within(dialog).findByTestId("open-elsewhere");
  expect(note).toHaveTextContent("other.txt is open in a tab of an editor window");
  expect(note).toHaveTextContent(/never writes over a file that is open/);
  // Nothing was written, and there is no Replace to choose.
  expect(ipc.textSave).not.toHaveBeenCalled();
  expect(screen.queryByTestId("replace-prompt")).toBeNull();
  fireEvent.click(within(note).getByRole("button", { name: "Show it there" }));
  await waitFor(() =>
    expect(ipc.openPaths).toHaveBeenCalledWith([p("/home/a/other.txt")], "inside", "kern")
  );
});

test("a_clean_tab_for_a_file_open_elsewhere_closes_and_brings_that_place_forward", async () => {
  ipc.docOpened.mockRejectedValue(
    wireError("AlreadyOpen", "this file is already open in a tab of the main window")
  );
  ipc.openPaths.mockResolvedValue([{ path: FILE, action: "focus", location: null, error: null }]);
  render(<Window />);
  await waitFor(() => expect(useTabs.getState().tabs).toHaveLength(0));
  expect(ipc.openPaths).toHaveBeenCalledExactlyOnceWith([FILE], "inside", "kern");
  expect(useOps.getState().notice?.text).toMatch(
    /notes\.txt: this file is already open in a tab of the main window, so it is shown there/
  );
});

test("a_tab_with_edits_for_a_file_open_elsewhere_stays_read_only_and_says_why", async () => {
  // The refusal comes back after the user has typed.
  let refuse!: (e: unknown) => void;
  ipc.docOpened.mockImplementation(() => new Promise((_, reject) => (refuse = reject)));
  const { view } = await mount();
  act(() => view.dispatch({ changes: { from: 0, insert: "mine " } }));
  await act(async () =>
    refuse(wireError("AlreadyOpen", "this file is already open in a window of its own"))
  );
  const banner = await screen.findByTestId("read-only-banner");
  expect(banner).toHaveTextContent(/already open in another place, so this copy is read-only/);
  expect(banner).toHaveTextContent("this file is already open in a window of its own");
  // The tab stays with what was typed, and nothing was sent to the other place.
  expect(useTabs.getState().tabs).toHaveLength(1);
  expect(view.state.doc.toString()).toBe("mine hello\nworld");
  expect(ipc.openPaths).not.toHaveBeenCalled();
});

test("a_clean_tab_moved_onto_a_file_open_in_another_tab_closes_and_brings_that_tab_forward", async () => {
  const other = p("/home/a/other.txt");
  ipc.openPaths.mockResolvedValue([{ path: other, action: "focus", location: null, error: null }]);
  await mount();
  await act(async () => handlers["kern://doc-moved-onto-open"]?.({ from: FILE, to: other }));
  await waitFor(() => expect(useTabs.getState().tabs).toHaveLength(0));
  expect(ipc.openPaths).toHaveBeenCalledExactlyOnceWith([other], "inside", "kern");
  expect(useOps.getState().notice?.text).toBe(
    "notes.txt was moved onto other.txt, which is open in another tab: it is shown there."
  );
});

test("a_tab_with_edits_moved_onto_a_file_open_in_another_tab_stays_read_only_and_says_so", async () => {
  const { view } = await mount();
  act(() => view.dispatch({ changes: { from: 0, insert: "mine " } }));
  await act(async () =>
    handlers["kern://doc-moved-onto-open"]?.({ from: FILE, to: p("/home/a/other.txt") })
  );
  const banner = await screen.findByTestId("read-only-banner");
  expect(banner).toHaveTextContent(
    "notes.txt was moved onto other.txt, which is open in another tab. Save these changes with Save As, or close the tab."
  );
  expect(useTabs.getState().tabs).toHaveLength(1);
  expect(view.state.doc.toString()).toBe("mine hello\nworld");
  expect(view.state.readOnly).toBe(true);
  expect(ipc.openPaths).not.toHaveBeenCalled();
});

test("the_scroll_position_is_kept_from_before_the_tab_is_hidden", async () => {
  // A hidden element reports no scroll offset, so the position has to be taken while the tab is
  // shown: the scroller here answers 0 once its tab is hidden, as a browser's does.
  const { rerender } = render(<TextEditor tabId="t1" path={FILE} active />);
  const host = await screen.findByTestId("editor-host");
  await waitFor(() => expect(host.querySelector(".cm-content")).not.toBeNull());
  const scroller = EditorView.findFromDOM(host)!.scrollDOM;
  let offset = 0;
  Object.defineProperty(scroller, "scrollTop", {
    configurable: true,
    get: () => (scroller.closest("[hidden]") ? 0 : offset),
    set: (v: number) => {
      offset = v;
    },
  });
  // The user scrolls.
  offset = 340;
  fireEvent.scroll(scroller);
  // Another tab is shown: this one is hidden.
  rerender(<TextEditor tabId="t1" path={FILE} active={false} />);
  expect(screen.getByTestId("text-editor")).toHaveAttribute("hidden");
  // Back again: the offset is where it was left.
  offset = 0;
  rerender(<TextEditor tabId="t1" path={FILE} active />);
  expect(scroller.scrollTop).toBe(340);
});

/** The editor for the file `path` with `text`, as its tab names it. */
async function mountFile(path: WirePath, text: string) {
  useTabs.setState({ tabs: [{ id: "t1", kind: "doc", path, dirty: false }], activeId: "t1" });
  ipc.textOpen.mockResolvedValue(opened({ path, text }));
  return mount();
}

const coloured = (host: HTMLElement) => host.querySelectorAll('[class*="tok-"]');

test("a_rust_file_is_coloured_once_its_language_loads", async () => {
  const { host } = await mountFile(p("/home/a/main.rs"), "fn main() {\n    let x = 1;\n}\n");
  await waitFor(() => {
    const keywords = [...host.querySelectorAll(".tok-keyword")].map((e) => e.textContent);
    expect(keywords).toContain("fn");
  });
  // Known by its name: no MIME type is asked for.
  expect(ipc.mimeOf).not.toHaveBeenCalled();
});

test("a_markdown_file_is_coloured_with_its_code_blocks", async () => {
  const { host } = await mountFile(p("/home/a/notes.md"), "# Title\n\n*one*\n");
  await waitFor(() => expect(host.querySelector(".tok-heading")).not.toBeNull());
  const emphasis = [...host.querySelectorAll(".tok-emphasis")].map((e) => e.textContent).join("");
  expect(emphasis).toContain("one");
});

test("a_markdown_file_is_coloured_by_one_call_that_its_editing_keys_keep", async () => {
  const { host } = await mountFile(p("/home/a/notes.md"), "# Title\n\n*one*\n");
  await waitFor(() => expect(lang.loadMarkdownKeys).toHaveBeenCalled());
  await waitFor(() => expect(host.querySelector(".tok-heading")).not.toBeNull());
  await act(() => new Promise((r) => setTimeout(r, 300)));
  expect(host.querySelector(".tok-heading")).not.toBeNull();
  expect(ipc.codeHighlight).toHaveBeenCalledTimes(1);
});

test("a_file_that_cannot_be_coloured_says_so_once", async () => {
  const failure = wireError("Ipc", "the call was lost");
  ipc.codeHighlight.mockRejectedValue(failure);
  const { view } = await mountFile(p("/home/a/main.rs"), "fn main() {}\n");
  const said = "main.rs could not be coloured: Ipc: the call was lost";
  await waitFor(() => expect(useOps.getState().notice?.text).toBe(said));
  useOps.setState({ notice: null });
  act(() => view.dispatch({ changes: { from: 0, insert: " " } }));
  await waitFor(() => expect(ipc.codeHighlight).toHaveBeenCalledTimes(2));
  await act(async () => undefined);
  expect(useOps.getState().notice).toBeNull();
});

test("a_file_whose_language_cannot_be_read_says_why", async () => {
  ipc.codeLanguage.mockRejectedValueOnce(wireError("Ipc", "the call was lost"));
  await mountFile(p("/home/a/main.rs"), "fn main() {}\n");
  await waitFor(() =>
    expect(useOps.getState().notice?.text).toBe(
      "main.rs is shown without colours: its language could not be read (Ipc: the call was lost)."
    )
  );
});

test("a_file_read_only_in_part_says_so_for_colours_and_for_errors", async () => {
  ipc.codeHighlight.mockResolvedValue({ spans: [], complete: false });
  ipc.codeCheck.mockResolvedValue({ errors: [], complete: false });
  const said: string[] = [];
  const stop = useOps.subscribe((s) => void (s.notice && said.push(s.notice.text)));
  await mountFile(p("/home/a/main.rs"), "fn main() {}\n");
  await waitFor(() =>
    expect([...new Set(said)].filter((t) => t.startsWith("main.rs")).sort()).toEqual([
      "main.rs is checked for errors only in part: reading all of it takes too long, so some may not be shown",
      "main.rs is coloured only in part: reading all of it takes too long",
    ])
  );
  stop();
});

test("a_plain_text_file_stays_plain", async () => {
  const { host } = await mountFile(p("/home/a/notes.txt"), "fn main() {}\n# not a heading\n");
  await waitFor(() => expect(ipc.mimeOf).toHaveBeenCalled());
  await act(async () => undefined);
  expect(coloured(host)).toHaveLength(0);
  expect(lang.loadMarkdownKeys).not.toHaveBeenCalled();
  expect(ipc.codeHighlight).not.toHaveBeenCalled();
});

test("a_file_with_no_telling_name_is_coloured_by_its_mime_type", async () => {
  ipc.mimeOf.mockResolvedValue({ mime: "application/x-shellscript", is_text: true });
  const { host } = await mountFile(p("/home/a/configure"), "# set up\necho hi\n");
  await waitFor(() => expect(host.querySelector(".tok-comment")?.textContent).toBe("# set up"));
});

test("markdowns_editing_keys_failing_to_load_keeps_kernkrafts_colours", async () => {
  lang.loadMarkdownKeys.mockRejectedValueOnce(new Error("chunk missing"));
  const { host, view } = await mountFile(p("/home/a/notes.md"), "# Title\n");
  await waitFor(() => expect(host.querySelector(".tok-heading")?.textContent).toBe("# Title"));
  await act(async () => undefined);
  expect(JSON.stringify(useOps.getState().notice)).not.toContain("Markdown");
  expect(view.state.doc.toString()).toBe("# Title\n");
});

test("a_syntax_error_is_underlined_once_the_text_rests", async () => {
  const { host } = await mountFile(
    p("/home/a/main.rs"),
    "fn main() {\n    let x = 1\n    let y = 2;\n}\n"
  );
  await waitFor(() => expect(host.querySelector(".cm-lintRange-error")?.textContent).toBe("let"), {
    timeout: 4000,
  });
  expect(host.querySelector(".cm-lint-marker-error")).not.toBeNull();
});

test("a_missing_symbol_underlines_the_character_before_it", async () => {
  const { host } = await mountFile(p("/home/a/main.rs"), "fn main() {\n    call(\n}\n");
  await waitFor(() => expect(host.querySelector(".cm-lintRange-error")?.textContent).toBe("("), {
    timeout: 4000,
  });
});

test("a_valid_file_has_no_error_marks", async () => {
  const { host } = await mountFile(p("/home/a/main.rs"), "fn main() {\n    let x = 1;\n}\n");
  await waitFor(() => expect(host.querySelector(".tok-keyword")).not.toBeNull());
  // Past the time the text must rest before the errors are looked for.
  await act(() => new Promise((r) => setTimeout(r, LINT_DELAY_MS + 250)));
  expect(host.querySelector(".cm-lintRange-error")).toBeNull();
});

// Errors on lines 2 and 4 of a Rust file: each `let` after a missing semicolon.
const TWO_ERRORS = "fn main() {\n    let a = 1\n    let b = 2;\n    let c = 3\n    let d = 4;\n}\n";

async function withErrors() {
  const mounted = await mountFile(p("/home/a/main.rs"), TWO_ERRORS);
  await waitFor(() => expect(useDocErrors.getState().byTab.t1).toHaveLength(2), { timeout: 4000 });
  return mounted;
}

const lineOfCursor = (view: EditorView) =>
  view.state.doc.lineAt(view.state.selection.main.head).number;

test("f8_and_shift_f8_go_through_the_errors_and_wrap", async () => {
  const { view, content } = await withErrors();
  fireEvent.keyDown(content, { key: "F8" });
  expect(lineOfCursor(view)).toBe(3);
  fireEvent.keyDown(content, { key: "F8" });
  expect(lineOfCursor(view)).toBe(5);
  // From the last, F8 wraps to the first.
  fireEvent.keyDown(content, { key: "F8" });
  expect(lineOfCursor(view)).toBe(3);
  // And Shift+F8 from the first wraps to the last.
  fireEvent.keyDown(content, { key: "F8", shiftKey: true });
  expect(lineOfCursor(view)).toBe(5);
});

test("ctrl_shift_m_opens_the_error_list_and_enter_goes_to_an_error", async () => {
  const { view, content } = await withErrors();
  // With Shift held, the key of the event is the capital letter.
  key(content, "M", { ctrlKey: true, shiftKey: true });
  const panel = await screen.findByTestId("error-panel");
  const entries = within(panel).getAllByRole("button", { name: /Ln/ });
  expect(entries.map((b) => b.textContent)).toEqual([
    "Ln 3, Col 5Unexpected let",
    "Ln 5, Col 5Unexpected let",
  ]);
  fireEvent.keyDown(entries[1]!, { key: "Enter" });
  expect(lineOfCursor(view)).toBe(5);
  expect(view.hasFocus).toBe(true);
  // The same key closes it.
  key(content, "M", { ctrlKey: true, shiftKey: true });
  expect(screen.queryByTestId("error-panel")).toBeNull();
});

test("the_error_keys_say_so_when_the_file_has_no_errors", async () => {
  const { content } = await mountFile(p("/home/a/main.rs"), "fn main() {}\n");
  await act(() => new Promise((r) => setTimeout(r, LINT_DELAY_MS + 250)));
  fireEvent.keyDown(content, { key: "F8" });
  expect(useOps.getState().notice?.text).toBe("No errors in this file");
  key(content, "M", { ctrlKey: true, shiftKey: true });
  expect(screen.queryByTestId("error-panel")).toBeNull();
});

test("the_status_bar_counts_the_errors_and_opens_the_list", async () => {
  await withErrors();
  expect(screen.getByTestId("status-errors")).toHaveTextContent("2 errors");
  fireEvent.click(screen.getByTestId("status-errors"));
  expect(screen.getByTestId("error-panel")).toBeInTheDocument();
});

test("a_file_with_no_errors_has_no_count", async () => {
  await mountFile(p("/home/a/main.rs"), "fn main() {}\n");
  await act(() => new Promise((r) => setTimeout(r, LINT_DELAY_MS + 250)));
  expect(screen.queryByTestId("status-errors")).toBeNull();
});

test("with_the_setting_off_nothing_is_marked_listed_or_counted", async () => {
  useViewSettings.setState({ showErrors: false });
  const { host, content } = await mountFile(p("/home/a/main.rs"), TWO_ERRORS);
  await waitFor(() => expect(host.querySelector(".tok-keyword")).not.toBeNull());
  await act(() => new Promise((r) => setTimeout(r, LINT_DELAY_MS + 250)));
  expect(host.querySelector(".cm-lintRange-error")).toBeNull();
  expect(host.querySelector(".cm-lint-marker-error")).toBeNull();
  expect(screen.queryByTestId("status-errors")).toBeNull();
  fireEvent.keyDown(content, { key: "F8" });
  expect(useOps.getState().notice?.text).toBe("No errors in this file");
  // Turned on, the text is looked at again.
  act(() => useViewSettings.setState({ showErrors: true }));
  await waitFor(() => expect(screen.getByTestId("status-errors")).toHaveTextContent("2 errors"), {
    timeout: 4000,
  });
  // And off again, the marks and the count go at once.
  act(() => useViewSettings.setState({ showErrors: false }));
  expect(host.querySelector(".cm-lintRange-error")).toBeNull();
  expect(screen.queryByTestId("status-errors")).toBeNull();
});

test("markdown_problems_are_marked_on_their_lines", async () => {
  ipc.markdownRender.mockResolvedValue({
    body: "<h1>A</h1>",
    has_math: false,
    has_code: false,
    has_mermaid: false,
    problems: [{ lines: [3, 3], kind: "image_missing", message: "x.png was not found" }],
  });
  const { host } = await mountFile(p("/home/a/notes.md"), "# A\n\n![x](x.png)\n");
  await waitFor(() => expect(useDocErrors.getState().byTab.t1).toHaveLength(1), { timeout: 4000 });
  expect(useDocErrors.getState().byTab.t1![0]).toMatchObject({
    line: 3,
    message: "x.png was not found",
  });
  expect(ipc.markdownRender).toHaveBeenCalledWith(p("/home/a/notes.md"), "# A\n\n![x](x.png)\n");
  await waitFor(() =>
    expect(host.querySelector(".cm-lintRange-error")?.textContent).toBe("![x](x.png)")
  );
});

/** A message from the preview page of the open Markdown file. */
function fromPreview(data: unknown) {
  const frame = screen.getByTitle(/^Preview of /) as HTMLIFrameElement;
  act(() =>
    window.dispatchEvent(
      new MessageEvent("message", { data, source: frame.contentWindow, origin: "null" })
    )
  );
}

test("the_preview_pages_problems_are_marked_on_their_lines", async () => {
  const { host } = await mountFile(p("/home/a/notes.md"), "# A\n\n$$\\nope$$\n");
  await waitFor(() => expect(ipc.markdownRender).toHaveBeenCalled());
  await act(async () => undefined);
  fromPreview({
    kernPreview: 1,
    event: {
      type: "problems",
      problems: [{ lines: [3, 3], kind: "math", message: "Undefined control sequence" }],
      // The page's answer to the one render shown.
      token: 1,
    },
  });
  await waitFor(() =>
    expect(useDocErrors.getState().byTab.t1?.map((e) => [e.line, e.message])).toEqual([
      [3, "Undefined control sequence"],
    ])
  );
  await waitFor(() =>
    expect(host.querySelector(".cm-lintRange-error")?.textContent).toBe("$$\\nope$$")
  );
});

test("a_markdown_file_renamed_to_another_type_keeps_none_of_its_problems", async () => {
  ipc.markdownRender.mockResolvedValue({
    body: "<h1>A</h1>",
    has_math: false,
    has_code: false,
    has_mermaid: false,
    problems: [{ lines: [3, 3], kind: "image_missing", message: "x.png was not found" }],
  });
  const { host, view } = await mountFile(
    p("/home/a/notes.md"),
    "# A\n\n![x](x.png)\n\n$$\\nope$$\n"
  );
  await waitFor(() => expect(useDocErrors.getState().byTab.t1).toHaveLength(1), { timeout: 4000 });
  fromPreview({
    kernPreview: 1,
    event: {
      type: "problems",
      problems: [{ lines: [5, 5], kind: "math", message: "Undefined control sequence" }],
      token: 1,
    },
  });
  await waitFor(() => expect(useDocErrors.getState().byTab.t1).toHaveLength(2));
  const moved = { from: p("/home/a/notes.md"), to: p("/home/a/notes.txt") };
  await act(async () => handlers[EVENT_DOC_MOVED]?.(moved));
  await waitFor(() => expect(screen.queryByTestId("markdown-preview")).toBeNull());
  // The same editor, with nothing marked, listed or counted.
  expect(EditorView.findFromDOM(host)).toBe(view);
  await waitFor(() => expect(useDocErrors.getState().byTab.t1 ?? []).toEqual([]));
  expect(allDiagnostics(view.state)).toEqual([]);
  expect(host.querySelector(".cm-lintRange-error")).toBeNull();
  expect(screen.queryByTestId("status-errors")).toBeNull();
});

test("turning_show_errors_off_and_on_keeps_a_markdown_files_problems", async () => {
  ipc.markdownRender.mockResolvedValue({
    body: "<h1>A</h1>",
    has_math: false,
    has_code: false,
    has_mermaid: false,
    problems: [{ lines: [3, 3], kind: "image_missing", message: "x.png was not found" }],
  });
  const { host } = await mountFile(p("/home/a/notes.md"), "# A\n\n![x](x.png)\n\n$$\\nope$$\n");
  await waitFor(() => expect(host.querySelector(".cm-lintRange-error")).not.toBeNull());
  await act(async () => undefined);
  fromPreview({
    kernPreview: 1,
    event: {
      type: "problems",
      problems: [{ lines: [5, 5], kind: "math", message: "Undefined control sequence" }],
      token: 1,
    },
  });
  const messages = () => useDocErrors.getState().byTab.t1?.map((e) => e.message) ?? [];
  await waitFor(() => expect(messages()).toHaveLength(2));
  act(() => useViewSettings.setState({ showErrors: false }));
  expect(messages()).toEqual([]);
  act(() => useViewSettings.setState({ showErrors: true }));
  await waitFor(
    () => expect(messages().sort()).toEqual(["Undefined control sequence", "x.png was not found"]),
    { timeout: 4000 }
  );
});

test("problems_of_a_text_since_changed_are_not_marked_when_errors_are_shown_again", async () => {
  ipc.markdownRender.mockResolvedValueOnce({
    body: "<h1>A</h1>",
    has_math: false,
    has_code: false,
    has_mermaid: false,
    problems: [{ lines: [3, 3], kind: "image_missing", message: "x.png was not found" }],
  });
  const { host, view } = await mountFile(p("/home/a/notes.md"), "# A\n\n![x](x.png)\n");
  await waitFor(() => expect(host.querySelector(".cm-lintRange-error")).not.toBeNull());
  // The render of the newer text does not come.
  ipc.markdownRender.mockReturnValue(new Promise(() => undefined));
  act(() => view.dispatch({ changes: { from: 0, insert: "new\n\n" } }));
  act(() => useViewSettings.setState({ showErrors: false }));
  act(() => useViewSettings.setState({ showErrors: true }));
  await act(async () => undefined);
  expect(allDiagnostics(view.state)).toEqual([]);
});

test("find_marks_a_new_render_only_once_the_page_has_drawn_it", async () => {
  ipc.markdownRender.mockImplementation(async (_path: WirePath, text: string) => ({
    body: `<p>${text}</p>`,
    has_math: false,
    has_code: false,
    has_mermaid: false,
    problems: [],
  }));
  const { view } = await mountFile(p("/home/a/notes.md"), "kern one\n");
  const frame = screen.getByTitle(/^Preview of /) as HTMLIFrameElement;
  const sent: { id: number; method: string }[] = [];
  vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation((m: unknown) => {
    sent.push(m as { id: number; method: string });
  });
  act(() => frame.dispatchEvent(new Event("load")));
  act(() => useTabs.getState().setMarkdownView("t1", "preview"));
  act(() => void findInMarkdown("t1"));
  const field = within(await screen.findByTestId("preview-find")).getByRole("searchbox");
  fireEvent.change(field, { target: { value: "kern" } });
  const count = (method: string) => sent.filter((m) => m.method === method).length;
  expect(count("find")).toBe(1);
  act(() => view.dispatch({ changes: { from: 0, insert: "kern " } }));
  await waitFor(() => expect(count("show")).toBeGreaterThan(1));
  await act(async () => undefined);
  expect(count("find")).toBe(1);
  const show = sent.filter((m) => m.method === "show").pop()!;
  fromPreview({ kernPreview: 1, id: show.id, result: null });
  await waitFor(() => expect(count("find")).toBe(2));
});

test("in_preview_the_error_keys_and_the_list_show_the_text_at_the_error", async () => {
  ipc.markdownRender.mockResolvedValue({
    body: "<h1>A</h1>",
    has_math: false,
    has_code: false,
    has_mermaid: false,
    problems: [
      { lines: [3, 3], kind: "image_missing", message: "x.png was not found" },
      { lines: [5, 5], kind: "image_missing", message: "y.png was not found" },
    ],
  });
  const text = "# A\n\n![x](x.png)\n\n![y](y.png)\n";
  const { view } = await mountFile(p("/home/a/notes.md"), text);
  await waitFor(() => expect(useDocErrors.getState().byTab.t1).toHaveLength(2), { timeout: 4000 });
  const shownView = () => screen.getByTestId("doc-body").getAttribute("data-md-view");
  const preview = () => act(() => useTabs.getState().setMarkdownView("t1", "preview"));

  preview();
  fireEvent.keyDown(document.body, { key: "F8" });
  expect([shownView(), lineOfCursor(view), view.hasFocus]).toEqual(["split", 3, true]);
  preview();
  fireEvent.keyDown(document.body, { key: "F8", shiftKey: true });
  expect([shownView(), lineOfCursor(view)]).toEqual(["split", 5]);
  preview();
  act(() => useDocErrors.getState().setPanel("t1", true));
  const panel = screen.getByTestId("error-panel");
  fireEvent.click(within(panel).getAllByRole("button", { name: /Ln/ })[0]!);
  expect([shownView(), lineOfCursor(view), view.hasFocus]).toEqual(["split", 3, true]);
  // In Edit the text is shown already, and the view stays.
  act(() => useTabs.getState().setMarkdownView("t1", "edit"));
  fireEvent.keyDown(document.body, { key: "F8" });
  expect(shownView()).toBe("edit");
});

const GUIDE_LINES = Array.from({ length: 40 }, (_, i) => (i === 29 ? "## Setup" : `line ${i + 1}`));
const GUIDE = {
  body: '<h2 id="setup" data-sourcepos="30:1-30:8">Setup</h2>',
  has_math: false,
  has_code: false,
  has_mermaid: false,
  problems: [],
};

/** What the page of the open Markdown file is told to scroll to. */
function scrollsOfPreview() {
  const frame = screen.getByTitle(/^Preview of /) as HTMLIFrameElement;
  const lines: unknown[] = [];
  vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation((m: unknown) => {
    const call = m as { method: string; args: unknown[] };
    if (call.method === "scrollToLine") lines.push(call.args[0]);
  });
  act(() => frame.dispatchEvent(new Event("load")));
  return lines;
}

test("a_heading_asked_for_before_the_file_opened_is_gone_to_on_both_sides", async () => {
  ipc.markdownRender.mockResolvedValue(GUIDE);
  ipc.headingTake.mockResolvedValueOnce("setup");
  const file = p("/home/a/guide.md");
  const { view } = await mountFile(file, GUIDE_LINES.join("\n"));
  expect(ipc.headingTake).toHaveBeenCalledWith(file);
  await waitFor(() => expect(lineOfCursor(view)).toBe(30));
  const lines = scrollsOfPreview();
  expect(lines).toContain(30);
});

test("a_heading_asked_for_in_an_open_file_is_gone_to_and_a_missing_one_says_so", async () => {
  ipc.markdownRender.mockResolvedValue(GUIDE);
  const { view } = await mountFile(p("/home/a/guide.md"), GUIDE_LINES.join("\n"));
  await waitFor(() => expect(handlers["kern://heading-asked"]).toBeDefined());
  await act(async () => undefined);
  const lines = scrollsOfPreview();
  act(() => useTabs.getState().setMarkdownView("t1", "preview"));
  ipc.headingTake.mockResolvedValueOnce("setup");
  await act(async () => handlers["kern://heading-asked"]!(null));
  await waitFor(() => expect(lines).toEqual([30]));
  expect(lineOfCursor(view)).toBe(30);

  ipc.headingTake.mockResolvedValueOnce("gone");
  await act(async () => handlers["kern://heading-asked"]!(null));
  expect(useOps.getState().notice?.text).toBe("guide.md has no heading #gone");
  expect(lines).toEqual([30]);
});

test("a_markdown_tab_in_the_background_shows_its_render_once_it_is_active", async () => {
  const md = p("/home/a/notes.md");
  ipc.textOpen.mockResolvedValue(opened({ path: md, text: "# A\n" }));
  const { rerender } = render(<TextEditor tabId="t1" path={md} active={false} />);
  await waitFor(() => expect(ipc.markdownRender).toHaveBeenCalled());
  const frame = (await screen.findByTitle(/^Preview of /)) as HTMLIFrameElement;
  const methods: string[] = [];
  vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation((m: unknown) => {
    methods.push((m as { method: string }).method);
  });
  act(() => frame.dispatchEvent(new Event("load")));
  await act(async () => undefined);
  expect(methods).not.toContain("show");
  rerender(<TextEditor tabId="t1" path={md} active />);
  await waitFor(() => expect(methods).toContain("show"));
});

test("a_web_link_in_the_preview_asks_before_opening", async () => {
  await mountFile(p("/home/a/notes.md"), "[a](https://example.org/)\n");
  fromPreview({ kernPreview: 1, event: { type: "link", href: "https://example.org/" } });
  expect(await screen.findByText("This document links to an address outside Kern:")).toBeTruthy();
  expect(screen.getByTestId("link-address").textContent).toBe("https://example.org/");
});

test("a_markdown_file_shows_the_view_its_tab_chose", async () => {
  await mountFile(p("/home/a/notes.md"), "# A\n");
  const body = screen.getByTestId("doc-body");
  expect(body.getAttribute("data-md-view")).toBe("split");
  act(() => useTabs.getState().setMarkdownView("t1", "preview"));
  expect(body.getAttribute("data-md-view")).toBe("preview");
  act(() => useTabs.getState().setMarkdownView("t1", "edit"));
  expect(body.getAttribute("data-md-view")).toBe("edit");
  // Back to the text, the text has the focus.
  expect(document.activeElement?.closest(".cm-editor")).not.toBeNull();
});

test("side_by_side_the_preview_follows_the_text_and_the_text_the_preview", async () => {
  const lines = Array.from({ length: 60 }, (_, i) => `line ${i + 1}`).join("\n");
  const { host } = await mountFile(p("/home/a/notes.md"), lines + "\n");
  const frame = screen.getByTitle(/^Preview of /) as HTMLIFrameElement;
  const sent: { method: string; args: unknown[] }[] = [];
  vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation((m: unknown) => {
    sent.push(m as { method: string; args: unknown[] });
  });
  act(() => frame.dispatchEvent(new Event("load")));
  // The text scrolled by the user: the preview is brought to the line at its top.
  fireEvent.scroll(host.querySelector(".cm-scroller")!);
  await waitFor(() => expect(sent.some((m) => m.method === "scrollToLine")).toBe(true));
  // Out of step for a moment, the preview scrolled by the user brings the text along.
  await act(() => new Promise((r) => setTimeout(r, 300)));
  const editor = EditorView.findFromDOM(host.querySelector(".cm-editor") as HTMLElement)!;
  const scrolled = vi.spyOn(editor, "dispatch");
  fromPreview({ kernPreview: 1, event: { type: "scroll", line: 40 } });
  expect(scrolled).toHaveBeenCalled();
  scrolled.mockRestore();
  // In Edit, nothing follows.
  act(() => useTabs.getState().setMarkdownView("t1", "edit"));
  sent.length = 0;
  fireEvent.scroll(host.querySelector(".cm-scroller")!);
  await act(() => new Promise((r) => setTimeout(r, 50)));
  expect(sent.some((m) => m.method === "scrollToLine")).toBe(false);
});

test("find_goes_to_the_preview_shown_alone_and_to_the_text_in_edit", async () => {
  const { host } = await mountFile(p("/home/a/notes.md"), "kern one\nkern two\n");
  const frame = screen.getByTitle(/^Preview of /) as HTMLIFrameElement;
  const sent: { id: number; method: string; args: unknown[] }[] = [];
  vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation((m: unknown) => {
    sent.push(m as { id: number; method: string; args: unknown[] });
  });
  act(() => frame.dispatchEvent(new Event("load")));
  await waitFor(() => expect(ipc.markdownRender).toHaveBeenCalled());
  await act(async () => undefined);
  act(() => useTabs.getState().setMarkdownView("t1", "preview"));
  act(() => void findInMarkdown("t1"));
  const bar = await screen.findByTestId("preview-find");
  const field = within(bar).getByRole("searchbox", { name: "Find" });
  expect(document.activeElement).toBe(field);
  fireEvent.change(field, { target: { value: "kern" } });
  const asked = sent.filter((m) => m.method === "find").pop()!;
  expect(asked.args).toEqual(["kern", { matchCase: false, wholeWord: false }]);
  fromPreview({ kernPreview: 1, id: asked.id, result: { total: 2 } });
  await waitFor(() => expect(sent.some((m) => m.method === "findStep")).toBe(true));
  const step = sent.find((m) => m.method === "findStep")!;
  fromPreview({ kernPreview: 1, id: step.id, result: { current: 1, total: 2 } });
  await waitFor(() => expect(screen.getByTestId("preview-find-count").textContent).toBe("1 of 2"));
  // Escape closes the bar and takes the marks off the page.
  fireEvent.keyDown(field, { key: "Escape" });
  expect(screen.queryByTestId("preview-find")).toBeNull();
  expect(sent.some((m) => m.method === "findClear")).toBe(true);

  // In Edit, Ctrl+F is the text's own find.
  act(() => useTabs.getState().setMarkdownView("t1", "edit"));
  act(() => void findInMarkdown("t1"));
  await waitFor(() => expect(host.querySelector(".cm-search")).not.toBeNull());
});

test("a_file_that_is_not_markdown_has_no_view_and_no_preview", async () => {
  await mountFile(p("/home/a/notes.txt"), "plain\n");
  expect(screen.getByTestId("doc-body").hasAttribute("data-md-view")).toBe(false);
  expect(screen.queryByTestId("markdown-preview")).toBeNull();
});

test("a_json_file_shows_kernkrafts_exact_error_in_place_of_the_parsers", async () => {
  ipc.syntaxCheck.mockResolvedValue([{ from: 8, to: 9, message: "expected value at column 9" }]);
  await mountFile(p("/home/a/data.json"), '{"a": 1,, "b": 2}\n');
  await waitFor(
    () =>
      expect(useDocErrors.getState().byTab.t1?.map((e) => e.message)).toEqual([
        "expected value at column 9",
      ]),
    { timeout: 4000 }
  );
  expect(ipc.syntaxCheck).toHaveBeenCalledWith("json", '{"a": 1,, "b": 2}\n');
});

test("a_markdown_render_that_fails_is_said", async () => {
  ipc.markdownRender.mockRejectedValue({
    kind: "Io",
    message: "/home/a: no such directory",
    path: null,
    details: null,
  });
  await mountFile(p("/home/a/notes.md"), "# A\n");
  await waitFor(() =>
    expect(useOps.getState().notice?.text).toMatch(/^notes\.md could not be rendered/)
  );
});

const LONG = Array.from({ length: 60 }, (_, i) => `line ${i + 1}`).join("\n");
const MD = p("/home/a/notes.md");
/** The scroll positions a text is sent to, by the source line at its top. */
function watchPlacing() {
  return vi.spyOn(scrollSync, "placeText").mockImplementation((_v, _line, settled) => {
    settled();
    return () => undefined;
  });
}

test("a_file_opens_with_the_cursor_and_the_scroll_where_they_were_left", async () => {
  const placed = watchPlacing();
  ipc.placeGet.mockResolvedValue({ text: { top: 30.5, line: 33, column: 4 } });
  const { view } = await mountFile(FILE, LONG);
  expect(view.state.doc.lineAt(view.state.selection.main.head).number).toBe(33);
  expect(useDocStatus.getState().byTab.t1).toMatchObject({ line: 33, col: 5 });
  await waitFor(() => expect(placed).toHaveBeenCalledTimes(1));
  expect(placed.mock.calls[0]![1]).toBe(30.5);
  placed.mockRestore();
});

test("a_place_past_the_end_of_a_file_that_got_shorter_is_its_end", async () => {
  ipc.placeGet.mockResolvedValue({ text: { top: 900, line: 950, column: 80 } });
  const { view } = await mountFile(FILE, "one\ntwo");
  expect(view.state.selection.main.head).toBe(7);
});

test("a_file_opened_in_the_background_is_placed_when_it_is_shown", async () => {
  const placed = watchPlacing();
  ipc.placeGet.mockResolvedValue({ text: { top: 30, line: 1, column: 0 } });
  ipc.textOpen.mockResolvedValue(opened({ text: LONG }));
  const { rerender } = render(<TextEditor tabId="t1" path={FILE} active={false} />);
  await waitFor(() => expect(document.querySelector(".cm-content")).not.toBeNull());
  expect(placed).not.toHaveBeenCalled();
  rerender(<TextEditor tabId="t1" path={FILE} active />);
  await waitFor(() => expect(placed).toHaveBeenCalledTimes(1));
  placed.mockRestore();
});

test("the_cursor_and_the_view_chosen_are_kept_when_the_file_closes", async () => {
  const { view, unmount } = await mountFile(MD, LONG);
  act(() => view.dispatch({ selection: { anchor: view.state.doc.line(9).from + 2 } }));
  act(() => useTabs.getState().setMarkdownView("t1", "preview"));
  unmount();
  await waitFor(() =>
    expect(ipc.placePut).toHaveBeenCalledWith(MD, {
      text: { top: 1, line: 9, column: 2 },
      markdown_view: "preview",
    })
  );
});

test("opening_a_file_and_closing_it_keeps_nothing", async () => {
  const { unmount } = await mountFile(MD, LONG);
  await act(() => flushPlaces());
  unmount();
  await act(async () => undefined);
  expect(ipc.placePut).not.toHaveBeenCalled();
});

test("a_markdown_file_opens_in_the_view_it_was_left_in_unless_its_tab_chose", async () => {
  ipc.placeGet.mockResolvedValue({ markdown_view: "edit" });
  const { unmount } = await mountFile(MD, "# A\n");
  expect(screen.getByTestId("doc-body").getAttribute("data-md-view")).toBe("edit");
  unmount();
  useTabs.setState({
    tabs: [{ id: "t1", kind: "doc", path: MD, dirty: false, markdownView: "preview" }],
  });
  await mount();
  expect(screen.getByTestId("doc-body").getAttribute("data-md-view")).toBe("preview");
});

test("a_preview_opens_where_it_was_left_and_again_once_its_drawing_is_done", async () => {
  ipc.placeGet.mockResolvedValue({ markdown_view: "preview", preview_top: 40.5 });
  // The render waits, so the page is listened to before it is shown anything.
  let finish!: (r: unknown) => void;
  ipc.markdownRender.mockReturnValue(new Promise((r) => (finish = r)));
  const { unmount } = await mountFile(MD, LONG);
  const frame = screen.getByTitle(/^Preview of /) as HTMLIFrameElement;
  const sent: { method: string; args: unknown[] }[] = [];
  vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation((m: unknown) => {
    sent.push(m as { method: string; args: unknown[] });
  });
  act(() => frame.dispatchEvent(new Event("load")));
  await act(async () =>
    finish({ body: "", has_math: false, has_code: false, has_mermaid: true, problems: [] })
  );
  const order = () => sent.map((m) => m.method).filter((m) => m === "show" || m === "scrollToLine");
  await waitFor(() => expect(order()).toEqual(["show", "scrollToLine"]));
  fromPreview({ kernPreview: 1, event: { type: "problems", problems: [], token: 1 } });
  expect(order()).toEqual(["show", "scrollToLine", "scrollToLine"]);
  expect(sent.filter((m) => m.method === "scrollToLine").map((m) => m.args)).toEqual([
    [40.5],
    [40.5],
  ]);
  // Where the page settles is not a move; a scroll of the user's is.
  fromPreview({ kernPreview: 1, event: { type: "scroll", line: 40.51 } });
  fromPreview({ kernPreview: 1, event: { type: "scroll", line: 12 } });
  unmount();
  await waitFor(() => expect(ipc.placePut.mock.calls).toEqual([[MD, { preview_top: 12 }]]));
});

test("a_plain_text_file_is_underlined_and_a_suggestion_takes_the_words_place", async () => {
  useViewSettings.setState({ loaded: true, spelling: true, spellingLanguage: "en-GB" });
  ipc.textOpen.mockResolvedValue(opened({ text: "teh end" }));
  ipc.spellCheck.mockResolvedValue([{ from: 0, to: 3, word: "teh" }]);
  const { view, content, host } = await mount();
  await waitFor(() => expect(host.querySelector(".kern-misspelled")?.textContent).toBe("teh"));
  expect(ipc.spellCheck).toHaveBeenLastCalledWith("teh end", "en-GB", false);
  act(() => view.dispatch({ selection: { anchor: 1 } }));
  fireEvent.keyDown(content, { key: "F10", code: "F10", shiftKey: true });
  fireEvent.click(await screen.findByRole("menuitem", { name: "the" }));
  expect(view.state.doc.toString()).toBe("the end");
  expect(screen.queryByTestId("action-menu")).toBeNull();
});

test("code_files_ask_nothing", async () => {
  useViewSettings.setState({ loaded: true, spelling: true });
  const { host } = await mountFile(p("/home/a/main.rs"), "fn main() {}\n");
  await waitFor(() => expect(host.querySelector(".tok-keyword")).not.toBeNull());
  await act(() => new Promise((r) => setTimeout(r, 50)));
  expect(ipc.spellCheck).not.toHaveBeenCalled();
});
