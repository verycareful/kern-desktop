// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { fireEvent, render, screen, within } from "@testing-library/react";
import { act } from "react";
import { beforeEach, expect, test, vi } from "vitest";
import { ErrorPanel } from "./ErrorPanel";
import { useDocErrors, type ErrorEntry } from "./error-list";

const entry = (line: number, col: number, message = "Syntax error"): ErrorEntry => ({
  from: line * 10 + col,
  to: line * 10 + col + 1,
  line,
  col,
  message,
});

beforeEach(() => {
  useDocErrors.setState({ byTab: {}, panelOpen: {} });
});

function show(entries: ErrorEntry[], open = true) {
  const onGoTo = vi.fn();
  const onClose = vi.fn();
  act(() => {
    useDocErrors.getState().set("t1", entries);
    useDocErrors.getState().setPanel("t1", open);
  });
  render(<ErrorPanel tabId="t1" name="main.rs" onGoTo={onGoTo} onClose={onClose} />);
  return { onGoTo, onClose };
}

test("a_closed_panel_shows_nothing", () => {
  show([entry(3, 5)], false);
  expect(screen.queryByTestId("error-panel")).toBeNull();
});

test("the_panel_lists_each_error_with_its_line_and_column", () => {
  show([entry(3, 5), entry(7, 1, "Image not found")]);
  const panel = screen.getByRole("region", { name: "Errors in main.rs" });
  expect(panel).toHaveTextContent("2 errors");
  const items = within(panel).getAllByRole("button", { name: /Ln/ });
  expect(items.map((b) => b.textContent)).toEqual([
    "Ln 3, Col 5Syntax error",
    "Ln 7, Col 1Image not found",
  ]);
});

test("enter_or_a_click_on_an_entry_goes_to_it", () => {
  const second = entry(7, 1);
  const { onGoTo } = show([entry(3, 5), second]);
  const button = screen.getByRole("button", { name: /Ln 7/ });
  fireEvent.keyDown(button, { key: "Enter" });
  expect(onGoTo).toHaveBeenCalledWith(second);
  fireEvent.click(button);
  expect(onGoTo).toHaveBeenCalledTimes(2);
});

test("escape_and_close_close_the_panel", () => {
  const { onClose } = show([entry(3, 5)]);
  fireEvent.keyDown(screen.getByRole("button", { name: /Ln 3/ }), { key: "Escape" });
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  expect(onClose).toHaveBeenCalledTimes(2);
});

test("an_open_panel_with_no_errors_says_so", () => {
  show([]);
  expect(screen.getByTestId("error-panel")).toHaveTextContent("No errors in this file.");
});

test("the_list_follows_the_store", () => {
  show([entry(3, 5)]);
  act(() => useDocErrors.getState().set("t1", [entry(3, 5), entry(4, 2)]));
  expect(screen.getAllByRole("button", { name: /Ln/ })).toHaveLength(2);
});
