// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useRef, useState, type CSSProperties } from "react";
import type { SlideControl } from "../ipc";
import "./control-field.css";

// A field over a text box control, where its text is typed. Keys and presses in it are its own:
// the slide under it does not take them. The text is given when the field is left.

/** `OLE_COLOR` at and above this names a colour of the system, not one of its own. */
const SYSTEM_COLOUR = 0x80000000;
const BYTE = 0x100;

/** An `OLE_COLOR` (`0x00BBGGRR`) as CSS; `fallback` for a colour of the system. */
function oleColour(colour: number, fallback: string): string {
  if (colour >= SYSTEM_COLOUR) return fallback;
  const byte = (at: number) =>
    (Math.floor(colour / BYTE ** at) % BYTE).toString(16).padStart(2, "0");
  return `#${byte(0)}${byte(1)}${byte(2)}`;
}

/** The field's place and look, over the control as the slide is drawn. */
function styleOf(control: SlideControl, cssPerPt: number): CSSProperties {
  const { bounds, font } = control;
  return {
    left: bounds.x * cssPerPt,
    top: bounds.y * cssPerPt,
    width: bounds.width * cssPerPt,
    height: bounds.height * cssPerPt,
    transform: bounds.rotation ? `rotate(${bounds.rotation}deg)` : undefined,
    fontFamily: font.name,
    fontSize: font.size * cssPerPt,
    fontWeight: font.bold ? "bold" : undefined,
    fontStyle: font.italic ? "italic" : undefined,
    textDecoration: font.underline ? "underline" : undefined,
    textAlign: control.align === "centre" ? "center" : control.align,
    color: oleColour(control.foreColour, "#000000"),
    // The picture under the field holds the text as it was, so the field always hides it.
    background: oleColour(control.backColour, "#ffffff"),
  };
}

export function ControlField(props: {
  control: SlideControl;
  cssPerPt: number;
  /** Takes the keys as soon as it shows. */
  focused?: boolean;
  readOnly?: boolean;
  onType(text: string): void;
  /** The field was left. */
  onDone?(): void;
}) {
  const { control } = props;
  // A field holds a line break as `\n`; the control holds it as `\r\n`.
  const held = control.text.replace(/\r\n?/g, "\n");
  const [text, setText] = useState(held);
  const sent = useRef(held);
  /** Set while Escape leaves the field, which gives nothing. */
  const abandoned = useRef(false);
  const give = (typed: string) => {
    if (typed === sent.current) return;
    sent.current = typed;
    props.onType(typed.replace(/\n/g, "\r\n"));
  };
  const common = {
    "aria-label": control.name,
    className: "kern-slide-control",
    style: styleOf(control, props.cssPerPt),
    value: text,
    readOnly: props.readOnly,
    autoFocus: props.focused,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setText(e.target.value),
    onBlur: () => {
      if (!abandoned.current) give(text);
      abandoned.current = false;
      props.onDone?.();
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        setText(sent.current);
        abandoned.current = true;
        e.currentTarget.blur();
      } else if (e.key === "Enter" && (!control.multiLine || e.ctrlKey)) {
        e.preventDefault();
        e.currentTarget.blur();
      }
    },
    onPointerDown: stop,
    onPointerUp: stop,
    onMouseDown: stop,
    onDoubleClick: stop,
  };
  return control.multiLine ? (
    <textarea {...common} wrap={control.wraps ? "soft" : "off"} />
  ) : (
    <input type="text" {...common} />
  );
}

const stop = (e: React.SyntheticEvent) => e.stopPropagation();
