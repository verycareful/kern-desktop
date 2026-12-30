// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const ipc = vi.hoisted(() => ({ slidesAnimations: vi.fn(), slidesTransitionOf: vi.fn() }));
vi.mock("../../ipc", async (orig) => ({ ...(await orig<typeof import("../../ipc")>()), ...ipc }));

import type { TextSession, TextView } from "../text-session";
import { AnimationPanel } from "./AnimationPanel";

const OWN = 3 * 2 ** 32;

afterEach(cleanup);
beforeEach(() => {
  ipc.slidesTransitionOf.mockResolvedValue({
    kind: "fade",
    duration: 700,
    onClick: true,
    after: null,
    morph: false,
  });
  const effect = (shape: number) => ({
    shape,
    paragraphs: null,
    trigger: null,
    start: "onClick",
    class: "entrance",
    preset: 10,
    effect: "fade",
    option: null,
    duration: 500,
    delay: 0,
    path: null,
  });
  ipc.slidesAnimations.mockResolvedValue({ effects: [effect(4), effect(5)], customShows: [] });
});

test("the transition and the animations are changed, ordered and added to", async () => {
  const send = vi.fn().mockResolvedValue(null);
  await act(async () => {
    render(
      <AnimationPanel
        session={{ send } as unknown as TextSession}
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
  const sent = (op: object) =>
    expect(send).toHaveBeenLastCalledWith({ type: "timing", slide: 256, op });
  fireEvent.change(screen.getByLabelText("Transition effect"), { target: { value: "push" } });
  sent({ type: "setTransition", change: { kind: "push" } });
  const after = screen.getByLabelText("Advance after (s)");
  fireEvent.change(after, { target: { value: "2.5" } });
  fireEvent.blur(after);
  sent({ type: "setTransition", change: { after: 2500 } });
  fireEvent.click(screen.getAllByRole("button", { name: "Later" })[0]!);
  sent({ type: "reorderEffect", effect: 0, to: 1 });
  fireEvent.click(screen.getAllByRole("button", { name: "Remove" })[1]!);
  sent({ type: "removeEffect", effect: 1 });
  fireEvent.click(screen.getByRole("button", { name: "Add to the picked object" }));
  sent({ type: "addEffect", shape: 9, class: "entrance", effect: "appear", start: "onClick" });
});

test("an effect with directions takes another one, and one without has no list", async () => {
  const flown = {
    shape: 4,
    paragraphs: null,
    trigger: null,
    start: "onClick",
    class: "entrance",
    preset: 2,
    effect: "flyIn",
    option: "bottom",
    duration: 500,
    delay: 0,
    path: null,
  };
  ipc.slidesAnimations.mockResolvedValue({
    effects: [flown, { ...flown, preset: 10, effect: "fade", option: null }],
    customShows: [],
  });
  const send = vi.fn().mockResolvedValue(null);
  await act(async () => {
    render(
      <AnimationPanel
        session={{ send } as unknown as TextSession}
        view={{ selection: { kind: "none" } } as unknown as TextView}
        layers={[]}
        handle={7}
        slide={256}
        edits={0}
        readOnly={false}
        onClose={() => undefined}
      />
    );
  });
  fireEvent.change(screen.getByLabelText("Direction of animation 1"), {
    target: { value: "left" },
  });
  expect(send).toHaveBeenCalledWith({
    type: "timing",
    slide: 256,
    op: { type: "setOption", effect: 0, option: "left" },
  });
  expect(screen.queryByLabelText("Direction of animation 2")).toBeNull();
});
