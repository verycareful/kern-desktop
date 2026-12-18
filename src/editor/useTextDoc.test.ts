// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { StrictMode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { Text } from "@codemirror/state";
import { beforeEach, expect, test, vi } from "vitest";
import {
  EVENT_DOC_MOVED,
  EVENT_DOC_MOVED_ONTO_OPEN,
  type WireEntry,
  type WireError,
  type WirePath,
  type WireText,
} from "../ipc";

const ipc = vi.hoisted(() => ({
  textOpen: vi.fn(),
  textSave: vi.fn(),
  textCheck: vi.fn(),
  sameFile: vi.fn(),
  docMoved: vi.fn(),
  entryOf: vi.fn(),
  linkTarget: vi.fn(),
  watchDir: vi.fn(),
  unwatchDir: vi.fn(),
  docOpened: vi.fn(),
  docClosed: vi.fn(),
  docOpenElsewhere: vi.fn(),
  recentTouch: vi.fn(),
  on: vi.fn(),
}));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));

import { useOps } from "../ops/useOps";
import { useTabs, type DocTab } from "../store/tabs";
import { useDocStatus } from "./doc-status";
import { docController } from "./doc-controller";
import { useTextDoc } from "./useTextDoc";

const p = (v: string): WirePath => ({ k: "Utf8", v });
const FILE = p("/home/a/notes.txt");
const S0 = "s1:5:0:1:1:0";
const S1 = "s1:9:0:1:1:1";

const opened = (over: Partial<WireText> = {}): WireText => ({
  path: FILE,
  text: "hello",
  ending: "lf",
  bom: false,
  read_only: null,
  stamp: S0,
  ...over,
});
const wireError = (kind: string, message = kind): WireError => ({
  kind,
  message,
  path: null,
  details: null,
});

let handlers: Record<string, (payload: unknown) => void>;
const emit = (name: string, payload: unknown) => act(async () => handlers[name]?.(payload));

beforeEach(() => {
  vi.clearAllMocks();
  handlers = {};
  useOps.setState({ notice: null });
  useDocStatus.setState({ byTab: {} });
  useTabs.setState({
    tabs: [{ id: "t1", kind: "doc", path: FILE, dirty: false }],
    activeId: "t1",
  });
  ipc.textOpen.mockResolvedValue(opened());
  ipc.textSave.mockResolvedValue(S1);
  ipc.textCheck.mockResolvedValue("same");
  ipc.sameFile.mockResolvedValue(false);
  // The backend retargets the documents it holds and tells every window, as for a rename in Kern.
  ipc.docMoved.mockImplementation((pairs: { from: WirePath; to: WirePath }[]) => {
    pairs.forEach((pair) => handlers[EVENT_DOC_MOVED]?.(pair));
    return Promise.resolve();
  });
  ipc.entryOf.mockRejectedValue(wireError("NotFound"));
  ipc.watchDir.mockResolvedValue(undefined);
  ipc.unwatchDir.mockResolvedValue(undefined);
  ipc.docOpened.mockResolvedValue(undefined);
  ipc.docClosed.mockResolvedValue(undefined);
  ipc.docOpenElsewhere.mockResolvedValue({ state: "free" });
  ipc.recentTouch.mockResolvedValue({ entries: [] });
  ipc.on.mockImplementation((name: string, h: (payload: unknown) => void) => {
    handlers[name] = h;
    return Promise.resolve(() => undefined);
  });
});

/** The hook as a tab hosts it: the path comes from the tab, which Save As changes. */
async function mount() {
  const hook = renderHook(() => {
    const path = useTabs((s) => (s.tabs.find((t) => t.id === "t1") as DocTab).path);
    return useTextDoc("t1", path);
  });
  await waitFor(() => expect(hook.result.current.phase).toBe("ready"));
  // The watch is placed once the subscriptions are.
  await waitFor(() => expect(ipc.watchDir).toHaveBeenCalled());
  return hook;
}
const type = (hook: Awaited<ReturnType<typeof mount>>, text: string) =>
  act(() => hook.result.current.edited(Text.of(text.split("\n"))));

test("dirty_after_edit_clean_after_save", async () => {
  const hook = await mount();
  expect(hook.result.current.dirty).toBe(false);
  type(hook, "hello world");
  expect(hook.result.current.dirty).toBe(true);
  expect(useTabs.getState().tabs[0]).toMatchObject({ dirty: true });

  await act(() => hook.result.current.save());
  // The stamp of the text as opened goes with the save, never null.
  expect(ipc.textSave).toHaveBeenCalledWith(FILE, "hello world", "lf", false, {
    kind: "unchanged",
    stamp: S0,
  });
  expect(hook.result.current.dirty).toBe(false);
  expect(hook.result.current.stamp).toBe(S1);
  expect(useTabs.getState().tabs[0]).toMatchObject({ dirty: false });

  // The next save carries the stamp the last one returned.
  type(hook, "hello world!");
  await act(() => hook.result.current.save());
  expect(ipc.textSave).toHaveBeenLastCalledWith(FILE, "hello world!", "lf", false, {
    kind: "unchanged",
    stamp: S1,
  });
});

test("an_edit_undone_by_hand_is_clean_again", async () => {
  const hook = await mount();
  type(hook, "hello!");
  expect(hook.result.current.dirty).toBe(true);
  type(hook, "hello");
  expect(hook.result.current.dirty).toBe(false);
  expect(useTabs.getState().tabs[0]).toMatchObject({ dirty: false });
});

test("text_typed_while_a_save_is_written_stays_dirty", async () => {
  const hook = await mount();
  let finish: (stamp: string) => void = () => undefined;
  ipc.textSave.mockReturnValue(new Promise<string>((r) => (finish = r)));
  type(hook, "one");
  let saving: Promise<void> = Promise.resolve();
  act(() => {
    saving = hook.result.current.save();
  });
  await waitFor(() => expect(ipc.textSave).toHaveBeenCalled());
  type(hook, "one two");
  await act(async () => {
    finish(S1);
    await saving;
  });
  // What was written is "one"; "one two" is not saved.
  expect(hook.result.current.dirty).toBe(true);
});

test("crlf_kept_on_save", async () => {
  ipc.textOpen.mockResolvedValue(opened({ ending: "crlf", bom: true, text: "a\nb" }));
  const hook = await mount();
  expect(hook.result.current.ending).toBe("crlf");
  expect(useDocStatus.getState().byTab.t1).toMatchObject({ ending: "crlf", bom: true });
  type(hook, "a\nbc");
  await act(() => hook.result.current.save());
  expect(ipc.textSave).toHaveBeenCalledWith(FILE, "a\nbc", "crlf", true, {
    kind: "unchanged",
    stamp: S0,
  });
});

test("external_change_prompts", async () => {
  const hook = await mount();
  ipc.textSave.mockRejectedValueOnce(wireError("ExternalModification"));
  ipc.textCheck.mockResolvedValue("changed");
  type(hook, "mine");
  await act(() => hook.result.current.save());
  expect(hook.result.current.prompt).toBe("external");
  expect(hook.result.current.changedOnDisk).toBe(true);
  // Nothing was written without the stamp.
  expect(ipc.textSave).toHaveBeenCalledTimes(1);
  expect(ipc.textSave.mock.calls[0]![4]).toEqual({ kind: "unchanged", stamp: S0 });
  // Cancel writes nothing and keeps the edit.
  act(() => hook.result.current.cancelPrompt());
  expect(hook.result.current.prompt).toBeNull();
  expect(hook.result.current.dirty).toBe(true);
  expect(ipc.textSave).toHaveBeenCalledTimes(1);
});

test("overwrite_after_the_prompt_replaces_whatever_is_there", async () => {
  const hook = await mount();
  ipc.textSave.mockRejectedValueOnce(wireError("ExternalModification"));
  ipc.textCheck.mockResolvedValue("changed");
  type(hook, "mine");
  await act(() => hook.result.current.save());
  await act(() => hook.result.current.overwrite());
  expect(ipc.textSave).toHaveBeenCalledTimes(2);
  expect(ipc.textSave).toHaveBeenLastCalledWith(FILE, "mine", "lf", false, { kind: "anything" });
  expect(hook.result.current.dirty).toBe(false);
  expect(hook.result.current.changedOnDisk).toBe(false);
});

test("overwrite_does_nothing_when_no_question_is_open", async () => {
  const hook = await mount();
  type(hook, "mine");
  await act(() => hook.result.current.overwrite());
  expect(ipc.textSave).not.toHaveBeenCalled();
});

test("reload_after_the_prompt_reads_the_disk_and_drops_the_edit", async () => {
  const hook = await mount();
  ipc.textSave.mockRejectedValueOnce(wireError("ExternalModification"));
  ipc.textCheck.mockResolvedValue("changed");
  type(hook, "mine");
  await act(() => hook.result.current.save());
  ipc.textOpen.mockResolvedValue(opened({ text: "theirs", stamp: S1 }));
  const before = hook.result.current.generation;
  await act(() => hook.result.current.reload());
  expect(hook.result.current.doc?.toString()).toBe("theirs");
  expect(hook.result.current.generation).toBe(before + 1);
  expect(hook.result.current.dirty).toBe(false);
  expect(hook.result.current.prompt).toBeNull();
  expect(hook.result.current.stamp).toBe(S1);
});

test("a_save_refused_because_the_file_is_gone_asks_to_recreate_not_to_overwrite", async () => {
  const hook = await mount();
  ipc.textSave.mockRejectedValueOnce(wireError("ExternalModification"));
  ipc.textCheck.mockResolvedValue("deleted");
  type(hook, "mine");
  await act(() => hook.result.current.save());
  expect(hook.result.current.prompt).toBe("recreate");
  expect(hook.result.current.deletedOnDisk).toBe(true);
});

