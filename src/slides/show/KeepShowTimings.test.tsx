// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const ipc = vi.hoisted(() => ({ onShow: vi.fn() }));
vi.mock("../../ipc", async (orig) => ({ ...(await orig<typeof import("../../ipc")>()), ...ipc }));

import { KeepShowTimings } from "./KeepShowTimings";

const heard = new Map<string, (payload: unknown) => void>();
const send = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  heard.clear();
  send.mockResolvedValue({});
  ipc.onShow.mockImplementation((name: string, take: (payload: unknown) => void) => {
    heard.set(name, take);
    return Promise.resolve(() => undefined);
  });
});
afterEach(cleanup);

const hear = (name: string, payload: unknown) => act(async () => heard.get(name)!(payload));

const rehearse = async () => {
  render(<KeepShowTimings handle={7} session={{ send }} readOnly={false} />);
  await hear("kern://show-timings", { handle: 7, timings: [[256, 4000]] });
  await hear("kern://show-timings", {
    handle: 7,
    timings: [
      [256, 4000],
      [258, 61000],
    ],
  });
  await hear("kern://show-ended", { handle: 7 });
};

test("the timings of a rehearsal are written once the person keeps them", async () => {
  await rehearse();
  expect(screen.getByRole("alertdialog")).toHaveTextContent("1:05");
  expect(send).not.toHaveBeenCalled();
  await act(async () => fireEvent.click(screen.getByText("Keep")));
  expect(send).toHaveBeenCalledWith({
    type: "rehearsed",
    timings: [
      [256, 4000],
      [258, 61000],
    ],
  });
});

test("discarded timings write nothing", async () => {
  await rehearse();
  await act(async () => fireEvent.click(screen.getByText("Discard")));
  expect(send).not.toHaveBeenCalled();
  expect(screen.queryByRole("alertdialog")).toBeNull();
});
