// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useDocErrors, type ErrorEntry } from "./error-list";
import { plural } from "../ops/labels";

// The list of a document's syntax errors, under the editor while Show errors
// (Ctrl+Shift+M) has it open. Each entry names its line and column and its
// message; choosing one (a click, or Enter) puts the cursor there. Escape
// closes the list and gives the editor the focus back.

const EMPTY: readonly ErrorEntry[] = [];

export function ErrorPanel(props: {
  tabId: string;
  /** The file's name, for assistive technology. */
  name: string;
  onGoTo(entry: ErrorEntry): void;
  onClose(): void;
}) {
  const { tabId, name, onGoTo, onClose } = props;
  const open = useDocErrors((s) => Boolean(s.panelOpen[tabId]));
  const entries = useDocErrors((s) => s.byTab[tabId] ?? EMPTY);
  if (!open) return null;
  return (
    <section
      className="kern-error-panel"
      aria-label={`Errors in ${name}`}
      data-testid="error-panel"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <header className="kern-error-panel-head">
        <span>{entries.length ? plural(entries.length, "error", "errors") : "No errors"}</span>
        <button type="button" className="kern-button" onClick={onClose}>
          Close
        </button>
      </header>
      {entries.length === 0 ? (
        <p className="kern-error-panel-empty">No errors in this file.</p>
      ) : (
        <ul className="kern-error-panel-list">
          {entries.map((e) => (
            <li key={`${e.from}:${e.to}:${e.message}`}>
              <button
                type="button"
                className="kern-error-panel-entry"
                onClick={() => onGoTo(e)}
                onKeyDown={(k) => {
                  if (k.key === "Enter") {
                    k.preventDefault();
                    onGoTo(e);
                  }
                }}
              >
                <span className="kern-error-panel-where">
                  Ln {e.line}, Col {e.col}
                </span>
                <span>{e.message}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