test("deleted_file_save_warns", async () => {
  const hook = await mount();
  ipc.textCheck.mockResolvedValue("deleted");
  await emit("kernkraft://dir-changed", { key: "doc:t1" });
  await waitFor(() => expect(hook.result.current.deletedOnDisk).toBe(true));
  expect(ipc.textCheck).toHaveBeenCalledWith(FILE, S0);

  type(hook, "mine");
  await act(() => hook.result.current.save());
  // It asks, and writes nothing yet.
  expect(hook.result.current.prompt).toBe("recreate");
  expect(ipc.textSave).not.toHaveBeenCalled();

  // Cancel leaves the file gone and the edit in place.
  act(() => hook.result.current.cancelPrompt());
  expect(ipc.textSave).not.toHaveBeenCalled();
  expect(hook.result.current.dirty).toBe(true);

  // Only the confirmation writes, and only where nothing is (there is no file to match).
  await act(() => hook.result.current.save());
  await act(() => hook.result.current.overwrite());
  expect(ipc.textSave).toHaveBeenCalledTimes(1);
  expect(ipc.textSave).toHaveBeenCalledWith(FILE, "mine", "lf", false, { kind: "nothing" });
  expect(hook.result.current.deletedOnDisk).toBe(false);
  expect(hook.result.current.dirty).toBe(false);
});

/** A document whose file was deleted, with an edit, and the recreate question open. */
async function askedToRecreate() {
  const hook = await mount();
  ipc.textCheck.mockResolvedValue("deleted");
  await emit("kernkraft://dir-changed", { key: "doc:t1" });
  await waitFor(() => expect(hook.result.current.deletedOnDisk).toBe(true));
  type(hook, "mine");
  await act(() => hook.result.current.save());
  expect(hook.result.current.prompt).toBe("recreate");
  return hook;
}

test("recreate_after_another_file_appeared_there_asks_again_and_writes_nothing", async () => {
  const hook = await askedToRecreate();
  // Restored from the Trash, or written by another program, while the question was open.
  ipc.textCheck.mockResolvedValue("changed");
  await act(() => hook.result.current.overwrite());
  expect(ipc.textSave).not.toHaveBeenCalled();
  expect(hook.result.current.prompt).toBe("external");
  expect(hook.result.current.changedOnDisk).toBe(true);
  expect(hook.result.current.deletedOnDisk).toBe(false);
  expect(hook.result.current.dirty).toBe(true);
});

test("recreate_after_the_same_file_came_back_saves_with_its_stamp", async () => {
  const hook = await askedToRecreate();
  ipc.textCheck.mockResolvedValue("same");
  await act(() => hook.result.current.overwrite());
  expect(ipc.textSave).toHaveBeenCalledTimes(1);
  expect(ipc.textSave).toHaveBeenCalledWith(FILE, "mine", "lf", false, {
    kind: "unchanged",
    stamp: S0,
  });
  expect(hook.result.current.dirty).toBe(false);
});

test("recreate_writes_nothing_when_it_cannot_check_the_file_is_still_gone", async () => {
  const hook = await askedToRecreate();
  ipc.textCheck.mockRejectedValue(wireError("Io", "denied"));
  await act(() => hook.result.current.overwrite());
  expect(ipc.textSave).not.toHaveBeenCalled();
  expect(hook.result.current.problem).toMatch(/notes\.txt was not saved.*still gone.*denied/);
  expect(hook.result.current.dirty).toBe(true);
  // The question closes, so the reason is not behind it.
  expect(hook.result.current.prompt).toBeNull();
});

test("recreate_cancelled_while_the_check_runs_writes_nothing", async () => {
  const hook = await askedToRecreate();
  let answer!: (v: string) => void;
  ipc.textCheck.mockReturnValue(new Promise((r) => (answer = r)));
  let done!: Promise<void>;
  ipc.textCheck.mockClear();
  act(() => {
    done = hook.result.current.overwrite();
  });
  // The check is under way when the user cancels.
  await waitFor(() => expect(ipc.textCheck).toHaveBeenCalled());
  act(() => hook.result.current.cancelPrompt());
  await act(async () => {
    answer("deleted");
    await done;
  });
  expect(ipc.textSave).not.toHaveBeenCalled();
  expect(hook.result.current.dirty).toBe(true);
});

test("recreate_finding_the_file_back_watches_its_folder_again", async () => {
  const hook = await mount();
  ipc.textCheck.mockResolvedValue("deleted");
  await emit("kernkraft://dir-gone", { key: "doc:t1" });
  await waitFor(() => expect(hook.result.current.deletedOnDisk).toBe(true));
  type(hook, "mine");
  await act(() => hook.result.current.save());
  expect(hook.result.current.prompt).toBe("recreate");
  ipc.watchDir.mockClear();
  ipc.textCheck.mockResolvedValue("changed");
  await act(() => hook.result.current.overwrite());
  await waitFor(() => expect(ipc.watchDir).toHaveBeenCalledWith("doc:t1", p("/home/a")));
  expect(ipc.textSave).not.toHaveBeenCalled();
});

test("the_folder_vanishing_means_the_file_is_deleted", async () => {
  const hook = await mount();
  ipc.textCheck.mockResolvedValue("deleted");
  await emit("kernkraft://dir-gone", { key: "doc:t1" });
  await waitFor(() => expect(hook.result.current.deletedOnDisk).toBe(true));
});

test("a_watch_that_ended_with_an_error_is_said", async () => {
  const hook = await mount();
  await emit("kernkraft://dir-gone", { key: "doc:t1", error: wireError("Io", "inotify") });
  expect(hook.result.current.watchError?.message).toBe("inotify");
});

test("events_for_another_key_are_ignored", async () => {
  await mount();
  await emit("kernkraft://dir-changed", { key: "t1" });
  await emit("kernkraft://dir-changed", { key: "doc:other" });
  expect(ipc.textCheck).not.toHaveBeenCalled();
});

test("a_changed_file_is_flagged_and_a_check_that_fails_is_said", async () => {
  const hook = await mount();
  ipc.textCheck.mockResolvedValueOnce("changed");
  await emit("kernkraft://dir-changed", { key: "doc:t1" });
  await waitFor(() => expect(hook.result.current.changedOnDisk).toBe(true));
  expect(hook.result.current.deletedOnDisk).toBe(false);

  ipc.textCheck.mockRejectedValueOnce(wireError("Io", "denied"));
  await emit("kernkraft://dir-changed", { key: "doc:t1" });
  await waitFor(() => expect(hook.result.current.problem).toMatch(/could not check/));
  expect(hook.result.current.problem).toMatch(/denied/);
});

test("the_document_is_registered_recent_and_watched_and_released_with_the_tab", async () => {
  const hook = await mount();
  expect(ipc.docOpened).toHaveBeenCalledWith(FILE, { kind: "tab", window: "main", tab_id: "t1" });
  expect(ipc.recentTouch).toHaveBeenCalledWith(FILE);
  expect(ipc.watchDir).toHaveBeenCalledWith("doc:t1", p("/home/a"));
  hook.unmount();
  await waitFor(() =>
    expect(ipc.docClosed).toHaveBeenCalledWith(
      FILE,
      { kind: "tab", window: "main", tab_id: "t1" },
      true
    )
  );
  expect(ipc.unwatchDir).toHaveBeenCalledWith("doc:t1");
  expect(useDocStatus.getState().byTab.t1).toBeUndefined();
});

test("a_failed_recent_entry_is_said_and_editing_goes_on", async () => {
  ipc.recentTouch.mockRejectedValue(wireError("Io", "disk full"));
  const hook = await mount();
  await waitFor(() => expect(useOps.getState().notice?.text).toMatch(/Recent.*disk full/));
  expect(hook.result.current.phase).toBe("ready");
  type(hook, "x");
  expect(hook.result.current.dirty).toBe(true);
});

test("a_failed_registration_is_said_and_only_the_tabs_own_place_is_let_go", async () => {
  ipc.docOpened.mockRejectedValue(wireError("Io", "no registry"));
  const hook = await mount();
  await waitFor(() => expect(useOps.getState().notice?.text).toMatch(/no registry/));
  hook.unmount();
  await Promise.resolve();
  // What may have been held for this tab goes; nothing of another place's is touched.
  expect(ipc.docClosed.mock.calls).toEqual([
    [FILE, { kind: "tab", window: "main", tab_id: "t1" }, true],
  ]);
});

test("a_file_another_place_has_open_is_refused_to_the_tab_which_shows_it_read_only", async () => {
  ipc.docOpened.mockRejectedValue(
    wireError("AlreadyOpen", "this file is already open in a tab of the main window")
  );
  const hook = await mount();
  await waitFor(() => expect(hook.result.current.readOnly?.kind).toBe("OpenElsewhere"));
  expect(hook.result.current.readOnly?.detail).toBe(
    "this file is already open in a tab of the main window"
  );
  // Not said as a failure of the registry, and saving writes nothing.
  expect(useOps.getState().notice).toBeNull();
  type(hook, "edited");
  await act(() => hook.result.current.save());
  expect(ipc.textSave).not.toHaveBeenCalled();
  // A reload does not make it editable again while the other place has the file.
  await act(() => hook.result.current.reload());
  expect(hook.result.current.readOnly?.kind).toBe("OpenElsewhere");
});

