// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useRef, useState } from "react";
import type { StrokePoint } from "../../ipc";
import type { TextSession } from "../text-session";
import { ERASER_RADIUS_PT, MARKER_WIDTH_PT, useInk, type InkTool } from "./ink-tool";

interface Line {
  id: number;
  tool: InkTool;
  points: StrokePoint[];
}

// Takes the pointer over the slide while ink is on: a pen, a finger or the mouse draws.
export function InkOverlay(props: {
  session: TextSession;
  slide: number;
  /** The size of the slide in points. */
  width: number;
  height: number;
}) {
  const tool = useInk();
  // The line under the pointer, and those sent but not yet on the slide.
  const [lines, setLines] = useState<Line[]>([]);
  const current = useRef<(Line & { pointer: number; type: string }) | null>(null);
  const next = useRef(0);
  // Once a pen has drawn, a touch is the hand that holds it.
  const penned = useRef(false);

  const point = (e: React.PointerEvent<SVGSVGElement>, type: string): StrokePoint => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) * props.width) / box.width;
    const y = ((e.clientY - box.top) * props.height) / box.height;
    // Only a pen says how hard it is pressed.
    return type === "pen" ? [x, y, e.pressure] : [x, y];
  };

  const drop = (id: number) => setLines((all) => all.filter((l) => l.id !== id));

  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    e.stopPropagation();
    e.preventDefault();
    if (e.button !== 0) return;
    if (e.pointerType === "pen") {
      penned.current = true;
      if (current.current?.type === "touch") {
        drop(current.current.id);
        current.current = null;
      }
    } else if (e.pointerType === "touch" && penned.current) {
      return;
    }
    if (current.current) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    next.current += 1;
    const line = { id: next.current, tool, points: [point(e, e.pointerType)] };
    current.current = { ...line, pointer: e.pointerId, type: e.pointerType };
    setLines((all) => [...all, line]);
  };

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const line = current.current;
    if (!line || line.pointer !== e.pointerId) return;
    line.points = [...line.points, point(e, line.type)];
    setLines((all) => all.map((l) => (l.id === line.id ? { ...l, points: line.points } : l)));
  };

  const onUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const line = current.current;
    if (!line || line.pointer !== e.pointerId) return;
    current.current = null;
    const { mode, pen, marker, width, whole } = line.tool;
    const op =
      mode === "eraser"
        ? {
            type: "eraseStroke" as const,
            path: line.points,
            radius: ERASER_RADIUS_PT,
            whole,
          }
        : {
            type: "addStroke" as const,
            points: line.points,
            colour: mode === "pen" ? pen : marker,
            width: mode === "pen" ? width : MARKER_WIDTH_PT,
            highlighter: mode === "highlighter",
          };
    void props.session
      .send({ type: "object", slide: props.slide, op })
      .finally(() => drop(line.id));
  };

  return (
    <svg
      className="kern-slide-ink"
      data-testid="slide-ink"
      data-mode={tool.mode}
      viewBox={`0 0 ${props.width} ${props.height}`}
      preserveAspectRatio="none"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={(e) => {
        if (current.current?.pointer !== e.pointerId) return;
        drop(current.current.id);
        current.current = null;
      }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {lines
        .filter((line) => line.tool.mode !== "eraser")
        .map((line) => (
          <polyline
            key={line.id}
            points={line.points.map(([x, y]) => `${x},${y}`).join(" ")}
            fill="none"
            stroke={`#${line.tool.mode === "pen" ? line.tool.pen : line.tool.marker}`}
            strokeWidth={line.tool.mode === "pen" ? line.tool.width : MARKER_WIDTH_PT}
            strokeOpacity={line.tool.mode === "highlighter" ? 0.5 : 1}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}
    </svg>
  );
}
