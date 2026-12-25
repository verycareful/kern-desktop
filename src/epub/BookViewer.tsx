// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useLayoutEffect, useRef, type MutableRefObject } from "react";
import { type Location, type WireError, type WirePath } from "../ipc";
import { registerDoc } from "../editor/doc-controller";
import { ExternalModificationPrompt, RecreatePrompt, SaveAsDialog } from "../editor/DocPrompts";
import { SaveQuestions } from "../editor/SaveQuestions";
import { errorText } from "../ops/error-text";
import { baseName } from "../ops/labels";
import { LinkPrompt } from "../pdf/LinkPrompt";
import { useLinkPrompt } from "../pdf/pdf-link-prompt";
import { ReloadPrompt } from "../pdf/PdfPrompts";
import type { Settled } from "../pdf/PdfViewer";
import { useFilePlace } from "../store/file-places";
import type { BookSession } from "./book-session";
import { BookBody } from "./BookBody";
import { takeNewBook, useBookView } from "./book-view";
import { BOOK_NAME_NOTE, useBook, type Book } from "./useBook";
import "../pdf/pdf.css";
import "./epub.css";

/** Why a book did not open, in words the person can act on. */
function openFailure(error: WireError): string {
  if (error.kind === "Drm") {
    return "It is protected against copying (DRM), and Kern cannot open protected books.";
  }
  return errorText(error);
}

// An EPUB book as a document tab shows it: the list of chapters and the chapter in view. It
// takes the props of the text editor, so one `DocView` can stand for either.
export function BookViewer(props: {
  tabId: string;
  path: WirePath;
  active: boolean;
  location?: Location;
  registered?: boolean;
  onSettled?: (result: Settled) => void;
}) {
  const { tabId, path, active } = props;
  const settled = useRef(false);
  const onSettled = useRef(props.onSettled);
  useLayoutEffect(() => {
    onSettled.current = props.onSettled;
  });
  const settle = (result: Settled) => {
    if (settled.current) return;
    settled.current = true;
    onSettled.current?.(result);
  };
  const book = useBook(tabId, path, {
    location: props.location,
    registered: props.registered,
    onRegistered: (ok) =>
      settle(
        ok
          ? { ok: true }
          : { ok: false, reason: "the document could not be registered as open in this window" }
      ),
  });
  const placeRead = useFilePlace(tabId, path);
  const session = useRef<BookSession | null>(null);
  const ready = book.phase === "ready";
  useEffect(() => {
    if (ready && takeNewBook(path)) useBookView.getState().patch(tabId, { editing: true });
  }, [ready, path, tabId]);
  useBookDocController(tabId, book, session);
  useEffect(() => {
    if (book.phase === "failed") {
      settle({
        ok: false,
        reason: `${baseName(path)} could not be opened${book.error ? `: ${openFailure(book.error)}` : ""}`,
      });
    }
    // `settle` only reads refs.
  }, [book.phase]); // eslint-disable-line react-hooks/exhaustive-deps
  const linkUrl = useLinkPrompt((s) => s.byTab[tabId]);
  const closeLink = useLinkPrompt((s) => s.close);
  useEffect(() => () => useLinkPrompt.getState().close(tabId), [tabId]);

  const name = baseName(path);
  let body;
  if (book.phase === "opening" || (book.phase === "ready" && !placeRead)) {
    body = (
      <div className="kern-doc-note" role="status" data-testid="book-opening">
        <p>Opening {name}…</p>
      </div>
    );
  } else if (book.phase === "failed") {
    body = (
      <div className="kern-doc-note" role="alert" data-testid="book-failed">
        <p>{name} could not be opened.</p>
        {book.error && <p>{openFailure(book.error)}</p>}
      </div>
    );
  } else {
    // A new opening of the file is a new body: what was read of the earlier one is dropped.
    body = (
      <BookBody key={book.opening} tabId={tabId} book={book} active={active} session={session} />
    );
  }

  return (
    <section
      className="kern-doc-editor kern-book"
      hidden={!active}
      aria-label={`Book viewer for ${name}`}
      data-testid="book-viewer"
      data-tab-id={tabId}
    >
      {book.phase === "ready" && book.change !== "none" && (
        <div
          className="kern-doc-banner"
          role="alert"
          data-testid={book.change === "gone" ? "book-gone" : "book-changed"}
        >
          <p>
            {book.change === "gone"
              ? "This file was moved or deleted on the disk. The book is still shown here."
              : "This file was changed on the disk by another program."}
          </p>
          {book.change === "changed" && (
            <span className="kern-doc-banner-actions">
              <button type="button" className="kern-button" onClick={book.reload}>
                {book.modified ? "Discard my changes and reload" : "Reload"}
              </button>
            </span>
          )}
        </div>
      )}
      {book.phase === "ready" && book.watchError && (
        <div className="kern-doc-banner" role="alert" data-testid="book-watch-banner">
          <p>
            Kern cannot watch the folder of this file, so it will not notice if the file changes or
            is deleted ({errorText(book.watchError)}).
          </p>
        </div>
      )}
      {body}
      {active && book.asks && (
        <SaveQuestions
          noun="book"
          asks={book.asks.questions}
          onSave={book.asks.agree}
          onClose={book.dropAsks}
        />
      )}
      {active && <BookPrompts path={path} book={book} />}
      {active && linkUrl !== undefined && (
        <LinkPrompt url={linkUrl} holder="This book" onClose={() => closeLink(tabId)} />
      )}
    </section>
  );
}