test("a_tab_refused_because_another_place_had_the_file_registers_again_when_that_place_lets_go", async () => {
  const held = wireError("AlreadyOpen", "this file is already open in a tab of the main window");
  ipc.docOpened.mockRejectedValue(held);
  const registered = vi.fn();
  const hook = renderHook(() => useTextDoc("t1", FILE, { onRegistered: registered }));
  await waitFor(() => expect(hook.result.current.readOnly?.kind).toBe("OpenElsewhere"));
  await waitFor(() => expect(handlers["kern://doc-released"]).toBeDefined());
  type(hook, "my edits");
  // Something else was let go while the file is still held: it asks again and is refused again.
  const asked = ipc.docOpened.mock.calls.length;
  await emit("kern://doc-released", null);
  await waitFor(() => expect(ipc.docOpened.mock.calls.length).toBeGreaterThan(asked));
  expect(hook.result.current.readOnly?.kind).toBe("OpenElsewhere");
  await act(() => hook.result.current.save());
  expect(ipc.textSave).not.toHaveBeenCalled();
  useOps.setState({ notice: null });
  // The other place lets go: the tab is registered and editable, and its text is untouched.
  ipc.docOpened.mockResolvedValue(undefined);
  await emit("kern://doc-released", null);
  await waitFor(() => expect(hook.result.current.readOnly).toBeNull());
  expect(hook.result.current.dirty).toBe(true);
  expect(useOps.getState().notice).toBeNull();
  await act(() => hook.result.current.save());
  expect(ipc.textSave).toHaveBeenCalledWith(FILE, "my edits", "lf", false, {
    kind: "unchanged",
    stamp: S0,
  });
  // It is a registered tab now: closing it lets the file go, and nothing asks again.
  const calls = ipc.docOpened.mock.calls.length;
  await emit("kern://doc-released", null);
  expect(ipc.docOpened.mock.calls.length).toBe(calls);
  hook.unmount();
  await Promise.resolve();
  expect(ipc.docClosed).toHaveBeenCalledWith(
    FILE,
    { kind: "tab", window: "main", tab_id: "t1" },
    true
  );
});

test("a_tab_that_was_never_refused_does_not_ask_again_when_a_place_lets_go", async () => {
  const hook = await mount();
  expect(handlers["kern://doc-released"]).toBeUndefined();
  expect(hook.result.current.readOnly).toBeNull();
  expect(ipc.docOpened).toHaveBeenCalledTimes(1);
});

test("a_refused_tab_whose_own_file_is_read_only_stays_read_only_for_that_reason", async () => {
  ipc.textOpen.mockResolvedValue(
    opened({ read_only: { kind: "MixedLineEndings", detail: "mixed" } as WireText["read_only"] })
  );
  ipc.docOpened.mockRejectedValue(wireError("AlreadyOpen", "open elsewhere"));
  const hook = renderHook(() => useTextDoc("t1", FILE));
  await waitFor(() => expect(hook.result.current.readOnly?.kind).toBe("OpenElsewhere"));
  await waitFor(() => expect(handlers["kern://doc-released"]).toBeDefined());
  ipc.docOpened.mockResolvedValue(undefined);
  await emit("kern://doc-released", null);
  await waitFor(() => expect(hook.result.current.readOnly?.kind).toBe("MixedLineEndings"));
});

test("a_retry_that_fails_for_another_reason_is_said_and_the_tab_stays_read_only", async () => {
  ipc.docOpened.mockRejectedValue(wireError("AlreadyOpen", "open elsewhere"));
  const hook = renderHook(() => useTextDoc("t1", FILE));
  await waitFor(() => expect(hook.result.current.readOnly?.kind).toBe("OpenElsewhere"));
  await waitFor(() => expect(handlers["kern://doc-released"]).toBeDefined());
  ipc.docOpened.mockRejectedValue(wireError("Internal", "no registry"));
  await emit("kern://doc-released", null);
  await waitFor(() => expect(useOps.getState().notice?.text).toMatch(/no registry/));
  expect(hook.result.current.readOnly?.kind).toBe("OpenElsewhere");
});

test("a_close_the_backend_cannot_register_is_said_and_names_the_file", async () => {
  const hook = await mount();
  ipc.docClosed.mockRejectedValue(wireError("Internal", "registry gone"));
  hook.unmount();
  await waitFor(() =>
    expect(useOps.getState().notice?.text).toMatch(
      /notes\.txt could not be released.*registry gone/
    )
  );
});

test("a_watch_that_does_not_end_is_said_and_names_the_folder_of_the_file", async () => {
  const hook = await mount();
  ipc.unwatchDir.mockRejectedValue(wireError("Io", "inotify refused"));
  hook.unmount();
  await waitFor(() =>
    expect(useOps.getState().notice?.text).toMatch(
      /watch on the folder of notes\.txt did not end.*inotify refused/
    )
  );
});

test("a_watch_that_cannot_be_set_is_said", async () => {
  ipc.watchDir.mockRejectedValue(wireError("Io", "no inotify watches left"));
  const hook = renderHook(() => useTextDoc("t1", FILE));
  await waitFor(() =>
    expect(hook.result.current.watchError?.message).toBe("no inotify watches left")
  );
  expect(hook.result.current.phase).toBe("ready");
});

test("a_file_that_cannot_be_opened_is_failed_with_its_error", async () => {
  ipc.textOpen.mockRejectedValue(wireError("TooLargeToOpen", "too big"));
  const hook = renderHook(() => useTextDoc("t1", FILE));
  await waitFor(() => expect(hook.result.current.phase).toBe("failed"));
  expect(hook.result.current.error?.kind).toBe("TooLargeToOpen");
  expect(ipc.docOpened).not.toHaveBeenCalled();
  expect(ipc.recentTouch).not.toHaveBeenCalled();
});

test("a_read_only_file_is_not_saved", async () => {
  ipc.textOpen.mockResolvedValue(
    opened({ read_only: { kind: "MixedLineEndings", detail: "mixed" } })
  );
  const hook = await mount();
  await act(() => hook.result.current.save());
  expect(ipc.textSave).not.toHaveBeenCalled();
  expect(useOps.getState().notice?.text).toMatch(/read-only/);
  expect(docController("t1")?.canSave()).toBe(false);
  expect(docController("t1")?.canSaveAs()).toBe(true);
});

test("the_reason_a_save_is_refused_is_given_for_a_read_only_document_and_during_a_save", async () => {
  // A clean document has nothing to save and nothing to explain.
  const hook = await mount();
  expect(docController("t1")?.whySaveRefused()).toBeNull();
  // During a save the key is refused, and the reason says a save is under way.
  let finish: (stamp: string) => void = () => undefined;
  ipc.textSave.mockReturnValue(new Promise<string>((r) => (finish = r)));
  type(hook, "edited");
  let saving: Promise<void> = Promise.resolve();
  act(() => {
    saving = hook.result.current.save();
  });
  await waitFor(() => expect(ipc.textSave).toHaveBeenCalled());
  expect(docController("t1")?.canSave()).toBe(false);
  expect(docController("t1")?.whySaveRefused()).toMatch(/save is already under way/);
  await act(async () => {
    finish(S1);
    await saving;
  });
  expect(docController("t1")?.whySaveRefused()).toBeNull();
});

test("a_save_under_way_is_published_as_busy_so_a_menu_can_follow_it", async () => {
  const hook = await mount();
  expect(useDocStatus.getState().byTab["t1"]?.busy ?? false).toBe(false);
  let finish: (stamp: string) => void = () => undefined;
  ipc.textSave.mockReturnValue(new Promise<string>((r) => (finish = r)));
  type(hook, "edited");
  let saving: Promise<void> = Promise.resolve();
  act(() => {
    saving = hook.result.current.save();
  });
  await waitFor(() => expect(useDocStatus.getState().byTab["t1"]?.busy).toBe(true));
  await act(async () => {
    finish(S1);
    await saving;
  });
  await waitFor(() => expect(useDocStatus.getState().byTab["t1"]?.busy).toBe(false));
});

test("a_read_only_document_says_why_it_cannot_be_saved_and_points_to_save_as", async () => {
  ipc.textOpen.mockResolvedValue(
    opened({ read_only: { kind: "MixedLineEndings", detail: "mixed" } })
  );
  await mount();
  expect(docController("t1")?.canSave()).toBe(false);
  expect(docController("t1")?.whySaveRefused()).toMatch(/read-only.*Save As/);
});

test("a_failed_save_is_said_and_the_edit_is_kept", async () => {
  const hook = await mount();
  ipc.textSave.mockRejectedValueOnce(wireError("ReadOnly", "no permission"));
  type(hook, "mine");
  await act(() => hook.result.current.save());
  expect(hook.result.current.problem).toMatch(/notes\.txt was not saved.*no permission/);
  expect(hook.result.current.dirty).toBe(true);
  expect(hook.result.current.prompt).toBeNull();
});

test("a_save_that_fails_again_with_the_same_words_is_counted_as_a_repeat", async () => {
  const hook = await mount();
  ipc.textSave.mockRejectedValue(wireError("ReadOnly", "no permission"));
  type(hook, "mine");
  await act(() => hook.result.current.save());
  expect(hook.result.current.problem).toMatch(/not saved.*no permission/);
  expect(hook.result.current.problemRepeats).toBe(0);
  await act(() => hook.result.current.save());
  expect(hook.result.current.problemRepeats).toBe(1);
  await act(() => hook.result.current.save());
  expect(hook.result.current.problemRepeats).toBe(2);
  // Other words are a new problem, and a save that works takes the problem away.
  ipc.textSave.mockRejectedValue(wireError("Io", "disk full"));
  await act(() => hook.result.current.save());
  expect(hook.result.current.problem).toMatch(/disk full/);
  expect(hook.result.current.problemRepeats).toBe(0);
  ipc.textSave.mockResolvedValue(S1);
  await act(() => hook.result.current.save());
  expect(hook.result.current.problem).toBeNull();
  expect(hook.result.current.problemRepeats).toBe(0);
});

