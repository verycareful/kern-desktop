// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Profiler } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { DirEvent, WireEntry, WireError, WirePath } from "../ipc";
import { clearCut, setCut } from "../ops/cut-store";
import { useOpenError } from "../ops/open-error-store";
import { entry } from "./test-entries";
import { stubLayout } from "./test-layout";
import { useTreeHover } from "./tree-hover";
import { DEFAULT_TREE_SORT, useTreeSort } from "./tree-sort";
import { useViewSettings } from "./view-settings";

const ipc = vi.hoisted(() => ({
  listDir: vi.fn(),
  watchDir: vi.fn(),
  unwatchDir: vi.fn(),
  fileIdentity: vi.fn(),
  openPaths: vi.fn(),
  on: vi.fn(),
}));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));
// The worker a large listing is sorted in does not exist in jsdom: sort in place.
vi.mock("./sort-async", async () => {
  const { sortEntries } = await import("./sort");
  return {
    SORT_IN_WORKER_ABOVE: 5000,
    createSorter: () => ({
      sort: (e: WireEntry[], by: "name", dir: "asc") => Promise.resolve(sortEntries(e, by, dir)),
      dispose: () => undefined,
    }),
  };
});

import { FolderTree, type FolderTreeHandle } from "./FolderTree";
import { EXPAND_ALL_MAX } from "./useTree";

const p = (v: string): WirePath => ({ k: "Utf8", v });
const file = (dir: string, name: string): WireEntry => entry(name, {}, dir);
const folder = (dir: string, name: string): WireEntry =>
  entry(name, { kind: "dir", target_is_dir: true }, dir);
const link = (dir: string, name: string): WireEntry =>
  entry(name, { kind: "symlink", target_is_dir: true }, dir);
const wireError = (kind: string, message = kind): WireError => ({
  kind,
  message,
  path: null,
  details: null,
});

/** The folders the mock listing knows, by path text. */
let disk: Record<string, WireEntry[]>;
let handlers: Record<string, (payload: DirEvent) => void>;
const ROOT = p("/r");

let restoreLayout: () => void;
beforeEach(() => {
  restoreLayout = stubLayout();
  handlers = {};
  disk = {
    "/r": [folder("/r", "docs"), folder("/r", "src"), file("/r", "readme.md"), file("/r", "z.txt")],
    "/r/docs": [file("/r/docs", "a.txt"), folder("/r/docs", "deep")],
    "/r/docs/deep": [file("/r/docs/deep", "d.txt")],
    "/r/src": [file("/r/src", "main.rs")],
  };
  ipc.listDir.mockImplementation((path: WirePath) => {
    const e = disk[path.v];
    return e ? Promise.resolve([...e].reverse()) : Promise.reject(wireError("NotFound"));
  });
  ipc.watchDir.mockResolvedValue(undefined);
  ipc.unwatchDir.mockResolvedValue(undefined);
  ipc.fileIdentity.mockImplementation((paths: WirePath[]) =>
    Promise.resolve(paths.map((q) => ({ state: "known", dev: "1", ino: q.v })))
  );
  ipc.openPaths.mockResolvedValue([]);
  ipc.on.mockImplementation((name: string, h: (payload: DirEvent) => void) => {
    handlers[name] = h;
    return Promise.resolve(() => undefined);
  });
});
afterEach(async () => {
  cleanup();
  useViewSettings.setState({
    singleClickLeft: true,
    singleClickRight: false,
    singleClickCentre: false,
    singleClickEditor: false,
  });
  useOpenError.getState().dismiss();
  useTreeSort.setState({ sort: DEFAULT_TREE_SORT });
  await Promise.resolve();
  restoreLayout();
  vi.clearAllMocks();
});

const rows = () => screen.queryAllByTestId("tree-row");
const names = () => rows().map((r) => r.getAttribute("data-name"));
const row = (name: string) => screen.getByRole("treeitem", { name: new RegExp(`^${name}`) });
const emit = (name: string, payload: DirEvent) => act(async () => handlers[name]?.(payload));

async function mount(over: Partial<React.ComponentProps<typeof FolderTree>> = {}) {
  const view = render(<FolderTree root={ROOT} hidden={false} treeId="t" {...over} />);
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
  return view;
}

test("a_row_made_current_drops_the_words_selected_on_the_page", async () => {
  await mount({ onContextMenu: vi.fn() });
  const words = document.body.appendChild(document.createElement("p"));
  words.textContent = "The folder could not be read";
  const select = () => window.getSelection()!.selectAllChildren(words);
  try {
    select();
    fireEvent.click(row("readme.md"));
    expect(window.getSelection()!.isCollapsed).toBe(true);
    select();
    fireEvent.keyDown(screen.getByRole("tree"), { key: "ArrowDown" });
    expect(window.getSelection()!.isCollapsed).toBe(true);
    select();
    fireEvent.contextMenu(row("src"));
    expect(window.getSelection()!.isCollapsed).toBe(true);
  } finally {
    window.getSelection()!.removeAllRanges();
    words.remove();
  }
});

