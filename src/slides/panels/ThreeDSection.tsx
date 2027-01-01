// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useState } from "react";
import type { ThreeDChange, ThreeDShown } from "../../ipc";
import { ColourField, NumberField, Section, SelectField } from "./fields";
import { hex, numberIn, rgb } from "./values";

// A shape's 3-D: its bevel, depth, material, lighting and the view it is seen from. Only what
// was changed is written, so what is not offered here stays as the file has it.

/** A field left like this changes nothing. */
const AS_IT_IS = ["", "As it is"] as const;
/** `isometricOffAxis1Left` reads "Isometric off axis 1 left". */
const named = (value: string): readonly [string, string] => {
  const words = value.replace(/([A-Z]|\d+)/g, " $1").toLowerCase();
  return [value, words.charAt(0).toUpperCase() + words.slice(1)];
};
/** `ST_BevelPresetType` (ECMA-376 Part 1, 20.1.10.9). */
const BEVELS = [
  "circle",
  "relaxedInset",
  "slope",
  "cross",
  "angle",
  "softRound",
  "convex",
  "coolSlant",
  "divot",
  "riblet",
  "hardEdge",
  "artDeco",
].map(named);
/** `ST_PresetMaterialType` (20.1.10.50). */
const MATERIALS = [
  "matte",
  "warmMatte",
  "plastic",
  "metal",
  "softEdge",
  "flat",
  "softmetal",
  "legacyMatte",
  "legacyPlastic",
  "legacyMetal",
  "dkEdge",
  "powder",
  "translucentPowder",
  "clear",
].map(named);
/** `ST_LightRigType` (20.1.10.30), those the engine draws. */
const LIGHTS = [
  "threePt",
  "balanced",
  "soft",
  "harsh",
  "flood",
  "contrasting",
  "morning",
  "sunrise",
  "sunset",
  "chilly",
  "freezing",
  "flat",
  "twoPt",
  "glow",
  "brightRoom",
].map(named);
/** `ST_PresetCameraType` (20.1.10.47) without the legacy ones. */
const CAMERAS = [
  "orthographicFront",
  "isometricTopUp",
  "isometricTopDown",
  "isometricBottomUp",
  "isometricBottomDown",
  "isometricLeftUp",
  "isometricLeftDown",
  "isometricRightUp",
  "isometricRightDown",
  "isometricOffAxis1Left",
  "isometricOffAxis1Right",
  "isometricOffAxis1Top",
  "isometricOffAxis2Left",
  "isometricOffAxis2Right",
  "isometricOffAxis2Top",
  "isometricOffAxis3Left",
  "isometricOffAxis3Right",
  "isometricOffAxis3Bottom",
  "isometricOffAxis4Left",
  "isometricOffAxis4Right",
  "isometricOffAxis4Bottom",
  "obliqueTopLeft",
  "obliqueTop",
  "obliqueTopRight",
  "obliqueLeft",
  "obliqueRight",
  "obliqueBottomLeft",
  "obliqueBottom",
  "obliqueBottomRight",
  "perspectiveFront",
  "perspectiveLeft",
  "perspectiveRight",
  "perspectiveBelow",
  "perspectiveAbove",
  "perspectiveRelaxed",
  "perspectiveRelaxedModerately",
  "perspectiveAboveLeftFacing",
  "perspectiveAboveRightFacing",
  "perspectiveContrastingLeftFacing",
  "perspectiveContrastingRightFacing",
  "perspectiveHeroicLeftFacing",
  "perspectiveHeroicRightFacing",
  "perspectiveHeroicExtremeLeftFacing",
  "perspectiveHeroicExtremeRightFacing",
].map(named);
/** A name the file has and this list does not is still shown as what it is. */
const options = (list: readonly (readonly [string, string])[], now?: string | null) => [
  AS_IT_IS,
  ...list,
  ...(now && !list.some(([value]) => value === now) ? [named(now)] : []),
];
/** The width and height PowerPoint gives a new bevel, in points. */
const BEVEL_PT = 6;
const AXES = ["X", "Y", "Z"] as const;

interface Fields {
  bevel: string;
  width: string;
  height: string;
  depth: string;
  colourFrom: string;
  colour: string;
  material: string;
  light: string;
  view: string;
  turn: [string, string, string];
  fieldOfView: string;
}

/** A camera's angle as a field shows it, to a tenth of a degree. */
const angle = (degrees: number) => String(Math.round(degrees * 10) / 10);

const turnOf = (camera: ThreeDShown["camera"] | undefined): Fields["turn"] => {
  const turn = camera?.rotation ?? camera?.effectiveRotation;
  return turn ? (turn.map(angle) as Fields["turn"]) : ["", "", ""];
};

const fieldOfViewOf = (camera: ThreeDShown["camera"] | undefined) => {
  const degrees = camera?.fieldOfView ?? camera?.effectiveFieldOfView;
  return degrees == null ? "" : angle(degrees);
};

