// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useCallback } from "react";
import { forgetMacros } from "./macros/consent";
import {
  slidesClose,
  slidesSections,
  slidesOpen,
  slidesSave,
  slidesSetPassword,
  slidesTryGpuAgain,
  toWireError,
  type Backend,
  type ReplacedFont,
  type SaveQuestion,
  type SlideInfo,
  type SlideProblem,
  type SlidesChanged,
  type SlidesHandle,
  type SlidesOpened,
  type WireEntry,
  type WireError,
  type WirePath,
} from "../ipc";
import {
  useEngineDoc,
  type DocEngine,
  type EngineAsks,
  type EngineChange,
  type EngineDocOptions,
  type EnginePhase,
  type EnginePrompt,
} from "../editor/useEngineDoc";
import type { SaveAsResult } from "../editor/useTextDoc";
import { errorText } from "../ops/error-text";
import { baseName } from "../ops/labels";
import { useOps } from "../ops/useOps";
import { chartDateFormat } from "./date-format";
import { isDeckPath, DECK_KINDS_NOTE, newDeckEnding } from "./deck-kind";
import type { Section } from "./slide-ops";
import { ensureSlideFonts } from "./system-fonts";

// One open deck: the engine document (editor/useEngineDoc) with a deck's slides, sections,
// size, fonts, problems and processor.

export type DeckPhase = EnginePhase;
export type DeckChange = EngineChange;
export type DeckPrompt = EnginePrompt;
export type DeckAsks = EngineAsks<SaveQuestion>;

export interface Deck {
  phase: DeckPhase;
  error?: WireError;
  handle?: SlidesHandle;
  /** Counts each time the file is opened, so what was drawn of an earlier opening is dropped. */
  opening: number;
  slides: readonly SlideInfo[];
  /** Empty for a deck without sections. */
  sections: readonly Section[];
  /** The size of every slide, in points. */
  width: number;
  height: number;
  replacedFonts: readonly ReplacedFont[];
  problems: readonly SlideProblem[];
  backend?: Backend;
  /** The deck is saved with a password. */
  protected: boolean;
  /** Read from an old binary presentation: its file is never written. */
  converted: boolean;
  /** It holds macros. */
  macros: boolean;
  /** What that old presentation held that the deck does not. */
  notCarried: readonly SlideProblem[];
  saveAsOnly: string | null;
  /** Sets the password the next save writes, or with null removes it. */
  setPassword(password: string | null): Promise<void>;
  /** The deck waits for its password; `wrong` after one that was typed did not open it. */
  password: { wrong: boolean } | null;
  unlock(password: string): void;
  giveUp(): void;
  change: DeckChange;
  watchError: WireError | null;
  /** The file cannot be written, or is open elsewhere, so the deck is not changed. */
  readOnly: boolean;
  /** Set when another window or tab holds the file, in words. */
  heldElsewhere: string | null;
  prompt: DeckPrompt | null;
  /** There are changes that are not saved. */
  modified: boolean;
  /** Counts the changes made here, so that what was drawn of the deck is drawn again. */
  edits: number;
  /** What undo and redo would take back and make again. */
  undoName: string | null;
  redoName: string | null;
  saving: boolean;
  /** What a save waits to be agreed to; null when it waits for nothing. */
  asks: DeckAsks | null;
  /** What a change of the deck answered. */
  edited(answer: SlidesChanged): void;
  /** Writes the deck over its file; true when nothing is left unsaved. */
  save(): Promise<boolean>;
  /** Saves for a close; true when nothing is lost by closing now. */
  saveForClose(): Promise<boolean>;
  /** The person chose to write over, or to create again, a file another program changed. */
  overwrite(): Promise<void>;
  askSaveAs(): void;
  saveAs(target: WirePath, replace: WireEntry | null): Promise<SaveAsResult>;
  /** Reloads at once when nothing is lost by it, else asks. */
  askReload(): void;
  cancelPrompt(): void;
  /** Gives up on a save that asked. */
  dropAsks(): void;
  /** Reads the file again, keeping the deck on screen until it has. */
  reload(): void;
  /** What a slide or a picture says of the engine, which may know more than it did. */
  learned(news: {
    replacedFonts?: ReplacedFont[];
    problems?: SlideProblem[];
    backend?: Backend;
  }): void;
  /** Takes the GPU again after painting fell back to the processor. */
  tryGpuAgain(): void;
}