test("a_save_that_ends_in_a_question_takes_the_failure_before_it_away", async () => {
  const hook = await mount();
  ipc.textSave.mockRejectedValueOnce(wireError("Io", "disk full"));
  type(hook, "mine");
  await act(() => hook.result.current.save());
  expect(hook.result.current.problem).toMatch(/disk full/);
  ipc.textSave.mockRejectedValueOnce(wireError("ExternalModification", "changed"));
  ipc.textCheck.mockResolvedValue("changed");
  await act(() => hook.result.current.save());
  expect(hook.result.current.prompt).toBe("external");
  expect(hook.result.current.problem).toBeNull();
});

test("a_clean_document_has_nothing_to_save", async () => {
  await mount();
  expect(docController("t1")?.canSave()).toBe(false);
});

// ---- Save As ----

test("save_as_to_a_free_path_creates_it_only_if_nothing_is_there_and_the_tab_follows", async () => {
  const hook = await mount();
  const target = p("/home/a/copy.txt");
  ipc.textOpen.mockClear();
  ipc.textOpen.mockResolvedValue(opened({ path: target, stamp: S1 }));
  type(hook, "mine");
  let result: unknown;
  await act(async () => {
    result = await hook.result.current.saveAs(target, null);
  });
  expect(result).toEqual({ status: "saved" });
  expect(ipc.textSave).toHaveBeenCalledWith(target, "mine", "lf", false, { kind: "nothing" });
  expect(useTabs.getState().tabs[0]).toMatchObject({ path: target, dirty: false });
  // The new file is read back once; the move to its path does not open it again.
  await waitFor(() =>
    expect(ipc.docOpened).toHaveBeenCalledWith(target, {
      kind: "tab",
      window: "main",
      tab_id: "t1",
    })
  );
  expect(ipc.docClosed).toHaveBeenCalledWith(FILE, { kind: "tab", window: "main", tab_id: "t1" });
  expect(ipc.watchDir).toHaveBeenLastCalledWith("doc:t1", p("/home/a"));
  expect(ipc.recentTouch).toHaveBeenCalledWith(target);
  expect(ipc.textOpen).toHaveBeenCalledTimes(1);
  expect(hook.result.current.dirty).toBe(false);
  expect(hook.result.current.stamp).toBe(S1);
});

test("save_as_over_an_existing_file_asks_first_and_writes_nothing", async () => {
  const hook = await mount();
  const target = p("/home/a/other.txt");
  const entry = { path: target, name: "other.txt", kind: "file", len: 42 } as WireEntry;
  ipc.entryOf.mockResolvedValue(entry);
  type(hook, "mine");
  let result: unknown;
  await act(async () => {
    result = await hook.result.current.saveAs(target, null);
  });
  expect(result).toEqual({ status: "exists", entry });
  expect(ipc.textSave).not.toHaveBeenCalled();
  expect(useTabs.getState().tabs[0]).toMatchObject({ path: FILE });

  // Only the agreed Replace writes.
  ipc.textOpen.mockResolvedValue(opened({ path: target, stamp: S1 }));
  await act(async () => {
    result = await hook.result.current.saveAs(target, entry);
  });
  expect(result).toEqual({ status: "saved" });
  expect(ipc.textSave).toHaveBeenCalledWith(target, "mine", "lf", false, { kind: "anything" });
});

test("save_as_asks_again_when_the_target_changed_since_the_question", async () => {
  const hook = await mount();
  const target = p("/home/a/other.txt");
  const asked = { path: target, name: "other.txt", kind: "file", len: 42, modified_ms: 1000 };
  const now = { ...asked, len: 99, modified_ms: 2000 };
  ipc.entryOf.mockResolvedValue(now);
  type(hook, "mine");
  let result: unknown;
  await act(async () => {
    result = await hook.result.current.saveAs(target, asked as WireEntry);
  });
  // What the user agreed to lose is not what is there: nothing is written, the new facts go back.
  expect(result).toEqual({ status: "exists", entry: now });
  expect(ipc.textSave).not.toHaveBeenCalled();
  expect(useTabs.getState().tabs[0]).toMatchObject({ path: FILE });
});

test("save_as_keeps_the_stamp_of_its_write_and_flags_a_read_back_that_differs", async () => {
  const hook = await mount();
  const target = p("/home/a/copy.txt");
  // Another program wrote between the save and the read-back.
  ipc.textOpen.mockResolvedValue(opened({ path: target, stamp: "s1:7:0:1:1:2" }));
  type(hook, "mine");
  await act(async () => {
    await hook.result.current.saveAs(target, null);
  });
  expect(hook.result.current.stamp).toBe(S1);
  expect(hook.result.current.changedOnDisk).toBe(true);
  // So the next save is checked against what was written, and refused.
  type(hook, "mine 2");
  await act(() => hook.result.current.save());
  expect(ipc.textSave).toHaveBeenLastCalledWith(target, "mine 2", "lf", false, {
    kind: "unchanged",
    stamp: S1,
  });
});

test("save_as_refuses_a_folder_this_file_and_an_open_tab_and_writes_nothing", async () => {
  const hook = await mount();
  ipc.entryOf.mockResolvedValue({ path: p("/home/a/d"), name: "d", kind: "dir", len: 0 });
  let r: { status: string; message?: string } = { status: "" };
  await act(async () => {
    r = await hook.result.current.saveAs(p("/home/a/d"), null);
  });
  expect(r).toMatchObject({ status: "failed" });
  expect(r.message).toMatch(/folder/);

  await act(async () => {
    r = await hook.result.current.saveAs(FILE, null);
  });
  expect(r).toMatchObject({ status: "failed" });

  useTabs.setState((s) => ({
    tabs: [...s.tabs, { id: "t2", kind: "doc", path: p("/home/a/x.txt"), dirty: false }],
  }));
  await act(async () => {
    r = await hook.result.current.saveAs(p("/home/a/x.txt"), null);
  });
  expect(r.message).toMatch(/another tab/);
  expect(ipc.textSave).not.toHaveBeenCalled();
});

test("save_as_does_not_guess_when_it_cannot_tell_whether_something_is_there", async () => {
  const hook = await mount();
  ipc.entryOf.mockRejectedValue(wireError("PermissionDenied", "cannot stat"));
  let r: { status: string; message?: string } = { status: "" };
  await act(async () => {
    r = await hook.result.current.saveAs(p("/root/x.txt"), null);
  });
  expect(r.status).toBe("failed");
  expect(r.message).toMatch(/cannot stat/);
  expect(ipc.textSave).not.toHaveBeenCalled();
});

test("a_failed_save_as_leaves_the_document_where_it_was", async () => {
  const hook = await mount();
  ipc.textSave.mockRejectedValueOnce(wireError("Io", "read-only file system"));
  type(hook, "mine");
  let r: { status: string; message?: string } = { status: "" };
  await act(async () => {
    r = await hook.result.current.saveAs(p("/home/a/new.txt"), null);
  });
  expect(r.status).toBe("failed");
  expect(useTabs.getState().tabs[0]).toMatchObject({ path: FILE, dirty: true });
  expect(hook.result.current.dirty).toBe(true);
});

test("a_release_never_lands_after_the_next_registration_of_the_same_document", async () => {
  // The first registration is slow: the move to the Save As path must still wait for it, then
  // release it, and only then register the new path.
  const log: string[] = [];
  const slow = () => new Promise<void>((r) => setTimeout(r, 30));
  ipc.docOpened.mockImplementation(async (path: WirePath) => {
    log.push(`open ${path.v} start`);
    await slow();
    log.push(`open ${path.v} end`);
  });
  ipc.docClosed.mockImplementation(async (path: WirePath) => {
    log.push(`close ${path.v}`);
  });
  const target = p("/home/a/copy.txt");
  ipc.textOpen.mockResolvedValueOnce(opened()).mockResolvedValue(opened({ path: target }));
  const hook = renderHook(() => {
    const path = useTabs((s) => (s.tabs.find((t) => t.id === "t1") as DocTab).path);
    return useTextDoc("t1", path);
  });
  await waitFor(() => expect(hook.result.current.phase).toBe("ready"));
  await act(async () => {
    await hook.result.current.saveAs(target, null);
  });
  await waitFor(() => expect(log).toContain("open /home/a/copy.txt end"));
  expect(log).toEqual([
    "open /home/a/notes.txt start",
    "open /home/a/notes.txt end",
    "close /home/a/notes.txt",
    "open /home/a/copy.txt start",
    "open /home/a/copy.txt end",
  ]);
});

// ---- handed over between windows, and closing ----

const HANDED = {
  text: "mine\nhello",
  saved: "hello",
  stamp: S0,
  ending: "crlf" as const,
  bom: true,
  read_only: null,
};

