// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

// When this window last asked for a program to be started. kernkraft reports a program that fails
// soon after it started to every window, without saying which one asked; the window that started
// something lately is the one that tells the user (src/ops/launch-failed.ts).

let lastLaunch = Number.NEGATIVE_INFINITY;

// The names of what was started that no list of applications has, by the ID a failure is reported
// with.
const names = new Map<string, string>();

/**
 * This window is asking for a program to be started now. `named` says what the user knows it by,
 * for an ID that is not an application's (a service menu action).
 */
export function noteLaunch(named?: { id: string; name: string }): void {
  lastLaunch = Date.now();
  if (named) names.set(named.id, named.name);
}

/** The name given with the launch of `id`, if one was. */
export function launchedName(id: string): string | undefined {
  return names.get(id);
}

/** Whether this window asked for a program to be started within the last `ms` milliseconds. */
export function launchedWithin(ms: number): boolean {
  return Date.now() - lastLaunch <= ms;
}

/** Forgets every launch (tests). */
export function forgetLaunches(): void {
  names.clear();
  lastLaunch = Number.NEGATIVE_INFINITY;
}
