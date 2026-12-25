// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useRef } from "react";
import { ChevronDown, ChevronUp, X } from "lucide-react";

// The find bar above a book's text, as a deck's: Enter and F3 go to the next match, Shift with
// either to the previous, Ctrl+F selects the question, Escape closes the bar. While the book is
// edited, matches can be replaced.

export interface FindQuestion {
  query: string;
  replacement: string;
  matchCase: boolean;
  wholeWord: boolean;
}

export function BookFindBar(props: {
  question: FindQuestion;
  /** The replacement is asked for too. */
  replacing: boolean;
  status: string;
  /** Raised to focus the question again. */
  focus: number;
  onChange(part: Partial<FindQuestion>): void;
  onStep(direction: 1 | -1): void;
  onReplace(all: boolean): void;
  onClose(): void;
}) {
  const { question, replacing, status, focus } = props;
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [focus]);
  const keys = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === "F3") {
      e.preventDefault();
      if (!e.nativeEvent.isComposing) props.onStep(e.shiftKey ? -1 : 1);
    } else if (e.key.toLowerCase() === "f" && e.ctrlKey && !e.shiftKey && !e.altKey) {
      e.preventDefault();
      e.currentTarget.select();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      props.onClose();
    }
  };
  return (
    <div className="kern-pdf-find" role="search" aria-label="Find in the book">
      <input
        ref={input}
        type="search"
        className="kern-modal-input kern-pdf-find-input"
        aria-label="Find"
        placeholder="Find in the book"
        spellCheck={false}
        autoComplete="off"
        value={question.query}
        onChange={(e) => props.onChange({ query: e.target.value })}
        onKeyDown={keys}
      />
      <button
        type="button"
        className="kern-button kern-pdf-find-option"
        aria-pressed={question.matchCase}
        onClick={() => props.onChange({ matchCase: !question.matchCase })}
      >
        Match case
      </button>
      <button
        type="button"
        className="kern-button kern-pdf-find-option"
        aria-pressed={question.wholeWord}
        onClick={() => props.onChange({ wholeWord: !question.wholeWord })}
      >
        Whole words
      </button>
      {replacing && (
        <>
          <input
            type="text"
            className="kern-modal-input kern-pdf-find-input"
            aria-label="Replace with"
            placeholder="Replace with"
            spellCheck={false}
            autoComplete="off"
            value={question.replacement}
            onChange={(e) => props.onChange({ replacement: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Escape") keys(e);
            }}
          />
          <button
            type="button"
            className="kern-button"
            disabled={question.query === ""}
            onClick={() => props.onReplace(false)}
          >
            Replace
          </button>
          <button
            type="button"
            className="kern-button"
            disabled={question.query === ""}
            onClick={() => props.onReplace(true)}
          >
            Replace all
          </button>
        </>
      )}
      <span className="kern-pdf-find-count" role="status" aria-live="polite">
        {status}
      </span>
      <button
        type="button"
        className="kern-pdf-tool"
        aria-label="Previous match"
        title="Previous match (Shift+F3)"
        disabled={question.query === ""}
        onClick={() => props.onStep(-1)}
      >
        <ChevronUp size={16} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="kern-pdf-tool"
        aria-label="Next match"
        title="Next match (F3)"
        disabled={question.query === ""}
        onClick={() => props.onStep(1)}
      >
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="kern-pdf-tool"
        aria-label="Close find"
        title="Close (Escape)"
        onClick={props.onClose}
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
}
