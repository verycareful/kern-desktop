// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useRef, useState } from "react";
import type { BookOp } from "../ipc";
import { Modal } from "../ops/Modal";

const TITLE = "Book details";

export interface BookDetails {
  title: string;
  authors: readonly string[];
  language: string;
}

/** What differs between the details as they were and as typed; null for nothing. */
function detailsChange(was: BookDetails, typed: BookDetails): BookOp | null {
  const op: Extract<BookOp, { type: "setMetadata" }> = { type: "setMetadata" };
  if (typed.title.trim() !== was.title) op.title = typed.title.trim();
  const authors = typed.authors.map((a) => a.trim()).filter((a) => a !== "");
  if (authors.join("\n") !== was.authors.join("\n")) op.authors = authors;
  if (typed.language.trim() !== was.language) op.language = typed.language.trim();
  return Object.keys(op).length > 1 ? op : null;
}

export function BookDetailsDialog(props: {
  details: BookDetails;
  onSave(op: BookOp): void;
  onClose(): void;
}) {
  const [title, setTitle] = useState(props.details.title);
  const [authors, setAuthors] = useState(props.details.authors.join("\n"));
  const [language, setLanguage] = useState(props.details.language);
  const input = useRef<HTMLInputElement>(null);
  return (
    <Modal role="dialog" label={TITLE} initialFocus={input} onEscape={props.onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const op = detailsChange(props.details, {
            title,
            authors: authors.split("\n"),
            language,
          });
          if (op) props.onSave(op);
          props.onClose();
        }}
      >
        <h2 className="kern-modal-title">{TITLE}</h2>
        <label className="kern-modal-text">
          Title
          <input
            ref={input}
            type="text"
            className="kern-modal-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="kern-modal-text">
          Authors, one on each line
          <textarea
            className="kern-modal-input"
            rows={3}
            value={authors}
            onChange={(e) => setAuthors(e.target.value)}
          />
        </label>
        <label className="kern-modal-text">
          Language, as a tag such as en-GB
          <input
            type="text"
            className="kern-modal-input"
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
          />
        </label>
        <div className="kern-modal-actions">
          <button type="submit" className="kern-button" disabled={title.trim() === ""}>
            Save
          </button>
          <button type="button" className="kern-button" onClick={props.onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
