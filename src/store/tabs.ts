// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { create } from "zustand";
import { displayPath, parent, pathKey, type DocFormat, type WirePath } from "../ipc";
import type { HandedDoc } from "../editor/handed-doc";
import type { MarkdownView } from "../editor/markdown-view";
import { useViewSettings } from "../files/view-settings";

// Tabs sit above the panels, a file opens as a document tab, and a file already open is
// focused, never opened twice.
export type FolderTab = {
  id: string;
  kind: "folder";
  /** Always history[cursor]. */
  path: WirePath;
  history: WirePath[];
  cursor: number;
};
export type DocTab = {
  id: string;
  kind: "doc";
  path: WirePath;
  dirty: boolean;
  /** How the tab shows its file; absent means text. */
  format?: DocFormat;
  /** The document as another window handed it over, which the editor starts from. */
  handed?: HandedDoc;
  /** How a Markdown file is shown; absent means the default view (markdown-view.ts). */
  markdownView?: MarkdownView;
  /** Registered with the backend as open in this tab before the tab opened (an adopted document). */
  registered?: boolean;
  /**
   * A tab of another window is being moved into this window (document windows): the window answers
   * the backend once it holds the document and has registered it, and the other tab closes only then.
   */
  awaitingAck?: boolean;
};
/**
 * The Trash. A place of its own rather than a folder: it lists the
 * home trash and the trashes of the mounted volumes, so it has no path and no
 * history to step through. There is at most one (nothing opens twice).
 */
export type TrashTab = { id: string; kind: "trash" };
/**
 * Every document under the folders the settings name, found by
 * a walk. Like the Trash a place of its own, with no path, and at most one.
 */
export type DocumentsTab = { id: string; kind: "documents" };
/** Kern's settings: a place of its own, at most one. */
export type Tab = FolderTab | DocTab | TrashTab | DocumentsTab;
/** A tab that shows a place of Kern's own (the Trash, the Library, Settings), not a folder or a document. */
export type PlaceTab = TrashTab | DocumentsTab;

export function isPlaceTab(tab: Tab | null | undefined): tab is PlaceTab {
  return tab?.kind === "trash" || tab?.kind === "documents";
}

/**
 * What a folder tab's view keeps while another tab is shown: the scroll
 * offset, the selection and the cursor. Items are named by pathKey, so
 * they are found again whatever order the listing comes back in. `pathKey` is
 * the folder it was taken in; it is applied to that folder only.
 */
export interface FolderViewState {
  pathKey: string;
  scrollTop: number;
  selected: string[];
  anchor: string | null;
  cursor: string | null;
}

