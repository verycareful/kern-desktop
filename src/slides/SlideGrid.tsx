// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { GRID_LINE_PT } from "./object-model";

const steps = (length: number) =>
  Array.from({ length: Math.floor(length / GRID_LINE_PT) }, (_, i) => (i + 1) * GRID_LINE_PT);

/** The grid over a slide of this size in points; it takes no pointer. */
export function SlideGrid({ width, height }: { width: number; height: number }) {
  return (
    <svg
      className="kern-slide-overlay"
      data-testid="slide-grid"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-hidden
    >
      {steps(width).map((x) => (
        <line key={`x${x}`} className="kern-slide-grid" x1={x} y1={0} x2={x} y2={height} />
      ))}
      {steps(height).map((y) => (
        <line key={`y${y}`} className="kern-slide-grid" x1={0} y1={y} x2={width} y2={y} />
      ))}
    </svg>
  );
}
