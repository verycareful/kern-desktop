// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { slidesFind, toWireError, type SlideInfo, type SlidesHandle, type TextRange } from "../ipc";
import { errorText } from "../ops/error-text";
import type { TextSession } from "./text-session";

// Find and replace in the text of the slides' own shapes and tables. The match in view is
// selected in the slide.
export function ReplaceBar(props: {
  handle: SlidesHandle;
  session: TextSession;
  slides: readonly SlideInfo[];
  /** The position of the slide in view. */
  current: number;
  /** Raised to focus the question again. */
  focus: number;
  /** Brings the match's slide into view and selects it. */
  onShow(match: TextRange): void;
  onClose(): void;
}) {
  const { handle, session, onShow } = props;
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [status, setStatus] = useState("");
  // The match in view, among those of the last search.
  const found = useRef<{ key: string; at: number }>({ key: "", at: -1 });
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [props.focus]);

  const key = JSON.stringify([query, matchCase, wholeWord]);
  const search = async () => {
    await session.idle();
    return (await slidesFind(handle, query, matchCase, wholeWord)).matches;
  };
  const say = (e: unknown) => setStatus(errorText(toWireError(e)));

  /** Shows the match at `at`, going round, or says there is none. */
  const showAt = (matches: TextRange[], at: number) => {
    if (matches.length === 0) {
      found.current = { key, at: -1 };
      setStatus("No matches");
      return;
    }
    const index = at % matches.length;
    found.current = { key, at: index };
    setStatus(`${index + 1} of ${matches.length}`);
    onShow(matches[index]!);
  };

  const next = () => {
    if (query === "") return;
    search().then((matches) => {
      if (found.current.key === key) return showAt(matches, found.current.at + 1);
      // A new question starts at the slide in view.
      const positions = new Map(props.slides.map((s, i) => [s.id, i]));
      const from = matches.findIndex((m) => (positions.get(m.target.slide) ?? 0) >= props.current);
      showAt(matches, Math.max(0, from));
    }, say);
  };

  const replace = () => {
    if (found.current.key !== key || found.current.at < 0) return next();
    search().then(async (matches) => {
      const match = matches[found.current.at];
      if (!match) return showAt(matches, 0);
      session.replace(match, replacement);
      const after = await search();
      // Where the replacement still matches, the next one stands one further.
      const stays = after.length === matches.length ? 1 : 0;
      showAt(after, found.current.at + stays);
    }, say);
  };

  const replaceAll = () => {
    if (query === "") return;
    search().then(async (matches) => {
      if (matches.length === 0) return showAt(matches, 0);
      await session.replaceAll(query, matchCase, wholeWord, replacement);
      found.current = { key: "", at: -1 };
      setStatus(matches.length === 1 ? "Replaced 1 match" : `Replaced ${matches.length} matches`);
    }, say);
  };

  const keys = (e: React.KeyboardEvent, enter: () => void) => {
    if (e.key === "Enter") {
      e.preventDefault();
      enter();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      props.onClose();
    }
  };

  return (
    <div
      className="kern-pdf-find"
      role="search"
      aria-label="Find and replace"
      data-testid="slide-replace"
    >
      <input
        ref={input}
        type="search"
        className="kern-modal-input kern-pdf-find-input"
        aria-label="Find what"
        placeholder="Find what"
        spellCheck={false}
        autoComplete="off"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setStatus("");
        }}
        onKeyDown={(e) => keys(e, next)}
      />
      <input
        type="text"
        className="kern-modal-input kern-pdf-find-input"
        aria-label="Replace with"
        placeholder="Replace with"
        spellCheck={false}
        autoComplete="off"
        value={replacement}
        onChange={(e) => setReplacement(e.target.value)}
        onKeyDown={(e) => keys(e, replace)}
      />
      <button
        type="button"
        className="kern-button kern-pdf-find-option"
        aria-pressed={matchCase}
        onClick={() => setMatchCase(!matchCase)}
      >
        Match case
      </button>
      <button
        type="button"
        className="kern-button kern-pdf-find-option"
        aria-pressed={wholeWord}
        onClick={() => setWholeWord(!wholeWord)}
      >
        Whole word
      </button>
      <button type="button" className="kern-button" onClick={next}>
        Find next
      </button>
      <button type="button" className="kern-button" onClick={replace}>
        Replace
      </button>
      <button type="button" className="kern-button" onClick={replaceAll}>
        Replace all
      </button>
      <span className="kern-pdf-find-count" role="status" aria-live="polite">
        {status}
      </span>
      <button
        type="button"
        className="kern-pdf-tool"
        aria-label="Close find and replace"
        title="Close (Escape)"
        onClick={props.onClose}
      >
        <X size={16} aria-hidden />
      </button>
    </div>
  );
}
