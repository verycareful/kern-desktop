// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useState } from "react";
import {
  pickTheme,
  slidesDesign,
  slidesThemes,
  toWireError,
  type DesignOp,
  type SlideMaster,
} from "../../ipc";
import { errorText } from "../../ops/error-text";
import type { RichProps } from "./RichViews";
import { useRead } from "./useRead";

/** The theme's colours, in the order PowerPoint lists them, with their names. */
const COLOURS = [
  ["dk1", "Dark 1"],
  ["lt1", "Light 1"],
  ["dk2", "Dark 2"],
  ["lt2", "Light 2"],
  ["accent1", "Accent 1"],
  ["accent2", "Accent 2"],
  ["accent3", "Accent 3"],
  ["accent4", "Accent 4"],
  ["accent5", "Accent 5"],
  ["accent6", "Accent 6"],
  ["hlink", "Link"],
  ["folHlink", "Followed link"],
] as const;

const PLACEHOLDERS = [
  ["obj", "Content"],
  ["body", "Text"],
  ["title", "Title"],
  ["pic", "Picture"],
  ["chart", "Chart"],
  ["tbl", "Table"],
  ["dgm", "SmartArt"],
  ["media", "Media"],
  ["dt", "Date"],
  ["ftr", "Footer"],
  ["sldNum", "Slide number"],
] as const;

/** How much of the slide a new placeholder takes, along each side. */
const NEW_SHARE = 1 / 2;

/** The master of the page in view, or the one it is a layout of. */
const masterOf = (masters: readonly SlideMaster[], page: number) =>
  masters.find((m) => m.page === page || m.layouts.some((l) => l.page === page));

export function MasterPanel(props: RichProps) {
  const { handle, edits, slide: page } = props;
  const design = useRead(`design/${handle}`, edits, () => slidesDesign(handle));
  const master = design.value && masterOf(design.value.masters, page);
  return (
    <aside className="kern-slide-panel" aria-label="Master view">
      <div className="kern-slide-panel-head">
        <h2>Master view</h2>
        <button type="button" className="kern-button" onClick={props.onClose}>
          Close master view
        </button>
      </div>
      {design.error && <p role="alert">{design.error}</p>}
      {master && !props.readOnly && <Editing key={page} {...props} master={master} />}
    </aside>
  );
}

function Editing(props: RichProps & { master: SlideMaster }) {
  const { session, master, slide: page } = props;
  const themes = useRead("themes", 0, slidesThemes);
  const layout = master.layouts.find((l) => l.page === page);
  const [name, setName] = useState(layout?.name ?? master.name);
  const [heading, setHeading] = useState(master.heading);
  const [body, setBody] = useState(master.body);
  const [added, setAdded] = useState("");
  const [kept, setKept] = useState<Record<string, string>>({});
  const change = (op: DesignOp) => void session.send({ type: "design", op });
  const [problem, setProblem] = useState<string | null>(null);
  const themeFromFile = async () => {
    setProblem(null);
    try {
      const path = await pickTheme("Choose a theme or presentation");
      if (path) change({ type: "applyThemeFile", master: master.page, path });
    } catch (e) {
      setProblem(errorText(toWireError(e)));
    }
  };

  const form = (submit: () => void, content: React.ReactNode) => (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {content}
    </form>
  );
  const field = (label: string, value: string, set: (v: string) => void) => (
    <label>
      {label}
      <input className="kern-modal-input" value={value} onChange={(e) => set(e.target.value)} />
    </label>
  );
  const submit = (label: string) => (
    <button type="submit" className="kern-button">
      {label}
    </button>
  );

  const place = (kind: string) => {
    const { width, height } = session.slideSize();
    const size = { width: width * NEW_SHARE, height: height * NEW_SHARE };
    change({
      type: "addPlaceholder",
      page,
      kind,
      x: (width - size.width) / 2,
      y: (height - size.height) / 2,
      ...size,
    });
  };

  return (
    <>
      {form(
        () => change({ type: "rename", page, name: name.trim() }),
        <>
          {field("Name of this master or layout", name, setName)}
          {submit("Rename")}
        </>
      )}
      {themes.value && (
        <select
          aria-label="Theme"
          className="kern-modal-input"
          value=""
          onChange={(e) =>
            change({ type: "applyTheme", master: master.page, name: e.target.value })
          }
        >
          <option value="" disabled>
            Apply a theme…
          </option>
          {themes.value.themes.map((t) => (
            <option key={t.name} value={t.name}>
              {t.name}
            </option>
          ))}
        </select>
      )}
      <button type="button" className="kern-button" onClick={() => void themeFromFile()}>
        Theme from a file…
      </button>
      {problem && <p role="alert">{problem}</p>}
      <fieldset>
        <legend>Theme colours</legend>
        {COLOURS.map(([key, label]) => (
          <label key={key}>
            {label}
            <input
              type="color"
              value={kept[key] ?? `#${master.colours[key] ?? "000000"}`.toLowerCase()}
              onChange={(e) => setKept((all) => ({ ...all, [key]: e.target.value }))}
              // One change for the colour settled on, not one for each the chooser passes.
              onBlur={(e) => {
                const colour = e.target.value.slice(1).toUpperCase();
                if (colour !== master.colours[key]) {
                  change({ type: "setColours", master: master.page, colours: { [key]: colour } });
                }
              }}
            />
          </label>
        ))}
      </fieldset>
      {form(
        () => change({ type: "setFonts", master: master.page, heading, body }),
        <>
          {field("Heading font", heading, setHeading)}
          {field("Body font", body, setBody)}
          {submit("Set fonts")}
        </>
      )}
      <select
        aria-label="Placeholder"
        className="kern-modal-input"
        value=""
        onChange={(e) => place(e.target.value)}
      >
        <option value="" disabled>
          Add a placeholder…
        </option>
        {PLACEHOLDERS.map(([kind, label]) => (
          <option key={kind} value={kind}>
            {label}
          </option>
        ))}
      </select>
      {form(
        () => {
          if (added.trim() === "") return;
          change({ type: "addLayout", master: master.page, name: added.trim() });
          setAdded("");
        },
        <>
          {field("New layout’s name", added, setAdded)}
          {submit("Add layout")}
        </>
      )}
      <button
        type="button"
        className="kern-button"
        onClick={() => change({ type: "addMaster", like: master.page })}
      >
        Add master
      </button>
      <button
        type="button"
        className="kern-button"
        onClick={() => change({ type: "delete", page })}
      >
        Delete this {layout ? "layout" : "master"}
      </button>
    </>
  );
}
