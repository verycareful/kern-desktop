// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect } from "react";
import { create } from "zustand";
import {
  EVENT_SETTINGS_CHANGED,
  on,
  settingsGet,
  settingsSet,
  toWireError,
  type FolderMenu,
  type NewTabDefault,
  type Panel,
  type PdfLayout,
  type PdfPanels,
  type Settings,
  type SettingsPatch,
  type TabAfterClose,
  type TimeFormat,
  type ViewMode,
  type WireError,
  type WirePath,
} from "../ipc";
import {
  DEFAULT_PANELS,
  movePanel,
  toggleCollapsed,
  type PanelId,
  type Side,
} from "../pdf/panel-placement";
import { GRID_ACROSS_DEFAULT } from "../pdf/view-layout";
import { DEFAULT_EDITOR_PANEL_ORDER, DEFAULT_PANEL_ORDER } from "../shell/panel-order";
import { DEFAULT_INTERFACE_SIZE } from "../theme/interface-size";

// The settings the folder view follows: whether hidden files show,
// list or grid, the interface size (the zoom itself is applied by the
// backend), the folders the Library walks, and what a new tab opens. The stored settings
// are the source; this holds their last known value for the view and for the
// actions (Ctrl+H, the view buttons), which write through settings_set.
interface ViewSettingsState {
  loaded: boolean;
  showHidden: boolean;
  /** Per area, a single click opens an entry; off means a double-click does. */
  singleClickLeft: boolean;
  singleClickRight: boolean;
  singleClickCentre: boolean;
  singleClickEditor: boolean;
  viewMode: ViewMode;
  /** The clock the time of day is shown in. */
  timeFormat: TimeFormat;
  /** The shape of the folder view's right-click menu. */
  folderMenu: FolderMenu;
  /** That menu offers the actions of KDE service menus. */
  serviceMenus: boolean;
  /** The interface size in percent. */
  interfaceSize: number;
  /** What the Library walks: the Documents and Downloads folders when on, and these. */
  scanDocuments: boolean;
  scanDownloads: boolean;
  scanRoots: WirePath[];
  /** The editor: wrap long lines, and the text zoom factor (0.25 to 5.0). */
  wordWrap: boolean;
  editorZoom: number;
  /** The editor marks syntax errors: underlines, the error list and the count. */
  showErrors: boolean;
  /** Spelling is checked, in this language where the file names none; the user's own words. */
  spelling: boolean;
  spellingLanguage: string;
  spellingWords: readonly string[];
  /** The folder a new tab opens; null is Home. */
  newTabFolder: WirePath | null;
  /** Which of the two new tabs Ctrl+T opens. */
  newTabDefault: NewTabDefault;
  /** Which tab comes forward when the tab in front closes. */
  tabAfterClose: TabAfterClose;
  /** The file manager's three columns, and the editor layout's two panels, left to right. */
  panelOrder: Panel[];
  editorPanelOrder: Panel[];
  /** How every PDF is laid out, and the pages in a row of the grid layout. */
  pdfLayout: PdfLayout;
  pdfGridAcross: number;
  /** Where the page thumbnails and the tools sit beside every PDF, and whether each is folded. */
  pdfPanels: PdfPanels;
  /** The last read or write that failed, until the next one succeeds. */
  error: WireError | null;
}

export const useViewSettings = create<ViewSettingsState>()(() => ({
  loaded: false,
  showHidden: false,
  singleClickLeft: true,
  singleClickRight: false,
  singleClickCentre: false,
  singleClickEditor: false,
  viewMode: "list",
  timeFormat: "system",
  folderMenu: "standard",
  serviceMenus: false,
  interfaceSize: DEFAULT_INTERFACE_SIZE,
  scanDocuments: true,
  scanDownloads: true,
  scanRoots: [],
  wordWrap: false,
  editorZoom: 1,
  showErrors: true,
  spelling: true,
  spellingLanguage: "en-US",
  spellingWords: [],
  newTabFolder: null,
  newTabDefault: "folder",
  tabAfterClose: "recent",
  panelOrder: DEFAULT_PANEL_ORDER,
  editorPanelOrder: DEFAULT_EDITOR_PANEL_ORDER,
  pdfLayout: "scroll",
  pdfGridAcross: GRID_ACROSS_DEFAULT,
  pdfPanels: DEFAULT_PANELS,
  error: null,
}));

