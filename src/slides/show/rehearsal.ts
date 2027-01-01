// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
/** The time a rehearsal spends on each slide. A slide come back to adds to its own time. */
export class Rehearsal {
  private readonly times = new Map<number, number>();
  private on: { slide: number; since: number } | null = null;

  /**
   * The show is now on `slide`, or on none. Answers the `[slide, milliseconds]` of the slides left
   * so far, or null where this move left none.
   */
  now(slide: number | null): [number, number][] | null {
    if ((this.on?.slide ?? null) === slide) return null;
    const at = performance.now();
    const left = this.on;
    this.on = slide === null ? null : { slide, since: at };
    if (!left) return null;
    this.times.set(left.slide, (this.times.get(left.slide) ?? 0) + Math.round(at - left.since));
    return [...this.times];
  }
}
