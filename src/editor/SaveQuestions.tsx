// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useRef } from "react";
import type { SaveQuestion } from "../ipc";
import { Modal } from "../ops/Modal";

type Noun = "presentation" | "book";

const SAYS: Record<SaveQuestion, (noun: Noun) => string> = {
  removesSignature: (noun) =>
    `This ${noun} is signed. The signature will not hold for the changed file, so it is removed.`,
  dropsMacros: () =>
    "This kind of file holds no macros, so the macros are left out. To keep them, cancel and use a name ending in .pptm.",
};

// What a save would lose, to be agreed to before anything is written.
export function SaveQuestions(props: {
  noun: Noun;
  asks: readonly SaveQuestion[];
  onSave(): void;
  onClose(): void;
}) {
  const cancel = useRef<HTMLButtonElement>(null);
  return (
    <Modal
      role="alertdialog"
      label={`Save this ${props.noun}`}
      initialFocus={cancel}
      onEscape={props.onClose}
      testId="save-questions"
    >
      <h2 className="kern-modal-title">Save this {props.noun}?</h2>
      {props.asks.map((ask) => (
        <p key={ask} className="kern-modal-text">
          {SAYS[ask](props.noun)}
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
