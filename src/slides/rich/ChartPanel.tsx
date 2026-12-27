// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useState } from "react";
import { slidesChartData, type ChartOp, type ChartStacking } from "../../ipc";
import { shapeOf } from "../text-model";
import { cellValue, columnName, pasted, reference } from "./chart-cells";
import { CHART_KINDS, STYLES } from "./chart-kinds";
import type { RichProps } from "./RichViews";
import { useRead } from "./useRead";

/** How much of the slide a new chart takes, along each side. */
const NEW_SHARE = 2 / 3;

export function ChartPanel(props: RichProps) {
  const { selection } = props.view;
  const picked =
    selection.kind === "none" ? undefined : props.layers.find((l) => l.id === selection.layer);
  return (
    <aside className="kern-slide-panel" aria-label="Chart">
      <div className="kern-slide-panel-head">
        <h2>Chart</h2>
        <button type="button" className="kern-button" onClick={props.onClose}>
          Close
        </button>
      </div>
      {picked?.kind === "chart" ? (
        <ChartEditor key={picked.id} {...props} shape={shapeOf(picked.id)} />
      ) : (
        <NewChart {...props} />
      )}
    </aside>
  );
}

function Stacking(props: { value: ChartStacking; onChange(value: ChartStacking): void }) {
  return (
    <label>
      Series
      <select
        className="kern-modal-input"
        value={props.value}
        onChange={(e) => props.onChange(e.target.value as ChartStacking)}
      >
        <option value="none">Side by side</option>
        <option value="stacked">Stacked</option>
        <option value="percent">Stacked to 100%</option>
      </select>
    </label>
  );
}

function NewChart({ session, slide }: RichProps) {
  const [stacking, setStacking] = useState<ChartStacking>("none");
  const insert = (kind: string) => {
    const { width, height } = session.slideSize();
    const size = [width * NEW_SHARE, height * NEW_SHARE] as const;
    session.addObject({
      type: "object",
      slide,
      op: {
        type: "insertChart",
        kind,
        stacking,
        at: [(width - size[0]) / 2, (height - size[1]) / 2, ...size],
      },
    });
  };
  return (
    <>
      <Stacking value={stacking} onChange={setStacking} />
      {CHART_KINDS.map(([kind, name]) => (
        <button key={kind} type="button" className="kern-button" onClick={() => insert(kind)}>
          {name}
        </button>
      ))}
    </>
  );
}

