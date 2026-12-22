// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { beforeEach, expect, test, vi } from "vitest";
import type { WirePath } from "../ipc";

const ipc = vi.hoisted(() => ({ linkedFile: vi.fn(), headingAsk: vi.fn() }));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));
const files = vi.hoisted(() => ({ openInKern: vi.fn() }));
vi.mock("../files/open-entries", () => files);

import { useOps } from "../ops/useOps";
import { useLinkPrompt } from "../pdf/pdf-link-prompt";
import { fileLink, followPreviewLink } from "./preview-links";

const p = (v: string): WirePath => ({ k: "Utf8", v });
const DOC = p("/home/a/README.md");
const GUIDE = p("/home/a/docs/guide.md");

let said: string[];
beforeEach(() => {
  useLinkPrompt.setState({ byTab: {} });
  said = [];
  vi.spyOn(useOps.getState(), "notify").mockImplementation((t: string) => void said.push(t));
  ipc.linkedFile.mockReset().mockResolvedValue({ state: "file", path: GUIDE });
  ipc.headingAsk.mockReset().mockResolvedValue(null);
  files.openInKern.mockReset().mockResolvedValue([]);
});

test("a_web_mail_or_phone_link_asks_first_in_the_tabs_prompt", () => {
  void followPreviewLink("t1", DOC, "https://example.org/a?b=1");
  expect(useLinkPrompt.getState().byTab).toEqual({ t1: "https://example.org/a?b=1" });
  void followPreviewLink("t2", DOC, "mailto:a@example.org");
  expect(useLinkPrompt.getState().byTab.t2).toBe("mailto:a@example.org");
  expect(said).toEqual([]);
});

test("a_link_to_a_place_in_the_page_is_left_to_the_page", () => {
  void followPreviewLink("t1", DOC, "#install");
  expect(useLinkPrompt.getState().byTab).toEqual({});
  expect(said).toEqual([]);
});

test("any_other_link_is_not_followed_and_says_so", () => {
  for (const href of [
    "//host/a.md",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "",
    "?a=1",
    "bad%zz.md",
  ]) {
    void followPreviewLink("t1", DOC, href);
  }
  expect(useLinkPrompt.getState().byTab).toEqual({});
  expect(said).toHaveLength(6);
  expect(said[0]).toMatch(/^Kern does not follow this link/);
});

test("a_relative_link_names_a_file_and_maybe_a_heading", () => {
  expect(fileLink("docs/my%20guide.md?x=1#set-up")).toEqual({
    file: "docs/my guide.md",
    heading: "set-up",
  });
  expect(fileLink("../a+b.md")).toEqual({ file: "../a+b.md", heading: null });
  expect(fileLink("a.md#")).toEqual({ file: "a.md", heading: null });
  expect(fileLink("a.md#caf%C3%A9")?.heading).toBe("café");
});

test("a_link_to_a_file_opens_it_in_kern", async () => {
  await followPreviewLink("t1", DOC, "docs/guide.md");
  expect(ipc.linkedFile).toHaveBeenCalledWith(DOC, "docs/guide.md");
  expect(files.openInKern).toHaveBeenCalledWith([GUIDE]);
  expect(ipc.headingAsk).not.toHaveBeenCalled();
  expect(said).toEqual([]);
});

test("a_link_with_a_heading_asks_for_it_once_the_file_is_open", async () => {
  await followPreviewLink("t1", DOC, "docs/guide.md#setup");
  expect(ipc.headingAsk).toHaveBeenCalledWith(GUIDE, "setup");
  // Only a Markdown file has headings to go to.
  ipc.headingAsk.mockClear();
  ipc.linkedFile.mockResolvedValue({ state: "file", path: p("/home/a/book.pdf") });
  await followPreviewLink("t1", DOC, "book.pdf#page=3");
  expect(ipc.headingAsk).not.toHaveBeenCalled();
});

test.each([
  ["missing", "there is no such file"],
  ["folder", "it is a folder"],
  ["other_type", "Kern does not open files of its type"],
])("a_link_that_leads_to_%s_opens_nothing_and_says_why", async (state, why) => {
  ipc.linkedFile.mockResolvedValue({ state });
  await followPreviewLink("t1", DOC, "x.bin");
  expect(files.openInKern).not.toHaveBeenCalled();
  expect(said).toEqual([`x.bin was not opened: ${why}`]);
});

test("a_file_that_does_not_open_says_why_and_no_heading_is_asked_for", async () => {
  const gone = { kind: "Io", message: "it went away", path: null, details: null };
  files.openInKern.mockResolvedValue([gone]);
  await followPreviewLink("t1", DOC, "docs/guide.md#setup");
  expect(said).toEqual(["docs/guide.md was not opened: Io: it went away"]);
  expect(ipc.headingAsk).not.toHaveBeenCalled();
});