export interface TabsState {
  tabs: Tab[];
  activeId: string | null;
  /** The folder tab that was active last; see recentFolderTab. */
  lastFolderId: string | null;
  /** The open tabs that have been in front, the one in front now first. Not kept across restarts. */
  recent: string[];
  /** The saved view of each folder tab that is not shown, by tab id. */
  views: Record<string, FolderViewState>;
  /** Items to select in a folder tab once it has listed (kern://select); taken by its view. */
  selectRequests: Record<string, WirePath[]>;
  requestSelect(id: string, paths: WirePath[]): void;
  clearSelectRequest(id: string): void;
  /** Focus the folder tab that shows `path`, or open one (a folder opened from outside). */
  focusOrOpenFolder(path: WirePath): void;
  /** Keep a folder tab's view; ignored for a tab that is gone (a view torn down by its tab's close). */
  saveView(id: string, view: FolderViewState): void;
  /** Navigate the active folder tab, or open a folder tab when asked to or when the active tab is not a folder. */
  openFolder(path: WirePath, inNewTab: boolean): void;
  /** Navigate the folder tab `id` (not necessarily the active one) to `path`. */
  navigateTab(id: string, path: WirePath): void;
  /** Focus the Trash tab, or open it. */
  openTrash(): void;
  /** Focus the Library tab, or open it. */
  openDocuments(): void;
  /** Focus the Settings tab, or open it. */
  /**
   * Open a document tab, or focus the one already open on this path, whatever format it was
   * opened as. False when one was.
   */
  openDoc(path: WirePath, format?: DocFormat): boolean;
  /**
   * Opens document tab `id` on `path`, starting from `handed` when given (a document moved from
   * another window), and shows it. False, and nothing opened, when a tab already shows `path`
   * (never opened twice) or the id is taken. `registered`: the caller registered it already.
   * `awaitingAck`: the window owes the backend an answer once the tab holds the document.
   * `format`: how the tab shows the file (text when not given).
   */
  openDocAs(
    id: string,
    path: WirePath,
    handed?: HandedDoc,
    registered?: boolean,
    awaitingAck?: boolean,
    format?: DocFormat
  ): boolean;
  /** Whether the editor of document tab `id` holds text that differs from the file's last saved text. */
  setDirty(id: string, dirty: boolean): void;
  /** Document tab `id` now shows the file at `path` (after Save As); the title follows. */
  retargetDoc(id: string, path: WirePath): void;
  /** Document tab `id` shows its Markdown file in `view`. */
  setMarkdownView(id: string, view: MarkdownView): void;
  /**
   * Close a tab. When it was in front, the tab used before it comes forward, or with the
   * tab_after_close setting at "neighbour" (or no such tab) its right neighbour, else its left.
   */
  /**
   * Drops what a document tab was opened with once the editor has used it, so the text handed
   * over (the whole document, kept in memory) and the flag that the caller registered it do not
   * stay in the store for the tab's life.
   */
  spent(id: string, what: "handed" | "registered"): void;
  close(id: string): void;
  activate(id: string): void;
  /** Wraps around. */
  next(): void;
  prev(): void;
  back(): void;
  forward(): void;
  up(): void;
}

/** The tab's label: the last path component, or "/" for the root. */
export function tabTitle(tab: Tab): string {
  if (tab.kind === "trash") return "Trash";
  if (tab.kind === "documents") return "Library";
  // A Bytes path shows with U+FFFD for the bytes that are not UTF-8.
  const trimmed = displayPath(tab.path).replace(/\/+$/, "");
  return trimmed.slice(trimmed.lastIndexOf("/") + 1) || "/";
}

export function activeTab(s: Pick<TabsState, "tabs" | "activeId">): Tab | null {
  return s.tabs.find((t) => t.id === s.activeId) ?? null;
}

type SetTabs = (fn: (s: TabsState) => Partial<TabsState>) => void;

/** The state without the saved view of tab `id`. */
function withoutView(views: Record<string, FolderViewState>, id: string) {
  const rest = { ...views };
  delete rest[id];
  return rest;
}

function withoutRequest(requests: Record<string, WirePath[]>, id: string) {
  const rest = { ...requests };
  delete rest[id];
  return rest;
}

/** A folder tab moved to another folder: it starts fresh there, so its saved view and pending selection go. */
function moveTab(s: TabsState, moved: FolderTab): Partial<TabsState> {
  return {
    tabs: s.tabs.map((t) => (t.id === moved.id ? moved : t)),
    views: withoutView(s.views, moved.id),
    selectRequests: withoutRequest(s.selectRequests, moved.id),
  };
}

function updateActiveFolder(set: SetTabs, step: (t: FolderTab) => FolderTab | null) {
  set((s) => {
    const cur = activeTab(s);
    if (!cur || cur.kind !== "folder") return {};
    const nextTab = step(cur);
    return nextTab ? moveTab(s, nextTab) : {};
  });
}

function visit(t: FolderTab, path: WirePath): FolderTab | null {
  if (pathKey(path) === pathKey(t.path)) return null;
  const history = [...t.history.slice(0, t.cursor + 1), path];
  return { ...t, history, cursor: history.length - 1, path };
}

