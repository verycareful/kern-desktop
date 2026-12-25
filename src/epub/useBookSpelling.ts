// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useMemo, useState, type RefObject } from "react";
import { misspellings, SPELL_PAUSE_MS, useSpelling } from "../spell/spelling";
import { textOf } from "./book-text";

// The unknown words of the chapter in view, checked once its text has rested, while it is typed
// in. The blocks go to the checker as one text, a paragraph each, in the book's language.

export interface Misspelling {
  block: number;
  from: number;
  to: number;
  word: string;
}

const NONE: readonly Misspelling[] = [];
const BETWEEN = "\n\n";

export function useBookSpelling(
  page: RefObject<HTMLElement | null>,
  options: {
    enabled: boolean;
    /** The book's own; the setting's where the book names none. */
    language: string;
    document: string;
    /** A new value after each change of the text. */
    changed: unknown;
  }
): { marks: readonly Misspelling[]; language: string } {
  const { enabled, document, changed } = options;
  const { on, language: chosen, words, ignored } = useSpelling(document);
  const language = options.language || chosen;
  const [found, setFound] = useState<readonly Misspelling[]>(NONE);
  const active = enabled && on;

  useEffect(() => {
    if (!active) return;
    let current = true;
    const check = async () => {
      const element = page.current;
      if (!element) return;
      const blocks: { block: number; text: string; at: number }[] = [];
      let at = 0;
      for (const block of element.querySelectorAll<HTMLElement>("[data-block][contenteditable]")) {
        const text = textOf(block);
        blocks.push({ block: Number(block.dataset.block), text, at });
        at += text.length + BETWEEN.length;
      }
      const missing = await misspellings(blocks.map((b) => b.text).join(BETWEEN), language, false);
      if (!current) return;
      let index = 0;
      const marks: Misspelling[] = [];
      for (const word of missing) {
        while (index + 1 < blocks.length && blocks[index + 1]!.at <= word.from) index += 1;
        const block = blocks[index];
        if (!block) break;
        marks.push({
          block: block.block,
          from: word.from - block.at,
          to: word.to - block.at,
          word: word.word,
        });
      }
      setFound(marks);
    };
    const timer = setTimeout(() => void check(), SPELL_PAUSE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [active, page, language, words, changed]);

  const marks = useMemo(() => {
    const element = page.current;
    if (!active || !element) return NONE;
    // A mark whose word is no longer where it was found waits for the next check.
    return found.filter((m) => {
      const block = element.querySelector(`[data-block="${m.block}"]`);
      return !ignored.has(m.word) && block !== null && textOf(block).slice(m.from, m.to) === m.word;
    });
    // `changed` stands for the page's text, which is read here.
  }, [active, found, ignored, page, changed]); // eslint-disable-line react-hooks/exhaustive-deps

  return { marks, language };
}
