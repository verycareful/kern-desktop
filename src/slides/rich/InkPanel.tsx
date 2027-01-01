// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useInk, type InkMode } from "./ink-tool";
import type { RichProps } from "./RichViews";

const MODES: readonly (readonly [InkMode, string])[] = [
  ["pen", "Pen"],
  ["highlighter", "Highlighter"],
  ["eraser", "Eraser"],
];

const WIDTHS = [1, 2, 4, 6, 10];

export function InkPanel(props: RichProps) {
  const tool = useInk();
  const set = useInk.setState;
  return (
    <aside className="kern-slide-panel" aria-label="Ink">
      <div className="kern-slide-panel-head">
        <h2>Ink</h2>
        <button type="button" className="kern-button" onClick={props.onClose}>
          Close
        </button>
      </div>
      {MODES.map(([mode, name]) => (
        <button
          key={mode}
          type="button"
          className="kern-button"
          aria-pressed={tool.mode === mode}
          onClick={() => set({ mode })}
        >
          {name}
        </button>
      ))}
      {tool.mode !== "eraser" && (
        <label>
          Colour
          <input
            type="color"
            value={`#${tool.mode === "pen" ? tool.pen : tool.marker}`.toLowerCase()}
            onChange={(e) => {
              const colour = e.target.value.slice(1).toUpperCase();
              set(tool.mode === "pen" ? { pen: colour } : { marker: colour });
            }}
          />
        </label>
      )}
      {tool.mode === "pen" && (
        <label>
          Width
          <select
            className="kern-modal-input"
            value={tool.width}
            onChange={(e) => set({ width: Number(e.target.value) })}
          >
            {WIDTHS.map((w) => (
              <option key={w} value={w}>
                {w} pt
              </option>
            ))}
          </select>
        </label>
      )}
      {tool.mode === "eraser" && (
        <label>
          <input
            type="checkbox"
            checked={tool.whole}
            onChange={(e) => set({ whole: e.target.checked })}
          />
          Erase whole strokes
        </label>
      )}
    </aside>
  );
}
