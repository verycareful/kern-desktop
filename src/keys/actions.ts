// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import {
  clipText,
  displayPath,
  isEditorWindow,
  isMainWindow,
  parent,
  pathKey,
  pinsGet,
  showInFolder,
  toWireError,
  type WirePath,
} from "../ipc";
import { copyPaths, copyProblem, openTerminalIn } from "../files/use-folder-tools";
import { clearCut } from "../ops/cut-store";
import { errorText } from "../ops/error-text";
import { baseName } from "../ops/labels";
import { showOpenErrors } from "../ops/open-error-store";
import { activeTab, tabTitle, useTabs, type Tab, type TabsState } from "../store/tabs";
import { usePanelsStore } from "../store/panels";
import { folderController, type FolderController, type MoveTo } from "../files/folder-controller";
import { useFolderUi } from "../files/folder-ui";
import { SHAPES } from "../slides/insert-model";
import { SPIN_STEP_DEG } from "../slides/object-model";
import type { TableAction } from "../slides/table-model";
import type { SortBy, SortDir } from "../files/sort";
import { orderWords, useTreeSort, type TreeSortBy } from "../files/tree-sort";
import {
  movePdfPanel,
  setPdfLayout,
  setViewMode,
  toggleHidden,
  togglePdfPanel,
  useViewSettings,
} from "../files/view-settings";
import { trashController, type TrashMove } from "../files/trash-controller";
import { useVolumes } from "../shell/volumes-store";
import { isEditorPin, usePinnedRecent } from "../shell/pinned-recent-store";
import { useProperties } from "../files/properties-store";
import { showSettings } from "../settings/show-settings";
import { documentsController } from "../files/documents-controller";
import { useOps } from "../ops/useOps";
import { docController } from "../editor/doc-controller";
import { errorController, errorsOf, NO_ERRORS, useDocErrors } from "../editor/error-list";
import { isMarkdownTab, markdownViewOf } from "../editor/markdown-view";
import { findInMarkdown, previewFindOpen, stepPreviewFind } from "../editor/preview-find";
import {
  ALLOWED_SIDES,
  PANEL_ORDER as PANEL_IDS,
  PANEL_TITLES,
  toolsForm,
} from "../pdf/panel-placement";
import { pdfController } from "../pdf/pdf-controller";
import { onBookText, onSlideText } from "./file-keys";
import { bookController, type BookController } from "../epub/book-controller";
import { slidesController, type SlidesController } from "../slides/slides-controller";
import type { RichView } from "../slides/rich/rich-view";
import type { TextSession } from "../slides/text-session";
import type { SlideVerb } from "../slides/slide-ops";
import { moveTabToWindow } from "../shell/move-doc";
import { closeTab } from "../shell/useCloseGuard";
import { openAsEditor } from "../shell/layout-switch";
import { isEditorLayout, useLayout } from "../store/layout";
import { treeMenuFolder, useTreeMenu } from "../files/tree-menu-store";
import { useHitMenu } from "../files/hit-menu-store";
import { terminalFolder } from "../files/tree-hover";
import { kernMayOpen } from "../files/kern-opens";
import { openFiles, openFolderTab, openInKern, showFileInFolder } from "../files/open-entries";
import { isFolder } from "../files/file-type";
import { useUserDirs } from "../shell/user-dirs-store";
import { withModifiers } from "./binds";

// The single table of user-visible actions. Shortcuts (useShortcuts), the
// main menu and the tab context menu (ActionMenu) all read it, so keyboard and
// right-click cannot drift apart: the main menu lists every action that
// applies to the active tab, and the tab row's buttons run actions from
// here. An action is added here together with the feature it runs.
//
// Key strings: [Ctrl+][Alt+][Shift+][Meta+]Key, modifiers in that order, Key
// being KeyboardEvent.key with a single character upper-cased ("Ctrl+W",
// "Ctrl+Shift+Tab", "Alt+ArrowLeft", "Ctrl+=", "Ctrl+-"). Two spellings
// differ so the string splits on "+": the plus key is "Plus" and the space
// bar is "Space". eventToKey builds the string from an event. On a layout
// whose letter is not ASCII (Cyrillic, Greek), candidateKeys adds the string
// for the physical key (KeyboardEvent.code KeyW / Digit1), so Ctrl+W still
// works there.

// "volume" actions are aimed at a volume of the places strip, "entry" actions at an entry of
// Pinned or Recent and "tree" actions at an entry of the folder tree, not at a tab: they run from
// that item's own menu and are not part of the main menu. "hit" actions are aimed at a hit of a
// search or of the Library, from that hit's menu.
export type ActionContextKind =
  "folder" | "doc" | "trash" | "documents" | "volume" | "entry" | "tree" | "hit";

/** A kind of document that has actions of its own. */
export type DocKind = "pdf" | "markdown" | "slides" | "epub";

/** The kind of document `tab` shows, when it is one with actions of its own. */
export function docKindOf(tab: Tab | null | undefined): DocKind | undefined {
  if (tab?.kind !== "doc") return undefined;
  if (tab.format === "pdf") return "pdf";
  if (tab.format === "slides") return "slides";
  if (tab.format === "epub") return "epub";
  return isMarkdownTab(tab) ? "markdown" : undefined;
}

export type ActionContext = {
  tabs: TabsState;
  active: Tab | null;
  /** The tab the action is aimed at: the one a menu or button was opened on, else the active tab. */
  target: Tab | null;
  togglePanel(side: "left" | "right"): void;
  /** True when the shortcut had Shift held: movement actions extend the selection. */
  extend: boolean;
};

export type Action = {
  id: string;
  /** The menu label. */
  label: string;
  /** The label a menu shows when it differs from `label` (Undo names what it would undo). */
  menuLabel?(): string;
  /** The menu group heading. */
  area:
    | "Tabs"
    | "File"
    | "Navigation"
    | "Panels"
    | "Open"
    | "Edit"
    | "Create"
    | "Insert"
    | "Selection"
    | "View"
    | "Trash"
    | "Volumes"
    | "Pinned"
    | "Layout";
  keys: string[];
  /** The tab kind the action applies to. */
  when: ActionContextKind | "any";
  /** Other tab kinds it applies to as well (the Library has a view, hidden items and a name filter of its own). */
  alsoWhen?: readonly ActionContextKind[];
  /**
   * For a document action that is for one kind of document only: the action is left out of the
   * menus of other documents, and two actions for different kinds may share a key, since they
   * never apply to the same document (the PDF layouts and the Markdown views share Ctrl+Alt+1 to
   * 3).
   */
  docKind?: DocKind;
  /**
   * False keeps the action out of the main menu: a button of the top bar and its shortcut reach
   * it, so the menu holds what has no button.
   */
  menu?: false;
  /** True when the shortcut also fires while focus is in an editable field. */
  inEditable?: boolean;
  /**
   * "view": the shortcut acts only while the keyboard is in the folder view or the tab row
   * (keys/file-keys.ts). "tree": only while it is in the folder tree, aimed at the tree's current
   * row (the pointer's row for a mouse button). Menus are not limited.
   * "slide": on a slide's text or outside any field. "book": on a book's text or outside any
   * field.
   */
  scope?: "view" | "tree" | "slide" | "book";
  /**
   * True while the action takes its key, pressed on `target`, ahead of an action for any tab
   * that holds the same key (Bold while typing on a slide, over the left panel's Ctrl+B).
   */
  takesKey?(ctx: ActionContext, target: EventTarget | null): boolean;
  /**
   * "tab": the action's mouse binds answer only over a tab of the tab strip, and aim it at that
   * tab, not the one in front (Close tab).
   */
  mouseOn?: "tab";
  /**
   * Present for an action that is one choice among several (a sort field): a menu draws it as a
   * radio item and marks it while this is true.
   */
  checked?(): boolean;
  /** Absent means always enabled where `when` holds. A disabled menu entry is shown greyed. */
  enabled?(ctx: ActionContext): boolean;
  /**
   * Why the action does nothing now, for a key pressed while it is disabled: said in the status
   * bar, so a key that is claimed is not a key that fails silently. Null says nothing (the
   * action has nothing to do, as Save has on a clean document).
   */
  refusal?(ctx: ActionContext): string | null;
  run(ctx: ActionContext): void;
};

export function currentContext(targetId?: string, extend = false): ActionContext {
  const tabs = useTabs.getState();
  const panels = usePanelsStore.getState();
  const active = activeTab(tabs);
  return {
    tabs,
    active,
    target: tabs.tabs.find((t) => t.id === targetId) ?? active,
    extend,
    // In the editor layout the left button is the docked column's.
    togglePanel: (side) =>
      side === "left"
        ? isEditorLayout()
          ? useLayout.getState().toggleLeft()
          : panels.toggleLeft()
        : panels.toggleRight(),
  };
}

/** The keys of a new tab: Ctrl+T for the one Settings names, Ctrl+Shift+T for the other. */
function newTabKeys(kind: "folder" | "current"): string[] {
  return useViewSettings.getState().newTabDefault === kind ? ["Ctrl+T"] : ["Ctrl+Shift+T"];
}

/** Why a new tab waits: the settings that say what it opens are not read yet. */
function settingsNotRead(): string | null {
  const s = useViewSettings.getState();
  if (s.loaded) return null;
  return s.error
    ? `A new tab cannot open: the settings could not be read: ${errorText(s.error)}`
    : "A new tab cannot open yet: the settings are still being read";
}

/** Why no folder tab opens in the editor layout, or null outside it. */
function noFolderTabs(): string | null {
  return isEditorLayout()
    ? "The editor layout has no folder tabs: the folder tree on the left shows the folders"
    : null;
}

/** The folder of a tab: a folder tab's own, a document's folder; Trash and the Library have none. */
export function hereFolder(tab: Tab | null): WirePath | null {
  if (tab?.kind === "folder") return tab.path;
  if (tab?.kind === "doc") return parent(tab.path);
  return null;
}

/** Opens the new tab folder, or Home when Settings names none. */
async function openNewTabFolder(): Promise<void> {
  let folder = useViewSettings.getState().newTabFolder;
  if (!folder) {
    try {
      folder = (await useUserDirs.getState().load()).home;
    } catch (e) {
      useOps
        .getState()
        .notify(
          `A new tab could not open: the Home folder was not found: ${errorText(toWireError(e))}`
        );
      return;
    }
  }
  useTabs.getState().openFolder(folder, true);
}

export const actions: Action[] = [
  // Ctrl+W and Ctrl+Tab are the tab keys of browsers and editors. Both also work inside an editor, where
  // focus sits in an editable field. Shift+Tab reversal is the usual partner of Ctrl+Tab.
  // Every way to close a tab (shortcut, x button, middle click, menus) runs this one action. The middle
  // click is a default bind like the key: the user can move it to another button or take it away.
  // A document that would lose something (unsaved changes, a file deleted on disk) asks first
  // (shell/useCloseGuard.ts).
  {
    id: "tab.close",
    label: "Close tab",
    area: "Tabs",
    keys: ["Ctrl+W", "MiddleClick"],
    mouseOn: "tab",
    when: "any",
    inEditable: true,
    enabled: (c) => c.target !== null,
    run: (c) => {
      if (c.target) closeTab(c.target.id);
    },
  },
  {
    id: "tab.next",
    label: "Next tab",
    area: "Tabs",
    keys: ["Ctrl+Tab"],
    when: "any",
    inEditable: true,
    enabled: (c) => c.tabs.tabs.length > 1,
    run: (c) => c.tabs.next(),
  },
  {
    id: "tab.prev",
    label: "Previous tab",
    area: "Tabs",
    keys: ["Ctrl+Shift+Tab"],
    when: "any",
    inEditable: true,
    enabled: (c) => c.tabs.tabs.length > 1,
    run: (c) => c.tabs.prev(),
  },
  // New tab opens the folder set in Settings (Home when none is), New tab here the folder of the
  // tab in front. Ctrl+T is the new-tab key of browsers and file managers; Settings decides which
  // of the two it opens, and the other is on Ctrl+Shift+T. The top bar has a button for each.
  {
    id: "newTab.folder",
    label: "New tab",
    menu: false,
    area: "Tabs",
    get keys() {
      return newTabKeys("folder");
    },
    when: "any",
    inEditable: true,
    enabled: () => useViewSettings.getState().loaded && !isEditorLayout(),
    refusal: () => settingsNotRead() ?? noFolderTabs(),
    run: () => void openNewTabFolder(),
  },
  {
    id: "newTab.here",
    label: "New tab here",
    menu: false,
    area: "Tabs",
    get keys() {
      return newTabKeys("current");
    },
    when: "any",
    inEditable: true,
    enabled: (c) =>
      useViewSettings.getState().loaded && !isEditorLayout() && hereFolder(c.active) !== null,
    refusal: (c) =>
      settingsNotRead() ??
      noFolderTabs() ??
      `${c.active ? tabTitle(c.active) : "This window"} has no folder to open in a new tab`,
    run: (c) => {
      const folder = hereFolder(c.active);
      if (folder) c.tabs.openFolder(folder, true);
    },
  },
  // A document tab can have a window of its own; its unsaved text goes with it.
  {
    id: "tab.detach",
    label: "Move to new window",
    area: "Tabs",
    keys: [],
    // Only a document tab can move, so the entry is not in the menu of any other tab.
    when: "doc",
    enabled: (c) =>
      c.target?.kind === "doc" &&
      (isMainWindow() || isEditorWindow()) &&
      !docController(c.target.id)?.busy(),
    run: (c) => {
      if (c.target?.kind === "doc") void moveTabToWindow(c.target.id);
    },
  },
  // Alt+Left, Alt+Right, Alt+Up are the back, forward and up keys of the
  // desktop file managers (Dolphin, Nautilus).
  {
    id: "nav.back",
    menu: false,
    label: "Back",
    area: "Navigation",
    keys: ["Alt+ArrowLeft"],
    when: "folder",
    enabled: (c) => c.active?.kind === "folder" && c.active.cursor > 0,
    run: (c) => c.tabs.back(),
  },
  {
    id: "nav.forward",
    menu: false,
    label: "Forward",
    area: "Navigation",
    keys: ["Alt+ArrowRight"],
    when: "folder",
    enabled: (c) => c.active?.kind === "folder" && c.active.cursor < c.active.history.length - 1,
    run: (c) => c.tabs.forward(),
  },
  {
    id: "nav.up",
    menu: false,
    label: "Up one folder",
    area: "Navigation",
    keys: ["Alt+ArrowUp"],
    when: "folder",
    enabled: (c) => c.active?.kind === "folder" && parent(c.active.path) !== null,
    run: (c) => c.tabs.up(),
  },
  // The side panels fold away for a document tab, and in the editor layout for every tab. Each has
  // a button on the tab row (TabBar) and a shortcut, so neither is in the main menu. The left one
  // is the file manager panel beside a document and the folder column of the editor layout.
  // CodeMirror's keymaps bind neither key on Linux (editor/editor-keys.ts KEYS; its test checks),
  // so both work inside the editor too. The main window's layout is a setting, so no action
  // switches it.
  {
    id: "panel.left.toggle",
    label: "Show or hide the left panel",
    menu: false,
    area: "Panels",
    keys: ["Ctrl+B"],
    when: "any",
    inEditable: true,
    enabled: (c) => c.target?.kind === "doc" || isEditorLayout(),
    run: (c) => c.togglePanel("left"),
  },
  {
    id: "panel.right.toggle",
    label: "Show or hide Pinned and Recent",
    menu: false,
    area: "Panels",
    keys: ["Ctrl+Alt+B"],
    when: "any",
    inEditable: true,
    enabled: (c) => c.target?.kind === "doc" || isEditorLayout(),
    run: (c) => c.togglePanel("right"),
  },
  // An editor window's folder, the root of its tree, as a folder tab of the main window. The main
  // window shows its folders in folder tabs already, so this is an editor window's only.
  {
    id: "editor.openInFileManager",
    label: "Open in file manager",
    area: "Open",
    keys: [],
    when: "any",
    enabled: () => isEditorWindow() && useLayout.getState().treeRoot !== null,
    run: () => {
      const root = useLayout.getState().treeRoot;
      if (root) void openFolderTab(root, (text) => useOps.getState().notify(text));
    },
  },
];

