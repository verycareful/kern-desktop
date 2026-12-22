// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { expect, test } from "vitest";
import { headingLine } from "./heading-line";

const BODY = `<h1 id="guide" data-sourcepos="1:1-1:7">Guide</h1>
<p data-sourcepos="3:1-4:9">Text <a name="inline"></a></p>
<a id="before"></a>
<h2 data-sourcepos="12:1-12:8"><a id="setup"></a>Setup</h2>`;

test("a_heading_or_anchor_gives_its_source_line", () => {
  expect(headingLine(BODY, "guide")).toBe(1);
  expect(headingLine(BODY, "setup")).toBe(12);
  expect(headingLine(BODY, "inline")).toBe(3);
});

test("an_anchor_between_blocks_stands_for_the_next_one", () => {
  expect(headingLine(BODY, "before")).toBe(12);
});

test("a_name_that_is_not_there_gives_none", () => {
  expect(headingLine(BODY, "Setup")).toBeNull();
  expect(headingLine('<p><a id="alone"></a></p>', "alone")).toBeNull();
});
