// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

const ipc = vi.hoisted(() => ({
  slidesMedia: vi.fn(),
  pickPicture: vi.fn(),
  slidesSetPoster: vi.fn(),
}));
vi.mock("../../ipc", async (orig) => ({ ...(await orig<typeof import("../../ipc")>()), ...ipc }));

import type { TextSession, TextView } from "../text-session";
import { MediaPanel } from "./MediaPanel";

const OWN = 3 * 2 ** 32;
const CLIP = {
  shape: 9,
  name: "Talk",
  kind: "video",
  trimStart: 0,
  trimEnd: 500,
  volume: 0.8,
  mute: false,
  start: "inClickSequence",
  loop: false,
  acrossSlides: false,
  captions: [],
};

afterEach(cleanup);

const open = async () => {
  ipc.slidesMedia.mockResolvedValue({ clips: [CLIP] });
  const send = vi.fn().mockResolvedValue(null);
  const picture = vi.fn((put: () => Promise<unknown>) => put().then(() => undefined));
  await act(async () => {
    render(
      <MediaPanel
        session={{ send, picture } as unknown as TextSession}
        view={{ selection: { kind: "object", layer: OWN + 9 } } as unknown as TextView}
        layers={[]}
        handle={7}
        slide={256}
        edits={0}
        readOnly={false}
        onClose={() => undefined}
      />
    );
  });
  const set = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const apply = () => fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  return { send, set, apply };
};

test("only_what_was_changed_of_a_clip_is_written", async () => {
  const { send, set, apply } = await open();
  apply();
  expect(send).not.toHaveBeenCalled();
  set("Cut from the start (s)", "1.5");
  set("Volume (%)", "40");
  set("Starts", "automatically");
  set("Fade out (s)", "2");
  fireEvent.click(screen.getByLabelText("Loop until stopped"));
  apply();
  expect(send).toHaveBeenCalledWith({
    type: "object",
    slide: 256,
    op: {
      type: "setMedia",
      shape: 9,
      change: {
        trim: [1500, 500],
        fade: [0, 2000],
        volume: 0.4,
        start: "automatically",
        loop: true,
      },
    },
  });
});

test("a_chosen_picture_stands_for_the_clip", async () => {
  const path = { k: "Utf8", v: "/home/a/still.png" };
  ipc.pickPicture.mockResolvedValue({ path, width: 4, height: 3 });
  ipc.slidesSetPoster.mockResolvedValue({});
  await open();
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Choose a still picture…" }));
  });
  expect(ipc.slidesSetPoster).toHaveBeenCalledWith(7, 256, 9, path);
});
