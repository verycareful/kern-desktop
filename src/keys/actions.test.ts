// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { pathKey, type WirePath } from "../ipc";
import { usePanelsStore } from "../store/panels";
import { useLayout } from "../store/layout";
import { useTreeMenu } from "../files/tree-menu-store";
import { dir, entry } from "../files/test-entries";
import { useTabs } from "../store/tabs";
import { useVolumes } from "../shell/volumes-store";
import { useOps } from "../ops/useOps";
import { VOLUME_MENU } from "../shell/volume-menu";
import { entryMenu, everyEntryAction } from "../shell/entry-menu";
import { everyTreeAction, treeSortMenu } from "../files/tree-menu";
import { everyHitAction } from "../files/hit-menu";
import { DEFAULT_TREE_SORT, useTreeSort } from "../files/tree-sort";
import { usePinnedRecent } from "../shell/pinned-recent-store";
import { useProperties } from "../files/properties-store";
import { registerFolder, type FolderController } from "../files/folder-controller";
import { known } from "../shell/test-volumes";
import {
  actions,
  currentContext,
  findDuplicateBindings,
  getAction,
  isEnabled,
  menuSections,
  runAction,
} from "./actions";

const p = (v: string): WirePath => ({ k: "Utf8", v });

beforeEach(() => {
  useTabs.setState({ tabs: [], activeId: null });
  usePanelsStore.setState({ leftSlid: false, rightSlid: false });
});

test("tab_close_runs_on_the_target_tab_not_the_active_one", () => {
  useTabs.getState().openFolder(p("/a"), false);
  useTabs.getState().openFolder(p("/b"), true);
  const [a, b] = useTabs.getState().tabs.map((t) => t.id) as [string, string];
  expect(useTabs.getState().activeId).toBe(b);
  expect(runAction(getAction("tab.close"), currentContext(a))).toBe(true);
  expect(useTabs.getState().tabs.map((t) => t.id)).toEqual([b]);
  expect(useTabs.getState().activeId).toBe(b);
  // No target given: the active tab.
  runAction(getAction("tab.close"), currentContext());
  expect(useTabs.getState().tabs).toHaveLength(0);
});

test("every_action_has_an_area", () => {
  for (const a of actions) expect(a.area, a.id).toMatch(/\S/);
});

test("applicability_follows_the_target_tab", () => {
  useTabs.getState().openFolder(p("/a"), false);
  useTabs.getState().openDoc(p("/a/n.md"));
  const [folder, doc] = useTabs.getState().tabs.map((t) => t.id) as [string, string];
  useTabs.getState().activate(folder);
  // Active is a folder tab, but the menu was opened on the document tab.
  expect(isEnabled(getAction("panel.left.toggle"), currentContext())).toBe(false);
  expect(isEnabled(getAction("panel.left.toggle"), currentContext(doc))).toBe(true);
});

test("folder_actions_apply_to_folder_tabs_only", () => {
  const folderActions = actions.filter((a) => a.id.startsWith("folder."));
  expect(folderActions.length).toBeGreaterThan(10);
  for (const a of folderActions) expect(a.when, a.id).toBe("folder");
  useTabs.getState().openDoc(p("/a/n.md"));
  for (const a of folderActions) expect(isEnabled(a, currentContext()), a.id).toBe(false);
});

test("the_folder_shortcuts_of_design_4_5_are_bound", () => {
  const keyOf = (id: string) => getAction(id).keys;
  expect(keyOf("folder.location")).toContain("Ctrl+L");
  expect(keyOf("folder.hidden.toggle")).toContain("Ctrl+H");
  expect(keyOf("folder.refresh")).toContain("F5");
  expect(keyOf("folder.open")).toContain("Enter");
  expect(keyOf("folder.select.all")).toContain("Ctrl+A");
  expect(keyOf("folder.terminal")).toContain("F4");
  expect(keyOf("folder.copyPath")).toContain("Ctrl+Shift+C");
  expect(keyOf("folder.search")).toContain("Ctrl+F");
});

