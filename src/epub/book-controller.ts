// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

// What the book actions reach: the viewer of a book tab registers its commands here under the
// tab's id while it is mounted (pdf/pdf-controller.ts), so the action table needs nothing of
// React.

export interface BookController {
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
