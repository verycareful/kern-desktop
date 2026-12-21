// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { RangeSetBuilder, type Extension } from "@codemirror/state";
import {
  Decoration,
  ViewPlugin,
  type DecorationSet,
  type EditorView,
  type ViewUpdate,
} from "@codemirror/view";
import { codeHighlight, type WireSpan } from "../ipc";

// Colours for a code file, from kernkraft (code_highlight). The editor asks for the part of the
// text on screen and a margin around it, once the text has rested for COLOUR_PAUSE_MS after an
// edit or a scroll; between an edit and its answer the old colours move with the text. An answer
// for text or a view that has changed since it was asked for is dropped, and a call that fails
// keeps the colours already shown. Each class is styled as `tok-<class>` in editor.css.

/** How long the text must rest after an edit or a scroll before it is coloured again. */
export const COLOUR_PAUSE_MS = 120;

/** How far past each end of the visible text, in UTF-16 code units, the colours reach. */
export const COLOUR_MARGIN = 2000;

const marks = new Map<string, Decoration>();

function mark(cls: string): Decoration {
  let found = marks.get(cls);
  if (!found) {
    found = Decoration.mark({ class: `tok-${cls}` });
    marks.set(cls, found);
  }
  return found;
}

/** `spans`, in order and not overlapping, as decorations of a text `length` units long. */
export function spanDecorations(spans: readonly WireSpan[], length: number): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  for (const s of spans) {
    const from = Math.min(s.start, length);
    const to = Math.min(s.end, length);
    if (to > from) builder.add(from, to, mark(s.class));
  }
  return builder.finish();
}

/** The colouring of a file in kernkraft's language `language`. */
export function codeColours(language: string, highlight = codeHighlight): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet = Decoration.none;
      private timer: ReturnType<typeof setTimeout> | undefined;
      private asked = 0;
      private gone = false;

      constructor(readonly view: EditorView) {
        this.schedule(0);
      }

      update(u: ViewUpdate) {
        if (u.docChanged) this.decorations = this.decorations.map(u.changes);
        if (u.docChanged || u.viewportChanged) this.schedule(COLOUR_PAUSE_MS);
      }

      destroy() {
        this.gone = true;
        clearTimeout(this.timer);
      }

      private schedule(ms: number) {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => void this.ask(), ms);
      }

      private async ask() {
        const ask = ++this.asked;
        const doc = this.view.state.doc;
        const { from, to } = this.view.viewport;
        let spans: WireSpan[];
        try {
          spans = await highlight(
            language,
            doc.toString(),
            Math.max(0, from - COLOUR_MARGIN),
            Math.min(doc.length, to + COLOUR_MARGIN)
          );
        } catch {
          return;
        }
        if (this.gone || ask !== this.asked || this.view.state.doc !== doc) return;
        this.decorations = spanDecorations(spans, doc.length);
        this.view.dispatch({});
      }
    },
    { decorations: (p) => p.decorations }
  );
}