test("a_handed_document_starts_from_its_text_and_is_checked_not_read", async () => {
  const hook = renderHook(() =>
    useTextDoc("doc-1", FILE, { handed: HANDED, location: { kind: "window", label: "doc-1" } })
  );
  await waitFor(() => expect(hook.result.current.phase).toBe("ready"));
  expect(hook.result.current.doc?.toString()).toBe("mine\nhello");
  // Dirty against the text as last saved, not against what it was handed.
  expect(hook.result.current.dirty).toBe(true);
  expect(hook.result.current.ending).toBe("crlf");
  expect(hook.result.current.bom).toBe(true);
  expect(ipc.textOpen).not.toHaveBeenCalled();
  // It was added to Recent when first opened.
  expect(ipc.recentTouch).not.toHaveBeenCalled();
  // The file may have changed while it moved.
  await waitFor(() => expect(ipc.textCheck).toHaveBeenCalledWith(FILE, S0));
  await waitFor(() =>
    expect(ipc.docOpened).toHaveBeenCalledWith(FILE, { kind: "window", label: "doc-1" })
  );
  act(() => hook.result.current.edited(Text.of(["hello"])));
  expect(hook.result.current.dirty).toBe(false);
  hook.unmount();
  await waitFor(() =>
    expect(ipc.docClosed).toHaveBeenCalledWith(FILE, { kind: "window", label: "doc-1" }, true)
  );
});

test("a_handed_document_saves_with_its_handed_stamp_ending_and_bom", async () => {
  const hook = renderHook(() => useTextDoc("t1", FILE, { handed: HANDED }));
  await waitFor(() => expect(hook.result.current.phase).toBe("ready"));
  await act(() => hook.result.current.save());
  expect(ipc.textSave).toHaveBeenCalledWith(FILE, "mine\nhello", "crlf", true, {
    kind: "unchanged",
    stamp: S0,
  });
});

test("what_a_tab_was_handed_and_registered_with_leaves_the_tab_store_once_it_is_used", async () => {
  useTabs.setState({
    tabs: [{ id: "t1", kind: "doc", path: FILE, dirty: false, handed: HANDED, registered: true }],
    activeId: "t1",
  });
  const hook = renderHook(() => useTextDoc("t1", FILE, { handed: HANDED, registered: true }), {
    wrapper: StrictMode,
  });
  await waitFor(() => expect(hook.result.current.phase).toBe("ready"));
  await waitFor(() => expect(useTabs.getState().tabs[0]).not.toHaveProperty("handed"));
  await waitFor(() => expect(useTabs.getState().tabs[0]).not.toHaveProperty("registered"));
  // The editor holds the text it was handed and did not register the document again.
  expect(hook.result.current.doc?.toString()).toBe("mine\nhello");
  await act(async () => {});
  expect(ipc.docOpened).not.toHaveBeenCalled();
  expect(ipc.textOpen).not.toHaveBeenCalled();
});

test("a_handed_document_is_not_replaced_by_the_file_when_strict_mode_runs_the_effect_again", async () => {
  const hook = renderHook(() => useTextDoc("t1", FILE, { handed: HANDED }), {
    wrapper: StrictMode,
  });
  await waitFor(() => expect(hook.result.current.phase).toBe("ready"));
  await act(async () => {});
  expect(hook.result.current.doc?.toString()).toBe("mine\nhello");
  expect(ipc.textOpen).not.toHaveBeenCalled();
});

test("the_snapshot_is_what_is_shown_and_what_was_saved", async () => {
  const hook = await mount();
  type(hook, "hello world");
  expect(docController("t1")?.snapshot()).toEqual({
    text: "hello world",
    saved: "hello",
    stamp: S0,
    ending: "lf",
    bom: false,
    read_only: null,
  });
});

test("a_moving_document_cannot_be_saved", async () => {
  const hook = await mount();
  type(hook, "mine");
  act(() => docController("t1")?.setMoving(true));
  expect(hook.result.current.moving).toBe(true);
  expect(docController("t1")?.canSave()).toBe(false);
  expect(docController("t1")?.canSaveAs()).toBe(false);
  await act(() => hook.result.current.save());
  let r: { status: string } = { status: "" };
  await act(async () => {
    r = await hook.result.current.saveAs(p("/home/a/x.txt"), null);
  });
  expect(r.status).toBe("failed");
  let ok = true;
  await act(async () => {
    ok = await docController("t1")!.saveForClose();
  });
  expect(ok).toBe(false);
  expect(ipc.textSave).not.toHaveBeenCalled();
  act(() => docController("t1")?.setMoving(false));
  expect(docController("t1")?.canSave()).toBe(true);
});

test("close_risk_names_unsaved_changes_and_a_deleted_file", async () => {
  const hook = await mount();
  expect(docController("t1")?.closeRisk()).toBeNull();
  type(hook, "mine");
  expect(docController("t1")?.closeRisk()).toEqual({
    dirty: true,
    deleted: false,
    readOnly: false,
  });
  type(hook, "hello");
  ipc.textCheck.mockResolvedValue("deleted");
  await emit("kernkraft://dir-changed", { key: "doc:t1" });
  await waitFor(() =>
    expect(docController("t1")?.closeRisk()).toEqual({
      dirty: false,
      deleted: true,
      readOnly: false,
    })
  );
});

async function saveForClose(): Promise<boolean> {
  let ok = false;
  await act(async () => {
    ok = await docController("t1")!.saveForClose();
  });
  return ok;
}

test("save_for_close_writes_with_the_stamp", async () => {
  const hook = await mount();
  type(hook, "mine");
  expect(await saveForClose()).toBe(true);
  expect(ipc.textSave).toHaveBeenCalledWith(FILE, "mine", "lf", false, {
    kind: "unchanged",
    stamp: S0,
  });
  expect(hook.result.current.dirty).toBe(false);
});

test("save_for_close_of_a_file_changed_on_disk_asks_and_does_not_close", async () => {
  const hook = await mount();
  ipc.textSave.mockRejectedValueOnce(wireError("ExternalModification"));
  ipc.textCheck.mockResolvedValue("changed");
  type(hook, "mine");
  expect(await saveForClose()).toBe(false);
  expect(hook.result.current.prompt).toBe("external");
});

test("save_for_close_of_a_deleted_file_creates_it_only_while_it_is_still_gone", async () => {
  const hook = await mount();
  ipc.textCheck.mockResolvedValue("deleted");
  await emit("kernkraft://dir-changed", { key: "doc:t1" });
  await waitFor(() => expect(hook.result.current.deletedOnDisk).toBe(true));
  expect(await saveForClose()).toBe(true);
  expect(ipc.textSave).toHaveBeenCalledWith(FILE, "hello", "lf", false, { kind: "nothing" });

  // Something came back at the path meanwhile: not written, the question about it is asked.
  ipc.textSave.mockClear();
  ipc.textCheck.mockResolvedValue("deleted");
  await emit("kernkraft://dir-changed", { key: "doc:t1" });
  await waitFor(() => expect(hook.result.current.deletedOnDisk).toBe(true));
  ipc.textCheck.mockResolvedValue("changed");
  expect(await saveForClose()).toBe(false);
  expect(ipc.textSave).not.toHaveBeenCalled();
  expect(hook.result.current.prompt).toBe("external");
});

test("save_for_close_of_a_read_only_document_does_not_close", async () => {
  ipc.textOpen.mockResolvedValue(
    opened({ read_only: { kind: "MixedLineEndings", detail: "mixed" } })
  );
  const hook = await mount();
  type(hook, "mine");
  expect(await saveForClose()).toBe(false);
  expect(ipc.textSave).not.toHaveBeenCalled();
  expect(useOps.getState().notice?.text).toMatch(/notes\.txt is read-only/);
});

test("save_for_close_that_fails_does_not_close", async () => {
  const hook = await mount();
  ipc.textSave.mockRejectedValueOnce(wireError("Io", "disk full"));
  type(hook, "mine");
  expect(await saveForClose()).toBe(false);
  expect(hook.result.current.problem).toMatch(/disk full/);
});

test("save_as_replace_of_a_target_gone_meanwhile_writes_the_new_file", async () => {
  const hook = await mount();
  const target = p("/home/a/other.txt");
  const asked = { path: target, name: "other.txt", kind: "file", len: 42, modified_ms: 1 };
  // Gone between the question and the write: nothing there is lost, so the file is written.
  ipc.entryOf.mockRejectedValue(wireError("NotFound"));
  ipc.textOpen.mockResolvedValue(opened({ path: target, stamp: S1 }));
  type(hook, "mine");
  let r: unknown;
  await act(async () => {
    r = await hook.result.current.saveAs(target, asked as WireEntry);
  });
  expect(r).toEqual({ status: "saved" });
  expect(ipc.textSave).toHaveBeenCalledWith(target, "mine", "lf", false, { kind: "nothing" });
});

test("save_for_close_of_a_deleted_file_that_came_back_unchanged_saves_with_its_stamp", async () => {
  const hook = await mount();
  ipc.textCheck.mockResolvedValue("deleted");
  await emit("kernkraft://dir-changed", { key: "doc:t1" });
  await waitFor(() => expect(hook.result.current.deletedOnDisk).toBe(true));
  // Restored from the Trash as it was opened: a normal save, checked against its stamp.
  ipc.textCheck.mockResolvedValue("same");
  type(hook, "mine");
  expect(await saveForClose()).toBe(true);
  expect(ipc.textSave).toHaveBeenCalledWith(FILE, "mine", "lf", false, {
    kind: "unchanged",
    stamp: S0,
  });
});

// ---- what each save expects at the path ----

test("a_recreate_that_finds_something_there_at_the_write_asks_about_it_and_writes_nothing", async () => {
  const hook = await askedToRecreate();
  // Still gone at the check, but something took the name before the write.
  ipc.textSave.mockRejectedValueOnce(wireError("Exists"));
  await act(() => hook.result.current.overwrite());
  expect(ipc.textSave).toHaveBeenCalledWith(FILE, "mine", "lf", false, { kind: "nothing" });
  expect(hook.result.current.prompt).toBe("external");
  expect(hook.result.current.changedOnDisk).toBe(true);
  expect(hook.result.current.deletedOnDisk).toBe(false);
  expect(hook.result.current.dirty).toBe(true);
});

