// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useState } from "react";
import { Modal } from "../../ops/Modal";
import type { PictureKind } from "./export";
import { numbered, takenSlides, type DeckSlides, type SlidePick } from "./page-choice";
import { SlidePickFields } from "./SlidePickFields";

/** A full HD screen's width, offered first. */
const DEFAULT_WIDTH = 1920;
/** The widest picture offered: an 8K screen's width. */
const MAX_WIDTH = 7680;

export interface PictureChoice {
  kind: PictureKind;
  width: number;
  slides: { id: number; number: number }[];
}

// Which slides to write as pictures, of what kind and size.
export function PicturesDialog(props: {
  deck: DeckSlides;
  onChoose(choice: PictureChoice): void;
  onClose(): void;
}) {
  const [kind, setKind] = useState<PictureKind>("png");
  const [width, setWidth] = useState(String(DEFAULT_WIDTH));
  const [pick, setPick] = useState<SlidePick>({ which: "current", range: "", hidden: false });
  const taken = takenSlides(props.deck, pick);
  const slides = taken.ok ? numbered(props.deck, taken) : [];
  const pixels = Number(width);
  const fits = Number.isInteger(pixels) && pixels >= 1 && pixels <= MAX_WIDTH;
  return (
    <Modal
      role="dialog"
      label="Export as pictures"
      onEscape={props.onClose}
      testId="slide-pictures"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (fits && slides.length > 0) props.onChoose({ kind, width: pixels, slides });
        }}
      >
        <h2 className="kern-modal-title">Export as pictures</h2>
        <SlidePickFields
          deck={props.deck}
          pick={pick}
          onPick={setPick}
          error={taken.ok ? null : taken.error}
        />
        <label className="kern-modal-text">
          Format
          <select
            className="kern-modal-input"
            value={kind}
            onChange={(e) => setKind(e.target.value as PictureKind)}
          >
            <option value="png">PNG</option>
            <option value="jpeg">JPEG</option>
          </select>
        </label>
        <label className="kern-modal-text">
          Width in pixels
          <input
            type="number"
            className="kern-modal-input"
            min={1}
            max={MAX_WIDTH}
            value={width}
            aria-invalid={!fits}
            onChange={(e) => setWidth(e.target.value)}
          />
        </label>
        {slides.length > 1 && (
          <p className="kern-modal-text">
            Each of the {slides.length} slides gets its own file, numbered after the name you give.
          </p>
        )}
        <div className="kern-modal-actions">
          <button type="submit" className="kern-button" disabled={!fits || slides.length === 0}>
            Choose file…
          </button>
          <button type="button" className="kern-button" onClick={props.onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