test("folder_actions_without_a_mounted_folder_view_are_disabled", () => {
  useTabs.getState().openFolder(p("/a"), false);
  expect(isEnabled(getAction("folder.refresh"), currentContext())).toBe(false);
  expect(isEnabled(getAction("folder.select.all"), currentContext())).toBe(false);
  // Settings-backed and sort actions need no controller.
  expect(isEnabled(getAction("folder.hidden.toggle"), currentContext())).toBe(true);
  expect(isEnabled(getAction("folder.sort.size"), currentContext())).toBe(true);
});

test("trash_actions_apply_to_the_trash_tab_only", () => {
  const trash = actions.filter((a) => a.id.startsWith("trash."));
  expect(trash.length).toBeGreaterThan(5);
  for (const a of trash) expect(a.when, a.id).toBe("trash");
  useTabs.getState().openFolder(p("/a"), false);
  for (const a of trash) expect(isEnabled(a, currentContext()), a.id).toBe(false);
  // The Trash tab has no folder actions.
  useTabs.getState().openTrash();
  for (const a of actions.filter((x) => x.id.startsWith("folder."))) {
    expect(isEnabled(a, currentContext()), a.id).toBe(false);
  }
});

test("the_trash_keys_do_not_collide_with_each_other_or_the_any_actions", () => {
  expect(findDuplicateBindings()).toEqual([]);
});

test("volume_actions_are_aimed_at_the_current_volume_and_grey_out_without_one", () => {
  useVolumes.getState().reset();
  const unmount = getAction("volume.unmount");
  const mount = getAction("volume.mount");
  const eject = getAction("volume.eject");
  for (const a of [unmount, mount, eject]) expect(isEnabled(a, currentContext()), a.id).toBe(false);
  const m = (removable: boolean) => ({
    mount_point: p("/mnt/x"),
    identity: known("X"),
    device: "/dev/sdb1",
    fs_type: "ext4",
    label: "X",
    removable,
    read_only: false,
  });
  useVolumes.setState({ mounted: [m(false)], unmounted: [] });
  useVolumes.getState().setCurrent(useVolumes.getState().volumes()[0]!.key);
  expect(isEnabled(unmount, currentContext())).toBe(true);
  // Eject is for removable drives; a fixed disk is only unmounted.
  expect(isEnabled(eject, currentContext())).toBe(false);
  expect(isEnabled(mount, currentContext())).toBe(false);
  useVolumes.setState({ mounted: [m(true)] });
  expect(isEnabled(eject, currentContext())).toBe(true);
  // Busy volumes take no second action.
  useVolumes.setState({ busy: { [useVolumes.getState().current!]: "Ejecting…" } });
  expect(isEnabled(eject, currentContext())).toBe(false);
  // A volume with no identity takes none of the three.
  useVolumes.setState({
    mounted: [{ ...m(true), identity: { state: "unknown", reason: "no diskseq" } }],
    busy: {},
  });
  useVolumes.getState().setCurrent(useVolumes.getState().volumes()[0]!.key);
  expect(isEnabled(unmount, currentContext())).toBe(false);
  expect(isEnabled(eject, currentContext())).toBe(false);
  useVolumes.getState().reset();
});

test("refresh_volumes_is_greyed_while_no_strip_follows_the_volumes", async () => {
  const refresh = getAction("volumes.refresh");
  useVolumes.getState().reset();
  expect(isEnabled(refresh, currentContext())).toBe(false);
  useVolumes.setState({ followers: 1 });
  expect(isEnabled(refresh, currentContext())).toBe(true);
  useVolumes.getState().reset();
});

