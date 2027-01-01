// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import {
  Facet,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
} from "@codemirror/state";
import {
  Decoration,
  EditorView,
  keymap,
  ViewPlugin,
  type DecorationSet,
  type PluginValue,
  type ViewUpdate,
} from "@codemirror/view";
import { misspellings, SPELL_PAUSE_MS, type Spelling } from "./spelling";
import "./spell.css";

// Unknown words underlined in a CodeMirror editor, for Markdown and plain text. The text is
// checked once it has rested: the lines on screen of a plain text, and a Markdown file from its
// start to the last line on screen, since what is code or front matter depends on what is above.
// A mark moves with the text around it, and goes at once when its own word is edited. An answer
// for a text that has changed since is dropped.

export interface EditorSpelling extends Spelling {
  markdown: boolean;
  /** Opens the menu over the word at `from..to`, at a point of the window. */
  onMenu(word: { from: number; to: number; word: string }, x: number, y: number): void;
}

const config = Facet.define<EditorSpelling, EditorSpelling | null>({
  combine: (values) => values[0] ?? null,
});

const setMarks = StateEffect.define<{ from: number; to: number; word: string }[]>();

const markFor = (word: string) =>
  Decoration.mark({ class: "kern-misspelled", attributes: { "data-word": word }, word });

const marks = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, tr) {
    let next = set;
    if (tr.docChanged) {
      // A word that was typed into or against is no longer the word that was checked.
      next = next.update({
        filter: (from, to) => !tr.changes.touchesRange(from, to),
      });
      next = next.map(tr.changes);
    }
    for (const effect of tr.effects) {
      if (!effect.is(setMarks)) continue;
      next = Decoration.set(
        effect.value.map((m) => markFor(m.word).range(m.from, m.to)),
        true
      );
    }
    const now = tr.state.facet(config);
    if (now !== tr.startState.facet(config)) {
      next = now?.on
        ? next.update({ filter: (_f, _t, deco) => !now.ignored.has(deco.spec.word as string) })
        : Decoration.none;
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/** The mark over `pos`, if any. */
function markAt(
  state: EditorState,
  pos: number
): { from: number; to: number; word: string } | null {
  let found: { from: number; to: number; word: string } | null = null;
  state.field(marks).between(pos, pos, (from, to, deco) => {
    found = { from, to, word: deco.spec.word as string };
  });
  return found;
}

/** The text to check: whole lines around what is on screen, from the start for Markdown. */
function span(view: EditorView, markdown: boolean): { from: number; to: number } {
  const { doc } = view.state;
  return {
    from: markdown ? 0 : doc.lineAt(view.viewport.from).from,
    to: doc.lineAt(view.viewport.to).to,
  };
}

class Checker implements PluginValue {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private asked = 0;

  constructor(private readonly view: EditorView) {
    this.later(0);
  }

  update(u: ViewUpdate) {
    const now = u.state.facet(config);
    const before = u.startState.facet(config);
    const settings =
      now?.on !== before?.on ||
      now?.language !== before?.language ||
      now?.markdown !== before?.markdown ||
      now?.words !== before?.words ||
      now?.ignored !== before?.ignored;
    if (settings) this.later(0);
    else if (u.docChanged || u.viewportChanged) this.later(SPELL_PAUSE_MS);
  }

  destroy() {
    this.asked += 1;
    if (this.timer !== null) clearTimeout(this.timer);
  }

  private later(ms: number) {
    this.asked += 1;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.check(), ms);
  }

  private async check() {
    const settings = this.view.state.facet(config);
    if (!settings?.on) return;
    const asked = this.asked;
    const { doc } = this.view.state;
    const { from, to } = span(this.view, settings.markdown);
    const found = await misspellings(
      doc.sliceString(from, to),
      settings.language,
      settings.markdown
    );
    // The text or the settings changed meanwhile: another check is on its way.
    if (asked !== this.asked || this.view.state.doc !== doc) return;
    this.view.dispatch({
      effects: setMarks.of(
        found
          .filter((m) => !settings.ignored.has(m.word))
          .map((m) => ({ from: from + m.from, to: from + m.to, word: m.word }))
      ),
    });
  }
}

const checker = ViewPlugin.fromClass(Checker);

/** Opens the menu over the mark at `pos`, under it unless a point is given; false where none is. */
function openAt(view: EditorView, pos: number, at?: { x: number; y: number }): boolean {
  const mark = markAt(view.state, pos);
  const settings = view.state.facet(config);
  if (!mark || !settings) return false;
  const under = at ?? view.coordsAtPos(mark.from) ?? { left: 0, bottom: 0 };
  if ("x" in under) settings.onMenu(mark, under.x, under.y);
  else settings.onMenu(mark, under.left, under.bottom);
  return true;
}

const fromKeyboard = (view: EditorView) => openAt(view, view.state.selection.main.head);

const opening: Extension = [
  EditorView.domEventHandlers({
    contextmenu(event, view) {
      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
      if (pos === null || !openAt(view, pos, { x: event.clientX, y: event.clientY })) return false;
      event.preventDefault();
      return true;
    },
  }),
  keymap.of([
    { key: "Shift-F10", run: fromKeyboard },
    { key: "ContextMenu", run: fromKeyboard },
  ]),
];

/** The spelling of an editor under `settings`; reconfigure with new settings when they change. */
export function spellingExtension(settings: EditorSpelling): Extension {
  return [config.of(settings), marks, checker, opening];
}