const LINK = { path: FILE, name: "notes.txt", kind: "symlink", len: 12, modified_ms: 3 };

/** Where the link of `LINK` points, which is not there. */
const LINK_TARGET = p("/home/a/missing/where.txt");

/** The question about a link to nothing, open: a recreate whose name was taken by a link. */
async function askedAboutDanglingLink() {
  const hook = await askedToRecreate();
  // A link took the name, and what it points to is not there either: the check still says gone.
  ipc.textSave.mockRejectedValueOnce(wireError("Exists"));
  ipc.entryOf.mockResolvedValue(LINK);
  await act(() => hook.result.current.overwrite());
  expect(ipc.textSave).toHaveBeenCalledTimes(1);
  expect(hook.result.current.prompt).toBe("dangling");
  expect(hook.result.current.dirty).toBe(true);
  ipc.linkTarget.mockResolvedValue(LINK_TARGET);
  return hook;
}

test("a_recreate_that_finds_a_link_to_nothing_asks_about_the_link_and_writes_nothing", async () => {
  await askedAboutDanglingLink();
});

test("creating_the_file_a_link_points_to_creates_it_at_the_target_and_replaces_nothing", async () => {
  const hook = await askedAboutDanglingLink();
  ipc.textSave.mockResolvedValueOnce(S1);
  await act(() => hook.result.current.overwrite());
  // The link is read, and the file is created where it points, only if nothing is there.
  expect(ipc.linkTarget).toHaveBeenCalledWith(FILE);
  expect(ipc.textSave).toHaveBeenLastCalledWith(LINK_TARGET, "mine", "lf", false, {
    kind: "nothing",
  });
  expect(ipc.textSave).toHaveBeenCalledTimes(2);
  expect(hook.result.current.prompt).toBeNull();
  expect(hook.result.current.dirty).toBe(false);
});

test("creating_the_file_a_link_points_to_when_one_appeared_there_meanwhile_asks_and_writes_nothing", async () => {
  const hook = await askedAboutDanglingLink();
  // Still a link to nothing when looked at again, then something took the target before the write.
  ipc.textCheck.mockResolvedValueOnce("deleted").mockResolvedValue("changed");
  ipc.textSave.mockRejectedValueOnce(wireError("Exists"));
  await act(() => hook.result.current.overwrite());
  expect(ipc.textSave).toHaveBeenLastCalledWith(LINK_TARGET, "mine", "lf", false, {
    kind: "nothing",
  });
  expect(ipc.textSave).toHaveBeenCalledTimes(2);
  expect(hook.result.current.prompt).toBe("external");
  expect(hook.result.current.changedOnDisk).toBe(true);
  expect(hook.result.current.dirty).toBe(true);
});

test("creating_the_file_a_link_points_to_when_the_target_has_one_by_the_second_look_writes_nothing", async () => {
  const hook = await askedAboutDanglingLink();
  // The file appeared while the question was open: the link is no longer a link to nothing.
  ipc.textCheck.mockResolvedValue("changed");
  await act(() => hook.result.current.overwrite());
  expect(ipc.textSave).toHaveBeenCalledTimes(1);
  expect(hook.result.current.prompt).toBe("external");
  expect(hook.result.current.changedOnDisk).toBe(true);
  expect(hook.result.current.dirty).toBe(true);
});

test("creating_the_file_a_link_points_to_when_the_link_became_a_file_writes_nothing", async () => {
  const hook = await askedAboutDanglingLink();
  // Replaced by a regular file meanwhile.
  ipc.entryOf.mockResolvedValue({ ...LINK, kind: "file" });
  ipc.textCheck.mockResolvedValue("changed");
  await act(() => hook.result.current.overwrite());
  expect(ipc.textSave).toHaveBeenCalledTimes(1);
  expect(hook.result.current.prompt).toBe("external");
  expect(hook.result.current.changedOnDisk).toBe(true);
  expect(hook.result.current.dirty).toBe(true);
});

test("creating_the_file_a_link_points_to_that_cannot_read_the_link_says_so_and_writes_nothing", async () => {
  const hook = await askedAboutDanglingLink();
  ipc.linkTarget.mockRejectedValue(wireError("Io"));
  await act(() => hook.result.current.overwrite());
  expect(ipc.textSave).toHaveBeenCalledTimes(1);
  expect(hook.result.current.prompt).toBeNull();
  expect(hook.result.current.problem).toContain("was not saved");
  expect(hook.result.current.dirty).toBe(true);
});

test("creating_the_file_a_link_points_to_when_the_link_became_a_file_during_the_read_asks_about_the_change", async () => {
  const hook = await askedAboutDanglingLink();
  // A link to nothing at the look; a regular file by the time the link is read, which then fails.
  ipc.entryOf.mockResolvedValueOnce(LINK).mockResolvedValue({ ...LINK, kind: "file" });
  ipc.textCheck.mockResolvedValueOnce("deleted").mockResolvedValue("changed");
  ipc.linkTarget.mockRejectedValue(wireError("Io"));
  await act(() => hook.result.current.overwrite());
  expect(ipc.textSave).toHaveBeenCalledTimes(1);
  expect(hook.result.current.prompt).toBe("external");
  expect(hook.result.current.changedOnDisk).toBe(true);
  expect(hook.result.current.problem).toBeNull();
  expect(hook.result.current.dirty).toBe(true);
});

test("a_link_to_a_file_that_exists_is_a_changed_file_and_not_a_dangling_link", async () => {
  const hook = await askedToRecreate();
  ipc.textSave.mockRejectedValueOnce(wireError("Exists"));
  ipc.entryOf.mockResolvedValue(LINK);
  // The link's target is there (the check follows links): something other than the opened file.
  ipc.textCheck.mockResolvedValueOnce("deleted").mockResolvedValue("changed");
  await act(() => hook.result.current.overwrite());
  expect(hook.result.current.prompt).toBe("external");
});

test("save_as_to_a_path_taken_meanwhile_asks_to_replace_what_is_there_now", async () => {
  const hook = await mount();
  const target = p("/home/a/new.txt");
  const now = { path: target, name: "new.txt", kind: "file", len: 7, modified_ms: 3 };
  // Free when looked at, taken by the time of the write.
  ipc.entryOf.mockRejectedValueOnce(wireError("NotFound")).mockResolvedValueOnce(now);
  ipc.textSave.mockRejectedValueOnce(wireError("Exists"));
  type(hook, "mine");
  let r: unknown;
  await act(async () => {
    r = await hook.result.current.saveAs(target, null);
  });
  expect(r).toEqual({ status: "exists", entry: now });
  expect(ipc.textSave).toHaveBeenCalledTimes(1);
  expect(useTabs.getState().tabs[0]).toMatchObject({ path: FILE });
  expect(hook.result.current.saving).toBe(false);
});

test("save_for_close_of_a_deleted_file_taken_meanwhile_does_not_close", async () => {
  const hook = await mount();
  ipc.textCheck.mockResolvedValue("deleted");
  await emit("kernkraft://dir-changed", { key: "doc:t1" });
  await waitFor(() => expect(hook.result.current.deletedOnDisk).toBe(true));
  ipc.textSave.mockRejectedValueOnce(wireError("Exists"));
  expect(await saveForClose()).toBe(false);
  expect(hook.result.current.prompt).toBe("external");
});

// ---- Save As and the files other places have open ----

const ELSEWHERE = { state: "elsewhere", location: { kind: "window", label: "doc-3" } } as const;

/** Mounts the hook and asks Save As to write the text to `target`. */
async function saveAsTo(target: WirePath, replace: WireEntry | null = null) {
  const hook = await mount();
  type(hook, "hello world");
  let result!: Awaited<ReturnType<typeof hook.result.current.saveAs>>;
  await act(async () => {
    result = await hook.result.current.saveAs(target, replace);
  });
  return { hook, result };
}

test("save_as_into_a_file_open_elsewhere_is_refused_before_anything_is_written", async () => {
  ipc.docOpenElsewhere.mockResolvedValue(ELSEWHERE);
  const { result } = await saveAsTo(p("/home/a/other.txt"));
  expect(result).toEqual({ status: "open-elsewhere", location: ELSEWHERE.location });
  expect(ipc.textSave).not.toHaveBeenCalled();
  // Asked about the target, from the place this document is registered at, holding it if free.
  expect(ipc.docOpenElsewhere).toHaveBeenCalledWith(
    p("/home/a/other.txt"),
    { kind: "tab", window: "main", tab_id: "t1" },
    true
  );
  // Nothing was held, so nothing is let go.
  expect(ipc.docClosed).not.toHaveBeenCalled();
});

test("save_as_is_refused_even_when_the_user_agreed_to_replace_what_is_there", async () => {
  ipc.docOpenElsewhere.mockResolvedValue(ELSEWHERE);
  const entry = { kind: "file", len: 3, modified_ms: 1 } as WireEntry;
  ipc.entryOf.mockResolvedValue(entry);
  const { result } = await saveAsTo(p("/home/a/other.txt"), entry);
  expect(result.status).toBe("open-elsewhere");
  expect(ipc.textSave).not.toHaveBeenCalled();
});

test("save_as_to_the_same_file_under_another_name_is_this_file_not_another", async () => {
  ipc.docOpenElsewhere.mockResolvedValue({ state: "own" });
  const { result } = await saveAsTo(p("/home/a/hard-link.txt"));
  expect(result).toEqual({
    status: "failed",
    message: "That is this file under another name. Use Save to write it.",
  });
  expect(ipc.textSave).not.toHaveBeenCalled();
});

