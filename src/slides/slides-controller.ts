// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

// What the deck actions reach: the viewer of a deck tab registers its commands here under the
// tab's id while it is mounted, as the PDF viewer does (pdf/pdf-controller.ts), so the action
// table needs nothing of React.

export interface SlidesController {
  zoomIn(): void;
  zoomOut(): void;
  /** Fits the whole slide into the view. */
  zoomFit(): void;
  /** Opens the Go to slide box. */
  askGoToSlide(): void;
  /** Shows the slide after (`1`) or before (`-1`) the one in view; nothing past either end. */
  step(direction: 1 | -1): void;
  toggleStrip(): void;
  toggleNotes(): void;
  /** Reads the file again. */
  reload(): void;
  canReload(): boolean;
  /** The deck is open and has slides. */
  canView(): boolean;
  openFind(): void;
  /** Goes to the next (`1`) or the previous (`-1`) match, opening the find bar when it is closed. */
  findStep(direction: 1 | -1): void;
}

const controllers = new Map<string, SlidesController>();

export function registerSlides(tabId: string, controller: SlidesController): () => void {
  controllers.set(tabId, controller);
  return () => {
    if (controllers.get(tabId) === controller) controllers.delete(tabId);
  };
}

export function slidesController(tabId: string): SlidesController | undefined {
  return controllers.get(tabId);
}
