// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { Facet, type Extension, type Range } from "@codemirror/state";
import {
  Decoration,
  ViewPlugin,
  type DecorationSet,
  type EditorView,
  type ViewUpdate,
} from "@codemirror/view";
import { codeHighlight, toWireError, type WireError, type WireSpan } from "../ipc";
import { codeSession, MAX_ASKS, type CodeSession } from "./code-session";

// Colours for a code file, from kernkraft (code_highlight, asked through code-session.ts). The
// editor asks for the text on screen and a margin around it, and keeps what each answer coloured:
// scrolling within that stretch asks nothing, and scrolling past it asks at once for the new part
// while the colours already shown stay. After an edit it asks again once the text has rested for
// COLOUR_PAUSE_MS; until then the old colours move with the text. At most one call is in flight:
// an ask while one runs waits for it and then asks once for where the view is by then. An answer
// for text that has changed since it was asked for is dropped, and a call that fails keeps the
// colours already shown and is told to `colourOutcome`. A text longer than kernkraft colours
// (MAX_CODE_UNITS) is left plain and never sent. Each class is styled as `tok-<class>` in
// editor.css.

/**
 * How long the text must rest after an edit before it is coloured again, so that keys pressed in
 * quick succession cost one call and not one each. Reasoned, not measured: the shortest of the
 * editor's pauses, as a new word without its colour is what a typist looks at.
 */
export const COLOUR_PAUSE_MS = 120;

/**
 * The least distance past each end of the visible text, in UTF-16 code units, that the colours
 * reach; a view taller than that reaches two of its own heights. It keeps a short view, which two
 * heights would give little, from asking at every few lines of a scroll. Reasoned, not measured:
 * 2,000 is 25 lines of 80 characters.
 */
export const COLOUR_MARGIN = 2000;

/** The longest text kernkraft colours, in UTF-16 code units (kernkraft-code's MAX_CODE_UNITS). */
export const MAX_CODE_UNITS = 1_000_000;

const marks = new Map<string, Decoration>();

function mark(cls: string): Decoration {
  let found = marks.get(cls);
  if (!found) {
    found = Decoration.mark({ class: `tok-${cls}` });
    marks.set(cls, found);
  }
  return found;
}

/**
 * `spans` as decoration ranges in a text `length` units long: cut to the text, empty ones and any
 * that would overlap the one before left out, so a broken answer cannot throw.
 */
export function spanRanges(spans: readonly WireSpan[], length: number) {
  const out = [];
  let end = 0;
  for (const s of spans) {
    const from = Math.max(Math.min(s.start, length), end);
    const to = Math.min(s.end, length);
    if (to > from) {
      out.push(mark(s.class).range(from, to));
      end = to;
    }
  }
  return out;
}

/** `spans` as a decoration set of a text `length` units long. */
export function spanDecorations(spans: readonly WireSpan[], length: number): DecorationSet {
  return Decoration.set(spanRanges(spans, length));
}

/**
 * `shown` with the stretch `lo` to `hi` replaced by `spans`, kernkraft's answer for it. A mark that
 * reaches past either end keeps its part outside the stretch: a comment that opened above the
 * stretch stays coloured there, since the answer is cut to the stretch.
 */
export function mergeColours(
  shown: DecorationSet,
  lo: number,
  hi: number,
  spans: readonly WireSpan[],
  length: number
): DecorationSet {
  const outside: Range<Decoration>[] = [];
  shown.between(lo, hi, (from, to, value) => {
    if (from < lo) outside.push(value.range(from, Math.min(to, lo)));
    if (to > hi) outside.push(value.range(Math.max(from, hi), to));
  });
  return shown.update({
    filterFrom: lo,
    filterTo: hi,
    filter: () => false,
    add: [...outside, ...spanRanges(spans, length)],
    sort: true,
  });
}

/** Why a text is not coloured as it should be: a call failed, or only part could be read. */
export type ColourProblem = WireError | "partial";

/** Told how each colour call ended: with what went wrong, or null when it worked. */
export const colourOutcome = Facet.define<(problem: ColourProblem | null) => void>();

/** One extension per language, so a reconfigure keeps the same plugins. */
const made = new Map<string, Extension>();

