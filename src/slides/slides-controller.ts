// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

import type { OutputKind } from "./output/SlideOutput";
import type { RichView } from "./rich/rich-view";
import type { SlideVerb } from "./slide-ops";
import type { TextSession } from "./text-session";

// What the deck actions reach: the viewer of a deck tab registers its commands here under the
// tab's id while it is mounted, as the PDF viewer does (pdf/pdf-controller.ts), so the action
// table needs nothing of React.

/** What a show plays other than the deck as it is. */
export interface ShowHow {
  /** A custom show, by its id. */
  custom?: number;
  /** Times each slide, for the person to keep as the slides' timings. */
  rehearse?: boolean;
}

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
  /** Acts on the slides chosen in the list, or on the one in view. */
  slide(verb: SlideVerb): void;
  /** The verb has something to do now. */
  canSlide(verb: SlideVerb): boolean;
  toggleNotes(): void;
  /** Starts the slide show, from the first slide shown or from the one in view. */
  present(from: "start" | "current", presenter?: boolean, how?: ShowHow): void;
  /** Offers the deck's custom shows to play or change. */
  openCustomShows(): void;
  toggleGrid(): void;
  /** Reads the file again. */
  reload(): void;
  canReload(): boolean;
  /** The deck is open and has slides. */
  canView(): boolean;
  openFind(): void;
  /** Goes to the next (`1`) or the previous (`-1`) match, opening the find bar when it is closed. */
  findStep(direction: 1 | -1): void;
  /** Typing and selection on the slide in view; null while no deck is open. */
  text(): TextSession | null;
  /** Text or an object is picked, so the text tools have something to act on. */
  picked(): boolean;
  /** The caret is in the text of a slide. */
  typing(): boolean;
  /** The deck can be changed. */
  canEdit(): boolean;
  undoName(): string | null;
  redoName(): string | null;
  openReplace(): void;
  openLink(): void;
  /** Asks what to write the deck out as. */
  openOutput(kind: OutputKind): void;
  /** Asks for the password the deck is to be saved with. */
  askPassword(): void;
  removePassword(): void;
  /** The deck is saved with a password. */
  hasPassword(): boolean;
  /** Asks how large a new table is to be. */
  openTable(): void;
  /** Offers every preset shape to insert. */
  openShapes(): void;
  /** Offers every preset shape to crop the picked picture to. */
  openCrop(): void;
  /** Asks for the paragraph and character settings the toolbar has no button for. */
  openTextSettings(): void;
  /** Shows or hides the panel of objects and their settings. */
  togglePanel(): void;
  /** Opens a panel or a dialog of rich content, or closes it when it is the one open. */
  openRich(view: RichView): void;
  /** Moves the keyboard to one of the toolbar's boxes. */
  focusTool(tool: "font" | "size" | "colour" | "highlight"): void;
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
