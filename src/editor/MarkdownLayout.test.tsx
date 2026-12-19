// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { MarkdownLayout } from "./MarkdownLayout";

afterEach(cleanup);

test("the_view_is_on_the_body_for_the_stylesheet_and_a_plain_file_has_none", () => {
  const { rerender } = render(
    <MarkdownLayout view="preview" hidden={false}>
      <p>text</p>
    </MarkdownLayout>
  );
  const body = screen.getByTestId("doc-body");
  expect(body.getAttribute("data-md-view")).toBe("preview");
  expect(screen.getByText("text")).toBeTruthy();
  rerender(
    <MarkdownLayout view={null} hidden>
      <p>text</p>
    </MarkdownLayout>
  );
  expect(body.hasAttribute("data-md-view")).toBe(false);
  expect(body.hidden).toBe(true);
});