test("tree_expands_lazily_and_unwatches_on_collapse", async () => {
  await mount();
  // Only the root is listed and watched; folders come in order (folders first, then files).
  expect(names()).toEqual(["docs", "src", "readme.md", "z.txt"]);
  expect(ipc.listDir.mock.calls.map((c) => c[0].v)).toEqual(["/r"]);
  expect(ipc.watchDir).toHaveBeenCalledExactlyOnceWith("tree:t:Utf8:/r", ROOT);

  fireEvent.click(row("docs"));
  await waitFor(() => expect(names()).toContain("a.txt"));
  expect(names()).toEqual(["docs", "deep", "a.txt", "src", "readme.md", "z.txt"]);
  expect(ipc.listDir.mock.calls.map((c) => c[0].v)).toEqual(["/r", "/r/docs"]);
  expect(ipc.watchDir).toHaveBeenLastCalledWith("tree:t:Utf8:/r/docs", p("/r/docs"));
  expect(row("docs")).toHaveAttribute("aria-expanded", "true");
  expect(row("src")).toHaveAttribute("aria-expanded", "false");

  // Closing it drops its watch, and what was below it.
  fireEvent.click(row("docs"));
  await waitFor(() => expect(names()).toEqual(["docs", "src", "readme.md", "z.txt"]));
  await waitFor(() =>
    expect(ipc.unwatchDir).toHaveBeenCalledExactlyOnceWith("tree:t:Utf8:/r/docs")
  );

  // Opened again it is listed again: nothing watched it meanwhile.
  disk["/r/docs"] = [file("/r/docs", "new.txt")];
  fireEvent.click(row("docs"));
  await waitFor(() => expect(names()).toContain("new.txt"));
  expect(ipc.listDir.mock.calls.filter((c) => c[0].v === "/r/docs")).toHaveLength(2);
});

test("closing_a_folder_ends_the_watches_of_the_folders_open_below_it", async () => {
  await mount();
  fireEvent.click(row("docs"));
  await waitFor(() => expect(names()).toContain("deep"));
  fireEvent.click(row("deep"));
  await waitFor(() => expect(names()).toContain("d.txt"));
  expect(ipc.watchDir).toHaveBeenCalledTimes(3);
  fireEvent.click(row("docs"));
  await waitFor(() => expect(ipc.unwatchDir).toHaveBeenCalledTimes(2));
  expect(ipc.unwatchDir.mock.calls.map((c) => c[0]).sort()).toEqual([
    "tree:t:Utf8:/r/docs",
    "tree:t:Utf8:/r/docs/deep",
  ]);
});

test("the_tree_ends_every_watch_it_placed_when_it_goes", async () => {
  const view = await mount();
  fireEvent.click(row("docs"));
  await waitFor(() => expect(names()).toContain("a.txt"));
  view.unmount();
  await waitFor(() => expect(ipc.unwatchDir).toHaveBeenCalledTimes(2));
});

test("tree_100k_rows_virtualised", async () => {
  disk["/r"] = Array.from({ length: 100_000 }, (_, i) =>
    file("/r", `file${String(i).padStart(6, "0")}.txt`)
  );
  await mount();
  // 100 000 rows exist, a screenful is in the page.
  const drawn = rows().length;
  expect(drawn).toBeGreaterThan(0);
  expect(drawn).toBeLessThanOrEqual(200);
  const body = screen.getByRole("tree").firstElementChild as HTMLElement;
  expect(body.style.height).toBe(`${100_000 * 28}px`);
  // The last row is reachable from the keyboard, and the page still holds a screenful.
  const tree = screen.getByRole("tree");
  fireEvent.keyDown(tree, { key: "End" });
  expect(tree.getAttribute("aria-activedescendant")).toMatch(/-row-99999$/);
  expect(rows().length).toBeLessThanOrEqual(200);
});

test("vanished_expanded_folder_collapses", async () => {
  await mount();
  fireEvent.click(row("docs"));
  await waitFor(() => expect(names()).toContain("deep"));
  fireEvent.click(row("deep"));
  await waitFor(() => expect(names()).toContain("d.txt"));
  // docs is deleted: its watch ends, the listing finds nothing.
  delete disk["/r/docs"];
  delete disk["/r/docs/deep"];
  disk["/r"] = disk["/r"]!.filter((e) => e.name !== "docs");
  await emit("kernkraft://dir-gone", { key: "tree:t:Utf8:/r/docs" });
  await waitFor(() => expect(names()).not.toContain("a.txt"));
  // Closed with a note, never shown stale, and the folders below it go with it.
  expect(names()).not.toContain("d.txt");
  expect(screen.getByRole("status", { name: "Notes about the folder tree" })).toHaveTextContent(
    "/r/docs is gone, so it was closed."
  );
  await waitFor(() =>
    expect(ipc.unwatchDir.mock.calls.map((c) => c[0])).toContain("tree:t:Utf8:/r/docs/deep")
  );
});

test("a_folder_that_is_gone_when_a_change_is_noticed_is_closed_too", async () => {
  await mount();
  fireEvent.click(row("src"));
  await waitFor(() => expect(names()).toContain("main.rs"));
  delete disk["/r/src"];
  await emit("kernkraft://dir-changed", { key: "tree:t:Utf8:/r/src" });
  await waitFor(() => expect(names()).not.toContain("main.rs"));
  expect(screen.getByRole("status")).toHaveTextContent("/r/src is gone");
  expect(row("src")).toHaveAttribute("aria-expanded", "false");
});

test("a_folder_replaced_in_place_stays_open_and_is_watched_again", async () => {
  await mount();
  fireEvent.click(row("src"));
  await waitFor(() => expect(names()).toContain("main.rs"));
  disk["/r/src"] = [file("/r/src", "lib.rs")];
  await emit("kernkraft://dir-gone", { key: "tree:t:Utf8:/r/src" });
  await waitFor(() => expect(names()).toContain("lib.rs"));
  await waitFor(() =>
    expect(ipc.watchDir.mock.calls.filter((c) => c[0].endsWith("/r/src"))).toHaveLength(2)
  );
});

test("a_change_lists_the_folder_again_and_another_trees_events_are_ignored", async () => {
  await mount();
  fireEvent.click(row("src"));
  await waitFor(() => expect(names()).toContain("main.rs"));
  disk["/r/src"] = [file("/r/src", "main.rs"), file("/r/src", "new.rs")];
  await emit("kernkraft://dir-changed", { key: "tree:other:Utf8:/r/src" });
  expect(names()).not.toContain("new.rs");
  await emit("kernkraft://dir-changed", { key: "tree:t:Utf8:/r/src" });
  await waitFor(() => expect(names()).toContain("new.rs"));
});