// ---- the folder view ----

function controllerOf(c: ActionContext) {
  return c.target?.kind === "folder" ? folderController(c.target.id) : undefined;
}

function move(id: string, label: string, keys: string[], to: MoveTo): Action {
  return {
    id,
    label,
    area: "Selection",
    keys,
    when: "folder",
    enabled: (c) => controllerOf(c)?.canMove(to) ?? false,
    run: (c) => controllerOf(c)?.move(to, c.extend),
  };
}

function sortBy(by: SortBy, label: string): Action {
  return {
    id: `folder.sort.${by}`,
    label,
    area: "View",
    keys: [],
    when: "folder",
    run: (c) => c.target && useFolderUi.getState().chooseSort(c.target.id, by),
  };
}

const folderActions: Action[] = [
  // Enter and Ctrl+double-click open. Ctrl+Enter is the keyboard form of
  // the new-window gesture.
  {
    id: "folder.open",
    label: "Open",
    area: "Open",
    keys: ["Enter"],
    when: "folder",
    enabled: (c) => controllerOf(c)?.canOpen() ?? false,
    run: (c) => controllerOf(c)?.open(false),
  },
  {
    id: "folder.openInKern",
    label: "Open in Kern",
    area: "Open",
    keys: [],
    when: "folder",
    enabled: (c) => controllerOf(c)?.canOpenInKern() ?? false,
    run: (c) => controllerOf(c)?.openInKern(),
  },
  // F4 is Dolphin's key for the terminal.
  {
    id: "folder.terminal",
    menu: false,
    scope: "view",
    label: "Open terminal here",
    area: "Open",
    keys: ["F4"],
    when: "folder",
    enabled: (c) => controllerOf(c)?.canOpenTerminal() ?? false,
    run: (c) => controllerOf(c)?.openTerminalHere(),
  },
  {
    id: "folder.openWith",
    scope: "view",
    label: "Open with…",
    area: "Open",
    keys: [],
    when: "folder",
    enabled: (c) => controllerOf(c)?.canOpenWith() ?? false,
    run: (c) => controllerOf(c)?.openWith(),
  },
  // Alt+Enter: Properties in Dolphin and Nautilus. With nothing selected, the folder's own.
  {
    id: "folder.properties",
    scope: "view",
    label: "Properties",
    area: "Open",
    keys: ["Alt+Enter"],
    when: "folder",
    enabled: (c) => controllerOf(c) !== undefined,
    run: (c) => {
      const picked = controllerOf(c)?.selectedPaths() ?? [];
      if (c.target?.kind !== "folder") return;
      useProperties.getState().show(picked.length > 0 ? picked : [c.target.path]);
    },
  },
  {
    id: "folder.copyPath",
    scope: "view",
    label: "Copy path",
    area: "Edit",
    keys: ["Ctrl+Shift+C"],
    when: "folder",
    enabled: (c) => controllerOf(c) !== undefined,
    run: (c) => controllerOf(c)?.copyPath(),
  },
  // A folder as the root of a new editor window (the editor layout's tree and tabs).
  {
    id: "folder.openAsEditor",
    label: "Open as editor",
    area: "Open",
    keys: [],
    when: "folder",
    enabled: (c) => controllerOf(c)?.canOpenAsEditor() ?? false,
    run: (c) => controllerOf(c)?.openAsEditor(),
  },
  // Pins the folder Open as editor would open, marked to open as an editor window.
  {
    id: "folder.pinAsEditor",
    label: "Pin as editor",
    area: "Pinned",
    keys: [],
    when: "folder",
    enabled: (c) => controllerOf(c)?.canOpenAsEditor() ?? false,
    run: (c) => {
      const root = controllerOf(c)?.editorRoot();
      if (root) void usePinnedRecent.getState().pinPaths([root], undefined, true);
    },
  },
  {
    id: "folder.openNewWindow",
    label: "Open in new window",
    area: "Open",
    keys: ["Ctrl+Enter"],
    when: "folder",
    enabled: (c) => controllerOf(c)?.canOpen() ?? false,
    run: (c) => controllerOf(c)?.open(true),
  },
  // ---- file operations ----
  // They act on the selection, never on an item that is only outlined. Ctrl+C, X and V
  // are left to a text field that has the focus (no `inEditable`), as are Ctrl+Z and Y.
  // Undo and redo are the file operations' own in a folder tab; the editor's come with the editor.
  {
    id: "folder.undo",
    label: "Undo",
    menuLabel: () => useOps.getState().undoLabel ?? "Undo",
    area: "Edit",
    keys: ["Ctrl+Z"],
    when: "folder",
    enabled: () => useOps.getState().undoLabel !== null,
    run: () => void useOps.getState().runUndo("undo"),
  },
  {
    id: "folder.redo",
    label: "Redo",
    menuLabel: () => useOps.getState().redoLabel ?? "Redo",
    area: "Edit",
    keys: ["Ctrl+Y", "Ctrl+Shift+Z"],
    when: "folder",
    enabled: () => useOps.getState().redoLabel !== null,
    run: () => void useOps.getState().runUndo("redo"),
  },
  {
    id: "folder.cut",
    scope: "view",
    label: "Cut",
    area: "Edit",
    keys: ["Ctrl+X"],
    when: "folder",
    enabled: (c) => controllerOf(c)?.hasSelection() ?? false,
    run: (c) => controllerOf(c)?.cut(),
  },
  {
    id: "folder.copy",
    scope: "view",
    label: "Copy",
    area: "Edit",
    keys: ["Ctrl+C"],
    when: "folder",
    enabled: (c) => controllerOf(c)?.hasSelection() ?? false,
    run: (c) => controllerOf(c)?.copy(),
  },
  {
    id: "folder.paste",
    scope: "view",
    label: "Paste",
    area: "Edit",
    keys: ["Ctrl+V"],
    when: "folder",
    enabled: (c) => controllerOf(c)?.canCreate() ?? false,
    run: (c) => controllerOf(c)?.paste(),
  },
  {
    id: "folder.rename",
    scope: "view",
    label: "Rename",
    area: "Edit",
    keys: ["F2"],
    when: "folder",
    enabled: (c) => controllerOf(c)?.canRename() ?? false,
    run: (c) => controllerOf(c)?.rename(),
  },
  // Delete moves to the Trash (undoable); Shift+Delete deletes for good, after a question.
  {
    id: "folder.trash",
    scope: "view",
    label: "Move to Trash",
    area: "Edit",
    keys: ["Delete"],
    when: "folder",
    enabled: (c) => controllerOf(c)?.hasSelection() ?? false,
    run: (c) => controllerOf(c)?.trash(),
  },
  {
    id: "folder.delete",
    scope: "view",
    label: "Delete permanently",
    area: "Edit",
    keys: ["Shift+Delete"],
    when: "folder",
    enabled: (c) => controllerOf(c)?.hasSelection() ?? false,
    run: (c) => controllerOf(c)?.askDelete(),
  },
  {
    id: "folder.new.folder",
    menu: false,
    scope: "view",
    label: "New folder",
    area: "Create",
    keys: ["Ctrl+Shift+N"],
    when: "folder",
    enabled: (c) => controllerOf(c)?.canCreate() ?? false,
    run: (c) => controllerOf(c)?.newFolder(),
  },
  {
    id: "folder.new.file",
    scope: "view",
    label: "New file",
    area: "Create",
    keys: [],
    when: "folder",
    enabled: (c) => controllerOf(c)?.canCreate() ?? false,
    run: (c) => controllerOf(c)?.newFile(),
  },
  {
    id: "folder.new.presentation",
    scope: "view",
    label: "New presentation…",
    area: "Create",
    keys: [],
    when: "folder",
    enabled: (c) => controllerOf(c)?.canCreate() ?? false,
    run: (c) => controllerOf(c)?.newPresentation(),
  },
  ...(
    [
      ["folder.new.pdf", "New PDF…", (f: FolderController) => f.newPdf()],
      ["folder.new.book", "New book…", (f: FolderController) => f.newBook()],
    ] as const
  ).map(([id, label, make]): Action => ({
    id,
    scope: "view",
    label,
    area: "Create",
    keys: [],
    when: "folder",
    enabled: (c) => controllerOf(c)?.canCreate() ?? false,
    run: (c) => {
      const folder = controllerOf(c);
      if (folder) make(folder);
    },
  })),
  {
    id: "folder.select.all",
    label: "Select all",
    area: "Selection",
    keys: ["Ctrl+A"],
    when: "folder",
    enabled: (c) => controllerOf(c) !== undefined,
    run: (c) => controllerOf(c)?.selectAll(),
  },
  {
    id: "folder.select.none",
    label: "Select none",
    area: "Selection",
    keys: ["Ctrl+Shift+A"],
    when: "folder",
    enabled: (c) => controllerOf(c)?.hasSelection() ?? false,
    run: (c) => controllerOf(c)?.selectNone(),
  },
  // Each movement key also has its Shift form, which extends the selection.
  move("folder.move.down", "Select next row", ["ArrowDown", "Shift+ArrowDown"], "down"),
  move("folder.move.up", "Select previous row", ["ArrowUp", "Shift+ArrowUp"], "up"),
  move("folder.move.right", "Select next item (grid)", ["ArrowRight", "Shift+ArrowRight"], "right"),
  move("folder.move.left", "Select previous item (grid)", ["ArrowLeft", "Shift+ArrowLeft"], "left"),
  move("folder.move.first", "Select first item", ["Home", "Shift+Home"], "first"),
  move("folder.move.last", "Select last item", ["End", "Shift+End"], "last"),
  {
    id: "folder.location",
    label: "Edit location",
    area: "Navigation",
    keys: ["Ctrl+L"],
    when: "folder",
    inEditable: true,
    enabled: (c) => controllerOf(c) !== undefined,
    run: (c) => controllerOf(c)?.editLocation(),
  },
  // Ctrl+F searches, as in a file manager or an editor.
  {
    id: "folder.search",
    menu: false,
    label: "Search",
    area: "Navigation",
    keys: ["Ctrl+F"],
    when: "folder",
    enabled: (c) => controllerOf(c)?.canSearch() ?? false,
    run: (c) => controllerOf(c)?.search(),
  },
  {
    id: "folder.refresh",
    label: "Refresh",
    area: "View",
    keys: ["F5"],
    when: "folder",
    enabled: (c) => controllerOf(c) !== undefined,
    run: (c) => controllerOf(c)?.refresh(),
  },
  {
    id: "folder.hidden.toggle",
    menu: false,
    label: "Show or hide hidden files",
    area: "View",
    keys: ["Ctrl+H"],
    when: "folder",
    alsoWhen: ["documents"],
    run: () => void toggleHidden(),
  },
  // Ctrl+1 and Ctrl+2 are Dolphin's keys for its view modes.
  {
    id: "folder.view.list",
    menu: false,
    label: "List view",
    area: "View",
    keys: ["Ctrl+1"],
    when: "folder",
    alsoWhen: ["documents"],
    enabled: () => useViewSettings.getState().viewMode !== "list",
    run: () => void setViewMode("list"),
  },
  {
    id: "folder.view.grid",
    menu: false,
    label: "Grid view",
    area: "View",
    keys: ["Ctrl+2"],
    when: "folder",
    alsoWhen: ["documents"],
    enabled: () => useViewSettings.getState().viewMode !== "grid",
    run: () => void setViewMode("grid"),
  },
  sortBy("name", "Sort by name"),
  sortBy("size", "Sort by size"),
  sortBy("modified", "Sort by date modified"),
  sortBy("type", "Sort by type"),
];

