// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import type { WirePath } from "../ipc";

const ipc = vi.hoisted(() => ({
  textCheck: vi.fn(),
  sameFile: vi.fn(),
  docMoved: vi.fn(),
  watchDir: vi.fn(),
  unwatchDir: vi.fn(),
  on: vi.fn(),
}));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));

import { useExternalChange } from "./useExternalChange";

const p = (v: string): WirePath => ({ k: "Utf8", v });
const BOOK = p("/home/a/book.pdf");
const NOTES = p("/home/a/notes.pdf");
const S0 = "s1:9:0:1:1:0";

let handlers: Record<string, (payload: unknown) => void>;
const emit = (name: string, payload: unknown) => act(async () => handlers[name]?.(payload));
const renamedInFolder = (...pairs: [WirePath, WirePath][]) =>
  emit("kernkraft://dir-changed", { key: "doc:t1", renamed: pairs });

beforeEach(() => {
  vi.clearAllMocks();
  handlers = {};
  ipc.textCheck.mockResolvedValue("same");
  ipc.sameFile.mockResolvedValue(false);
  ipc.docMoved.mockResolvedValue(undefined);
  ipc.watchDir.mockResolvedValue(undefined);
  ipc.unwatchDir.mockResolvedValue(undefined);
  ipc.on.mockImplementation((name: string, h: (payload: unknown) => void) => {
    handlers[name] = h;
    return Promise.resolve(() => undefined);
  });
});

async function mount() {
  const stamp = { current: S0 as string | undefined };
  const hook = renderHook(() => useExternalChange({ tabId: "t1", path: BOOK, stamp, ready: true }));
  await waitFor(() => expect(ipc.watchDir).toHaveBeenCalled());
  await waitFor(() => expect(ipc.textCheck).toHaveBeenCalled());
  ipc.textCheck.mockClear();
  return hook;
}

/** The disk after `mv book.pdf notes.pdf`: nothing at the old path, the same file at the new one. */
const renamedByAnother = () => {
  ipc.textCheck.mockImplementation((path: WirePath) =>
    Promise.resolve(path.v === BOOK.v ? "deleted" : "same")
  );
  ipc.sameFile.mockImplementation((path: WirePath, stamp: string) =>
    Promise.resolve(path.v === NOTES.v && stamp === S0)
  );
};

test("a_pdf_renamed_by_another_program_follows_its_file", async () => {
  const hook = await mount();
  renamedByAnother();
  await renamedInFolder([BOOK, NOTES]);
  await waitFor(() => expect(ipc.docMoved).toHaveBeenCalledWith([{ from: BOOK, to: NOTES }]));
  expect(ipc.sameFile).toHaveBeenCalledWith(NOTES, S0);
  expect(hook.result.current.change).toBe("none");
});

test("a_save_by_rename_leaves_the_pdf_on_its_path_and_shows_the_change", async () => {
  const hook = await mount();
  ipc.textCheck.mockResolvedValue("changed");
  ipc.sameFile.mockResolvedValue(true);
  await renamedInFolder([BOOK, p("/home/a/book.pdf~")]);
  await waitFor(() => expect(hook.result.current.change).toBe("changed"));
  expect(ipc.docMoved).not.toHaveBeenCalled();
});

test("a_pdf_moved_out_of_its_folder_is_shown_as_gone", async () => {
  const hook = await mount();
  ipc.textCheck.mockResolvedValue("deleted");
  await emit("kernkraft://dir-changed", { key: "doc:t1" });
  await waitFor(() => expect(hook.result.current.change).toBe("gone"));
  expect(ipc.docMoved).not.toHaveBeenCalled();
});

test("a_rename_during_a_save_is_left_to_the_check_after_the_save", async () => {
  const hook = await mount();
  renamedByAnother();
  act(() => hook.result.current.hold(true));
  await renamedInFolder([BOOK, NOTES]);
  expect(ipc.docMoved).not.toHaveBeenCalled();
  expect(ipc.sameFile).not.toHaveBeenCalled();
});
