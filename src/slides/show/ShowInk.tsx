// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { ShowStroke } from "../../ipc";

// The pen's marks and the laser dot, over a slide, in slide points.

const LASER_RADIUS_PT = 5;

export function ShowInk(props: {
  width: number;
  height: number;
  strokes: readonly ShowStroke[];
  laser: [number, number] | null;
}) {
  return (
    <svg
      className="kern-show-ink"
      data-testid="show-ink"
      viewBox={`0 0 ${props.width} ${props.height}`}
    >
      {props.strokes.map((stroke, i) => (
        <polyline
          key={i}
          points={stroke.points.map(([x, y]) => `${x},${y}`).join(" ")}
          fill="none"
          stroke={`#${stroke.colour}`}
          strokeWidth={stroke.width}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {props.laser && (
        <circle
          data-testid="show-laser"
          cx={props.laser[0]}
          cy={props.laser[1]}
          r={LASER_RADIUS_PT}
          fill="red"
          opacity={0.85}
        />
      )}
    </svg>
  );
}
