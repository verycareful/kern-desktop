// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import type { ObjectDetails, SlideLayer, SlideObject } from "../../ipc";
import { holding } from "../object-model";
import type { TextSession, TextView } from "../text-session";
import { ObjectPanel } from "./ObjectPanel";
import { PictureSection } from "./ObjectSections";

const ipc = vi.hoisted(() => ({
  slidesObjects: vi.fn(),
  slidesObjectDetails: vi.fn(),
  slidesEmbeddedFile: vi.fn(),
  slidesSaveEmbedded: vi.fn(),
  pickSaveFile: vi.fn(),
}));

vi.mock("../../ipc", async (orig) => ({
  ...(await orig<typeof import("../../ipc")>()),
  ...ipc,
}));

const BOX = 3 * 2 ** 32 + 2;

const layer: SlideLayer = {
  id: BOX,
  revision: 1,
  rect: [0, 0, 100, 50],
  bounds: [0, 0, 100, 50],
  rotation: 0,
  flip: [false, false],
  kind: "shape",
  name: "Box",
  alt: "",
};

const object = (over: Partial<SlideObject>): SlideObject => ({
  shape: 2,
  kind: "shape",
  name: "Box",
  hidden: false,
  group: null,
  ...over,
});

const details: ObjectDetails = {
  shape: 2,
  handles: [],
  points: [],
  connections: [],
  title: "A box",
  description: "Red, with a label",
  fill: {
    own: true,
    paint: { kind: "solid", colour: { rgb: 0x00ff00, theme: null, transparency: 0.25 } },
  },
  line: null,
  effects: null,
  threeD: null,
  textBox: {
    insets: [7.2, 3.6, 7.2, 3.6],
    anchor: "top",
    wrap: true,
    direction: "horizontal",
    columns: 1,
    columnSpacing: 0,
    fit: "none",
    warp: null,
  },
  adjustments: [{ name: "adj", value: 16667 }],
  connector: null,
  table: null,
};

const session = {
  handle: 7,
  cellsInHand: () => null,
  changeObjects: vi.fn(),
  pictureFill: vi.fn(),
  changeTable: vi.fn(),
  pickLayer: vi.fn(),
};

const panel = (picked: SlideLayer = layer) =>
  render(
    <ObjectPanel
      session={session as unknown as TextSession}
      view={{ selection: holding([BOX]) } as unknown as TextView}
      slide={256}
      layers={[picked]}
      onClose={() => undefined}
    />
  );

const section = (title: string) => within(screen.getByRole("form", { name: title }));

beforeEach(() => {
  vi.clearAllMocks();
  ipc.slidesObjects.mockResolvedValue({
    objects: [
      object({}),
      object({ shape: 3, name: "Group", kind: "group" }),
      object({ shape: 4, name: "Inside", group: 3 }),
      object({ shape: 5, name: "Away", hidden: true }),
    ],
  });
  ipc.slidesObjectDetails.mockResolvedValue(details);
});

test("hidden_and_grouped_objects_are_listed_front_most_first", async () => {
  panel();
  const list = await screen.findByRole("list", { name: /Objects of this slide/ });
  await waitFor(() => expect(within(list).getAllByRole("listitem")).toHaveLength(4));
  expect(
    within(list)
      .getAllByRole("listitem")
      .map((li) => li.textContent)
  ).toEqual(["AwayShow", "GroupHide", "InsideHide", "BoxHide"]);
  expect(within(list).getByRole("button", { name: "Inside" })).toBeDisabled();
  expect(ipc.slidesObjects).toHaveBeenCalledWith(7, 256);
});

test("an_object_is_hidden_and_shown_from_the_list", async () => {
  panel();
  fireEvent.click(await screen.findByRole("button", { name: "Show Away" }));
  expect(session.changeObjects).toHaveBeenCalledWith([
    { type: "setHidden", shapes: [5], hidden: false },
  ]);
  fireEvent.click(screen.getByRole("button", { name: "Hide Box" }));
  expect(session.changeObjects).toHaveBeenLastCalledWith([
    { type: "setHidden", shapes: [2], hidden: true },
  ]);
});