test("every_action_is_in_a_menu_or_on_a_button_with_a_key", () => {
  // The main menu of the tab kind the action applies to, or the volume's or entry's own menu.
  // An action kept out of the main menu is a button of the top bar, and has a key besides, but
  // About Kern, which the logo and Settings open.
  useTabs.getState().openFolder(p("/a"), false);
  useTabs.getState().openDoc(p("/a/n.md"));
  useTabs.getState().openDoc(p("/a/b.pdf"), "pdf");
  useTabs.getState().openDoc(p("/a/c.pptx"), "slides");
  useTabs.getState().openDoc(p("/a/d.epub"), "epub");
  useTabs.getState().openTrash();
  useTabs.getState().openDocuments();
  const tabs = useTabs.getState().tabs;
  // A document action for one kind of document is in the menu of that kind (n.md is Markdown).
  const pdfTab = tabs.find((t) => t.kind === "doc" && t.format === "pdf") ?? null;
  const slidesTab = tabs.find((t) => t.kind === "doc" && t.format === "slides") ?? null;
  const bookTab = tabs.find((t) => t.kind === "doc" && t.format === "epub") ?? null;
  const tabOf = (kind: string) => tabs.find((t) => t.kind === kind) ?? null;
  const missing: string[] = [];
  for (const a of actions) {
    const inMenu =
      a.when === "volume"
        ? VOLUME_MENU.some((s) => s.actions.includes(a))
        : a.when === "entry"
          ? everyEntryAction().includes(a)
          : a.when === "tree"
            ? everyTreeAction().includes(a)
            : a.when === "hit"
              ? everyHitAction().includes(a)
              : menuSections(
                  a.when === "any"
                    ? null
                    : a.docKind === "pdf"
                      ? pdfTab
                      : a.docKind === "slides"
                        ? slidesTab
                        : a.docKind === "epub"
                          ? bookTab
                          : tabOf(a.when)
                ).some((s) => s.actions.includes(a));
    const button = a.menu === false && (a.keys.length > 0 || a.id === "place.about");
    if (!inMenu && !button) missing.push(a.id);
  }
  expect(missing).toEqual([]);
});

test("the_file_operation_shortcuts_are_bound", () => {
  const keys = (id: string) => getAction(id).keys;
  expect(keys("folder.copy")).toEqual(["Ctrl+C"]);
  expect(keys("folder.cut")).toEqual(["Ctrl+X"]);
  expect(keys("folder.paste")).toEqual(["Ctrl+V"]);
  expect(keys("folder.rename")).toEqual(["F2"]);
  expect(keys("folder.trash")).toEqual(["Delete"]);
  expect(keys("folder.delete")).toEqual(["Shift+Delete"]);
  expect(keys("folder.new.folder")).toEqual(["Ctrl+Shift+N"]);
  expect(keys("folder.undo")).toEqual(["Ctrl+Z"]);
  expect(keys("folder.redo")).toEqual(["Ctrl+Y", "Ctrl+Shift+Z"]);
});

test("the_file_operations_are_folder_tab_actions_in_the_edit_and_create_groups", () => {
  const ids = [
    "undo",
    "redo",
    "cut",
    "copy",
    "paste",
    "rename",
    "trash",
    "delete",
    "new.folder",
    "new.file",
  ].map((s) => `folder.${s}`);
  for (const id of ids) expect(getAction(id).when, id).toBe("folder");
  expect(ids.slice(0, 8).map((id) => getAction(id).area)).toEqual(Array(8).fill("Edit"));
  expect(ids.slice(8).map((id) => getAction(id).area)).toEqual(["Create", "Create"]);
});

test("the_undo_and_redo_labels_come_from_the_undo_state", () => {
  useOps.getState().reset();
  expect(getAction("folder.undo").menuLabel?.()).toBe("Undo");
  expect(getAction("folder.redo").menuLabel?.()).toBe("Redo");
  useOps.setState({ undoLabel: "Undo trash of a.txt", redoLabel: "Redo copy of 3 items" });
  expect(getAction("folder.undo").menuLabel?.()).toBe("Undo trash of a.txt");
  expect(getAction("folder.redo").menuLabel?.()).toBe("Redo copy of 3 items");
  useOps.getState().reset();
});

test("undo_and_redo_are_enabled_only_when_there_is_something_to_undo_or_redo", () => {
  useTabs.getState().openFolder(p("/a"), false);
  useOps.getState().reset();
  expect(isEnabled(getAction("folder.undo"), currentContext())).toBe(false);
  expect(isEnabled(getAction("folder.redo"), currentContext())).toBe(false);
  useOps.setState({ undoLabel: "Undo create of x" });
  expect(isEnabled(getAction("folder.undo"), currentContext())).toBe(true);
  expect(isEnabled(getAction("folder.redo"), currentContext())).toBe(false);
  useOps.getState().reset();
});

