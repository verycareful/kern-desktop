// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { expect, test } from "vitest";
import { readSlideFrame } from "../ipc";
import { unpremultiply } from "./pixels";

const frame = (answer: object, pixels: number[]) => {
  const json = new TextEncoder().encode(JSON.stringify(answer));
  const bytes = new Uint8Array(4 + json.length + pixels.length);
  new DataView(bytes.buffer).setUint32(0, json.length, true);
  bytes.set(json, 4);
  bytes.set(pixels, 4 + json.length);
  return bytes;
};
const backend = { gpu: false, reason: "NoGpu", detail: "none" };

test("a_frame_is_its_length_its_answer_and_its_pixels", () => {
  const answer = { width: 1, height: 1, left: -2, top: 3, backend };
  const read = readSlideFrame(frame(answer, [1, 2, 3, 4]));
  expect(read).toMatchObject({ width: 1, height: 1, left: -2, top: 3, backend });
  expect([...read.pixels]).toEqual([1, 2, 3, 4]);
});

test("a_frame_of_another_shape_is_refused", () => {
  const good = { width: 1, height: 1, left: 0, top: 0, backend };
  for (const bytes of [
    new Uint8Array(2),
    frame(good, [1, 2, 3]),
    frame({ ...good, width: -1 }, [1, 2, 3, 4]),
    frame({ ...good, backend: undefined }, [1, 2, 3, 4]),
  ]) {
    expect(() => readSlideFrame(bytes)).toThrow(expect.objectContaining({ kind: "Ipc" }));
  }
});

test("premultiplied_pixels_become_straight_ones", () => {
  // Half see-through red is stored as 128 of red at 128 of alpha, which is full red.
  const straight = unpremultiply(new Uint8Array([128, 0, 0, 128, 10, 20, 30, 255, 0, 0, 0, 0]));
  expect([...straight]).toEqual([255, 0, 0, 128, 10, 20, 30, 255, 0, 0, 0, 0]);
});
