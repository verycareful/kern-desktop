// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useState } from "react";
import { slidesModelInfo, type Turns } from "../../ipc";
import { isOwnLayer, shapeOf } from "../text-model";
import type { RichProps } from "./RichViews";
import { useRead } from "./useRead";

/** The named views: the turns that bring each side of a model to the front. */
const VIEWS: readonly [string, Turns][] = [
  ["Front", [0, 0, 0]],
  ["Back", [0, 180, 0]],
  ["Left", [0, 90, 0]],
  ["Right", [0, 270, 0]],
  ["Top", [90, 0, 0]],
  ["Bottom", [270, 0, 0]],
];
const AXES = ["X", "Y", "Z"] as const;
const SECOND_MS = 1000;
/** Turns are shown to a tenth of a degree. */
const shownDegrees = (degrees: number) => String(Math.round(degrees * 10) / 10);

// The view of the 3-D model picked on the slide: the named views, its turn about each axis,
// back to the front, and the animations its file carries.
export function ModelPanel(props: RichProps) {
  const { session, handle, slide, edits, readOnly } = props;
  const selection = props.view.selection;
  const layer =
    selection.kind === "none" ? undefined : props.layers.find((l) => l.id === selection.layer);
  const shape = layer?.kind === "model" && isOwnLayer(layer.id) ? shapeOf(layer.id) : undefined;
  const info = useRead(`${handle}/${slide}/${shape}`, edits, () =>
    shape === undefined ? Promise.resolve(null) : slidesModelInfo(handle, slide, shape)
  );
  const set = (turns: Turns) => {
    if (shape === undefined) return;
    void session.send({ type: "object", slide, op: { type: "setView", shape, turns } });
  };

  return (
    <aside className="kern-slide-panel" aria-label="3D model">
      <div className="kern-slide-panel-head">
        <h2>3D model</h2>
        <button type="button" className="kern-button" onClick={props.onClose}>
          Close
        </button>
      </div>
      {info.error && <p role="alert">{info.error}</p>}
      {shape === undefined && <p>Pick a 3-D model on the slide.</p>}
      {shape !== undefined && info.value && (
        <>
          <section aria-label="Views">
            {VIEWS.map(([name, turns]) => (
              <button
                key={name}
                type="button"
                className="kern-button"
                disabled={readOnly}
                onClick={() => set(turns)}
              >
                {name}
              </button>
            ))}
          </section>
          <div className="kern-slide-dialog-fields">
            {AXES.map((axis, at) => (
              <TurnField
                // A turn made elsewhere starts the field over with it.
                key={`${axis}/${info.value!.turns[at]}`}
                label={`${axis} rotation`}
                degrees={info.value!.turns[at]!}
                disabled={readOnly}
                onSet={(degrees) => {
                  const turns: Turns = [...info.value!.turns];
                  turns[at] = degrees;
                  set(turns);
                }}
              />
            ))}
          </div>
          <button
            type="button"
            className="kern-button"
            disabled={readOnly}
            onClick={() => set([0, 0, 0])}
          >
            Reset
          </button>
          {info.value.animations.length > 0 && (
            <ul aria-label="Animations">
              {info.value.animations.map((a, i) => (
                <li key={i}>
                  {a.name || `Animation ${i + 1}`}, {(a.ms / SECOND_MS).toFixed(1)} s
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </aside>
  );
}

/** One axis's turn, sent on Enter or on leaving the field, and only when it was changed. */
function TurnField(props: {
  label: string;
  degrees: number;
  disabled: boolean;
  onSet(degrees: number): void;
}) {
  const shown = shownDegrees(props.degrees);
  const [text, setText] = useState(shown);
  const commit = () => {
    const degrees = Number(text);
    if (text.trim() === "" || !Number.isFinite(degrees)) setText(shown);
    else if (text !== shown) props.onSet(degrees);
  };
  return (
    <label>
      {props.label}{" "}
      <input
        type="number"
        value={text}
        disabled={props.disabled}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
        }}
      />
    </label>
  );
}
