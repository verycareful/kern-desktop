// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

const ipc = vi.hoisted(() => ({
  slidesMedia: vi.fn(),
  pickCaptions: vi.fn(),
  slidesAddCaption: vi.fn(),
}));
vi.mock("../../ipc", async (orig) => ({ ...(await orig<typeof import("../../ipc")>()), ...ipc }));

import type { TextSession, TextView } from "../text-session";
import { CaptionsPanel } from "./CaptionsPanel";

const OWN = 3 * 2 ** 32;
const PATH = { k: "Utf8", v: "/home/a/talk.en.vtt" };

afterEach(cleanup);

const open = async (layer: number, readOnly = false) => {
  const send = vi.fn().mockResolvedValue(null);
  const picture = vi.fn((put: () => Promise<unknown>) => put().then(() => undefined));
  await act(async () => {
    render(
      <CaptionsPanel
        session={{ send, picture } as unknown as TextSession}
        view={{ selection: { kind: "object", layer } } as unknown as TextView}
        layers={[]}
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

test("captions of the picked clip are listed, added from a file and removed", async () => {
  ipc.slidesMedia.mockResolvedValue({
    clips: [{ shape: 9, name: "Chime", captions: [{ label: "English", language: "en" }] }],
  });
  ipc.pickCaptions.mockResolvedValue(PATH);
  ipc.slidesAddCaption.mockResolvedValue({});
  const { send } = await open(OWN + 9);
  expect(screen.getByRole("list", { name: "Caption tracks" })).toHaveTextContent("English (en)");
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "French" } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Add captions from a file…" }));
  });
  expect(ipc.slidesAddCaption).toHaveBeenCalledWith(7, 256, 9, PATH, "French", undefined);
  fireEvent.click(screen.getByRole("button", { name: "Remove all captions" }));
  expect(send).toHaveBeenCalledWith({
    type: "object",
    slide: 256,
    op: { type: "setMedia", shape: 9, change: { removeCaptions: true } },
  });
});

test("with no clip picked there is nothing to add to", async () => {
  ipc.slidesMedia.mockResolvedValue({ clips: [] });
  await open(OWN + 4);
  expect(screen.getByText("Pick a video or sound on the slide.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Add captions from a file…" })).toBeNull();
});