test("a_document_tab_leaves_undo_to_its_editor", () => {
  useTabs.getState().openDoc(p("/a/n.md"));
  useOps.setState({ undoLabel: "Undo create of x" });
  expect(isEnabled(getAction("folder.undo"), currentContext())).toBe(false);
  useOps.getState().reset();
});

test("ctrl_d_pins_the_selection_else_the_folder_on_show", () => {
  expect(getAction("folder.pin").keys).toContain("Ctrl+D");
  useTabs.getState().openFolder(p("/a"), false);
  const tab = useTabs.getState().tabs[0]!;
  const pinPaths = vi.fn(() => Promise.resolve(true));
  const original = usePinnedRecent.getState().pinPaths;
  usePinnedRecent.setState({ pinPaths });
  let selection: WirePath[] = [];
  let listed = false;
  const off = registerFolder(tab.id, {
    canPin: () => selection.length > 0 || listed,
    pinTargets: () => (selection.length > 0 ? selection : [p("/a")]),
  } as Partial<FolderController> as FolderController);
  try {
    // A folder not listed yet, with nothing selected, has nothing to pin.
    expect(runAction(getAction("folder.pin"), currentContext())).toBe(false);
    listed = true;
    expect(runAction(getAction("folder.pin"), currentContext())).toBe(true);
    expect(pinPaths).toHaveBeenLastCalledWith([p("/a")]);
    selection = [p("/a/x"), p("/a/y")];
    expect(runAction(getAction("folder.pin"), currentContext())).toBe(true);
    expect(pinPaths).toHaveBeenLastCalledWith([p("/a/x"), p("/a/y")]);
  } finally {
    off();
    usePinnedRecent.setState({ pinPaths: original });
  }
});

test("pin_as_editor_pins_the_folder_open_as_editor_would_open", () => {
  useTabs.getState().openFolder(p("/a"), false);
  const tab = useTabs.getState().tabs[0]!;
  const pinPaths = vi.fn(() => Promise.resolve(true));
  const original = usePinnedRecent.getState().pinPaths;
  usePinnedRecent.setState({ pinPaths });
  let listed = false;
  const off = registerFolder(tab.id, {
    canOpenAsEditor: () => listed,
    editorRoot: () => p("/a/project"),
  } as Partial<FolderController> as FolderController);
  try {
    expect(runAction(getAction("folder.pinAsEditor"), currentContext())).toBe(false);
    listed = true;
    expect(runAction(getAction("folder.pinAsEditor"), currentContext())).toBe(true);
    expect(pinPaths).toHaveBeenCalledExactlyOnceWith([p("/a/project")], undefined, true);
  } finally {
    off();
    usePinnedRecent.setState({ pinPaths: original });
  }
});

test("a_pinned_folder_switches_between_editor_and_folder_tab", () => {
  const ctx = currentContext();
  const action = getAction("entry.pinEditor");
  const setPinEditor = vi.fn(() => Promise.resolve());
  const original = usePinnedRecent.getState().setPinEditor;
  usePinnedRecent.setState({
    setPinEditor,
    pins: [p("/a"), p("/f.txt")],
    editors: [],
    kinds: { [pathKey(p("/a"))]: "folder", [pathKey(p("/f.txt"))]: "file" },
  });
  try {
    // A file, or a folder that is not pinned, has no editor mark to turn on.
    usePinnedRecent.setState({ current: { list: "pinned", path: p("/f.txt") } });
    expect(isEnabled(action, ctx)).toBe(false);
    usePinnedRecent.setState({ current: { list: "recent", path: p("/b") } });
    expect(isEnabled(action, ctx)).toBe(false);
    usePinnedRecent.setState({ current: { list: "pinned", path: p("/a") } });
    expect(action.menuLabel?.()).toBe("Open as editor by default");
    runAction(action, ctx);
    expect(setPinEditor).toHaveBeenLastCalledWith(p("/a"), true);
    usePinnedRecent.setState({ editors: [p("/a")] });
    expect(action.menuLabel?.()).toBe("Open in a folder tab by default");
    runAction(action, ctx);
    expect(setPinEditor).toHaveBeenLastCalledWith(p("/a"), false);
  } finally {
    usePinnedRecent.setState({ setPinEditor: original });
    usePinnedRecent.getState().reset();
  }
});

