// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useRef, useState } from "react";
import type { SlideInfo, SlideLink } from "../ipc";
import { Modal } from "../ops/Modal";

// Where the selected text of a slide is to lead: an address outside, or a slide of the deck. The
// link is written into the presentation and not followed here.
export function LinkDialog(props: {
  slides: readonly SlideInfo[];
  /** The address or slide chosen; null takes the link away. */
  onLink(link: SlideLink | null): void;
  onClose(): void;
}) {
  const address = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState("");
  const [slide, setSlide] = useState("");
  const chosen: SlideLink | null = slide
    ? { slide: Number(slide) }
    : url.trim()
      ? { url: url.trim() }
      : null;
  const done = (link: SlideLink | null) => {
    props.onLink(link);
    props.onClose();
  };
  return (
    <Modal
      role="dialog"
      label="Link"
      initialFocus={address}
      onEscape={props.onClose}
      testId="slide-link"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (chosen) done(chosen);
        }}
      >
        <h2 className="kern-modal-title">Link</h2>
        <label className="kern-modal-text">
          Address
          <input
            ref={address}
            type="text"
            className="kern-modal-input"
            spellCheck={false}
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setSlide("");
            }}
          />
        </label>
        <label className="kern-modal-text">
          Or a slide of this presentation
          <select
            className="kern-modal-input"
            value={slide}
            onChange={(e) => setSlide(e.target.value)}
          >
            <option value="">None</option>
            {props.slides.map((s, i) => (
              <option key={s.id} value={s.id}>
                {`Slide ${i + 1}${s.name ? `: ${s.name}` : ""}`}
              </option>
            ))}
          </select>
        </label>
        <div className="kern-modal-actions">
          <button type="submit" className="kern-button" disabled={!chosen}>
            Link
          </button>
          <button type="button" className="kern-button" onClick={() => done(null)}>
            Remove link
          </button>
          <button type="button" className="kern-button" onClick={props.onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
