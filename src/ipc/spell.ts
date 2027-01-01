// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { Settings } from "./app";
import { invoke } from "./invoke";
import type { TextPos, TextTarget } from "./slides";
import type { WirePath } from "./wire-path";

// Spelling (kernkraft-tauri spell_cmds.rs) and the user's dictionary (store_cmds.rs). Places in
// text are in UTF-16 code units, as JavaScript counts them.

const cmd = (name: string) => `plugin:kernkraft-tauri|${name}`;

/** A word the dictionary does not know. */
export interface WireMisspelling {
  from: number;
  to: number;
  word: string;
}

export interface WireLanguages {
  /** `path` is null for a dictionary bundled with Kern. */
  languages: { tag: string; path: WirePath | null }[];
  /** The dictionaries or folders that could not be listed, and why. */
  problems: string[];
}

/** A word of a slide no dictionary knows, in the language it was checked in. */
export interface SlideMisspelling {
  target: TextTarget;
  from: TextPos;
  to: TextPos;
  word: string;
  language: string;
}

export interface SlideSpelling {
  marks: SlideMisspelling[];
  /** The languages with no dictionary: their text has no marks. */
  missing: string[];
}

export const spellCheck = (text: string, language: string, markdown: boolean) =>
  invoke<WireMisspelling[]>(cmd("spell_check"), { text, language, markdown });

export const spellSuggest = (word: string, language: string, most: number) =>
  invoke<string[]>(cmd("spell_suggest"), { word, language, most });

export const spellLanguages = () => invoke<WireLanguages>(cmd("spell_languages"));

/** `language` is for the text the deck names none for. */
export const slidesSpelling = (handle: number, slide: number, language: string) =>
  invoke<SlideSpelling>(cmd("slides_spelling"), {
    request: { handle, slide, language, job: null },
  });

/** Adds a word to the user's dictionary, or with `add` off takes it out. */
export const spellingWord = (word: string, add: boolean) =>
  invoke<Settings>("spelling_word", { word, add });