actions.push(...folderActions);

// ---- the folder tree's menu ----
// Aimed at what the menu was opened on (files/tree-menu-store.ts): an entry, or the empty part,
// which stands for the tree's root. Which of them a menu lists is files/tree-menu.ts's choice.

const treeEntry = () => useTreeMenu.getState().current;
const treeFolderEntry = () => {
  const e = treeEntry();
  return e !== null && isFolder(e) ? e : null;
};
const treeOps = () => useTreeMenu.getState().ops;
const treeNote = (text: string) => treeOps()?.note(text);
/** Says `text` where the tree shows its problems, else in the status bar (the tree may not be on show). */
const editorNote = (text: string) => {
  const ops = treeOps();
  if (ops) ops.note(text);
  else useOps.getState().notify(text);
};

/** A tree action that runs one of the tree's file operations. */
function treeOp(
  id: string,
  label: string,
  area: Action["area"],
  run: (ops: NonNullable<ReturnType<typeof treeOps>>) => void,
  enabled: () => boolean = () => true,
  keys: string[] = []
): Action {
  return {
    id,
    label,
    area,
    keys,
    scope: "tree",
    when: "tree",
    enabled: () => treeOps() !== null && enabled(),
    run: () => {
      const ops = treeOps();
      if (ops) run(ops);
    },
  };
}

const treeActions: Action[] = [
  {
    id: "tree.open",
    label: "Open",
    area: "Open",
    keys: [],
    scope: "tree",
    when: "tree",
    enabled: () => treeEntry() !== null && treeFolderEntry() === null,
    run: () => {
      const e = treeEntry();
      if (!e) return;
      void openFiles([e.path], false).then((errors) => showOpenErrors(e.name, errors));
    },
  },
  {
    id: "tree.openInKern",
    label: "Open in Kern",
    area: "Open",
    keys: [],
    scope: "tree",
    when: "tree",
    enabled: () => {
      const e = treeEntry();
      return e !== null && !isFolder(e) && kernMayOpen(e);
    },
    run: () => {
      const e = treeEntry();
      if (!e) return;
      void openInKern([e.path]).then((errors) => showOpenErrors(e.name, errors));
    },
  },
  // In a folder tab of the main window: the folder it was opened on, the folder of the file it
  // was opened on with the file selected, or the root when it was opened on the empty part.
  {
    id: "tree.openInFileManager",
    label: "Open in file manager",
    area: "Open",
    keys: [],
    scope: "tree",
    when: "tree",
    enabled: () => treeMenuFolder() !== null,
    run: () => {
      const e = treeEntry();
      if (e && !isFolder(e)) {
        void showFileInFolder(e.path, treeNote);
        return;
      }
      const dir = treeMenuFolder();
      if (dir) void openFolderTab(dir, treeNote);
    },
  },
  {
    id: "tree.openAsEditor",
    label: "Open as editor",
    area: "Open",
    keys: [],
    scope: "tree",
    when: "tree",
    enabled: () => treeFolderEntry() !== null,
    run: () => {
      const e = treeFolderEntry();
      if (e) void openAsEditor(e.path);
    },
  },
  {
    id: "tree.pinAsEditor",
    label: "Pin as editor",
    area: "Pinned",
    keys: [],
    scope: "tree",
    when: "tree",
    enabled: () => treeFolderEntry() !== null,
    run: () => {
      const e = treeFolderEntry();
      if (e) void usePinnedRecent.getState().pinPaths([e.path], undefined, true);
    },
  },
  // In the folder it was opened on, the folder of the file, or the root.
  {
    id: "tree.terminal",
    label: "Open terminal here",
    area: "Open",
    keys: [],
    scope: "tree",
    when: "tree",
    enabled: () => treeMenuFolder() !== null,
    run: () => {
      const dir = treeMenuFolder();
      if (dir) void openTerminalIn(dir, treeNote);
    },
  },
  // F4 is Dolphin's key for the terminal. The editor layout has no folder view for the folder
  // action to ask, so this one takes the folder from the tree: the row under the pointer, else
  // the root. It is "tree" so that it applies with no tab open and does not share F4 with the
  // folder action; the tree heading has a button for it.
  {
    id: "editor.terminal",
    menu: false,
    label: "Open terminal here",
    area: "Open",
    keys: ["F4"],
    when: "tree",
    inEditable: true,
    enabled: () => (isEditorLayout() || isEditorWindow()) && terminalFolder() !== null,
    run: () => {
      const dir = terminalFolder();
      if (dir) void openTerminalIn(dir, editorNote);
    },
  },
  treeOp(
    "tree.new.file",
    "New file",
    "Create",
    (o) => o.newFile(),
    () => treeMenuFolder() !== null
  ),
  treeOp(
    "tree.new.presentation",
    "New presentation…",
    "Create",
    (o) => o.newPresentation(),
    () => treeMenuFolder() !== null
  ),
  treeOp(
    "tree.new.pdf",
    "New PDF…",
    "Create",
    (o) => o.newPdf(),
    () => treeMenuFolder() !== null
  ),
  treeOp(
    "tree.new.book",
    "New book…",
    "Create",
    (o) => o.newBook(),
    () => treeMenuFolder() !== null
  ),
  treeOp(
    "tree.new.folder",
    "New folder",
    "Create",
    (o) => o.newFolder(),
    () => treeMenuFolder() !== null
  ),
  treeOp(
    "tree.cut",
    "Cut",
    "Edit",
    (o) => o.cut(),
    () => treeEntry() !== null,
    ["Ctrl+X"]
  ),
  treeOp(
    "tree.copy",
    "Copy",
    "Edit",
    (o) => o.copy(),
    () => treeEntry() !== null,
    ["Ctrl+C"]
  ),
  treeOp(
    "tree.paste",
    "Paste",
    "Edit",
    (o) => o.paste(),
    () => treeMenuFolder() !== null,
    ["Ctrl+V"]
  ),
  treeOp(
    "tree.rename",
    "Rename",
    "Edit",
    (o) => o.rename(),
    () => treeEntry() !== null,
    ["F2"]
  ),
  {
    id: "tree.copyPath",
    label: "Copy path",
    area: "Edit",
    keys: [],
    scope: "tree",
    when: "tree",
    enabled: () => (treeEntry()?.path ?? useTreeMenu.getState().root) !== null,
    run: () => {
      const path = treeEntry()?.path ?? useTreeMenu.getState().root;
      if (path) copyPaths([path], treeNote);
    },
  },
  treeOp(
    "tree.trash",
    "Move to Trash",
    "Edit",
    (o) => o.trash(),
    () => treeEntry() !== null,
    ["Delete"]
  ),
  treeOp(
    "tree.delete",
    "Delete permanently",
    "Edit",
    (o) => o.askDelete(),
    () => treeEntry() !== null,
    ["Shift+Delete"]
  ),
];
actions.push(...treeActions);

// ---- the folder tree's sort menu (the sort button of the tree's heading) ----
// Not aimed at an entry. The field and the order are the window's (files/tree-sort.ts).

function treeSortField(by: TreeSortBy, label: string): Action {
  return {
    id: `tree.sort.${by}`,
    label,
    area: "View",
    keys: [],
    when: "tree",
    checked: () => useTreeSort.getState().sort.by === by,
    run: () => useTreeSort.getState().chooseBy(by),
  };
}

function treeSortOrder(dir: SortDir, label: string): Action {
  return {
    id: `tree.sort.${dir}`,
    label,
    // The words that fit the field now chosen: Smallest first, Newest first, A to Z.
    menuLabel: () => orderWords(useTreeSort.getState().sort.by, dir),
    area: "View",
    keys: [],
    when: "tree",
    checked: () => useTreeSort.getState().sort.dir === dir,
    run: () => useTreeSort.getState().chooseDir(dir),
  };
}

actions.push(
  treeSortField("name", "Name"),
  treeSortField("size", "Size"),
  treeSortField("modified", "Date modified"),
  treeSortField("type", "Type"),
  treeSortOrder("asc", "Ascending"),
  treeSortOrder("desc", "Descending")
);

// ---- the Trash ----

function trashOf(c: ActionContext) {
  return c.target?.kind === "trash" ? trashController(c.target.id) : undefined;
}

function moveTrash(id: string, label: string, keys: string[], to: TrashMove): Action {
  return {
    id,
    label,
    area: "Selection",
    keys,
    when: "trash",
    enabled: (c) => trashOf(c)?.canMove() ?? false,
    run: (c) => trashOf(c)?.move(to, c.extend),
  };
}

const trashActions: Action[] = [
  // Restore is the Trash's "open"; Delete and Ctrl+Shift+Delete are the usual keys of the
  // desktop file managers for deleting for good and emptying the Trash.
  {
    id: "trash.restore",
    label: "Restore",
    area: "Trash",
    keys: ["Ctrl+R"],
    when: "trash",
    enabled: (c) => trashOf(c)?.canAct(true) ?? false,
    run: (c) => trashOf(c)?.restore(),
  },
  {
    id: "trash.purge",
    label: "Delete permanently",
    area: "Trash",
    keys: ["Delete", "Shift+Delete"],
    when: "trash",
    enabled: (c) => trashOf(c)?.canAct(true) ?? false,
    run: (c) => trashOf(c)?.askPurge(),
  },
  {
    id: "trash.empty",
    label: "Empty Trash",
    area: "Trash",
    keys: ["Ctrl+Shift+Delete"],
    when: "trash",
    enabled: (c) => trashOf(c)?.canAct(false) ?? false,
    run: (c) => trashOf(c)?.askEmpty(),
  },
  {
    id: "trash.select.all",
    label: "Select all",
    area: "Selection",
    keys: ["Ctrl+A"],
    when: "trash",
    enabled: (c) => trashOf(c) !== undefined,
    run: (c) => trashOf(c)?.selectAll(),
  },
  {
    id: "trash.select.none",
    label: "Select none",
    area: "Selection",
    keys: ["Ctrl+Shift+A"],
    when: "trash",
    enabled: (c) => trashOf(c)?.hasSelection() ?? false,
    run: (c) => trashOf(c)?.selectNone(),
  },
  moveTrash("trash.move.down", "Select next item", ["ArrowDown", "Shift+ArrowDown"], "down"),
  moveTrash("trash.move.up", "Select previous item", ["ArrowUp", "Shift+ArrowUp"], "up"),
  moveTrash("trash.move.first", "Select first item", ["Home", "Shift+Home"], "first"),
  moveTrash("trash.move.last", "Select last item", ["End", "Shift+End"], "last"),
  {
    id: "trash.refresh",
    label: "Refresh",
    area: "View",
    keys: ["F5"],
    when: "trash",
    enabled: (c) => trashOf(c) !== undefined,
    run: (c) => trashOf(c)?.refresh(),
  },
];

// ---- the places strip: Trash and volumes ----

// The volume actions are aimed at the volume whose menu is open (useVolumes.current), and are
// in that volume's own menu only; with none they are greyed, and so are all of them for a
// volume whose identity is unknown.
function volumeIs(kind: "mounted" | "unmounted", remove?: boolean): boolean {
  const s = useVolumes.getState();
  const v = s.currentVolume();
  if (!v || v.kind !== kind || s.busy[v.key]) return false;
  if ((v.kind === "mounted" ? v.mount.identity : v.device.identity).state === "unknown")
    return false;
  return !remove || (v.kind === "mounted" && v.mount.removable);
}

function runOnVolume(action: "mount" | "unmount" | "eject") {
  const v = useVolumes.getState().currentVolume();
  if (v) void useVolumes.getState().run(v, action);
}