/** The question of `book.prompt`, if there is one. */
function BookPrompts({ path, book }: { path: WirePath; book: Book }) {
  switch (book.prompt) {
    case "external":
      return (
        <ExternalModificationPrompt
          path={path}
          holds="book"
          dirty={book.modified}
          onReload={book.reload}
          onOverwrite={() => void book.overwrite()}
          onSaveAs={book.askSaveAs}
          onCancel={book.cancelPrompt}
        />
      );
    case "recreate":
      return (
        <RecreatePrompt
          path={path}
          onRecreate={() => void book.overwrite()}
          onSaveAs={book.askSaveAs}
          onCancel={book.cancelPrompt}
        />
      );
    case "saveAs":
      return (
        <SaveAsDialog
          path={path}
          lossyNote={BOOK_NAME_NOTE}
          save={book.saveAs}
          onCancel={book.cancelPrompt}
        />
      );
    case "reload":
      return (
        <ReloadPrompt path={path} what="book" onReload={book.reload} onCancel={book.cancelPrompt} />
      );
    case null:
      return null;
  }
}

function useBookDocController(
  tabId: string,
  book: Book,
  session: MutableRefObject<BookSession | null>
) {
  const latest = useRef(book);
  useLayoutEffect(() => {
    latest.current = book;
  });
  useEffect(() => {
    const ready = () => latest.current.phase === "ready";
    // Typing still on its way to the engine is a change too.
    const changed = () => latest.current.modified || (session.current?.changing() ?? false);
    const idle = async () => (await session.current?.idle()) ?? true;
    return registerDoc(tabId, {
      save: () => {
        void idle().then(() => latest.current.save());
      },
      askSaveAs: () => {
        void idle().then(() => latest.current.askSaveAs());
      },
      canSave: () => {
        const b = latest.current;
        return ready() && !b.readOnly && !b.saving && (changed() || b.change === "gone");
      },
      canSaveAs: () => ready() && !latest.current.saving,
      whySaveRefused: () => {
        const b = latest.current;
        if (!ready()) return null;
        if (b.saving) return "A save is already under way.";
        if (b.heldElsewhere) return b.heldElsewhere;
        return b.readOnly
          ? "This book is read-only. Use Save As to keep it in another file."
          : null;
      },
      closeRisk: () => {
        const b = latest.current;
        if (!ready() || !(changed() || b.change === "gone")) return null;
        return { dirty: changed(), deleted: b.change === "gone", readOnly: b.readOnly };
      },
      saveForClose: async () => {
        // Something typed that could not be kept holds the tab open, so it can be seen.
        if (!(await idle())) return false;
        return latest.current.saveForClose();
      },
      snapshot: () => null,
      settled: ready,
      setMoving: () => undefined,
      busy: () => latest.current.saving,
      whyNotMovable: () =>
        changed()
          ? "it has changes that are not saved (save this book before moving it to another window)"
          : null,
    });
  }, [tabId, session]);
}
