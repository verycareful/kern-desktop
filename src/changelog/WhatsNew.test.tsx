// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { convertChangelog } from "./convert";
import { WhatsNew } from "./WhatsNew";

const backend = vi.hoisted(() => ({
  previous: null as string | null,
  seen: [] as string[],
  getFails: false,
  seenFails: false,
}));

vi.mock("../ipc", async (orig) => ({
  ...(await orig<typeof import("../ipc")>()),
  whatsNewGet: () =>
    backend.getFails
      ? Promise.reject({ kind: "Io", message: "no state folder" })
      : Promise.resolve({ previous: backend.previous }),
  whatsNewSeen: (version: string) => {
    if (backend.seenFails) return Promise.reject({ kind: "Io", message: "disk full" });
    backend.seen.push(version);
    return Promise.resolve();
  },
}));

const RELEASES = convertChangelog(
  [
    "## [0.3.0.0] - 2026-12-10 10:00 (IST)",
    "",
    "### Added",
    "",
    "- **Markdown preview**: with `code`.",
    "  - Limit: nested.",
    "",
    "## [0.2.1.0] - 2026-11-27 18:56 (IST)",
    "",
    "### Fixed",
    "",
    "- An older fix.",
    "",
  ].join("\n")
);

const mount = (current = "0.3.0.0") => render(<WhatsNew releases={RELEASES} current={current} />);

beforeEach(() => {
  backend.previous = null;
  backend.seen = [];
  backend.getFails = false;
  backend.seenFails = false;
});

test("after_an_update_the_releases_since_are_shown_and_recorded_at_close", async () => {
  backend.previous = "0.2.0.0";
  mount();
  const dialog = await screen.findByRole("dialog", { name: "What's new in Kern" });
  expect(
    within(dialog)
      .getAllByRole("heading", { level: 3 })
      .map((h) => h.textContent)
  ).toEqual(["0.3.0.0 - 10 December 2026, 10:00 IST", "0.2.1.0 - 27 November 2026, 18:56 IST"]);
  expect(within(dialog).getByText("Markdown preview").tagName).toBe("STRONG");
  expect(within(dialog).getByText("code").tagName).toBe("CODE");
  expect(within(dialog).getByText("Limit: nested.").closest("ul")?.parentElement?.tagName).toBe(
    "LI"
  );
  expect(backend.seen).toEqual([]);
  const close = within(dialog).getByRole("button", { name: "Close" });
  expect(close).toHaveFocus();
  fireEvent.click(close);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(backend.seen).toEqual(["0.3.0.0"]);
});

test("escape_closes_it_and_records_too", async () => {
  mount();
  const dialog = await screen.findByRole("dialog");
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(backend.seen).toEqual(["0.3.0.0"]);
});

test("with_nothing_newer_there_is_no_dialog_and_the_version_is_recorded", async () => {
  backend.previous = "0.3.0.0";
  mount();
  await waitFor(() => expect(backend.seen).toEqual(["0.3.0.0"]));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

test("a_version_with_no_entry_shows_nothing_and_records_nothing", async () => {
  backend.previous = "0.2.0.0";
  const view = mount("0.4.0.0");
  await new Promise((r) => setTimeout(r, 0));
  expect(view.container).toBeEmptyDOMElement();
  expect(backend.seen).toEqual([]);
});

test("a_record_that_cannot_be_read_is_said", async () => {
  backend.getFails = true;
  mount();
  expect(await screen.findByRole("alert")).toHaveTextContent("no state folder");
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("a_record_that_cannot_be_written_is_said", async () => {
  backend.seenFails = true;
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "Close" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("disk full");
});
