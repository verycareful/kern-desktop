// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { beforeEach, expect, test } from "vitest";
import type { WirePath } from "../ipc";
import type { HandedDoc } from "./handed-doc";
import { useTabs, type Tab } from "../store/tabs";
import {
  DEFAULT_MARKDOWN_VIEW,
  isMarkdownTab,
  isMarkdownView,
  markdownViewOf,
} from "./markdown-view";

const p = (v: string): WirePath => ({ k: "Utf8", v });
const doc = (path: string, extra: Partial<Tab> = {}): Tab =>
  ({ id: "d", kind: "doc", path: p(path), dirty: false, ...extra }) as Tab;

beforeEach(() => useTabs.setState({ tabs: [], activeId: null }));

test("the_three_views_and_nothing_else_are_views", () => {
  expect(["edit", "preview", "split"].every(isMarkdownView)).toBe(true);
  for (const v of ["", "Edit", "wide", 1, null, undefined]) expect(isMarkdownView(v)).toBe(false);
});

test("a_markdown_tab_is_a_text_tab_of_a_markdown_file", () => {
  expect(isMarkdownTab(doc("/a/notes.md"))).toBe(true);
  expect(isMarkdownTab(doc("/a/README.markdown"))).toBe(true);
  expect(isMarkdownTab(doc("/a/notes.txt"))).toBe(false);
  expect(isMarkdownTab(doc("/a/notes.md", { format: "pdf" } as Partial<Tab>))).toBe(false);
  expect(isMarkdownTab({ id: "t", kind: "trash" })).toBe(false);
  expect(isMarkdownTab(null)).toBe(false);
});

test("a_tab_shows_both_sides_until_it_chooses", () => {
  expect(DEFAULT_MARKDOWN_VIEW).toBe("split");
  expect(markdownViewOf(doc("/a/notes.md"))).toBe("split");
  expect(markdownViewOf(doc("/a/notes.md", { markdownView: "edit" } as Partial<Tab>))).toBe("edit");
});

test("the_view_is_kept_per_tab_and_a_handed_view_is_taken", () => {
  const tabs = useTabs.getState();
  const handed: HandedDoc = {
    text: "a",
    saved: "a",
    stamp: "s",
    ending: "lf",
    bom: false,
    read_only: null,
    markdown_view: "preview",
  };
  expect(tabs.openDocAs("one", p("/a/one.md"))).toBe(true);
  expect(tabs.openDocAs("two", p("/a/two.md"), handed)).toBe(true);
  useTabs.getState().setMarkdownView("one", "edit");
  const byId = (id: string) => useTabs.getState().tabs.find((t) => t.id === id);
  expect(markdownViewOf(byId("one"))).toBe("edit");
  expect(markdownViewOf(byId("two"))).toBe("preview");
});