test("a_folder_listing_lands_while_changes_keep_coming_and_one_more_follows", async () => {
  await mount();
  fireEvent.click(row("src"));
  await waitFor(() => expect(names()).toContain("main.rs"));
  const landing: (() => void)[] = [];
  let listed = 0;
  ipc.listDir.mockImplementation(() => {
    const n = (listed += 1);
    return new Promise<WireEntry[]>((r) => landing.push(() => r([file("/r/src", `v${n}.rs`)])));
  });
  const change = () => emit("kernkraft://dir-changed", { key: "tree:t:Utf8:/r/src" });
  await change();
  // Changes keep coming before the listing lands: it is not replaced, and none of them lists.
  await change();
  await change();
  expect(listed).toBe(1);
  await act(async () => landing.shift()!());
  await waitFor(() => expect(names()).toContain("v1.rs"));
  // The changes that came meanwhile are listed once.
  await waitFor(() => expect(listed).toBe(2));
  await act(async () => landing.shift()!());
  await waitFor(() => expect(names()).toContain("v2.rs"));
  expect(listed).toBe(2);
});

test("a_watch_that_cannot_be_set_is_said_in_the_tree_beside_the_folder", async () => {
  ipc.watchDir.mockImplementation((key: string) =>
    key.endsWith("/r/src")
      ? Promise.reject(wireError("Watch", "no inotify watches left"))
      : Promise.resolve()
  );
  await mount();
  fireEvent.click(row("src"));
  await waitFor(() => expect(names()).toContain("main.rs"));
  const note = await screen.findByText(/Changes in this folder will not show: Watch: no inotify/);
  // It stands directly under the folder it is about; the listing still shows.
  const all = screen.getAllByTestId(/tree-(row|note)/);
  expect(all.indexOf(note.closest("[data-testid]") as HTMLElement)).toBe(
    all.indexOf(row("src")) + 1
  );
});

test("a_folder_that_cannot_be_listed_shows_its_error_in_place", async () => {
  ipc.listDir.mockImplementation((path: WirePath) =>
    path.v === "/r/src"
      ? Promise.reject(wireError("PermissionDenied", "permission denied"))
      : Promise.resolve(disk[path.v] ?? [])
  );
  await mount();
  fireEvent.click(row("src"));
  expect(await screen.findByText("PermissionDenied: permission denied")).toBeInTheDocument();
  // It stays open with the reason, and is not reported as gone.
  expect(row("src")).toHaveAttribute("aria-expanded", "true");
  expect(screen.queryByRole("status")).toBeNull();
});

test("hidden_items_follow_the_window_choice", async () => {
  ipc.listDir.mockImplementation((path: WirePath, hidden: boolean) =>
    Promise.resolve(
      path.v === "/r" ? [file("/r", "a.txt"), ...(hidden ? [file("/r", ".secret")] : [])] : []
    )
  );
  const view = await mount();
  expect(names()).toEqual(["a.txt"]);
  expect(ipc.listDir).toHaveBeenLastCalledWith(ROOT, false);
  view.rerender(<FolderTree root={ROOT} hidden treeId="t" />);
  await waitFor(() => expect(names()).toEqual([".secret", "a.txt"]));
  expect(ipc.listDir).toHaveBeenLastCalledWith(ROOT, true);
  // The same watch stays.
  expect(ipc.watchDir).toHaveBeenCalledTimes(1);
});

test("a_link_back_to_a_folder_above_is_shown_as_a_loop_and_is_not_listed", async () => {
  disk["/r/docs"] = [link("/r/docs", "up")];
  // The link leads to /r, which is the root.
  ipc.fileIdentity.mockImplementation((paths: WirePath[]) =>
    Promise.resolve(
      paths.map((q) => ({ state: "known", dev: "1", ino: q.v === "/r/docs/up" ? "/r" : q.v }))
    )
  );
  await mount();
  fireEvent.click(row("docs"));
  const up = await screen.findByRole("treeitem", { name: /^up/ });
  fireEvent.click(up);
  await waitFor(() => expect(up).toHaveTextContent(/leads back to a folder above it/));
  expect(ipc.listDir.mock.calls.map((c) => c[0].v)).not.toContain("/r/docs/up");
  expect(up).not.toHaveAttribute("aria-expanded");
  // The identities were asked in one call: the branch from the root, then the link.
  expect(ipc.fileIdentity).toHaveBeenCalledExactlyOnceWith([
    p("/r"),
    p("/r/docs"),
    p("/r/docs/up"),
  ]);
});

test("folder_rows_are_drop_targets_and_files_and_loops_are_not", async () => {
  disk["/r/docs"] = [link("/r/docs", "up")];
  ipc.fileIdentity.mockImplementation((paths: WirePath[]) =>
    Promise.resolve(
      paths.map((q) => ({ state: "known", dev: "1", ino: q.v === "/r/docs/up" ? "/r" : q.v }))
    )
  );
  await mount();
  expect(JSON.parse(row("docs").getAttribute("data-drop-target")!)).toEqual(p("/r/docs"));
  expect(row("readme.md")).not.toHaveAttribute("data-drop-target");
  fireEvent.click(row("docs"));
  const up = await screen.findByRole("treeitem", { name: /^up/ });
  fireEvent.click(up);
  await waitFor(() => expect(up).toHaveTextContent(/leads back to a folder above it/));
  expect(up).not.toHaveAttribute("data-drop-target");
});

