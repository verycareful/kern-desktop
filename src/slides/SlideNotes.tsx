// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useRef, useState } from "react";
import { SpelledTextarea } from "../spell/SpelledTextarea";
import { SpellDocument } from "../spell/spelling";
import type { TextSession } from "./text-session";

// The speaker notes of the slide in view, typed in the pane under it. They go to the deck when
// the typing rests, when the box is left and ahead of anything else done to the deck, so that
// no save or undo runs without them. The deck keeps them as plain text.

/**
 * What a text box can hold that XML cannot, or that the engine refuses: the other line breaks
 * become a line feed, and the other control characters are left out.
 */
function writable(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\u000b")
    .join("\n")
    .replace(/\p{Cc}|\ufffe|\uffff/gu, (c) => (c === "\t" || c === "\n" ? c : ""));
}

export function SlideNotes(props: {
  tabId: string;
  slide: number;
  /** As the deck has them; absent until the slide is read. */
  notes: string | undefined;
  readOnly: boolean;
  session: TextSession;
}) {
  const { tabId, slide, notes, readOnly, session } = props;
  const field = useRef<HTMLTextAreaElement>(null);
  const [typing, setTyping] = useState(false);
  const [seen, setSeen] = useState<string | undefined>(undefined);
  const [draft, setDraft] = useState("");
  // What the deck says now takes the box's text, except under the person's hands: an answer to
  // what was sent a moment ago would take back what they typed since.
  if (notes !== seen) {
    setSeen(notes);
    if (notes !== undefined && (!typing || seen === undefined)) setDraft(notes);
  }
  useEffect(() => () => session.flushNotes(), [session]);
  const locked = readOnly || notes === undefined;
  return (
    <aside className="kern-slide-notes" data-testid="slide-notes">
      <SpellDocument.Provider value={tabId}>
        <SpelledTextarea
          field={field}
          className="kern-slide-notes-box"
          aria-label="Speaker notes"
          placeholder={notes === undefined ? "" : "This slide has no notes."}
          readOnly={locked}
          value={draft}
          onValue={(value) => {
            const text = writable(value);
            setDraft(text);
            session.typeNotes(slide, text);
          }}
          onFocus={() => setTyping(true)}
          onBlur={() => {
            setTyping(false);
            session.flushNotes();
          }}
        />
      </SpellDocument.Provider>
      {typing && !locked && (
        <p className="kern-slide-notes-hint">
          Notes are kept as plain text: changing them drops bold, lists, links and fields they held.
        </p>
      )}
    </aside>
  );
}
