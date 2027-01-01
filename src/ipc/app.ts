// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { invoke, type WireError, type WireItemError } from "./invoke";
import { noteLaunch } from "./launches";
import type { WirePath } from "./wire-path";
import type { Density, Follow, KernAccent, OpId, ThemeMode } from "./kernkraft";

// One typed function per command of Kern's own backend (src-tauri/src:
// store_cmds.rs, windows.rs, session.rs, filemanager1.rs, default_apps.rs,
// clipboard.rs, dnd.rs, whats_new.rs), and one type per wire type it uses. These commands are not in a
// plugin, so they are invoked by their bare names.

// ---- settings, pins and recents (store.rs, store_cmds.rs) ----

export type ViewMode = "list" | "grid";

/** Which of the two new tabs Ctrl+T opens; the other is on Ctrl+Shift+T. */
export type NewTabDefault = "folder" | "current";
/** Which tab comes forward when the tab in front closes (store.rs TabAfterClose). */
export type TabAfterClose = "recent" | "neighbour";
export type PdfLayout = "scroll" | "single" | "spread" | "grid";
/** A panel beside an open PDF (store.rs PdfPanels). */
export type PdfPanelId = "thumbnails" | "tools";
/** The side of the document area a PDF panel sits on (store.rs PanelSide). */
export type PanelSide = "top" | "left" | "right" | "bottom";
/** Where one PDF panel sits and whether it is folded to its icons (store.rs PanelPlacement). */
export interface PanelPlacement {
  side: PanelSide;
  collapsed: boolean;
}
export type PdfPanels = Record<PdfPanelId, PanelPlacement>;

/** How the time of day is written in dates (store.rs TimeFormat): the system's way, 12-hour or 24-hour. */
export type TimeFormat = "system" | "12" | "24";

/**
 * The shape of the folder view's right-click menu (store.rs FolderMenu): the most used entries on
 * top with the rest in submenus, every group in a submenu, or every entry listed at once.
 */
export type FolderMenu = "standard" | "collapsed" | "expanded";

/** The two layouts of a window (store.rs LayoutKind). */
export type LayoutKind = "file_manager" | "editor";

/**
 * A column of the file manager layout, or a panel of the editor layout (store.rs Panel): `places`
 * is the left panel (in the editor layout the strip over the folder tree), `folder` the folder
 * area, `pinned` Pinned and Recent.
 */
export type Panel = "places" | "folder" | "pinned";