const placeActions: Action[] = [
  {
    id: "place.trash",
    label: "Open Trash",
    area: "Navigation",
    keys: [],
    when: "any",
    run: (c) => c.tabs.openTrash(),
  },
  // Ctrl+, opens the settings in most desktop editors (GNOME Text Editor, VS Code); no other
  // key is bound to it.
  {
    id: "place.settings",
    menu: false,
    label: "Open Settings",
    area: "Navigation",
    keys: ["Ctrl+,"],
    when: "any",
    inEditable: true,
    run: () => void showSettings(),
  },
  // The logo in the places strip: Settings, at About.
  {
    id: "place.about",
    menu: false,
    label: "About Kern",
    area: "Navigation",
    keys: [],
    when: "any",
    run: () => void showSettings("about"),
  },
  {
    id: "place.documents",
    label: "Open Library",
    area: "Navigation",
    keys: [],
    when: "any",
    run: (c) => c.tabs.openDocuments(),
  },
  // F5 refreshes a folder and the Trash; here it walks the folders again.
  {
    id: "documents.filter",
    menu: false,
    label: "Filter the Library by name",
    area: "View",
    keys: ["Ctrl+F"],
    when: "documents",
    enabled: () => documentsController() !== null,
    run: () => documentsController()?.toggleFilter(),
  },
  {
    id: "documents.refresh",
    label: "Look again",
    area: "View",
    keys: ["F5"],
    when: "documents",
    enabled: () => documentsController() !== null,
    run: () => documentsController()?.refresh(),
  },
  {
    id: "volume.mount",
    label: "Mount",
    area: "Volumes",
    keys: [],
    when: "volume",
    enabled: () => volumeIs("unmounted"),
    run: () => runOnVolume("mount"),
  },
  {
    id: "volume.unmount",
    label: "Unmount",
    area: "Volumes",
    keys: [],
    when: "volume",
    enabled: () => volumeIs("mounted"),
    run: () => runOnVolume("unmount"),
  },
  // Eject unmounts every volume of the drive, then ejects the drive when UDisks says it
  // is Ejectable and powers it off otherwise (kernkraft-volumes), so there is no
  // separate power-off action.
  {
    id: "volume.eject",
    label: "Eject",
    area: "Volumes",
    keys: [],
    when: "volume",
    enabled: () => volumeIs("mounted", true),
    run: () => runOnVolume("eject"),
  },
  {
    id: "volumes.refresh",
    label: "Refresh volumes",
    area: "Volumes",
    keys: [],
    when: "any",
    // The list is read through a strip that follows the event (listener first); with none
    // mounted there is nothing to refresh.
    enabled: () => useVolumes.getState().followers > 0,
    run: () => void useVolumes.getState().refresh(),
  },
];

// ---- Pinned and Recent ----

function currentEntry() {
  return usePinnedRecent.getState().current;
}

/** Opens the folder an entry is in, with the entry selected; each problem is said in the panel. */
async function showEntryInFolder(path: WirePath): Promise<void> {
  const say = usePinnedRecent.getState().notify;
  try {
    for (const err of await showInFolder([path])) say(`Not shown in its folder: ${errorText(err)}`);
  } catch (e) {
    say(`Not shown in its folder: ${errorText(toWireError(e))}`);
  }
}

/** Puts an entry's path on the clipboard as text. */
function copyEntryPath(path: WirePath): void {
  const say = usePinnedRecent.getState().notify;
  const problem = copyProblem(path);
  if (problem) {
    say(`The path was not copied: ${problem}.`);
    return;
  }
  clipText(displayPath(path)).then(
    () => {
      clearCut();
      useOps.getState().notify(`Copied the path of ${baseName(path)}`);
    },
    (e: unknown) => say(`The path could not be copied: ${errorText(toWireError(e))}`)
  );
}

/** Whether the entry a menu was opened on is pinned to open as an editor window. */
function currentEntryIsEditorPin(): boolean {
  const e = currentEntry();
  return e !== null && isEditorPin(usePinnedRecent.getState().editors, e.path);
}

/** The place of the entry a menu was opened on among the pins, or -1. */
function pinIndex(): number {
  const e = currentEntry();
  const pins = usePinnedRecent.getState().pins ?? [];
  return e ? pins.findIndex((p) => pathKey(p) === pathKey(e.path)) : -1;
}

const pinnedActions: Action[] = [
  // Ctrl+D bookmarks, as in a browser: the selection, or else the folder on show, as the other
  // actions that act here (Open terminal here, Pin as editor) do.
  {
    id: "folder.pin",
    scope: "view",
    label: "Pin",
    area: "Pinned",
    keys: ["Ctrl+D"],
    when: "folder",
    enabled: (c) => controllerOf(c)?.canPin() ?? false,
    run: (c) => {
      const paths = controllerOf(c)?.pinTargets() ?? [];
      if (paths.length > 0) void usePinnedRecent.getState().pinPaths(paths);
    },
  },
  {
    id: "entry.open",
    label: "Open",
    area: "Pinned",
    keys: [],
    when: "entry",
    enabled: () => currentEntry() !== null,
    run: () => {
      const e = currentEntry();
      if (e) void usePinnedRecent.getState().openEntry(e.list, e.path);
    },
  },
  {
    id: "entry.openInKern",
    label: "Open in Kern",
    area: "Pinned",
    keys: [],
    when: "entry",
    enabled: () => {
      const e = currentEntry();
      return e !== null && kernMayOpen({ path: e.path, modified_ms: null });
    },
    run: () => {
      const e = currentEntry();
      if (e) void usePinnedRecent.getState().openInKern(e.path);
    },
  },
  {
    id: "entry.pin",
    label: "Pin",
    area: "Pinned",
    keys: [],
    when: "entry",
    enabled: () => currentEntry() !== null && pinIndex() < 0,
    run: () => {
      const e = currentEntry();
      if (!e) return;
      // A folder that was open as an editor is pinned as one.
      const asEditor =
        e.list === "recent" &&
        (usePinnedRecent.getState().recents ?? []).some(
          (r) => r.as_editor === true && pathKey(r.path) === pathKey(e.path)
        );
      void usePinnedRecent.getState().pinPaths([e.path], undefined, asEditor);
    },
  },
  // A pinned folder opens as an editor window or in a folder tab; this turns the one into the other.
  {
    id: "entry.pinEditor",
    label: "Open as editor by default",
    menuLabel: () =>
      currentEntryIsEditorPin() ? "Open in a folder tab by default" : "Open as editor by default",
    area: "Pinned",
    keys: [],
    when: "entry",
    enabled: () => {
      const e = currentEntry();
      return (
        e !== null &&
        pinIndex() >= 0 &&
        usePinnedRecent.getState().kinds[pathKey(e.path)] === "folder"
      );
    },
    run: () => {
      const e = currentEntry();
      if (e) void usePinnedRecent.getState().setPinEditor(e.path, !currentEntryIsEditorPin());
    },
  },
  {
    id: "entry.unpin",
    label: "Unpin",
    area: "Pinned",
    keys: [],
    when: "entry",
    enabled: () => pinIndex() >= 0,
    run: () => {
      const e = currentEntry();
      if (e) void usePinnedRecent.getState().unpin(e.path);
    },
  },
  // The folder the entry is in, shown in the main window with the entry selected.
  {
    id: "entry.location",
    label: "Open file location",
    area: "Pinned",
    keys: [],
    when: "entry",
    enabled: () => currentEntry() !== null,
    run: () => {
      const e = currentEntry();
      if (e) void showEntryInFolder(e.path);
    },
  },
  {
    id: "entry.openAsEditor",
    label: "Open as editor",
    area: "Pinned",
    keys: [],
    when: "entry",
    enabled: () => {
      const e = currentEntry();
      return e !== null && usePinnedRecent.getState().kinds[pathKey(e.path)] === "folder";
    },
    run: () => {
      const e = currentEntry();
      if (e) void openAsEditor(e.path);
    },
  },
  // The folder in a folder tab of the main window, for an entry whose Open opens an editor.
  {
    id: "entry.openInFileManager",
    label: "Open in file manager",
    area: "Pinned",
    keys: [],
    when: "entry",
    enabled: () => {
      const e = currentEntry();
      return e !== null && usePinnedRecent.getState().kinds[pathKey(e.path)] === "folder";
    },
    run: () => {
      const e = currentEntry();
      if (e) void openFolderTab(e.path, usePinnedRecent.getState().notify);
    },
  },
  {
    id: "entry.copyPath",
    label: "Copy path",
    area: "Pinned",
    keys: [],
    when: "entry",
    enabled: () => currentEntry() !== null,
    run: () => {
      const e = currentEntry();
      if (e) copyEntryPath(e.path);
    },
  },
  {
    id: "entry.properties",
    label: "Properties",
    area: "Pinned",
    keys: [],
    when: "entry",
    enabled: () => currentEntry() !== null,
    run: () => {
      const e = currentEntry();
      if (e) useProperties.getState().show([e.path]);
    },
  },
  {
    id: "entry.forget",
    label: "Remove from Recent",
    area: "Pinned",
    keys: [],
    when: "entry",
    enabled: () => currentEntry()?.list === "recent",
    run: () => {
      const e = currentEntry();
      if (e) void usePinnedRecent.getState().forget(e.path);
    },
  },
  // Reordering by drag has these as its keyboard and menu form.
  {
    id: "entry.up",
    label: "Move up",
    area: "Pinned",
    keys: [],
    when: "entry",
    enabled: () => currentEntry()?.list === "pinned" && pinIndex() > 0,
    run: () => {
      const e = currentEntry();
      if (e) void usePinnedRecent.getState().shift(e.path, -1);
    },
  },
  {
    id: "entry.down",
    label: "Move down",
    area: "Pinned",
    keys: [],
    when: "entry",
    enabled: () => {
      const i = pinIndex();
      const n = usePinnedRecent.getState().pins?.length ?? 0;
      return currentEntry()?.list === "pinned" && i >= 0 && i < n - 1;
    },
    run: () => {
      const e = currentEntry();
      if (e) void usePinnedRecent.getState().shift(e.path, 1);
    },
  },
];

// ---- a hit of a search or of the Library ----

function hitTarget() {
  return useHitMenu.getState().current;
}

/** Where a hit's actions say what went wrong or what they did: the window's notices. */
function hitNote(text: string): void {
  useOps.getState().notify(text);
}

/** Whether the hit a menu was opened on is among the pins. */
function hitPinned(): boolean {
  const t = hitTarget();
  const pins = usePinnedRecent.getState().pins ?? [];
  return t !== null && pins.some((p) => pathKey(p) === pathKey(t.entry.path));
}

const hitActions: Action[] = [
  {
    id: "hit.open",
    label: "Open",
    area: "Open",
    keys: [],
    when: "hit",
    enabled: () => hitTarget() !== null,
    run: () => {
      const t = hitTarget();
      if (t) t.open(t.entry, false);
    },
  },
  {
    id: "hit.openNewWindow",
    label: "Open in new window",
    area: "Open",
    keys: [],
    when: "hit",
    enabled: () => {
      const t = hitTarget();
      return t !== null && !isFolder(t.entry);
    },
    run: () => {
      const t = hitTarget();
      if (t && !isFolder(t.entry)) t.open(t.entry, true);
    },
  },
  {
    id: "hit.openInKern",
    label: "Open in Kern",
    area: "Open",
    keys: [],
    when: "hit",
    enabled: () => {
      const t = hitTarget();
      return t !== null && !isFolder(t.entry) && kernMayOpen(t.entry);
    },
    run: () => {
      const t = hitTarget();
      if (!t) return;
      void openInKern([t.entry.path]).then((errors) => showOpenErrors(t.entry.name, errors));
    },
  },
  // A folder goes to a folder tab of the main window, which is where a new-window open sends one.
  {
    id: "hit.openInFileManager",
    label: "Open in file manager",
    area: "Open",
    keys: [],
    when: "hit",
    enabled: () => {
      const t = hitTarget();
      return t !== null && isFolder(t.entry);
    },
    run: () => {
      const t = hitTarget();
      if (t && isFolder(t.entry)) void openFolderTab(t.entry.path, hitNote);
    },
  },
  {
    id: "hit.openWith",
    label: "Open with…",
    area: "Open",
    keys: [],
    when: "hit",
    enabled: () => {
      const t = hitTarget();
      return t !== null && !isFolder(t.entry);
    },
    run: () => {
      const t = hitTarget();
      if (t && !isFolder(t.entry)) t.openWith(t.entry);
    },
  },
  // The folder the hit is in, as a folder tab of the main window with the hit selected.
  {
    id: "hit.location",
    label: "Open file location",
    area: "Open",
    keys: [],
    when: "hit",
    enabled: () => hitTarget() !== null,
    run: () => {
      const t = hitTarget();
      if (t) void showFileInFolder(t.entry.path, hitNote);
    },
  },
  {
    id: "hit.openAsEditor",
    label: "Open as editor",
    area: "Open",
    keys: [],
    when: "hit",
    enabled: () => {
      const t = hitTarget();
      return t !== null && isFolder(t.entry);
    },
    run: () => {
      const t = hitTarget();
      if (t && isFolder(t.entry)) void openAsEditor(t.entry.path);
    },
  },
  {
    id: "hit.pin",
    label: "Pin",
    area: "Pinned",
    keys: [],
    when: "hit",
    enabled: () => hitTarget() !== null && !hitPinned(),
    run: () => {
      const t = hitTarget();
      if (t) void usePinnedRecent.getState().pinPaths([t.entry.path], hitNote);
    },
  },
  {
    id: "hit.unpin",
    label: "Unpin",
    area: "Pinned",
    keys: [],
    when: "hit",
    enabled: () => hitPinned(),
    run: () => {
      const t = hitTarget();
      if (t) void usePinnedRecent.getState().unpin(t.entry.path, hitNote);
    },
  },
  {
    id: "hit.copyPath",
    label: "Copy path",
    area: "Edit",
    keys: [],
    when: "hit",
    enabled: () => hitTarget() !== null,
    run: () => {
      const t = hitTarget();
      if (t) copyPaths([t.entry.path], hitNote);
    },
  },
  // The Properties dialog is shown by the main window only.
  {
    id: "hit.properties",
    label: "Properties",
    area: "Open",
    keys: [],
    when: "hit",
    enabled: () => hitTarget() !== null && isMainWindow(),
    run: () => {
      const t = hitTarget();
      if (t) useProperties.getState().show([t.entry.path]);
    },
  },
];

