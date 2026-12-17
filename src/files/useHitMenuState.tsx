// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useRef, useState } from "react";
import type { WireEntry } from "../ipc";
import { ActionMenu } from "../keys/ActionMenu";
import { hitMenu } from "./hit-menu";
import { useHitMenu } from "./hit-menu-store";
import { OpenWithDialog } from "./OpenWithDialog";

// The menu of a hit of a search or of the Library, with the Menu key and Shift+F10 as well as
// right-click, and the Open with dialog it can ask for, which stays after the menu has closed.

interface MenuAt {
  entry: WireEntry;
  x: number;
  y: number;
}

/** True for the keys that open the menu of the focused item. */
export const isMenuKey = (e: React.KeyboardEvent): boolean =>
  e.key === "ContextMenu" || (e.shiftKey && e.key === "F10");

/**
 * The state of a view's hit menu. `show` aims the hit actions at the entry before the menu is
 * drawn, so the menu's first drawing already knows what they are aimed at. While the view has the
 * keyboard, the hit at its cursor (`cursor`) is what they are aimed at, so a key bound to one of
 * them works on it as the menu does; the view gives `focus` to the element that holds the hits.
 */
export function useHitMenuState(
  onOpen: (entry: WireEntry, newWindow: boolean) => void,
  cursor?: WireEntry
) {
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const [choosing, setChoosing] = useState<WireEntry | null>(null);
  const [focused, setFocused] = useState(false);
  // Read by the focus handlers, which may run before the menu is drawn.
  const menuOpen = useRef(false);
  // Whether this view aimed the hit actions, so that it lets them go when it leaves.
  const aimed = useRef(false);
  const openNow = useRef(onOpen);
  useEffect(() => {
    openNow.current = onOpen;
  });
  const aim = (entry: WireEntry | null) => {
    aimed.current = entry !== null;
    useHitMenu.getState().setCurrent(
      entry && {
        entry,
        open: (e, newWindow) => openNow.current(e, newWindow),
        openWith: setChoosing,
      }
    );
  };
  useEffect(() => {
    if (focused && !menuOpen.current) aim(cursor ?? null);
  }, [focused, cursor]);
  useEffect(
    () => () => {
      if (aimed.current) useHitMenu.getState().setCurrent(null);
    },
    []
  );
  const show = (entry: WireEntry, x: number, y: number) => {
    menuOpen.current = true;
    aim(entry);
    setMenu({ entry, x, y });
  };
  const close = () => {
    menuOpen.current = false;
    aim(null);
    setMenu(null);
  };
  const focus = {
    onFocus: () => setFocused(true),
    onBlur: (e: React.FocusEvent<HTMLElement>) => {
      if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
      setFocused(false);
      if (!menuOpen.current && aimed.current) aim(null);
    },
  };
  const element = (
    <>
      {menu && <ActionMenu sections={hitMenu(menu.entry)} x={menu.x} y={menu.y} onClose={close} />}
      {choosing && <OpenWithDialog entry={choosing} onClose={() => setChoosing(null)} />}
    </>
  );
  return { show, focus, element };
}