test("a_link_to_a_folder_that_is_not_above_it_opens_like_a_folder", async () => {
  disk["/r/docs"] = [link("/r/docs", "to-src")];
  disk["/r/docs/to-src"] = [file("/r/docs/to-src", "x.rs")];
  await mount();
  fireEvent.click(row("docs"));
  fireEvent.click(await screen.findByRole("treeitem", { name: /^to-src/ }));
  await waitFor(() => expect(names()).toContain("x.rs"));
  expect(ipc.watchDir.mock.calls.map((c) => c[0])).toContain("tree:t:Utf8:/r/docs/to-src");
});

test("a_link_whose_identity_cannot_be_told_is_not_opened_and_says_why", async () => {
  disk["/r/docs"] = [link("/r/docs", "odd")];
  ipc.fileIdentity.mockResolvedValue([
    { state: "known", dev: "1", ino: "a" },
    { state: "known", dev: "1", ino: "b" },
    { state: "failed", error: wireError("PermissionDenied", "no access") },
  ]);
  await mount();
  fireEvent.click(row("docs"));
  fireEvent.click(await screen.findByRole("treeitem", { name: /^odd/ }));
  expect(await screen.findByText(/could not tell whether this link leads back/)).toHaveTextContent(
    /PermissionDenied: no access/
  );
  expect(ipc.listDir.mock.calls.map((c) => c[0].v)).not.toContain("/r/docs/odd");
});

test("a_file_opens_as_the_folder_view_opens_it_and_a_failure_is_said", async () => {
  await mount();
  fireEvent.doubleClick(row("readme.md"));
  await waitFor(() =>
    expect(ipc.openPaths).toHaveBeenCalledExactlyOnceWith([p("/r/readme.md")], "inside", "default")
  );
  fireEvent.click(row("readme.md"));
  expect(row("readme.md")).toHaveAttribute("aria-selected", "true");
  ipc.openPaths.mockResolvedValue([
    { path: p("/r/z.txt"), action: "failed", location: null, error: wireError("NotFound", "gone") },
  ]);
  fireEvent.doubleClick(row("z.txt"));
  // Said in the editor area (OpenError.tsx), not among the tree's own notes.
  await waitFor(() =>
    expect(useOpenError.getState().lines).toEqual([
      expect.stringMatching(/^z\.txt was not opened: .*gone/),
    ])
  );
  expect(screen.queryByRole("status")).toBeNull();
});

test("a_single_click_on_a_file_only_marks_it_while_the_editor_setting_is_off", async () => {
  await mount();
  fireEvent.click(row("readme.md"), { detail: 1 });
  expect(row("readme.md")).toHaveAttribute("aria-selected", "true");
  await act(async () => {});
  expect(ipc.openPaths).not.toHaveBeenCalled();
});

test("with_the_editor_setting_on_a_single_click_opens_a_file_and_a_double_click_opens_it_once", async () => {
  useViewSettings.setState({ singleClickEditor: true });
  await mount();
  const readme = row("readme.md");
  fireEvent.click(readme, { detail: 1 });
  fireEvent.click(readme, { detail: 2 });
  fireEvent.doubleClick(readme);
  await waitFor(() =>
    expect(ipc.openPaths).toHaveBeenCalledExactlyOnceWith([p("/r/readme.md")], "inside", "default")
  );
});

test("the_settings_of_the_other_areas_do_not_open_a_file_on_a_single_click", async () => {
  useViewSettings.setState({
    singleClickLeft: true,
    singleClickRight: true,
    singleClickCentre: true,
    singleClickEditor: false,
  });
  await mount();
  fireEvent.click(row("readme.md"), { detail: 1 });
  await act(async () => {});
  expect(ipc.openPaths).not.toHaveBeenCalled();
});

test("a_folder_row_expands_and_collapses_on_a_single_click_with_the_setting_on_or_off", async () => {
  for (const singleClickEditor of [false, true]) {
    useViewSettings.setState({ singleClickEditor });
    const { unmount } = await mount();
    fireEvent.click(row("docs"), { detail: 1 });
    await waitFor(() => expect(names()).toContain("a.txt"));
    fireEvent.click(row("docs"), { detail: 1 });
    await waitFor(() => expect(names()).not.toContain("a.txt"));
    unmount();
  }
});

test("a_name_that_is_not_utf8_is_listed_and_opened_by_its_real_path", async () => {
  const bytes: WirePath = { k: "Bytes", v: btoa("/r/caf\xe9") };
  disk["/r"] = [entry("caf�", { kind: "dir", target_is_dir: true, path: bytes })];
  ipc.listDir.mockImplementation((path: WirePath) =>
    Promise.resolve(path.k === "Bytes" ? [file("/r/caf", "inside.txt")] : disk["/r"]!)
  );
  await mount();
  fireEvent.click(row("caf"));
  await waitFor(() => expect(names()).toContain("inside.txt"));
  expect(ipc.listDir).toHaveBeenLastCalledWith(bytes, false);
  expect(ipc.watchDir).toHaveBeenLastCalledWith(`tree:t:Bytes:${bytes.v}`, bytes);
});

test("the_root_being_gone_offers_the_nearest_folder_above_it", async () => {
  const onRootGone = vi.fn();
  delete disk["/r"];
  disk["/"] = [];
  ipc.listDir.mockImplementation((path: WirePath) =>
    path.v === "/" ? Promise.resolve([]) : Promise.reject(wireError("NotFound"))
  );
  render(<FolderTree root={ROOT} hidden={false} treeId="t" onRootGone={onRootGone} />);
  await waitFor(() => expect(onRootGone).toHaveBeenCalledExactlyOnceWith(p("/")));
  expect(screen.getByText("NotFound: NotFound")).toBeInTheDocument();
});

