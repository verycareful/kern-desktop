// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import type { SlideLayer } from "../../ipc";
import type { TextSession, TextView } from "../text-session";

const ipc = vi.hoisted(() => ({ slidesChartData: vi.fn() }));
vi.mock("../../ipc", async (orig) => ({
  ...(await orig<typeof import("../../ipc")>()),
  ...ipc,
}));

import { ChartPanel } from "./ChartPanel";

const send = vi.fn();
const addObject = vi.fn();
const session = { send, addObject, slideSize: () => ({ width: 960, height: 540 }) };
const view = { selection: { kind: "object", layer: 4, also: [] } } as unknown as TextView;
const show = (layers: SlideLayer[] = [{ id: 4, kind: "chart" }] as SlideLayer[]) =>
  render(
    <ChartPanel
      session={session as unknown as TextSession}
      view={view}
      layers={layers}
      handle={7}
      slide={256}
      edits={0}
      readOnly={false}
      onClose={() => {}}
    />
  );
const cell = (name: string) => screen.findByLabelText(`Cell ${name}`) as Promise<HTMLInputElement>;
const chart = (op: object) => ({ type: "chart", slide: 256, shape: 4, op });

beforeEach(() => {
  vi.clearAllMocks();
  send.mockResolvedValue({});
  ipc.slidesChartData.mockResolvedValue({
    sheet: "Sheet1",
    cells: [
      [null, "Sales"],
      ["North", 10],
    ],
  });
});

test("a data grid edit is one undo step", async () => {
  show();
  const box = await cell("B2");
  expect(box.value).toBe("10");
  fireEvent.change(box, { target: { value: "1" } });
  fireEvent.change(box, { target: { value: "12" } });
  expect(send).not.toHaveBeenCalled();
  fireEvent.keyDown(box, { key: "Enter" });
  fireEvent.blur(box);
  expect(send.mock.calls).toEqual([
    [chart({ type: "setCells", cells: [{ reference: "B2", value: 12 }] })],
  ]);
});

test("a pasted block is one edit of all its cells", async () => {
  show();
  const box = await cell("A2");
  fireEvent.paste(box, { clipboardData: { getData: () => "South\t7\nEast\t\n" } });
  expect(send.mock.calls).toEqual([
    [
      chart({
        type: "setCells",
        cells: [
          { reference: "A2", value: "South" },
          { reference: "B2", value: 7 },
          { reference: "A3", value: "East" },
          { reference: "B3", value: null },
        ],
      }),
    ],
  ]);
});

test("a cell left as it was is not written", async () => {
  show();
  const box = await cell("A2");
  fireEvent.change(box, { target: { value: "North" } });
  fireEvent.blur(box);
  expect(send).not.toHaveBeenCalled();
});

test("with no chart picked, a kind makes a new one", async () => {
  show([]);
  fireEvent.click(screen.getByRole("button", { name: "Pie" }));
  expect(addObject.mock.calls[0]![0].op).toMatchObject({ type: "insertChart", kind: "pie" });
  await waitFor(() => expect(ipc.slidesChartData).not.toHaveBeenCalled());
});
