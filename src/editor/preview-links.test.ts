// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { beforeEach, expect, test, vi } from "vitest";
import { useOps } from "../ops/useOps";
import { useLinkPrompt } from "../pdf/pdf-link-prompt";
import { followPreviewLink } from "./preview-links";

let said: string[];
beforeEach(() => {
  useLinkPrompt.setState({ byTab: {} });
  said = [];
  vi.spyOn(useOps.getState(), "notify").mockImplementation((t: string) => void said.push(t));
});

test("a_web_mail_or_phone_link_asks_first_in_the_tabs_prompt", () => {
  followPreviewLink("t1", "https://example.org/a?b=1");
  expect(useLinkPrompt.getState().byTab).toEqual({ t1: "https://example.org/a?b=1" });
  followPreviewLink("t2", "mailto:a@example.org");
  expect(useLinkPrompt.getState().byTab.t2).toBe("mailto:a@example.org");
  expect(said).toEqual([]);
});

test("a_link_to_a_place_in_the_page_is_left_to_the_page", () => {
  followPreviewLink("t1", "#install");
  expect(useLinkPrompt.getState().byTab).toEqual({});
  expect(said).toEqual([]);
});

test("any_other_link_is_not_followed_and_says_so", () => {
  for (const href of ["other.md", "file:///etc/passwd", "javascript:alert(1)", ""]) {
    followPreviewLink("t1", href);
  }
  expect(useLinkPrompt.getState().byTab).toEqual({});
  expect(said).toHaveLength(4);
  expect(said[0]).toMatch(/^Kern does not follow this link/);
});