test("a_new_root_starts_a_new_tree_and_ends_the_old_watch", async () => {
  disk["/q"] = [file("/q", "q.txt")];
  const view = await mount();
  view.rerender(<FolderTree root={p("/q")} hidden={false} treeId="t" />);
  await waitFor(() => expect(names()).toEqual(["q.txt"]));
  expect(ipc.unwatchDir).toHaveBeenCalledWith("tree:t:Utf8:/r");
  expect(ipc.watchDir).toHaveBeenLastCalledWith("tree:t:Utf8:/q", p("/q"));
});

// ---- the keyboard, WAI-ARIA tree view ----

test("the_tree_is_an_aria_tree_with_levels_and_sibling_counts", async () => {
  await mount();
  fireEvent.click(row("docs"));
  await waitFor(() => expect(names()).toContain("a.txt"));
  const tree = screen.getByRole("tree");
  expect(tree).toHaveAccessibleName("Folders of r");
  const a = row("a.txt");
  expect(a).toHaveAttribute("aria-level", "2");
  expect(a).toHaveAttribute("aria-posinset", "2");
  expect(a).toHaveAttribute("aria-setsize", "2");
  expect(row("docs")).toHaveAttribute("aria-level", "1");
  expect(row("docs")).toHaveAttribute("aria-setsize", "4");
  expect(row("z.txt")).not.toHaveAttribute("aria-expanded");
});

test("tree_keyboard_navigation_in_the_page", async () => {
  await mount();
  const tree = screen.getByRole("tree");
  tree.focus();
  const key = (k: string) => fireEvent.keyDown(tree, { key: k });
  const current = () =>
    document.getElementById(tree.getAttribute("aria-activedescendant") ?? "")?.dataset.name;

  key("ArrowDown");
  expect(current()).toBe("docs");
  key("ArrowRight"); // opens
  await waitFor(() => expect(names()).toContain("a.txt"));
  expect(current()).toBe("docs");
  key("ArrowRight"); // enters
  expect(current()).toBe("deep");
  key("ArrowDown");
  expect(current()).toBe("a.txt");
  key("ArrowLeft"); // to the parent
  expect(current()).toBe("docs");
  key("ArrowLeft"); // closes
  await waitFor(() => expect(names()).not.toContain("a.txt"));
  key("End");
  expect(current()).toBe("z.txt");
  key("Home");
  expect(current()).toBe("docs");
  // Type-ahead: "r" goes to readme.md, which Enter opens.
  fireEvent.keyDown(tree, { key: "r" });
  expect(current()).toBe("readme.md");
  key("Enter");
  await waitFor(() =>
    expect(ipc.openPaths).toHaveBeenCalledWith([p("/r/readme.md")], "inside", "default")
  );
  // Enter on a folder toggles it.
  key("Home");
  key("Enter");
  await waitFor(() => expect(names()).toContain("a.txt"));
});

test("closing_a_folder_that_holds_the_current_row_moves_it_to_the_folder", async () => {
  await mount();
  fireEvent.click(row("docs"));
  await waitFor(() => expect(names()).toContain("a.txt"));
  fireEvent.click(row("a.txt"));
  expect(row("a.txt")).toHaveAttribute("aria-selected", "true");
  fireEvent.click(row("docs"));
  await waitFor(() => expect(names()).not.toContain("a.txt"));
  expect(row("docs")).toHaveAttribute("aria-selected", "true");
});

test("the_current_row_shows_the_keyboard_only_while_the_tree_has_it", async () => {
  await mount();
  const tree = screen.getByRole("tree");
  tree.focus();
  fireEvent.keyDown(tree, { key: "ArrowDown" });
  expect(row("docs")).toHaveClass("kern-cursor");
  fireEvent.blur(tree);
  expect(row("docs")).not.toHaveClass("kern-cursor");
  expect(row("docs")).toHaveClass("kern-selected");
});

test("a_right_click_or_the_menu_key_reports_the_entry_and_the_empty_part", async () => {
  const onContextMenu = vi.fn();
  await mount({ onContextMenu });
  fireEvent.contextMenu(row("src"), { clientX: 10, clientY: 20 });
  expect(onContextMenu).toHaveBeenLastCalledWith(expect.objectContaining({ name: "src" }), 10, 20);
  expect(row("src")).toHaveAttribute("aria-selected", "true");
  fireEvent.contextMenu(screen.getByRole("tree"), { clientX: 1, clientY: 2 });
  expect(onContextMenu).toHaveBeenLastCalledWith(null, 1, 2);
  // The Menu key opens it at the bottom left of the current row (stubLayout gives every box 800 by 600).
  fireEvent.keyDown(screen.getByRole("tree"), { key: "ContextMenu" });
  expect(onContextMenu).toHaveBeenLastCalledWith(expect.objectContaining({ name: "src" }), 0, 600);
});

test("a_note_can_be_dismissed", async () => {
  await mount();
  fireEvent.click(row("src"));
  await waitFor(() => expect(names()).toContain("main.rs"));
  delete disk["/r/src"];
  await emit("kernkraft://dir-changed", { key: "tree:t:Utf8:/r/src" });
  const notes = await screen.findByRole("status");
  // The class carries the fixed square size (shell.css); without it the button takes the toolbar
  // button's 36px height and is squeezed narrow by the note's text.
  const dismiss = within(notes).getByRole("button", { name: "Dismiss" });
  expect(dismiss).toHaveClass("kern-dismiss");
  fireEvent.click(dismiss);
  expect(screen.queryByRole("status")).toBeNull();
});

