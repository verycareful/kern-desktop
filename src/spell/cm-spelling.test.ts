// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, runScopeHandlers } from "@codemirror/view";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const ipc = vi.hoisted(() => ({ spellCheck: vi.fn() }));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));

import { spellingExtension, type EditorSpelling } from "./cm-spelling";
import { SPELL_PAUSE_MS } from "./spelling";

/** Stands in for the dictionary: every "teh" and "kern" of the text is unknown. */
const unknown = (text: string) =>
  [...text.matchAll(/\b(teh|kern)\b/g)].map((m) => ({
    from: m.index,
    to: m.index + m[0].length,
    word: m[0],
  }));

const onMenu = vi.fn();
const settings = (over: Partial<EditorSpelling> = {}): EditorSpelling => ({
  on: true,
  language: "en-US",
  words: [],
  ignored: new Set(),
  markdown: false,
  onMenu,
  ...over,
});

const part = new Compartment();
let view: EditorView;

const edit = (from: number, to: number, insert: string) =>
  view.dispatch({ changes: { from, to, insert }, userEvent: "input.type" });
const setTo = (s: EditorSpelling) =>
  view.dispatch({ effects: part.reconfigure(spellingExtension(s)) });
const rest = () => vi.advanceTimersByTimeAsync(SPELL_PAUSE_MS);
const underlined = () =>
  [...view.dom.querySelectorAll(".kern-misspelled")].map((e) => e.textContent);

function open(doc: string, s = settings()) {
  view = new EditorView({
    parent: document.body,
    state: EditorState.create({ doc, extensions: [part.of(spellingExtension(s))] }),
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  ipc.spellCheck.mockReset();
  ipc.spellCheck.mockImplementation(async (text: string) => unknown(text));
  onMenu.mockReset();
});
afterEach(() => {
  view.destroy();
  vi.useRealTimers();
});

test("marks_follow_the_text_while_typing", async () => {
  open("see teh cat");
  await rest();
  expect(underlined()).toEqual(["teh"]);
  // Text typed before the word moves its underline with it, before any new check.
  edit(0, 0, "now ");
  expect(underlined()).toEqual(["teh"]);
  // Typing inside the word takes its underline away until it is checked again.
  edit(9, 9, "x");
  expect(underlined()).toEqual([]);
  expect(ipc.spellCheck).toHaveBeenCalledTimes(1);
  await rest();
  expect(ipc.spellCheck).toHaveBeenLastCalledWith("now see txeh cat", "en-US", false);
});

test("an_old_answer_is_dropped", async () => {
  const answers: ((v: unknown) => void)[] = [];
  ipc.spellCheck.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
  open("teh");
  await vi.advanceTimersByTimeAsync(0);
  edit(0, 0, "the ");
  answers[0]!([{ from: 0, to: 3, word: "teh" }]);
  await vi.advanceTimersByTimeAsync(0);
  expect(underlined()).toEqual([]);
  await rest();
  answers[1]!([{ from: 4, to: 7, word: "teh" }]);
  await vi.advanceTimersByTimeAsync(0);
  expect(underlined()).toEqual(["teh"]);
});

test("add_to_dictionary_clears_every_mark_of_the_word", async () => {
  open("kern and teh and kern");
  await rest();
  expect(underlined()).toEqual(["kern", "teh", "kern"]);
  // The word is now one of the user's: the checker is asked again and knows it.
  ipc.spellCheck.mockImplementation(async (text: string) =>
    unknown(text).filter((m) => m.word !== "kern")
  );
  setTo(settings({ words: ["kern"] }));
  await vi.advanceTimersByTimeAsync(0);
  expect(underlined()).toEqual(["teh"]);
});

test("an ignored word loses its marks at once and is not marked again", async () => {
  open("kern and teh and kern");
  await rest();
  setTo(settings({ ignored: new Set(["kern"]) }));
  expect(underlined()).toEqual(["teh"]);
  await vi.advanceTimersByTimeAsync(0);
  expect(underlined()).toEqual(["teh"]);
});

test("turned off, nothing is asked and no mark stays", async () => {
  open("teh", settings({ on: false }));
  await rest();
  expect(ipc.spellCheck).not.toHaveBeenCalled();
  setTo(settings());
  await vi.advanceTimersByTimeAsync(0);
  expect(underlined()).toEqual(["teh"]);
  setTo(settings({ on: false }));
  expect(underlined()).toEqual([]);
});

test("a Markdown file is checked from its start, as Markdown", async () => {
  open("```\nteh\n```\n", settings({ markdown: true }));
  await rest();
  expect(ipc.spellCheck).toHaveBeenCalledWith("```\nteh\n```\n", "en-US", true);
});

test("the menu key opens the menu over the word at the cursor, and nowhere else", async () => {
  open("see teh cat");
  await rest();
  const press = () =>
    runScopeHandlers(view, new KeyboardEvent("keydown", { key: "F10", shiftKey: true }), "editor");
  view.dispatch({ selection: { anchor: 9 } });
  expect(press()).toBe(false);
  view.dispatch({ selection: { anchor: 5 } });
  expect(press()).toBe(true);
  expect(onMenu).toHaveBeenCalledWith(
    { from: 4, to: 7, word: "teh" },
    expect.any(Number),
    expect.any(Number)
  );
});
