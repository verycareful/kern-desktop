// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { RichProps } from "./RichViews";

const ipc = vi.hoisted(() => ({
  slidesDesign: vi.fn(),
  slidesThemes: vi.fn(),
  pickTheme: vi.fn(),
}));
vi.mock("../../ipc", async (orig) => ({ ...(await orig<typeof import("../../ipc")>()), ...ipc }));

import { MasterPanel } from "./MasterPanel";

const send = vi.fn();
const applyTheme = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  send.mockResolvedValue({});
  ipc.slidesThemes.mockResolvedValue({ themes: [] });
  ipc.slidesDesign.mockResolvedValue({
    masters: [{ page: 1, name: "Office", colours: {}, heading: "A", body: "B", layouts: [] }],
  });
});
afterEach(cleanup);

const open = async () => {
  await act(async () => {
    render(
      <MasterPanel
        {...({ handle: 7, slide: 1, edits: 0, readOnly: false } as RichProps)}
        session={{ send, applyTheme } as unknown as RichProps["session"]}
        onClose={() => undefined}
      />
    );
  });
};
const choose = () =>
  act(async () => fireEvent.click(screen.getByRole("button", { name: "Theme from a file…" })));

test("a chosen file gives the master its theme", async () => {
  ipc.pickTheme.mockResolvedValue({ k: "Utf8", v: "/home/a/brand.thmx" });
  await open();
  await choose();
  expect(applyTheme).toHaveBeenCalledWith(1, { k: "Utf8", v: "/home/a/brand.thmx" });
});

test("a closed chooser changes nothing", async () => {
  ipc.pickTheme.mockResolvedValue(null);
  await open();
  await choose();
  expect(applyTheme).not.toHaveBeenCalled();
});
