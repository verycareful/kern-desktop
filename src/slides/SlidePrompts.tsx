// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { WirePath } from "../ipc";
import { ExternalModificationPrompt, RecreatePrompt, SaveAsDialog } from "../editor/DocPrompts";
import { ReloadPrompt } from "../pdf/PdfPrompts";
import { DECK_KINDS_NOTE, newDeckName } from "./deck-kind";
import type { Deck } from "./useDeck";

// The question of `deck.prompt`, if there is one: those of a PDF, with a presentation's words.

export function SlidePrompts({ path, deck }: { path: WirePath; deck: Deck }) {
  switch (deck.prompt) {
    case "external":
      return (
        <ExternalModificationPrompt
          path={path}
          holds="slides"
          dirty={deck.modified}
          onReload={deck.reload}
          onOverwrite={() => void deck.overwrite()}
          onSaveAs={deck.askSaveAs}
          onCancel={deck.cancelPrompt}
        />
      );
    case "recreate":
      return (
        <RecreatePrompt
          path={path}
          onRecreate={() => void deck.overwrite()}
          onSaveAs={deck.askSaveAs}
          onCancel={deck.cancelPrompt}
        />
      );
    case "saveAs":
      return (
        <SaveAsDialog
          path={path}
          title={deck.converted && deck.saveAsOnly ? "Save as a new presentation" : undefined}
          suggestion={deck.saveAsOnly ? newDeckName(path, deck.macros) : undefined}
          lossyNote={DECK_KINDS_NOTE}
          save={deck.saveAs}
          onCancel={deck.cancelPrompt}
        />
      );
    case "reload":
      return (
        <ReloadPrompt
          path={path}
          what="presentation"
          onReload={deck.reload}
          onCancel={deck.cancelPrompt}
        />
      );
    case null:
      return null;
  }
}
