// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { CompactedCopy } from "../ipc";
import { formatSize } from "../files/format";

/** The suggested path of a compacted copy: the file's own, with `_compacted` before `.pdf`. */
export function compactedName(name: string): string {
  return name.toLowerCase().endsWith(".pdf")
    ? `${name.slice(0, -4)}_compacted${name.slice(-4)}`
    : `${name}_compacted.pdf`;
}

/**
 * The two sizes of a compacted copy, in words; plainly so when it saves nothing, and its own alone
 * when the file cannot be read.
 */
export function compactedSizes({ before, after }: CompactedCopy): string {
  if (before === null) {
    return `The compacted copy is ${formatSize(after)}. The file on the disk could not be read, so there is no size to compare it with.`;
  }
  return after < before
    ? `The compacted copy is ${formatSize(after)}. The file on the disk is ${formatSize(before)}.`
    : `The compacted copy is no smaller: it is ${formatSize(after)}, and the file on the disk is ${formatSize(before)}. You can still save it.`;
}
