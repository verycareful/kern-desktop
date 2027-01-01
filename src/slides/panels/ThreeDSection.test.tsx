// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { ThreeDShown } from "../../ipc";
import { ThreeDSection } from "./ThreeDSection";

afterEach(cleanup);

const SHOWN: ThreeDShown = {
  own: true,
  bevel: { preset: "circle", width: 8, height: 4 },
  depth: 12,
  depthColour: { rgb: 0x336699, theme: null, transparency: 0 },
  material: "metal",
  camera: {
    preset: "isometricTopUp",
    rotation: [10, 20, 30],
    fieldOfView: null,
    effectiveRotation: [10, 20, 30],
    effectiveFieldOfView: null,
  },
  light: "balanced",
};

const open = (now?: ThreeDShown | null) => {
  const onChange = vi.fn();
  render(<ThreeDSection now={now} onChange={onChange} />);
  return onChange;
};
const set = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

test("it starts from what the shape shows, and an untouched one changes nothing", () => {
  const onChange = open(SHOWN);
  expect(screen.getByLabelText("Bevel")).toHaveValue("circle");
  expect(screen.getByLabelText("Bevel width (pt)")).toHaveValue(8);
  expect(screen.getByLabelText("Depth (pt)")).toHaveValue(12);
  expect(screen.getByLabelText("Depth colour")).toHaveValue("#336699");
  expect(screen.getByLabelText("Material")).toHaveValue("metal");
  expect(screen.getByLabelText("Lighting")).toHaveValue("balanced");
  expect(screen.getByLabelText("View")).toHaveValue("isometricTopUp");
  expect(screen.getByLabelText("Y rotation")).toHaveValue(20);
  press("Apply");
  expect(onChange).not.toHaveBeenCalled();
});

test("only what was changed is written", () => {
  const onChange = open(SHOWN);
  set("Depth (pt)", "0");
  set("Bevel height (pt)", "5");
  press("Apply");
  expect(onChange).toHaveBeenLastCalledWith({
    type: "set",
    depth: 0,
    bevel: { type: "preset", preset: "circle", width: 8, height: 5 },
  });
});

test("a changed view takes its own turn, and a typed turn goes with its view", () => {
  const onChange = open(SHOWN);
  set("View", "perspectiveFront");
  expect(screen.getByLabelText("Y rotation")).toHaveValue(null);
  press("Apply");
  expect(onChange).toHaveBeenLastCalledWith({
    type: "set",
    camera: { preset: "perspectiveFront" },
  });
  set("X rotation", "15");
  set("Field of view", "45");
  press("Apply");
  expect(onChange).toHaveBeenLastCalledWith({
    type: "set",
    camera: { preset: "perspectiveFront", rotation: [15, 0, 0], fieldOfView: 45 },
  });
});

test("where nothing is shown, only what is chosen is written", () => {
  const onChange = open(null);
  expect(screen.getByLabelText("Bevel")).toHaveValue("");
  // A turn belongs to a view.
  expect(screen.getByLabelText("X rotation")).toBeDisabled();
  set("Bevel", "softRound");
  set("Depth colour from", "colour");
  set("Depth colour", "#ff0000");
  set("Material", "plastic");
  set("Lighting", "harsh");
  press("Apply");
  expect(onChange).toHaveBeenLastCalledWith({
    type: "set",
    bevel: { type: "preset", preset: "softRound", width: 6, height: 6 },
    depthColour: { type: "colour", colour: { rgb: "FF0000" } },
    material: "plastic",
    light: "harsh",
  });
});

test("a bevel and the depth colour are taken away, and all of 3-D at once", () => {
  const onChange = open(SHOWN);
  set("Bevel", "none");
  set("Depth colour from", "automatic");
  press("Apply");
  expect(onChange).toHaveBeenLastCalledWith({
    type: "set",
    bevel: { type: "none" },
    depthColour: { type: "automatic" },
  });
  press("No 3-D");
  expect(onChange).toHaveBeenLastCalledWith({ type: "clear" });
});

test("a preset's own turn and field of view fill the fields, and are written only once changed", () => {
  const onChange = open({
    ...SHOWN,
    camera: {
      preset: "perspectiveRelaxed",
      rotation: null,
      fieldOfView: null,
      effectiveRotation: [309.6, 0, 0],
      effectiveFieldOfView: 45,
    },
  });
  expect(screen.getByLabelText("X rotation")).toHaveValue(309.6);
  expect(screen.getByLabelText("Field of view")).toHaveValue(45);
  press("Apply");
  expect(onChange).not.toHaveBeenCalled();
  set("Y rotation", "10");
  press("Apply");
  expect(onChange).toHaveBeenLastCalledWith({
    type: "set",
    camera: { preset: "perspectiveRelaxed", rotation: [309.6, 10, 0], fieldOfView: 45 },
  });
});
