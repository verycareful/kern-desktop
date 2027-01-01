// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import type { SlideLayer } from "../../ipc";
import type { TextSession, TextView } from "../text-session";

const ipc = vi.hoisted(() => ({ slidesDiagram: vi.fn(), slidesDiagramGallery: vi.fn() }));
vi.mock("../../ipc", async (orig) => ({
  ...(await orig<typeof import("../../ipc")>()),
  ...ipc,
}));

import { DiagramPanel } from "./DiagramPanel";

const send = vi.fn();
const insert = vi.fn();
const session = { send, addObject: insert, slideSize: () => ({ width: 960, height: 540 }) };
const layers = [{ id: 4, kind: "diagram" }] as SlideLayer[];
const view = { selection: { kind: "object", layer: 4, also: [] } } as unknown as TextView;
const item = (id: string, text: string, children: object[] = []) => ({
  id,
  text,
  assistant: false,
  children,
});
const diagram = (...items: object[]) => ({
  layout: "list",
  colours: "c1",
  style: "s1",
  reversed: false,
  items,
});
const panel = (edits: number) => (
  <DiagramPanel
    session={session as unknown as TextSession}
    view={view}
    layers={layers}
    handle={7}
    slide={256}
    edits={edits}
    readOnly={false}
    onClose={() => {}}
  />
);
const texts = () => screen.getAllByRole("textbox").map((box) => (box as HTMLTextAreaElement).value);

beforeEach(() => {
  vi.clearAllMocks();
  ipc.slidesDiagramGallery.mockResolvedValue({ layouts: [], colours: [], styles: [] });
  ipc.slidesDiagram.mockResolvedValue(diagram(item("a", "One", [item("b", "Under")])));
});

test("the text pane and the drawing agree", async () => {
  send.mockResolvedValue({});
  const shown = render(panel(0));
  await waitFor(() => expect(texts()).toEqual(["One", "Under"]));

  const first = screen.getAllByRole("textbox")[0]!;
  fireEvent.change(first, { target: { value: "First" } });
  fireEvent.blur(first);
  expect(send).toHaveBeenCalledWith({
    type: "diagram",
    slide: 256,
    shape: 4,
    op: { type: "setText", point: "a", text: "First" },
  });
  // The pane shows what the drawing holds after the edit, not what was typed.
  ipc.slidesDiagram.mockResolvedValue(diagram(item("a", "FIRST"), item("b", "Under")));
  shown.rerender(panel(1));
  await waitFor(() => expect(texts()).toEqual(["FIRST", "Under"]));
});

test("a change the drawing refuses leaves the pane as the drawing is", async () => {
  send.mockResolvedValue(null);
  render(panel(0));
  await waitFor(() => expect(texts()).toHaveLength(2));
  const first = screen.getAllByRole("textbox")[0]!;
  fireEvent.change(first, { target: { value: "Refused" } });
  fireEvent.blur(first);
  await waitFor(() => expect(texts()[0]).toBe("One"));
});

test("Enter adds an item after, and Tab puts it one level down", async () => {
  send.mockResolvedValue({});
  render(panel(0));
  await waitFor(() => expect(texts()).toHaveLength(2));
  const second = screen.getAllByRole("textbox")[1]!;
  fireEvent.keyDown(second, { key: "Enter" });
  fireEvent.keyDown(second, { key: "Tab" });
  expect(send.mock.calls.map((c) => c[0].op)).toEqual([
    { type: "addPoint", near: "b", place: "after", text: "" },
    { type: "demote", point: "b" },
  ]);
});
