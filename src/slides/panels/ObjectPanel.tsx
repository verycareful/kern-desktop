// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { ObjectOp, SlideLayer } from "../../ipc";
import { heldIds } from "../object-model";
import { isOwnLayer, shapeOf } from "../text-model";
import type { TextSession, TextView } from "../text-session";
import { NameSection, PictureSection, SizeSection } from "./ObjectSections";
import { EffectsSection, FillSection, LineSection } from "./StyleSections";

// The panel beside a slide: the list of its objects, front most first, and the settings of what
// is picked.
export function ObjectPanel(props: {
  session: TextSession;
  view: TextView;
  layers: readonly SlideLayer[];
  onClose(): void;
}) {
  const { session, view } = props;
  const own = props.layers.filter((l) => isOwnLayer(l.id));
  const held = heldIds(view.selection);
  const chosen = view.selection.kind === "object" ? own.filter((l) => held.includes(l.id)) : [];
  const one = chosen.length === 1 ? chosen[0] : undefined;
  const cells = session.cellsInHand();
  const shapes = chosen.map((l) => shapeOf(l.id));
  const change = (ops: ObjectOp[]) => session.changeObjects(ops);
  return (
    <aside className="kern-slide-panel" aria-label="Objects" data-testid="slide-panel">
      <div className="kern-slide-panel-head">
        <h2>Objects</h2>
        <button type="button" className="kern-button" onClick={props.onClose}>
          Close
        </button>
      </div>
      <ul aria-label="Objects of this slide, front most first">
        {[...own].reverse().map((l) => (
          <li key={l.id}>
            <button
              type="button"
              className="kern-slide-object"
              aria-pressed={held.includes(l.id)}
              onClick={(e) => session.pickLayer(l.id, e.ctrlKey || e.shiftKey)}
            >
              {l.name || l.kind}
            </button>
          </li>
        ))}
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
      {chosen.length > 0 && (
        <>
          <FillSection onFill={(fill) => change([{ type: "setFill", shapes, fill }])} />
          <LineSection onLine={(line) => change([{ type: "setLine", shapes, line }])} />
          <EffectsSection
            onEffects={(effects) => change([{ type: "setEffects", shapes, effects }])}
          />
        </>
      )}
      {one && (
        <div key={`${one.id}/${one.revision}`}>
          <SizeSection layer={one} onChange={change} />
          {one.kind === "picture" && <PictureSection layer={one} onChange={change} />}
          <NameSection layer={one} onChange={change} />
        </div>
      )}
    </aside>
  );
}
