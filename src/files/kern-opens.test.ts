// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { beforeEach, expect, test, vi } from "vitest";

const ipc = vi.hoisted(() => ({ mimeOf: vi.fn() }));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));

import { kernMayOpen, useKernOpens } from "./kern-opens";
import { entry } from "./test-entries";

const answered = () => Object.keys(useKernOpens.getState().answers).length;

beforeEach(() => {
  ipc.mimeOf.mockReset();
  useKernOpens.getState().reset();
});

test("a_file_may_be_kern_s_until_it_is_known_not_to_be", async () => {
  ipc.mimeOf.mockResolvedValue({ mime: "image/png", is_text: false });
  const png = entry("a.png");
  expect(kernMayOpen(png)).toBe(true);
  expect(kernMayOpen(png)).toBe(true);
  await vi.waitFor(() => expect(answered()).toBe(1));
  expect(kernMayOpen(png)).toBe(false);
  expect(ipc.mimeOf).toHaveBeenCalledExactlyOnceWith(png.path);
});

test("text_and_pdf_are_kern_s", async () => {
  ipc.mimeOf.mockImplementation(async (path: { v: string }) =>
    path.v.endsWith(".pdf")
      ? { mime: "application/pdf", is_text: false }
      : { mime: "application/json", is_text: true }
  );
  const files = [entry("a.pdf"), entry("a.json")];
  files.forEach(kernMayOpen);
  await vi.waitFor(() => expect(answered()).toBe(2));
  expect(files.map(kernMayOpen)).toEqual([true, true]);
});

test("a_powerpoint_deck_is_kern_s", async () => {
  ipc.mimeOf.mockResolvedValue({
    mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    is_text: false,
  });
  const deck = entry("talk.pptx");
  kernMayOpen(deck);
  await vi.waitFor(() => expect(answered()).toBe(1));
  expect(kernMayOpen(deck)).toBe(true);
});

test("a_file_that_changed_is_asked_about_again", async () => {
  ipc.mimeOf.mockResolvedValue({ mime: "image/png", is_text: false });
  kernMayOpen(entry("a", { modified_ms: 1 }));
  await vi.waitFor(() => expect(answered()).toBe(1));
  expect(kernMayOpen(entry("a", { modified_ms: 2 }))).toBe(true);
  expect(ipc.mimeOf).toHaveBeenCalledTimes(2);
});

// The open itself says what went wrong, so the entry stays and the next look asks again.
test("a_failed_ask_leaves_the_file_offered", async () => {
  ipc.mimeOf.mockRejectedValue(new Error("gone"));
  const f = entry("a");
  expect(kernMayOpen(f)).toBe(true);
  await vi.waitFor(() => {
    expect(kernMayOpen(f)).toBe(true);
    expect(ipc.mimeOf.mock.calls.length).toBeGreaterThan(1);
  });
});
