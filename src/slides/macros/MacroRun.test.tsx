// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { MacroEnded, MacroEvent } from "../../ipc";

const ipc = vi.hoisted(() => ({
  slidesMacros: vi.fn(),
  slidesAnswerMacro: vi.fn(),
  slidesStopMacro: vi.fn(),
}));
vi.mock("../../ipc", async (orig) => ({ ...(await orig<typeof import("../../ipc")>()), ...ipc }));

import { forgetMacros } from "./consent";
import { boxButtons } from "./macro-text";
import { MacroRun } from "./MacroRun";

const ENDED: MacroEnded = {
  redrawn: [],
  layers: [],
  slides: null,
  caret: null,
  modified: false,
  undo: null,
  redo: null,
  error: null,
  kept: false,
};

const MACROS = {
  modules: [{ name: "Module1", kind: "standard", source: 'Sub Hello()\nMsgBox "<b>hi</b>"\n' }],
  macros: [{ name: "Module1.Hello", takesShape: false }],
  notices: [{ kind: "refused", module: "Module1", line: 3, name: "Shell" }],
  problem: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  forgetMacros(7);
  ipc.slidesMacros.mockResolvedValue(MACROS);
  ipc.slidesAnswerMacro.mockResolvedValue({ answered: true });
  ipc.slidesStopMacro.mockResolvedValue({ stopping: true });
});
afterEach(cleanup);

/** A run that stays under way until `end` is called. */
const open = async () => {
  let hear: (event: MacroEvent) => void = () => undefined;
  let end: (ended: MacroEnded) => void = () => undefined;
  const start = vi.fn((h: (event: MacroEvent) => void) => {
    hear = h;
    return new Promise<MacroEnded>((resolve) => {
      end = resolve;
    });
  });
  const onClose = vi.fn();
  const view = await act(async () =>
    render(
      <MacroRun handle={7} request={{ name: "Module1.Hello" }} start={start} onClose={onClose} />
    )
  );
  return {
    start,
    onClose,
    view,
    hear: (event: MacroEvent) => act(async () => hear(event)),
    end: (ended: Partial<MacroEnded> = {}) => act(async () => end({ ...ENDED, ...ended })),
  };
};
const press = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });

test("the code and what to look at are shown before a run, with Cancel focused", async () => {
  const { start, onClose } = await open();
  expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  expect(screen.getByRole("list", { name: "Look at these first" })).toHaveTextContent(
    "Module1, line 3: Shell reaches outside the presentation."
  );
  expect(screen.getByLabelText("Code")).toHaveTextContent('MsgBox "<b>hi</b>"');
  expect(start).not.toHaveBeenCalled();
  await press("Cancel");
  expect(start).not.toHaveBeenCalled();
  expect(onClose).toHaveBeenCalled();
});

test("a yes holds for the deck, and a no does not", async () => {
  await open();
  await press("Cancel");
  cleanup();
  const first = await open();
  await press("Run");
  expect(first.start).toHaveBeenCalledTimes(1);
  cleanup();
  const second = await open();
  expect(screen.queryByTestId("macro-ask")).toBeNull();
  expect(second.start).toHaveBeenCalledTimes(1);
});

test("a message box text is shown as text", async () => {
  const run = await open();
  await press("Run");
  await run.hear({ type: "message", prompt: "<img src=x onerror=1>", buttons: 4, title: "<b>" });
  const box = screen.getByTestId("macro-box");
  expect(box).toHaveTextContent("<img src=x onerror=1>");
  expect(box.querySelector("img, b")).toBeNull();
  await press("No");
  expect(ipc.slidesAnswerMacro).toHaveBeenCalledWith(7, { button: 7 });
});

test("an input box answers what was typed, and empty where cancelled", async () => {
  const run = await open();
  await press("Run");
  await run.hear({ type: "input", prompt: "Name?", title: "Quiz", default: "Ada" });
  expect(screen.getByRole("textbox")).toHaveValue("Ada");
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Grace" } });
  await press("OK");
  expect(ipc.slidesAnswerMacro).toHaveBeenLastCalledWith(7, { text: "Grace" });
  await run.hear({ type: "input", prompt: "Again?", title: "Quiz", default: "" });
  await press("Cancel");
  expect(ipc.slidesAnswerMacro).toHaveBeenLastCalledWith(7, { text: "" });
});

test("a failed macro asks what to keep, and says how it ended", async () => {
  const run = await open();
  await press("Run");
  const error = {
    kind: "runtime",
    module: "Module1",
    line: 4,
    number: 11,
    name: null,
    message: "Module1 line 4: division by zero",
  };
  await run.hear({ type: "keep", error });
  await press("Take them back");
  expect(ipc.slidesAnswerMacro).toHaveBeenCalledWith(7, { keep: false });
  await run.hear({ type: "print", line: "score 3" });
  await run.end({ error });
  expect(screen.getByRole("alert")).toHaveTextContent("division by zero");
  expect(screen.getByLabelText("Printed by the macro")).toHaveTextContent("score 3");
});

test("the window answers while a macro loops", async () => {
  const run = await open();
  await press("Run");
  await press("Stop");
  expect(ipc.slidesStopMacro).toHaveBeenCalledWith(7);
  await run.end({ error: { ...stopped } });
  expect(screen.getByRole("alert")).toHaveTextContent("stopped");
});
const stopped = {
  kind: "stopped",
  module: null,
  line: null,
  number: null,
  name: null,
  message: "the macro was stopped",
};

test("a run whose window goes is stopped", async () => {
  const run = await open();
  await press("Run");
  await act(async () => run.view.unmount());
  expect(ipc.slidesStopMacro).toHaveBeenCalledWith(7);
});

test("a box style gives its buttons, its default and what Escape answers", () => {
  expect(boxButtons(0)).toEqual({ buttons: [["OK", 1]], chosen: 0, escape: 1 });
  // vbYesNoCancel with the second button as the default.
  expect(boxButtons(3 + 256)).toMatchObject({ chosen: 1, escape: 2 });
  // vbYesNo asks for a choice.
  expect(boxButtons(4).escape).toBeNull();
});
