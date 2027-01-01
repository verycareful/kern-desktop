// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useState } from "react";
import type {
  CellFill,
  LineChange,
  ObjectDetails,
  ShapeEffects,
  ShapeFill,
  ShownPaint,
} from "../../ipc";
import { ColourField, NumberField, Section, SelectField } from "./fields";
import { hex, numberIn, rgb, share } from "./values";

// Fill, line and effects. A section starts from what the object shows where one object is
// picked, else from the same values, and sets what it shows.

/** A field left like this changes nothing. */
const AS_IT_IS = ["", "As it is"] as const;
const DASHES = [
  AS_IT_IS,
  ["solid", "Solid"],
  ["dash", "Dashes"],
  ["dot", "Dots"],
  ["dashDot", "Dash and dot"],
  ["lgDash", "Long dashes"],
] as const;
const ENDS = [
  AS_IT_IS,
  ["none", "None"],
  ["triangle", "Triangle"],
  ["arrow", "Open arrow"],
  ["stealth", "Stealth"],
  ["diamond", "Diamond"],
  ["oval", "Oval"],
] as const;
/** A shadow below and to the right, as PowerPoint's first outer preset has it. */
const SHADOW = { colour: { rgb: "000000" }, transparency: 0.6, blur: 4, distance: 3 };
const SHADOW_DIRECTION_DEG = 45;

export function FillSection(props: {
  /** Cells of a table take a plain fill only. */
  onCells?: (fill: CellFill) => void;
  onFill?: (fill: ShapeFill) => void;
  /** Asks for a picture to fill the objects with. */
  onPicture?: (tile: boolean) => void;
  now?: ObjectDetails["fill"];
}) {
  const [tile, setTile] = useState(false);
  const first = shownColours(props.now?.paint);
  const [colour, setColour] = useState(first.colour ?? "#4472c4");
  const [to, setTo] = useState(first.to ?? "#ffffff");
  const [angle, setAngle] = useState(first.angle ?? "90");
  const [transparency, setTransparency] = useState(first.transparency ?? "0");
  const solid = { solid: { colour: rgb(colour), transparency: share(transparency) } };
  const send = (fill: CellFill) => (props.onFill ?? props.onCells)?.(fill);
  const { onFill, onPicture } = props;
  return (
    <Section
      title="Fill"
      onApply={() => send(solid)}
      extra={
        <>
          <button type="button" className="kern-button" onClick={() => send("none")}>
            No fill
          </button>
          <button type="button" className="kern-button" onClick={() => send("inherited")}>
            Theme fill
          </button>
          {onFill && (
            <button
              type="button"
              className="kern-button"
              onClick={() =>
                onFill({
                  gradient: {
                    stops: [
                      [0, rgb(colour)],
                      [1, rgb(to)],
                    ],
                    angle: numberIn(angle, 0),
                  },
                })
              }
            >
              Gradient
            </button>
          )}
          {onPicture && (
            <button type="button" className="kern-button" onClick={() => onPicture(tile)}>
              Picture…
            </button>
          )}
        </>
      }
    >
      <ColourField label="Fill colour" value={colour} onChange={setColour} />
      <NumberField
        label="Fill transparency (%)"
        value={transparency}
        onChange={setTransparency}
        min={0}
        max={100}
      />
      {onFill && (
        <>
          <ColourField label="Gradient to" value={to} onChange={setTo} />
          <NumberField label="Gradient angle" value={angle} onChange={setAngle} />
        </>
      )}
      {onPicture && (
        <label>
          Tile the picture
          <input type="checkbox" checked={tile} onChange={(e) => setTile(e.target.checked)} />
        </label>
      )}
    </Section>
  );
}

export function LineSection(props: {
  onLine(line: LineChange): void;
  now?: ObjectDetails["line"];
}) {
  const now = props.now;
  const [colour, setColour] = useState(shownColours(now?.paint).colour ?? "#000000");
  const [width, setWidth] = useState(now ? String(now.width) : "");
  const [dash, setDash] = useState(now?.dash ?? "");
  const [start, setStart] = useState(now?.start ?? "");
  const [end, setEnd] = useState(now?.end ?? "");
  return (
    <Section
      title="Line"
      onApply={() =>
        props.onLine({
          fill: { solid: { colour: rgb(colour), transparency: 0 } },
          ...(width.trim() !== "" && { width: numberIn(width, 1) }),
          ...(dash && { dash }),
          ...(start && { start }),
          ...(end && { end }),
        })
      }
      extra={
        <button
          type="button"
          className="kern-button"
          onClick={() => props.onLine({ fill: "none" })}
        >
          No line
        </button>
      }
    >
      <ColourField label="Line colour" value={colour} onChange={setColour} />
      <NumberField label="Line width (pt)" value={width} onChange={setWidth} min={0} />
      <SelectField label="Dashes" value={dash} onChange={setDash} options={DASHES} />
      <SelectField label="Start arrow" value={start} onChange={setStart} options={ENDS} />
      <SelectField label="End arrow" value={end} onChange={setEnd} options={ENDS} />
    </Section>
  );
}

export function EffectsSection(props: {
  onEffects(effects: ShapeEffects): void;
  now?: ObjectDetails["effects"];
}) {
  const now = props.now;
  const [shadow, setShadow] = useState(!!now?.shadow);
  const [reflection, setReflection] = useState(now?.reflection ?? false);
  const [glow, setGlow] = useState(String(now?.glow?.radius ?? 0));
  const [glowColour, setGlowColour] = useState(now?.glow ? hex(now.glow.colour.rgb) : "#ffc000");
  const [soft, setSoft] = useState(String(now?.softEdge ?? 0));
  const [blur, setBlur] = useState(String(now?.blur ?? 0));
  const check = (label: string, on: boolean, set: (on: boolean) => void) => (
    <label>
      {label}
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
    </label>
  );
  return (
    <Section
      title="Effects"
      onApply={() => {
        const [radius, softness] = [numberIn(glow, 0), numberIn(soft, 0)];
        const blurred = numberIn(blur, 0);
        props.onEffects({
          shadow: shadow ? { ...SHADOW, direction: SHADOW_DIRECTION_DEG } : null,
          glow: radius > 0 ? [rgb(glowColour), radius] : null,
          softEdge: softness > 0 ? softness : null,
          reflection,
          blur: blurred > 0 ? blurred : null,
        });
      }}
    >
      {check("Shadow", shadow, setShadow)}
      {check("Reflection", reflection, setReflection)}
      <NumberField label="Glow (pt)" value={glow} onChange={setGlow} min={0} />
      <ColourField label="Glow colour" value={glowColour} onChange={setGlowColour} />
      <NumberField label="Soft edges (pt)" value={soft} onChange={setSoft} min={0} />
      <NumberField label="Blur (pt)" value={blur} onChange={setBlur} min={0} />
    </Section>
  );
}

/** The fields a fill or line paint fills in, where it is a colour or a gradient. */
function shownColours(paint: ShownPaint | undefined) {
  const per = (share: number) => String(Math.round(share * 100));
  if (paint?.kind === "solid") {
    return { colour: hex(paint.colour.rgb), transparency: per(paint.colour.transparency) };
  }
  if (paint?.kind === "gradient" && paint.stops.length > 0) {
    const [from, to] = [paint.stops[0]!, paint.stops[paint.stops.length - 1]!];
    return {
      colour: hex(from.colour.rgb),
      to: hex(to.colour.rgb),
      angle: paint.angle === null ? undefined : String(paint.angle),
      transparency: per(from.colour.transparency),
    };
  }
  return {};
}
