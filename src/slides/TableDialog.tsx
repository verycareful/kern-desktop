// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useRef, useState } from "react";
import { Modal } from "../ops/Modal";

/** The most columns and rows PowerPoint offers a new table. */
const MOST_COLUMNS = 75;
const MOST_ROWS = 75;
const COLUMNS_FIRST = 5;
const ROWS_FIRST = 2;

const whole = (text: string, most: number): number | null => {
  const n = Number(text);
  return Number.isInteger(n) && n >= 1 && n <= most ? n : null;
};

export function TableDialog(props: {
  onInsert(rows: number, columns: number): void;
  onClose(): void;
}) {
  const first = useRef<HTMLInputElement>(null);
  const [columns, setColumns] = useState(String(COLUMNS_FIRST));
  const [rows, setRows] = useState(String(ROWS_FIRST));
  const [c, r] = [whole(columns, MOST_COLUMNS), whole(rows, MOST_ROWS)];
  const field = (
    label: string,
    value: string,
    set: (v: string) => void,
    most: number,
    ref?: React.Ref<HTMLInputElement>
  ) => (
    <label className="kern-modal-text">
      {label}
      <input
        ref={ref}
        type="number"
        min={1}
        max={most}
        className="kern-modal-input"
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
  return (
    <Modal
      role="dialog"
      label="Insert table"
      initialFocus={first}
      onEscape={props.onClose}
      testId="slide-table-size"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (c === null || r === null) return;
          props.onInsert(r, c);
          props.onClose();
        }}
      >
        <h2 className="kern-modal-title">Insert table</h2>
        {field("Columns", columns, setColumns, MOST_COLUMNS, first)}
        {field("Rows", rows, setRows, MOST_ROWS)}
        <div className="kern-modal-actions">
          <button type="submit" className="kern-button" disabled={c === null || r === null}>
            Insert
          </button>
          <button type="button" className="kern-button" onClick={props.onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