test("save_as_holds_its_target_through_the_write_and_the_new_registration_replaces_the_hold", async () => {
  // The file as read back after the write is the new one.
  const hook0 = await mount();
  type(hook0, "hello world");
  ipc.textOpen.mockResolvedValue(opened({ path: p("/home/a/new.txt"), stamp: S1 }));
  let result!: Awaited<ReturnType<typeof hook0.result.current.saveAs>>;
  await act(async () => {
    result = await hook0.result.current.saveAs(p("/home/a/new.txt"), null);
  });
  const hook = hook0;
  expect(result.status).toBe("saved");
  // Held in the same step as the check, and not let go: the document registers the new path itself.
  expect(ipc.docOpenElsewhere).toHaveBeenCalledExactlyOnceWith(
    p("/home/a/new.txt"),
    { kind: "tab", window: "main", tab_id: "t1" },
    true
  );
  await waitFor(() =>
    expect(ipc.docOpened).toHaveBeenCalledWith(p("/home/a/new.txt"), {
      kind: "tab",
      window: "main",
      tab_id: "t1",
    })
  );
  expect(ipc.docClosed).not.toHaveBeenCalledWith(p("/home/a/new.txt"), expect.anything());
  hook.unmount();
});

test("save_as_lets_the_hold_go_when_nothing_is_written", async () => {
  const place = { kind: "tab", window: "main", tab_id: "t1" };
  // A failed write.
  ipc.textSave.mockRejectedValueOnce(wireError("Io", "disk full"));
  let r = await saveAsTo(p("/home/a/one.txt"));
  expect(r.result.status).toBe("failed");
  expect(ipc.docClosed).toHaveBeenLastCalledWith(p("/home/a/one.txt"), place);
  r.hook.unmount();
  // The file exists: the question is asked, and while it is open the path is not held.
  ipc.entryOf.mockResolvedValueOnce({ kind: "file", len: 3, modified_ms: 1 } as WireEntry);
  r = await saveAsTo(p("/home/a/two.txt"));
  expect(r.result.status).toBe("exists");
  expect(ipc.docClosed).toHaveBeenLastCalledWith(p("/home/a/two.txt"), place);
  r.hook.unmount();
  // A folder.
  ipc.entryOf.mockResolvedValueOnce({ kind: "dir", len: 0, modified_ms: 1 } as WireEntry);
  r = await saveAsTo(p("/home/a/three"));
  expect(r.result.status).toBe("failed");
  expect(ipc.docClosed).toHaveBeenLastCalledWith(p("/home/a/three"), place);
  r.hook.unmount();
});

test("a_tab_whose_file_never_opened_lets_go_of_the_path_held_for_it_when_it_closes", async () => {
  ipc.textOpen.mockRejectedValue(wireError("NotFound", "gone"));
  const hook = renderHook(() => useTextDoc("t1", FILE));
  await waitFor(() => expect(hook.result.current.phase).toBe("failed"));
  expect(ipc.docClosed).not.toHaveBeenCalled();
  hook.unmount();
  expect(ipc.docClosed).toHaveBeenCalledExactlyOnceWith(
    FILE,
    { kind: "tab", window: "main", tab_id: "t1" },
    true
  );
});

test("an_adopted_tab_never_releases_what_it_did_not_register", async () => {
  const hook = renderHook(() => useTextDoc("t1", FILE, { registered: true }));
  await waitFor(() => expect(hook.result.current.phase).toBe("ready"));
  hook.unmount();
  // Released as any registered tab is, once; never as one that failed to register.
  await Promise.resolve();
  expect(ipc.docClosed).toHaveBeenCalledTimes(1);
});

test("save_as_writes_nothing_when_the_registry_cannot_be_asked", async () => {
  ipc.docOpenElsewhere.mockRejectedValue(wireError("Ipc", "no backend"));
  const { result } = await saveAsTo(p("/home/a/new.txt"));
  expect(result).toMatchObject({
    status: "failed",
    message: expect.stringMatching(
      /could not tell whether that file is open elsewhere.*no backend/
    ),
  });
  expect(ipc.textSave).not.toHaveBeenCalled();
});

test("a_tab_of_an_editor_window_registers_under_that_window", async () => {
  (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "editor-2" } },
  };
  try {
    await mount();
    await waitFor(() =>
      expect(ipc.docOpened).toHaveBeenCalledWith(FILE, {
        kind: "tab",
        window: "editor-2",
        tab_id: "t1",
      })
    );
  } finally {
    delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  }
});

// ---- a Save As hold and the tab that made it ----

const HERE = { kind: "tab", window: "main", tab_id: "t1" };

/** A promise settled from outside, for a call the test holds in flight. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("a_tab_that_closes_between_the_reserve_and_the_write_lets_go_and_writes_nothing", async () => {
  const target = p("/home/a/new.txt");
  const hook = await mount();
  type(hook, "hello world");
  const reserve = deferred<{ state: "free" }>();
  ipc.docOpenElsewhere.mockReturnValue(reserve.promise);
  const saved = hook.result.current.saveAs(target, null);
  await waitFor(() => expect(ipc.docOpenElsewhere).toHaveBeenCalled());
  // The tab closes while the reservation is in flight; the backend then makes it.
  hook.unmount();
  await act(async () => reserve.resolve({ state: "free" }));
  const result = await saved;
  expect(result.status).toBe("failed");
  expect(ipc.textSave).not.toHaveBeenCalled();
  // The hold made after the tab's close is let go by name.
  expect(ipc.docClosed).toHaveBeenCalledWith(target, HERE);
});

test("a_tab_that_closes_between_the_write_and_the_new_registration_lets_go_of_the_new_path", async () => {
  const target = p("/home/a/new.txt");
  const hook = await mount();
  type(hook, "hello world");
  const write = deferred<string>();
  ipc.textSave.mockReturnValue(write.promise);
  ipc.textOpen.mockResolvedValue(opened({ path: target, stamp: S1 }));
  const saved = hook.result.current.saveAs(target, null);
  await waitFor(() => expect(ipc.textSave).toHaveBeenCalled());
  hook.unmount();
  await act(async () => write.resolve(S1));
  await saved;
  // Nothing registers the new path for a tab that is gone, so the hold is let go.
  expect(ipc.docClosed).toHaveBeenCalledWith(target, HERE);
  expect(ipc.docOpened).not.toHaveBeenCalledWith(target, expect.anything());
});

test("a_reserve_whose_reply_is_lost_is_treated_as_held_and_let_go", async () => {
  const target = p("/home/a/new.txt");
  ipc.docOpenElsewhere.mockRejectedValue(wireError("Ipc", "reply lost"));
  const { result, hook } = await saveAsTo(target);
  expect(result.status).toBe("failed");
  expect(ipc.textSave).not.toHaveBeenCalled();
  expect(ipc.docClosed).toHaveBeenCalledWith(target, HERE);
  hook.unmount();
});

test("a_tab_that_closes_says_its_tab_is_gone_whether_or_not_its_registration_was_taken", async () => {
  // Taken.
  const hook = await mount();
  await waitFor(() => expect(ipc.docOpened).toHaveBeenCalled());
  hook.unmount();
  await waitFor(() => expect(ipc.docClosed).toHaveBeenCalledWith(FILE, HERE, true));
  // Refused: another place has the file; a Save As hold of the tab may still be there.
  vi.clearAllMocks();
  ipc.textOpen.mockResolvedValue(opened());
  ipc.docOpened.mockRejectedValue(wireError("AlreadyOpen", "open in a window"));
  ipc.docClosed.mockResolvedValue(undefined);
  ipc.watchDir.mockResolvedValue(undefined);
  ipc.on.mockResolvedValue(() => undefined);
  const refused = renderHook(() => useTextDoc("t1", FILE));
  await waitFor(() => expect(refused.result.current.phase).toBe("ready"));
  await waitFor(() => expect(ipc.docOpened).toHaveBeenCalled());
  refused.unmount();
  await waitFor(() => expect(ipc.docClosed).toHaveBeenCalledWith(FILE, HERE, true));
});

test("a_save_as_that_moves_the_document_releases_the_old_path_and_not_the_tab", async () => {
  const target = p("/home/a/new.txt");
  const hook = await mount();
  type(hook, "hello world");
  ipc.textOpen.mockResolvedValue(opened({ path: target, stamp: S1 }));
  await act(async () => {
    await hook.result.current.saveAs(target, null);
  });
  await waitFor(() => expect(ipc.docClosed).toHaveBeenCalledWith(FILE, HERE));
  // The tab lives on at the new path: what is held at it must not go with the old one.
  for (const call of ipc.docClosed.mock.calls) expect(call[2]).toBeUndefined();
  hook.unmount();
});

// ---- the file is renamed or moved inside Kern ----

const RENAMED = p("/home/b/renamed.txt");
// A rename changes the file's change time, so its stamp is another one although nothing in it is.
const S_RENAMED = "s1:5:0:1:1:7";
const moved = (from: WirePath, to: WirePath) => emit(EVENT_DOC_MOVED, { from, to });
/** The disk after a rename: the same text at the new path, with a stamp of its own. */
const renamedOnDisk = (text = "hello") => {
  ipc.textOpen.mockImplementation((path: WirePath) =>
    Promise.resolve(
      path.v === RENAMED.v ? opened({ path: RENAMED, text, stamp: S_RENAMED }) : opened()
    )
  );
  // A check against the stamp the file has now finds it as it is; against any other, changed.
  ipc.textCheck.mockImplementation((_path: WirePath, stamp: string) =>
    Promise.resolve(stamp === S_RENAMED ? "same" : "changed")
  );
};

