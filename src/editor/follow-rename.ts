// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { pathKey, sameFile, textCheck, type DirEvent, type WirePath, type WireStamp } from "../ipc";
import { useOps } from "../ops/useOps";

// An open document whose file another program renames inside its folder follows the file, as it
// does for a rename made in Kern. The folder watch names each rename; the document's path is
// looked for among them, and the chain `a -> b -> c` is followed to its end. A rename is followed
// only when nothing is at the old path any more and the new path is the very file that was opened
// (same device and inode). An editor that saves by renaming the file aside and writing a new one
// leaves a file at the old path, so the document stays there and sees a change instead.

/** Where the renames of `ev` take `path`, or null when they leave it where it is. */
export function renamedTo(path: WirePath, ev: DirEvent): WirePath | null {
  if (ev.renamed_overflow || !ev.renamed) return null;
  const start = pathKey(path);
  let at = path;
  for (const [from, to] of ev.renamed) {
    if (pathKey(from) === pathKey(at)) at = to;
  }
  return pathKey(at) === start ? null : at;
}

/**
 * Follows a rename of the document's file that `ev` reports: the document moves to the new path
 * through the same path change as a rename made in Kern. Answers whether it was followed; when it
 * was not, the caller checks the file at its path as for any other change.
 */
export async function followRename(
  path: WirePath,
  stamp: WireStamp,
  ev: DirEvent
): Promise<boolean> {
  const to = renamedTo(path, ev);
  if (!to) return false;
  try {
    if ((await textCheck(path, stamp)) !== "deleted") return false;
    if (!(await sameFile(to, stamp))) return false;
  } catch {
    // Not known: the check that follows looks at the path and says what it finds.
    return false;
  }
  await useOps.getState().documentsMoved([{ from: path, to }]);
  return true;
}
