// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";

const ipc = vi.hoisted(() => ({ spellLanguages: vi.fn(), spellingWord: vi.fn() }));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));

import { useSettingsDraft } from "./settings-draft";
import { SpellingRows } from "./SpellingRows";
import { SETTINGS } from "./test-settings";

beforeEach(() => {
  useSettingsDraft.getState().reset();
  useSettingsDraft.setState({ stored: SETTINGS });
  ipc.spellingWord.mockReset().mockResolvedValue(SETTINGS);
  ipc.spellLanguages.mockResolvedValue({
    languages: [{ tag: "en-GB" }, { tag: "en-US" }, { tag: "de-DE" }],
    problems: ["/usr/share/hunspell cannot be read: denied"],
  });
});

test("the language is picked from the dictionaries there are, and kept with Save", async () => {
  render(<SpellingRows settings={SETTINGS} />);
  await screen.findByRole("option", { name: "de-DE" });
  fireEvent.change(screen.getByLabelText("Language"), { target: { value: "en-GB" } });
  expect(useSettingsDraft.getState().draft).toEqual({ spelling_language: "en-GB" });
  fireEvent.click(screen.getByRole("switch", { name: "Check spelling" }));
  expect(useSettingsDraft.getState().draft).toMatchObject({ spelling: false });
  expect(screen.getByRole("alert")).toHaveTextContent("cannot be read");
});

test("words are added and taken out at once", async () => {
  render(<SpellingRows settings={{ ...SETTINGS, spelling_words: ["zoxide"] }} />);
  fireEvent.click(screen.getByRole("button", { name: "Remove zoxide" }));
  expect(ipc.spellingWord).toHaveBeenCalledWith("zoxide", false);
  fireEvent.change(screen.getByLabelText("Word to add"), { target: { value: " kernkraft " } });
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  expect(ipc.spellingWord).toHaveBeenLastCalledWith("kernkraft", true);
  await waitFor(() => expect(screen.getByLabelText("Word to add")).toHaveValue(""));
  expect(useSettingsDraft.getState().draft).toEqual({});
});