test("a_renamed_file_keeps_its_tab_its_unsaved_text_and_is_saved_at_the_new_path", async () => {
  const hook = await mount();
  type(hook, "hello world");
  renamedOnDisk();
  await moved(FILE, RENAMED);
  await waitFor(() => expect(ipc.textCheck).toHaveBeenCalled());

  expect(useTabs.getState().tabs[0]).toMatchObject({ path: RENAMED, dirty: true });
  expect(hook.result.current.dirty).toBe(true);
  expect(hook.result.current.deletedOnDisk).toBe(false);
  // The file is read at its new path to see that it is the same, but what was typed since it was
  // opened is not replaced.
  expect(ipc.textOpen).toHaveBeenLastCalledWith(RENAMED);
  expect(hook.result.current.stamp).toBe(S_RENAMED);

  await act(() => hook.result.current.save());
  expect(ipc.textSave).toHaveBeenCalledWith(RENAMED, "hello world", "lf", false, {
    kind: "unchanged",
    stamp: S_RENAMED,
  });
});

test("a_rename_that_changed_only_the_change_time_shows_no_banner", async () => {
  const hook = await mount();
  renamedOnDisk();
  await moved(FILE, RENAMED);
  await waitFor(() => expect(ipc.textCheck).toHaveBeenCalledWith(RENAMED, S_RENAMED));
  expect(hook.result.current.changedOnDisk).toBe(false);
  expect(hook.result.current.deletedOnDisk).toBe(false);
});

test("a_moved_file_whose_text_is_not_the_text_that_was_read_is_said_not_hidden", async () => {
  const hook = await mount();
  type(hook, "hello world");
  renamedOnDisk("something else");
  await moved(FILE, RENAMED);
  await waitFor(() => expect(hook.result.current.changedOnDisk).toBe(true));
  // The tab still holds what was typed.
  expect(hook.result.current.dirty).toBe(true);
  expect(hook.result.current.deletedOnDisk).toBe(false);
  expect(useTabs.getState().tabs[0]).toMatchObject({ path: RENAMED });
});

test("a_moved_file_that_cannot_be_read_is_left_to_the_check_to_say", async () => {
  const hook = await mount();
  ipc.textOpen.mockRejectedValue(wireError("Io", "permission denied"));
  ipc.textCheck.mockResolvedValue("changed");
  await moved(FILE, RENAMED);
  await waitFor(() => expect(hook.result.current.changedOnDisk).toBe(true));
  expect(useTabs.getState().tabs[0]).toMatchObject({ path: RENAMED });
});

test("a_renamed_file_is_watched_in_its_new_folder_and_registered_at_the_new_path", async () => {
  await mount();
  renamedOnDisk();
  await moved(FILE, RENAMED);
  await waitFor(() => expect(ipc.watchDir).toHaveBeenLastCalledWith("doc:t1", p("/home/b")));
  expect(ipc.unwatchDir).toHaveBeenCalledWith("doc:t1");
  await waitFor(() =>
    expect(ipc.docOpened).toHaveBeenLastCalledWith(RENAMED, {
      kind: "tab",
      window: "main",
      tab_id: "t1",
    })
  );
});

test("a_move_reported_for_another_file_leaves_the_tab_where_it_is", async () => {
  const hook = await mount();
  await moved(p("/home/a/other.txt"), RENAMED);
  expect(useTabs.getState().tabs[0]).toMatchObject({ path: FILE });
  expect(hook.result.current.deletedOnDisk).toBe(false);
  expect(ipc.textCheck).not.toHaveBeenCalled();
  expect(ipc.textOpen).toHaveBeenCalledTimes(1);
});

// ---- the file is moved onto a file another place has open ----

const OTHER = p("/home/a/other.txt");

test("a_tab_with_edits_moved_onto_an_open_file_stays_read_only_until_save_as", async () => {
  const hook = await mount();
  type(hook, "mine");
  await emit(EVENT_DOC_MOVED_ONTO_OPEN, { from: FILE, to: OTHER });
  expect(hook.result.current.readOnly).toEqual({
    kind: "MovedOntoOpen",
    detail: "notes.txt was moved onto other.txt, which is open in another tab.",
  });
  // The tab keeps its path and its text, and a save writes nothing over the other tab's file.
  expect(useTabs.getState().tabs[0]).toMatchObject({ path: FILE });
  expect(hook.result.current.dirty).toBe(true);
  await act(() => hook.result.current.save());
  expect(ipc.textSave).not.toHaveBeenCalled();
  // Save As writes the text to a file of its own, and the tab is editable there.
  const target = p("/home/a/kept.txt");
  ipc.textOpen.mockResolvedValue(opened({ path: target, stamp: S1 }));
  let result: unknown;
  await act(async () => {
    result = await hook.result.current.saveAs(target, null);
  });
  expect(result).toEqual({ status: "saved" });
  expect(ipc.textSave).toHaveBeenCalledWith(target, "mine", "lf", false, { kind: "nothing" });
  expect(hook.result.current.readOnly).toBeNull();
  expect(useTabs.getState().tabs[0]).toMatchObject({ path: target, dirty: false });
});

test("a_move_onto_an_open_file_of_another_tab_is_not_this_tabs", async () => {
  const hook = await mount();
  type(hook, "mine");
  await emit(EVENT_DOC_MOVED_ONTO_OPEN, { from: p("/home/a/else.txt"), to: OTHER });
  expect(hook.result.current.readOnly).toBeNull();
  expect(useTabs.getState().tabs).toHaveLength(1);
});

// ---- the file is renamed by another program ----

const IDEAS = p("/home/a/ideas.txt");
/** The disk after `mv notes.txt ideas.txt`: nothing at the old path, the same file at the new one. */
const renamedByAnother = (to = IDEAS) => {
  ipc.textCheck.mockImplementation((path: WirePath, stamp: string) =>
    Promise.resolve(
      path.v === FILE.v ? "deleted" : stamp === S_RENAMED ? "same" : ("changed" as const)
    )
  );
  ipc.sameFile.mockImplementation((path: WirePath, stamp: string) =>
    Promise.resolve(path.v === to.v && stamp === S0)
  );
  ipc.textOpen.mockImplementation((path: WirePath) =>
    Promise.resolve(path.v === to.v ? opened({ path: to, stamp: S_RENAMED }) : opened())
  );
};
const renamedInFolder = (...pairs: [WirePath, WirePath][]) =>
  emit("kernkraft://dir-changed", { key: "doc:t1", renamed: pairs });

test("a_file_renamed_by_another_program_is_followed_and_saved_under_its_new_name", async () => {
  const hook = await mount();
  type(hook, "hello world");
  renamedByAnother();
  await renamedInFolder([FILE, IDEAS]);
  await waitFor(() => expect(useTabs.getState().tabs[0]).toMatchObject({ path: IDEAS }));

  expect(ipc.docMoved).toHaveBeenCalledWith([{ from: FILE, to: IDEAS }]);
  expect(ipc.sameFile).toHaveBeenCalledWith(IDEAS, S0);
  await waitFor(() => expect(hook.result.current.stamp).toBe(S_RENAMED));
  expect(hook.result.current.deletedOnDisk).toBe(false);
  expect(hook.result.current.dirty).toBe(true);

  await act(() => hook.result.current.save());
  expect(ipc.textSave).toHaveBeenCalledWith(IDEAS, "hello world", "lf", false, {
    kind: "unchanged",
    stamp: S_RENAMED,
  });
});

test("a_chain_of_renames_is_followed_to_its_end", async () => {
  await mount();
  const between = p("/home/a/draft.txt");
  renamedByAnother();
  await renamedInFolder([FILE, between], [between, IDEAS]);
  await waitFor(() => expect(useTabs.getState().tabs[0]).toMatchObject({ path: IDEAS }));
  expect(ipc.docMoved).toHaveBeenCalledWith([{ from: FILE, to: IDEAS }]);
});

test("a_save_by_rename_leaves_the_tab_on_its_path_and_shows_the_change", async () => {
  const hook = await mount();
  // An editor moved the file aside and wrote a new one in its place.
  ipc.textCheck.mockResolvedValue("changed");
  ipc.sameFile.mockResolvedValue(true);
  await renamedInFolder([FILE, p("/home/a/notes.txt~")]);
  await waitFor(() => expect(hook.result.current.changedOnDisk).toBe(true));
  expect(ipc.docMoved).not.toHaveBeenCalled();
  expect(useTabs.getState().tabs[0]).toMatchObject({ path: FILE });
});

test("a_rename_onto_the_name_of_another_file_is_not_followed", async () => {
  const hook = await mount();
  renamedByAnother();
  // What is at the new name now is not the file this tab opened.
  ipc.sameFile.mockResolvedValue(false);
  await renamedInFolder([FILE, IDEAS]);
  await waitFor(() => expect(hook.result.current.deletedOnDisk).toBe(true));
  expect(ipc.docMoved).not.toHaveBeenCalled();
});

test("renames_past_what_one_event_holds_are_not_followed", async () => {
  const hook = await mount();
  renamedByAnother();
  await emit("kernkraft://dir-changed", {
    key: "doc:t1",
    renamed: [[FILE, IDEAS]],
    renamed_overflow: true,
  });
  await waitFor(() => expect(hook.result.current.deletedOnDisk).toBe(true));
  expect(ipc.docMoved).not.toHaveBeenCalled();
  expect(ipc.sameFile).not.toHaveBeenCalled();
});
