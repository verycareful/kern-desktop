// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { slidesSlide, toWireError, type SlideContent, type WireError } from "../ipc";
import type { Deck } from "./useDeck";

export interface SlideLoad {
  /** The slide's layers and notes; absent until read. Never those of another slide. */
  content?: SlideContent;
  error?: WireError;
  /** Reads the slide again, when a picture of it was refused as out of date. */
  refresh(): void;
}

/** The layers of slide `slide` of `deck`, read when the slide or the opening changes. */
export function useSlideContent(deck: Deck, slide: number): SlideLoad {
  const { handle, opening, learned } = deck;
  const [asked, setAsked] = useState(0);
  const key = `${opening}/${slide}`;
  const [loaded, setLoaded] = useState<{ key: string; content?: SlideContent; error?: WireError }>({
    key,
  });
  // Reads are numbered, so that one answered late does not take the place of a newer one. A newer
  // read under way does not throw an answer away: while typing there is always one.
  const reads = useRef({ asked: 0, taken: 0 });
  const current = useRef(key);
  useLayoutEffect(() => {
    current.current = key;
  });
  useEffect(() => {
    if (handle === undefined) return;
    const read = ++reads.current.asked;
    const newer = () => {
      if (read < reads.current.taken || key !== current.current) return false;
      reads.current.taken = read;
      return true;
    };
    slidesSlide(handle, slide).then(
      (content) => {
        if (!newer()) return;
        setLoaded({ key, content });
        learned({ replacedFonts: content.replacedFonts, problems: content.problems });
      },
      (e: unknown) => {
        if (newer()) setLoaded({ key, error: toWireError(e) });
      }
    );
  }, [handle, slide, key, asked, learned]);
  const refresh = useCallback(() => setAsked((n) => n + 1), []);
  return loaded.key === key
    ? { content: loaded.content, error: loaded.error, refresh }
    : { refresh };
}
