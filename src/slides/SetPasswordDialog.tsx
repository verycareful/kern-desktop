// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useRef, useState } from "react";
import { Modal } from "../ops/Modal";

// The password a presentation is to be saved with, typed twice: nothing can open the file again
// without it, so a slip of the finger must not set it.
export function SetPasswordDialog(props: {
  /** The deck has a password now, which this replaces. */
  changing: boolean;
  onSet(password: string): void;
  onClose(): void;
}) {
  const first = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [differs, setDiffers] = useState(false);
  const title = props.changing ? "Change the password" : "Set a password";
  return (
    <Modal
      role="dialog"
      label={title}
      initialFocus={first}
      onEscape={props.onClose}
      testId="set-password"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!password) return;
          if (password !== again) {
            setDiffers(true);
            return;
          }
          props.onSet(password);
          props.onClose();
        }}
      >
        <h2 className="kern-modal-title">{title}</h2>
        <p className="kern-modal-text">
          Opening the file will need it. A forgotten password cannot be recovered.
        </p>
        <label className="kern-modal-text">
          Password
          <input
            ref={first}
            type="password"
            className="kern-modal-input"
            autoComplete="new-password"
            spellCheck={false}
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setDiffers(false);
            }}
          />
        </label>
        <label className="kern-modal-text">
          Password again
          <input
            type="password"
            className="kern-modal-input"
            autoComplete="new-password"
            spellCheck={false}
            value={again}
            onChange={(e) => {
              setAgain(e.target.value);
              setDiffers(false);
            }}
          />
        </label>
        {differs && (
          <p role="alert" className="kern-modal-error">
            The two passwords are not the same.
          </p>
        )}
        <div className="kern-modal-actions">
          <button type="submit" className="kern-button" disabled={!password || !again}>
            Set password
          </button>
          <button type="button" className="kern-button" onClick={props.onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
