// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import type { TextSession, TextView } from "../text-session";

const ipc = vi.hoisted(() => ({ slidesHeaderFooter: vi.fn() }));
vi.mock("../../ipc", async (orig) => ({
  ...(await orig<typeof import("../../ipc")>()),
  ...ipc,
}));

import { HeaderFooterDialog } from "./HeaderFooterDialog";

test("the dialog opens with what the slide has and writes it to this slide", async () => {
  ipc.slidesHeaderFooter.mockResolvedValue({
    slide: { number: true, footer: "Draft", date: { type: "fixed", text: "May" } },
    notes: {},
  });
  const send = vi.fn().mockResolvedValue({});
  render(
    <HeaderFooterDialog
      session={{ send } as unknown as TextSession}
      view={{ selection: { kind: "none" } } as TextView}
      layers={[]}
      handle={7}
      slide={256}
      edits={0}
      readOnly={false}
      onClose={() => {}}
    />
  );
  fireEvent.change(await screen.findByLabelText("Footer text"), { target: { value: "Final" } });
  fireEvent.click(screen.getByRole("button", { name: "Apply to this slide" }));
  expect(send).toHaveBeenCalledWith({
    type: "slides",
    op: {
      type: "setHeaderFooter",
      slides: [256],
      settings: {
        number: true,
        hideOnTitle: false,
        footer: "Final",
        date: { type: "fixed", text: "May" },
      },
    },
  });
});
