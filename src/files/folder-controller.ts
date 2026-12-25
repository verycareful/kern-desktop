// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { WirePath } from "../ipc";

// What the actions of the table (src/keys/actions.ts) can ask of the folder
// view that is showing a tab. The view registers itself while mounted, so an
// action finds it by tab id; with none registered the action is disabled.
export type MoveTo = "up" | "down" | "left" | "right" | "first" | "last";

export interface FolderController {
  selectAll(): void;
  selectNone(): void;
  /** True when something is selected. The outlined item alone is not a selection. */
  hasSelection(): boolean;
  /** The selected items' paths in list order; never the outlined item. */
  selectedPaths(): WirePath[];
  /** False when the move has no meaning in the current view (left and right in the list). */
  canMove(to: MoveTo): boolean;
  move(to: MoveTo, extend: boolean): void;
  /** True when `open` has something to open: a selection, or else the outlined item. */
  canOpen(): boolean;
  /** Opens the selected items, or the outlined item when nothing is selected; `newWindow` is the Ctrl gesture (open in a window of its own). */
  open(newWindow: boolean): void;
  /** True when what `open` would open is files that Kern may open: no folder among them. */
  canOpenInKern(): boolean;
  /** `open`'s files in Kern, whatever application is chosen for their types. */
  openInKern(): void;
  refresh(): void;
  editLocation(): void;
  /** True when the folder is listed, so there is a tree to search. */
  canSearch(): boolean;
  /** Shows the name search in place of the folder's items; the selection is cleared first. */
  search(): void;
  // The file operations act on the selection and on nothing else:
  // an item that is only outlined is never copied, cut, trashed, deleted,
  // renamed or dragged.
  /** True when the folder is listed, so there is somewhere to create in and paste into. */
  canCreate(): boolean;
  newFolder(): void;
  newFile(): void;
  newPresentation(): void;
  newPdf(): void;
  newBook(): void;
  /** True when exactly one item is selected. */
  canRename(): boolean;
  rename(): void;
  copy(): void;
  cut(): void;
  paste(): void;
  /** Moves the selection to the Trash. */
  trash(): void;
  /** Asks to delete the selection for good; the delete runs on the answer. */
  askDelete(): void;
  // The tools (files/use-folder-tools.ts).
  /** Copies the selection's paths as text, or the folder's with nothing selected. */
  copyPath(): void;
  /** True when the folder is listed, so a terminal can open there. */
  canOpenTerminal(): boolean;
  /** Opens a terminal in the one selected folder, or else in the folder on show. */
  openTerminalHere(): void;
  /** True when exactly one file (not a folder) is selected. */
  canOpenWith(): boolean;
  openWith(): void;
  /** True when the folder is listed, so there is a folder to open as an editor. */
  canOpenAsEditor(): boolean;
  /** Opens a new editor window rooted at the one selected folder, or else at the folder on show. */
  openAsEditor(): void;
  /** The folder Open as editor opens: the one selected folder, or else the folder on show. */
  editorRoot(): WirePath;
  /** True when Pin has something to pin: a selection, or else the folder on show once it is listed. */
  canPin(): boolean;
  /** What Pin pins: the selected items, or else the folder on show. */
  pinTargets(): WirePath[];
}

const controllers = new Map<string, FolderController>();

/** Registers the controller of a tab; returns the function that removes it. */
export function registerFolder(tabId: string, controller: FolderController): () => void {
  controllers.set(tabId, controller);
  return () => {
    if (controllers.get(tabId) === controller) controllers.delete(tabId);
  };
}

export function folderController(tabId: string): FolderController | undefined {
  return controllers.get(tabId);
}