test("pinning_a_recent_editor_folder_pins_it_as_an_editor", () => {
  const pinPaths = vi.fn(() => Promise.resolve(true));
  const original = usePinnedRecent.getState().pinPaths;
  usePinnedRecent.setState({
    pinPaths,
    pins: [],
    recents: [
      { path: p("/w"), opened_ms: 1, as_editor: true },
      { path: p("/n.txt"), opened_ms: 1 },
    ],
  });
  try {
    usePinnedRecent.setState({ current: { list: "recent", path: p("/w") } });
    runAction(getAction("entry.pin"), currentContext());
    expect(pinPaths).toHaveBeenLastCalledWith([p("/w")], undefined, true);
    usePinnedRecent.setState({ current: { list: "recent", path: p("/n.txt") } });
    runAction(getAction("entry.pin"), currentContext());
    expect(pinPaths).toHaveBeenLastCalledWith([p("/n.txt")], undefined, false);
  } finally {
    usePinnedRecent.setState({ pinPaths: original });
    usePinnedRecent.getState().reset();
  }
});

test("entry_actions_follow_the_entry_the_menu_was_opened_on", () => {
  const ctx = currentContext();
  const enabled = () =>
    entryMenu()
      .flatMap((s) => s.actions)
      .filter((a) => isEnabled(a, ctx))
      .map((a) => a.id);
  const always = [
    "entry.open",
    "entry.openInKern",
    "entry.location",
    "entry.copyPath",
    "entry.properties",
  ];
  usePinnedRecent.setState({ pins: [p("/a"), p("/b")], current: null });
  try {
    expect(enabled()).toEqual([]);
    usePinnedRecent.setState({ current: { list: "pinned", path: p("/a") } });
    expect(enabled()).toEqual([...always, "entry.unpin", "entry.down"]);
    usePinnedRecent.setState({ current: { list: "pinned", path: p("/b") } });
    expect(enabled()).toEqual([...always, "entry.unpin", "entry.up"]);
    // A recent entry that is also pinned can be unpinned there, not moved.
    usePinnedRecent.setState({ current: { list: "recent", path: p("/b") } });
    expect(enabled()).toEqual([...always, "entry.unpin", "entry.forget"]);
    usePinnedRecent.setState({ current: { list: "recent", path: p("/c") } });
    expect(enabled()).toEqual([...always, "entry.pin", "entry.forget"]);
  } finally {
    usePinnedRecent.getState().reset();
  }
});

test("open_as_editor_is_offered_on_an_entry_only_for_a_folder", () => {
  const action = getAction("entry.openAsEditor");
  const ctx = currentContext();
  try {
    usePinnedRecent.setState({
      current: { list: "pinned", path: p("/a") },
      kinds: { [pathKey(p("/a"))]: "file" },
    });
    expect(isEnabled(action, ctx)).toBe(false);
    usePinnedRecent.setState({ kinds: { [pathKey(p("/a"))]: "folder" } });
    expect(isEnabled(action, ctx)).toBe(true);
  } finally {
    usePinnedRecent.getState().reset();
  }
});

test("properties_shows_the_selection_or_else_the_folder", () => {
  expect(getAction("folder.properties").keys).toContain("Alt+Enter");
  useTabs.getState().openFolder(p("/a"), false);
  const tab = useTabs.getState().tabs[0]!;
  let selection: WirePath[] = [];
  const off = registerFolder(tab.id, {
    selectedPaths: () => selection,
  } as Partial<FolderController> as FolderController);
  try {
    runAction(getAction("folder.properties"), currentContext());
    expect(useProperties.getState().paths).toEqual([p("/a")]);
    selection = [p("/a/x"), p("/a/y")];
    runAction(getAction("folder.properties"), currentContext());
    expect(useProperties.getState().paths).toEqual([p("/a/x"), p("/a/y")]);
  } finally {
    off();
    useProperties.getState().close();
  }
});

