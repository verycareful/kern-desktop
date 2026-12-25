// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useRef, useState } from "react";
import { epubFind, toWireError, type BookChapter, type BookHandle, type BookMatch } from "../ipc";
import { errorText } from "../ops/error-text";
import type { FindQuestion } from "./BookFindBar";
import type { BookSession } from "./book-session";

// Find and replace through the whole book. The engine searches it anew at each step, so what was
// typed since the last one is found too.

const START: FindQuestion = { query: "", replacement: "", matchCase: false, wholeWord: false };

const keyOf = (q: FindQuestion) => JSON.stringify([q.query, q.matchCase, q.wholeWord]);

export interface BookFind {
  /** Null while the bar is closed. */
  bar: { replacing: boolean; focus: number } | null;
  question: FindQuestion;
  status: string;
  /** The match in view. */
  match: BookMatch | null;
  open(replacing: boolean): void;
  close(): void;
  change(part: Partial<FindQuestion>): void;
  step(direction: 1 | -1): void;
  replace(all: boolean): void;
}

export function useBookFind(props: {
  handle: BookHandle;
  session: BookSession;
  chapters: readonly BookChapter[];
  /** The chapter in view. */
  current: string;
  /** Brings a match into view. */
  show(match: BookMatch): void;
  /** Puts the replacement over `matches` and shows the change. */
  put(matches: BookMatch[], text: string): Promise<boolean>;
}): BookFind {
  const { handle, session, chapters, current } = props;
  const [bar, setBar] = useState<BookFind["bar"]>(null);
  const [question, setQuestion] = useState(START);
  const [status, setStatus] = useState("");
  const [match, setMatch] = useState<BookMatch | null>(null);
  // The match in view, among those of the last search of one question.
  const last = useRef<{ key: string; at: number }>({ key: "", at: -1 });

  const search = async (): Promise<BookMatch[]> => {
    await session.idle();
    return (await epubFind(handle, question.query, question.matchCase, question.wholeWord)).matches;
  };
  const said = (e: unknown) => setStatus(errorText(toWireError(e)));

  /** Shows the match at `at`, going round at either end, or says there is none. */
  const showAt = (matches: BookMatch[], at: number) => {
    if (matches.length === 0) {
      last.current = { key: keyOf(question), at: -1 };
      setMatch(null);
      setStatus("No matches");
      return;
    }
    const index = ((at % matches.length) + matches.length) % matches.length;
    last.current = { key: keyOf(question), at: index };
    setStatus(`${index + 1} of ${matches.length}`);
    setMatch(matches[index]!);
    props.show(matches[index]!);
  };

  /** The first match in the chapter in view or after it. */
  const firstFrom = (matches: BookMatch[]) => {
    const place = new Map(chapters.map((c, i) => [c.id, i]));
    const here = place.get(current) ?? 0;
    const at = matches.findIndex((m) => (place.get(m.chapter) ?? -1) >= here);
    return at < 0 ? 0 : at;
  };

  const step = (direction: 1 | -1) => {
    if (question.query === "") return;
    search().then((matches) => {
      const seen = last.current.key === keyOf(question) && last.current.at >= 0;
      showAt(matches, seen ? last.current.at + direction : firstFrom(matches));
    }, said);
  };

  const replace = (all: boolean) => {
    if (question.query === "") return;
    search().then(async (matches) => {
      if (all) {
        if (matches.length === 0) return showAt(matches, 0);
        if (!(await props.put(matches, question.replacement))) return;
        setMatch(null);
        setStatus(`Replaced ${matches.length}`);
        return;
      }
      // Only the match the person sees is replaced; with none in view, one is shown first.
      const seen = last.current.key === keyOf(question) && last.current.at >= 0;
      const at = seen ? last.current.at : -1;
      const shown = matches[at];
      if (!shown) return showAt(matches, firstFrom(matches));
      if (!(await props.put([shown], question.replacement))) return;
      showAt(await search(), at);
    }, said);
  };

  return {
    bar,
    question,
    status,
    match,
    open: (replacing) => setBar((old) => ({ replacing, focus: (old?.focus ?? 0) + 1 })),
    close: () => {
      setBar(null);
      setMatch(null);
      setStatus("");
      last.current = { key: "", at: -1 };
    },
    change: (part) => {
      setQuestion((q) => ({ ...q, ...part }));
      if (part.replacement === undefined) {
        setMatch(null);
        setStatus("");
      }
    },
    step,
    replace,
  };
}