export interface Settings {
  theme_mode: ThemeMode;
  accent: KernAccent;
  follow: Follow;
  scan_roots: WirePath[];
  scan_documents: boolean;
  scan_downloads: boolean;
  /** The user's terminal command; null lets kernkraft pick one. */
  terminal: string | null;
  word_wrap: boolean;
  /** Whether the editor marks syntax errors (store.rs Settings::show_errors). */
  show_errors: boolean;
  /** Whether words a dictionary does not know are underlined (store.rs Settings::spelling). */
  spelling: boolean;
  /** The language tag spelling is checked in where the file names none. */
  spelling_language: string;
  /** The words the user added to the dictionary. */
  spelling_words: string[];
  /** The name written on the user's comments; empty until given (store.rs Settings::author_name). */
  author_name: string;
  /** Editor zoom factor, 0.25 to 5.0 (store.rs ZOOM_MIN, ZOOM_MAX). */
  editor_zoom: number;
  view_mode: ViewMode;
  show_hidden: boolean;
  /** Whether a single click opens an entry of the left panel; off means a double-click does (store.rs Settings::single_click_left). */
  single_click_left: boolean;
  /** The same for the right panel (pinned and recent). */
  single_click_right: boolean;
  /** The same for the centre of the file manager, list and grid. */
  single_click_centre: boolean;
  /** The same for the file rows of the tree in an editor window. */
  single_click_editor: boolean;
  /** Interface size in percent: 80, 90, 100, 110 or 125 (store.rs INTERFACE_SIZES). */
  interface_size: number;
  /** The layout of a window that has none remembered yet. */
  default_layout: LayoutKind;
  /** The file manager's three columns, left to right: each panel once (store.rs Settings::panel_order). */
  panel_order: Panel[];
  /** The editor layout's two panels, left to right around the editor: Places and Pinned, each once. */
  editor_panel_order: Panel[];
  /** The folder a new tab opens; null is Home. */
  new_tab_folder: WirePath | null;
  /** What Ctrl+T opens: the new tab folder, or the folder of the tab in front (store.rs NewTabDefault). */
  new_tab_default: NewTabDefault;
  /** Which tab comes forward when the tab in front closes: the tab used last, or the one beside it. */
  tab_after_close: TabAfterClose;
  /** The clock the time of day is shown in (store.rs Settings::time_format). */
  time_format: TimeFormat;
  /** The shape of the folder view's right-click menu (store.rs Settings::folder_menu). */
  folder_menu: FolderMenu;
  /** Whether that menu offers the actions of KDE service menus (store.rs Settings::service_menus). */
  service_menus: boolean;
  /** How every PDF is laid out (store.rs Settings::pdf_layout). */
  pdf_layout: PdfLayout;
  /** The pages in a row of the PDF grid layout, 1 to 12 (store.rs Settings::pdf_grid_across). */
  pdf_grid_across: number;
  /** Where the page thumbnails and the tools sit beside every PDF (store.rs Settings::pdf_panels). */
  pdf_panels: PdfPanels;
  /** Whether Kern writes the error log (store.rs Settings::error_log). */
  error_log: boolean;
}

/** The row density handed to the theme: Kern has one row height (store.rs THEME_DENSITY). */
export const THEME_DENSITY: Density = "cozy";

/** The keys settings_set takes. A `follow` patch may be partial. */
export type SettingsPatch = Partial<Omit<Settings, "follow">> & { follow?: Partial<Follow> };

export interface Pins {
  entries: WirePath[];
  /** The pinned folders that open as an editor window; each is also in `entries`. Absent when none. */
  editors?: WirePath[];
}

export interface RecentEntry {
  path: WirePath;
  /** Milliseconds since the Unix epoch. */
  opened_ms: number;
  /** A folder that was open as an editor window; absent for anything else. */
  as_editor?: boolean;
}

export interface Recents {
  entries: RecentEntry[];
}

export interface CorruptReport {
  /** The file's name, for example pins.json. */
  file: string;
  /** Where the unreadable file now is. */
  moved_to: WirePath | null;
  /** The settings field that did not parse. */
  field: string | null;
  reason: string;
}

export interface PruneReport {
  pins_removed: WirePath[];
  recents_removed: WirePath[];
  /** The pins were left as they were: they changed every time they were looked at. */
  pins_skipped: boolean;
  /** As pins_skipped, for the recents. */
  recents_skipped: boolean;
  errors: WireItemError[];
  corrupt: CorruptReport[];
  pins: Pins;
  recents: Recents;
}

export const settingsGet = () => invoke<Settings>("settings_get");
export const settingsSet = (patch: SettingsPatch) => invoke<Settings>("settings_set", { patch });
/** How the main window is laid out, as stored (store.rs WindowLayout, layout.json). */
export interface WindowLayout {
  /** Width of the editor layout's left column in pixels, 180 to 640 (store.rs LEFT_WIDTH_MIN, LEFT_WIDTH_MAX). */
  left_width: number;
  left_open: boolean;
  /** Width of the Pinned and Recent panel in pixels, 180 to 640 (store.rs RIGHT_WIDTH_MIN, RIGHT_WIDTH_MAX). */
  right_width: number;
  /** The folder the tree is rooted at; null until it is set. */
  tree_root: WirePath | null;
}

/** The keys layout_set takes. */
export type WindowLayoutPatch = Partial<WindowLayout>;

