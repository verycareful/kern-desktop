// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useState } from "react";
import {
  slidesObjectDetails,
  slidesObjects,
  toWireError,
  type ObjectDetails,
  type ObjectOp,
  type SlideLayer,
  type SlideObject,
} from "../../ipc";
import { errorText } from "../../ops/error-text";
import { useOps } from "../../ops/useOps";
import { EmbeddedSection } from "./EmbeddedSection";
import { heldIds } from "../object-model";
import { isOwnLayer, shapeOf } from "../text-model";
import type { TextSession, TextView } from "../text-session";
import {
  AdjustSection,
  AltTextSection,
  CellsSection,
  TableStyleSection,
  TextBoxSection,
} from "./DetailSections";
import { NameSection, PictureSection, SizeSection } from "./ObjectSections";
import { ThreeDSection } from "./ThreeDSection";
import { EffectsSection, FillSection, LineSection } from "./StyleSections";

// The panel beside a slide: the list of its objects, front most first, hidden and grouped ones
// included, and the settings of what is picked.
export function ObjectPanel(props: {
  session: TextSession;
  view: TextView;
  slide: number;
  layers: readonly SlideLayer[];
  onClose(): void;
}) {
  const { session, view, slide, layers } = props;
  const own = layers.filter((l) => isOwnLayer(l.id));
  const held = heldIds(view.selection);
  const chosen = view.selection.kind === "object" ? own.filter((l) => held.includes(l.id)) : [];
  const one = chosen.length === 1 ? chosen[0] : undefined;
  const cells = session.cellsInHand();
  const shapes = chosen.map((l) => shapeOf(l.id));
  const change = (ops: ObjectOp[]) => session.changeObjects(ops);
  // The layers are read again after every change, and so is what the panel shows of them.
  const objects = useAsked<readonly SlideObject[]>(
    () => slidesObjects(session.handle, slide).then((a) => a.objects),
    [session, slide, layers],
    "The objects could not be listed"
  );
  // A table whose cell holds the caret is asked about like a picked object.
  const inCell = cells && view.selection.kind === "text" ? view.selection.target.shape : undefined;
  const asked = one ? shapeOf(one.id) : inCell;
  const details = useAsked<ObjectDetails>(
    asked === undefined ? null : () => slidesObjectDetails(session.handle, slide, asked),
    [session, slide, asked, one?.revision, own.find((l) => shapeOf(l.id) === inCell)?.revision],
    "The object's settings could not be read"
  );
  // An answer about the object picked before is not this one's.
  const now = one && details?.shape === asked ? details : undefined;
  const table = details?.shape === inCell ? details?.table : undefined;
  const layerOfShape = (shape: number) => own.find((l) => shapeOf(l.id) === shape);
  // A section starts over when what it was filled from is another thing, and only then.
  const from = (part: string, value: unknown) =>
    `${part}/${one?.id ?? "many"}/${JSON.stringify(value ?? null)}`;
  return (
    <aside className="kern-slide-panel" aria-label="Objects" data-testid="slide-panel">
      <div className="kern-slide-panel-head">
        <h2>Objects</h2>
        <button type="button" className="kern-button" onClick={props.onClose}>
          Close
        </button>
      </div>
      <ul aria-label="Objects of this slide, front most first">
        {frontFirst(objects ?? []).map((o) => {
          const layer = o.group === null ? layerOfShape(o.shape) : undefined;
          return (
            <li key={o.shape} data-grouped={o.group !== null ? "true" : undefined}>
              <button
                type="button"
                className="kern-slide-object"
                aria-pressed={layer ? held.includes(layer.id) : false}
                disabled={!layer}
                onClick={(e) => layer && session.pickLayer(layer.id, e.ctrlKey || e.shiftKey)}
              >
                {o.name || o.kind}
              </button>
              <button
                type="button"
                className="kern-button"
                aria-label={`${o.hidden ? "Show" : "Hide"} ${o.name || o.kind}`}
                onClick={() =>
                  change([{ type: "setHidden", shapes: [o.shape], hidden: !o.hidden }])
                }
              >
                {o.hidden ? "Show" : "Hide"}
              </button>
            </li>
          );
        })}
      </ul>
      {chosen.length > 0 && (
        <div className="kern-slide-section-actions">
          <button type="button" className="kern-button" onClick={() => session.order("forward")}>
            Bring forward
          </button>
          <button type="button" className="kern-button" onClick={() => session.order("backward")}>
            Send backward
          </button>
        </div>
      )}
      {cells && (
        <FillSection
          onCells={(fill) => session.changeTable({ type: "setCellFill", cells, fill })}
        />
      )}
      {cells && table && inCell !== undefined && (
        <CellsSection
          key={`${inCell}/${JSON.stringify([cells, table])}`}
          cells={cells}
          table={table}
          shape={inCell}
          onChange={change}
        />
      )}
      {cells && inCell !== undefined && (
        <TableStyleSection key={inCell} shape={inCell} onChange={change} />
      )}
      {/* A control is drawn from its own settings, which the fill and line of a shape are not. */}
      {chosen.length > 0 && chosen.every((l) => l.kind !== "control") && (
        <>
          <FillSection
            key={from("fill", now?.fill)}
            now={now?.fill}
            onFill={(fill) => change([{ type: "setFill", shapes, fill }])}
            onPicture={(tile) => session.pictureFill(shapes, tile)}
          />
          <LineSection
            key={from("line", now?.line)}
            now={now?.line}
            onLine={(line) => change([{ type: "setLine", shapes, line }])}
          />
          <EffectsSection
            key={from("effects", now?.effects)}
            now={now?.effects}
            onEffects={(effects) => change([{ type: "setEffects", shapes, effects }])}
          />
          <ThreeDSection
            key={from("threeD", now?.threeD)}
            now={now?.threeD}
            onChange={(three) => change([{ type: "setThreeD", shapes, change: three }])}
          />
        </>
      )}
      {one && (
        <div key={`${one.id}/${one.revision}`}>
          <SizeSection layer={one} onChange={change} />
          {one.kind === "picture" && <PictureSection layer={one} onChange={change} />}
          <NameSection layer={one} onChange={change} />
          {one.kind === "object" && (
            <EmbeddedSection handle={session.handle} slide={slide} shape={shapeOf(one.id)} />
          )}
        </div>
      )}
      {now?.textBox && (
        <TextBoxSection
          key={from("box", now.textBox)}
          box={now.textBox}
          shapes={shapes}
          onChange={change}
        />
      )}
      {now && now.adjustments.length > 0 && (
        <AdjustSection key={from("adjust", now.adjustments)} details={now} onChange={change} />
      )}
      {now && (
        <AltTextSection
          key={from("alt", [now.title, now.description])}
          details={now}
          onChange={change}
        />
      )}
    </aside>
  );
}

/** Front most first, with what a group holds listed under it. */
function frontFirst(objects: readonly SlideObject[], group: number | null = null): SlideObject[] {
  return objects
    .filter((o) => o.group === group)
    .reverse()
    .flatMap((o) => [o, ...frontFirst(objects, o.shape)]);
}

/** The last answer of `ask`, asked again when what it is about changes; null asks nothing. */
function useAsked<T>(
  ask: (() => Promise<T>) | null,
  about: readonly unknown[],
  failed: string
): T | undefined {
  const [answer, setAnswer] = useState<T>();
  useEffect(() => {
    if (!ask) return;
    let live = true;
    ask().then(
      (a) => live && setAnswer(() => a),
      (e: unknown) => useOps.getState().notify(`${failed}: ${errorText(toWireError(e))}`)
    );
    return () => {
      live = false;
    };
  }, about); // eslint-disable-line react-hooks/exhaustive-deps
  return answer;
}