test("two_trees_on_one_root_in_two_windows_keep_their_own_watches", async () => {
  // No tree id given: the key is made from the window and a random id, so two trees never share one.
  (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "editor-2" } },
  };
  try {
    render(
      <>
        <div data-testid="a">
          <FolderTree root={ROOT} hidden={false} />
        </div>
        <div data-testid="b">
          <FolderTree root={ROOT} hidden={false} />
        </div>
      </>
    );
    const a = screen.getByTestId("a");
    const b = screen.getByTestId("b");
    await waitFor(() => expect(within(b).getAllByTestId("tree-row").length).toBeGreaterThan(0));
    await waitFor(() => expect(within(a).getAllByTestId("tree-row").length).toBeGreaterThan(0));
    fireEvent.click(within(a).getByRole("treeitem", { name: /^docs/ }));
    fireEvent.click(within(b).getByRole("treeitem", { name: /^docs/ }));
    await waitFor(() => expect(ipc.watchDir).toHaveBeenCalledTimes(4));
    const keys = ipc.watchDir.mock.calls.map((c) => c[0] as string);
    expect(new Set(keys).size).toBe(4);
    for (const k of keys) expect(k).toMatch(/^tree:editor-2:[0-9a-f-]{36}:Utf8:\/r(\/docs)?$/);
    // Closing the folder in one tree ends that tree's watch and not the other's.
    const docsKeys = keys.filter((k) => k.endsWith("/r/docs"));
    fireEvent.click(within(a).getByRole("treeitem", { name: /^docs/ }));
    await waitFor(() => expect(ipc.unwatchDir).toHaveBeenCalledTimes(1));
    expect(docsKeys).toContain(ipc.unwatchDir.mock.calls[0]![0]);
    expect(ipc.unwatchDir.mock.calls.map((c) => c[0])).not.toContain(
      docsKeys.find((k) => k !== ipc.unwatchDir.mock.calls[0]![0])
    );
    // A change reported for the other tree's key lists that tree's folder only.
    const calls = ipc.listDir.mock.calls.length;
    await emit("kernkraft://dir-changed", {
      key: docsKeys.find((k) => k !== ipc.unwatchDir.mock.calls[0]![0])!,
    });
    await waitFor(() => expect(ipc.listDir.mock.calls.length).toBe(calls + 1));
  } finally {
    delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
  }
});

test("arrow_right_on_an_open_folder_with_nothing_in_it_stays_put", async () => {
  disk["/r/src"] = [];
  await mount();
  fireEvent.click(row("src"));
  await waitFor(() => expect(screen.getByText("Empty folder")).toBeInTheDocument());
  const tree = screen.getByRole("tree");
  const current = () =>
    document.getElementById(tree.getAttribute("aria-activedescendant") ?? "")?.dataset.name;
  expect(current()).toBe("src");
  fireEvent.keyDown(tree, { key: "ArrowRight" });
  expect(current()).toBe("src");
});

/** Mounts the tree with a handle to it. */
async function mountWithHandle() {
  const handle: { current: FolderTreeHandle | null } = { current: null };
  await mount({ handle });
  return handle;
}

test("expand_all_opens_every_folder_and_collapse_all_closes_them", async () => {
  const h = await mountWithHandle();
  act(() => h.current!.expandAll());
  await waitFor(() =>
    expect(names()).toEqual([
      "docs",
      "deep",
      "d.txt",
      "a.txt",
      "src",
      "main.rs",
      "readme.md",
      "z.txt",
    ])
  );
  act(() => h.current!.collapseAll());
  await waitFor(() => expect(names()).toEqual(["docs", "src", "readme.md", "z.txt"]));
  // Every folder Expand all opened had a watch, and each one ended.
  for (const f of ["/r/docs", "/r/docs/deep", "/r/src"]) {
    expect(ipc.unwatchDir).toHaveBeenCalledWith(`tree:t:Utf8:${f}`);
  }
});

test("expand_all_is_over_once_its_folders_have_listed", async () => {
  const h = await mountWithHandle();
  act(() => h.current!.expandAll());
  await waitFor(() => expect(names()).toContain("d.txt"));
  // A folder that appears later is not opened by itself.
  disk["/r/new"] = [file("/r/new", "n.txt")];
  disk["/r"] = [...disk["/r"]!, folder("/r", "new")];
  await emit("kernkraft://dir-changed", { key: "tree:t:Utf8:/r" });
  await waitFor(() => expect(names()).toContain("new"));
  expect(names()).not.toContain("n.txt");
});

test("expand_all_leaves_links_closed", async () => {
  disk["/r"] = [...disk["/r"]!, link("/r", "elsewhere")];
  disk["/r/elsewhere"] = [file("/r/elsewhere", "x.txt")];
  const h = await mountWithHandle();
  act(() => h.current!.expandAll());
  await waitFor(() => expect(names()).toContain("main.rs"));
  expect(names()).toContain("elsewhere");
  expect(names()).not.toContain("x.txt");
  expect(ipc.listDir).not.toHaveBeenCalledWith(p("/r/elsewhere"), false);
});

/** A root holding `count` empty folders, f0000 onwards, mounted with a handle. */
async function manyFolders(count: number) {
  const many = Array.from({ length: count }, (_, i) =>
    folder("/r", `f${String(i).padStart(4, "0")}`)
  );
  disk = { "/r": many };
  for (const f of many) disk[`/r/${f.name}`] = [];
  return mountWithHandle();
}
/** The folders below the root that were listed, each time one was. */
const openedBelowRoot = () =>
  ipc.listDir.mock.calls.filter(([q]) => (q as WirePath).v !== "/r").length;

