// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { LaunchFailedEvent, WireAppList } from "../ipc";

// kernkraft reports a program that closed at once to every window; the window that started a
// program lately shows a banner with the application's name and what it wrote, and logs the line.

const ipc = vi.hoisted(() => ({
  allApps: vi.fn(),
  errorLogAppend: vi.fn(),
  on: vi.fn(),
  undoState: vi.fn(),
}));
vi.mock("../ipc", async (orig) => ({ ...(await orig<typeof import("../ipc")>()), ...ipc }));

import { EVENT_LAUNCH_FAILED, forgetLaunches, noteLaunch } from "../ipc";
import { LaunchFailedBanner } from "./LaunchFailedBanner";
import { OpsHost } from "./OpsHost";
import {
  LAUNCH_REPORT_MS,
  MAX_LAUNCH_FAILURES,
  launchFailed,
  useLaunchFailures,
} from "./launch-failed";

const APPS: WireAppList = {
  apps: [
    {
      id: "org.gnome.gedit.desktop",
      name: "Text Editor",
      icon: null,
      terminal: false,
      no_display: false,
      mime_types: [],
    },
  ],
  problems: [],
};

const failed = (over: Partial<LaunchFailedEvent> = {}): LaunchFailedEvent => ({
  id: "org.gnome.gedit.desktop",
  code: 1,
  signal: null,
  stderr: "",
  ...over,
});

beforeEach(() => {
  forgetLaunches();
  useLaunchFailures.getState().reset();
  ipc.allApps.mockResolvedValue(APPS);
  ipc.errorLogAppend.mockResolvedValue(undefined);
  ipc.on.mockResolvedValue(() => undefined);
  ipc.undoState.mockResolvedValue({ undo: null, redo: null });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

test("a_program_this_window_started_that_closed_at_once_is_a_banner_with_its_name_and_first_line", async () => {
  noteLaunch();
  render(<LaunchFailedBanner />);
  await act(() =>
    launchFailed(failed({ stderr: "\n  gedit: cannot open display\nsecond line\n" }))
  );
  const banner = screen.getByTestId("launch-failed");
  expect(banner).toHaveTextContent(
    "Text Editor closed at once (exit status 1): gedit: cannot open display"
  );
  expect(banner.querySelector("pre")).toHaveTextContent(/cannot open display\s+second line/);
  expect(screen.getByRole("alert")).toBeInTheDocument();
});

test("the_failure_goes_to_the_error_log_once", async () => {
  noteLaunch();
  await launchFailed(failed({ stderr: "boom" }));
  expect(ipc.errorLogAppend).toHaveBeenCalledExactlyOnceWith(
    "launch",
    "Text Editor closed at once (exit status 1): boom"
  );
});

test("a_window_that_started_nothing_lately_shows_nothing", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  noteLaunch();
  vi.setSystemTime(Date.now() + LAUNCH_REPORT_MS + 1);
  render(<LaunchFailedBanner />);
  await act(() => launchFailed(failed()));
  expect(screen.queryByTestId("launch-failed")).toBeNull();
  expect(ipc.errorLogAppend).not.toHaveBeenCalled();
});

test("a_window_that_never_started_a_program_shows_nothing", async () => {
  await launchFailed(failed());
  expect(useLaunchFailures.getState().failures).toEqual([]);
});

test("a_program_ended_by_a_signal_says_so_and_nothing_written_has_no_details", async () => {
  noteLaunch();
  render(<LaunchFailedBanner />);
  await act(() => launchFailed(failed({ code: null, signal: 11 })));
  const banner = screen.getByTestId("launch-failed");
  expect(banner).toHaveTextContent(/^Text Editor closed at once \(ended by signal 11\)$/);
  expect(banner.querySelector("details")).toBeNull();
});

test("the_terminal_and_an_unknown_application_are_named", async () => {
  noteLaunch();
  await launchFailed(failed({ id: "terminal" }));
  await launchFailed(failed({ id: "com.example.Gone.desktop" }));
  ipc.allApps.mockRejectedValue({ kind: "Internal", message: "x", path: null, details: null });
  await launchFailed(failed({ id: "org.gnome.gedit.desktop" }));
  expect(useLaunchFailures.getState().failures.map((f) => f.text)).toEqual([
    "The terminal closed at once (exit status 1)",
    "com.example.Gone closed at once (exit status 1)",
    "org.gnome.gedit closed at once (exit status 1)",
  ]);
});

test("a_banner_goes_when_dismissed_and_the_newest_ones_are_kept", async () => {
  noteLaunch();
  render(<LaunchFailedBanner />);
  for (let i = 0; i <= MAX_LAUNCH_FAILURES; i++) {
    await act(() => launchFailed(failed({ code: i })));
  }
  const shown = screen.getAllByTestId("launch-failed");
  expect(shown).toHaveLength(MAX_LAUNCH_FAILURES);
  expect(shown[0]).toHaveTextContent("exit status 1");
  fireEvent.click(screen.getAllByRole("button", { name: "Dismiss" })[0]!);
  const left = screen.getAllByTestId("launch-failed");
  expect(left).toHaveLength(MAX_LAUNCH_FAILURES - 1);
  expect(left[0]).toHaveTextContent("exit status 2");
});

test("every_window_listens_for_failed_launches_through_its_ops_host", async () => {
  const off = vi.fn();
  ipc.on.mockResolvedValue(off);
  const { unmount } = render(<OpsHost />);
  await act(() => Promise.resolve());
  expect(ipc.on).toHaveBeenCalledWith(EVENT_LAUNCH_FAILED, expect.any(Function));
  noteLaunch();
  const handler = ipc.on.mock.calls.find(([name]) => name === EVENT_LAUNCH_FAILED)?.[1] as (
    ev: LaunchFailedEvent
  ) => void;
  await act(async () => {
    handler(failed({ stderr: "boom" }));
    await Promise.resolve();
  });
  expect(await screen.findByTestId("launch-failed")).toHaveTextContent("boom");
  unmount();
  expect(off).toHaveBeenCalled();
});

test("a_service_menu_action_that_closed_at_once_is_named_as_the_menu_named_it", async () => {
  noteLaunch({ id: "renver.desktop/size10", name: "Fit into 10 MB" });
  render(<LaunchFailedBanner />);
  await act(() => launchFailed(failed({ id: "renver.desktop/size10", code: 2 })));
  expect(screen.getByTestId("launch-failed")).toHaveTextContent(
    "Fit into 10 MB closed at once (exit status 2)"
  );
  expect(ipc.allApps).not.toHaveBeenCalled();
});
