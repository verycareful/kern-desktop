// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useRef } from "react";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import {
  closePreviewFind,
  setPreviewOption,
  setPreviewQuery,
  stepPreviewFind,
  usePreviewFind,
} from "./preview-find";

// The find bar above the Markdown preview, laid out as the PDF tab's (pdf/FindBar.tsx, whose
// styles it shares): the question, the two options, where the shown match is and the way from one
// to the next. Enter and F3 go to the next match, Shift+Enter and Shift+F3 to the previous,
// Ctrl+F selects the question again, Escape closes the bar and gives the focus back to the page.
export function PreviewFindBar(props: { tabId: string; onClose(): void }) {
  const { tabId, onClose } = props;
  const find = usePreviewFind((s) => s.byTab[tabId]);
  const input = useRef<HTMLInputElement>(null);
  const focus = find?.focus ?? 0;
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [focus]);
  if (!find?.open) return null;
  const { query, matchCase, wholeWord, total, current } = find;

  let status = "";
  if (query !== "" && total !== null) status = total > 0 ? `${current} of ${total}` : "No matches";
  const close = () => {
    closePreviewFind(tabId);
    onClose();
  };

  return (
    <div
      className="kern-pdf-find"
      role="search"
      aria-label="Find in the preview"
      data-testid="preview-find"
    >
      <input
        ref={input}
        type="search"
        className="kern-modal-input kern-pdf-find-input"
        aria-label="Find"
        placeholder="Find in the preview"
        spellCheck={false}
        autoComplete="off"
        value={query}
        onChange={(e) => setPreviewQuery(tabId, e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === "F3") {
            e.preventDefault();
            void stepPreviewFind(tabId, e.shiftKey ? -1 : 1);
          } else if (e.key.toLowerCase() === "f" && e.ctrlKey && !e.shiftKey && !e.altKey) {
            e.preventDefault();
            e.currentTarget.select();
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            close();
          }
        }}
      />
      <button
        type="button"
        className="kern-button kern-pdf-find-option"
        aria-pressed={matchCase}
        onClick={() => setPreviewOption(tabId, "matchCase", !matchCase)}
      >
        Match case
      </button>
      <button
        type="button"
        className="kern-button kern-pdf-find-option"
        aria-pressed={wholeWord}
        onClick={() => setPreviewOption(tabId, "wholeWord", !wholeWord)}
      >
        Whole word
      </button>
      <span
        className="kern-pdf-find-count"
        role="status"
        aria-live="polite"
        data-testid="preview-find-count"
      >
        {status}
      </span>
      <button
        type="button"
        className="kern-pdf-tool"
        aria-label="Previous match"
        title="Previous match (Shift+F3)"
        disabled={!total}
        onClick={() => void stepPreviewFind(tabId, -1)}
      >
        <ChevronUp size={16} aria-hidden />
      </button>
      <button
        type="button"
        className="kern-pdf-tool"
        aria-label="Next match"
        title="Next match (F3)"
        disabled={!total}
        onClick={() => void stepPreviewFind(tabId, 1)}
      >
        <ChevronDown size={16} aria-hidden />
      </button>
      <button
        type="button"
        className="kern-pdf-tool"
        aria-label="Close find"
        title="Close (Escape)"
        onClick={close}
      >
        <X size={16} aria-hidden />
      </button>
    </div>
  );
}
