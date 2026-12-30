// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useState } from "react";
import type { ObjectOp, PictureChange, SlideLayer } from "../../ipc";
import { shapeOf } from "../text-model";
import { NumberField, Section, SelectField } from "./fields";
import { numberIn, share } from "./values";

// What one object alone takes: its place and size, its names, and a picture's look. A section
// is made again for another object or revision, so its fields start from what that one has.

/** The panel shows places to a tenth of a point. */
const tidy = (n: number) => String(Math.round(n * 10) / 10);

export function SizeSection(props: { layer: SlideLayer; onChange(ops: ObjectOp[]): void }) {
  const { layer } = props;
  const first = [...layer.rect, layer.rotation].map(tidy);
  const [fields, setFields] = useState(first);
  const field = (i: number, label: string) => (
    <NumberField
      label={label}
      value={fields[i]!}
      onChange={(v) => setFields(fields.map((was, at) => (at === i ? v : was)))}
    />
  );
  return (
    <Section
      title="Size and position"
      onApply={() => {
        const shape = shapeOf(layer.id);
        // A field left alone keeps the exact place, not the rounded one shown.
        const exact = [...layer.rect, layer.rotation];
        const value = (i: number) =>
          fields[i] === first[i] ? exact[i]! : numberIn(fields[i]!, exact[i]!);
        const ops: ObjectOp[] = [];
        if (fields.slice(0, 4).some((v, i) => v !== first[i])) {
          ops.push({ type: "resize", shape, to: [value(0), value(1), value(2), value(3)] });
        }
        if (fields[4] !== first[4]) {
          ops.push({ type: "rotate", shapes: [shape], by: value(4) - layer.rotation });
        }
        if (ops.length > 0) props.onChange(ops);
      }}
    >
      {field(0, "Left (pt)")}
      {field(1, "Top (pt)")}
      {field(2, "Width (pt)")}
      {field(3, "Height (pt)")}
      {field(4, "Rotation")}
    </Section>
  );
}

export function NameSection(props: { layer: SlideLayer; onChange(ops: ObjectOp[]): void }) {
  const [name, setName] = useState(props.layer.name);
  const shape = shapeOf(props.layer.id);
  return (
    <Section title="Name" onApply={() => props.onChange([{ type: "rename", shape, name }])}>
      <label>
        Object name
        <input
          className="kern-modal-input"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
    </Section>
  );
}

/** The resolutions PowerPoint offers to compress to, in pixels to the inch. */
const RESOLUTIONS = [
  ["330", "330 ppi"],
  ["220", "220 ppi"],
  ["150", "150 ppi"],
  ["96", "96 ppi"],
] as const;

const TONES = [
  ["", "As it is"],
  ["grayscale", "Grayscale"],
  ["washout", "Washout"],
] as const;

export function PictureSection(props: { layer: SlideLayer; onChange(ops: ObjectOp[]): void }) {
  const shape = shapeOf(props.layer.id);
  const send = (change: PictureChange) => props.onChange([{ type: "setPicture", shape, change }]);
  const [brightness, setBrightness] = useState("0");
  const [contrast, setContrast] = useState("0");
  const [transparency, setTransparency] = useState("0");
  const [tone, setTone] = useState("");
  const [dpi, setDpi] = useState<string>("220");
  const [crop, setCrop] = useState(["0", "0", "0", "0"]);
  const side = (i: number, label: string) => (
    <NumberField
      label={label}
      value={crop[i]!}
      min={0}
      max={100}
      onChange={(v) => setCrop(crop.map((was, at) => (at === i ? v : was)))}
    />
  );
  return (
    <>
      <Section
        title="Brightness and contrast"
        onApply={() =>
          send({ light: { brightness: share(brightness), contrast: share(contrast) } })
        }
      >
        <NumberField
          label="Brightness (%)"
          value={brightness}
          onChange={setBrightness}
          min={-100}
          max={100}
        />
        <NumberField
          label="Contrast (%)"
          value={contrast}
          onChange={setContrast}
          min={-100}
          max={100}
        />
      </Section>
      <Section title="See-through" onApply={() => send({ transparency: share(transparency) })}>
        <NumberField
          label="Transparency (%)"
          value={transparency}
          onChange={setTransparency}
          min={0}
          max={100}
        />
      </Section>
      <Section
        title="Recolour"
        onApply={() => send({ recolour: tone === "" ? null : (tone as "grayscale" | "washout") })}
      >
        <SelectField label="Colours" value={tone} onChange={setTone} options={TONES} />
      </Section>
      <Section
        title="Crop"
        onApply={() => {
          const [left, top, right, bottom] = crop.map(share) as [number, number, number, number];
          send({ crop: { left, top, right, bottom } });
        }}
      >
        {side(0, "From the left (%)")}
        {side(1, "From the top (%)")}
        {side(2, "From the right (%)")}
        {side(3, "From the bottom (%)")}
      </Section>
      <Section
        title="Resolution"
        onApply={() =>
          props.onChange([{ type: "compressPictures", shapes: [shape], dpi: Number(dpi) }])
        }
      >
        <SelectField label="Keep at most" value={dpi} onChange={setDpi} options={RESOLUTIONS} />
      </Section>
    </>
  );
}
