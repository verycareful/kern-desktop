// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { createContext, useContext, useMemo } from "react";
import { create } from "zustand";
import { spellCheck, spellSuggest, spellingWord, toWireError, type WireMisspelling } from "../ipc";
import { useViewSettings } from "../files/view-settings";
import type { MenuSection } from "../keys/ActionMenu";
import type { Action } from "../keys/actions";
import { errorText } from "../ops/error-text";
import { useOps } from "../ops/useOps";

// What every editor of prose shares for spelling: whether it is on and in what language, the
// words ignored in a document until it is closed, the check itself, and the entries of the menu
// over an unknown word. Each editor draws its own marks. Nothing here changes a text by itself.

/** How long a text must rest before it is checked again. */
export const SPELL_PAUSE_MS = 500;
/** Marks the menu, so that a box that closes on a press outside it stays open for one in here. */
export const SPELL_MENU_ATTR = "data-spell-menu";
/**
 * The most suggestions a menu offers. Ten, so that a capitalised slip still shows its word: for
 * "Teh" the checker lists "The" ninth.
 */
const SUGGESTIONS = 10;

/** The document a text box belongs to, for the words ignored in it. */
export const SpellDocument = createContext("");

export interface Spelling {
  /** Off too until the settings are read. */
  on: boolean;
  language: string;
  /** The user's own words: the checker knows them, and a change means checking again. */
  words: readonly string[];
  ignored: ReadonlySet<string>;
}

const NONE: ReadonlySet<string> = new Set();

const useIgnored = create<{ byDocument: ReadonlyMap<string, ReadonlySet<string>> }>()(() => ({
  byDocument: new Map(),
}));

/** Leaves `word` unmarked in `document` until it is closed. */
export function ignoreWord(document: string, word: string): void {
  useIgnored.setState((s) => {
    const next = new Map(s.byDocument);
    next.set(document, new Set(next.get(document)).add(word));
    return { byDocument: next };
  });
}

/** The spelling settings as they stand for `document`; the context's document when not given. */
export function useSpelling(document?: string): Spelling {
  const context = useContext(SpellDocument);
  const loaded = useViewSettings((s) => s.loaded);
  const on = useViewSettings((s) => s.spelling);
  const language = useViewSettings((s) => s.spellingLanguage);
  const words = useViewSettings((s) => s.spellingWords);
  const ignored = useIgnored((s) => s.byDocument.get(document ?? context) ?? NONE);
  return useMemo(
    () => ({ on: loaded && on, language, words, ignored }),
    [loaded, on, language, words, ignored]
  );
}

const said = new Set<string>();

/** Says once that words of `language` are not checked. */
export function sayMissingDictionary(language: string): void {
  sayOnce(
    `no-dictionary:${language}`,
    `Spelling is not checked for ${language}: there is no dictionary for it.`
  );
}

function sayOnce(key: string, text: string): void {
  if (said.has(key)) return;
  said.add(key);
  useOps.getState().notify(text);
}

/** Says once what kept a check or its suggestions from being made. */
export function sayCheckFailed(error: unknown, language: string): void {
  const wire = toWireError(error);
  if (wire.kind === "NoDictionary") sayMissingDictionary(language);
  else sayOnce(`spelling:${wire.message}`, `Spelling is not checked: ${errorText(wire)}`);
}

/** The unknown words of `text`; none, with the reason said, when it cannot be checked. */
export async function misspellings(
  text: string,
  language: string,
  markdown: boolean
): Promise<WireMisspelling[]> {
  try {
    return await spellCheck(text, language, markdown);
  } catch (e) {
    sayCheckFailed(e, language);
    return [];
  }
}

/** An unknown word the menu was opened on. */
export interface SpellTarget {
  word: string;
  language: string;
  /** The document it is ignored in. */
  document: string;
  /** Puts `text` in the word's place; absent where the text cannot be changed. */
  replace?(text: string): void;
}

const entry = (id: string, label: string, run: () => void, enabled = true): Action => ({
  id: `spell.${id}`,
  label,
  area: "Edit",
  keys: [],
  when: "any",
  enabled: () => enabled,
  run,
});

/** The menu over `target`: its suggestions, Ignore and Add to dictionary. */
export async function spellSections(target: SpellTarget): Promise<MenuSection[]> {
  const { word, language, replace } = target;
  let suggestions: string[] = [];
  if (replace) {
    try {
      suggestions = await spellSuggest(word, language, SUGGESTIONS);
    } catch (e) {
      sayCheckFailed(e, language);
    }
  }
  const offered = suggestions.map((s, i) => entry(`suggest.${i}`, s, () => replace?.(s)));
  const add = () =>
    void spellingWord(word, true).catch((e: unknown) =>
      useOps
        .getState()
        .notify(`${word} was not added to the dictionary: ${errorText(toWireError(e))}`)
    );
  return [
    ...(replace
      ? [
          {
            title: "Spelling",
            actions: offered.length
              ? offered
              : [entry("none", "No suggestions", () => undefined, false)],
          },
        ]
      : []),
    {
      rule: replace !== undefined,
      actions: [
        entry("ignore", "Ignore", () => ignoreWord(target.document, word)),
        entry("add", "Add to dictionary", add),
      ],
    },
  ];
}
