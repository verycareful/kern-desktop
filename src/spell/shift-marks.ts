// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { WireMisspelling } from "../ipc";

/** A character a word goes on with. */
const WORD = /[\p{L}\p{M}\p{N}'’]/u;

/**
 * The marks of `before` as they stand in `after`, a text that differs from it in one stretch: a
 * mark before the stretch stays, one after it moves with its word, and one the stretch touches is
 * dropped until the word is checked again.
 */
export function shiftMarks(
  marks: readonly WireMisspelling[],
  before: string,
  after: string
): WireMisspelling[] {
  const most = Math.min(before.length, after.length);
  let head = 0;
  while (head < most && before[head] === after[head]) head += 1;
  let tail = 0;
  while (
    tail < most - head &&
    before[before.length - 1 - tail] === after[after.length - 1 - tail]
  ) {
    tail += 1;
  }
  const by = after.length - before.length;
  return marks.flatMap((m) => {
    let moved = null;
    if (m.to <= head) moved = m;
    else if (m.from >= before.length - tail) moved = { ...m, from: m.from + by, to: m.to + by };
    // A letter typed against a word makes another word of it.
    if (!moved || WORD.test(after[moved.from - 1] ?? "") || WORD.test(after[moved.to] ?? "")) {
      return [];
    }
    return [moved];
  });
}