export const layoutGet = () => invoke<WindowLayout>("layout_get");
/** Stores a change to the main window's layout; only the main window may. */
export const layoutSet = (patch: WindowLayoutPatch) =>
  invoke<WindowLayout>("layout_set", { patch });
export const pinsGet = () => invoke<Pins>("pins_get");
/** Pins `path`; `asEditor` marks it to open as an editor window. */
export const pin = (path: WirePath, asEditor = false) => invoke<Pins>("pin", { path, asEditor });
/** Marks the pinned `path` to open as an editor window, or as a folder. */
export const pinEditorSet = (path: WirePath, on: boolean) =>
  invoke<Pins>("pin_editor_set", { path, on });
export const unpin = (path: WirePath) => invoke<Pins>("unpin", { path });
export const pinsReorder = (paths: WirePath[]) => invoke<Pins>("pins_reorder", { paths });
/** Unpins everything; only the Settings window may. */
export const pinsClear = () => invoke<Pins>("pins_clear");
/** The keys and mouse buttons the user bound to actions (store.rs Binds, binds.json). */
export interface Binds {
  /** An action id to its binds, replacing the action's defaults; an empty list leaves it unbound. */
  binds: Record<string, string[]>;
}

/** An action id to its new list of binds, or null to give the action back its defaults. */
export type BindsPatch = Record<string, string[] | null>;

export const bindsGet = () => invoke<Binds>("binds_get");
/** Sets the binds of some actions and resets others; only the Settings window may. */
export const bindsSet = (patch: BindsPatch) => invoke<Binds>("binds_set", { patch });
/** Deletes every bind of the user's; only the Settings window may. */
export const bindsClear = () => invoke<Binds>("binds_clear");
export const recentsGet = () => invoke<Recents>("recents_get");
/** Records `path` as opened now; `asEditor` for a folder open as an editor window. */
export const recentTouch = (path: WirePath, asEditor = false) =>
  invoke<Recents>("recent_touch", { path, asEditor });
export const recentRemove = (path: WirePath) => invoke<Recents>("recent_remove", { path });
/** Empties the recents; only the Settings window may. */
export const recentsClear = () => invoke<Recents>("recents_clear");
/** Where the user was in a document and how it was shown (store.rs Place, places.json). */
export interface Place {
  text?: {
    /** The line at the top of the view, from 1; 12.25 is a quarter of the way through line 12. */
    top: number;
    /** The cursor's line, from 1. */
    line: number;
    /** The UTF-16 units before the cursor on its line. */
    column: number;
  };
  /** The source line at the top of a Markdown file's preview, counted as `text.top`. */
  preview_top?: number;
  markdown_view?: "edit" | "preview" | "split";
  pdf?: {
    /** The page in view, from 0. */
    page: number;
    /** How far down the page's row the top of the view was, 0 to 1. */
    down: number;
    /** The zoom as a factor; null fits the width. */
    zoom: number | null;
  };
  slides?: {
    /** The slide in view, by the id the deck gives it. */
    slide: number;
    /** The zoom as a factor; null fits the slide. */
    zoom: number | null;
  };
  book?: {
    /** The chapter in view, by the id the book gives it. */
    chapter: string;
    /** The first block of it in view, from 0. */
    block: number;
    /** The zoom as a factor of the text size. */
    zoom: number;
  };
}

/** The place kept for the document at `path`, or null. */
export const placeGet = (path: WirePath) => invoke<Place | null>("place_get", { path });
/** Keeps the parts `place` has; the others stay as they were. */
export const placePut = (path: WirePath, place: Place) =>
  invoke<void>("place_put", { path, place });
export const prune = () => invoke<PruneReport>("prune");
export const storeErrorsTake = () => invoke<CorruptReport[]>("store_errors_take");
/** Adds a line to the error log (error_log.rs): `source` is a short name for where it came from. */
export const errorLogAppend = (source: string, message: string) =>
  invoke<void>("log_error", { source, message });

// ---- which file a path leads to (identity.rs) ----

