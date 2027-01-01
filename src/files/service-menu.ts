// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { WireServiceAction } from "../ipc";
import type { MenuPart, MenuSection } from "../keys/ActionMenu";
import type { Action } from "../keys/actions";

// The Actions row of the folder view's right-click menu: what the installed KDE service menus offer
// for the selection. The menu opens before they are known, so the row is always there and its
// submenu says what it is waiting for, and no other row ever moves under the pointer.

export type ServiceListing =
  | { state: "loading" }
  | { state: "ready"; actions: readonly WireServiceAction[] }
  | { state: "failed"; why: string };

export const SERVICES_TITLE = "Actions";

/** The service menu actions as a folded menu section; `run` starts one. */
export function serviceSection(
  listing: ServiceListing,
  run: (action: WireServiceAction) => void
): MenuSection {
  const section = { title: SERVICES_TITLE, fold: true };
  if (listing.state === "loading") return { ...section, actions: [], note: "Looking for actions…" };
  if (listing.state === "failed") {
    return { ...section, actions: [], note: `The actions could not be listed: ${listing.why}` };
  }
  if (listing.actions.length === 0) {
    return { ...section, actions: [], note: "No installed program has an action for this." };
  }
  const entry = (a: WireServiceAction): Action => ({
    id: `service:${a.id}`,
    label: a.name,
    area: "Open",
    keys: [],
    when: "folder",
    run: () => run(a),
  });
  const plain: Action[] = [];
  // Menus that name the same submenu share it, as in KDE.
  const parts = new Map<string, MenuPart>();
  for (const a of listing.actions) {
    if (a.submenu === null) {
      plain.push(entry(a));
      continue;
    }
    const part = parts.get(a.submenu) ?? { title: a.submenu, actions: [] };
    part.actions.push(entry(a));
    parts.set(a.submenu, part);
  }
  return { ...section, actions: plain, parts: [...parts.values()] };
}