test("expand_all_draws_the_tree_once_a_frame_and_not_once_an_answer", async () => {
  const many = Array.from({ length: 120 }, (_, i) =>
    folder("/r", `f${String(i).padStart(4, "0")}`)
  );
  disk = { "/r": many };
  for (const f of many) disk[`/r/${f.name}`] = [file(`/r/${f.name}`, "x.txt")];
  let draws = 0;
  const handle: { current: FolderTreeHandle | null } = { current: null };
  render(
    <Profiler id="tree" onRender={() => (draws += 1)}>
      <FolderTree root={ROOT} hidden={false} treeId="t" handle={handle} />
    </Profiler>
  );
  await waitFor(() => expect(names()).toContain("f0000"));
  // From here each listing and watch waits until the test lets it answer, one at a time.
  const waiting: (() => void)[] = [];
  const held = <T,>(value: T) => new Promise<T>((r) => waiting.push(() => r(value)));
  ipc.listDir.mockImplementation((path: WirePath) => held([...(disk[path.v] ?? [])].reverse()));
  ipc.watchDir.mockImplementation(() => held(undefined));
  draws = 0;
  act(() => handle.current!.expandAll());
  let answered = 0;
  while (answered < 240) {
    await waitFor(() => expect(waiting.length).toBeGreaterThan(0));
    await act(async () => waiting.shift()!());
    answered += 1;
  }
  await waitFor(() => expect(screen.getAllByText("x.txt").length).toBeGreaterThan(0));
  expect(waiting).toHaveLength(0);
  // Drawn one answer at a time, that would be 240 drawings or more.
  expect(draws).toBeLessThan(60);
});

test("expand_all_stops_at_its_limit_and_says_so", async () => {
  // One more folder than the limit, each in the root.
  const h = await manyFolders(EXPAND_ALL_MAX + 1);
  act(() => h.current!.expandAll());
  await screen.findByText(new RegExp(`Expand all stopped with ${EXPAND_ALL_MAX} folders open`));
  expect(openedBelowRoot()).toBe(EXPAND_ALL_MAX);
});

test("expand_all_again_opens_nothing_once_its_limit_is_open_and_says_so", async () => {
  const h = await manyFolders(EXPAND_ALL_MAX * 2 + 10);
  act(() => h.current!.expandAll());
  await screen.findByText(/Expand all stopped with/);
  act(() => h.current!.expandAll());
  await screen.findByText(
    new RegExp(`${EXPAND_ALL_MAX} folders are open already, which is as many as Expand all opens`)
  );
  expect(openedBelowRoot()).toBe(EXPAND_ALL_MAX);
});

test("folders_opened_by_hand_count_toward_the_limit_of_expand_all", async () => {
  const h = await manyFolders(EXPAND_ALL_MAX + 20);
  for (const name of ["f0000", "f0001", "f0002"]) fireEvent.click(row(name));
  await waitFor(() => expect(openedBelowRoot()).toBe(3));
  act(() => h.current!.expandAll());
  await screen.findByText(/Expand all stopped with/);
  expect(openedBelowRoot()).toBe(EXPAND_ALL_MAX);
});

test("collapse_all_then_expand_all_opens_up_to_the_limit_again", async () => {
  const h = await manyFolders(EXPAND_ALL_MAX + 5);
  act(() => h.current!.expandAll());
  await screen.findByText(/Expand all stopped with/);
  act(() => h.current!.collapseAll());
  await waitFor(() => expect(ipc.unwatchDir).toHaveBeenCalledTimes(EXPAND_ALL_MAX));
  ipc.listDir.mockClear();
  act(() => h.current!.expandAll());
  await waitFor(() => expect(openedBelowRoot()).toBe(EXPAND_ALL_MAX));
});

test("reveal_opens_the_folders_down_to_a_path_and_makes_it_the_current_row", async () => {
  const h = await mountWithHandle();
  let shown = false;
  act(() => {
    shown = h.current!.reveal(p("/r/docs/deep"));
  });
  expect(shown).toBe(true);
  await waitFor(() => expect(names()).toContain("deep"));
  // The folders above it opened; the folder itself did not.
  expect(names()).not.toContain("d.txt");
  await waitFor(() => expect(row("deep")).toHaveAttribute("data-active", "true"));
  expect(screen.getByRole("tree")).toHaveFocus();
  // A path outside the root is refused.
  act(() => {
    shown = h.current!.reveal(p("/elsewhere/x"));
  });
  expect(shown).toBe(false);
});

test("a_tree_row_the_clipboard_holds_as_a_cut_is_marked_until_the_cut_is_gone", async () => {
  await mount();
  act(() => setCut([p("/r/readme.md")]));
  expect(rows().map((r) => r.classList.contains("kern-cut"))).toEqual([false, false, true, false]);
  act(() => clearCut());
  expect(rows().some((r) => r.classList.contains("kern-cut"))).toBe(false);
});

const dimmed = () =>
  rows()
    .filter((r) => r.classList.contains("kern-cut"))
    .map((r) => r.dataset.name);

test("everything_inside_a_cut_folder_is_marked_with_it_as_it_opens", async () => {
  await mount();
  act(() => setCut([p("/r/docs")]));
  expect(dimmed()).toEqual(["docs"]);
  fireEvent.click(row("docs"));
  await waitFor(() => expect(names()).toContain("a.txt"));
  // Folders opened after the cut are marked too, down to any depth.
  fireEvent.click(row("deep"));
  await waitFor(() => expect(names()).toContain("d.txt"));
  expect(names()).toEqual(["docs", "deep", "d.txt", "a.txt", "src", "readme.md", "z.txt"]);
  expect(dimmed()).toEqual(["docs", "deep", "d.txt", "a.txt"]);
  act(() => clearCut());
  expect(dimmed()).toEqual([]);
});

test("a_cut_folder_marks_its_contents_and_not_the_rows_after_them", async () => {
  await mount();
  fireEvent.click(row("docs"));
  await waitFor(() => expect(names()).toContain("a.txt"));
  fireEvent.click(row("src"));
  await waitFor(() => expect(names()).toContain("main.rs"));
  act(() => setCut([p("/r/src"), p("/r/docs/deep")]));
  expect(dimmed()).toEqual(["deep", "src", "main.rs"]);
});

