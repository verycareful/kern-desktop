// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

/** The kinds of chart the engine makes, with their names. */
export const CHART_KINDS: readonly (readonly [kind: string, name: string])[] = [
  ["column", "Column"],
  ["bar", "Bar"],
  ["line", "Line"],
  ["area", "Area"],
  ["pie", "Pie"],
  ["doughnut", "Doughnut"],
  ["scatter", "Scatter"],
  ["radar", "Radar"],
  ["bubble", "Bubble"],
  ["stock", "Stock"],
  ["surface", "Surface"],
  ["waterfall", "Waterfall"],
  ["treemap", "Treemap"],
  ["sunburst", "Sunburst"],
  ["histogram", "Histogram"],
  ["pareto", "Pareto"],
  ["boxWhisker", "Box and whisker"],
  ["funnel", "Funnel"],
];

/** The chart styles a file can name (ECMA-376 numbers them 1 to 48). */
export const STYLES = Array.from(
  { length: 48 },
  (_, n) => [String(n + 1), `Style ${n + 1}`] as const
);
