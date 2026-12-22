// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { EditorView } from "@codemirror/view";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const ipc = vi.hoisted(() => ({
  codeOpen: vi.fn(),
  codeEdit: vi.fn(),
  codeHighlight: vi.fn(),
  codeCheck: vi.fn(),
  codeClose: vi.fn(),
}));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));

import { codeSession, type CodeSession } from "./code-session";
import { fakeCodeDocuments } from "./test-code-documents";

let view: EditorView;
let session: CodeSession;
let kernkraft: ReturnType<typeof fakeCodeDocuments>;

beforeEach(() => {
  kernkraft = fakeCodeDocuments();
  const { open: _open, ...calls } = kernkraft;
  for (const [name, call] of Object.entries(calls)) {
    ipc[name as keyof typeof ipc].mockReset().mockImplementation(call);
  }
  view = new EditorView({ doc: "one\ntwo\nthree", extensions: codeSession("rust") });
  session = view.plugin(codeSession("rust"))!;
});
afterEach(() => view.destroy());

/** The text kernkraft holds when a question about the editor's text is asked. */
const heldText = () =>
  session.ask(view.state.doc, async (handle, revision) => {
    expect(kernkraft.open.get(handle)?.revision).toBe(revision);
    return kernkraft.open.get(handle)?.text;
  });

test("the_text_is_sent_once_and_then_only_what_changed", async () => {
  expect(await heldText()).toBe("one\ntwo\nthree");
  view.dispatch({
    changes: [
      { from: 0, to: 3, insert: "1" },
      { from: 8, insert: "\n😀" },
    ],
  });
  view.dispatch({ changes: { from: 0, insert: "// " } });
  expect(await heldText()).toBe(view.state.doc.toString());
  expect(await heldText()).toBe(view.state.doc.toString());
  expect(ipc.codeOpen).toHaveBeenCalledTimes(1);
  expect(ipc.codeEdit.mock.calls).toEqual([
    [
      1,
      0,
      [
        { from: 0, to: 3, text: "// 1" },
        { from: 8, to: 8, text: "\n😀" },
      ],
    ],
  ]);
});

test("an_edit_made_while_a_call_runs_is_sent_with_the_next", async () => {
  let opened: () => void = () => {};
  ipc.codeOpen.mockImplementationOnce(async (language: string, text: string) => {
    await new Promise<void>((resolve) => (opened = resolve));
    return kernkraft.codeOpen(language, text);
  });
  const first = heldText();
  await vi.waitFor(() => expect(ipc.codeOpen).toHaveBeenCalled());
  view.dispatch({ changes: { from: 0, insert: "x" } });
  const second = heldText();
  opened();
  expect(await first).toBe("one\ntwo\nthree");
  expect(await second).toBe("xone\ntwo\nthree");
});

test("a_question_about_a_text_since_changed_is_not_asked", async () => {
  const doc = view.state.doc;
  view.dispatch({ changes: { from: 0, insert: "x" } });
  const question = vi.fn();
  expect(await session.ask(doc, question)).toBeNull();
  expect(question).not.toHaveBeenCalled();
  expect(ipc.codeOpen).not.toHaveBeenCalled();
});

test.each(["WrongRevision", "BadChange", "UnknownHandle", "SessionPoisoned"])(
  "the_text_is_opened_again_after_%s",
  async (kind) => {
    await heldText();
    view.dispatch({ changes: { from: 0, insert: "x" } });
    ipc.codeEdit.mockRejectedValueOnce({ kind, message: kind, path: null, details: null });
    expect(await heldText()).toBe("xone\ntwo\nthree");
    expect(ipc.codeOpen).toHaveBeenCalledTimes(2);
    expect(ipc.codeClose).toHaveBeenCalledWith(1);
  }
);

test("another_failure_is_the_askers_and_the_next_question_works", async () => {
  await heldText();
  const failure = { kind: "Ipc", message: "gone", path: null, details: null };
  await expect(session.ask(view.state.doc, () => Promise.reject(failure))).rejects.toEqual(failure);
  expect(await heldText()).toBe("one\ntwo\nthree");
});

test("closing_the_editor_closes_the_document", async () => {
  await heldText();
  view.destroy();
  await vi.waitFor(() => expect(kernkraft.open.size).toBe(0));
});

test("an_editor_closed_while_its_text_opens_leaves_nothing_open", async () => {
  const asked = heldText();
  await vi.waitFor(() => expect(ipc.codeOpen).toHaveBeenCalled());
  view.destroy();
  await asked;
  await vi.waitFor(() => expect(kernkraft.open.size).toBe(0));
});
