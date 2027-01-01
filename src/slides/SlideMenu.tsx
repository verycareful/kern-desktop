// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { menuSections } from "../keys/actions";
import { ActionMenu, type MenuSection } from "../keys/ActionMenu";
import { useTabs } from "../store/tabs";

/**
 * The actions a right click on a slide offers: what acts on objects and table cells, what
 * inserts, the slide's size and background, and what takes the deck out of the app or protects it.
 */
const OFFERED = [
  "slides.object.",
  "slides.insert.",
  "slides.table.",
  "slides.rich.",
  "slides.grid",
  "slides.slide.size",
  "slides.slide.background",
  "slides.exportPdf",
  "slides.exportPictures",
  "slides.print",
  "slides.password",
  "slides.removePassword",
  "slides.show.custom",
  "slides.show.rehearse",
  "slides.text.settings",
];

// The slide's own menu, and the slide list's. A document window has no main menu, so this is
// where it offers them.
export function SlideMenu(props: {
  tabId: string;
  x: number;
  y: number;
  /** Opened on the slide list. */
  list?: boolean;
  /** What is listed first: the spelling of the word the menu was opened on. */
  first?: readonly MenuSection[];
  onClose(): void;
}) {
  const offered = props.list ? ["slides.slide."] : OFFERED;
  const tab = useTabs((s) => s.tabs.find((t) => t.id === props.tabId)) ?? null;
  const sections = menuSections(tab)
    .map((section) => ({
      ...section,
      actions: section.actions.filter((a) => offered.some((prefix) => a.id.startsWith(prefix))),
    }))
    .filter((section) => section.actions.length > 0);
  return (
    <ActionMenu
      sections={[...(props.first ?? []), ...sections]}
      x={props.x}
      y={props.y}
      onClose={props.onClose}
    />
  );
}
