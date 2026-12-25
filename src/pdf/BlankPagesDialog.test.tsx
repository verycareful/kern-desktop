// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { BlankPagesDialog } from "./BlankPagesDialog";
import { testDoc } from "./test-doc";

const add = () =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name: "Add" })));

test("blank_pages_go_after_the_page_in_view_and_take_its_size", async () => {
  const apply = vi.fn(async () => undefined);
  const close = vi.fn();
  render(<BlankPagesDialog tabId="t1" doc={testDoc({ apply })} page={1} onClose={close} />);
  fireEvent.change(screen.getByLabelText("Pages"), { target: { value: "2" } });
  await add();
  expect(apply).toHaveBeenCalledWith({ op: "insertBlankPages", at: 2, count: 2 });
  expect(close).toHaveBeenCalled();
});

test("blank_pages_at_the_end_on_a_chosen_paper", async () => {
  const apply = vi.fn(async () => undefined);
  render(<BlankPagesDialog tabId="t1" doc={testDoc({ apply })} page={0} onClose={vi.fn()} />);
  fireEvent.change(screen.getByLabelText("Where"), { target: { value: "end" } });
  fireEvent.change(screen.getByLabelText("Paper"), { target: { value: "letter" } });
  await add();
  expect(apply).toHaveBeenCalledWith({
    op: "insertBlankPages",
    at: 4,
    count: 1,
    size: [612, 792],
  });
});