test("open_as_editor_is_a_folder_action_of_the_open_group_that_asks_the_folder_view", () => {
  const a = getAction("folder.openAsEditor");
  expect([a.label, a.area, a.when, a.keys]).toEqual(["Open as editor", "Open", "folder", []]);
  useTabs.getState().openFolder(p("/a"), false);
  const tab = useTabs.getState().tabs[0]!;
  // No folder view mounted: greyed.
  expect(isEnabled(a, currentContext())).toBe(false);
  const openAsEditor = vi.fn();
  let can = false;
  const off = registerFolder(tab.id, {
    canOpenAsEditor: () => can,
    openAsEditor,
  } as Partial<FolderController> as FolderController);
  try {
    expect(runAction(a, currentContext())).toBe(false);
    can = true;
    expect(runAction(a, currentContext())).toBe(true);
    expect(openAsEditor).toHaveBeenCalledTimes(1);
    // It is in the main menu of a folder tab, and so in the folder view's context menu (by area).
    expect(menuSections(tab).some((s) => s.actions.includes(a))).toBe(true);
  } finally {
    off();
  }
});

test("no_action_switches_the_layout_and_the_left_toggle_needs_a_document_or_the_editor_layout", () => {
  useLayout.getState().reset();
  expect(actions.some((a) => a.id === "layout.editor" || a.id === "layout.fileManager")).toBe(
    false
  );
  // No document is open in the file manager layout: no panel is folded away.
  const toggle = () => isEnabled(getAction("panel.left.toggle"), currentContext());
  expect(toggle()).toBe(false);
  useLayout.getState().setLayout("editor");
  expect(toggle()).toBe(true);
  useLayout.getState().reset();
});

test("the_tree_action_is_aimed_at_the_entry_the_menu_was_opened_on", () => {
  const a = getAction("tree.openAsEditor");
  expect(isEnabled(a, currentContext())).toBe(false);
  useTreeMenu.getState().setCurrent(dir("sub"));
  expect(isEnabled(a, currentContext())).toBe(true);
  useTreeMenu.getState().setCurrent(entry("a.txt"));
  expect(isEnabled(a, currentContext())).toBe(false);
  useTreeMenu.getState().setCurrent(null);
  // It is not part of any tab's main menu.
  expect(menuSections(null).some((s) => s.actions.includes(a))).toBe(false);
});

test("move_to_new_window_is_in_the_menu_of_a_document_tab_and_not_in_a_folder_tabs", () => {
  useTabs.getState().openDoc(p("/a/n.md"));
  const detach = getAction("tab.detach");
  const tabs = useTabs.getState().tabs;
  const folder = tabs.find((t) => t.kind === "folder") ?? null;
  const doc = tabs.find((t) => t.kind === "doc")!;
  // Hidden, not greyed: a folder tab cannot be moved, so the entry is not there to be greyed.
  expect(menuSections(doc).some((s) => s.actions.includes(detach))).toBe(true);
  if (folder) expect(menuSections(folder).some((s) => s.actions.includes(detach))).toBe(false);
  expect(menuSections(null).some((s) => s.actions.includes(detach))).toBe(false);
});

test("move_to_new_window_is_offered_for_a_document_tab_of_an_editor_window_too", () => {
  useTabs.getState().openDoc(p("/a/n.md"));
  const detach = getAction("tab.detach");
  const labelled = (label: string | null) => {
    if (label === null) delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    else
      (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label } },
      };
    return isEnabled(detach, currentContext());
  };
  try {
    expect(labelled("main")).toBe(true);
    expect(labelled("editor-3")).toBe(true);
    // A document window is the document: there is nothing to move it out of.
    expect(labelled("doc-1")).toBe(false);
  } finally {
    labelled(null);
  }
});

