// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { Release } from "./convert";

// Which releases What's new shows. Labels compare as the backend compares them
// (whats_new.rs): part by part as numbers, a missing part counting as zero.

export function compareLabels(a: string, b: string): number {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const difference = (x[i] ?? 0) - (y[i] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

/**
 * The releases newer than `previous` up to `current`, in the order given; with no `previous`,
 * `current`'s alone. Null when `current` has no entry with anything in it (a build before its
 * release): then nothing is shown and nothing is recorded.
 */
export function chooseReleases(
  releases: readonly Release[],
  current: string,
  previous: string | null
): Release[] | null {
  const own = releases.find((r) => r.version === current);
  if (!own || own.sections.length === 0) return null;
  if (previous === null) return [own];
  return releases.filter(
    (r) =>
      r.sections.length > 0 &&
      compareLabels(r.version, previous) > 0 &&
      compareLabels(r.version, current) <= 0
  );
}
