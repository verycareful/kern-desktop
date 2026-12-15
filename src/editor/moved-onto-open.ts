// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { WirePath, WireReadOnly } from "../ipc";
import { openInKern } from "../files/open-entries";
import { errorText } from "../ops/error-text";
import { baseName } from "../ops/labels";
import { useOps } from "../ops/useOps";
import { useTabs } from "../store/tabs";
import { MOVED_ONTO_OPEN } from "./read-only-text";

// A document renamed or moved inside Kern onto a file that another place has open
// (kern://doc-moved-onto-open). Kern keeps one editor per file, so the tab cannot follow its file.
// With nothing unsaved the tab closes and the place that has the new path comes forward; that tab
// sees the replaced file through its own check of the disk. With unsaved changes the tab stays,
// read-only so its text is never written over the other tab's file, and says how to keep the
// changes.

export function movedOntoOpen(from: WirePath, to: WirePath): WireReadOnly {
  return {
    kind: MOVED_ONTO_OPEN,
    detail: `${baseName(from)} was moved onto ${baseName(to)}, which is open in another tab.`,
  };
}

/** Closes tab `tabId`, whose file moved from `from` onto `to`, and brings forward what has `to`. */
export function giveWayToOpenTab(tabId: string, from: WirePath, to: WirePath): void {
  const say = (text: string) => useOps.getState().notify(text);
  useTabs.getState().close(tabId);
  say(
    `${baseName(from)} was moved onto ${baseName(to)}, which is open in another tab: it is shown there.`
  );
  void openInKern([to]).then((errors) =>
    errors.forEach((e) => say(`${baseName(to)}: ${errorText(e)}`))
  );
}
