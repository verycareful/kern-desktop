// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { ActionMenu, type MenuSection } from "../keys/ActionMenu";
import { menuSections } from "../keys/actions";
import { useTabs } from "../store/tabs";

// The menu over an unknown word of a book: its spelling first, then what changes text.

const OFFERED = ["epub.format.", "epub.kind.", "epub.undo", "epub.redo"];

export function BookMenu(props: {
  tabId: string;
  x: number;
  y: number;
  first: readonly MenuSection[];
  onClose(): void;
}) {
  const tab = useTabs((s) => s.tabs.find((t) => t.id === props.tabId)) ?? null;
  const sections = menuSections(tab)
    .map((section) => ({
      ...section,
      actions: section.actions.filter((a) => OFFERED.some((prefix) => a.id.startsWith(prefix))),
    }))
    .filter((section) => section.actions.length > 0);
  return (
    <ActionMenu
      sections={[...props.first, ...sections]}
      x={props.x}
      y={props.y}
      onClose={props.onClose}
    />
  );
}
