// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useRef, useState } from "react";
import { Modal } from "../ops/Modal";

// Asks for the title of a chapter: a new one's, or another for one that has a title.
export function ChapterDialog(props: {
  heading: string;
  title: string;
  action: string;
  onDone(title: string): void;
  onCancel(): void;
}) {
  const [title, setTitle] = useState(props.title);
  const input = useRef<HTMLInputElement>(null);
  const done = () => {
    if (title.trim() !== "") props.onDone(title.trim());
  };
  return (
    <Modal
      role="dialog"
      label={props.heading}
      initialFocus={input}
      onEscape={props.onCancel}
      testId="chapter-dialog"
    >
      <h2 className="kern-modal-title">{props.heading}</h2>
      <input
        ref={input}
        type="text"
        className="kern-modal-input"
        aria-label="Chapter title"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            done();
          }
        }}
      />
      <div className="kern-modal-actions">
        <button type="button" className="kern-button" disabled={title.trim() === ""} onClick={done}>
          {props.action}
        </button>
        <button type="button" className="kern-button" onClick={props.onCancel}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}