test("a_tree_whose_root_is_inside_a_cut_folder_is_marked_throughout", async () => {
  await mount({ root: p("/r/docs") });
  act(() => setCut([p("/r")]));
  expect(dimmed()).toEqual(["deep", "a.txt"]);
  // A folder whose name only starts with the root's is not above it.
  act(() => setCut([p("/r/do")]));
  expect(dimmed()).toEqual([]);
});

test("the_same_note_raised_again_is_listed_once_and_flashes", async () => {
  ipc.unwatchDir.mockRejectedValue(wireError("Io", "inotify busy"));
  await mount();
  const toggle = async () => {
    fireEvent.click(row("docs"));
    await waitFor(() => expect(row("docs")).toHaveAttribute("aria-expanded", "true"));
    fireEvent.click(row("docs"));
    await waitFor(() => expect(row("docs")).toHaveAttribute("aria-expanded", "false"));
  };
  await toggle();
  const note = await screen.findByText(/did not end: Io: inotify busy/);
  expect(note.closest("li")!.querySelector(".kern-repeat-flash")).toBeNull();
  await toggle();
  await waitFor(() =>
    expect(
      screen
        .getByText(/did not end: Io: inotify busy/)
        .closest("li")!
        .querySelector(".kern-repeat-flash")
    ).not.toBeNull()
  );
  expect(screen.getAllByText(/did not end: Io: inotify busy/)).toHaveLength(1);
});

/** A root and an open folder whose files differ in size and in age. */
function sizedDisk() {
  disk = {
    "/r": [
      folder("/r", "docs"),
      folder("/r", "src"),
      entry("readme.md", { len: 5, modified_ms: 300 }, "/r"),
      entry("z.txt", { len: 50, modified_ms: 100 }, "/r"),
      entry("a.bin", { len: 20, modified_ms: 200 }, "/r"),
    ],
    "/r/docs": [
      entry("a.txt", { len: 1, modified_ms: 20 }, "/r/docs"),
      entry("b.txt", { len: 9, modified_ms: 10 }, "/r/docs"),
    ],
  };
}

test("the_tree_lists_in_the_order_chosen_and_keeps_folders_first", async () => {
  sizedDisk();
  useTreeSort.getState().chooseBy("size");
  await mount();
  expect(names()).toEqual(["docs", "src", "z.txt", "a.bin", "readme.md"]);
});

test("a_new_sort_orders_every_open_folder_again_and_leaves_them_open_and_watched", async () => {
  sizedDisk();
  await mount();
  fireEvent.click(row("docs"));
  await waitFor(() => expect(names()).toContain("b.txt"));
  expect(names()).toEqual(["docs", "a.txt", "b.txt", "src", "a.bin", "readme.md", "z.txt"]);
  const watches = ipc.watchDir.mock.calls.length;

  act(() => useTreeSort.getState().chooseBy("size"));
  await waitFor(() =>
    expect(names()).toEqual(["docs", "b.txt", "a.txt", "src", "z.txt", "a.bin", "readme.md"])
  );
  expect(row("docs")).toHaveAttribute("aria-expanded", "true");
  expect(ipc.watchDir).toHaveBeenCalledTimes(watches);

  act(() => useTreeSort.getState().chooseBy("modified"));
  await waitFor(() =>
    expect(names()).toEqual(["docs", "a.txt", "b.txt", "src", "readme.md", "a.bin", "z.txt"])
  );
});

test("the_direction_flips_files_and_folders_each_within_their_group", async () => {
  sizedDisk();
  await mount();
  act(() => useTreeSort.getState().chooseDir("desc"));
  await waitFor(() => expect(names()).toEqual(["src", "docs", "z.txt", "readme.md", "a.bin"]));
});

test("the_tree_says_whether_any_folder_is_open_as_that_changes", async () => {
  const seen: boolean[] = [];
  const last = () => seen[seen.length - 1];
  await mount({ onOpenChange: (open) => seen.push(open) });
  expect(last()).toBe(false);
  fireEvent.click(row("docs"));
  await waitFor(() => expect(last()).toBe(true));
  fireEvent.click(row("src"));
  await waitFor(() => expect(names()).toContain("main.rs"));
  // One folder still open: still open.
  fireEvent.click(row("docs"));
  await waitFor(() => expect(names()).not.toContain("a.txt"));
  expect(last()).toBe(true);
  fireEvent.click(row("src"));
  await waitFor(() => expect(last()).toBe(false));
});

test("the_row_under_the_pointer_is_held_until_the_pointer_leaves_it_or_the_row_goes", async () => {
  await mount();
  const held = () => useTreeHover.getState().entry?.name ?? null;
  fireEvent.pointerEnter(row("docs"));
  expect(held()).toBe("docs");
  fireEvent.pointerLeave(row("docs"));
  expect(held()).toBeNull();

  // A row that closes under a pointer that never moved is let go.
  fireEvent.click(row("docs"));
  await waitFor(() => expect(names()).toContain("a.txt"));
  fireEvent.pointerEnter(screen.getByRole("treeitem", { name: /^a\.txt/ }));
  expect(held()).toBe("a.txt");
  fireEvent.click(row("docs"));
  await waitFor(() => expect(names()).not.toContain("a.txt"));
  await waitFor(() => expect(held()).toBeNull());

  // Leaving the tree altogether lets go as well.
  fireEvent.pointerEnter(row("src"));
  expect(held()).toBe("src");
  fireEvent.pointerLeave(screen.getByTestId("folder-tree"));
  expect(held()).toBeNull();
});

test("a_tree_that_goes_lets_go_of_the_row_it_held", async () => {
  const view = await mount();
  fireEvent.pointerEnter(row("docs"));
  expect(useTreeHover.getState().entry).not.toBeNull();
  view.unmount();
  expect(useTreeHover.getState().entry).toBeNull();
});
