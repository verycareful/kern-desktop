// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { createPortal } from "react-dom";
import { ActionMenu, type MenuSection } from "../keys/ActionMenu";

import { SPELL_MENU_ATTR } from "./spelling";

export interface SpellMenuAt {
  x: number;
  y: number;
  sections: MenuSection[];
}

// The menu over an unknown word, at the end of the page so that no box or turned page clips or
// moves it. Escape is kept from the box it was opened in, which would take it as its own.
export function SpellMenu(props: { at: SpellMenuAt; onClose(): void }) {
  const { at, onClose } = props;
  return createPortal(
    <div
      {...{ [SPELL_MENU_ATTR]: true }}
      // React carries a press or a click on to whatever the menu was opened from.
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
    >
      <ActionMenu sections={at.sections} x={at.x} y={at.y} onClose={onClose} />
    </div>,
    document.body
  );
}