const shownFields = (now: ThreeDShown | null | undefined): Fields => ({
  bevel: now?.bevel?.preset ?? "",
  width: String(now?.bevel?.width ?? BEVEL_PT),
  height: String(now?.bevel?.height ?? BEVEL_PT),
  depth: now ? String(now.depth) : "",
  colourFrom: now?.depthColour ? "colour" : "",
  colour: now?.depthColour ? hex(now.depthColour.rgb) : "#808080",
  material: now?.material ?? "",
  light: now?.light ?? "",
  view: now?.camera?.preset ?? "",
  turn: turnOf(now?.camera),
  fieldOfView: fieldOfViewOf(now?.camera),
});

/** What differs between the fields as they were filled and as they are; null for nothing. */
function changeOf(was: Fields, is: Fields): ThreeDChange | null {
  const change: Extract<ThreeDChange, { type: "set" }> = { type: "set" };
  const differ = (...keys: (keyof Fields)[]) => keys.some((k) => String(was[k]) !== String(is[k]));
  if (differ("bevel", "width", "height")) {
    if (is.bevel === "none") change.bevel = { type: "none" };
    else if (is.bevel !== "") {
      change.bevel = {
        type: "preset",
        preset: is.bevel,
        width: numberIn(is.width, BEVEL_PT),
        height: numberIn(is.height, BEVEL_PT),
      };
    }
  }
  if (differ("depth") && is.depth.trim() !== "") change.depth = numberIn(is.depth, 0);
  if (differ("colourFrom", "colour")) {
    if (is.colourFrom === "automatic") change.depthColour = { type: "automatic" };
    else if (is.colourFrom === "colour") {
      change.depthColour = { type: "colour", colour: rgb(is.colour) };
    }
  }
  if (differ("material") && is.material !== "") change.material = is.material;
  if (differ("light") && is.light !== "") change.light = is.light;
  // The view, its turn and its field of view are written together.
  if (differ("view", "turn", "fieldOfView") && is.view !== "") {
    change.camera = { preset: is.view };
    if (is.turn.some((t) => t.trim() !== "")) {
      change.camera.rotation = is.turn.map((t) => numberIn(t, 0)) as [number, number, number];
    }
    if (is.fieldOfView.trim() !== "") change.camera.fieldOfView = numberIn(is.fieldOfView, 0);
  }
  return Object.keys(change).length > 1 ? change : null;
}

export function ThreeDSection(props: {
  onChange(change: ThreeDChange): void;
  /** What the one picked shape shows; absent for several. */
  now?: ThreeDShown | null;
}) {
  const [was, setWas] = useState(() => shownFields(props.now));
  const [is, setIs] = useState(was);
  const put = (part: Partial<Fields>) => setIs((old) => ({ ...old, ...part }));
  return (
    <Section
      title="3-D format"
      onApply={() => {
        const change = changeOf(was, is);
        if (!change) return;
        setWas(is);
        props.onChange(change);
      }}
      extra={
        <button
          type="button"
          className="kern-button"
          onClick={() => props.onChange({ type: "clear" })}
        >
          No 3-D
        </button>
      }
    >
      <SelectField
        label="Bevel"
        value={is.bevel}
        onChange={(bevel) => put({ bevel })}
        options={[AS_IT_IS, ["none", "None"], ...options(BEVELS, was.bevel || null).slice(1)]}
      />
      <NumberField
        label="Bevel width (pt)"
        value={is.width}
        onChange={(width) => put({ width })}
        min={0}
      />
      <NumberField
        label="Bevel height (pt)"
        value={is.height}
        onChange={(height) => put({ height })}
        min={0}
      />
      <NumberField
        label="Depth (pt)"
        value={is.depth}
        onChange={(depth) => put({ depth })}
        min={0}
      />
      <SelectField
        label="Depth colour from"
        value={is.colourFrom}
        onChange={(colourFrom) => put({ colourFrom })}
        options={[AS_IT_IS, ["automatic", "The outline"], ["colour", "A colour"]]}
      />
      <ColourField
        label="Depth colour"
        value={is.colour}
        onChange={(colour) => put({ colour, colourFrom: "colour" })}
      />
      <SelectField
        label="Material"
        value={is.material}
        onChange={(material) => put({ material })}
        options={options(MATERIALS, was.material)}
      />
      <SelectField
        label="Lighting"
        value={is.light}
        onChange={(light) => put({ light })}
        options={options(LIGHTS, was.light)}
      />
      <SelectField
        label="View"
        value={is.view}
        // Another view starts from its own turn and field of view.
        onChange={(view) => put({ view, turn: ["", "", ""], fieldOfView: "" })}
        options={options(CAMERAS, was.view)}
      />
      {AXES.map((axis, at) => (
        <label key={axis}>
          {axis} rotation
          <input
            type="number"
            step="any"
            disabled={is.view === ""}
            value={is.turn[at]}
            onChange={(e) => {
              const turn: Fields["turn"] = [...is.turn];
              turn[at] = e.target.value;
              put({ turn });
            }}
          />
        </label>
      ))}
      <NumberField
        label="Field of view"
        value={is.fieldOfView}
        onChange={(fieldOfView) => put({ fieldOfView })}
        min={0}
        max={179}
      />
    </Section>
  );
}
