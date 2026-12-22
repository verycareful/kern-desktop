// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Place, WirePath } from "../ipc";

const ipc = vi.hoisted(() => ({ placeGet: vi.fn(), placePut: vi.fn() }));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));

import { useOps } from "../ops/useOps";
import {
  currentPlace,
  flushPlaces,
  notePlace,
  onFlushPlace,
  PLACE_DELAY_MS,
  PLACE_READ_BOUND_MS,
  useFilePlace,
} from "./file-places";

const p = (v: string): WirePath => ({ k: "Utf8", v });
const A = p("/home/a/a.md");
const text = (top: number): Place => ({ text: { top, line: 1, column: 0 } });
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  useOps.setState({ notice: null });
  ipc.placeGet.mockResolvedValue(null);
  ipc.placePut.mockResolvedValue(undefined);
});
afterEach(() => vi.useRealTimers());

async function open(path = A) {
  const hook = renderHook((at: WirePath) => useFilePlace("t1", at), { initialProps: path });
  await pass(0);
  return hook;
}

test("the_place_is_read_before_the_document_shows", async () => {
  ipc.placeGet.mockResolvedValue(text(12.25));
  const hook = renderHook(() => useFilePlace("t1", A));
  expect(hook.result.current).toBe(false);
  await pass(0);
  expect(hook.result.current).toBe(true);
  expect(currentPlace("t1")).toEqual(text(12.25));
});

test("changes_close_together_are_one_write_with_the_last_of_each_part", async () => {
  await open();
  notePlace("t1", text(2));
  await pass(PLACE_DELAY_MS - 1);
  notePlace("t1", text(3));
  notePlace("t1", { markdown_view: "edit" });
  await pass(PLACE_DELAY_MS - 1);
  expect(ipc.placePut).not.toHaveBeenCalled();
  await pass(1);
  expect(ipc.placePut.mock.calls).toEqual([[A, { ...text(3), markdown_view: "edit" }]]);
});

test("a_place_that_did_not_change_is_not_written", async () => {
  ipc.placeGet.mockResolvedValue(text(5));
  const { unmount } = await open();
  notePlace("t1", text(5));
  unmount();
  await flushPlaces();
  await pass(PLACE_DELAY_MS);
  expect(ipc.placePut).not.toHaveBeenCalled();
});

test("closing_the_document_or_the_window_writes_at_once", async () => {
  const { unmount } = await open();
  notePlace("t1", text(7));
  await act(() => flushPlaces());
  expect(ipc.placePut).toHaveBeenLastCalledWith(A, text(7));
  notePlace("t1", text(8));
  unmount();
  await pass(0);
  expect(ipc.placePut).toHaveBeenLastCalledWith(A, text(8));
});

test("a_document_under_another_name_keeps_its_whole_place_there", async () => {
  ipc.placeGet.mockResolvedValue({ ...text(5), markdown_view: "preview" });
  const { rerender } = await open();
  notePlace("t1", text(6));
  const b = p("/home/a/b.md");
  rerender(b);
  await pass(0);
  expect(ipc.placePut.mock.calls).toEqual([
    [A, text(6)],
    [b, { ...text(6), markdown_view: "preview" }],
  ]);
});

test("a_place_that_cannot_be_read_is_said_and_the_document_opens", async () => {
  ipc.placeGet.mockReturnValue(new Promise(() => undefined));
  const hook = await open();
  expect(hook.result.current).toBe(false);
  await pass(PLACE_READ_BOUND_MS);
  expect(hook.result.current).toBe(true);
  expect(useOps.getState().notice?.text).toMatch(/a\.md opens at its start/);
});

test("a_write_that_fails_is_said_once_and_goes_with_the_next", async () => {
  await open();
  ipc.placePut.mockRejectedValue({ kind: "Io", message: "disk full", path: null, details: null });
  notePlace("t1", { ...text(2), preview_top: 4 });
  await act(() => flushPlaces());
  expect(useOps.getState().notice?.text).toMatch(/Your place in a\.md could not be saved/);
  useOps.setState({ notice: null });
  notePlace("t1", text(3));
  await act(() => flushPlaces());
  expect(useOps.getState().notice).toBeNull();
  ipc.placePut.mockResolvedValue(undefined);
  await act(() => flushPlaces());
  expect(ipc.placePut).toHaveBeenLastCalledWith(A, { ...text(3), preview_top: 4 });
});

test("a_scroll_not_noted_yet_is_looked_at_before_the_place_is_written", async () => {
  await open();
  const off = onFlushPlace("t1", () => notePlace("t1", text(9)));
  await act(() => flushPlaces("t1"));
  expect(ipc.placePut.mock.calls).toEqual([[A, text(9)]]);
  off();
});
