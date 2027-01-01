// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

/** The slide sizes offered, in points: PowerPoint's widescreen and standard. */
export const SLIDE_SIZES = [
  { id: "wide", label: "Widescreen (16:9)", width: 960, height: 540 },
  { id: "standard", label: "Standard (4:3)", width: 720, height: 540 },
] as const;

/** The least and greatest side of a slide: 1 and 56 inches (ECMA-376 Part 1, `ST_SlideSizeCoordinate`). */
export const SLIDE_SIDE_LEAST_PT = 72;
export const SLIDE_SIDE_MOST_PT = 4032;
