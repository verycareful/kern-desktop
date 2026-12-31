// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useState } from "react";
import type { ListKind, ParagraphChange, RunStyle } from "../ipc";
import { Modal } from "../ops/Modal";
import { ColourField, NumberField, SelectField } from "./panels/fields";
import { rgb } from "./panels/values";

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

/** `ST_TextUnderlineType` (ECMA-376 Part 1, 20.1.10.82), the common kinds. */
const UNDERLINES = [
  [UNCHANGED, "As it is"],
  ["none", "None"],
  ["sng", "Single"],
  ["dbl", "Double"],
  ["heavy", "Heavy"],
  ["dotted", "Dotted"],
  ["dash", "Dashed"],
  ["wavy", "Wavy"],
] as const;

const STRIKES = [
  [UNCHANGED, "As it is"],
  ["none", "None"],
  ["single", "Single"],
  ["double", "Double"],
] as const;

const OUTLINES = [
  [UNCHANGED, "As it is"],
  ["none", "None"],
  ["colour", "A colour"],
] as const;

const SHADOWS = [
  [UNCHANGED, "As it is"],
  ["none", "None"],
  ["shadow", "Shadow"],
] as const;

/** The shadow PowerPoint first gives letters: black, soft, down and to the right. */
const LETTER_SHADOW = {
  colour: { rgb: "000000" },
  transparency: 0.6,
  blur: 3,
  distance: 3,
  direction: 45,
};

const TAB_ALIGNS = ["left", "center", "right", "decimal"] as const;

/** The tab stops typed one to a line as `72 left`; lines that name no place are left out. */
const tabStops = (text: string): NonNullable<ParagraphChange["tabs"]> =>
  text.split("\n").flatMap((line) => {
    const [at = "", how = ""] = line.trim().split(/\s+/);
    const position = number(at);
    const align = TAB_ALIGNS.find((a) => a === how.toLowerCase()) ?? "left";
    return position === undefined || position < 0 ? [] : [{ position, align }];
  });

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
  /** Asks for a picture to be the bullet of the selected paragraphs. */
  onPictureBullet(): void;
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
  const [underline, setUnderline] = useState<string>(UNCHANGED);
  const [strike, setStrike] = useState<string>(UNCHANGED);
  const [outline, setOutline] = useState<string>(UNCHANGED);
  const [outlineColour, setOutlineColour] = useState("#000000");
  const [outlineWidth, setOutlineWidth] = useState("1");
  const [shadow, setShadow] = useState<string>(UNCHANGED);
  const [tabs, setTabs] = useState("");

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
    if (underline !== UNCHANGED) run.underlineStyle = underline;
    if (strike !== UNCHANGED) run.strikeStyle = strike as NonNullable<RunStyle["strikeStyle"]>;
    if (outline === "none") run.outline = null;
    if (outline === "colour") {
      run.outline = { colour: rgb(outlineColour), width: Math.max(0, number(outlineWidth) ?? 1) };
    }
    if (shadow !== UNCHANGED) {
      run.effects = {
        shadow: shadow === "shadow" ? LETTER_SHADOW : null,
        glow: null,
        softEdge: null,
        reflection: false,
      };
    }
    const stops = tabStops(tabs);
    if (stops.length > 0) paragraph.tabs = stops;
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
          <SelectField
            label="Underline"
            value={underline}
            onChange={setUnderline}
            options={UNDERLINES}
          />
          <SelectField
            label="Strike through"
            value={strike}
            onChange={setStrike}
            options={STRIKES}
          />
          <SelectField label="Outline" value={outline} onChange={setOutline} options={OUTLINES} />
          <ColourField label="Outline colour" value={outlineColour} onChange={setOutlineColour} />
          <NumberField
            label="Outline width (pt)"
            value={outlineWidth}
            onChange={setOutlineWidth}
            min={0}
          />
          <SelectField label="Shadow" value={shadow} onChange={setShadow} options={SHADOWS} />
          <label>
            Tab stops
            <textarea
              className="kern-modal-input"
              rows={3}
              placeholder="72 left"
              value={tabs}
              onChange={(e) => setTabs(e.target.value)}
            />
          </label>
        </div>
        <div className="kern-modal-actions">
          <button type="submit" className="kern-button">
            Apply
          </button>
          <button
            type="button"
            className="kern-button"
            onClick={() => {
              props.onPictureBullet();
              props.onClose();
            }}
          >
            Picture bullet…
          </button>
          <button type="button" className="kern-button" onClick={props.onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Modal>
  );
}