/** A chart's data, and its kind, style and parts. */
function ChartEditor(props: RichProps & { shape: number }) {
  const { handle, slide, shape, edits, session } = props;
  const read = useRead(`${handle}/${slide}/${shape}`, edits, () =>
    slidesChartData(handle, slide, shape)
  );
  const change = (op: ChartOp) => session.send({ type: "chart", slide, shape, op });
  // What is being typed in one cell; every other cell shows what the chart holds.
  const [typed, setTyped] = useState<{ at: string; text: string } | null>(null);
  const [range, setRange] = useState("");
  const [title, setTitle] = useState("");
  const [across, setAcross] = useState("");
  const [up, setUp] = useState("");

  const cells = read.value?.cells ?? [];
  // One row and one column past the data, so more can be typed.
  const rows = cells.length + 1;
  const columns = Math.max(0, ...cells.map((row) => row.length)) + 1;
  const held = (row: number, column: number) => String(cells[row]?.[column] ?? "");

  const commit = (row: number, column: number) => {
    const at = reference(row, column);
    if (typed?.at !== at) return;
    const text = typed.text;
    if (text === held(row, column)) return setTyped(null);
    // The typed text stays until the chart is read again, then what it holds shows.
    setTyped(null);
    void change({ type: "setCells", cells: [{ reference: at, value: cellValue(text) }] });
  };

  const words = (label: string, value: string, set: (v: string) => void, op: () => ChartOp) => (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void change(op());
      }}
    >
      <label>
        {label}
        <input className="kern-modal-input" value={value} onChange={(e) => set(e.target.value)} />
      </label>
      <button type="submit" className="kern-button">
        Set
      </button>
    </form>
  );

  const act = (label: string, op: ChartOp) => (
    <button type="button" className="kern-button" onClick={() => void change(op)}>
      {label}
    </button>
  );

  const choose = (
    label: string,
    options: readonly (readonly [string, string])[],
    op: (value: string) => ChartOp
  ) => (
    <select
      aria-label={label}
      className="kern-modal-input"
      value=""
      onChange={(e) => void change(op(e.target.value))}
    >
      <option value="" disabled>
        {label}…
      </option>
      {options.map(([value, name]) => (
        <option key={value} value={value}>
          {name}
        </option>
      ))}
    </select>
  );

  return (
    <>
      {read.error && <p role="alert">{read.error}</p>}
      {read.value && (
        <div className="kern-slide-grid-data">
          <table aria-label="Chart data">
            <thead>
              <tr>
                <th />
                {Array.from({ length: columns }, (_, c) => (
                  <th key={c}>{columnName(c)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: rows }, (_, row) => (
                <tr key={row}>
                  <th>{row + 1}</th>
                  {Array.from({ length: columns }, (_, column) => {
                    const at = reference(row, column);
                    return (
                      <td key={column}>
                        <input
                          aria-label={`Cell ${at}`}
                          value={typed?.at === at ? typed.text : held(row, column)}
                          onChange={(e) => setTyped({ at, text: e.target.value })}
                          onBlur={() => commit(row, column)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") commit(row, column);
                            if (e.key === "Escape") setTyped(null);
                          }}
                          onPaste={(e) => {
                            const text = e.clipboardData.getData("text/plain");
                            if (!/[\t\n]/.test(text)) return;
                            e.preventDefault();
                            setTyped(null);
                            void change({ type: "setCells", cells: pasted(text, row, column) });
                          }}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {read.value &&
        words("Data range, such as A1:D5", range, setRange, () => ({
          type: "setRange",
          range: `${read.value!.sheet}!${range.trim().toUpperCase()}`,
        }))}
      {act("Switch rows and columns", { type: "switchRowsColumns" })}
      {choose("Chart type", CHART_KINDS, (kind) => ({ type: "setKind", kind }))}
      {choose(
        "Stacking",
        [
          ["column:none", "Columns side by side"],
          ["column:stacked", "Columns stacked"],
          ["column:percent", "Columns to 100%"],
          ["bar:stacked", "Bars stacked"],
          ["bar:percent", "Bars to 100%"],
          ["area:stacked", "Areas stacked"],
          ["area:percent", "Areas to 100%"],
          ["line:stacked", "Lines stacked"],
        ],
        (value) => {
          const [kind, stacking] = value.split(":") as [string, ChartStacking];
          return { type: "setKind", kind, stacking };
        }
      )}
      {choose("Style", STYLES, (style) => ({ type: "setStyle", style: Number(style) }))}
      {words("Title", title, setTitle, () => ({
        type: "setPart",
        part: { type: "title", text: title },
      }))}
      {choose(
        "Legend",
        [
          ["right", "Right"],
          ["left", "Left"],
          ["top", "Top"],
          ["bottom", "Bottom"],
          ["none", "No legend"],
        ],
        (at) => ({
          type: "setPart",
          part: { type: "legend", at: at === "none" ? null : (at as "right") },
        })
      )}
      {act("Show data labels", { type: "setPart", part: { type: "dataLabels", shown: true } })}
      {act("Hide data labels", { type: "setPart", part: { type: "dataLabels", shown: false } })}
      {act("Show gridlines", { type: "setPart", part: { type: "gridlines", shown: true } })}
      {act("Hide gridlines", { type: "setPart", part: { type: "gridlines", shown: false } })}
      {words("Category axis title", across, setAcross, () => ({
        type: "setPart",
        part: { type: "axisTitle", axis: "category", text: across },
      }))}
      {words("Value axis title", up, setUp, () => ({
        type: "setPart",
        part: { type: "axisTitle", axis: "value", text: up },
      }))}
    </>
  );
}
