// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { expect, test } from "vitest";
import { EditorSelection, EditorState } from "@codemirror/state";
import { insertNewlineContinueMarkup } from "@codemirror/lang-markdown";
import { loadMarkdownKeys } from "./language";

test("the_markdown_keys_carry_a_list_on_to_the_next_line", async () => {
  const state = EditorState.create({
    doc: "- one",
    selection: EditorSelection.cursor(5),
    extensions: await loadMarkdownKeys(),
  });
  let next = state;
  insertNewlineContinueMarkup({ state, dispatch: (tr) => (next = tr.state) });
  expect(next.doc.toString()).toBe("- one\n- ");
});