test("the_actions_with_a_button_of_the_top_bar_are_not_in_the_main_menu", () => {
  useTabs.getState().openFolder(p("/a"), false);
  const shown = menuSections(useTabs.getState().tabs[0]!).flatMap((s) =>
    s.actions.map((a) => a.id)
  );
  for (const id of [
    "nav.back",
    "nav.forward",
    "nav.up",
    "folder.new.folder",
    "folder.search",
    "folder.terminal",
    "folder.hidden.toggle",
    "folder.view.list",
    "folder.view.grid",
    "place.settings",
    "place.about",
    "newTab.folder",
    "newTab.here",
  ]) {
    expect(shown, id).not.toContain(id);
  }
  // Open as editor has no key, so it is in the menu as well as on its button.
  expect(shown).toContain("folder.openAsEditor");
  expect(actions.some((a) => a.id.startsWith("view.size."))).toBe(false);
});

test("the_tree_sort_actions_set_the_field_and_the_order_and_mark_what_is_chosen", () => {
  useTreeSort.setState({ sort: DEFAULT_TREE_SORT });
  const run = (id: string) => runAction(getAction(id), currentContext());
  const checked = (id: string) => getAction(id).checked?.();
  expect(checked("tree.sort.name")).toBe(true);
  expect(checked("tree.sort.size")).toBe(false);
  expect(checked("tree.sort.asc")).toBe(true);
  expect(checked("tree.sort.desc")).toBe(false);

  run("tree.sort.size");
  expect(useTreeSort.getState().sort).toEqual({ by: "size", dir: "desc" });
  expect(checked("tree.sort.size")).toBe(true);
  expect(checked("tree.sort.name")).toBe(false);
  expect(checked("tree.sort.desc")).toBe(true);
  // The order is named in the words of the field now chosen.
  expect(getAction("tree.sort.asc").menuLabel?.()).toBe("Smallest first");
  expect(getAction("tree.sort.desc").menuLabel?.()).toBe("Largest first");

  run("tree.sort.asc");
  expect(useTreeSort.getState().sort).toEqual({ by: "size", dir: "asc" });
  run("tree.sort.modified");
  run("tree.sort.type");
  expect(useTreeSort.getState().sort).toEqual({ by: "type", dir: "asc" });
  useTreeSort.setState({ sort: DEFAULT_TREE_SORT });
});

test("the_tree_sort_menu_lists_the_four_fields_and_the_two_orders_and_is_among_the_tree_actions", () => {
  const sections = treeSortMenu();
  expect(sections.map((s) => s.title)).toEqual(["Sort by", "Order"]);
  expect(sections.map((s) => s.actions.map((a) => a.id))).toEqual([
    ["tree.sort.name", "tree.sort.size", "tree.sort.modified", "tree.sort.type"],
    ["tree.sort.asc", "tree.sort.desc"],
  ]);
  const every = everyTreeAction();
  for (const a of sections.flatMap((s) => s.actions)) {
    expect(every, a.id).toContain(a);
    expect(a.when).toBe("tree");
    expect(isEnabled(a, currentContext()), a.id).toBe(true);
  }
});

test("the_error_actions_are_in_the_view_menu_of_a_document_with_their_keys", () => {
  const found = ["editor.errors.panel", "editor.errors.next", "editor.errors.previous"].map(
    (id) => {
      const a = getAction(id);
      return [a.label, a.area, a.when, a.keys, a.inEditable];
    }
  );
  expect(found).toEqual([
    ["Show errors", "View", "doc", ["Ctrl+Shift+M"], true],
    ["Next error", "View", "doc", ["F8"], true],
    ["Previous error", "View", "doc", ["Shift+F8"], true],
  ]);
});

test("the_error_actions_are_off_without_a_text_editor_and_say_nothing", () => {
  useTabs.getState().openDoc(p("/a/n.rs"));
  const c = currentContext();
  for (const id of ["editor.errors.panel", "editor.errors.next", "editor.errors.previous"]) {
    expect(isEnabled(getAction(id), c), id).toBe(false);
    expect(getAction(id).refusal?.(c) ?? null, id).toBeNull();
  }
});
