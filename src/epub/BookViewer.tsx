// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import {
  epubBlocks,
  toWireError,
  type BookBlock,
  type Location,
  type WireError,
  type WirePath,
} from "../ipc";
import { registerDoc } from "../editor/doc-controller";
import { ExternalModificationPrompt, RecreatePrompt, SaveAsDialog } from "../editor/DocPrompts";
import { SaveQuestions } from "../editor/SaveQuestions";
import { errorText } from "../ops/error-text";
import { baseName } from "../ops/labels";
import { LinkPrompt } from "../pdf/LinkPrompt";
import { stepZoom } from "../pdf/page-geometry";
import { useLinkPrompt } from "../pdf/pdf-link-prompt";
import { ReloadPrompt } from "../pdf/PdfPrompts";
import type { Settled } from "../pdf/PdfViewer";
import { currentPlace, notePlace, onFlushPlace, useFilePlace } from "../store/file-places";
import { registerBook } from "./book-controller";
import { followBookLink } from "./book-links";
import { BOOK_VIEW_START, useBookView } from "./book-view";
import { BookPage } from "./BookPage";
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
  useBookDocController(tabId, book);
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
    body = <BookBody key={book.opening} tabId={tabId} book={book} active={active} />;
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

function useBookDocController(tabId: string, book: Book) {
  const latest = useRef(book);
  useLayoutEffect(() => {
    latest.current = book;
  });
  useEffect(() => {
    const ready = () => latest.current.phase === "ready";
    return registerDoc(tabId, {
      save: () => void latest.current.save(),
      askSaveAs: () => latest.current.askSaveAs(),
      canSave: () => {
        const b = latest.current;
        return ready() && !b.readOnly && !b.saving && (b.modified || b.change === "gone");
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
        if (!ready() || !(b.modified || b.change === "gone")) return null;
        return { dirty: b.modified, deleted: b.change === "gone", readOnly: b.readOnly };
      },
      saveForClose: () => latest.current.saveForClose(),
      snapshot: () => null,
      settled: ready,
      setMoving: () => undefined,
      busy: () => latest.current.saving,
      whyNotMovable: () =>
        latest.current.modified
          ? "it has changes that are not saved (save this book before moving it to another window)"
          : null,
    });
  }, [tabId]);
}

type Loaded = { chapter: string; blocks: BookBlock[] } | { chapter: string; failure: string };

/** The first block in view in `box`, by its number; null when nothing can be measured. */
function firstSeen(box: HTMLElement): number | null {
  if (box.clientHeight === 0) return null;
  const top = box.getBoundingClientRect().top;
  for (const element of box.querySelectorAll<HTMLElement>("[data-block]")) {
    if (element.getBoundingClientRect().bottom > top) return Number(element.dataset.block);
  }
  return null;
}

