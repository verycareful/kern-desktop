// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useRef, useState } from "react";
import type { ShapeFill } from "../ipc";
import { Modal } from "../ops/Modal";
import { ColourField, NumberField, SelectField } from "./panels/fields";
import { numberIn, rgb, share } from "./panels/values";

const KINDS = [
  ["solid", "Solid colour"],
  ["gradient", "Gradient"],
  ["picture", "Picture"],
  ["layout", "From the layout"],
] as const;

/**
 * The background of the chosen slides or of all: a colour, a gradient, a picture, or the
 * layout's own.
 */
export function BackgroundDialog(props: {
  onFill(fill: ShapeFill | null, all: boolean): void;
  /** Asks for the picture. */
  onPicture(tile: boolean, all: boolean): void;
  onClose(): void;
}) {
  const first = useRef<HTMLDivElement>(null);
  const [kind, setKind] = useState("solid");
  const [colour, setColour] = useState("#ffffff");
  const [to, setTo] = useState("#4472c4");
  const [angle, setAngle] = useState("90");
  const [transparency, setTransparency] = useState("0");
  const [tile, setTile] = useState(false);
  const fill = (): ShapeFill | null => {
    if (kind === "layout") return null;
    if (kind === "gradient") {
      return {
        gradient: {
          stops: [
            [0, rgb(colour)],
            [1, rgb(to)],
          ],
          angle: numberIn(angle, 0),
        },
      };
    }
    return { solid: { colour: rgb(colour), transparency: share(transparency) } };
  };
  const apply = (all: boolean) => {
    if (kind === "picture") props.onPicture(tile, all);
    else props.onFill(fill(), all);
    props.onClose();
  };
  return (
    <Modal
      role="dialog"
      label="Format background"
      initialFocus={first}
      onEscape={props.onClose}
      testId="slide-background"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          apply(false);
        }}
      >
        <h2 className="kern-modal-title">Format background</h2>
        <div ref={first} tabIndex={-1} className="kern-slide-dialog-fields">
          <SelectField label="Fill" value={kind} onChange={setKind} options={KINDS} />
          {(kind === "solid" || kind === "gradient") && (
            <ColourField label="Colour" value={colour} onChange={setColour} />
          )}
          {kind === "picture" && (
            <label>
              Tile the picture
              <input type="checkbox" checked={tile} onChange={(e) => setTile(e.target.checked)} />
            </label>
          )}
          {kind === "solid" && (
            <NumberField
              label="Transparency (%)"
              value={transparency}
              onChange={setTransparency}
              min={0}
              max={100}
            />
          )}
          {kind === "gradient" && (
            <>
              <ColourField label="Gradient to" value={to} onChange={setTo} />
              <NumberField label="Gradient angle" value={angle} onChange={setAngle} />
            </>
          )}
        </div>
        <div className="kern-modal-actions">
          <button type="submit" className="kern-button">
            Apply
          </button>
          <button type="button" className="kern-button" onClick={() => apply(true)}>
            Apply to all slides
          </button>
          <button type="button" className="kern-button" onClick={props.onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
