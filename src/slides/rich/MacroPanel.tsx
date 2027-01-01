// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { slidesMacros } from "../../ipc";
import { isOwnLayer, shapeOf } from "../text-model";
import type { RichProps } from "./RichViews";
import { useRead } from "./useRead";

// The macros the presentation holds, each with a button that runs it. Listing them runs nothing.
export function MacroPanel(props: RichProps) {
  const { handle, slide, edits, readOnly, onRunMacro } = props;
  const selection = props.view.selection;
  const layer =
    selection.kind === "none" ? undefined : props.layers.find((l) => l.id === selection.layer);
  const shape = layer && isOwnLayer(layer.id) ? shapeOf(layer.id) : undefined;
  const found = useRead(`${handle}`, edits, () => slidesMacros(handle));
  const macros = found.value;
  return (
    <aside className="kern-slide-panel" aria-label="Macros">
      <div className="kern-slide-panel-head">
        <h2>Macros</h2>
        <button type="button" className="kern-button" onClick={props.onClose}>
          Close
        </button>
      </div>
      {found.error && <p role="alert">{found.error}</p>}
      {macros?.problem && <p role="alert">{macros.problem.message}</p>}
      {macros && !macros.problem && macros.macros.length === 0 && (
        <p>This presentation has no macros to run.</p>
      )}
      {readOnly && macros && macros.macros.length > 0 && (
        <p>This presentation is read-only, so its macros are not run.</p>
      )}
      <ul aria-label="Macros in this presentation">
        {macros?.macros.map((m) => (
          <li key={m.name}>
            <span>{m.name}</span>{" "}
            <button
              type="button"
              className="kern-button"
              aria-label={`Run ${m.name}`}
              disabled={readOnly || (m.takesShape && shape === undefined)}
              onClick={() =>
                onRunMacro?.({
                  name: m.name,
                  slide,
                  shape: m.takesShape && shape !== undefined ? { slide, shape } : undefined,
                })
              }
            >
              Run
            </button>
            {m.takesShape && shape === undefined && <p>Pick a shape to run it on.</p>}
          </li>
        ))}
      </ul>
    </aside>
  );
}