/**
 * What a path leads to after links are followed: the device and inode as decimal strings (an inode
 * can exceed what a JSON number holds exactly), or why it could not be looked at.
 */
export type FileIdentity =
  { state: "known"; dev: string; ino: string } | { state: "failed"; error: WireError };

/** The identity of each path, in order; two paths with the same identity are one file or folder. */
export const fileIdentity = (paths: WirePath[]) =>
  invoke<FileIdentity[]>("file_identity", { paths });

// ---- starting a copy or a move for a dropped file (dnd.rs) ----

/**
 * Starts a copy or a move of `sources` into the folder `dest` and returns the operation's id, as
 * `startOp` does for those two kinds. It is the one an editor window is granted: it takes no
 * other kind, so the window cannot delete for good or empty the Trash.
 */
export const dropStartOp = (kind: "copy" | "move", sources: WirePath[], dest: WirePath) =>
  invoke<OpId>("drop_start_op", { kind, sources, dest });

/**
 * Moves `sources` to the Trash or deletes them for good, and nothing else: the command an editor
 * window is granted in place of start_op, which can also empty the Trash.
 */
export const removeStartOp = (kind: "trash" | "delete", sources: WirePath[]) =>
  invoke<OpId>("remove_start_op", { kind, sources });

// ---- where a symbolic link points (identity.rs) ----

/**
 * The path a symbolic link leads to: its contents read, through a chain of links when the target
 * is itself one, a relative one taken from the folder of the link that holds it. The path is not
 * looked at further, so it may be one that is not there (a link to nothing). Reads, never writes.
 */
export const linkTarget = (path: WirePath) => invoke<WirePath>("link_target", { path });

// ---- windows and opening (windows.rs, open.rs) ----

export type Origin = "inside" | "outside";
export type Gesture = "default" | "new_window" | "kern";

/** Where a document is open: a tab of a window (the main window or an editor window), or a window of its own. */
export type Location =
  | { kind: "tab"; window: string; tab_id: string }
  | { kind: "window"; label: string }
  /** A text file routed to a tab of `window` that has not registered yet: held for that window. */
  | { kind: "opening"; window: string };

/** How a path stands against the open documents, for one place that holds a document (windows.rs doc_open_elsewhere). */
export type Held =
  { state: "free" } | { state: "own" } | { state: "elsewhere"; location: Location };

/** `moving`: open elsewhere and asked for from an editor window, so it is being handed there. */
export type OpenAction =
  "folder_tab" | "doc_tab" | "doc_window" | "focus" | "moving" | "default_app" | "failed";

export interface OpenOutcome {
  path: WirePath;
  action: OpenAction;
  location: Location | null;
  /** Why the path did not open: set only with `failed`. */
  error: WireError | null;
  /**
   * Something to know about a path that did open. The backend also shows it in the window that
   * holds the file (kern://open-error), so a caller has nothing to show for it.
   */
  warning: WireError | null;
}

/**
 * How a document tab shows its file. Absent means text; the backend names the format when it
 * routes the file (windows.rs DocFormat) and the session keeps it.
 */
export type DocFormat = "pdf" | "slides" | "epub";

/** What a window is told to do, on kern://open. */
export type Directive =
  | { kind: "folder_tab"; path: WirePath }
  | { kind: "doc_tab"; path: WirePath; format?: DocFormat }
  | { kind: "load_doc"; path: WirePath; format?: DocFormat; text_state?: unknown; ack?: boolean }
  | { kind: "editor_root"; path: WirePath }
  | { kind: "home_tab" }
  | { kind: "focus_tab"; tab_id: string }
  /** Give the document open here at `path` to editor window `to` (handTo in shell/move-doc.ts). */
  | { kind: "hand_to"; path: WirePath; to: string }
  /** For the Settings window: bring this category into view. */
  | { kind: "settings_section"; section: string }
  /** Open these tabs in order and bring tab `active` to the front (a window opened again). */
  | { kind: "restore"; tabs: SessionTab[]; active: number | null };

