// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useState } from "react";
import {
  slidesAnimations,
  slidesTransitionOf,
  type EffectClass,
  type EffectStart,
  type TimingOp,
} from "../../ipc";
import { shapeOf, isOwnLayer } from "../text-model";
import type { RichProps } from "./RichViews";
import { useRead } from "./useRead";

const MS = 1000;
const STEP_S = 0.1;
/** How long a transition chosen on a slide with none takes: the engine keeps the slide's 0. */
const NEW_TRANSITION_MS = 1000;

const TRANSITIONS: [kind: string, label: string][] = [
  ["none", "None"],
  ["cut", "Cut"],
  ["fade", "Fade"],
  ["push", "Push"],
  ["wipe", "Wipe"],
  ["split", "Split"],
  ["cover", "Cover"],
  ["pull", "Uncover"],
  ["randomBar", "Random bars"],
  ["checker", "Checkerboard"],
  ["blinds", "Blinds"],
  ["circle", "Circle"],
  ["dissolve", "Dissolve"],
  ["wheel", "Wheel"],
  ["zoom", "Zoom"],
  ["morph", "Morph"],
];

/** The effects the engine can add, each with its class. */
const EFFECTS: [cls: EffectClass, effect: string, label: string][] = [
  ...(["entrance", "exit"] as const).flatMap((cls) =>
    (
      [
        ["appear", "Appear"],
        ["fade", "Fade"],
        ["flyIn", "Fly"],
        ["wipe", "Wipe"],
        ["split", "Split"],
        ["circle", "Circle"],
        ["wheel", "Wheel"],
        ["randomBars", "Random bars"],
        ["zoom", "Zoom"],
        ["blinds", "Blinds"],
        ["box", "Box"],
        ["checkerboard", "Checkerboard"],
        ["diamond", "Diamond"],
        ["dissolve", "Dissolve"],
        ["plus", "Plus"],
        ["strips", "Strips"],
        ["wedge", "Wedge"],
        ["floatUp", "Float up"],
        ["floatDown", "Float down"],
      ] as const
    ).map(([effect, name]): [EffectClass, string, string] => [
      cls,
      effect,
      `${cls === "exit" ? "Exit" : "Entrance"}: ${name}`,
    ])
  ),
  ["emphasis", "growShrink", "Emphasis: Grow or shrink"],
  ["emphasis", "spin", "Emphasis: Spin"],
  ["emphasis", "transparency", "Emphasis: Transparency"],
  ["path", "custom", "Motion path"],
];

const SIDES = [
  ["bottom", "From the bottom"],
  ["left", "From the left"],
  ["right", "From the right"],
  ["top", "From the top"],
] as const;

const BARS = [
  ["horizontal", "Horizontal"],
  ["vertical", "Vertical"],
] as const;

const INWARD_OUTWARD = [
  ["in", "Inwards"],
  ["out", "Outwards"],
] as const;

/** The choices of the effects that have more than one, by effect, with their names. */
const OPTIONS: Record<string, readonly (readonly [option: string, label: string])[]> = {
  flyIn: SIDES,
  wipe: SIDES,
  split: [
    ["verticalIn", "Vertical, inwards"],
    ["horizontalIn", "Horizontal, inwards"],
    ["verticalOut", "Vertical, outwards"],
    ["horizontalOut", "Horizontal, outwards"],
  ],
  circle: INWARD_OUTWARD,
  box: INWARD_OUTWARD,
  diamond: INWARD_OUTWARD,
  plus: INWARD_OUTWARD,
  blinds: BARS,
  checkerboard: [
    ["across", "Across"],
    ["down", "Down"],
  ],
  strips: [
    ["leftDown", "Left and down"],
    ["leftUp", "Left and up"],
    ["rightDown", "Right and down"],
    ["rightUp", "Right and up"],
  ],
  wheel: [
    ["1", "1 spoke"],
    ["2", "2 spokes"],
    ["3", "3 spokes"],
    ["4", "4 spokes"],
    ["8", "8 spokes"],
  ],
  randomBars: BARS,
  growShrink: [
    ["larger", "Larger"],
    ["smaller", "Smaller"],
  ],
  spin: [
    ["clockwise", "Clockwise"],
    ["counterclockwise", "Counterclockwise"],
  ],
  transparency: [
    ["25", "25%"],
    ["50", "50%"],
    ["75", "75%"],
  ],
};

