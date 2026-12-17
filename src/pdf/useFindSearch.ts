// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useRef } from "react";
import { toWireError } from "../ipc";
import { errorText } from "../ops/error-text";
import { cancelFind, findAll } from "./find";
import { nextJobId } from "./jobs";
import { pdfController } from "./pdf-controller";
import { usePdfFind } from "./pdf-find";
import { usePdfSelection } from "./pdf-selection";
import { usePdfView } from "./pdf-view";
import type { PdfDoc } from "./usePdfDoc";

// What the search of a tab has read: for which question, in which document, and for each page
// the revision it was read at (-1 for a page not read yet).
interface Read {
  question: string;
  handle: number;
  readAt: number[];
}

// The pages of `read` to read again for `question` in the document as it is now: the pages an
// edit changed since they were read, and the pages not read yet. Null when nothing can be kept
// (another question, another document, or a different number of pages, which moves every page).
function pagesToReadAgain(
  read: Read | null,
  question: string,
  handle: number,
  pages: number,
  pageRevisions: readonly number[]
): number[] | null {
  if (!read || read.question !== question || read.handle !== handle) return null;
  if (read.readAt.length !== pages) return null;
  return read.readAt.flatMap((at, page) => ((pageRevisions[page] ?? 0) > at ? [page] : []));
}

// Runs the search of a PDF tab while its find bar is open: a new question or a change of the two
// options stops the search in flight and searches the whole document, an edit reads again only
// the pages it changed (and the pages a stopped search had not read), and the page of the current
// match is brought into view. Mounted by the viewer for as long as the tab is open.
export function useFindSearch(tabId: string, doc: PdfDoc): void {
  const find = usePdfFind((s) => s.byTab[tabId]);
  const open = find?.open ?? false;
  const query = find?.query ?? "";
  const caseSensitive = find?.caseSensitive ?? false;
  const wholeWord = find?.wholeWord ?? false;
  const { handle, revision, phase } = doc;
  const docNow = useRef(doc);
  useEffect(() => {
    docNow.current = doc;
  });
  const read = useRef<Read | null>(null);

  useEffect(() => {
    const store = usePdfFind.getState();
    if (!open || query.trim() === "" || handle === undefined || phase !== "ready") {
      read.current = null;
      store.reset(tabId);
      return;
    }
    const now = docNow.current;
    const question = JSON.stringify([tabId, query, caseSensitive, wholeWord]);
    const again = pagesToReadAgain(read.current, question, handle, now.pages, now.pageRevisions);
    if (again?.length === 0) {
      // Every page is read at its current revision; a search stopped after its last page did not
      // get to say it was over.
      store.finish(tabId, null);
      return;
    }
    if (again) {
      store.resume(tabId);
    } else {
      read.current = { question, handle, readAt: Array.from({ length: now.pages }, () => -1) };
      store.reset(tabId);
      store.begin(tabId);
    }
    const readAt = read.current!.readAt;
    let live = true;
    const job = nextJobId();
    const shown = usePdfView.getState().byTab[tabId]?.page ?? 0;
    findAll(
      now,
      query,
      { caseSensitive, wholeWord, from: shown, ...(again ? { only: again } : {}) },
      (page, matches) => {
        if (!live) return;
        readAt[page] = revision;
        usePdfFind.getState().report(tabId, page, matches);
      },
      job
    ).then(
      () => {
        if (live) usePdfFind.getState().finish(tabId, null);
      },
      (e: unknown) => {
        if (live) usePdfFind.getState().finish(tabId, errorText(toWireError(e)));
      }
    );
    return () => {
      live = false;
      void cancelFind(job);
    };
    // An edit to the document (its revision) reads its changed pages again.
  }, [tabId, open, query, caseSensitive, wholeWord, handle, revision, phase]);

  // The current match is brought into view when it changes.
  const current = find?.current ?? null;
  const rects = current ? find?.hits[current.page]?.[current.index]?.rects : undefined;
  const top = rects?.[0]?.[1];
  useEffect(() => {
    if (!current || top === undefined) return;
    pdfController(tabId)?.goToPage(current.page, top);
    // The view follows the match, not the other matches of the page.
  }, [tabId, current?.page, current?.index, top]); // eslint-disable-line react-hooks/exhaustive-deps

  // Search for the selected text opens the bar with it.
  const request = usePdfSelection((s) => s.searches[tabId]);
  const seen = useRef(request?.seq ?? 0);
  useEffect(() => {
    if (!request || request.seq === seen.current) return;
    seen.current = request.seq;
    // A line break or a run of blanks in the selection is one blank in the question.
    usePdfFind.getState().open(tabId, request.text.replace(/\s+/g, " ").trim());
  }, [request, tabId]);

  useEffect(() => () => usePdfFind.getState().forget(tabId), [tabId]);
}
