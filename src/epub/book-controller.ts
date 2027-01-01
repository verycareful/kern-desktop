// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

import type { BookStyle } from "../ipc";

// What the book actions reach: the viewer of a book tab registers its commands here under the
// tab's id while it is mounted (pdf/pdf-controller.ts), so the action table needs nothing of
// React.

export interface BookController {
  /** Turns typing in the book on or off. */
  toggleEditing(): void;
  editing(): boolean;
  /** The book can be changed. */
  canEdit(): boolean;
  undo(): void;
  redo(): void;
  canUndo(): boolean;
  canRedo(): boolean;
  /** Turns a style on or off for the selected text. */
  format(style: BookStyle): void;
  /** Text of one block is selected. */
  canFormat(): boolean;
  /** Makes the block of the caret a heading of `level`, or a paragraph for null. */
  setKind(level: number | null): void;
  /** The caret is in the text of the book. */
  typing(): boolean;
  addChapter(): void;
  /** Asks for the book's title, authors and language. */
  details(): void;
  /** Opens the find bar, with the replacement asked for when `replacing`. */
  openFind(replacing: boolean): void;
  /** Goes to the next (`1`) or the previous (`-1`) match, opening the bar when it is closed. */
  findStep(direction: 1 | -1): void;
  renameChapter(): void;
  moveChapter(direction: 1 | -1): void;
  canMoveChapter(direction: 1 | -1): boolean;
  deleteChapter(): void;
  canDeleteChapter(): boolean;
  zoomIn(): void;
  zoomOut(): void;
  /** Back to the text's usual size. */
  zoomReset(): void;
  /** Shows the chapter after (`1`) or before (`-1`) the one in view; nothing past either end. */
  step(direction: 1 | -1): void;
  canStep(direction: 1 | -1): boolean;
  toggleChapters(): void;
  /** Reads the file again. */
  reload(): void;
  canReload(): boolean;
  /** The book is open. */
  canView(): boolean;
}

const controllers = new Map<string, BookController>();

export function registerBook(tabId: string, controller: BookController): () => void {
  controllers.set(tabId, controller);
  return () => {
    if (controllers.get(tabId) === controller) controllers.delete(tabId);
  };
}

export function bookController(tabId: string): BookController | undefined {
  return controllers.get(tabId);
}
