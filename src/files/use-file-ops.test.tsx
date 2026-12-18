// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { pathKey, type WirePath } from "../ipc";

const ipc = vi.hoisted(() => ({
  clipGet: vi.fn(),
  clipPasteImage: vi.fn(),
}));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));

const ops = vi.hoisted(() => ({
  notify: vi.fn(),
  refreshUndo: vi.fn(() => Promise.resolve()),
  start: vi.fn(() => Promise.resolve()),
}));
vi.mock("../ops/useOps", () => ({ useOps: { getState: () => ops } }));

import { useFileOps, type FileOpsArgs } from "./use-file-ops";

// Paste with no files on the clipboard: a picture there is pasted as a new file and selected.

const p = (v: string): WirePath => ({ k: "Utf8", v });
const FOLDER = p("/home/u/Pictures");

function args(): FileOpsArgs {
  return {
    folder: FOLDER,
    selected: () => [],
    ready: () => true,
    relist: vi.fn(() => Promise.resolve(true)),
    selectKeys: vi.fn(),
    reveal: vi.fn(),
    focusList: vi.fn(),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(cleanup);

test("with_no_files_a_picture_is_pasted_into_the_folder_and_selected", async () => {
  const made = p("/home/u/Pictures/Pasted image 2026-12-18 09-05-07.png");
  ipc.clipGet.mockResolvedValue(null);
  ipc.clipPasteImage.mockResolvedValue(made);
  const a = args();
  const { result } = renderHook(() => useFileOps(a));
  await act(async () => {
    result.current.controller.paste();
  });
  expect(ipc.clipPasteImage).toHaveBeenCalledWith(FOLDER);
  expect(ops.start).not.toHaveBeenCalled();
  expect(ops.refreshUndo).toHaveBeenCalled();
  expect(a.selectKeys).toHaveBeenCalledWith([pathKey(made)], true);
  expect(ops.notify).not.toHaveBeenCalled();
});

test("with_neither_files_nor_a_picture_the_clipboard_is_said_to_hold_no_files", async () => {
  ipc.clipGet.mockResolvedValue(null);
  ipc.clipPasteImage.mockResolvedValue(null);
  const { result } = renderHook(() => useFileOps(args()));
  await act(async () => {
    result.current.controller.paste();
  });
  expect(ops.notify).toHaveBeenCalledWith("The clipboard holds no files.");
  expect(ops.refreshUndo).not.toHaveBeenCalled();
});

test("files_on_the_clipboard_are_pasted_and_no_picture_is_looked_for", async () => {
  ipc.clipGet.mockResolvedValue({ op: "copy", paths: [p("/a/x.png")] });
  const { result } = renderHook(() => useFileOps(args()));
  await act(async () => {
    result.current.controller.paste();
  });
  expect(ipc.clipPasteImage).not.toHaveBeenCalled();
  expect(ops.start).toHaveBeenCalledWith(
    expect.objectContaining({ kind: "copy", sources: [p("/a/x.png")], dest: FOLDER })
  );
});

test("a_picture_that_cannot_be_pasted_is_shown_as_a_problem", async () => {
  ipc.clipGet.mockResolvedValue(null);
  ipc.clipPasteImage.mockRejectedValue({
    kind: "Clipboard",
    message: "the clipboard offered image/png and gave no picture",
    path: null,
    details: null,
  });
  const { result } = renderHook(() => useFileOps(args()));
  await act(async () => {
    result.current.controller.paste();
  });
  expect(result.current.problems.map((x) => x.error.kind)).toEqual(["Clipboard"]);
});
