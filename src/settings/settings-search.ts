// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

// Every row of the Settings window, with the words the search box finds it by. A row is found
// when each word typed is part of its label, its group, its category or its other words (case
// does not matter), so "dark" finds the theme and "hidden" the hidden items.

export type Category = "appearance" | "files" | "library" | "editor" | "pdf" | "keys" | "about";

export const CATEGORIES: readonly { id: Category; label: string; blurb: string }[] = [
  { id: "appearance", label: "Appearance", blurb: "How Kern looks in every window." },
  {
    id: "files",
    label: "Files",
    blurb: "Folder views, the main window and the programs Kern uses.",
  },
  { id: "library", label: "Library", blurb: "The folders the Library walks for documents." },
  { id: "editor", label: "Editor", blurb: "The text editor." },
  {
    id: "pdf",
    label: "PDF",
    blurb: "How the pages of a PDF are laid out and where its panels sit.",
  },
  {
    id: "keys",
    label: "Keys and mouse",
    blurb:
      "The keys and mouse buttons that run each action. A change applies at once, in every window.",
  },
  {
    id: "about",
    label: "About",
    blurb:
      "The version, the error log, what Kern does with your network, the licence and where the source lives.",
  },
];

export const isCategory = (s: string): s is Category => CATEGORIES.some((c) => c.id === s);

export interface RowInfo {
  category: Category;
  group: string;
  label: string;
  words: string;
}

