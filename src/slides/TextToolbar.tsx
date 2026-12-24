// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useState, type ReactNode } from "react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Italic,
  Link,
  List,
  ListIndentDecrease,
  ListIndentIncrease,
  ListOrdered,
  Minus,
  Paintbrush,
  Plus,
  Strikethrough,
  Underline,
} from "lucide-react";
import type { SlideAlign } from "../ipc";
import type { TextSession, TextView } from "./text-session";
import { toolId } from "./tool-id";

// The text tools over a slide. Each acts on the selected text, on all the text of the object
// picked, or, at a caret, on what is typed next. Every one is also in the menu (keys/actions.ts).

const ALIGNMENTS: [SlideAlign, string, typeof AlignLeft][] = [
  ["left", "Align left (Ctrl+L)", AlignLeft],
  ["center", "Center (Ctrl+E)", AlignCenter],
  ["right", "Align right (Ctrl+R)", AlignRight],
  ["justify", "Justify (Ctrl+J)", AlignJustify],
];

export function TextToolbar(props: {
  tabId: string;
  session: TextSession;
  view: TextView;
  onLink(): void;
  /** Gives the keyboard back to the slide. */
  onDone(): void;
}) {
  const { tabId, session, view, onDone } = props;
  const off = view.selection.kind === "none";
  const style = view.style;
  const pressed = (property: "bold" | "italic" | "underline" | "strike") =>
    view.pending[property] ?? style?.[property] === "on";

  const button = (label: string, icon: ReactNode, onClick: () => void, isPressed?: boolean) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={isPressed}
      disabled={off}
      // The keyboard stays on the slide.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {icon}
    </button>
  );

  return (
    <div className="kern-slide-tools" role="toolbar" aria-label="Text" data-testid="slide-tools">
      <Field
        id={toolId(tabId, "font")}
        name="font"
        label="Font (Ctrl+Shift+F)"
        type="text"
        value={view.pending.typeface ?? style?.typeface ?? ""}
        disabled={off}
        onSet={(value) => {
          if (value.trim()) session.format({ typeface: value.trim() });
        }}
        onDone={onDone}
      />
      <Field
        id={toolId(tabId, "size")}
        name="size"
        label="Font size (Ctrl+Shift+P)"
        type="number"
        value={String(view.pending.size ?? style?.size ?? "")}
        disabled={off}
        onSet={(value) => {
          const size = Number(value);
          // The sizes a run can have (ECMA-376 20.1.10.72, ST_TextFontSize).
          if (size >= 1 && size <= 4000) session.format({ size });
        }}
        onDone={onDone}
      />
      {button("Decrease font size (Ctrl+[)", <Minus size={16} aria-hidden />, () =>
        session.stepSize(-1)
      )}
      {button("Increase font size (Ctrl+])", <Plus size={16} aria-hidden />, () =>
        session.stepSize(1)
      )}
      <span className="kern-slide-tools-gap" />
      {button(
        "Bold (Ctrl+B)",
        <Bold size={16} aria-hidden />,
        () => session.toggle("bold"),
        pressed("bold")
      )}
      {button(
        "Italic (Ctrl+I)",
        <Italic size={16} aria-hidden />,
        () => session.toggle("italic"),
        pressed("italic")
      )}
      {button(
        "Underline (Ctrl+U)",
        <Underline size={16} aria-hidden />,
        () => session.toggle("underline"),
        pressed("underline")
      )}
      {button(
        "Strikethrough",
        <Strikethrough size={16} aria-hidden />,
        () => session.toggle("strike"),
        pressed("strike")
      )}
      <input
        id={toolId(tabId, "colour")}
        type="color"
        aria-label="Text colour"
        title="Text colour"
        disabled={off}
        onChange={(e) => {
          session.format({ colour: { rgb: e.target.value.slice(1).toUpperCase() } });
          onDone();
        }}
      />
      <input
        id={toolId(tabId, "highlight")}
        type="color"
        aria-label="Highlight colour"
        title="Highlight colour"
        defaultValue="#ffff00"
        disabled={off}
        onChange={(e) => {
          session.format({ highlight: { rgb: e.target.value.slice(1).toUpperCase() } });
          onDone();
        }}
      />
      <span className="kern-slide-tools-gap" />
      {ALIGNMENTS.map(([align, label, Icon]) => (
        <span key={align}>
          {button(
            label,
            <Icon size={16} aria-hidden />,
            () => session.paragraph({ align }),
            style?.align === align
          )}
        </span>
      ))}
      {button(
        "Bullets",
        <List size={16} aria-hidden />,
        () => session.list("bullet"),
        style?.bullet === "on"
      )}
      {button(
        "Numbering",
        <ListOrdered size={16} aria-hidden />,
        () => session.list("numbered"),
        style?.numbered === "on"
      )}
      {button(
        "Decrease list level (Alt+Shift+Left)",
        <ListIndentDecrease size={16} aria-hidden />,
        () => session.indent(-1)
      )}
      {button(
        "Increase list level (Alt+Shift+Right)",
        <ListIndentIncrease size={16} aria-hidden />,
        () => session.indent(1)
      )}
      <span className="kern-slide-tools-gap" />
      {button(
        "Format painter (Ctrl+Shift+C, then Ctrl+Shift+V)",
        <Paintbrush size={16} aria-hidden />,
        () => session.copyFormat(),
        view.painting
      )}
      {button("Link (Ctrl+K)", <Link size={16} aria-hidden />, props.onLink)}
    </div>
  );
}

// A font or size box: it shows the selection's, takes a new one on Enter or on leaving, and gives
// the keyboard back on Enter and Escape.
function Field(props: {
  id: string;
  name: string;
  label: string;
  type: "text" | "number";
  value: string;
  disabled: boolean;
  onSet(value: string): void;
  onDone(): void;
}) {
  // What is being typed, or null while the box follows the selection.
  const [draft, setDraft] = useState<string | null>(null);
  const set = () => {
    if (draft !== null && draft !== props.value) props.onSet(draft);
    setDraft(null);
  };
  return (
    <input
      id={props.id}
      name={props.name}
      type={props.type}
      aria-label={props.label}
      title={props.label}
      disabled={props.disabled}
      value={draft ?? props.value}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={set}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          set();
          props.onDone();
        } else if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          setDraft(null);
          props.onDone();
        }
      }}
    />
  );
}
