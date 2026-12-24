// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { menuSections } from "../keys/actions";
import { ActionMenu } from "../keys/ActionMenu";
import { useTabs } from "../store/tabs";

/** The actions a right click on a slide offers: what acts on objects and table cells, and what inserts. */
const OFFERED = ["slides.object.", "slides.insert.", "slides.table.", "slides.grid"];

// The slide's own menu. A document window has no main menu, so this is where it offers them.
export function SlideMenu(props: { tabId: string; x: number; y: number; onClose(): void }) {
  const tab = useTabs((s) => s.tabs.find((t) => t.id === props.tabId)) ?? null;
  const sections = menuSections(tab)
    .map((section) => ({
      ...section,
      actions: section.actions.filter((a) => OFFERED.some((prefix) => a.id.startsWith(prefix))),
    }))
    .filter((section) => section.actions.length > 0);
  return <ActionMenu sections={sections} x={props.x} y={props.y} onClose={props.onClose} />;
}
