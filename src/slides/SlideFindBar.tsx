// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useRef } from "react";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { useSlideFind } from "./slide-find";

// The find bar above a slide, as a PDF's (pdf/FindBar.tsx): Enter and F3 go to the next match,
// Shift with either to the previous, Ctrl+F selects the question, Escape closes the bar.
export function SlideFindBar({ tabId }: { tabId: string }) {
  const find = useSlideFind((s) => s.byTab[tabId]);
  const input = useRef<HTMLInputElement>(null);
  const focus = find?.focus ?? 0;
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [focus]);
  if (!find?.open) return null;
  const { query, matchCase, matches, current, searching, error } = find;
  const store = useSlideFind.getState();

  let status: string;
  if (error) status = error;
  else if (query.trim() === "") status = "";
  else if (matches.length > 0) status = `${current + 1} of ${matches.length}`;
  else status = searching ? "Searching…" : "No matches";

  return (
    <div
      className="kern-pdf-find"
      role="search"
      aria-label="Find in the presentation"
      data-testid="slide-find"
    >
      <input
        ref={input}
        type="search"
        className="kern-modal-input kern-pdf-find-input"
        aria-label="Find"
        placeholder="Find in the presentation"
        spellCheck={false}
        autoComplete="off"
        value={query}
        onChange={(e) => store.patch(tabId, { query: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === "F3") {
            e.preventDefault();
            store.step(tabId, e.shiftKey ? -1 : 1);
          } else if (e.key.toLowerCase() === "f" && e.ctrlKey && !e.shiftKey && !e.altKey) {
            e.preventDefault();
            e.currentTarget.select();
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            store.close(tabId);
          }
        }}
      />
      <button
        type="button"
        className="kern-button kern-pdf-find-option"
        aria-pressed={matchCase}
        onClick={() => store.patch(tabId, { matchCase: !matchCase })}
      >
        Match case
      </button>
      <span
        className="kern-pdf-find-count"
        role="status"
        aria-live="polite"
        data-testid="slide-find-count"
      >
        {status}
      </span>
      <button
        type="button"
        className="kern-pdf-tool"
        aria-label="Previous match"
        title="Previous match (Shift+F3)"
        disabled={matches.length === 0}
        onClick={() => store.step(tabId, -1)}
      >
        <ChevronUp size={16} aria-hidden />
      </button>
      <button
        type="button"
        className="kern-pdf-tool"
        aria-label="Next match"
        title="Next match (F3)"
        disabled={matches.length === 0}
        onClick={() => store.step(tabId, 1)}
      >
        <ChevronDown size={16} aria-hidden />
      </button>
      <button
        type="button"
        className="kern-pdf-tool"
        aria-label="Close find"
        title="Close (Escape)"
        onClick={() => store.close(tabId)}
      >
        <X size={16} aria-hidden />
      </button>
    </div>
  );
}
