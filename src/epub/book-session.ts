// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import {
  epubEdit,
  epubRedo,
  epubReplace,
  epubUndo,
  toWireError,
  type BookChanged,
  type BookHandle,
  type BookMatch,
  type BookOp,
} from "../ipc";
import { errorText } from "../ops/error-text";

// What is typed and done to one open book, sent to the engine one request at a time and in the
// order it was made. Typing is sent at once; what is typed in a block while a request is under
// way goes as that block's text after it (the engine joins typing into one step of undo).

export interface SessionHooks {
  /** A change was made. */
  changed(answer: BookChanged): void;
  /** The engine refused what was typed in `chapter`, so the page shows what it does not hold. */
  lost(chapter: string, why: string): void;
  /** The engine refused an operation. */
  refused(why: string): void;
}

export class BookSession {
  private chain: Promise<void> = Promise.resolve();
  private typing = new Map<string, { chapter: string; block: number; text: string }>();
  private busy = 0;
  private losses = 0;

  constructor(
    private readonly handle: BookHandle,
    private readonly hooks: SessionHooks
  ) {}

  private queue(task: () => Promise<void>): Promise<void> {
    this.busy += 1;
    this.chain = this.chain.then(task).finally(() => {
      this.busy -= 1;
    });
    return this.chain;
  }

  /** Something is on its way to the engine. */
  changing(): boolean {
    return this.busy > 0;
  }

  /** The text of a block as it is on the page now. */
  typed(chapter: string, block: number, text: string): void {
    const sending = this.typing.size > 0;
    this.typing.set(`${block}/${chapter}`, { chapter, block, text });
    if (!sending) void this.queue(() => this.send());
  }

  private async send(): Promise<void> {
    const batch = [...this.typing.values()];
    this.typing.clear();
    for (const { chapter, block, text } of batch) {
      try {
        this.hooks.changed(await epubEdit(this.handle, { type: "setText", chapter, block, text }));
      } catch (e) {
        this.losses += 1;
        this.hooks.lost(chapter, errorText(toWireError(e)));
      }
    }
  }

  private run(request: () => Promise<BookChanged>): Promise<BookChanged | null> {
    let answer: BookChanged | null = null;
    return this.queue(async () => {
      try {
        answer = await request();
        this.hooks.changed(answer);
      } catch (e) {
        this.hooks.refused(errorText(toWireError(e)));
      }
    }).then(() => answer);
  }

  /** Does `op` after what was typed before it; null when the engine refused. */
  edit(op: BookOp): Promise<BookChanged | null> {
    return this.run(() => epubEdit(this.handle, op));
  }

  /** Puts `text` in the place of each of `matches`. */
  replace(matches: BookMatch[], text: string): Promise<BookChanged | null> {
    return this.run(() => epubReplace(this.handle, matches, text));
  }

  undo(): Promise<BookChanged | null> {
    return this.run(() => epubUndo(this.handle));
  }

  redo(): Promise<BookChanged | null> {
    return this.run(() => epubRedo(this.handle));
  }

  /** Waits for everything made so far; false when something typed meanwhile was not kept. */
  async idle(): Promise<boolean> {
    const before = this.losses;
    let waited: Promise<void> | null = null;
    while (waited !== this.chain) {
      waited = this.chain;
      await waited;
    }
    return this.losses === before;
  }
}
