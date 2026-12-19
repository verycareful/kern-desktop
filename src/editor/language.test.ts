// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { describe, expect, test } from "vitest";
import { EditorState } from "@codemirror/state";
import { ensureSyntaxTree, language as languageFacet } from "@codemirror/language";
import { languageFor, loadLanguage } from "./language";

const nameOf = (path: string, mime?: string) => languageFor(path, mime)?.name ?? null;

describe("languageFor", () => {
  test("by extension", () => {
    expect(nameOf("main.rs")).toBe("Rust");
    expect(nameOf("/home/a/src/app.py")).toBe("Python");
    expect(nameOf("config.toml")).toBe("TOML");
    expect(nameOf("data.json")).toBe("JSON");
    expect(nameOf("compose.yaml")).toBe("YAML");
  });

  test("the extension's case does not matter", () => {
    expect(nameOf("notes.MD")).toBe("Markdown");
    expect(nameOf("Main.RS")).toBe("Rust");
  });

  test("by file name before the extension", () => {
    expect(nameOf("Dockerfile")).toBe("Dockerfile");
    expect(nameOf("/srv/app/CMakeLists.txt")).toBe("CMake");
    expect(nameOf("PKGBUILD")).toBe("Shell");
  });

  test("the longest extension wins", () => {
    expect(nameOf("module.cmake.in")).toBe("CMake");
    expect(nameOf("my.notes.md")).toBe("Markdown");
  });

  test("no language for an unknown extension, no extension, or a dotfile", () => {
    expect(nameOf("x.unknown")).toBeNull();
    expect(nameOf("README")).toBeNull();
    expect(nameOf(".bashrc")).toBeNull();
    // language-data has no Make language, so a Makefile stays plain.
    expect(nameOf("Makefile")).toBeNull();
  });

  test("by MIME type when the name says nothing", () => {
    expect(nameOf("configure", "application/x-shellscript")).toBe("Shell");
    expect(nameOf("build", "text/x-python")).toBe("Python");
    expect(nameOf("notes", "text/plain")).toBeNull();
    // The name wins over the MIME type.
    expect(nameOf("main.rs", "text/x-python")).toBe("Rust");
  });
});

describe("loadLanguage", () => {
  test("loads a language that parses its file", async () => {
    const d = languageFor("main.rs")!;
    const ext = await loadLanguage(d);
    const state = EditorState.create({ doc: "fn main() {}\n", extensions: [ext] });
    expect(state.facet(languageFacet)?.name).toBe("rust");
  });

  test("Markdown comes with GitHub's additions and coloured code blocks", async () => {
    const ext = await loadLanguage(languageFor("notes.md")!);
    const state = EditorState.create({
      doc: "| a |\n| - |\n| b |\n\n~~gone~~ - [x] done\n\n```rust\nfn x() {}\n```\n",
      extensions: [ext],
    });
    expect(state.facet(languageFacet)?.name).toBe("markdown");
    const names = new Set<string>();
    ensureSyntaxTree(state, state.doc.length, 5000)!.iterate({
      enter: (n) => void names.add(n.name),
    });
    expect(names).toContain("Table");
    expect(names).toContain("Strikethrough");
    expect(names).toContain("FencedCode");
  });
});