// ---- the windows kept for the next launch (session.rs) ----

/** A tab as session.json keeps it (store.rs SessionTab). */
export type SessionTab =
  | { kind: "folder"; path: WirePath }
  | { kind: "doc"; path: WirePath; format?: DocFormat }
  | { kind: "trash" }
  | { kind: "documents" };

/**
 * Keeps the calling window's tabs for the next launch: `tabs` in order, `active` the index of the
 * one in front, `root` an editor window's folder (null for any other window).
 */
export const sessionPut = (root: WirePath | null, tabs: SessionTab[], active: number | null) =>
  invoke<void>("session_put", { root, tabs, active });
/** How many windows of the last run can be opened again (main window only); 0 when none. */
export const sessionClosedGet = () => invoke<number>("session_closed_get");
/** Opens the windows of the last run again and drops the set (main window only). */
export const sessionRestoreClosed = () => invoke<void>("session_restore_closed");
/** Drops the windows of the last run unopened (main window only). */
export const sessionClosedDismiss = () => invoke<void>("session_closed_dismiss");

/** An event queued for a window that was not listening yet. */
export interface Queued {
  event: string;
  payload: unknown;
}

/** Opens files where they belong: a file that is not Kern's goes to its application. */
export const openPaths = (paths: WirePath[], origin: Origin, gesture: Gesture = "default") => {
  noteLaunch();
  return invoke<OpenOutcome[]>("open_paths", { paths, origin, gesture });
};

/**
 * Registers `path` as open at `location`, a place of the calling window. `adoptingFrom` names the
 * document window whose move Home this tab is the result of: the backend refuses the registration
 * (AdoptionOver) once it has taken that move back.
 */
export const docOpened = (path: WirePath, location: Location, adoptingFrom?: string) =>
  invoke<void>("doc_opened", { path, location, adoptingFrom: adoptingFrom ?? null });

/**
 * Releases `path` at `location`. With `tabClosed` the tab itself is gone, and everything the
 * backend holds at it goes too, whatever its path (a Save As target whose save was still on its way).
 */
export const docClosed = (path: WirePath, location: Location, tabClosed?: boolean) =>
  invoke<void>("doc_closed", { path, location, tabClosed: tabClosed ?? null });

/** A file renamed or moved inside Kern: the path it had and the path it has. */
export interface MovedPair {
  from: WirePath;
  to: WirePath;
}

/**
 * Tells the backend that files were renamed or moved inside Kern. Every open document at a `from`,
 * or under it for a folder, is registered under its new path and its window is told
 * (`EVENT_DOC_MOVED`). `kept` lists the documents not moved because their new path is open
 * already; their windows are told that instead (`EVENT_DOC_MOVED_ONTO_OPEN`). `places` says why
 * the kept places did not move, and `untold` why a window was not told; null when all went well.
 */
export const docMoved = (pairs: MovedPair[]) =>
  invoke<{ kept: WirePath[]; places: WireError | null; untold: WireError | null }>("doc_moved", {
    pairs,
  });

/**
 * Whether `path`, by any name, is open in a place other than `own`; Save As asks before it writes.
 * With `reserve`, a path found free is held for `own` in the same step; let it go with `docClosed`
 * when nothing is written.
 */
export const docOpenElsewhere = (path: WirePath, own: Location, reserve = false) =>
  invoke<Held>("doc_open_elsewhere", { path, own, reserve });

/** Hands over, once, what was queued for the calling window. */
export const openPendingTake = () => invoke<Queued[]>("open_pending_take");

/**
 * Detaches a document tab into its own window; resolves to the window label once that window
 * holds the document and has registered it. Rejects (DetachRefused, DetachTimeout) when it does
 * not, and the tab keeps the document.
 */
export const detachDoc = (tabId: string, path: WirePath, textState?: unknown, format?: DocFormat) =>
  invoke<string>("detach_doc", { tabId, path, textState: textState ?? null, format });