test("the_sections_start_from_what_the_object_shows", async () => {
  panel();
  expect(await screen.findByDisplayValue("A box")).toBeInTheDocument();
  expect(screen.getByDisplayValue("Red, with a label")).toBeInTheDocument();
  expect(screen.getByDisplayValue("#00ff00")).toBeInTheDocument();
  expect(screen.getByDisplayValue("16667")).toBeInTheDocument();
  expect(ipc.slidesObjectDetails).toHaveBeenCalledWith(7, 256, 2);
});

test("alt_text_writes_the_title_and_the_description_together", async () => {
  panel();
  fireEvent.change(await screen.findByDisplayValue("A box"), { target: { value: "A red box" } });
  fireEvent.click(section("Alt text").getByRole("button", { name: "Apply" }));
  expect(session.changeObjects).toHaveBeenCalledWith([
    { type: "setAlt", shape: 2, title: "A red box", description: "Red, with a label" },
  ]);
});

test("a_text_box_writes_only_what_was_changed", async () => {
  panel();
  await screen.findByDisplayValue("A box");
  const box = section("Text box");
  fireEvent.click(box.getByRole("button", { name: "Apply" }));
  expect(session.changeObjects).not.toHaveBeenCalled();
  fireEvent.change(box.getByLabelText("Text sits"), { target: { value: "bottom" } });
  fireEvent.change(box.getByLabelText("Left margin (pt)"), { target: { value: "10" } });
  fireEvent.click(box.getByRole("button", { name: "Apply" }));
  expect(session.changeObjects).toHaveBeenCalledWith([
    {
      type: "setTextBox",
      shapes: [2],
      change: { insets: [10, 3.6, 7.2, 3.6], anchor: "bottom" },
    },
  ]);
});

test("a_text_box_is_given_a_wordart_shape", async () => {
  panel();
  await screen.findByDisplayValue("A box");
  const box = section("Text box");
  fireEvent.change(box.getByLabelText("Text shape (WordArt)"), {
    target: { value: "textArchUp" },
  });
  fireEvent.click(box.getByRole("button", { name: "Apply" }));
  expect(session.changeObjects).toHaveBeenCalledWith([
    { type: "setTextBox", shapes: [2], change: { warp: "textArchUp" } },
  ]);
});

test("an_adjustment_is_set_by_its_name", async () => {
  panel();
  fireEvent.change(await screen.findByDisplayValue("16667"), { target: { value: "25000" } });
  fireEvent.click(section("Shape adjustments").getByRole("button", { name: "Apply" }));
  expect(session.changeObjects).toHaveBeenCalledWith([
    { type: "setAdjust", shape: 2, guide: "adj", value: 25000 },
  ]);
});

test("the_3d_format_writes_to_the_picked_shapes", async () => {
  panel();
  await screen.findByDisplayValue("A box");
  const format = section("3-D format");
  fireEvent.change(format.getByLabelText("Depth (pt)"), { target: { value: "12" } });
  fireEvent.click(format.getByRole("button", { name: "Apply" }));
  expect(session.changeObjects).toHaveBeenCalledWith([
    { type: "setThreeD", shapes: [2], change: { type: "set", depth: 12 } },
  ]);
});

test("a_picture_is_compressed_at_the_resolution_chosen", () => {
  const onChange = vi.fn();
  render(<PictureSection layer={{ id: 2 } as SlideLayer} onChange={onChange} />);
  const box = section("Resolution");
  fireEvent.change(box.getByLabelText("Keep at most"), { target: { value: "150" } });
  fireEvent.click(box.getByRole("button", { name: "Apply" }));
  expect(onChange).toHaveBeenCalledWith([{ type: "compressPictures", shapes: [2], dpi: 150 }]);
});

