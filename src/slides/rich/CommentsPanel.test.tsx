// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import type { SlideComments } from "../../ipc";
import type { TextSession, TextView } from "../text-session";

const ipc = vi.hoisted(() => ({
  slidesComments: vi.fn(),
  settingsGet: vi.fn(),
  settingsSet: vi.fn(),
}));
vi.mock("../../ipc", async (orig) => ({
  ...(await orig<typeof import("../../ipc")>()),
  ...ipc,
}));

import { CommentsPanel } from "./CommentsPanel";

const send = vi.fn();
const COMMENT = {
  id: "c1",
  author: "Ann Lee",
  initials: "AL",
  created: "2026-12-01T10:00:00",
  text: "Check this figure",
  resolved: false,
  position: null,
  replies: [],
};
const answer = (kind: SlideComments["kind"]): SlideComments => ({ kind, comments: [COMMENT] });

function show(readOnly = false) {
  render(
    <CommentsPanel
      session={{ send } as unknown as TextSession}
      view={{ selection: { kind: "none" } } as TextView}
      layers={[]}
      handle={7}
      slide={256}
      edits={0}
      readOnly={readOnly}
      onClose={() => {}}
    />
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  send.mockResolvedValue({});
  ipc.slidesComments.mockResolvedValue(answer("modern"));
  ipc.settingsGet.mockResolvedValue({ author_name: "" });
  ipc.settingsSet.mockResolvedValue({});
});

test("the name is asked before the first comment, kept, and written on it", async () => {
  show();
  await screen.findByText("Check this figure");
  fireEvent.click(screen.getByRole("button", { name: "New comment" }));
  fireEvent.change(screen.getByLabelText("Your name, shown on your comments"), {
    target: { value: "Meera Nair" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Keep name" }));
  const box = await screen.findByLabelText("Comment");
  expect(ipc.settingsSet).toHaveBeenCalledWith({ author_name: "Meera Nair" });
  fireEvent.change(box, { target: { value: " Looks right " } });
  fireEvent.click(screen.getByRole("button", { name: "Comment" }));
  await waitFor(() =>
    expect(send).toHaveBeenCalledWith({
      type: "comment",
      slide: 256,
      op: { type: "add", text: "Looks right", author: "Meera Nair", initials: "MN" },
    })
  );
});

test("a classic comment cannot be resolved", async () => {
  ipc.slidesComments.mockResolvedValue(answer("classic"));
  show();
  await screen.findByText("Check this figure");
  expect(screen.queryByRole("button", { name: "Resolve" })).toBeNull();
});

test("a read-only deck shows its comments and takes no change", async () => {
  show(true);
  await screen.findByText("Check this figure");
  expect(screen.queryByRole("button")?.textContent).toBe("Close");
});
