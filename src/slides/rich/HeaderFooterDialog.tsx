// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useState } from "react";
import { slidesHeaderFooter, type FooterSettings } from "../../ipc";
import { Modal } from "../../ops/Modal";
import type { RichProps } from "./RichViews";
import { useRead } from "./useRead";

/** PowerPoint's date and time fields, with the shape each one has. */
const FORMATS = [
  "12/27/2026",
  "Sunday, December 27, 2026",
  "27 December 2026",
  "December 27, 2026",
  "27-Dec-26",
  "December 26",
  "Dec-26",
  "12/27/2026 3:05 PM",
  "12/27/2026 3:05:09 PM",
  "15:05",
  "15:05:09",
  "3:05 PM",
  "3:05:09 PM",
].map((example, n) => [`datetime${n + 1}`, example] as const);

/** What the dialog sets: the slides, or the pages of notes and handouts. */
type Pages = "slide" | "notes";

const PAGES = [
  ["slide", "Slides"],
  ["notes", "Notes pages and handouts"],
] as const;

export function HeaderFooterDialog(props: RichProps) {
  const [pages, setPages] = useState<Pages>("slide");
  const read = useRead(`${props.handle}/${props.slide}`, 0, () =>
    slidesHeaderFooter(props.handle, props.slide)
  );
  return (
    <Modal
      role="dialog"
      label="Header and footer"
      onEscape={props.onClose}
      testId="slide-header-footer"
    >
      <h2 className="kern-modal-title">Header and footer</h2>
      {read.error && <p role="alert">{read.error}</p>}
      <fieldset>
        <legend className="kern-visually-hidden">Pages</legend>
        {PAGES.map(([id, label]) => (
          <label key={id} className="kern-modal-text">
            <input type="radio" checked={pages === id} onChange={() => setPages(id)} />
            {label}
          </label>
        ))}
      </fieldset>
      {read.value && <FooterForm key={pages} {...props} pages={pages} was={read.value[pages]} />}
    </Modal>
  );
}

function FooterForm(props: RichProps & { pages: Pages; was: FooterSettings }) {
  const { was } = props;
  const notes = props.pages === "notes";
  const [headed, setHeaded] = useState(was.header !== undefined);
  const [header, setHeader] = useState(was.header ?? "");
  const [dated, setDated] = useState<"off" | "auto" | "fixed">(was.date?.type ?? "off");
  const [format, setFormat] = useState(
    was.date?.type === "auto" ? was.date.format : FORMATS[0]![0]
  );
  const [day, setDay] = useState(was.date?.type === "fixed" ? was.date.text : "");
  const [number, setNumber] = useState(was.number ?? false);
  const [footed, setFooted] = useState(was.footer !== undefined);
  const [footer, setFooter] = useState(was.footer ?? "");
  const [hideOnTitle, setHideOnTitle] = useState(was.hideOnTitle ?? false);

  const apply = (slides?: number[]) => {
    const settings: FooterSettings = {
      number,
      ...(notes ? { header: headed ? header : undefined } : { hideOnTitle }),
      footer: footed ? footer : undefined,
      date:
        dated === "off"
          ? undefined
          : dated === "auto"
            ? { type: "auto", format }
            : { type: "fixed", text: day },
    };
    void props.session.send({
      type: "slides",
      op: notes
        ? { type: "setNotesHeaderFooter", settings }
        : { type: "setHeaderFooter", slides, settings },
    });
    props.onClose();
  };

  const tick = (label: string, on: boolean, set: (on: boolean) => void) => (
    <label className="kern-modal-text">
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
      {label}
    </label>
  );

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
    >
      <label className="kern-modal-text">
        Date
        <select
          className="kern-modal-input"
          value={dated}
          onChange={(e) => setDated(e.target.value as typeof dated)}
        >
          <option value="off">None</option>
          <option value="auto">Updates by itself</option>
          <option value="fixed">Fixed text</option>
        </select>
      </label>
      {dated === "auto" && (
        <select
          aria-label="Date format"
          className="kern-modal-input"
          value={format}
          onChange={(e) => setFormat(e.target.value)}
        >
          {FORMATS.map(([id, example]) => (
            <option key={id} value={id}>
              {example}
            </option>
          ))}
        </select>
      )}
      {dated === "fixed" && (
        <input
          aria-label="Date text"
          className="kern-modal-input"
          value={day}
          onChange={(e) => setDay(e.target.value)}
        />
      )}
      {notes && tick("Header", headed, setHeaded)}
      {notes && headed && (
        <input
          aria-label="Header text"
          className="kern-modal-input"
          value={header}
          onChange={(e) => setHeader(e.target.value)}
        />
      )}
      {tick(notes ? "Page number" : "Slide number", number, setNumber)}
      {tick("Footer", footed, setFooted)}
      {footed && (
        <input
          aria-label="Footer text"
          className="kern-modal-input"
          value={footer}
          onChange={(e) => setFooter(e.target.value)}
        />
      )}
      {!notes && tick("Not on the title slide", hideOnTitle, setHideOnTitle)}
      <div className="kern-modal-actions">
        <button type="submit" className="kern-button">
          Apply to all
        </button>
        {!notes && (
          <button type="button" className="kern-button" onClick={() => apply([props.slide])}>
            Apply to this slide
          </button>
        )}
        <button type="button" className="kern-button" onClick={props.onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}
