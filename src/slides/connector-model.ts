// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

// A connector's two ends, and the places on other objects it can be joined to; all on the slide
// as seen, in points.
import type { ConnectorEnd, Point, SlideLayer } from "../ipc";
import { HANDLE_PT } from "./object-model";
import { fromLayer, inBox, isOwnLayer, shapeOf, toLayer } from "./text-model";

/** How near a site, or the box of its object, an end being dragged is taken by it. */
export const SITE_SNAP_PT = 8;

/** A place on an object where a connector can join it. */
export interface Site {
  shape: number;
  site: number;
  at: Point;
}

/** An end of a connector under the pointer: 0 is where it starts, 1 where it finishes. */
export interface Ending {
  end: 0 | 1;
  at: Point;
  /** The sites of the object the end is over. */
  sites: readonly Site[];
  joined: Site | null;
}

/** The sites of an object, from its `connections` in its own box before turning. */
export function sitesOf(layer: SlideLayer, connections: readonly Point[]): Site[] {
  const [left, top] = layer.rect;
  const shape = shapeOf(layer.id);
  return connections.map(([x, y], site) => ({
    shape,
    site,
    at: fromLayer(layer, [left + x, top + y]),
  }));
}

const apart = ([ax, ay]: Point, [bx, by]: Point) => Math.hypot(ax - bx, ay - by);

/** The site near enough to take an end at `at`, the nearest one; null when none is. */
export function nearestSite(sites: readonly Site[], at: Point): Site | null {
  const near = sites.filter((s) => apart(s.at, at) <= SITE_SNAP_PT);
  return near.sort((one, other) => apart(one.at, at) - apart(other.at, at))[0] ?? null;
}

/** The front most object an end of the connector `own` is over, which it could be joined to. */
export function joinable(layers: readonly SlideLayer[], at: Point, own: number): SlideLayer | null {
  const over = layers.filter(
    (l) =>
      l.id !== own &&
      isOwnLayer(l.id) &&
      l.kind !== "connector" &&
      l.kind !== "group" &&
      inBox(l, toLayer(l, at), SITE_SNAP_PT)
  );
  return over[over.length - 1] ?? null;
}

/** The end of a connector a press at `at` takes; null for neither. */
export function endAt(ends: readonly [Point, Point], at: Point): 0 | 1 | null {
  // The finish is drawn over the start, so it is taken first.
  for (const end of [1, 0] as const) {
    if (apart(ends[end], at) <= HANDLE_PT) return end;
  }
  return null;
}

/** What letting go of an end asks of the engine: the end that moved, joined or left loose. */
export function endChange({ end, at, joined }: Ending): { from?: ConnectorEnd; to?: ConnectorEnd } {
  const to: ConnectorEnd = joined ? { site: { shape: joined.shape, site: joined.site } } : { at };
  return end === 0 ? { from: to } : { to };
}
