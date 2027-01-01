// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useState } from "react";
import {
  LINE_BREAK,
  pickPicture,
  slidesDiagram,
  slidesDiagramGallery,
  slidesDiagramPicture,
  toWireError,
  type DiagramGallery,
  type DiagramItem,
  type DiagramOp,
} from "../../ipc";
import { errorText } from "../../ops/error-text";
import { useOps } from "../../ops/useOps";
import { shapeOf } from "../text-model";
import type { RichProps } from "./RichViews";
import { useRead } from "./useRead";

export function DiagramPanel(props: RichProps) {
  const gallery = useRead("diagram-gallery", 0, slidesDiagramGallery);
  const { selection } = props.view;
  const picked =
    selection.kind === "none" ? undefined : props.layers.find((l) => l.id === selection.layer);
  return (
    <aside className="kern-slide-panel" aria-label="SmartArt">
      <div className="kern-slide-panel-head">
        <h2>SmartArt</h2>
        <button type="button" className="kern-button" onClick={props.onClose}>
          Close
        </button>
      </div>
      {gallery.error && <p role="alert">{gallery.error}</p>}
      {gallery.value &&
        (picked?.kind === "diagram" ? (
          <TextPane key={picked.id} {...props} shape={shapeOf(picked.id)} gallery={gallery.value} />
        ) : (
          <Gallery
            {...props}
            gallery={gallery.value}
            text={picked?.kind === "shape" ? shapeOf(picked.id) : null}
          />
        ))}
    </aside>
  );
}

/** How much of the slide a new diagram takes, along each side. */
const NEW_SHARE = 2 / 3;

/** The layouts: a new diagram, or one made of the text of the shape picked. */
function Gallery(props: RichProps & { gallery: DiagramGallery; text: number | null }) {
  const { gallery, text, session, slide } = props;
  const [convert, setConvert] = useState(false);
  const use = (layout: string) => {
    if (convert && text !== null) {
      void session.send({
        type: "diagram",
        slide,
        shape: text,
        op: { type: "fromText", layout },
      });
      return;
    }
    const { width, height } = session.slideSize();
    const size = [width * NEW_SHARE, height * NEW_SHARE] as const;
    session.addObject({
      type: "object",
      slide,
      op: {
        type: "insertDiagram",
        layout,
        at: [(width - size[0]) / 2, (height - size[1]) / 2, ...size],
      },
    });
  };
  const categories = [...new Set(gallery.layouts.map((l) => l.category))];
  return (
    <>
      {text !== null && (
        <label>
          <input type="checkbox" checked={convert} onChange={(e) => setConvert(e.target.checked)} />
          Make it from the picked shape’s text
        </label>
      )}
      {categories.map((category) => (
        <section key={category}>
          <h3>{category}</h3>
          {gallery.layouts
            .filter((l) => l.category === category)
            .map((l) => (
              <button key={l.id} type="button" className="kern-button" onClick={() => use(l.id)}>
                {l.name}
              </button>
            ))}
        </section>
      ))}
    </>
  );
}

const flat = (items: readonly DiagramItem[], depth: number): (readonly [DiagramItem, number])[] =>
  items.flatMap((item) => [[item, depth] as const, ...flat(item.children, depth + 1)]);

/** A diagram's items as an outline, and what is set on the diagram as a whole. */
function TextPane(props: RichProps & { shape: number; gallery: DiagramGallery }) {
  const { handle, slide, shape, edits, session, gallery } = props;
  const read = useRead(`${handle}/${slide}/${shape}`, edits, () =>
    slidesDiagram(handle, slide, shape)
  );
  // What is being typed, for one item; the pane otherwise shows what the drawing holds.
  const [typed, setTyped] = useState<{ id: string; text: string; over: unknown } | null>(null);
  const diagram = read.value;
  if (read.error) return <p role="alert">{read.error}</p>;
  if (!diagram) return null;

  const change = (op: DiagramOp) => session.send({ type: "diagram", slide, shape, op });

  const commit = (item: DiagramItem) => {
    if (typed?.id !== item.id) return;
    const text = typed.text;
    if (text === item.text) return setTyped(null);
    void change({ type: "setText", point: item.id, text }).then((answer) => {
      if (!answer) setTyped(null);
    });
  };

  const picture = async (point: string) => {
    try {
      const picked = await pickPicture("Picture for the diagram");
      if (!picked) return;
      await session.picture(() => slidesDiagramPicture(handle, slide, shape, point, picked.path));
    } catch (e) {
      useOps.getState().notify(`The picture was not put in: ${errorText(toWireError(e))}`);
    }
  };

  const choose = (
    label: string,
    value: string,
    options: readonly { id: string; name: string }[],
    op: (id: string) => DiagramOp
  ) => (
    <label>
      {label}
      <select
        className="kern-modal-input"
        value={value}
        onChange={(e) => void change(op(e.target.value))}
      >
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );

  const rows = flat(diagram.items, 0);
  return (
    <>
      <ul aria-label="Text of the diagram">
        {rows.map(([item, depth]) => {
          // Typed text stands until the drawing is read again.
          const own = typed?.id === item.id && typed.over === diagram ? typed.text : null;
          const text = own ?? item.text;
          const lines = text.split(LINE_BREAK).join("\n");
          const tool = (label: string, name: string, op: DiagramOp) => (
            <button
              type="button"
              className="kern-button"
              aria-label={name}
              title={name}
              onClick={() => void change(op)}
            >
              {label}
            </button>
          );
          return (
            <li key={item.id} style={{ marginInlineStart: `${depth}rem` }}>
              <textarea
                aria-label={item.assistant ? "Assistant" : "Item"}
                className="kern-modal-input"
                rows={lines.split("\n").length}
                value={lines}
                onChange={(e) => setTyped({ id: item.id, text: e.target.value, over: diagram })}
                onBlur={() => commit(item)}
                onKeyDown={(e) => {
                  // Enter is the next item and Shift+Enter a new line, as in PowerPoint.
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    commit(item);
                    void change({ type: "addPoint", near: item.id, place: "after", text: "" });
                  } else if (e.key === "Tab") {
                    e.preventDefault();
                    commit(item);
                    void change({ type: e.shiftKey ? "promote" : "demote", point: item.id });
                  }
                }}
              />
              {tool("+↓", "Add an item under this one", {
                type: "addPoint",
                near: item.id,
                place: "below",
                text: "",
              })}
              {tool("↑", "Move up", { type: "movePoint", point: item.id, by: -1 })}
              {tool("↓", "Move down", { type: "movePoint", point: item.id, by: 1 })}
              {tool("←", "One level up", { type: "promote", point: item.id })}
              {tool("→", "One level down", { type: "demote", point: item.id })}
              {tool("✕", "Remove", { type: "removePoint", point: item.id })}
              <button type="button" className="kern-button" onClick={() => void picture(item.id)}>
                Picture…
              </button>
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        className="kern-button"
        onClick={() => void change({ type: "addPoint", text: "" })}
      >
        Add item
      </button>
      <button
        type="button"
        className="kern-button"
        onClick={() => void change({ type: "reverse" })}
      >
        Right to left
      </button>
      {choose("Layout", diagram.layout, gallery.layouts, (layout) => ({
        type: "setLayout",
        layout,
      }))}
      {choose("Colours", diagram.colours, gallery.colours, (colours) => ({
        type: "setColours",
        colours,
      }))}
      {choose("Style", diagram.style, gallery.styles, (style) => ({ type: "setStyle", style }))}
      <button
        type="button"
        className="kern-button"
        onClick={() => void change({ type: "toShapes" })}
      >
        Turn into shapes
      </button>
    </>
  );
}