export const ROWS = {
  theme: {
    category: "appearance",
    group: "Theme",
    label: "Theme",
    words: "light dark system mode scheme",
  },
  interface_size: {
    category: "appearance",
    group: "Size and colour",
    label: "Interface size",
    words: "zoom scale bigger smaller larger percent",
  },
  accent: {
    category: "appearance",
    group: "Size and colour",
    label: "Accent colour",
    words: "color highlight",
  },
  follow_colours: {
    category: "appearance",
    group: "Follow the system",
    label: "Colours",
    words: "color hyprland portal gtk",
  },
  follow_accent: {
    category: "appearance",
    group: "Follow the system",
    label: "Accent colour",
    words: "color",
  },
  follow_fonts: {
    category: "appearance",
    group: "Follow the system",
    label: "Fonts",
    words: "fontconfig typeface",
  },
  follow_radius: {
    category: "appearance",
    group: "Follow the system",
    label: "Corner radius",
    words: "rounded corners hyprtoolkit",
  },
  default_layout: {
    category: "files",
    group: "Main window",
    label: "Main window layout",
    words: "layout file manager editor",
  },
  panel_order: {
    category: "files",
    group: "Panels",
    label: "File manager panel order",
    words:
      "panels columns order move left right swap places pinned recent folders sidebar layout arrange",
  },
  editor_panel_order: {
    category: "files",
    group: "Panels",
    label: "Editor window panel order",
    words:
      "panels columns order move left right swap places folders tree pinned recent sidebar layout arrange",
  },
  new_tab_folder: {
    category: "files",
    group: "New tabs",
    label: "New tab folder",
    words: "new tab home folder start ctrl+t",
  },
  new_tab_default: {
    category: "files",
    group: "New tabs",
    label: "Ctrl+T opens",
    words: "new tab here current folder ctrl+t ctrl+shift+t shortcut swap",
  },
  tab_after_close: {
    category: "files",
    group: "New tabs",
    label: "After closing a tab",
    words: "close tab ctrl+w last used recent previous neighbour neighbor beside next order",
  },
  view_mode: { category: "files", group: "New folder views", label: "View", words: "list grid" },
  show_hidden: {
    category: "files",
    group: "New folder views",
    label: "Show hidden items",
    words: "dotfiles hidden files",
  },
  single_click_left: {
    category: "files",
    group: "Opening",
    label: "Left panel opens with",
    words:
      "double click single click mouse open files folders pointer left panel places volumes trash library sidebar",
  },
  single_click_right: {
    category: "files",
    group: "Opening",
    label: "Right panel opens with",
    words: "double click single click mouse open files folders pointer right panel pinned recent",
  },
  single_click_centre: {
    category: "files",
    group: "Opening",
    label: "File manager opens with",
    words:
      "double click single click mouse open files folders pointer file manager centre list grid search",
  },
  single_click_editor: {
    category: "files",
    group: "Opening",
    label: "Editor window opens with",
    words:
      "double click single click mouse open files folders pointer editor window tree files search",
  },
  time_format: {
    category: "files",
    group: "Time",
    label: "Time of day in dates",
    words: "clock 12 hour 24 hour am pm modified date time format locale",
  },
  folder_menu: {
    category: "files",
    group: "Menus",
    label: "Right-click menu of the file manager",
    words:
      "context menu submenu sub menu folded fold collapsed expanded standard options entries centre panel",
  },
  service_menus: {
    category: "files",
    group: "Menus",
    label: "Actions of installed programs",
    words:
      "service menus kde dolphin kio context right-click submenu actions scripts custom commands",
  },
  terminal: {
    category: "files",
    group: "Programs",
    label: "Terminal",
    words: "console shell command",
  },
  default_folders: {
    category: "files",
    group: "Default apps",
    label: "Folders",
    words: "default application file manager inode directory filemanager1 open",
  },
  default_pdf: {
    category: "files",
    group: "Default apps",
    label: "PDF documents",
    words: "default application viewer reader open with",
  },
  default_slides: {
    category: "files",
    group: "Default apps",
    label: "Presentations",
    words: "default application powerpoint pptx ppt slides deck open with",
  },
  default_books: {
    category: "files",
    group: "Default apps",
    label: "Books",
    words: "default application epub ebook book reader open with",
  },
  default_text: {
    category: "files",
    group: "Default apps",
    label: "Text and code files",
    words: "default application editor plain text source open with",
  },
  default_types: {
    category: "files",
    group: "Default apps",
    label: "Single file types",
    words: "default application mime type association open with markdown html csv",
  },
  clear_pins: {
    category: "files",
    group: "Pinned and recent",
    label: "Clear pins",
    words: "unpin remove forget right panel pinned",
  },
  clear_recents: {
    category: "files",
    group: "Pinned and recent",
    label: "Clear recents",
    words: "remove forget history right panel recent opened",
  },
  scan_documents: { category: "library", group: "Folders", label: "Documents", words: "walk scan" },
  scan_downloads: { category: "library", group: "Folders", label: "Downloads", words: "walk scan" },
  scan_roots: {
    category: "library",
    group: "Folders",
    label: "Your folders",
    words: "walk scan add remove folder",
  },
  word_wrap: {
    category: "editor",
    group: "Text",
    label: "Wrap long lines",
    words: "word wrap lines",
  },
  show_errors: {
    category: "editor",
    group: "Text",
    label: "Show syntax errors",
    words: "errors lint underline mistakes problems check",
  },
  spelling: {
    category: "editor",
    group: "Spelling",
    label: "Check spelling",
    words: "spelling spell check dictionary underline mistakes words",
  },
  spelling_language: {
    category: "editor",
    group: "Spelling",
    label: "Language",
    words: "spelling dictionary english british american language",
  },
  spelling_words: {
    category: "editor",
    group: "Your dictionary",
    label: "Words you added",
    words: "spelling dictionary words add remove",
  },
  text_size: {
    category: "editor",
    group: "Text",
    label: "Text size",
    words: "zoom font bigger smaller",
  },
  pdf_layout: {
    category: "pdf",
    group: "Pages",
    label: "Page layout",
    words:
      "layout scroll continuous single page one at a time spread two pages side by side grid thumbnails view book",
  },
  pdf_grid_across: {
    category: "pdf",
    group: "Pages",
    label: "Grid columns",
    words: "grid columns across pages row rows wide many layout",
  },
  pdf_thumbnails_panel: {
    category: "pdf",
    group: "Panels",
    label: "Thumbnails panel",
    words: "thumbnails pages pictures strip side left right bottom panel sidebar navigation",
  },
  pdf_tools_panel: {
    category: "pdf",
    group: "Panels",
    label: "Tools panel",
    words: "tools find select layout side left right bottom panel sidebar toolbar",
  },
  keys_list: {
    category: "keys",
    group: "Binds",
    label: "Keys and mouse buttons",
    words:
      "shortcut shortcuts keyboard hotkey binding bindings bind rebind remap middle click mouse button back forward",
  },
  reset_binds: {
    category: "keys",
    group: "Reset",
    label: "Reset all binds",
    words: "default defaults restore clear shortcuts keyboard mouse remove",
  },
  version: { category: "about", group: "Kern", label: "Version", words: "alpha release" },
  network: {
    category: "about",
    group: "Kern",
    label: "Nothing leaves this computer",
    words: "privacy network offline internet telemetry analytics accounts sync",
  },
  whats_new: {
    category: "about",
    group: "Kern",
    label: "What's new",
    words: "changelog release notes changes version history updates",
  },
  licence: {
    category: "about",
    group: "Kern",
    label: "Licence",
    words: "license agpl free software copyright",
  },
  kernkraft: {
    category: "about",
    group: "Kern",
    label: "kernkraft",
    words: "core library github repository link formats pdf file operations",
  },
  source: {
    category: "about",
    group: "Kern",
    label: "Source code",
    words: "github repository link desktop",
  },
  android: {
    category: "about",
    group: "Kern",
    label: "Kern for Android",
    words: "github repository link phone app",
  },
  error_log: {
    category: "about",
    group: "Error log",
    label: "Write an error log",
    words: "errors crash panic diagnostics file kern.log troubleshooting report",
  },
} as const satisfies Record<string, RowInfo>;

export type RowId = keyof typeof ROWS;

const words = (query: string): string[] => query.toLowerCase().split(/\s+/).filter(Boolean);

/** Whether row `id` is shown for `query`; every row is for an empty one. */
export function rowMatches(id: RowId, query: string): boolean {
  const row: RowInfo = ROWS[id];
  const category = CATEGORIES.find((c) => c.id === row.category)?.label ?? "";
  const text = `${row.label} ${row.group} ${category} ${row.words}`.toLowerCase();
  return words(query).every((w) => text.includes(w));
}

/** The rows of `category` shown for `query`. */
export function rowsShown(category: Category, query: string): RowId[] {
  return (Object.keys(ROWS) as RowId[]).filter(
    (id) => ROWS[id].category === category && rowMatches(id, query)
  );
}

/** Whether `query` is a search: anything but blanks. */
export const searching = (query: string): boolean => words(query).length > 0;
