// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { expect, test } from "vitest";
import { SHAPE_GROUPS } from "./shape-gallery";

/** The presets of ECMA-376 (ST_ShapeType) that are shapes: all but the lines and connectors. */
const PRESET_SHAPES = 176;

test("the_gallery_offers_every_preset_shape_once", () => {
  const presets = SHAPE_GROUPS.flatMap((g) => g.shapes.map(([preset]) => preset));
  expect(new Set(presets).size).toBe(presets.length);
  expect(presets).toHaveLength(PRESET_SHAPES);
  expect(presets.filter((p) => /^line|Connector\d$/.test(p))).toEqual([]);
  const labels = SHAPE_GROUPS.flatMap((g) => g.shapes.map(([, label]) => label));
  expect(new Set(labels).size).toBe(labels.length);
});
