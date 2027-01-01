// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { beforeEach, expect, test, vi } from "vitest";

const ipc = vi.hoisted(() => ({
  spellCheck: vi.fn(),
  spellSuggest: vi.fn(),
  spellingWord: vi.fn(),
}));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));

import { noticesShown, useOps } from "../ops/useOps";
import { isProse } from "./prose";
import { misspellings, spellSections } from "./spelling";

const said = () => noticesShown(useOps.getState()).map((n) => n.text);

beforeEach(() => {
  useOps.setState({ notice: null, earlier: [] });
  ipc.spellCheck.mockReset();
  ipc.spellSuggest.mockReset().mockResolvedValue(["the", "tea"]);
  ipc.spellingWord.mockReset().mockResolvedValue({});
});

test("code_files_ask_nothing: only Markdown and plain text are prose", () => {
  expect(isProse("/a/readme.md", "markdown", null)).toBe("markdown");
  expect(isProse("/a/notes.txt", null, null)).toBe("plain");
  expect(isProse("/a/README", null, "text/plain")).toBe("plain");
  expect(isProse("/a/main.rs", "rust", "text/rust")).toBeNull();
  expect(isProse("/a/settings.json", "json", null)).toBeNull();
  expect(isProse("/a/app.log", null, "text/x-log")).toBeNull();
});

test("a missing dictionary is said once", async () => {
  ipc.spellCheck.mockRejectedValue({ kind: "NoDictionary", message: "there is none for fr-FR" });
  expect(await misspellings("bonjour", "fr-FR", false)).toEqual([]);
  expect(await misspellings("salut", "fr-FR", false)).toEqual([]);
  expect(said()).toEqual(["Spelling is not checked for fr-FR: there is no dictionary for it."]);
});

const run = async (label: string, replace?: (text: string) => void) => {
  const sections = await spellSections({
    word: "teh",
    language: "en-US",
    document: "t1",
    replace,
  });
  const found = sections.flatMap((s) => s.actions).find((a) => a.label === label);
  found?.run(null as never);
  return sections.flatMap((s) => s.actions).map((a) => a.label);
};

test("the menu offers the suggestions, Ignore and Add to dictionary", async () => {
  const replace = vi.fn();
  expect(await run("tea", replace)).toEqual(["the", "tea", "Ignore", "Add to dictionary"]);
  expect(replace).toHaveBeenCalledWith("tea");
  await run("Add to dictionary", replace);
  expect(ipc.spellingWord).toHaveBeenCalledWith("teh", true);
});

test("a text that cannot be changed is offered no replacement", async () => {
  expect(await run("Ignore")).toEqual(["Ignore", "Add to dictionary"]);
  expect(ipc.spellSuggest).not.toHaveBeenCalled();
});

test("no suggestion is said in the menu", async () => {
  ipc.spellSuggest.mockResolvedValue([]);
  expect((await run("", vi.fn()))[0]).toBe("No suggestions");
});
