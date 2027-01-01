// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useRef, useState } from "react";
import { MOST_NEW_PAGES, pageCount, PAPER_SIZES, type PaperId } from "../files/paper-sizes";
import { Modal } from "../ops/Modal";
import { usePageSelection } from "./page-selection";
import type { PdfDoc } from "./usePdfDoc";

type Where = "after" | "before" | "end";

// Adds blank pages to the open PDF, as one step of undo. Without a paper chosen each new page
// takes the size of the page beside it.
export function BlankPagesDialog(props: {
  tabId: string;
  doc: PdfDoc;
  /** The page in view, from 0. */
  page: number;
  onClose(): void;
}) {
  const { doc, page, onClose } = props;
  const [count, setCount] = useState("1");
  const [where, setWhere] = useState<Where>("after");
  const [paper, setPaper] = useState<PaperId | "">("");
  const input = useRef<HTMLInputElement>(null);
  const pages = pageCount(count);
  const add = () => {
    if (pages === null) return;
    const at = where === "end" ? doc.pages : where === "after" ? page + 1 : page;
    const size = PAPER_SIZES.find((s) => s.id === paper);
    onClose();
    // The pages chosen before point at other pages afterwards.
    void doc
      .apply({
        op: "insertBlankPages",
        at,
        count: pages,
        ...(size && { size: [size.width, size.height] }),
      })
      .then(() => usePageSelection.getState().clear(props.tabId));
  };
  return (
    <Modal
      role="dialog"
      label="Add blank pages"
      initialFocus={input}
      onEscape={onClose}
      testId="blank-pages-dialog"
    >
      <h2 className="kern-modal-title">Add blank pages</h2>
      <label className="kern-modal-text">
        Pages
        <input
          ref={input}
          type="number"
          min={1}
          max={MOST_NEW_PAGES}
          className="kern-modal-input"
          value={count}
          onChange={(e) => setCount(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
      </label>
      <label className="kern-modal-text">
        Where
        <select
          className="kern-modal-input"
          value={where}
          onChange={(e) => setWhere(e.target.value as Where)}
        >
          <option value="after">After page {page + 1}</option>
          <option value="before">Before page {page + 1}</option>
          <option value="end">At the end</option>
        </select>
      </label>
      <label className="kern-modal-text">
        Paper
        <select
          className="kern-modal-input"
          value={paper}
          onChange={(e) => setPaper(e.target.value as PaperId | "")}
        >
          <option value="">As the page beside them</option>
          {PAPER_SIZES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
      <div className="kern-modal-actions">
        <button type="button" className="kern-button" disabled={pages === null} onClick={add}>
          Add
        </button>
        <button type="button" className="kern-button" onClick={onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}
