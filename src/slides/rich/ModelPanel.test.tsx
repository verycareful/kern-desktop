// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

const ipc = vi.hoisted(() => ({ slidesModelInfo: vi.fn() }));
vi.mock("../../ipc", async (orig) => ({ ...(await orig<typeof import("../../ipc")>()), ...ipc }));

import type { SlideLayer } from "../../ipc";
import type { TextSession, TextView } from "../text-session";
import { ModelPanel } from "./ModelPanel";

const OWN = 3 * 2 ** 32;

afterEach(cleanup);

const open = async (kind: SlideLayer["kind"], readOnly = false) => {
  const send = vi.fn().mockResolvedValue(null);
  await act(async () => {
    render(
      <ModelPanel
        session={{ send } as unknown as TextSession}
        view={{ selection: { kind: "object", layer: OWN + 9 } } as unknown as TextView}
        layers={[{ id: OWN + 9, kind, name: "Duck" } as SlideLayer]}
        handle={7}
        slide={256}
        edits={0}
        readOnly={readOnly}
        onClose={() => undefined}
      />
    );
  });
  return { send };
};

const setView = (turns: number[]) => ({
  type: "object",
  slide: 256,
  op: { type: "setView", shape: 9, turns },
});

test("a view, a typed turn and reset each set the model's view", async () => {
  ipc.slidesModelInfo.mockResolvedValue({
    turns: [0, 90.04, 0],
    animations: [{ name: "Waddle", ms: 2400 }],
  });
  const { send } = await open("model");
  expect(screen.getByLabelText("Y rotation")).toHaveValue(90);
  fireEvent.click(screen.getByRole("button", { name: "Top" }));
  expect(send).toHaveBeenLastCalledWith(setView([90, 0, 0]));
  fireEvent.click(screen.getByRole("button", { name: "Left" }));
  expect(send).toHaveBeenLastCalledWith(setView([0, 90, 0]));
  const z = screen.getByLabelText("Z rotation");
  fireEvent.change(z, { target: { value: "30" } });
  fireEvent.keyDown(z, { key: "Enter" });
  expect(send).toHaveBeenLastCalledWith(setView([0, 90.04, 30]));
  fireEvent.click(screen.getByRole("button", { name: "Reset" }));
  expect(send).toHaveBeenLastCalledWith(setView([0, 0, 0]));
  expect(screen.getByRole("list", { name: "Animations" })).toHaveTextContent("Waddle, 2.4 s");
});

test("a field left as it was changes nothing", async () => {
  ipc.slidesModelInfo.mockResolvedValue({ turns: [0, 90.04, 0], animations: [] });
  const { send } = await open("model");
  fireEvent.blur(screen.getByLabelText("Y rotation"));
  expect(send).not.toHaveBeenCalled();
});

test("with no model picked there is nothing to turn", async () => {
  await open("shape");
  expect(screen.getByText("Pick a 3-D model on the slide.")).toBeInTheDocument();
  expect(ipc.slidesModelInfo).not.toHaveBeenCalled();
});