// ---- the document ----

function docOf(c: ActionContext) {
  return c.target?.kind === "doc" ? docController(c.target.id) : undefined;
}

/** True when the document of the target tab is among the pins. */
function docPinned(c: ActionContext): boolean {
  if (c.target?.kind !== "doc") return false;
  const key = pathKey(c.target.path);
  return (usePinnedRecent.getState().pins ?? []).some((p) => pathKey(p) === key);
}

/**
 * Pins the document, or unpins it when it is pinned. The pins are read first when the store
 * has none yet, never guessed. A document tab folds Pinned and Recent away, so the outcome is
 * said in the status bar. The store takes the backend's answer, so the label is right even
 * when its events cannot be followed.
 */
async function toggleDocPin(path: WirePath): Promise<void> {
  const say = (text: string) => useOps.getState().notify(text);
  const name = baseName(path);
  let pins = usePinnedRecent.getState().pins;
  if (pins === null) {
    try {
      pins = (await pinsGet()).entries;
    } catch (e) {
      say(
        `Kern could not read the pins, so ${name} was left as it was: ${errorText(toWireError(e))}`
      );
      return;
    }
  }
  const key = pathKey(path);
  const store = usePinnedRecent.getState();
  if (pins.some((p) => pathKey(p) === key)) {
    if (await store.unpin(path, say)) say(`Unpinned ${name}`);
  } else if (await store.pinPaths([path], say)) say(`Pinned ${name}`);
}

// Ctrl+S and Ctrl+Shift+S also fire while the focus is in the editor, which is an editable
// field. Ctrl+Z, Y, A, F, C, V, X and Delete are the folder actions' and apply to a folder tab
// only, so in a document they are CodeMirror's own.
const docActions: Action[] = [
  {
    id: "doc.save",
    label: "Save",
    area: "File",
    keys: ["Ctrl+S"],
    when: "doc",
    inEditable: true,
    enabled: (c) => docOf(c)?.canSave() ?? false,
    refusal: (c) => docOf(c)?.whySaveRefused() ?? null,
    run: (c) => docOf(c)?.save(),
  },
  {
    id: "doc.saveAs",
    label: "Save As…",
    area: "File",
    keys: ["Ctrl+Shift+S"],
    when: "doc",
    inEditable: true,
    enabled: (c) => docOf(c)?.canSaveAs() ?? false,
    run: (c) => docOf(c)?.askSaveAs(),
  },
  // Ctrl+D pins the document and, on a pinned one, unpins it. CodeMirror's own
  // Ctrl+D (select the next occurrence) is not installed, so the key has one meaning.
  {
    id: "doc.pin",
    label: "Pin",
    menuLabel: () => {
      const c = currentContext();
      return docPinned(c) ? "Unpin" : "Pin";
    },
    area: "Pinned",
    keys: ["Ctrl+D"],
    when: "doc",
    inEditable: true,
    enabled: (c) => c.target?.kind === "doc",
    run: (c) => {
      if (c.target?.kind !== "doc") return;
      void toggleDocPin(c.target.path);
    },
  },
];

/** The error controller of the target tab: a text document's, not a PDF's. */
function errorsAt(c: ActionContext) {
  return c.target?.kind === "doc" ? errorController(c.target.id) : undefined;
}

const errorCount = (c: ActionContext) =>
  c.target?.kind === "doc" && errorsAt(c) ? errorsOf(c.target.id).length : 0;

const panelOpen = (c: ActionContext) =>
  c.target?.kind === "doc" && Boolean(useDocErrors.getState().panelOpen[c.target.id]);

// The syntax errors of a text document (editor/diagnostics.ts). Ctrl+Shift+M and F8 are the keys
// other editors give the error list and the next error; @codemirror/lint's own keymap, which binds
// the same keys, is left out, so these stay Kern's and can be rebound.
const errorActions: Action[] = [
  {
    id: "editor.errors.panel",
    label: "Show errors",
    menuLabel: () => (panelOpen(currentContext()) ? "Hide errors" : "Show errors"),
    area: "View",
    keys: ["Ctrl+Shift+M"],
    when: "doc",
    inEditable: true,
    // An open list can always be closed, also once its last error is fixed.
    enabled: (c) => errorCount(c) > 0 || panelOpen(c),
    refusal: (c) => (errorsAt(c) ? NO_ERRORS : null),
    run: (c) => {
      if (c.target?.kind !== "doc") return;
      useDocErrors.getState().setPanel(c.target.id, !panelOpen(c));
    },
  },
  {
    id: "editor.errors.next",
    label: "Next error",
    area: "View",
    keys: ["F8"],
    when: "doc",
    inEditable: true,
    enabled: (c) => errorCount(c) > 0,
    refusal: (c) => (errorsAt(c) ? NO_ERRORS : null),
    run: (c) => errorsAt(c)?.next(),
  },
  {
    id: "editor.errors.previous",
    label: "Previous error",
    area: "View",
    keys: ["Shift+F8"],
    when: "doc",
    inEditable: true,
    enabled: (c) => errorCount(c) > 0,
    refusal: (c) => (errorsAt(c) ? NO_ERRORS : null),
    run: (c) => errorsAt(c)?.previous(),
  },
];

// The views of a Markdown file (editor/markdown-view.ts). Ctrl+Alt+1 to 3 are the first three PDF
// layouts' keys too: each is a view of the document in front, and the two never apply at once.
const markdownViewActions: Action[] = (
  [
    ["edit", "Edit", "Ctrl+Alt+1"],
    ["preview", "Preview", "Ctrl+Alt+2"],
    ["split", "Side by side", "Ctrl+Alt+3"],
  ] as const
).map(([view, label, key]): Action => ({
  id: `editor.markdown.${view}`,
  label,
  area: "View",
  keys: [key],
  when: "doc",
  docKind: "markdown",
  inEditable: true,
  checked: () => {
    const tab = currentContext().target;
    return isMarkdownTab(tab) && markdownViewOf(tab) === view;
  },
  enabled: (c) => isMarkdownTab(c.target),
  run: (c) => {
    if (c.target?.kind === "doc") useTabs.getState().setMarkdownView(c.target.id, view);
  },
}));

// Find in a Markdown tab: Ctrl+F opens it on the side in use (editor/preview-find.ts); F3 and
// Shift+F3 move through the preview's matches. In the text, CodeMirror's own find answers these
// keys, as for any text file: none of them is claimed from a field that has the focus.
const markdownFindActions: Action[] = [
  {
    id: "editor.markdown.find",
    label: "Find",
    area: "Edit",
    keys: ["Ctrl+F"],
    when: "doc",
    docKind: "markdown",
    enabled: (c) => isMarkdownTab(c.target),
    run: (c) => {
      if (c.target) findInMarkdown(c.target.id);
    },
  },
  ...(
    [
      ["editor.markdown.findNext", "Find next", "F3", 1],
      ["editor.markdown.findPrevious", "Find previous", "Shift+F3", -1],
    ] as const
  ).map(([id, label, key, step]): Action => ({
    id,
    label,
    area: "Edit",
    keys: [key],
    when: "doc",
    docKind: "markdown",
    enabled: (c) => isMarkdownTab(c.target) && previewFindOpen(c.target!.id),
    run: (c) => {
      if (c.target) void stepPreviewFind(c.target.id, step);
    },
  })),
];

function pdfOf(c: ActionContext) {
  return c.target?.kind === "doc" && c.target.format === "pdf"
    ? pdfController(c.target.id)
    : undefined;
}

function slidesOf(c: ActionContext) {
  return c.target?.kind === "doc" && c.target.format === "slides"
    ? slidesController(c.target.id)
    : undefined;
}

// A deck's own view: zoom, the slide in view, the panes and find. The keys are those the same
// actions have in a PDF; a tab is one or the other.
const slideActions: Action[] = [
  ...(
    [
      [
        "slides.zoomIn",
        "Zoom in",
        ["Ctrl+=", "Ctrl+Plus", "Ctrl+Shift+Plus"],
        (c: SlidesController) => c.zoomIn(),
      ],
      ["slides.zoomOut", "Zoom out", ["Ctrl+-"], (c: SlidesController) => c.zoomOut()],
      ["slides.zoomFit", "Fit the slide", ["Ctrl+0"], (c: SlidesController) => c.zoomFit()],
    ] as const
  ).map(([id, label, keys, call]): Action => ({
    id,
    label,
    area: "View",
    keys: [...keys],
    when: "doc",
    docKind: "slides",
    inEditable: true,
    enabled: (c) => slidesOf(c) !== undefined,
    run: (c) => {
      const deck = slidesOf(c);
      if (deck) call(deck);
    },
  })),
  {
    id: "slides.strip.toggle",
    label: "Show or hide the slide list",
    area: "Panels",
    keys: ["Ctrl+Alt+5"],
    when: "doc",
    docKind: "slides",
    inEditable: true,
    enabled: (c) => slidesOf(c)?.canView() ?? false,
    run: (c) => slidesOf(c)?.toggleStrip(),
  },
  {
    id: "slides.notes.toggle",
    label: "Show or hide the speaker notes",
    area: "Panels",
    keys: ["Ctrl+Alt+6"],
    when: "doc",
    docKind: "slides",
    inEditable: true,
    enabled: (c) => slidesOf(c)?.canView() ?? false,
    run: (c) => slidesOf(c)?.toggleNotes(),
  },
  {
    id: "slides.grid",
    label: "Gridlines",
    area: "View",
    keys: ["Shift+F9"],
    when: "doc",
    docKind: "slides",
    inEditable: true,
    enabled: (c) => slidesOf(c)?.canView() ?? false,
    run: (c) => slidesOf(c)?.toggleGrid(),
  },
  {
    id: "slides.goToSlide",
    label: "Go to slide…",
    area: "Navigation",
    keys: ["Ctrl+G"],
    when: "doc",
    docKind: "slides",
    // Also from the text of a slide, which takes the keys while something on it is picked.
    inEditable: true,
    scope: "slide",
    enabled: (c) => slidesOf(c)?.canView() ?? false,
    run: (c) => slidesOf(c)?.askGoToSlide(),
  },
  // PageDown and PageUp are also taken by the slide itself, with the arrows, Home and End; these
  // put the step in the menu.
  {
    id: "slides.next",
    label: "Next slide",
    area: "Navigation",
    keys: [],
    when: "doc",
    docKind: "slides",
    enabled: (c) => slidesOf(c)?.canView() ?? false,
    run: (c) => slidesOf(c)?.step(1),
  },
  {
    id: "slides.previous",
    label: "Previous slide",
    area: "Navigation",
    keys: [],
    when: "doc",
    docKind: "slides",
    enabled: (c) => slidesOf(c)?.canView() ?? false,
    run: (c) => slidesOf(c)?.step(-1),
  },
  {
    id: "slides.find",
    label: "Find in the presentation",
    area: "Edit",
    keys: ["Ctrl+F"],
    when: "doc",
    docKind: "slides",
    // Also from the text of a slide, which takes the keys while something on it is picked.
    inEditable: true,
    scope: "slide",
    enabled: (c) => slidesOf(c)?.canView() ?? false,
    run: (c) => slidesOf(c)?.openFind(),
  },
  {
    id: "slides.findNext",
    label: "Find next",
    area: "Edit",
    keys: ["F3"],
    when: "doc",
    docKind: "slides",
    // Also from the text of a slide, which takes the keys while something on it is picked.
    inEditable: true,
    scope: "slide",
    enabled: (c) => slidesOf(c)?.canView() ?? false,
    run: (c) => slidesOf(c)?.findStep(1),
  },
  {
    id: "slides.findPrevious",
    label: "Find previous",
    area: "Edit",
    keys: ["Shift+F3"],
    when: "doc",
    docKind: "slides",
    // Also from the text of a slide, which takes the keys while something on it is picked.
    inEditable: true,
    scope: "slide",
    enabled: (c) => slidesOf(c)?.canView() ?? false,
    run: (c) => slidesOf(c)?.findStep(-1),
  },
  {
    id: "slides.exportPdf",
    label: "Export as PDF…",
    area: "File",
    keys: [],
    when: "doc",
    docKind: "slides",
    enabled: (c) => slidesOf(c)?.canView() ?? false,
    run: (c) => slidesOf(c)?.openOutput("pdf"),
  },
  {
    id: "slides.exportPictures",
    label: "Export as pictures…",
    area: "File",
    keys: [],
    when: "doc",
    docKind: "slides",
    enabled: (c) => slidesOf(c)?.canView() ?? false,
    run: (c) => slidesOf(c)?.openOutput("pictures"),
  },
  {
    id: "slides.print",
    label: "Print…",
    area: "File",
    keys: ["Ctrl+P"],
    when: "doc",
    docKind: "slides",
    inEditable: true,
    enabled: (c) => slidesOf(c)?.canView() ?? false,
    run: (c) => slidesOf(c)?.openOutput("print"),
  },
  {
    id: "slides.password",
    label: "Set password…",
    area: "File",
    keys: [],
    when: "doc",
    docKind: "slides",
    enabled: (c) => slidesOf(c)?.canEdit() ?? false,
    run: (c) => slidesOf(c)?.askPassword(),
  },
  {
    id: "slides.removePassword",
    label: "Remove password",
    area: "File",
    keys: [],
    when: "doc",
    docKind: "slides",
    enabled: (c) => {
      const deck = slidesOf(c);
      return !!deck && deck.canEdit() && deck.hasPassword();
    },
    run: (c) => slidesOf(c)?.removePassword(),
  },
  {
    id: "slides.reload",
    label: "Reload from disk",
    area: "File",
    keys: [],
    when: "doc",
    docKind: "slides",
    enabled: (c) => slidesOf(c)?.canReload() ?? false,
    run: (c) => slidesOf(c)?.reload(),
  },
];