test("an_object_takes_a_blur_and_a_picture_fill", async () => {
  panel();
  await screen.findByDisplayValue("A box");
  const effects = section("Effects");
  fireEvent.change(effects.getByLabelText("Blur (pt)"), { target: { value: "4" } });
  fireEvent.click(effects.getByRole("button", { name: "Apply" }));
  expect(session.changeObjects).toHaveBeenCalledWith([
    expect.objectContaining({
      type: "setEffects",
      effects: expect.objectContaining({ blur: 4 }),
    }),
  ]);
  const fill = section("Fill");
  fireEvent.click(fill.getByLabelText("Tile the picture"));
  fireEvent.click(fill.getByRole("button", { name: "Picture…" }));
  expect(session.pictureFill).toHaveBeenCalledWith([2], true);
});

test("the_cells_in_hand_take_text_settings_and_sizes", async () => {
  const cells = { row: 0, column: 1, rows: 1, columns: 2 };
  ipc.slidesObjectDetails.mockResolvedValue({
    ...details,
    textBox: null,
    fill: null,
    table: {
      rows: 2,
      columns: 3,
      merged: [],
      columnWidths: [50, 60, 70],
      rowHeights: [20, 20],
    },
  });
  render(
    <ObjectPanel
      session={{ ...session, cellsInHand: () => cells } as unknown as TextSession}
      view={
        {
          selection: { kind: "text", target: { slide: 256, shape: 2, cell: [0, 1] } },
        } as unknown as TextView
      }
      slide={256}
      layers={[layer]}
      onClose={() => undefined}
    />
  );
  expect(await screen.findByDisplayValue("60")).toBeTruthy();
  const cell = section("Cells");
  fireEvent.change(cell.getByLabelText("Text sits"), { target: { value: "bottom" } });
  fireEvent.change(cell.getByLabelText("Column width (pt)"), { target: { value: "90" } });
  fireEvent.click(cell.getByRole("button", { name: "Apply" }));
  const table = (op: object) => ({ type: "table", shape: 2, op });
  expect(session.changeObjects).toHaveBeenCalledWith([
    table({ type: "setCellText", cells, anchor: "bottom" }),
    table({ type: "resizeColumn", column: 1, width: 90 }),
    table({ type: "resizeColumn", column: 2, width: 90 }),
  ]);
  expect(screen.queryByRole("form", { name: "Alt text" })).toBeNull();
  const style = section("Table style");
  fireEvent.change(style.getByLabelText("Style"), { target: { value: "none" } });
  fireEvent.click(style.getByLabelText("Total row"));
  fireEvent.click(style.getByRole("button", { name: "Apply" }));
  expect(session.changeObjects).toHaveBeenLastCalledWith([
    table({
      type: "setStyle",
      id: null,
      options: {
        firstRow: true,
        lastRow: true,
        firstColumn: false,
        lastColumn: false,
        bandedRows: true,
        bandedColumns: false,
      },
    }),
  ]);
});

test("the_file_an_object_embeds_is_named_and_a_copy_saved", async () => {
  const target = { k: "Utf8", v: "/home/a/Book1.xlsx" };
  ipc.slidesEmbeddedFile.mockResolvedValue({
    name: "Book1.xlsx",
    program: "Excel.Sheet.12",
    size: 2048,
  });
  ipc.pickSaveFile.mockResolvedValue(target);
  ipc.slidesSaveEmbedded.mockResolvedValue({});
  panel({ ...layer, kind: "object" });
  fireEvent.click(await screen.findByRole("button", { name: "Save a copy…" }));
  await waitFor(() =>
    expect(ipc.slidesSaveEmbedded).toHaveBeenCalledWith({
      handle: 7,
      slide: 256,
      shape: 2,
      path: target,
      replace: false,
    })
  );
  expect(ipc.pickSaveFile).toHaveBeenCalledWith(expect.any(String), "Book1.xlsx");
  expect(screen.getByText(/Excel\.Sheet\.12/)).toBeTruthy();
});

test("a_control_is_offered_no_fill_line_or_effects", async () => {
  panel({ ...layer, kind: "control" });
  await screen.findByDisplayValue("A box");
  for (const title of ["Fill", "Line", "Effects"]) {
    expect(screen.queryByRole("form", { name: title })).toBeNull();
  }
});
