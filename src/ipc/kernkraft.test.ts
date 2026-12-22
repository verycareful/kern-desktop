// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { beforeEach, describe, expect, test, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("./invoke", () => ({ invoke }));

import {
  codeCheck,
  codeClose,
  codeEdit,
  codeHighlight,
  codeLanguage,
  codeOpen,
  launchApp,
  markdownRender,
  openDefault,
  openTerminal,
  openUrl,
  syntaxCheck,
  textSave,
} from "./kernkraft";
import { forgetLaunches, launchedWithin } from "./launches";
import type { WirePath } from "./wire-path";

const PATH: WirePath = { k: "Utf8", v: "/home/a/notes.md" };

describe("textSave", () => {
  beforeEach(() => {
    invoke.mockReset();
    invoke.mockResolvedValue("s1:next");
  });

  test("passes_what_the_save_expects_to_invoke_as_given", async () => {
    for (const expect_ of [
      { kind: "unchanged", stamp: "s1:opened" },
      { kind: "nothing" },
      { kind: "anything" },
    ] as const) {
      invoke.mockClear();
      await textSave(PATH, "body", "lf", false, expect_);
      expect(invoke).toHaveBeenCalledWith("plugin:kernkraft-tauri|text_save", {
        path: PATH,
        text: "body",
        ending: "lf",
        bom: false,
        expect: expect_,
      });
    }
  });
});

describe("launches", () => {
  beforeEach(() => {
    invoke.mockReset();
    invoke.mockResolvedValue(undefined);
  });

  test("each_way_of_starting_a_program_marks_this_window_as_the_one_that_started_it", async () => {
    for (const start of [
      () => launchApp("org.gnome.gedit.desktop", [PATH]),
      () => openDefault([PATH]),
      () => openUrl("https://example.org"),
      () => openTerminal(PATH),
    ]) {
      forgetLaunches();
      await start();
      expect(launchedWithin(1000)).toBe(true);
    }
  });
});

describe("markdown and syntax", () => {
  beforeEach(() => invoke.mockReset());

  test("markdown_render_passes_the_path_and_the_text", async () => {
    const rendered = {
      body: "<p>a</p>",
      has_math: false,
      has_code: false,
      has_mermaid: false,
      problems: [],
    };
    invoke.mockResolvedValue(rendered);
    expect(await markdownRender(PATH, "a\n")).toBe(rendered);
    expect(invoke).toHaveBeenCalledWith("plugin:kernkraft-tauri|markdown_render", {
      path: PATH,
      source: "a\n",
    });
  });

  test("syntax_check_passes_the_format_and_the_text", async () => {
    invoke.mockResolvedValue([{ from: 9, to: 10, message: "trailing comma" }]);
    expect(await syntaxCheck("json", "{}")).toEqual([
      { from: 9, to: 10, message: "trailing comma" },
    ]);
    expect(invoke).toHaveBeenCalledWith("plugin:kernkraft-tauri|syntax_check", {
      format: "json",
      text: "{}",
    });
  });
});

describe("code calls", () => {
  beforeEach(() => {
    invoke.mockReset();
  });

  test("code_language_passes_the_name_and_a_null_mime_when_none_is_given", async () => {
    invoke.mockResolvedValue({ id: "rust", name: "Rust", syntax_format: null });
    expect(await codeLanguage("/w/main.rs")).toEqual({
      id: "rust",
      name: "Rust",
      syntax_format: null,
    });
    expect(invoke).toHaveBeenCalledWith("plugin:kernkraft-tauri|code_language", {
      path: "/w/main.rs",
      mime: null,
    });
    await codeLanguage("run", "text/x-python");
    expect(invoke).toHaveBeenLastCalledWith("plugin:kernkraft-tauri|code_language", {
      path: "run",
      mime: "text/x-python",
    });
  });

  test("the_calls_on_an_open_document_name_its_handle_and_revision", async () => {
    invoke.mockResolvedValue(null);
    const change = { from: 0, to: 2, text: "pub fn" };
    await codeOpen("rust", "fn a() {}");
    await codeEdit(3, 0, [change]);
    await codeHighlight(3, 1, 0, 9);
    await codeCheck(3, 1);
    await codeClose(3);
    expect(invoke.mock.calls).toEqual([
      ["plugin:kernkraft-tauri|code_open", { language: "rust", text: "fn a() {}" }],
      ["plugin:kernkraft-tauri|code_edit", { handle: 3, revision: 0, changes: [change] }],
      ["plugin:kernkraft-tauri|code_highlight", { handle: 3, revision: 1, from: 0, to: 9 }],
      ["plugin:kernkraft-tauri|code_check", { handle: 3, revision: 1 }],
      ["plugin:kernkraft-tauri|code_close", { handle: 3 }],
    ]);
  });
});
