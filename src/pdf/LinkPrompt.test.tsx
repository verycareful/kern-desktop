// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const ipc = vi.hoisted(() => ({ openUrl: vi.fn(), settingsGet: vi.fn() }));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));

import { LinkPrompt } from "./LinkPrompt";

const URL_LONG = "https://example.org/" + "a".repeat(300) + "?token=1";

beforeEach(() => {
  vi.clearAllMocks();
  ipc.openUrl.mockResolvedValue(undefined);
  ipc.settingsGet.mockResolvedValue({ terminal: "foot" });
});
afterEach(cleanup);

test("shows_the_whole_address_before_opening", () => {
  render(<LinkPrompt url={URL_LONG} onClose={() => undefined} />);
  expect(screen.getByTestId("link-address").textContent).toBe(URL_LONG);
  expect(ipc.openUrl).not.toHaveBeenCalled();
});

test("cancel_opens_nothing", () => {
  const onClose = vi.fn();
  render(<LinkPrompt url="https://example.org/" onClose={onClose} />);
  // The focus is on Cancel, so a stray Enter opens nothing.
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Cancel" }));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(ipc.openUrl).not.toHaveBeenCalled();
});

test("escape_opens_nothing", () => {
  const onClose = vi.fn();
  render(<LinkPrompt url="https://example.org/" onClose={onClose} />);
  fireEvent.keyDown(screen.getByRole("button", { name: "Cancel" }), { key: "Escape" });
  expect(ipc.openUrl).not.toHaveBeenCalled();
});

test("open_hands_the_address_to_kernkraft_with_the_terminal_setting_and_closes", async () => {
  const onClose = vi.fn();
  render(<LinkPrompt url="mailto:a@example.org" onClose={onClose} />);
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  expect(ipc.openUrl).toHaveBeenCalledExactlyOnceWith("mailto:a@example.org", "foot");
});

test("a_link_with_no_application_for_its_scheme_says_why_and_stays", async () => {
  ipc.openUrl.mockRejectedValue({
    kind: "NoUrlHandler",
    message: "no application opens tel: addresses",
    path: null,
    details: null,
  });
  const onClose = vi.fn();
  render(<LinkPrompt url="tel:1" onClose={onClose} />);
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  expect((await screen.findByRole("alert")).textContent).toContain(
    "no application opens tel: addresses"
  );
  expect(onClose).not.toHaveBeenCalled();
});

test("names_what_holds_the_link", () => {
  render(
    <LinkPrompt url="https://example.org/" holder="This document" onClose={() => undefined} />
  );
  expect(screen.getByText("This document links to an address outside Kern:")).toBeTruthy();
});