/** The colouring of a file in kernkraft's language `language`. */
export function codeColours(language: string): Extension {
  let found = made.get(language);
  if (!found) {
    const session = codeSession(language);
    found = [session, colourPlugin((view) => view.plugin(session))];
    made.set(language, found);
  }
  return found;
}

function colourPlugin(sessionOf: (view: EditorView) => CodeSession | null): Extension {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet = Decoration.none;
      /** The stretch the shown colours were asked for, mapped through edits since. */
      private covered: { from: number; to: number } | null = null;
      /** The text changed since the shown colours were asked for: outside the next answer they
       * may be stale (a comment opened above them), so they stop counting as covered. */
      private edited = false;
      private timer: ReturnType<typeof setTimeout> | undefined;
      private running = false;
      /** Answers in a row that stopped short, for the text as it is. */
      private short = 0;
      private again = false;
      private gone = false;

      constructor(readonly view: EditorView) {
        this.schedule(0);
      }

      update(u: ViewUpdate) {
        if (u.docChanged) {
          this.decorations = this.decorations.map(u.changes);
          this.edited = true;
          this.short = 0;
          if (this.covered) {
            this.covered = {
              from: u.changes.mapPos(this.covered.from, 1),
              to: u.changes.mapPos(this.covered.to, -1),
            };
          }
          this.schedule(COLOUR_PAUSE_MS);
        } else if (u.viewportChanged && !this.shows(u.view.viewport)) {
          this.schedule(0);
        }
      }

      destroy() {
        this.gone = true;
        clearTimeout(this.timer);
      }

      private shows(range: { from: number; to: number }): boolean {
        return (
          this.covered !== null && this.covered.from <= range.from && this.covered.to >= range.to
        );
      }

      private schedule(ms: number) {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => void this.ask(), ms);
      }

      private async ask() {
        if (this.gone) return;
        if (this.running) {
          this.again = true;
          return;
        }
        const doc = this.view.state.doc;
        if (doc.length > MAX_CODE_UNITS) {
          this.decorations = Decoration.none;
          this.covered = null;
          return;
        }
        const { from, to } = this.view.viewport;
        // At least two screens either side, so scrolling through prose, where a screen holds
        // many thousand characters, asks again only every few screens.
        const margin = Math.max(COLOUR_MARGIN, 2 * (to - from));
        const lo = Math.max(0, from - margin);
        const hi = Math.min(doc.length, to + margin);
        const edited = this.edited;
        this.edited = false;
        this.running = true;
        const tell = (problem: ColourProblem | null) =>
          this.view.state.facet(colourOutcome).forEach((told) => told(problem));
        try {
          const found = await sessionOf(this.view)?.ask(doc, (handle, revision) =>
            codeHighlight(handle, revision, lo, hi)
          );
          if (this.gone) return;
          if (!found || this.view.state.doc !== doc) return;
          const { spans, complete } = found;
          // Past the last colour of an answer that stopped short, those shown already stand.
          const read = complete ? hi : (spans[spans.length - 1]?.end ?? lo);
          this.decorations = mergeColours(this.decorations, lo, read, spans, doc.length);
          this.short = complete ? 0 : this.short + 1;
          if (this.short > 0 && this.short < MAX_ASKS) {
            this.edited ||= edited;
            this.again = true;
            this.view.dispatch({});
            return;
          }
          tell(complete ? null : "partial");
          this.short = 0;
          const was = edited ? null : this.covered;
          this.covered =
            was && was.from <= hi && was.to >= lo
              ? { from: Math.min(was.from, lo), to: Math.max(was.to, hi) }
              : { from: lo, to: hi };
          this.view.dispatch({});
        } catch (e) {
          // The colours already shown stand, and what was not coloured is asked for again.
          this.edited ||= edited;
          if (!this.gone) tell(toWireError(e));
        } finally {
          this.running = false;
          if (!this.gone && (this.again || this.view.state.doc !== doc)) {
            this.again = false;
            this.schedule(this.view.state.doc !== doc ? COLOUR_PAUSE_MS : 0);
          }
        }
      }
    },
    { decorations: (p) => p.decorations }
  );
}