function apply(s: Settings): void {
  useViewSettings.setState({
    loaded: true,
    showHidden: s.show_hidden,
    singleClickLeft: s.single_click_left,
    singleClickRight: s.single_click_right,
    singleClickCentre: s.single_click_centre,
    singleClickEditor: s.single_click_editor,
    viewMode: s.view_mode,
    timeFormat: s.time_format,
    folderMenu: s.folder_menu,
    // Only an explicit on offers them: they run other programs' commands.
    serviceMenus: s.service_menus === true,
    interfaceSize: s.interface_size,
    scanDocuments: s.scan_documents,
    scanDownloads: s.scan_downloads,
    scanRoots: s.scan_roots,
    wordWrap: s.word_wrap,
    editorZoom: s.editor_zoom,
    // Only an explicit off hides the marks: the backend's default is on.
    showErrors: s.show_errors !== false,
    spelling: s.spelling !== false,
    spellingLanguage: s.spelling_language,
    spellingWords: s.spelling_words,
    newTabFolder: s.new_tab_folder,
    newTabDefault: s.new_tab_default,
    tabAfterClose: s.tab_after_close,
    panelOrder: s.panel_order,
    editorPanelOrder: s.editor_panel_order,
    pdfLayout: s.pdf_layout,
    pdfGridAcross: s.pdf_grid_across,
    pdfPanels: s.pdf_panels,
    error: null,
  });
}

/** Reads the stored settings; a failure is kept in `error`. */
export async function loadViewSettings(): Promise<void> {
  try {
    apply(await settingsGet());
  } catch (e) {
    useViewSettings.setState({ error: toWireError(e) });
  }
}

async function write(patch: SettingsPatch): Promise<void> {
  try {
    apply(await settingsSet(patch));
  } catch (e) {
    useViewSettings.setState({ error: toWireError(e) });
  }
}

export const toggleHidden = () => write({ show_hidden: !useViewSettings.getState().showHidden });
export const setViewMode = (view_mode: ViewMode) => write({ view_mode });
/** Sets how every PDF is laid out; a failure is kept in `error`. */
export const setPdfLayout = (pdf_layout: PdfLayout) => write({ pdf_layout });
/** Folds PDF panel `id` to its icons, or opens it again; a failure is kept in `error`. */
export const togglePdfPanel = (id: PanelId) =>
  write({ pdf_panels: toggleCollapsed(useViewSettings.getState().pdfPanels, id) });
/** Moves PDF panel `id` to `side`; a failure is kept in `error`. */
export const movePdfPanel = (id: PanelId, side: Side) =>
  write({ pdf_panels: movePanel(useViewSettings.getState().pdfPanels, id, side) });
export const setScanFolder = (folder: "documents" | "downloads", on: boolean) =>
  write(folder === "documents" ? { scan_documents: on } : { scan_downloads: on });

/** Keeps the store in step with the stored settings while a folder view is mounted. */
export function useViewSettingsSync(): void {
  useEffect(() => {
    let alive = true;
    let unlisten: (() => void) | undefined;
    void loadViewSettings();
    on(EVENT_SETTINGS_CHANGED, apply).then(
      (u) => (alive ? (unlisten = u) : u()),
      (e: unknown) => alive && useViewSettings.setState({ error: toWireError(e) })
    );
    return () => {
      alive = false;
      unlisten?.();
    };
  }, []);
}

/** The parts of a window that each have their own click setting. */
export type ClickArea = "left" | "right" | "centre" | "editor";

/** Whether a single click opens an entry in `area`; off means a double-click does. */
export function useSingleClick(area: ClickArea): boolean {
  return useViewSettings((v) => {
    switch (area) {
      case "left":
        return v.singleClickLeft;
      case "right":
        return v.singleClickRight;
      case "centre":
        return v.singleClickCentre;
      case "editor":
        return v.singleClickEditor;
    }
  });
}

/** The file manager's three columns, left to right. */
export function usePanelOrder(): Panel[] {
  return useViewSettings((v) => v.panelOrder);
}

/** The editor layout's two panels, left to right around the editor. */
export function useEditorPanelOrder(): Panel[] {
  return useViewSettings((v) => v.editorPanelOrder);
}
