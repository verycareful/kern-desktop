// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useRef, useState } from "react";
import { Modal } from "../ops/Modal";
import { SHAPE_GROUPS } from "./shape-gallery";

/** Every preset shape, in groups, narrowed by name; one press chooses it. */
export function ShapeDialog(props: {
  title: string;
  onChoose(preset: string): void;
  onClose(): void;
}) {
  const first = useRef<HTMLInputElement>(null);
  const [sought, setSought] = useState("");
  const wanted = sought.trim().toLowerCase();
  const groups = SHAPE_GROUPS.map((g) => ({
    name: g.name,
    shapes: g.shapes.filter(([, label]) => label.toLowerCase().includes(wanted)),
  })).filter((g) => g.shapes.length > 0);
  return (
    <Modal
      role="dialog"
      label={props.title}
      initialFocus={first}
      onEscape={props.onClose}
      testId="slide-shape-gallery"
    >
      <h2 className="kern-modal-title">{props.title}</h2>
      <input
        ref={first}
        className="kern-modal-input"
        aria-label="Find a shape by name"
        value={sought}
        onChange={(e) => setSought(e.target.value)}
      />
      <div className="kern-shape-gallery">
        {groups.map((g) => (
          <section key={g.name} aria-label={g.name}>
            <h3>{g.name}</h3>
            {g.shapes.map(([preset, label]) => (
              <button
                key={preset}
                type="button"
                className="kern-button"
                onClick={() => {
                  props.onChoose(preset);
                  props.onClose();
                }}
              >
                {label}
              </button>
            ))}
          </section>
        ))}
        {groups.length === 0 && <p>No shape has that name.</p>}
      </div>
      <div className="kern-modal-actions">
        <button type="button" className="kern-button" onClick={props.onClose}>
          Cancel
        </button>
      </div>
    </Modal>
  );
}
