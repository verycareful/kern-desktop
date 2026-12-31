// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { SlideLayer } from "../ipc";
import {
  HANDLE_PT,
  handlePoint,
  HANDLES,
  heldIds,
  moveOf,
  rotateHandle,
  SPIN_HANDLE_PT,
} from "./object-model";
import { layerTransform } from "./text-model";
import type { TextView } from "./text-session";

// The object picked, the selection and the caret, drawn over the slide in slide points and turned
// with their layer.
export function TextOverlay(props: {
  view: TextView;
  layers: readonly SlideLayer[];
  /** The size of the slide in points. */
  width: number;
  height: number;
}) {
  const { view, width, height } = props;
  const selection = view.selection;
  if (selection.kind === "none") return null;
  const layer = props.layers.find((l) => l.id === selection.layer);
  if (!layer) return null;
  const [x, y, w, h] = layer.rect;
  const caret = selection.kind === "text" && view.quads.length === 0 ? view.caret : null;
  const held = heldIds(selection);
  const single = held.length === 1;
  const others = props.layers.filter((l) => l.id !== layer.id && held.includes(l.id));
  const moved = moveOf(view, props.layers);
  return (
    <svg
      className="kern-slide-overlay"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-hidden
    >
      {others.map((other) => (
        <g key={other.id} transform={layerTransform(other)}>
          <rect
            className={moved ? "kern-slide-ghost" : "kern-slide-picked"}
            data-testid="slide-also-picked"
            data-mode="object"
            x={other.rect[0] + (moved ? moved[0] : 0)}
            y={other.rect[1] + (moved ? moved[1] : 0)}
            width={other.rect[2]}
            height={other.rect[3]}
          />
        </g>
      ))}
      {view.lines.map((line) => (
        <line
          key={`${line.vertical}${line.at}`}
          className="kern-slide-guide"
          data-testid="slide-guide"
          x1={line.vertical ? line.at : 0}
          y1={line.vertical ? 0 : line.at}
          x2={line.vertical ? line.at : width}
          y2={line.vertical ? height : line.at}
        />
      ))}
      <g transform={layerTransform(layer)}>
        <rect
          className="kern-slide-picked"
          data-testid="slide-picked"
          data-mode={selection.kind}
          x={x}
          y={y}
          width={w}
          height={h}
        />
        {view.ghost && (
          <rect
            className="kern-slide-ghost"
            data-testid="slide-ghost"
            x={view.ghost[0]}
            y={view.ghost[1]}
            width={view.ghost[2]}
            height={view.ghost[3]}
          />
        )}
        {selection.kind === "object" &&
          single &&
          !view.ghost &&
          !view.ends &&
          HANDLES.map((handle) => {
            const [hx, hy] = handlePoint(layer.rect, handle);
            return (
              <rect
                key={handle.join()}
                className="kern-slide-handle"
                data-testid="slide-handle"
                x={hx - HANDLE_PT / 2}
                y={hy - HANDLE_PT / 2}
                width={HANDLE_PT}
                height={HANDLE_PT}
              />
            );
          })}
        {selection.kind === "object" && single && !view.ghost && layer.kind === "model" && (
          <g className="kern-slide-spin" data-testid="slide-model-handle">
            <circle cx={x + w / 2} cy={y + h / 2} r={SPIN_HANDLE_PT / 2} />
            {/* Two arrows about the middle: the model turns both ways. */}
            <ellipse
              cx={x + w / 2}
              cy={y + h / 2}
              rx={SPIN_HANDLE_PT / 3}
              ry={SPIN_HANDLE_PT / 8}
            />
            <ellipse
              cx={x + w / 2}
              cy={y + h / 2}
              rx={SPIN_HANDLE_PT / 8}
              ry={SPIN_HANDLE_PT / 3}
            />
          </g>
        )}
        {selection.kind === "object" && single && !view.ghost && (
          <circle
            className="kern-slide-handle"
            data-testid="slide-turn-handle"
            cx={rotateHandle(layer.rect)[0]}
            cy={rotateHandle(layer.rect)[1]}
            r={HANDLE_PT / 2}
          />
        )}
        {selection.kind === "object" &&
          single &&
          !view.ghost &&
          view.turn === null &&
          view.adjusters.map(({ at }, i) => {
            const moving = view.adjusting?.handle === i;
            const [ax, ay] = moving ? view.adjusting!.at : at;
            const [cx, cy] = [x + ax, y + ay];
            const r = HANDLE_PT / 2;
            return (
              <polygon
                key={i}
                className="kern-slide-adjust"
                data-testid="slide-adjust-handle"
                data-moving={moving}
                points={`${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`}
              />
            );
          })}
        {view.quads.map((quad, i) => (
          <polygon
            key={i}
            className="kern-slide-selection"
            data-testid="slide-selection"
            points={quad.map(([px, py]) => `${px},${py}`).join(" ")}
          />
        ))}
        {caret && (
          <line
            // A new element where the caret moved starts its blink over, shown.
            key={`${caret.top.join()}/${caret.bottom.join()}`}
            className="kern-slide-caret"
            data-testid="slide-caret"
            x1={caret.top[0]}
            y1={caret.top[1]}
            x2={caret.bottom[0]}
            y2={caret.bottom[1]}
          />
        )}
      </g>
      {/* A connector's ends are places on the slide, not in the frame of its box. */}
      {selection.kind === "object" && single && !view.ghost && view.ends && (
        <ConnectorEnds ends={view.ends} ending={view.ending} />
      )}
    </svg>
  );
}

/** A connector's two ends and, while one is dragged, where it would go and what takes it. */
function ConnectorEnds(props: { ends: NonNullable<TextView["ends"]>; ending: TextView["ending"] }) {
  const { ends, ending } = props;
  const shown = ends.map((at, end) => (ending?.end === end ? ending.at : at));
  return (
    <g>
      {ending && (
        <line
          className="kern-slide-ghost"
          data-testid="slide-connector-ghost"
          x1={shown[0]![0]}
          y1={shown[0]![1]}
          x2={shown[1]![0]}
          y2={shown[1]![1]}
        />
      )}
      {ending?.sites.map((site) => (
        <circle
          key={site.site}
          className="kern-slide-site"
          data-testid="slide-connection-site"
          data-joined={ending.joined?.site === site.site}
          cx={site.at[0]}
          cy={site.at[1]}
          r={HANDLE_PT / 2}
        />
      ))}
      {shown.map(([x, y], end) => (
        <circle
          key={end}
          className="kern-slide-handle"
          data-testid="slide-connector-end"
          cx={x}
          cy={y}
          r={HANDLE_PT / 2}
        />
      ))}
    </g>
  );
}
