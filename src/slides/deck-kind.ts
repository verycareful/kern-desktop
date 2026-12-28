// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { displayPath, type WirePath } from "../ipc";
import { extensionOf } from "../files/file-type";

// The kinds of file a deck is saved as (kernkraft-pptx `DeckKind`): the ending of the name picks
// the content type that is written.
export const DECK_EXTENSIONS = ["pptx", "pptm", "ppsx", "ppsm", "potx", "potm"] as const;

export const DECK_KINDS_NOTE =
  "The ending of the name sets the kind: .pptx, .pptm (keeps macros), .ppsx or .ppsm (a show), .potx or .potm (a template).";

/** The path an old presentation is offered to be saved at: its own, ending in `.pptx`. */
export function newDeckName(path: WirePath): string {
  return displayPath(path).replace(/\.[^./]*$/, "") + ".pptx";
}

/** The name ends like a deck that can be written. */
export function isDeckPath(path: WirePath): boolean {
  return (DECK_EXTENSIONS as readonly string[]).includes(extensionOf(displayPath(path)));
}
