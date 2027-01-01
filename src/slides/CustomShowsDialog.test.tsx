// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { CustomShowsDialog } from "./CustomShowsDialog";

const SLIDES = [
  { id: 256, name: "Title", hidden: false },
  { id: 257, name: "Plan", hidden: false },
  { id: 258, name: "End", hidden: false },
];
const SHOWS = [{ id: 1, name: "Short", slides: [258, 256] }];

const onEdit = vi.fn();
const onShow = vi.fn();
const onClose = vi.fn();

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

const open = (readOnly = false) =>
  render(
    <CustomShowsDialog
      shows={SHOWS}
      slides={SLIDES}
      readOnly={readOnly}
      onEdit={onEdit}
      onShow={onShow}
      onClose={onClose}
    />
  );

const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

test("a new show takes the slides in the order they were added", () => {
  open();
  click("New show");
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Demo" } });
  click("Add slide 3: End");
  click("Add slide 1: Title");
  click("Save");
  expect(onEdit).toHaveBeenCalledWith({ type: "add", name: "Demo", slides: [258, 256] });
});

test("only what was changed of a show is written", () => {
  open();
  click("Edit Short");
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Shorter" } });
  click("Save");
  expect(onEdit.mock.calls).toEqual([[{ type: "rename", id: 1, name: "Shorter" }]]);
  onEdit.mockClear();
  click("Edit Short");
  click("Move slide 1: Title up");
  click("Save");
  expect(onEdit.mock.calls).toEqual([[{ type: "setSlides", id: 1, slides: [256, 258] }]]);
});

test("a show is removed or played by its id", () => {
  open();
  click("Remove Short");
  expect(onEdit).toHaveBeenCalledWith({ type: "remove", id: 1 });
  click("Show Short");
  expect(onShow).toHaveBeenCalledWith(1);
});

test("a deck that cannot be changed still plays its shows", () => {
  open(true);
  expect(screen.queryByRole("button", { name: "New show" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Remove Short" })).toBeNull();
  click("Show Short");
  expect(onShow).toHaveBeenCalledWith(1);
});
