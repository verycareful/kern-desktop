// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { create } from "zustand";
import {
  EVENT_LAUNCH_FAILED,
  allApps,
  launchedName,
  launchedWithin,
  on,
  type LaunchFailedEvent,
  type UnlistenFn,
} from "../ipc";
import { logError } from "./error-log";

// A program Kern started that closed at once with a failure (Open with, a file's default
// application, a service menu action, a terminal): kernkraft reports it to every window, and the
// window that started a program lately says so in a banner (LaunchFailedBanner.tsx) and writes the
// line to the error log. Without this, a program that exits at once leaves nothing on the screen
// at all.

/**
 * How long after a launch this window takes a failure as its own. kernkraft reports a program
 * that exits within 3 s of starting; the 2 s more cover reaping it and the event's delivery.
 */
export const LAUNCH_REPORT_MS = 5000;

/** How many failures the banners show at once; a further one makes the oldest give way. */
export const MAX_LAUNCH_FAILURES = 4;

/** The name kernkraft gives a terminal opened in a folder, which has no desktop entry of its own. */
const TERMINAL_ID = "terminal";

export interface LaunchFailure {
  key: number;
  /** The one line the banner and the error log show. */
  text: string;
  /** What the program wrote to standard error, as kernkraft kept it; empty when it wrote nothing. */
  output: string;
}

interface LaunchFailuresState {
  failures: LaunchFailure[];
  add(text: string, output: string): void;
  dismiss(key: number): void;
  /** Forgets everything (tests). */
  reset(): void;
}

let nextKey = 1;

export const useLaunchFailures = create<LaunchFailuresState>()((set) => ({
  failures: [],
  add: (text, output) =>
    set((s) => ({
      failures: [...s.failures, { key: nextKey++, text, output }].slice(-MAX_LAUNCH_FAILURES),
    })),
  dismiss: (key) => set((s) => ({ failures: s.failures.filter((f) => f.key !== key) })),
  reset: () => set({ failures: [] }),
}));

/** The first line of `output` with anything in it, or null. */
function firstLine(output: string): string | null {
  return (
    output
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l !== "") ?? null
  );
}

/** "{name} closed at once (exit status N): {first line of what it wrote}". */
export function launchFailedText(name: string, ev: LaunchFailedEvent): string {
  const how = ev.signal !== null ? `ended by signal ${ev.signal}` : `exit status ${ev.code ?? "?"}`;
  const said = firstLine(ev.stderr);
  return `${name} closed at once (${how})${said === null ? "" : `: ${said}`}`;
}

/**
 * The name the user knows what was started by: the one given at its launch (a service menu
 * action), else its desktop entry's Name, else its file ID.
 */
async function appName(id: string): Promise<string> {
  if (id === TERMINAL_ID) return "The terminal";
  const given = launchedName(id);
  if (given !== undefined) return given;
  const fallback = id.replace(/\.desktop$/, "");
  try {
    return (await allApps()).apps.find((a) => a.id === id)?.name ?? fallback;
  } catch {
    // The list could not be read: the file ID still names the application.
    return fallback;
  }
}

/** Tells the user of `ev` when this window started a program lately; another window says it otherwise. */
export async function launchFailed(ev: LaunchFailedEvent): Promise<void> {
  if (!launchedWithin(LAUNCH_REPORT_MS)) return;
  const text = launchFailedText(await appName(ev.id), ev);
  useLaunchFailures.getState().add(text, ev.stderr.trimEnd());
  logError("launch", text);
}

/** Listens for failed launches for as long as the window lives. */
export function listenForLaunchFailures(): Promise<UnlistenFn> {
  return on(EVENT_LAUNCH_FAILED, (ev) => void launchFailed(ev));
}
