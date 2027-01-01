// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import type { WirePath } from "../ipc";

const ipc = vi.hoisted(() => ({ slidesThemes: vi.fn(), slidesNew: vi.fn() }));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));

import { NewDeckDialog } from "./NewDeckDialog";

const FOLDER: WirePath = { k: "Utf8", v: "/home/a" };
const made = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  ipc.slidesThemes.mockResolvedValue({
    themes: [
      { name: "Plain", dark: false, colours: ["FFFFFF"] },
      { name: "Night", dark: true, colours: ["000000"] },
    ],
  });
  ipc.slidesNew.mockResolvedValue({});
});

const show = async () => {
  render(<NewDeckDialog folder={FOLDER} onMade={made} onCancel={vi.fn()} />);
  await act(async () => undefined);
};
const create = () =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name: "Create" })));

test("the_theme_and_shape_picked_are_written_and_the_new_file_is_handed_on", async () => {
  await show();
  fireEvent.click(screen.getByLabelText("Night"));
  fireEvent.change(screen.getByLabelText("Slide shape"), { target: { value: "standard" } });
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "talk" } });
  await create();
  const path = { k: "Utf8", v: "/home/a/talk.pptx" };
  expect(ipc.slidesNew).toHaveBeenCalledWith(path, "Night", 720, 540);
  expect(made).toHaveBeenCalledWith(path);
});

test("a_name_that_is_taken_keeps_the_dialog_open", async () => {
  ipc.slidesNew.mockRejectedValue({ kind: "Package", message: "talk.pptx already exists" });
  await show();
  await create();
  expect(screen.getByRole("alert").textContent).toContain("already exists");
  expect(made).not.toHaveBeenCalled();
});