export type DeckOptions = EngineDocOptions;

/** What the engine says of a deck. */
type DeckData = Pick<
  Deck,
  | "slides"
  | "sections"
  | "width"
  | "height"
  | "replacedFonts"
  | "problems"
  | "backend"
  | "protected"
  | "converted"
  | "macros"
  | "notCarried"
  | "edits"
  | "undoName"
  | "redoName"
>;

const EMPTY: DeckData = {
  slides: [],
  sections: [],
  width: 0,
  height: 0,
  replacedFonts: [],
  problems: [],
  protected: false,
  converted: false,
  macros: false,
  notCarried: [],
  edits: 0,
  undoName: null,
  redoName: null,
};

const say = (text: string) => useOps.getState().notify(text);

const DECK_ENGINE: DocEngine<SlidesHandle, DeckData, SaveQuestion> = {
  noun: "presentation",
  async open(path, password) {
    await ensureSlideFonts();
    const format = await chartDateFormat();
    const opened: SlidesOpened = await slidesOpen(path, undefined, format, password);
    return {
      handle: opened.handle,
      readOnly: opened.readOnly,
      saveAsOnly: opened.converted
        ? `${baseName(path)} is an old presentation and is never written over. Use Save As to keep your changes in a new ${newDeckEnding(opened.macros)} file.`
        : undefined,
      data: {
        ...EMPTY,
        slides: opened.slides,
        width: opened.width,
        height: opened.height,
        replacedFonts: opened.replacedFonts,
        problems: opened.problems,
        backend: opened.backend,
        protected: opened.protected,
        converted: opened.converted,
        macros: opened.macros,
        notCarried: opened.notCarried,
      },
    };
  },
  close(handle) {
    forgetMacros(handle);
    return slidesClose(handle);
  },
  save: (...args) => slidesSave(...args),
  after(handle, path, give) {
    slidesSections(handle).then(
      (sections) => give({ sections }),
      (e: unknown) =>
        say(`The sections of ${baseName(path)} could not be read: ${errorText(toWireError(e))}`)
    );
  },
  saveable: isDeckPath,
  wrongName: DECK_KINDS_NOTE,
};

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function useDeck(tabId: string, path: WirePath, opts: DeckOptions = {}): Deck {
  const { data = EMPTY, update, ...doc } = useEngineDoc(tabId, path, DECK_ENGINE, opts);

  const learned = useCallback<Deck["learned"]>(
    (news) => {
      update((d) => {
        const changed = (Object.keys(news) as (keyof typeof news)[]).filter(
          (k) => news[k] !== undefined && !same(news[k], d[k])
        );
        if (changed.length === 0) return d;
        return { ...d, ...Object.fromEntries(changed.map((k) => [k, news[k]])) };
      });
    },
    [update]
  );

  const tryGpuAgain = useCallback(() => {
    slidesTryGpuAgain().then(
      (answer) => learned({ backend: answer.backend }),
      (e: unknown) => say(`The GPU was not taken again: ${errorText(toWireError(e))}`)
    );
  }, [learned]);

  const { handle } = doc;
  const setPassword = useCallback<Deck["setPassword"]>(
    async (password) => {
      if (handle === undefined) return;
      try {
        const answer = await slidesSetPassword(handle, password);
        update((d) => ({ ...d, protected: answer.protected }), answer.modified);
        say(
          password === null
            ? "The password is removed when you save."
            : "The password takes effect when you save."
        );
      } catch (e) {
        say(`The password was not changed: ${errorText(toWireError(e))}`);
      }
    },
    [handle, update]
  );

  const edited = useCallback<Deck["edited"]>(
    (answer) => {
      update(
        (d) => ({
          ...d,
          slides: answer.slides ?? d.slides,
          sections: answer.sections ?? d.sections,
          width: answer.width ?? d.width,
          height: answer.height ?? d.height,
          edits: d.edits + 1,
          undoName: answer.undo,
          redoName: answer.redo,
        }),
        answer.modified
      );
    },
    [update]
  );

  return { ...doc, ...data, learned, tryGpuAgain, edited, setPassword };
}