function step(t: FolderTab, cursor: number): FolderTab | null {
  const path = t.history[cursor];
  if (path === undefined || cursor === t.cursor) return null;
  return { ...t, cursor, path };
}

function cycle(set: SetTabs, delta: 1 | -1) {
  set((s) => {
    if (s.tabs.length === 0) return {};
    const i = s.tabs.findIndex((t) => t.id === s.activeId);
    const target = s.tabs[(i + delta + s.tabs.length) % s.tabs.length];
    return target ? { activeId: target.id } : {};
  });
}

export const useTabs = create<TabsState>()((set, get) => ({
  tabs: [],
  activeId: null,
  lastFolderId: null,
  recent: [],
  views: {},
  selectRequests: {},
  requestSelect(id, paths) {
    set((s) =>
      s.tabs.some((t) => t.id === id)
        ? { selectRequests: { ...s.selectRequests, [id]: paths } }
        : {}
    );
  },
  clearSelectRequest(id) {
    set((s) => ({ selectRequests: withoutRequest(s.selectRequests, id) }));
  },
  focusOrOpenFolder(path) {
    set((s) => {
      const key = pathKey(path);
      const open = s.tabs.find((t) => t.kind === "folder" && pathKey(t.path) === key);
      if (open) return { activeId: open.id };
      const tab: FolderTab = {
        id: crypto.randomUUID(),
        kind: "folder",
        path,
        history: [path],
        cursor: 0,
      };
      return { tabs: [...s.tabs, tab], activeId: tab.id };
    });
  },
  saveView(id, view) {
    set((s) => (s.tabs.some((t) => t.id === id) ? { views: { ...s.views, [id]: view } } : {}));
  },
  openFolder(path, inNewTab) {
    set((s) => {
      const cur = activeTab(s);
      if (inNewTab || !cur || cur.kind !== "folder") {
        const tab: FolderTab = {
          id: crypto.randomUUID(),
          kind: "folder",
          path,
          history: [path],
          cursor: 0,
        };
        return { tabs: [...s.tabs, tab], activeId: tab.id };
      }
      const moved = visit(cur, path);
      return moved ? moveTab(s, moved) : {};
    });
  },
  navigateTab(id, path) {
    set((s) => {
      const t = s.tabs.find((x) => x.id === id);
      if (!t || t.kind !== "folder") return {};
      const moved = visit(t, path);
      return moved ? moveTab(s, moved) : {};
    });
  },
  openTrash() {
    set((s) => {
      const open = s.tabs.find((t) => t.kind === "trash");
      if (open) return { activeId: open.id };
      const tab: TrashTab = { id: crypto.randomUUID(), kind: "trash" };
      return { tabs: [...s.tabs, tab], activeId: tab.id };
    });
  },
  openDocuments() {
    set((s) => {
      const open = s.tabs.find((t) => t.kind === "documents");
      if (open) return { activeId: open.id };
      const tab: DocumentsTab = { id: crypto.randomUUID(), kind: "documents" };
      return { tabs: [...s.tabs, tab], activeId: tab.id };
    });
  },
  openDoc(path, format) {
    const key = pathKey(path);
    const open = get().tabs.find((t) => t.kind === "doc" && pathKey(t.path) === key);
    if (open) {
      set({ activeId: open.id });
      return false;
    }
    const tab: DocTab = {
      id: crypto.randomUUID(),
      kind: "doc",
      path,
      dirty: false,
      ...(format ? { format } : {}),
    };
    set((s) => ({ tabs: [...s.tabs, tab], activeId: tab.id }));
    return true;
  },
  openDocAs(id, path, handed, registered, awaitingAck, format) {
    const s = get();
    const key = pathKey(path);
    if (s.tabs.some((t) => t.id === id || (t.kind === "doc" && pathKey(t.path) === key))) {
      return false;
    }
    const tab: DocTab = {
      id,
      kind: "doc",
      path,
      dirty: false,
      ...(format ? { format } : {}),
      ...(handed ? { handed } : {}),
      ...(handed?.markdown_view ? { markdownView: handed.markdown_view } : {}),
      ...(registered ? { registered } : {}),
      ...(awaitingAck ? { awaitingAck } : {}),
    };
    set({ tabs: [...s.tabs, tab], activeId: id });
    return true;
  },
  setDirty(id, dirty) {
    set((s) => {
      const t = s.tabs.find((x) => x.id === id);
      if (!t || t.kind !== "doc" || t.dirty === dirty) return {};
      return { tabs: s.tabs.map((x) => (x.id === id ? { ...t, dirty } : x)) };
    });
  },
  setMarkdownView(id, view) {
    set((s) => {
      const t = s.tabs.find((x) => x.id === id);
      if (!t || t.kind !== "doc" || t.markdownView === view) return {};
      return { tabs: s.tabs.map((x) => (x.id === id ? { ...t, markdownView: view } : x)) };
    });
  },
  retargetDoc(id, path) {
    set((s) => {
      const t = s.tabs.find((x) => x.id === id);
      if (!t || t.kind !== "doc") return {};
      return { tabs: s.tabs.map((x) => (x.id === id ? { ...t, path } : x)) };
    });
  },
  spent(id, what) {
    set((s) => ({
      tabs: s.tabs.map((t) => {
        if (t.id !== id || t.kind !== "doc" || !(what in t)) return t;
        const { [what]: _used, ...rest } = t;
        return rest;
      }),
    }));
  },
  close(id) {
    set((s) => {
      const i = s.tabs.findIndex((t) => t.id === id);
      if (i < 0) return {};
      const tabs = s.tabs.filter((t) => t.id !== id);
      const views = withoutView(s.views, id);
      const selectRequests = withoutRequest(s.selectRequests, id);
      const recent = s.recent.filter((r) => r !== id);
      if (id !== s.activeId) return { tabs, views, selectRequests, recent };
      const used =
        useViewSettings.getState().tabAfterClose === "recent"
          ? recent.find((r) => tabs.some((t) => t.id === r))
          : undefined;
      const activeId = used ?? (tabs[i] ?? tabs[i - 1])?.id ?? null;
      return { tabs, views, selectRequests, recent, activeId };
    });
  },
  activate(id) {
    set((s) => (s.tabs.some((t) => t.id === id) ? { activeId: id } : {}));
  },
  next: () => cycle(set, 1),
  prev: () => cycle(set, -1),
  back: () => updateActiveFolder(set, (t) => step(t, t.cursor - 1)),
  forward: () => updateActiveFolder(set, (t) => step(t, t.cursor + 1)),
  up: () =>
    updateActiveFolder(set, (t) => {
      const up = parent(t.path);
      return up ? visit(t, up) : null;
    }),
}));

// The folder tab that was active most recently (TabsState.lastFolderId): the folder tab a place
// is shown in from the Trash or the Library, which have no folder to navigate.
useTabs.subscribe((s) => {
  const a = activeTab(s);
  if (a?.kind === "folder" && a.id !== s.lastFolderId) useTabs.setState({ lastFolderId: a.id });
});

// The order the tabs were used in (TabsState.recent): the tab in front goes first. A tab that is
// no longer open is left out, so a closed tab never comes back from it.
useTabs.subscribe((s) => {
  const a = s.activeId;
  if (a === null || s.recent[0] === a) return;
  const open = new Set(s.tabs.map((t) => t.id));
  useTabs.setState({ recent: [a, ...s.recent.filter((r) => r !== a && open.has(r))] });
});

export function recentFolderTab(
  s: Pick<TabsState, "tabs" | "activeId" | "lastFolderId">
): FolderTab | null {
  const folders = s.tabs.filter((t): t is FolderTab => t.kind === "folder");
  return folders.find((t) => t.id === s.lastFolderId) ?? folders[folders.length - 1] ?? null;
}
