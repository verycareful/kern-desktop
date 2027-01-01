// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useState } from "react";
import type { PageChoice, PaperSize, PrintLayout } from "../../ipc";
import { Modal } from "../../ops/Modal";
import { takenSlides, type DeckSlides, type SlidePick } from "./page-choice";
import { SlidePickFields } from "./SlidePickFields";

const PER_PAGE: PageChoice["perPage"][] = [1, 2, 3, 4, 6, 9];

// What goes on the pages of a PDF or a print.
export function PagesDialog(props: {
  title: string;
  /** The button that goes on. */
  action: string;
  deck: DeckSlides;
  onChoose(choice: PageChoice): void;
  onClose(): void;
}) {
  const [layout, setLayout] = useState<PrintLayout>("slides");
  const [perPage, setPerPage] = useState<PageChoice["perPage"]>(6);
  const [pick, setPick] = useState<SlidePick>({ which: "all", range: "", hidden: false });
  const [frames, setFrames] = useState(false);
  const [grey, setGrey] = useState(false);
  const [paper, setPaper] = useState<PaperSize>("a4");
  const taken = takenSlides(props.deck, pick);
  return (
    <Modal role="dialog" label={props.title} onEscape={props.onClose} testId="slide-pages">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!taken.ok) return;
          props.onChoose({
            layout,
            perPage,
            slides: taken.ids,
            hidden: taken.hidden,
            frames,
            grey,
            paper,
          });
        }}
      >
        <h2 className="kern-modal-title">{props.title}</h2>
        <label className="kern-modal-text">
          Layout
          <select
            className="kern-modal-input"
            value={layout}
            onChange={(e) => setLayout(e.target.value as PrintLayout)}
          >
            <option value="slides">One slide a page</option>
            <option value="handouts">Handouts</option>
            <option value="notes">Notes pages</option>
            <option value="outline">Outline</option>
          </select>
        </label>
        {layout === "handouts" && (
          <label className="kern-modal-text">
            Slides a page
            <select
              className="kern-modal-input"
              value={perPage}
              onChange={(e) => setPerPage(Number(e.target.value) as PageChoice["perPage"])}
            >
              {PER_PAGE.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        )}
        <SlidePickFields
          deck={props.deck}
          pick={pick}
          onPick={setPick}
          error={taken.ok ? null : taken.error}
        />
        {layout !== "outline" && (
          <label className="kern-modal-text">
            <input type="checkbox" checked={frames} onChange={(e) => setFrames(e.target.checked)} />
            Frame the slides
          </label>
        )}
        <label className="kern-modal-text">
          <input type="checkbox" checked={grey} onChange={(e) => setGrey(e.target.checked)} />
          Greyscale
        </label>
        {layout !== "slides" && (
          <label className="kern-modal-text">
            Paper
            <select
              className="kern-modal-input"
              value={paper}
              onChange={(e) => setPaper(e.target.value as PaperSize)}
            >
              <option value="a4">A4</option>
              <option value="letter">Letter</option>
            </select>
          </label>
        )}
        <div className="kern-modal-actions">
          <button type="submit" className="kern-button" disabled={!taken.ok}>
            {props.action}
          </button>
          <button type="button" className="kern-button" onClick={props.onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