function bookOf(c: ActionContext) {
  return c.target?.kind === "doc" && c.target.format === "epub"
    ? bookController(c.target.id)
    : undefined;
}

function bookAction(
  id: string,
  label: string,
  area: Action["area"],
  keys: string[],
  call: (book: BookController) => void,
  can: (book: BookController) => boolean = (book) => book.canView()
): Action {
  return {
    id: `epub.${id}`,
    label,
    area,
    keys,
    when: "doc",
    docKind: "epub",
    inEditable: true,
    scope: "book",
    enabled: (c) => {
      const book = bookOf(c);
      return book !== undefined && can(book);
    },
    run: (c) => {
      const book = bookOf(c);
      if (book) call(book);
    },
  };
}

// A book's own view: the size of its text, the chapter in view and the list of chapters. The
// keys are those the same actions have in a PDF and a deck.
const bookActions: Action[] = [
  bookAction(
    "edit",
    "Edit the book",
    "Edit",
    ["Ctrl+E"],
    (b) => b.toggleEditing(),
    (b) => b.canEdit()
  ),
  bookAction(
    "undo",
    "Undo",
    "Edit",
    ["Ctrl+Z"],
    (b) => b.undo(),
    (b) => b.canUndo()
  ),
  bookAction(
    "redo",
    "Redo",
    "Edit",
    ["Ctrl+Y", "Ctrl+Shift+Z"],
    (b) => b.redo(),
    (b) => b.canRedo()
  ),
  ...(
    [
      ["bold", "Bold", "Ctrl+B"],
      ["italic", "Italic", "Ctrl+I"],
      ["underline", "Underline", "Ctrl+U"],
      ["strike", "Strikethrough", "Ctrl+Shift+X"],
    ] as const
  ).map(([style, label, key]): Action => ({
    ...bookAction(
      `format.${style}`,
      label,
      "Edit",
      [key],
      (b) => b.format(style),
      (b) => b.canFormat()
    ),
    // Over the panel's Ctrl+B and the like while the caret is in the book's text.
    takesKey: (c, target) => onBookText(target) && (bookOf(c)?.typing() ?? false),
  })),
  ...([null, 1, 2, 3, 4, 5, 6] as const).map((level) =>
    bookAction(
      level === null ? "kind.paragraph" : `kind.heading${level}`,
      level === null ? "Paragraph" : `Heading ${level}`,
      "Edit",
      // Ctrl+Alt+5 shows the chapters.
      level !== null && level > 4 ? [] : [`Ctrl+Alt+${level ?? 0}`],
      (b) => b.setKind(level),
      (b) => b.typing()
    )
  ),
  bookAction("find", "Find in the book", "Edit", ["Ctrl+F"], (b) => b.openFind(false)),
  bookAction(
    "replace",
    "Replace in the book…",
    "Edit",
    ["Ctrl+H"],
    (b) => b.openFind(true),
    (b) => b.canEdit()
  ),
  bookAction("findNext", "Find next", "Edit", ["F3"], (b) => b.findStep(1)),
  bookAction("findPrevious", "Find previous", "Edit", ["Shift+F3"], (b) => b.findStep(-1)),
  bookAction(
    "chapter.add",
    "New chapter…",
    "Insert",
    [],
    (b) => b.addChapter(),
    (b) => b.editing()
  ),
  bookAction(
    "chapter.rename",
    "Rename the chapter…",
    "Edit",
    [],
    (b) => b.renameChapter(),
    (b) => b.editing()
  ),
  bookAction(
    "chapter.up",
    "Move the chapter up",
    "Edit",
    [],
    (b) => b.moveChapter(-1),
    (b) => b.canMoveChapter(-1)
  ),
  bookAction(
    "chapter.down",
    "Move the chapter down",
    "Edit",
    [],
    (b) => b.moveChapter(1),
    (b) => b.canMoveChapter(1)
  ),
  bookAction(
    "details",
    "Book details…",
    "Edit",
    [],
    (b) => b.details(),
    (b) => b.canEdit()
  ),
  bookAction(
    "chapter.delete",
    "Delete the chapter",
    "Edit",
    [],
    (b) => b.deleteChapter(),
    (b) => b.canDeleteChapter()
  ),
  bookAction("zoomIn", "Larger text", "View", ["Ctrl+=", "Ctrl+Plus", "Ctrl+Shift+Plus"], (b) =>
    b.zoomIn()
  ),
  bookAction("zoomOut", "Smaller text", "View", ["Ctrl+-"], (b) => b.zoomOut()),
  bookAction("zoomFit", "Text at its usual size", "View", ["Ctrl+0"], (b) => b.zoomReset()),
  bookAction("chapters.toggle", "Show or hide the chapters", "Panels", ["Ctrl+Alt+5"], (b) =>
    b.toggleChapters()
  ),
  bookAction(
    "next",
    "Next chapter",
    "Navigation",
    [],
    (b) => b.step(1),
    (b) => b.canStep(1)
  ),
  bookAction(
    "previous",
    "Previous chapter",
    "Navigation",
    [],
    (b) => b.step(-1),
    (b) => b.canStep(-1)
  ),
  bookAction(
    "reload",
    "Reload from disk",
    "File",
    [],
    (b) => b.reload(),
    (b) => b.canReload()
  ),
];

// Typing on a slide: what the text tools do, each in the menu. Those that change text act from
// the slide or from outside any field.
function slideText(
  id: string,
  label: string,
  keys: string[],
  call: (text: TextSession, deck: SlidesController) => void
): Action {
  return {
    id: `slides.text.${id}`,
    label,
    area: "Edit",
    keys,
    when: "doc",
    docKind: "slides",
    inEditable: true,
    scope: "slide",
    enabled: (c) => {
      const deck = slidesOf(c);
      return deck !== undefined && deck.canEdit() && deck.picked();
    },
    refusal: (c) => {
      const deck = slidesOf(c);
      if (!deck) return null;
      return deck.canEdit()
        ? "Click into the text of a slide first."
        : "This presentation is read-only.";
    },
    run: (c) => {
      const deck = slidesOf(c);
      const text = deck?.text();
      if (deck && text) call(text, deck);
    },
  };
}

// The panels and dialogs of a deck's rich content. Reading comments needs no file that can be
// written, so it is offered on a read-only deck as well.
function slideRich(
  view: RichView,
  label: string,
  area: Action["area"],
  keys: string[] = [],
  changes = false
): Action {
  return {
    id: `slides.rich.${view}`,
    label,
    area,
    keys,
    when: "doc",
    docKind: "slides",
    inEditable: true,
    scope: "slide",
    enabled: (c) => (changes ? slidesOf(c)?.canEdit() : slidesOf(c)?.canView()) ?? false,
    run: (c) => slidesOf(c)?.openRich(view),
  };
}

/** The fewest objects whose gaps can be made equal. */
const DISTRIBUTED_LEAST = 3;
/** Merging takes two shapes or more. */
const MERGED_LEAST = 2;

// What is done to objects picked whole; each is in the menu.
function slideObject(
  id: string,
  label: string,
  call: (session: TextSession) => void,
  holds: (session: TextSession) => boolean = (s) => s.chosenCount() > 0
): Action {
  return {
    id: `slides.object.${id}`,
    label,
    area: "Edit",
    keys: [],
    when: "doc",
    docKind: "slides",
    inEditable: true,
    scope: "slide",
    enabled: (c) => {
      const deck = slidesOf(c);
      const session = deck?.canEdit() ? deck.text() : null;
      return !!session && holds(session);
    },
    refusal: (c) => {
      const deck = slidesOf(c);
      if (!deck) return null;
      return deck.canEdit()
        ? "Pick an object on a slide first."
        : "This presentation is read-only.";
    },
    run: (c) => {
      const session = slidesOf(c)?.text();
      if (session) call(session);
    },
  };
}

// What puts something new on the slide in view, and the panel beside it; each is in the menu.
function slideInsert(
  id: string,
  label: string,
  call: (session: TextSession, deck: SlidesController) => void
): Action {
  return {
    id: `slides.insert.${id}`,
    label,
    area: "Insert",
    keys: [],
    when: "doc",
    docKind: "slides",
    inEditable: true,
    scope: "slide",
    enabled: (c) => {
      const deck = slidesOf(c);
      return deck !== undefined && deck.canEdit() && deck.text() !== null;
    },
    refusal: (c) => (slidesOf(c) ? "This presentation is read-only." : null),
    run: (c) => {
      const deck = slidesOf(c);
      const session = deck?.text();
      if (deck && session) call(session, deck);
    },
  };
}

// What is done to the table cell that holds the caret, or a block of cells; each is in the menu.
function slideTable(id: TableAction, label: string): Action {
  return {
    id: `slides.table.${id}`,
    label,
    area: "Edit",
    keys: [],
    when: "doc",
    docKind: "slides",
    inEditable: true,
    scope: "slide",
    enabled: (c) => {
      const deck = slidesOf(c);
      const cells = deck?.canEdit() ? deck.text()?.cellsInHand() : null;
      if (!cells) return false;
      return id !== "merge" || cells.rows * cells.columns > 1;
    },
    refusal: (c) => (slidesOf(c) ? "Click into a table cell first." : null),
    run: (c) => slidesOf(c)?.text()?.table(id),
  };
}

function slideHistory(
  id: "undo" | "redo",
  label: string,
  keys: string[],
  name: (deck: SlidesController) => string | null
): Action {
  return {
    id: `slides.${id}`,
    label,
    menuLabel: () => {
      const deck = slidesOf(currentContext());
      const what = deck ? name(deck) : null;
      return what ? `${label} ${STEP_NAMES[what] ?? what}` : label;
    },
    area: "Edit",
    keys,
    when: "doc",
    docKind: "slides",
    inEditable: true,
    scope: "slide",
    enabled: (c) => {
      const deck = slidesOf(c);
      return deck !== undefined && deck.canEdit() && name(deck) !== null;
    },
    run: (c) => slidesOf(c)?.text()?.[id](),
  };
}

/** The engine's names of the steps of undo, as the menu says them. */
const STEP_NAMES: Record<string, string> = {
  typing: "typing",
  delete: "deleting",
  newParagraph: "new paragraph",
  joinParagraphs: "joining paragraphs",
  textStyle: "text formatting",
  paragraphStyle: "paragraph formatting",
  list: "list formatting",
  link: "link",
  replaceAll: "replace all",
  formatPainter: "format painter",
  newSlide: "new slide",
  duplicateSlide: "duplicating",
  deleteSlide: "deleting slides",
  moveSlide: "moving slides",
  hideSlide: "hiding slides",
  layout: "layout",
  resetSlide: "resetting",
  section: "section",
  pasteSlides: "pasting slides",
  insertModel: "3D model",
  turnModel: "turning the model",
  slideSize: "slide size",
  background: "background",
  notes: "notes",
};

// What is done to slides as a whole: in the menu and on a right click in the slide list, where
// Delete, Ctrl+C, Ctrl+X, Ctrl+V and Ctrl with the arrows do the same.
function slideWhole(verb: SlideVerb, label: string, keys: string[] = []): Action {
  return {
    id: `slides.slide.${verb}`,
    label,
    area: verb === "new" ? "Insert" : "Edit",
    keys,
    when: "doc",
    docKind: "slides",
    inEditable: true,
    scope: "slide",
    enabled: (c) => slidesOf(c)?.canSlide(verb) ?? false,
    refusal: (c) => {
      const deck = slidesOf(c);
      if (!deck || verb !== "new") return null;
      return deck.canEdit() ? null : "This presentation is read-only.";
    },
    run: (c) => slidesOf(c)?.slide(verb),
  };
}

// The slide show, on PowerPoint's keys.
// Times each slide of a show, to set how long the slide stays.
const slideRehearse: Action = {
  id: "slides.show.rehearse",
  label: "Rehearse timings",
  area: "View",
  keys: [],
  when: "doc",
  docKind: "slides",
  inEditable: true,
  enabled: (c) => slidesOf(c)?.canEdit() ?? false,
  run: (c) => slidesOf(c)?.present("start", false, { rehearse: true }),
};

const slideCustomShows: Action = {
  id: "slides.show.custom",
  label: "Custom shows…",
  area: "View",
  keys: [],
  when: "doc",
  docKind: "slides",
  inEditable: true,
  enabled: (c) => slidesOf(c)?.canView() ?? false,
  run: (c) => slidesOf(c)?.openCustomShows(),
};

function slideShow(
  from: "start" | "current",
  label: string,
  keys: string[],
  presenter = false
): Action {
  return {
    id: `slides.show.${presenter ? "presenter" : from}`,
    label,
    area: "View",
    keys,
    when: "doc",
    docKind: "slides",
    inEditable: true,
    enabled: (c) => slidesOf(c)?.canView() ?? false,
    run: (c) => (presenter ? slidesOf(c)?.present(from, true) : slidesOf(c)?.present(from)),
  };
}

