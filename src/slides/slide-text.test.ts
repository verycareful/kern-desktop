// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { beforeEach, expect, test, vi } from "vitest";
import type { LayerKind, SlideLayer, SlideObject } from "../ipc";

const ipc = vi.hoisted(() => ({
  slidesParagraphs: vi.fn(),
  slidesObjects: vi.fn(),
  slidesObjectDetails: vi.fn(),
  slidesDiagram: vi.fn(),
  slidesChartData: vi.fn(),
}));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));

import { readLayer } from "./slide-text";

/** A layer of the slide's own holding shape `shape`. */
const layer = (shape: number, kind: LayerKind): SlideLayer => ({
  id: 3 * 2 ** 32 + shape,
  revision: 1,
  rect: [0, 0, 10, 10],
  bounds: [0, 0, 10, 10],
  rotation: 0,
  flip: [false, false],
  kind,
  name: "Thing",
  alt: "",
});

const object = (shape: number, kind: string, over: Partial<SlideObject> = {}): SlideObject => ({
  shape,
  kind,
  name: `Object ${shape}`,
  hidden: false,
  group: null,
  ...over,
});

const noText = () => Promise.reject({ kind: "NoText", message: "no text" });

beforeEach(() => vi.resetAllMocks());

test("a shape's paragraphs are read, its equations in place of their marks", async () => {
  ipc.slidesParagraphs.mockResolvedValue({
    paragraphs: ["Area \ufffc", "Two\u000blines", ""],
    equations: [{ paragraph: 0, offset: 5, linear: "a=b^2", display: false }],
  });
  await expect(readLayer(7, 256, layer(4, "shape"))).resolves.toEqual([
    { type: "text", paragraphs: ["Area a=b^2", "Two lines", ""] },
  ]);
  expect(ipc.slidesParagraphs).toHaveBeenCalledWith(7, { slide: 256, shape: 4, cell: null });
});

test("a shape with no words reads nothing", async () => {
  ipc.slidesParagraphs.mockResolvedValue({ paragraphs: [""], equations: [] });
  await expect(readLayer(7, 256, layer(4, "shape"))).resolves.toEqual([]);
});

test("a table is read row by row", async () => {
  const cells = [
    ["Name", "Age"],
    ["Ada", "36"],
  ];
  ipc.slidesParagraphs.mockImplementation((_h, target: { cell: [number, number] }) => {
    const text = cells[target.cell[0]]?.[target.cell[1]];
    return text === undefined ? noText() : Promise.resolve({ paragraphs: [text], equations: [] });
  });
  await expect(readLayer(7, 256, layer(5, "table"))).resolves.toEqual([
    { type: "table", rows: cells },
  ]);
});

test("a group is read object by object, in order, a picture by its alt text", async () => {
  ipc.slidesObjects.mockResolvedValue({
    objects: [
      object(9, "group"),
      object(10, "shape", { group: 9 }),
      object(11, "group", { group: 9 }),
      object(12, "picture", { group: 11 }),
      object(13, "shape", { group: 9, hidden: true }),
      object(14, "shape"),
    ],
  });
  ipc.slidesParagraphs.mockResolvedValue({ paragraphs: ["Inside"], equations: [] });
  ipc.slidesObjectDetails.mockResolvedValue({ description: "A cat" });
  await expect(readLayer(7, 256, layer(9, "group"))).resolves.toEqual([
    { type: "text", paragraphs: ["Inside"] },
    { type: "text", paragraphs: ["A cat"] },
  ]);
  expect(ipc.slidesParagraphs).toHaveBeenCalledTimes(1);
});

test("SmartArt is read as its list of items", async () => {
  const items = [{ id: "1", text: "Plan", assistant: false, children: [] }];
  ipc.slidesDiagram.mockResolvedValue({ items });
  await expect(readLayer(7, 256, layer(6, "diagram"))).resolves.toEqual([{ type: "list", items }]);
});

test("a picture and a layer of the layout are not asked for text", async () => {
  await expect(readLayer(7, 256, layer(4, "picture"))).resolves.toEqual([]);
  await expect(readLayer(7, 256, { ...layer(4, "shape"), id: 2 ** 32 + 4 })).resolves.toEqual([]);
  expect(ipc.slidesParagraphs).not.toHaveBeenCalled();
});

test("text that cannot be read is said so", async () => {
  ipc.slidesParagraphs.mockRejectedValue({ kind: "BadRequest", message: "broken" });
  const [spoken] = await readLayer(7, 256, layer(4, "shape"));
  expect(spoken).toMatchObject({ type: "failed" });
});

test("a chart is read as its table of data", async () => {
  ipc.slidesChartData.mockResolvedValue({
    sheet: "Sheet1",
    cells: [
      [null, "Sales"],
      ["May", 12.5],
    ],
  });
  await expect(readLayer(7, 256, layer(4, "chart"))).resolves.toEqual([
    {
      type: "table",
      rows: [
        ["", "Sales"],
        ["May", "12.5"],
      ],
    },
  ]);
  expect(ipc.slidesChartData).toHaveBeenCalledWith(7, 256, 4);
});