export const moveDocToMain = (label: string, textState?: unknown, format?: DocFormat) =>
  invoke<void>("move_doc_to_main", { label, textState: textState ?? null, format });

/**
 * Gives the document this window holds at `path` (tab `tabId`, or a document window's own with
 * null) to editor window `to`; resolves once `to` holds it. A document window is then closed.
 */
export const handDoc = (
  tabId: string | null,
  path: WirePath,
  textState: unknown,
  to: string,
  format?: DocFormat
) => invoke<void>("hand_doc", { tabId, path, textState: textState ?? null, to, format });

/** This window could not give `path` to editor window `to`: `to` is told why and this window comes forward. */
export const handRefused = (path: WirePath, to: string, reason: string) =>
  invoke<void>("hand_refused", { path, to, reason });

/** A document window holds the document a tab was moved to it with, and has registered it. */
export const detached = (label: string) => invoke<void>("detached", { label });

/** A document window will not take the document a tab was moved to it with. */
export const refuseDetach = (label: string, reason: string) =>
  invoke<void>("refuse_detach", { label, reason });

/** Opens an editor window rooted at the folder `root`; resolves to its label. */
export const openEditor = (root: WirePath) => invoke<string>("open_editor", { root });

/** Main acknowledges that it took the document of window `label`. */
export const adopted = (label: string) => invoke<void>("adopted", { label });

/** Main will not take the document of window `label`; the move there ends with `reason`. */
export const refuseAdoption = (label: string, reason: string) =>
  invoke<void>("refuse_adoption", { label, reason });

/**
 * Opens the Settings window, or brings it forward, at `section` (a category: "about") when given.
 * Any Kern window may ask.
 */
export const openSettings = (section?: string) =>
  invoke<void>("open_settings", { section: section ?? null });

/** The Settings window asks every window to close, then Kern starts again (restart.rs). */
export const restartRequest = () => invoke<void>("restart_request");

/** A window asked to close for a restart stays open: the restart is off. */
export const restartAbandon = () => invoke<void>("restart_abandon");

/** Closes the calling window, after the user's save, discard or cancel choice. */
export const confirmClose = () => invoke<void>("confirm_close");

// ---- file manager integration ----

export interface Fm1Status {
  owned: boolean;
  owner: string | null;
  reason: string | null;
}

export const fm1Status = () => invoke<Fm1Status>("fm1_status");
/** Shows each path selected in a folder tab of the main window; resolves to the problems met. */
export const showInFolder = (paths: WirePath[]) => invoke<WireError[]>("show_in_folder", { paths });
// ---- default applications (default_apps.rs) ----

export type DefaultAppsGroup = "folders" | "pdf" | "slides" | "books" | "text";
export interface DefaultApp {
  /** The desktop file ID. */
  id: string;
  name: string;
}
export interface DefaultAppsSlot {
  current: DefaultApp | null;
  /** Some type of the group opens in another application than `current`. */
  mixed: boolean;
  choices: DefaultApp[];
}
/** An association file that could not be read, so what is shown leaves it out. */
export interface UnreadableList {
  /** The file, the line where there is one, and what is wrong. */
  why: string;
  /** One of the person's own: no default is changed while it cannot be read. */
  own: boolean;
}
export type DefaultAppsOverview = Record<DefaultAppsGroup, DefaultAppsSlot> & {
  unreadable: UnreadableList[];
};
export interface DefaultAppsTypes {
  unreadable: UnreadableList[];
  apps: DefaultApp[];
  rows: {
    mime: string;
    current: string | null;
    handled: boolean;
    choices: string[];
  }[];
}
export interface DefaultAppsChanged {
  /** The types for which another default still stands. */
  not_taken: string[];
  /**
   * When the folder default changed, why the file that lets other applications start Kern to
   * show a folder could not be written (Kern chosen) or removed (another application chosen).
   * The default changed either way.
   */
  fm_service: WireError | null;
}

