// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

// When this window last asked for a program to be started. kernkraft reports a program that fails
// soon after it started to every window, without saying which one asked; the window that started
// something lately is the one that tells the user (src/ops/launch-failed.ts).

let lastLaunch = Number.NEGATIVE_INFINITY;

/** This window is asking for a program to be started now. */
export function noteLaunch(): void {
  lastLaunch = Date.now();
}

/** Whether this window asked for a program to be started within the last `ms` milliseconds. */
export function launchedWithin(ms: number): boolean {
  return Date.now() - lastLaunch <= ms;
}

/** Forgets the last launch (tests). */
export function forgetLaunches(): void {
  lastLaunch = Number.NEGATIVE_INFINITY;
}
