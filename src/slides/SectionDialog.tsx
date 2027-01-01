// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useRef, useState } from "react";
import { Modal } from "../ops/Modal";

export function SectionDialog(props: {
  title: string;
  name: string;
  onName(name: string): void;
  onClose(): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(props.name);
  return (
    <Modal
      role="dialog"
      label={props.title}
      initialFocus={input}
      onEscape={props.onClose}
      testId="slide-section"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() === "") return;
          props.onName(name.trim());
          props.onClose();
        }}
      >
        <h2 className="kern-modal-title">{props.title}</h2>
        <label className="kern-modal-text">
          Name of the section
          <input
            ref={input}
            type="text"
            className="kern-modal-input"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <div className="kern-modal-actions">
          <button type="submit" className="kern-button" disabled={name.trim() === ""}>
            OK
          </button>
          <button type="button" className="kern-button" onClick={props.onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