export const defaultAppsOverview = () => invoke<DefaultAppsOverview>("default_apps_overview");
export const defaultAppsTypes = () => invoke<DefaultAppsTypes>("default_apps_types");
export const defaultAppsReplaced = (group: DefaultAppsGroup, id: string) =>
  invoke<number>("default_apps_replaced", { group, id });
export const defaultAppsSetGroup = (group: DefaultAppsGroup, id: string) =>
  invoke<DefaultAppsChanged>("default_apps_set_group", { group, id });
export const defaultAppsSetType = (mime: string, id: string) =>
  invoke<DefaultAppsChanged>("default_apps_set_type", { mime, id });
/** Before Kern is made the default of `mime` another way, so it can be given back. */
export const defaultAppsRecord = (mime: string, id: string) =>
  invoke<void>("default_apps_record", { mime, id });

// ---- what's new (whats_new.rs) ----

/** The newest version whose changes were shown; null for a user from before it was kept. */
export interface WhatsNew {
  previous: string | null;
}

export const whatsNewGet = () => invoke<WhatsNew>("whats_new_get");
export const whatsNewSeen = (version: string) => invoke<void>("whats_new_seen", { version });

// ---- clipboard and drag-and-drop (clipboard.rs, dnd.rs) ----

export type ClipOp = "copy" | "cut";

export interface ClipContents {
  op: ClipOp;
  paths: WirePath[];
}

/** One of GDK's drag actions, by name. */
export type DragAction = "copy" | "move" | "link" | "ask";

/**
 * A drop from another application, on kern://drop (src-tauri/src/dnd.rs). `position` is where the
 * pointer was and `view` the size of the webview, both in the webview's own units, so a point in
 * CSS pixels is `position` times the page's size over `view`, whatever the interface size.
 * `offered` is what the other application allows. `modifier` is `copy` or `move` when the user
 * chose it with a modifier key during the drag (the action the window system selected was not the
 * one Kern showed), else null. `drag` names the drag, as in the events before the drop.
 */
export interface DropPayload {
  paths: WirePath[];
  position: { x: number; y: number };
  view: { width: number; height: number };
  offered: DragAction[];
  modifier: "copy" | "move" | null;
  drag: number;
}

/** kern://drop-refused: Kern declined a drop and says why. */
export interface DropRefused {
  drag: number;
  reason: string;
}

/** kern://drag-over: the pointer of a drag from another application, at most every 50 ms. Same units as a drop. */
export interface DragOver {
  drag: number;
  position: { x: number; y: number };
  view: { width: number; height: number };
}

/** kern://drag-files: the files of the drag have been read. */
export interface DragFiles {
  drag: number;
  paths: WirePath[];
}

/** kern://drag-refusal: why Kern declines the drag now, or null when it does not. */
export interface DragRefusal {
  drag: number;
  refusal: string | null;
}

/** kern://drag-leave: the pointer left the window (a drop may follow). */
export interface DragLeave {
  drag: number;
}

/** What the page tells the backend about where a drag's pointer is: over a folder that takes the files, or why there is none. */
export type DragTarget =
  | { state: "folder"; path: WirePath }
  /** The document area of an editor window: the files are opened, not put in a folder. */
  | { state: "open" }
  | { state: "refused"; reason: string };

export const clipSet = (op: ClipOp, paths: WirePath[]) => invoke<void>("clip_set", { op, paths });
export const clipText = (text: string) => invoke<void>("clip_text", { text });
export const clipGet = () => invoke<ClipContents | null>("clip_get");
/**
 * Pastes the picture on the clipboard (a screenshot, an image copied in a browser) into `dest` as
 * a new file, `Pasted image <date> <time>.<ext>`; resolves to its path, or null when the clipboard
 * holds no picture. The bytes stay on the Rust side. Undone as a created file is.
 */
export const clipPasteImage = (dest: WirePath) =>
  invoke<WirePath | null>("clip_paste_image", { dest });