function BookBody({ tabId, book, active }: { tabId: string; book: Book; active: boolean }) {
  const data = book.data!;
  const handle = book.handle!;
  const chapters = data.chapters;
  const patch = useBookView((s) => s.patch);
  const clear = useBookView((s) => s.clear);
  const panel = useBookView((s) => s.byTab[tabId]?.panel ?? BOOK_VIEW_START.panel);
  const zoom = useBookView((s) => s.byTab[tabId]?.zoom ?? BOOK_VIEW_START.zoom);

  // Where the book was left: read once, when this opening of the book is first shown.
  const [left] = useState(() => currentPlace(tabId).book);
  const [current, setCurrent] = useState(() => {
    if (left && chapters.some((c) => c.id === left.chapter)) return left.chapter;
    return (chapters.find((c) => c.linear) ?? chapters[0])?.id ?? "";
  });
  const at = Math.max(
    0,
    chapters.findIndex((c) => c.id === current)
  );
  // The block to bring to the top once the chapter is drawn, and the last one seen there.
  const wanted = useRef<number | null>(left?.chapter === current ? left.block : null);
  const seen = useRef(wanted.current ?? 0);
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    patch(tabId, left ? { zoom: left.zoom } : { zoom: BOOK_VIEW_START.zoom });
  }, [patch, tabId, left]);
  useEffect(() => {
    patch(tabId, { chapter: at, chapters: chapters.length });
  }, [patch, tabId, at, chapters.length]);
  useEffect(() => () => clear(tabId), [clear, tabId]);

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  useEffect(() => {
    let alive = true;
    epubBlocks(handle, current).then(
      (answer) => {
        if (alive) setLoaded({ chapter: current, blocks: answer.blocks });
      },
      (e: unknown) => {
        if (alive) setLoaded({ chapter: current, failure: errorText(toWireError(e)) });
      }
    );
    return () => {
      alive = false;
    };
  }, [handle, current]);
  const shown = loaded?.chapter === current ? loaded : null;
  const blocks = shown && "blocks" in shown ? shown.blocks : null;

  const note = useCallback(() => {
    notePlace(tabId, { book: { chapter: current, block: seen.current, zoom } });
  }, [tabId, current, zoom]);
  const look = useCallback(() => {
    if (!box.current || wanted.current !== null) return;
    const block = firstSeen(box.current);
    if (block === null) return;
    seen.current = block;
    note();
  }, [note]);
  useEffect(() => note(), [note]);
  useEffect(() => onFlushPlace(tabId, look), [tabId, look]);

  // Brings the wanted block to the top, once it is drawn and the tab can be measured. A tab
  // that was hidden gets back the block it showed, as a hidden view loses its scroll.
  useLayoutEffect(() => {
    const view = box.current;
    if (!active || !view || blocks === null) return;
    if (wanted.current === null) {
      if (view.scrollTop !== 0 || seen.current === 0) return;
      wanted.current = seen.current;
    }
    const target = view.querySelector<HTMLElement>(`[data-block="${wanted.current}"]`);
    wanted.current = null;
    if (target && target !== view.querySelector("[data-block]")) target.scrollIntoView();
    else view.scrollTop = 0;
  }, [active, blocks]);
  useEffect(() => {
    if (active) box.current?.focus({ preventScroll: true });
  }, [active]);

  const goTo = useCallback(
    (id: string) => {
      if (id === current) return;
      wanted.current = null;
      seen.current = 0;
      if (box.current) box.current.scrollTop = 0;
      setCurrent(id);
    },
    [current]
  );

  const latest = useRef({ book, at, zoom, panel, goTo, chapters });
  useLayoutEffect(() => {
    latest.current = { book, at, zoom, panel, goTo, chapters };
  });
  useEffect(
    () =>
      registerBook(tabId, {
        zoomIn: () => patch(tabId, { zoom: stepZoom(latest.current.zoom, 1) }),
        zoomOut: () => patch(tabId, { zoom: stepZoom(latest.current.zoom, -1) }),
        zoomReset: () => patch(tabId, { zoom: 1 }),
        step: (direction) => {
          const next = latest.current.chapters[latest.current.at + direction];
          if (next) latest.current.goTo(next.id);
        },
        canStep: (direction) =>
          latest.current.chapters[latest.current.at + direction] !== undefined,
        toggleChapters: () => patch(tabId, { panel: !latest.current.panel }),
        reload: () => latest.current.book.askReload(),
        canReload: () => latest.current.book.phase === "ready",
        canView: () => true,
      }),
    [tabId, patch]
  );

  const follow = (event: MouseEvent | KeyboardEvent) => {
    const link = (event.target as HTMLElement).closest<HTMLElement>("a[data-link]");
    if (!link) return;
    event.preventDefault();
    followBookLink(tabId, link.dataset.link!);
  };

  const before = chapters[at - 1];
  const after = chapters[at + 1];
  const titleOf = (index: number) => chapters[index]?.title || `Chapter ${index + 1}`;
  return (
    <div className="kern-book-body">
      {panel && (
        <nav className="kern-book-chapters" aria-label="Chapters">
          <ol>
            {chapters.map((c, i) => (
              <li key={c.id}>
                <button
                  type="button"
                  aria-current={c.id === current ? "page" : undefined}
                  onClick={() => goTo(c.id)}
                >
                  {titleOf(i)}
                </button>
              </li>
            ))}
          </ol>
        </nav>
      )}
      <div
        ref={box}
        className="kern-book-scroll"
        tabIndex={0}
        onScroll={look}
        onClick={follow}
        onKeyDown={(e) => {
          if (e.key === "Enter") follow(e);
        }}
        data-testid="book-scroll"
      >
        <article
          className="kern-book-page"
          style={{ fontSize: `${zoom}em` }}
          lang={data.language || undefined}
          dir={data.rightToLeft ? "rtl" : "ltr"}
          aria-label={titleOf(at)}
        >
          {shown === null && (
            <p className="kern-book-missing" role="status">
              Reading the chapter…
            </p>
          )}
          {shown && "failure" in shown && (
            <p className="kern-book-missing" role="alert">
              This chapter could not be read: {shown.failure}
            </p>
          )}
          {blocks && <BookPage key={current} handle={handle} blocks={blocks} />}
        </article>
        <div className="kern-book-steps">
          <button
            type="button"
            className="kern-button"
            disabled={!before}
            onClick={() => before && goTo(before.id)}
          >
            Previous chapter
          </button>
          <button
            type="button"
            className="kern-button"
            disabled={!after}
            onClick={() => after && goTo(after.id)}
          >
            Next chapter
          </button>
        </div>
      </div>
    </div>
  );
}
