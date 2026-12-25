// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useRef, useState } from "react";
import { Modal } from "../ops/Modal";
import { NumberField, SelectField } from "./panels/fields";
import { SLIDE_SIDE_LEAST_PT, SLIDE_SIDE_MOST_PT, SLIDE_SIZES } from "./slide-sizes";

const CUSTOM = "custom";
const OPTIONS = [...SLIDE_SIZES.map((s) => [s.id, s.label] as const), [CUSTOM, "Custom"] as const];

const side = (text: string): number | null => {
  const n = Number(text);
  return text.trim() !== "" && n >= SLIDE_SIDE_LEAST_PT && n <= SLIDE_SIDE_MOST_PT ? n : null;
};

/** The size of every slide of the deck, in points, and whether the objects are scaled to it. */
export function SlideSizeDialog(props: {
  width: number;
  height: number;
  onSize(width: number, height: number, scale: boolean): void;
  onClose(): void;
}) {
  const first = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(String(props.width));
  const [height, setHeight] = useState(String(props.height));
  const [scale, setScale] = useState(true);
  const shape =
    SLIDE_SIZES.find((s) => String(s.width) === width && String(s.height) === height)?.id ?? CUSTOM;
  const w = side(width);
  const h = side(height);
  return (
    <Modal
      role="dialog"
      label="Slide size"
      initialFocus={first}
      onEscape={props.onClose}
      testId="slide-size"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (w === null || h === null) return;
          props.onSize(w, h, scale);
          props.onClose();
        }}
      >
        <h2 className="kern-modal-title">Slide size</h2>
        <div ref={first} tabIndex={-1} className="kern-slide-dialog-fields">
          <SelectField
            label="Slide shape"
            value={shape}
            options={OPTIONS}
            onChange={(id) => {
              const picked = SLIDE_SIZES.find((s) => s.id === id);
              if (!picked) return;
              setWidth(String(picked.width));
              setHeight(String(picked.height));
            }}
          />
          <NumberField
            label="Width (pt)"
            value={width}
            onChange={setWidth}
            min={SLIDE_SIDE_LEAST_PT}
            max={SLIDE_SIDE_MOST_PT}
          />
          <NumberField
            label="Height (pt)"
            value={height}
            onChange={setHeight}
            min={SLIDE_SIDE_LEAST_PT}
            max={SLIDE_SIDE_MOST_PT}
          />
          <label>
            <input type="checkbox" checked={scale} onChange={(e) => setScale(e.target.checked)} />
            Scale the objects to fit
          </label>
        </div>
        <div className="kern-modal-actions">
          <button type="submit" className="kern-button" disabled={w === null || h === null}>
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