const slideTextActions: Action[] = [
  slideShow("start", "Slide show from the start", ["F5"]),
  slideShow("current", "Slide show from this slide", ["Shift+F5"]),
  slideShow("current", "Slide show with presenter view", ["Alt+F5"], true),
  slideCustomShows,
  slideRehearse,
  slideHistory("undo", "Undo", ["Ctrl+Z"], (d) => d.undoName()),
  slideHistory("redo", "Redo", ["Ctrl+Y", "Ctrl+Shift+Z"], (d) => d.redoName()),
  slideWhole("new", "New slide…", ["Ctrl+M"]),
  slideWhole("duplicate", "Duplicate slide"),
  slideWhole("delete", "Delete slide"),
  slideWhole("up", "Move slide up"),
  slideWhole("down", "Move slide down"),
  slideWhole("top", "Move slide to the start"),
  slideWhole("bottom", "Move slide to the end"),
  slideWhole("hide", "Hide or show slide"),
  slideWhole("layout", "Change layout…"),
  slideWhole("reset", "Reset slide"),
  slideWhole("copy", "Copy slide"),
  slideWhole("cut", "Cut slide"),
  slideWhole("paste", "Paste slides"),
  slideWhole("pasteSource", "Paste slides with their look"),
  slideWhole("section", "Add section here…"),
  slideWhole("renameSection", "Rename section…"),
  slideWhole("removeSection", "Remove section"),
  slideWhole("size", "Slide size…"),
  slideWhole("background", "Format background…"),
  slideObject("front", "Bring to front", (s) => s.order("front")),
  slideObject("forward", "Bring forward", (s) => s.order("forward")),
  slideObject("backward", "Send backward", (s) => s.order("backward")),
  slideObject("back", "Send to back", (s) => s.order("back")),
  slideObject("flipHorizontal", "Flip horizontally", (s) => s.flip(true)),
  slideObject("flipVertical", "Flip vertically", (s) => s.flip(false)),
  {
    ...slideObject(
      "cropShape",
      "Crop picture to shape…",
      () => undefined,
      (s) => s.holdsPicture()
    ),
    run: (c) => slidesOf(c)?.openCrop(),
  },
  slideObject(
    "editPoints",
    "Edit points",
    (s) => s.editPoints(),
    (s) => s.chosenCount() === 1
  ),
  slideObject(
    "addPoint",
    "Add a point before the pressed one",
    (s) => s.changePoint("addPoint"),
    (s) => s.holdsPoint()
  ),
  slideObject(
    "removePoint",
    "Remove the pressed point",
    (s) => s.changePoint("removePoint"),
    (s) => s.holdsPoint()
  ),
  ...(
    [
      ["left", "Align objects left"],
      ["centre", "Align objects center"],
      ["right", "Align objects right"],
      ["top", "Align objects top"],
      ["middle", "Align objects middle"],
      ["bottom", "Align objects bottom"],
    ] as const
  ).map(([edge, label]) => slideObject(`align.${edge}`, label, (s) => s.align(edge))),
  ...(
    [
      ["across", "Distribute horizontally", true],
      ["down", "Distribute vertically", false],
    ] as const
  ).map(([id, label, across]) =>
    slideObject(
      `distribute.${id}`,
      label,
      (s) => s.distribute(across),
      (s) => s.chosenCount() >= DISTRIBUTED_LEAST
    )
  ),
  ...(
    [
      ["union", "Union shapes"],
      ["combine", "Combine shapes"],
      ["fragment", "Fragment shapes"],
      ["intersect", "Intersect shapes"],
      ["subtract", "Subtract shapes"],
    ] as const
  ).map(([how, label]) =>
    slideObject(
      `merge.${how}`,
      label,
      (s) => s.merge(how),
      (s) => s.chosenCount() >= MERGED_LEAST
    )
  ),
  slideObject(
    "connect",
    "Connect the two objects",
    (s) => s.connect(),
    (s) => s.chosenCount() === 2
  ),
  slideInsert("textBox", "Insert text box", (s) => s.insertObject({ kind: "textBox" })),
  ...SHAPES.map(([preset, name]) =>
    slideInsert(`shape.${preset}`, `Insert ${name.toLowerCase()}`, (s) =>
      s.insertObject({ kind: "shape", preset })
    )
  ),
  slideInsert("gallery", "Insert shape…", (_, d) => d.openShapes()),
  slideInsert("line", "Insert line", (s) => s.insertObject({ kind: "line" })),
  slideInsert("picture", "Insert picture…", (s) => s.insertPicture()),
  slideInsert("media", "Insert video or audio…", (s) => s.insertMedia()),
  slideInsert("model", "Insert 3D model…", (s) => s.insertModel()),
  slideInsert("table", "Insert table…", (_, d) => d.openTable()),
  ...(
    [
      ["rowAbove", "Insert row above"],
      ["rowBelow", "Insert row below"],
      ["columnLeft", "Insert column left"],
      ["columnRight", "Insert column right"],
      ["deleteRow", "Delete row"],
      ["deleteColumn", "Delete column"],
      ["merge", "Merge cells"],
      ["split", "Split cell"],
      ["borders", "All borders"],
      ["noBorders", "No borders"],
      ["noFill", "No cell fill"],
    ] as const
  ).map(([id, label]) => slideTable(id, label)),
  slideInsert("panel", "Objects and format panel", (_, d) => d.togglePanel()),
  ...(
    [
      ["Left", -1, 0],
      ["Right", 1, 0],
      ["Up", 0, -1],
      ["Down", 0, 1],
    ] as const
  ).map(([way, up, right]) =>
    slideObject(
      `model.turn${way}`,
      `Turn 3D model ${way.toLowerCase()}`,
      (s) => s.turnModel(up * SPIN_STEP_DEG, right * SPIN_STEP_DEG),
      (s) => s.holdsModel()
    )
  ),
  slideRich("model", "3D model views…", "View", []),
  slideRich("macros", "Macros…", "View", ["Alt+F8"]),
  slideRich("comments", "Comments", "View", ["Ctrl+Alt+M"]),
  slideRich("equation", "Equation…", "Insert", ["Alt+="], true),
  slideRich("ink", "Draw with ink", "Insert", [], true),
  slideRich("master", "Master view and themes", "View", []),
  slideRich("media", "Playback of a video or sound…", "Insert", []),
  slideRich("captions", "Captions of a video or sound…", "Insert", []),
  slideRich("animation", "Transitions and animations", "View", ["Ctrl+Alt+A"]),
  slideRich("chart", "Chart…", "Insert", [], true),
  slideRich("diagram", "SmartArt…", "Insert", [], true),
  slideRich("headerFooter", "Header and footer…", "Insert", [], true),
  slideObject("copy", "Copy objects", (s) => s.copyObjects()),
  slideObject("cut", "Cut objects", (s) => s.cutObjects()),
  slideObject(
    "paste",
    "Paste objects",
    (s) => s.pasteObjects(),
    (s) => s.canPasteObjects()
  ),
  slideObject("duplicate", "Duplicate objects", (s) => s.duplicate()),
  slideObject(
    "group",
    "Group",
    (s) => s.group(),
    (s) => s.chosenCount() >= 2
  ),
  slideObject(
    "ungroup",
    "Ungroup",
    (s) => s.ungroup(),
    (s) => s.holdsGroup()
  ),
  slideObject(
    "all",
    "Select all the objects",
    (s) => s.selectObjects(),
    () => true
  ),
  slideText("selectAll", "Select all the text", [], (t) => t.selectAll()),
  // Ctrl+B is the left panel's (panel.left.toggle), except while typing in the text of a slide.
  {
    ...slideText("bold", "Bold", ["Ctrl+B"], (t) => t.toggle("bold")),
    takesKey: (c, target) => onSlideText(target) && (slidesOf(c)?.typing() ?? false),
  },
  slideText("italic", "Italic", ["Ctrl+I"], (t) => t.toggle("italic")),
  slideText("underline", "Underline", ["Ctrl+U"], (t) => t.toggle("underline")),
  slideText("strike", "Strikethrough", [], (t) => t.toggle("strike")),
  slideText("superscript", "Superscript", [], (t) => t.script("super")),
  slideText("subscript", "Subscript", [], (t) => t.script("sub")),
  slideText("baseline", "Neither superscript nor subscript", [], (t) => t.script("normal")),
  slideText("larger", "Increase font size", ["Ctrl+]", "Ctrl+Shift+>"], (t) => t.stepSize(1)),
  slideText("smaller", "Decrease font size", ["Ctrl+[", "Ctrl+Shift+<"], (t) => t.stepSize(-1)),
  slideText("font", "Font…", ["Ctrl+Shift+F"], (_, d) => d.focusTool("font")),
  slideText("size", "Font size…", ["Ctrl+Shift+P"], (_, d) => d.focusTool("size")),
  slideText("colour", "Text colour…", [], (_, d) => d.focusTool("colour")),
  slideText("highlight", "Highlight colour…", [], (_, d) => d.focusTool("highlight")),
  slideText("noHighlight", "Remove highlight", [], (t) => t.format({ highlight: "none" })),
  slideText("alignLeft", "Align left", ["Ctrl+L"], (t) => t.paragraph({ align: "left" })),
  slideText("alignCenter", "Center", ["Ctrl+E"], (t) => t.paragraph({ align: "center" })),
  slideText("alignRight", "Align right", ["Ctrl+R"], (t) => t.paragraph({ align: "right" })),
  slideText("justify", "Justify", ["Ctrl+J"], (t) => t.paragraph({ align: "justify" })),
  slideText("bullets", "Bullets", [], (t) => t.list("bullet")),
  slideText("numbering", "Numbering", [], (t) => t.list("numbered")),
  slideText("indent", "Increase list level", ["Alt+Shift+ArrowRight"], (t) => t.indent(1)),
  slideText("outdent", "Decrease list level", ["Alt+Shift+ArrowLeft"], (t) => t.indent(-1)),
  ...[100, 150, 200].map((percent) =>
    slideText(`spacing${percent}`, `Line spacing ${percent / 100}`, [], (t) =>
      t.paragraph({ line: { percent } })
    )
  ),
  slideText("copyFormat", "Copy formatting", ["Ctrl+Shift+C"], (t) => t.copyFormat()),
  slideText("pasteFormat", "Paste formatting", ["Ctrl+Shift+V"], (t) => t.pasteFormat()),
  slideText("link", "Link…", ["Ctrl+K"], (_, d) => d.openLink()),
  slideText("settings", "Spacing, capitals and lists…", [], (_, d) => d.openTextSettings()),
  slideText("unlink", "Remove link", [], (t) => t.link(null)),
  {
    id: "slides.replace",
    label: "Find and replace",
    area: "Edit",
    keys: ["Ctrl+H"],
    when: "doc",
    docKind: "slides",
    inEditable: true,
    scope: "slide",
    enabled: (c) => slidesOf(c)?.canEdit() ?? false,
    run: (c) => slidesOf(c)?.openReplace(),
  },
];

