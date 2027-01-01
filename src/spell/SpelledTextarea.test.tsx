// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useRef, useState } from "react";
import { beforeEach, expect, test, vi } from "vitest";

const ipc = vi.hoisted(() => ({ spellCheck: vi.fn(), spellSuggest: vi.fn() }));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));

import { useViewSettings } from "../files/view-settings";
import { shiftMarks } from "./shift-marks";
import { SpelledTextarea } from "./SpelledTextarea";

beforeEach(() => {
  useViewSettings.setState({ loaded: true, spelling: true, spellingLanguage: "en-US" });
  ipc.spellCheck.mockReset().mockImplementation(async (text: string) => {
    const at = text.indexOf("teh");
    return at < 0 ? [] : [{ from: at, to: at + 3, word: "teh" }];
  });
  ipc.spellSuggest.mockReset().mockResolvedValue(["the"]);
});

/** Long enough for a first render while other test files run beside this one. */
const SLOW = { timeout: 5000 };

const escaped = vi.fn();

function Box(props: { initial: string }) {
  const [value, setValue] = useState(props.initial);
  const field = useRef<HTMLTextAreaElement>(null);
  return (
    <SpelledTextarea
      field={field}
      aria-label="Note"
      value={value}
      onValue={setValue}
      onKeyDown={(e) => e.key === "Escape" && escaped()}
    />
  );
}

const underlined = () =>
  [...document.querySelectorAll(".kern-misspelled")].map((e) => e.textContent);

test("an unknown word is underlined, moves with the text and is replaced from the menu", async () => {
  render(<Box initial="see teh cat" />);
  const box = screen.getByLabelText<HTMLTextAreaElement>("Note");
  expect(box).toHaveAttribute("spellcheck", "false");
  await waitFor(() => expect(underlined()).toEqual(["teh"]), SLOW);
  fireEvent.change(box, { target: { value: "I see teh cat" } });
  expect(underlined()).toEqual(["teh"]);
  box.setSelectionRange(7, 7);
  fireEvent.keyDown(box, { key: "F10", shiftKey: true });
  fireEvent.click(await screen.findByRole("menuitem", { name: "the" }));
  expect(box.value).toBe("I see the cat");
  expect(screen.queryByTestId("action-menu")).toBeNull();
});

test("Escape closes the menu and is not the box's", async () => {
  render(<Box initial="teh" />);
  const box = screen.getByLabelText<HTMLTextAreaElement>("Note");
  await waitFor(() => expect(underlined()).toEqual(["teh"]), SLOW);
  box.setSelectionRange(1, 1);
  fireEvent.keyDown(box, { key: "ContextMenu" });
  fireEvent.keyDown(await screen.findByRole("menuitem", { name: "the" }), { key: "Escape" });
  expect(screen.queryByTestId("action-menu")).toBeNull();
  expect(escaped).not.toHaveBeenCalled();
});

test("marks before an edit stay, those after it move and the edited word's goes", () => {
  const marks = [
    { from: 0, to: 3, word: "teh" },
    { from: 8, to: 11, word: "teh" },
  ];
  expect(shiftMarks(marks, "teh and teh", "teh and more teh")).toEqual([
    marks[0],
    { from: 13, to: 16, word: "teh" },
  ]);
  expect(shiftMarks(marks, "teh and teh", "tehx and teh")).toEqual([
    { from: 9, to: 12, word: "teh" },
  ]);
  expect(shiftMarks(marks, "teh and teh", "teh and teh")).toEqual(marks);
});
