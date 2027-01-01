// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { DeckSlides, SlidePick, Which } from "./page-choice";

// Which slides, in the export and print dialogs.
export function SlidePickFields(props: {
  deck: DeckSlides;
  pick: SlidePick;
  onPick(pick: SlidePick): void;
  /** Why the typed range is refused. */
  error: string | null;
}) {
  const { pick, deck } = props;
  const set = (change: Partial<SlidePick>) => props.onPick({ ...pick, ...change });
  return (
    <>
      <label className="kern-modal-text">
        Which slides
        <select
          className="kern-modal-input"
          value={pick.which}
          onChange={(e) => set({ which: e.target.value as Which })}
        >
          <option value="all">All slides</option>
          <option value="current">This slide</option>
          {deck.selected.size > 1 && (
            <option value="selected">{`The ${deck.selected.size} selected slides`}</option>
          )}
          <option value="range">A range</option>
        </select>
      </label>
      {pick.which === "range" && (
        <label className="kern-modal-text">
          Slide numbers
          <input
            type="text"
            className="kern-modal-input"
            placeholder="1-3,5"
            spellCheck={false}
            value={pick.range}
            aria-invalid={props.error !== null}
            onChange={(e) => set({ range: e.target.value })}
          />
        </label>
      )}
      {pick.which === "range" && pick.range.trim() !== "" && props.error && (
        <p role="alert" className="kern-modal-error">
          {props.error}
        </p>
      )}
      {pick.which === "all" && (
        <label className="kern-modal-text">
          <input
            type="checkbox"
            checked={pick.hidden}
            onChange={(e) => set({ hidden: e.target.checked })}
          />
          Include hidden slides
        </label>
      )}
    </>
  );
}