/** Clears the clipboard only if it still holds exactly this operation on exactly these paths; resolves to whether it did. */
export const clipClearIf = (op: ClipOp, paths: WirePath[]) =>
  invoke<boolean>("clip_clear_if", { op, paths });

// The system's file chooser (pick.rs).
// For the PDF operations that name files. Each answers null when the chooser is closed. The chooser
// may offer to replace a file; the operation that writes still refuses one that exists.

/** Asks for one or more PDF files, starting in `folder`. */
export const pickPdfs = (title: string, folder?: WirePath) =>
  invoke<WirePath[] | null>("pick_pdfs", { title, folder: folder ?? null });
/** A chosen picture and its size in pixels. */
export interface PickedPicture {
  path: WirePath;
  width: number;
  height: number;
}
/** Asks for a picture to put on a slide. */
export const pickPicture = (title: string) =>
  invoke<PickedPicture | null>("pick_picture", { title });

/** The clipboard's picture, staged in a file until {@link pastePictureDiscard}; null without one. */
export const pastePictureStage = () => invoke<PickedPicture | null>("paste_picture_stage");

export const pastePictureDiscard = (path: WirePath) =>
  invoke<void>("paste_picture_discard", { path });

export const pictureSize = (path: WirePath) => invoke<PickedPicture>("picture_size", { path });
/** Asks for a folder, starting in `folder`. */
export const pickFolder = (title: string, folder?: WirePath) =>
  invoke<WirePath | null>("pick_folder", { title, folder: folder ?? null });
/** Asks where to write a PDF, starting in `folder` with the name `fileName`. */
export const pickSavePdf = (title: string, folder?: WirePath, fileName?: string) =>
  invoke<WirePath | null>("pick_save_pdf", {
    title,
    folder: folder ?? null,
    fileName: fileName ?? null,
  });

/** Asks where to write a file of any kind, offering the name `fileName`. */
export const pickSaveFile = (title: string, fileName: string) =>
  invoke<WirePath | null>("pick_save_file", { title, fileName });

/** A compacted copy of an open PDF that waits to be saved; the sizes are in bytes. */
export interface CompactedCopy {
  id: number;
  /** The size of the document's file now; null when it cannot be read, as after it was deleted. */
  before: number | null;
  after: number;
}
/**
 * Makes a compacted copy of the open PDF `handle`, whose file is `path`, with its unsaved changes.
 * `job` is a number pdfCancelJob takes. The copy waits until it is saved or discarded.
 */
export const compactStage = (handle: number, path: WirePath, job: number) =>
  invoke<CompactedCopy>("compact_stage", { handle, path, job });
/** Writes copy `id` to `out`, never over a file (`Exists`, and the copy still waits). */
export const compactSave = (id: number, out: WirePath) => invoke<null>("compact_save", { id, out });
export const compactDiscard = (id: number) => invoke<null>("compact_discard", { id });

/** What a relative link of a document leads to: a file Kern opens, or why it opens none. */
export type LinkedFile =
  | { state: "file"; path: WirePath }
  | { state: "folder" }
  | { state: "other_type" }
  | { state: "missing" };
/** What `link`, a decoded relative path in `document`, leads to from that document's folder. */
export const linkedFile = (document: WirePath, link: string) =>
  invoke<LinkedFile>("linked_file", { document, link });
/** Asks for a heading of the open document `path`, in whichever window shows it. */
export const headingAsk = (path: WirePath, heading: string) =>
  invoke<null>("heading_ask", { path, heading });
/** The heading asked for in `path`, given once; null for none. */
export const headingTake = (path: WirePath) => invoke<string | null>("heading_take", { path });

export const dragOut = (paths: WirePath[]) => invoke<void>("drag_out", { paths });
/** Answers kern://drag-over: the backend then shows the pointer what Kern will do at that place. */
export const dndTarget = (drag: number, target: DragTarget) =>
  invoke<void>("dnd_target", { drag, target });