const STARTS: [EffectStart, string][] = [
  ["onClick", "On click"],
  ["withPrevious", "With previous"],
  ["afterPrevious", "After previous"],
];

/** A number typed in seconds, as milliseconds; null where the box holds no time. */
const millis = (typed: string): number | null => {
  const seconds = Number(typed);
  return typed.trim() === "" || !Number.isFinite(seconds) || seconds < 0 ? null : seconds * MS;
};

// The slide's transition and its animations in their order, each with when it starts and how long
// it takes. A change is one step of undo, as every other edit is.
export function AnimationPanel(props: RichProps) {
  const { session, handle, slide, edits, readOnly } = props;
  const [adding, setAdding] = useState(`${EFFECTS[0]![0]}/${EFFECTS[0]![1]}`);
  const [byParagraph, setByParagraph] = useState(false);
  const transition = useRead(`${handle}/${slide}`, edits, () => slidesTransitionOf(handle, slide));
  const animations = useRead(`${handle}/${slide}`, edits, () => slidesAnimations(handle, slide));
  const change = (op: TimingOp) => void session.send({ type: "timing", slide, op });
  const layer = props.view.selection.kind === "none" ? undefined : props.view.selection.layer;
  const shape = layer !== undefined && isOwnLayer(layer) ? shapeOf(layer) : undefined;
  const nameOf = (id: number) =>
    props.layers.find((l) => isOwnLayer(l.id) && shapeOf(l.id) === id)?.name || `Object ${id}`;
  const now = transition.value;
  const effects = animations.value?.effects ?? [];
  const shapes = props.layers.filter((l) => isOwnLayer(l.id)).map((l) => shapeOf(l.id));
  const error = transition.error ?? animations.error;

  /** A box of seconds, applied when it is left or Enter is pressed. */
  const seconds = (label: string, ms: number | null, apply: (ms: number | null) => void) => (
    <label>
      {label}{" "}
      <input
        key={`${slide}/${ms}`}
        type="number"
        min={0}
        step={STEP_S}
        aria-label={label}
        defaultValue={ms === null ? "" : ms / MS}
        disabled={readOnly}
        onBlur={(e) => {
          const to = millis(e.target.value);
          if (to !== ms) apply(to);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
    </label>
  );

  return (
    <aside className="kern-slide-panel" aria-label="Transitions and animations">
      <div className="kern-slide-panel-head">
        <h2>Transitions and animations</h2>
        <button type="button" className="kern-button" onClick={props.onClose}>
          Close
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <h3>Transition</h3>
      {now && (
        <>
          <label>
            Effect{" "}
            <select
              aria-label="Transition effect"
              value={now.kind}
              disabled={readOnly}
              onChange={(e) => {
                const kind = e.target.value;
                const duration = now.duration > 0 ? {} : { duration: NEW_TRANSITION_MS };
                change({ type: "setTransition", change: { kind, ...duration } });
              }}
            >
              {!TRANSITIONS.some(([kind]) => kind === now.kind) && (
                <option value={now.kind}>{now.kind}</option>
              )}
              {TRANSITIONS.map(([kind, label]) => (
                <option key={kind} value={kind}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {seconds("Duration (s)", now.duration, (duration) => {
            if (duration !== null) change({ type: "setTransition", change: { duration } });
          })}
          <label>
            <input
              type="checkbox"
              checked={now.onClick}
              disabled={readOnly}
              onChange={(e) =>
                change({ type: "setTransition", change: { onClick: e.target.checked } })
              }
            />{" "}
            Advance on click
          </label>
          {seconds("Advance after (s)", now.after, (after) =>
            change({ type: "setTransition", change: { after } })
          )}
          <button
            type="button"
            className="kern-button"
            disabled={readOnly}
            onClick={() => change({ type: "applyToAll" })}
          >
            Apply to all slides
          </button>
        </>
      )}
      <h3>Animations</h3>
      {effects.length === 0 && <p>This slide has no animations.</p>}
      <ol aria-label="Animations in order">
        {effects.map((effect, i) => (
          <li key={i}>
            <p>
              {nameOf(effect.shape)}: {effect.class} {effect.effect ?? effect.preset ?? ""}
              {effect.trigger === null ? "" : `, on clicking ${nameOf(effect.trigger)}`}
            </p>
            <select
              aria-label={`Start of animation ${i + 1}`}
              value={effect.start}
              disabled={readOnly}
              onChange={(e) =>
                change({ type: "setStart", effect: i, start: e.target.value as EffectStart })
              }
            >
              {STARTS.map(([start, label]) => (
                <option key={start} value={start}>
                  {label}
                </option>
              ))}
            </select>
            <select
              aria-label={`Started by for animation ${i + 1}`}
              value={effect.trigger ?? ""}
              disabled={readOnly}
              onChange={(e) => {
                const trigger = e.target.value === "" ? null : Number(e.target.value);
                change({ type: "setTrigger", effect: i, trigger });
              }}
            >
              <option value="">The slide&apos;s steps</option>
              {shapes.map((id) => (
                <option key={id} value={id}>
                  A click on {nameOf(id)}
                </option>
              ))}
            </select>
            {effect.effect !== null && OPTIONS[effect.effect] && (
              <select
                aria-label={`Direction of animation ${i + 1}`}
                value={effect.option ?? ""}
                disabled={readOnly}
                onChange={(e) => change({ type: "setOption", effect: i, option: e.target.value })}
              >
                {OPTIONS[effect.effect]!.map(([option, label]) => (
                  <option key={option} value={option}>
                    {label}
                  </option>
                ))}
              </select>
            )}
            {seconds(`Duration of animation ${i + 1} (s)`, effect.duration, (ms) => {
              if (ms !== null) change({ type: "setDuration", effect: i, ms });
            })}
            {seconds(`Delay of animation ${i + 1} (s)`, effect.delay, (ms) => {
              if (ms !== null) change({ type: "setDelay", effect: i, ms });
            })}
            {effect.path !== null && (
              <label>
                Path{" "}
                <input
                  key={effect.path}
                  aria-label={`Path of animation ${i + 1}`}
                  defaultValue={effect.path}
                  disabled={readOnly}
                  onBlur={(e) => {
                    const path = e.target.value;
                    if (path !== effect.path) change({ type: "setPath", effect: i, path });
                  }}
                />
              </label>
            )}
            <button
              type="button"
              className="kern-button"
              disabled={readOnly || i === 0}
              onClick={() => change({ type: "reorderEffect", effect: i, to: i - 1 })}
            >
              Earlier
            </button>
            <button
              type="button"
              className="kern-button"
              disabled={readOnly || i === effects.length - 1}
              onClick={() => change({ type: "reorderEffect", effect: i, to: i + 1 })}
            >
              Later
            </button>
            <button
              type="button"
              className="kern-button"
              disabled={readOnly}
              onClick={() => change({ type: "removeEffect", effect: i })}
            >
              Remove
            </button>
          </li>
        ))}
      </ol>
      <label>
        New animation{" "}
        <select
          aria-label="New animation"
          value={adding}
          onChange={(e) => setAdding(e.target.value)}
        >
          {EFFECTS.map(([cls, effect, label]) => (
            <option key={`${cls}/${effect}`} value={`${cls}/${effect}`}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          checked={byParagraph}
          onChange={(e) => setByParagraph(e.target.checked)}
        />{" "}
        One paragraph at a time
      </label>
      <button
        type="button"
        className="kern-button"
        disabled={readOnly || shape === undefined}
        onClick={() => {
          const [cls, effect] = EFFECTS.find(([c, e]) => `${c}/${e}` === adding)!;
          change({
            type: "addEffect",
            shape: shape!,
            class: cls,
            effect,
            start: "onClick",
            ...(byParagraph && { byParagraph }),
          });
        }}
      >
        Add to the picked object
      </button>
      <p>Shift+F5 plays this slide as the show does.</p>
    </aside>
  );
}
