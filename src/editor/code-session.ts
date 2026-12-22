// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { ChangeSet, Text } from "@codemirror/state";
import { ViewPlugin, type EditorView, type ViewUpdate } from "@codemirror/view";
import {
  codeClose,
  codeEdit,
  codeOpen,
  toWireError,
  type WireCodeChange,
  type WireCodeDocument,
} from "../ipc";

// An editor's text as a document open in kernkraft (code_open), which its colours
// (code-colours.ts) and its syntax check (useSyntaxCheck.ts) both ask about. The text is sent
// once; after that only what changed is sent, just before the next question, so a question costs
// what was edited and not the whole text. The calls go one at a time, since each names the
// revision the one before it gave. When kernkraft and the editor are out of step the text is
// opened again and the question asked once more.

/** Refusals that mean kernkraft's copy of the text cannot be used: the text is opened again. */
const OUT_OF_STEP = new Set(["WrongRevision", "BadChange", "UnknownHandle", "SessionPoisoned"]);

/** The changes of `set` as code_edit takes them: in order, each counted in the text before any. */
export function wireChanges(set: ChangeSet): WireCodeChange[] {
  const out: WireCodeChange[] = [];
  set.iterChanges((from, to, _fromB, _toB, inserted) =>
    out.push({ from, to, text: inserted.toString() })
  );
  return out;
}

/**
 * How often a question is asked while its answer stops short, the first time included. It keeps a
 * text kernkraft cannot get through from being asked about for ever. Reasoned: kernkraft works at
 * most 1.5 s on a question, so three let a text take 4.5 s before it is said to be read in part.
 */
export const MAX_ASKS = 3;

export class CodeSession {
  private document: WireCodeDocument | null = null;
  /** What changed in the editor since the text kernkraft was last sent. */
  private unsent: ChangeSet | null = null;
  /** Settles when the last question asked has its answer. */
  private last: Promise<unknown> = Promise.resolve();
  private gone = false;

  constructor(
    private readonly view: EditorView,
    private readonly language: string
  ) {}

  update(u: ViewUpdate) {
    if (u.docChanged) this.unsent = this.unsent ? this.unsent.compose(u.changes) : u.changes;
  }

  destroy() {
    this.gone = true;
    void this.last.then(() => this.discard());
  }

  /**
   * Asks `question` about `doc` once the questions before it are answered. Null, and nothing is
   * asked, when the editor holds another text by then or is gone.
   */
  ask<T>(doc: Text, question: (handle: number, revision: number) => Promise<T>): Promise<T | null> {
    const answer = this.last.then(async () => {
      try {
        return await this.askNow(doc, question);
      } catch (e) {
        if (!OUT_OF_STEP.has(toWireError(e).kind)) throw e;
        return this.askNow(doc, question);
      }
    });
    this.last = answer.catch(() => undefined);
    return answer;
  }

  private async askNow<T>(
    doc: Text,
    question: (handle: number, revision: number) => Promise<T>
  ): Promise<T | null> {
    if (this.gone || this.view.state.doc !== doc) return null;
    try {
      const { handle, revision } = await this.inStep(doc);
      return await question(handle, revision);
    } catch (e) {
      // After a failed call it is not known what kernkraft holds: the next question opens the
      // text again.
      this.discard();
      throw e;
    }
  }

  /** kernkraft's document, brought to `doc`, the text of the editor. */
  private async inStep(doc: Text): Promise<WireCodeDocument> {
    const changes = this.unsent;
    this.unsent = null;
    if (!this.document) {
      this.document = await codeOpen(this.language, doc.toString());
    } else if (changes) {
      const { handle, revision } = this.document;
      this.document = { handle, revision: await codeEdit(handle, revision, wireChanges(changes)) };
    }
    return this.document;
  }

  private discard() {
    const open = this.document;
    this.document = null;
    // One kernkraft no longer has needs no closing, and its window's end closes any other.
    if (open) codeClose(open.handle).catch(() => undefined);
  }
}

const plugins = new Map<string, ViewPlugin<CodeSession>>();

/** The extension that keeps an editor's text open as a file in kernkraft's language `language`. */
export function codeSession(language: string): ViewPlugin<CodeSession> {
  let found = plugins.get(language);
  if (!found) {
    found = ViewPlugin.define((view) => new CodeSession(view, language));
    plugins.set(language, found);
  }
  return found;
}
