// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useState } from "react";
import type { ListKind, ParagraphChange, RunStyle } from "../ipc";
import { Modal } from "../ops/Modal";
import { NumberField, SelectField } from "./panels/fields";

// The paragraph and character settings the toolbar has no button for. A field left as it is changes
// nothing, since the selection may hold several settings at once.

const UNCHANGED = "";

const DIRECTIONS = [
  [UNCHANGED, "As it is"],
  ["ltr", "Left to right"],
  ["rtl", "Right to left"],
] as const;

const CAPITALS = [
  [UNCHANGED, "As it is"],
  ["none", "As typed"],
  ["small", "Small capitals"],
  ["all", "All capitals"],
] as const;

const BULLETS = [
  ["\u2022", "Bullet \u2022"],
  ["\u25cb", "Circle \u25cb"],
  ["\u25a0", "Square \u25a0"],
  ["\u2013", "Dash \u2013"],
  ["\u2713", "Tick \u2713"],
  ["\u27a2", "Arrow \u27a2"],
] as const;

/** Numbering schemes (ECMA-376 20.1.10.61, ST_TextAutonumberScheme). */
const SCHEMES = [
  ["arabicPeriod", "1. 2. 3."],
  ["arabicParenR", "1) 2) 3)"],
  ["romanUcPeriod", "I. II. III."],
  ["romanLcPeriod", "i. ii. iii."],
  ["alphaUcPeriod", "A. B. C."],
  ["alphaLcPeriod", "a. b. c."],
  ["alphaLcParenR", "a) b) c)"],
] as const;

const LISTS = [[UNCHANGED, "As it is"], ["none", "No list"], ...BULLETS, ...SCHEMES] as const;

/** What a percentage of a line's height is taken of. */
const PERCENT = 100;

export interface TextSettings {
  paragraph: ParagraphChange;
  run: RunStyle;
  list: ListKind | null;
}

/** A field's number; undefined where it is empty or is no number. */
const number = (text: string): number | undefined => {
  const n = Number(text);
  return text.trim() === "" || !Number.isFinite(n) ? undefined : n;
};

export function TextSettingsDialog(props: {
  onApply(settings: TextSettings): void;
  onClose(): void;
}) {
  const [line, setLine] = useState("");
  const [before, setBefore] = useState("");
  const [after, setAfter] = useState("");
  const [margin, setMargin] = useState("");
  const [indent, setIndent] = useState("");
  const [direction, setDirection] = useState<string>(UNCHANGED);
  const [spacing, setSpacing] = useState("");
  const [capitals, setCapitals] = useState<string>(UNCHANGED);
  const [list, setList] = useState<string>(UNCHANGED);
  const [start, setStart] = useState("1");

  const settings = (): TextSettings => {
    const paragraph: ParagraphChange = {};
    if (direction !== UNCHANGED) paragraph.rtl = direction === "rtl";
    const lines = number(line);
    if (lines !== undefined && lines > 0) paragraph.line = { percent: lines * PERCENT };
    const [above, below] = [number(before), number(after)];
    if (above !== undefined && above >= 0) paragraph.before = { points: above };
    if (below !== undefined && below >= 0) paragraph.after = { points: below };
    const [left, hang] = [number(margin), number(indent)];
    if (left !== undefined && left >= 0) paragraph.marginLeft = left;
    if (hang !== undefined) paragraph.indent = hang;
    const run: RunStyle = {};
    const apart = number(spacing);
    if (apart !== undefined) run.spacing = apart;
    if (capitals !== UNCHANGED) run.caps = capitals as NonNullable<RunStyle["caps"]>;
    const scheme = SCHEMES.find(([value]) => value === list)?.[0];
    const chosen: ListKind | null =
      list === UNCHANGED
        ? null
        : list === "none"
          ? "none"
          : scheme
            ? { numbered: { scheme, start: Math.max(1, Math.trunc(number(start) ?? 1)) } }
            : { bullet: list };
    return { paragraph, run, list: chosen };
  };

  return (
    <Modal
      role="dialog"
      label="Spacing, capitals and lists"
      onEscape={props.onClose}
      testId="slide-text-settings"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          props.onApply(settings());
          props.onClose();
        }}
      >
        <h2 className="kern-modal-title">Spacing, capitals and lists</h2>
        <div className="kern-slide-text-settings">
          <NumberField label="Line spacing (lines)" value={line} onChange={setLine} min={0} />
          <NumberField label="Space before (pt)" value={before} onChange={setBefore} min={0} />
          <NumberField label="Space after (pt)" value={after} onChange={setAfter} min={0} />
          <NumberField label="Left indent (pt)" value={margin} onChange={setMargin} min={0} />
          <NumberField label="First line (pt)" value={indent} onChange={setIndent} />
          <SelectField
            label="Direction"
            value={direction}
            onChange={setDirection}
            options={DIRECTIONS}
          />
          <NumberField label="Character spacing (pt)" value={spacing} onChange={setSpacing} />
          <SelectField
            label="Capitals"
            value={capitals}
            onChange={setCapitals}
            options={CAPITALS}
          />
          <SelectField label="List" value={list} onChange={setList} options={LISTS} />
          <NumberField label="Start numbering at" value={start} onChange={setStart} min={1} />
        </div>
        <div className="kern-modal-actions">
          <button type="submit" className="kern-button">
            Apply
          </button>
          <button type="button" className="kern-button" onClick={props.onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
