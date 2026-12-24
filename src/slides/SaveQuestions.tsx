// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useRef } from "react";
import type { SaveQuestion } from "../ipc";
import { Modal } from "../ops/Modal";

const SAYS: Record<SaveQuestion, string> = {
  removesSignature:
    "This presentation is signed. The signature will not hold for the changed file, so it is removed.",
  dropsMacros: "This kind of file holds no macros, so the macros are left out.",
};

// What a save would lose, to be agreed to before anything is written.
export function SaveQuestions(props: {
  asks: readonly SaveQuestion[];
  onSave(): void;
  onClose(): void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  return (
    <Modal
      role="alertdialog"
      label="Save this presentation"
      initialFocus={cancel}
      onEscape={props.onClose}
      testId="slide-save-questions"
    >
      <h2 className="kern-modal-title">Save this presentation?</h2>
      {props.asks.map((ask) => (
        <p key={ask} className="kern-modal-text">
          {SAYS[ask]}
        </p>
      ))}
      <div className="kern-modal-actions">
        <button type="button" className="kern-button" onClick={props.onSave}>
          Save
        </button>
        <button type="button" ref={cancel} className="kern-button" onClick={props.onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}