// The zoom keys: Ctrl+plus is Ctrl+= on a layout whose plus shares a key with =, and Ctrl+Shift
// plus on one that types it with Shift. The view takes them while a PDF is in front.
const pdfActions: Action[] = [
  {
    id: "pdf.zoomIn",
    label: "Zoom in",
    area: "View",
    keys: ["Ctrl+=", "Ctrl+Plus", "Ctrl+Shift+Plus"],
    when: "doc",
    docKind: "pdf",
    inEditable: true,
    enabled: (c) => pdfOf(c) !== undefined,
    run: (c) => pdfOf(c)?.zoomIn(),
  },
  {
    id: "pdf.zoomOut",
    label: "Zoom out",
    area: "View",
    keys: ["Ctrl+-"],
    when: "doc",
    docKind: "pdf",
    inEditable: true,
    enabled: (c) => pdfOf(c) !== undefined,
    run: (c) => pdfOf(c)?.zoomOut(),
  },
  {
    id: "pdf.zoomFit",
    label: "Fit width",
    area: "View",
    keys: ["Ctrl+0"],
    when: "doc",
    docKind: "pdf",
    inEditable: true,
    enabled: (c) => pdfOf(c) !== undefined,
    run: (c) => pdfOf(c)?.zoomFit(),
  },
  ...(
    [
      ["scroll", "Continuous scroll", "Ctrl+Alt+1"],
      ["single", "Single page", "Ctrl+Alt+2"],
      ["spread", "Two pages", "Ctrl+Alt+3"],
      ["grid", "Grid of pages", "Ctrl+Alt+4"],
    ] as const
  ).map(([layout, label, key]): Action => ({
    id: `pdf.layout.${layout}`,
    label,
    area: "View",
    keys: [key],
    when: "doc",
    docKind: "pdf",
    inEditable: true,
    checked: () => useViewSettings.getState().pdfLayout === layout,
    enabled: (c) => pdfOf(c) !== undefined,
    run: () => void setPdfLayout(layout),
  })),
  ...PANEL_IDS.map((id): Action => ({
    id: `pdf.panel.${id}.toggle`,
    label: `Collapse or expand ${PANEL_TITLES[id]}`,
    menuLabel: () => {
      const { side, collapsed } = useViewSettings.getState().pdfPanels[id];
      // The tools on a side keep their icons when folded, so what the key does there is hide
      // and show the names; a bar and the thumbnails fold away.
      if (id === "tools" && toolsForm(side, collapsed) !== "bar") {
        return collapsed ? "Show tool names" : "Hide tool names";
      }
      return `${collapsed ? "Expand" : "Collapse"} ${PANEL_TITLES[id]}`;
    },
    area: "Panels",
    keys: [id === "thumbnails" ? "Ctrl+Alt+5" : "Ctrl+Alt+6"],
    when: "doc",
    docKind: "pdf",
    inEditable: true,
    enabled: (c) => pdfOf(c) !== undefined,
    run: () => void togglePdfPanel(id),
  })),
  ...PANEL_IDS.flatMap((id) =>
    ALLOWED_SIDES[id].map((side): Action => ({
      id: `pdf.panel.${id}.move.${side}`,
      label: `Move ${PANEL_TITLES[id]} to the ${side}`,
      area: "Panels",
      keys: [],
      when: "doc",
      enabled: (c) =>
        pdfOf(c) !== undefined && useViewSettings.getState().pdfPanels[id].side !== side,
      run: () => void movePdfPanel(id, side),
    }))
  ),
  {
    id: "pdf.goToPage",
    label: "Go to page…",
    area: "Navigation",
    keys: ["Ctrl+G"],
    when: "doc",
    docKind: "pdf",
    enabled: (c) => pdfOf(c) !== undefined,
    run: (c) => pdfOf(c)?.askGoToPage(),
  },
  // Rotate turns the page in view; Rotate all turns every page and has no key. The edit keys
  // leave a field that has the focus (no `inEditable`) its own Ctrl+Z, Ctrl+Y and Ctrl+R.
  ...(
    [
      ["pdf.rotate.cw", "Rotate page clockwise", ["Ctrl+R"], 90, "page"],
      ["pdf.rotate.ccw", "Rotate page counterclockwise", ["Ctrl+Shift+R"], 270, "page"],
      ["pdf.rotateAll.cw", "Rotate all pages clockwise", [], 90, "all"],
      ["pdf.rotateAll.ccw", "Rotate all pages counterclockwise", [], 270, "all"],
    ] as const
  ).map(([id, label, keys, degrees, scope]): Action => ({
    id,
    label,
    area: "Edit",
    keys: [...keys],
    when: "doc",
    docKind: "pdf",
    enabled: (c) => pdfOf(c)?.canEdit() ?? false,
    run: (c) => pdfOf(c)?.rotate(degrees, scope),
  })),
  // The pages chosen in the thumbnail strip or the grid. None has a key: Delete in the strip and
  // the grid removes the chosen pages, and each has its menu entry.
  ...(
    [
      ["pdf.rotateSelection.cw", "Rotate chosen pages clockwise", 90],
      ["pdf.rotateSelection.ccw", "Rotate chosen pages counterclockwise", 270],
    ] as const
  ).map(([id, label, degrees]): Action => ({
    id,
    label,
    area: "Edit",
    keys: [],
    when: "doc",
    enabled: (c) => (pdfOf(c)?.canEdit() && pdfOf(c)?.hasPageSelection()) ?? false,
    run: (c) => pdfOf(c)?.rotate(degrees, "selection"),
  })),
  {
    id: "pdf.page.remove",
    label: "Remove chosen pages",
    area: "Edit",
    keys: [],
    when: "doc",
    enabled: (c) => (pdfOf(c)?.canEdit() && pdfOf(c)?.hasPageSelection()) ?? false,
    run: (c) => pdfOf(c)?.removeSelection(),
  },
  {
    id: "pdf.page.insertBlank",
    label: "Add blank pages…",
    area: "Edit",
    keys: [],
    when: "doc",
    docKind: "pdf",
    enabled: (c) => pdfOf(c)?.canEdit() ?? false,
    run: (c) => pdfOf(c)?.askBlankPages(),
  },
  {
    id: "pdf.merge",
    label: "Merge PDFs…",
    area: "File",
    keys: [],
    when: "doc",
    enabled: (c) => pdfOf(c)?.canPageFiles() ?? false,
    run: (c) => pdfOf(c)?.askMerge(),
  },
  {
    id: "pdf.extract",
    label: "Extract pages…",
    area: "File",
    keys: [],
    when: "doc",
    enabled: (c) => pdfOf(c)?.canPageFiles() ?? false,
    run: (c) => pdfOf(c)?.askExtract(),
  },
  {
    id: "pdf.split",
    label: "Split into files…",
    area: "File",
    keys: [],
    when: "doc",
    enabled: (c) => pdfOf(c)?.canPageFiles() ?? false,
    run: (c) => pdfOf(c)?.askSplit(),
  },
  {
    id: "pdf.saveCompacted",
    label: "Save a compacted copy…",
    area: "File",
    keys: [],
    when: "doc",
    enabled: (c) => pdfOf(c)?.canCompactedCopy() ?? false,
    run: (c) => pdfOf(c)?.askCompactedCopy(),
  },
  {
    id: "pdf.reload",
    label: "Reload from disk",
    area: "File",
    keys: [],
    when: "doc",
    docKind: "pdf",
    enabled: (c) => pdfOf(c)?.canReload() ?? false,
    run: (c) => pdfOf(c)?.askReload(),
  },
  // Copy and Select all leave a field that has the focus (no `inEditable`) its own.
  {
    id: "pdf.copy",
    label: "Copy",
    area: "Edit",
    keys: ["Ctrl+C"],
    when: "doc",
    enabled: (c) => pdfOf(c)?.hasSelection() ?? false,
    run: (c) => pdfOf(c)?.copySelection(),
  },
  {
    id: "pdf.selectAll",
    label: "Select all text on the page",
    area: "Edit",
    keys: ["Ctrl+A"],
    when: "doc",
    enabled: (c) => pdfOf(c)?.canSelectAll() ?? false,
    run: (c) => pdfOf(c)?.selectAll(),
  },
  // The keys of Find are not claimed from a field that has the focus (CodeMirror's own Ctrl+F
  // and F3); the find bar's field answers them itself.
  {
    id: "pdf.find",
    label: "Find in the document",
    area: "Edit",
    keys: ["Ctrl+F"],
    when: "doc",
    docKind: "pdf",
    enabled: (c) => pdfOf(c)?.canFind() ?? false,
    run: (c) => pdfOf(c)?.openFind(),
  },
  {
    id: "pdf.findNext",
    label: "Find next",
    area: "Edit",
    keys: ["F3"],
    when: "doc",
    docKind: "pdf",
    enabled: (c) => pdfOf(c)?.canFind() ?? false,
    run: (c) => pdfOf(c)?.findStep(1),
  },
  {
    id: "pdf.findPrevious",
    label: "Find previous",
    area: "Edit",
    keys: ["Shift+F3"],
    when: "doc",
    docKind: "pdf",
    enabled: (c) => pdfOf(c)?.canFind() ?? false,
    run: (c) => pdfOf(c)?.findStep(-1),
  },
  {
    id: "pdf.searchSelection",
    label: "Search for the selected text",
    area: "Edit",
    keys: [],
    when: "doc",
    enabled: (c) => pdfOf(c)?.hasSelection() ?? false,
    run: (c) => pdfOf(c)?.searchSelection(),
  },
  // Annotations. The tools are in hand until Select is chosen again (Escape ends only what is in progress). The
  // markup keys act on the selected text. Delete takes the picked annotation away; the strip and
  // the grid keep their own Delete for the pages chosen there, and the keys skip a press they
  // took.
  ...(
    [
      ["pdf.tool.select", "Select text and annotations", "select", "Ctrl+Alt+V"],
      ["pdf.tool.ink", "Draw with the pen", "ink", "Ctrl+Alt+I"],
      ["pdf.note.add", "Add or open a note", "note", "Ctrl+Alt+N"],
      ["pdf.tool.editText", "Edit text", "editText", "Ctrl+Alt+E"],
    ] as const
  ).map(([id, label, tool, key]): Action => ({
    id,
    label,
    area: "Edit",
    keys: [key],
    when: "doc",
    enabled: (c) =>
      tool === "select" ? pdfOf(c) !== undefined : (pdfOf(c)?.canAnnotate() ?? false),
    run: (c) => pdfOf(c)?.setTool(tool),
  })),
  ...(
    [
      ["pdf.markup.highlight", "Highlight the selected text", "highlight", "Ctrl+Shift+H"],
      ["pdf.markup.underline", "Underline the selected text", "underline", "Ctrl+Shift+U"],
      ["pdf.markup.strikeout", "Strike out the selected text", "strikeOut", "Ctrl+Shift+K"],
    ] as const
  ).map(([id, label, kind, key]): Action => ({
    id,
    label,
    area: "Edit",
    keys: [key],
    when: "doc",
    enabled: (c) => pdfOf(c)?.canMark() ?? false,
    run: (c) => pdfOf(c)?.mark(kind),
  })),
  {
    id: "pdf.annotation.delete",
    label: "Delete the picked annotation",
    area: "Edit",
    keys: ["Delete"],
    when: "doc",
    enabled: (c) => pdfOf(c)?.hasPickedAnnotation() ?? false,
    run: (c) => pdfOf(c)?.deletePicked(),
  },
  {
    id: "pdf.undo",
    label: "Undo",
    area: "Edit",
    keys: ["Ctrl+Z"],
    when: "doc",
    docKind: "pdf",
    enabled: (c) => pdfOf(c)?.canUndo() ?? false,
    run: (c) => pdfOf(c)?.undo(),
  },
  {
    id: "pdf.redo",
    label: "Redo",
    area: "Edit",
    keys: ["Ctrl+Y", "Ctrl+Shift+Z"],
    when: "doc",
    docKind: "pdf",
    enabled: (c) => pdfOf(c)?.canRedo() ?? false,
    run: (c) => pdfOf(c)?.redo(),
  },
];

actions.push(
  ...docActions,
  ...errorActions,
  ...markdownViewActions,
  ...markdownFindActions,
  ...pdfActions,
  ...slideActions,
  ...bookActions,
  ...slideTextActions,
  ...trashActions,
  ...placeActions,
  ...pinnedActions,
  ...hitActions
);

export function getAction(id: string): Action {
  const a = actions.find((x) => x.id === id);
  if (!a) throw new Error(`unknown action ${id}`);
  return a;
}

export function appliesTo(a: Action, tab: Tab | null): boolean {
  return (
    a.when === "any" ||
    a.when === "volume" ||
    a.when === "entry" ||
    a.when === "tree" ||
    a.when === "hit" ||
    a.when === tab?.kind ||
    (tab !== null && (a.alsoWhen?.includes(tab.kind) ?? false))
  );
}

export function isEnabled(a: Action, ctx: ActionContext): boolean {
  return appliesTo(a, ctx.target) && (a.enabled ? a.enabled(ctx) : true);
}

/** Runs the action if it applies and is enabled. Returns whether it ran. */
export function runAction(a: Action, ctx: ActionContext): boolean {
  if (!isEnabled(a, ctx)) return false;
  a.run(ctx);
  return true;
}

/** The actions that apply to a tab, grouped by area in table order. */
export function menuSections(tab: Tab | null): { title: string; actions: Action[] }[] {
  const sections: { title: string; actions: Action[] }[] = [];
  for (const a of actions.filter(
    (x) =>
      x.menu !== false &&
      x.when !== "volume" &&
      x.when !== "entry" &&
      x.when !== "tree" &&
      x.when !== "hit" &&
      appliesTo(x, tab) &&
      (!x.docKind || x.docKind === docKindOf(tab))
  )) {
    const s = sections.find((x) => x.title === a.area);
    if (s) s.actions.push(a);
    else sections.push({ title: a.area, actions: [a] });
  }
  return sections;
}

/** Two contexts collide when they are equal or either is "any". */
export function overlaps(a: Action["when"], b: Action["when"]): boolean {
  return a === b || a === "any" || b === "any";
}

/**
 * Whether `a` and `b` can apply to the same tab: their contexts collide and they are not for two
 * different kinds of document.
 */
export function actionsOverlap(a: Action, b: Action): boolean {
  // One that takes its key ahead of an action for any tab holds it beside that action.
  if ((a.takesKey && b.when === "any") || (b.takesKey && a.when === "any")) return false;
  if (a.docKind && b.docKind && a.docKind !== b.docKind) return false;
  return overlaps(a.when, b.when);
}

/** Every pair of actions that share a key in overlapping contexts, as "key: idA, idB". */
export function findDuplicateBindings(list: Action[] = actions): string[] {
  const out: string[] = [];
  list.forEach((a, i) => {
    for (const b of list.slice(i + 1)) {
      if (!actionsOverlap(a, b)) continue;
      for (const k of a.keys) {
        if (b.keys.includes(k)) out.push(`${k}: ${a.id}, ${b.id}`);
      }
    }
  });
  return out;
}

type KeyEvent = Pick<KeyboardEvent, "key" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">;

const format = withModifiers;

/** The key string for a keyboard event, in the table's format. */
export function eventToKey(e: KeyEvent): string {
  const key =
    e.key === "+"
      ? "Plus"
      : e.key === " "
        ? "Space"
        : e.key.length === 1
          ? e.key.toUpperCase()
          : e.key;
  return format(e, key);
}

/**
 * The key strings an event can match: what was typed, then, when the typed
 * character is not ASCII, the physical letter or digit. A Latin layout that
 * moved a letter (Dvorak) keeps only what it typed.
 */
export function candidateKeys(e: KeyEvent & Pick<KeyboardEvent, "code">): string[] {
  const typed = eventToKey(e);
  const nonAscii = [...e.key].length === 1 && e.key.charCodeAt(0) > 0x7f;
  const m = /^(?:Key([A-Z])|Digit([0-9]))$/.exec(e.code);
  if (!nonAscii || !m) return [typed];
  return [typed, format(e, (m[1] ?? m[2])!)];
}
