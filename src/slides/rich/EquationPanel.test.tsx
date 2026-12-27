// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import type { TextSession, TextView } from "../text-session";

const ipc = vi.hoisted(() => ({ slidesParagraphs: vi.fn() }));
vi.mock("../../ipc", async (orig) => ({
  ...(await orig<typeof import("../../ipc")>()),
  ...ipc,
}));

import { EquationPanel } from "./EquationPanel";

const draft = { apply: vi.fn(), keep: vi.fn(), drop: vi.fn() };
const session = { handle: 7, draft: () => draft } as unknown as TextSession;
const TARGET = { slide: 256, shape: 2, cell: null };
const AT = { paragraph: 0, offset: 3 };
const view = {
  selection: { kind: "text", target: TARGET, anchor: AT, focus: AT },
} as unknown as TextView;
const show = () =>
  render(
    <EquationPanel
      session={session}
      view={view}
      layers={[]}
      handle={7}
      slide={256}
      edits={0}
      readOnly={false}
      onClose={() => {}}
    />
  );
const field = () => screen.getByLabelText("Equation in UnicodeMath") as HTMLTextAreaElement;
const type = (value: string) => fireEvent.change(field(), { target: { value } });

beforeEach(() => {
  vi.clearAllMocks();
  draft.apply.mockResolvedValue({});
  draft.keep.mockResolvedValue(undefined);
  draft.drop.mockResolvedValue(undefined);
  ipc.slidesParagraphs.mockResolvedValue({ paragraphs: ["abc"], equations: [] });
});

test("an equation that does not parse is kept as typed and not applied", async () => {
  draft.apply.mockRejectedValue({ kind: "BadValue", message: "unclosed bracket at 2" });
  show();
  type("√(x");
  await screen.findByText(/unclosed bracket at 2/);
  expect(field().value).toBe("√(x");
  expect(screen.getByRole("button", { name: "Done" })).toHaveProperty("disabled", true);
  expect(draft.keep).not.toHaveBeenCalled();
});

test("an equation is drawn as it is typed and kept as one insert", async () => {
  show();
  type("a/b");
  const insert = {
    type: "insertEquation",
    target: TARGET,
    at: AT,
    linear: "a/b",
    display: false,
  };
  await waitFor(() => expect(draft.apply).toHaveBeenCalledWith(insert));
  type("a/b+1");
  await waitFor(() =>
    expect(draft.apply).toHaveBeenLastCalledWith({
      ...insert,
      type: "setEquation",
      linear: "a/b+1",
    })
  );
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(draft.keep).toHaveBeenCalledWith({ ...insert, linear: "a/b+1" });
});

test("the equation at the caret is opened and changed", async () => {
  ipc.slidesParagraphs.mockResolvedValue({
    paragraphs: ["ab￼"],
    equations: [{ paragraph: 0, offset: 2, linear: "x^2", display: true }],
  });
  show();
  await waitFor(() => expect(field().value).toBe("x^2"));
  type("x^3");
  await waitFor(() =>
    expect(draft.apply).toHaveBeenCalledWith({
      type: "setEquation",
      target: TARGET,
      at: { paragraph: 0, offset: 2 },
      linear: "x^3",
      display: true,
    })
  );
});
