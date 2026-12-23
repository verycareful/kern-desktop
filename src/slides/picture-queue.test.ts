// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { expect, test, vi } from "vitest";
import type { SlidePicture, WireError } from "../ipc";
import type { Want } from "./layer-plan";
import { PictureQueue } from "./picture-queue";

const want = (layer: number, scale = 1): Want => ({ layer, revision: 1, scale, area: null });
const picture = {} as SlidePicture;
const cancelled: WireError = { kind: "Cancelled", message: "cancelled", path: null, details: null };

function harness() {
  const calls: {
    want: Want;
    job: number;
    resolve: (p: SlidePicture) => void;
    reject: (e: WireError) => void;
  }[] = [];
  const source = {
    draw: (w: Want, job: number) =>
      new Promise<SlidePicture>((resolve, reject) => calls.push({ want: w, job, resolve, reject })),
    cancel: vi.fn(async () => undefined),
    drawn: vi.fn(),
    failed: vi.fn(),
  };
  return { calls, source, queue: new PictureQueue(source) };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test("one_picture_is_drawn_at_a_time_in_the_order_asked", async () => {
  const { calls, source, queue } = harness();
  queue.set([want(1), want(2)]);
  expect(calls.map((c) => c.want.layer)).toEqual([1]);
  calls[0]!.resolve(picture);
  await tick();
  expect(calls.map((c) => c.want.layer)).toEqual([1, 2]);
  expect(source.drawn).toHaveBeenCalledWith(want(1), picture);
});

test("a_picture_no_longer_wanted_is_cancelled_and_dropped", async () => {
  const { calls, source, queue } = harness();
  queue.set([want(1, 1)]);
  queue.set([want(1, 2)]);
  expect(source.cancel).toHaveBeenCalledWith(calls[0]!.job);
  calls[0]!.resolve(picture);
  await tick();
  expect(source.drawn).not.toHaveBeenCalled();
  expect(calls[1]!.want.scale).toBe(2);
});

test("a_picture_wanted_again_after_its_cancel_is_drawn_again", async () => {
  const { calls, source, queue } = harness();
  queue.set([want(1)]);
  queue.set([want(2)]);
  queue.set([want(1)]);
  calls[0]!.reject(cancelled);
  await tick();
  expect(calls[1]!.want).toEqual(want(1));
  expect(source.failed).not.toHaveBeenCalled();
});

test("a_closed_queue_cancels_and_asks_for_nothing_more", async () => {
  const { calls, source, queue } = harness();
  queue.set([want(1), want(2)]);
  queue.close();
  calls[0]!.reject(cancelled);
  queue.set([want(3)]);
  await tick();
  expect(calls).toHaveLength(1);
  expect(source.cancel).toHaveBeenCalledTimes(1);
});
