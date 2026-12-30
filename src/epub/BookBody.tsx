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
  type MutableRefObject,
} from "react";
import {
  epubBlocks,
  toWireError,
  type BookBlock,
  type BookChapter,
  type BookChanged,
  type BookMatch,
  type BookStyle,
} from "../ipc";
import type { MenuSection } from "../keys/ActionMenu";
import { errorText } from "../ops/error-text";
import { useOps } from "../ops/useOps";
import { stepZoom } from "../pdf/page-geometry";
import { spellSections } from "../spell/spelling";
import { BOOK_KEYS_ATTR } from "../keys/file-keys";
import { currentPlace, notePlace, onFlushPlace } from "../store/file-places";
import { registerBook } from "./book-controller";
import { followBookLink, placeInBook } from "./book-links";
import { BookSession } from "./book-session";
import { allStyled, picked, rangeIn, select, textOf } from "./book-text";
import { BOOK_VIEW_START, useBookView } from "./book-view";
import { BookFindBar } from "./BookFindBar";
import { BookMarks, type Mark } from "./BookMarks";
import { BookMenu } from "./BookMenu";
import { BookPage } from "./BookPage";
import { BookDetailsDialog } from "./BookDetailsDialog";
import { ChapterDialog } from "./ChapterDialog";
import type { Book } from "./useBook";
import { useBookFind } from "./useBookFind";
import { useBookSpelling, type Misspelling } from "./useBookSpelling";

// The open book: the list of chapters, and the chapter in view, to read or to type in.

/** The text of a block, and a stretch of it. */
interface Place {
  block: number;
  from: number;
  to: number;
}

type Loaded = { chapter: string; version: number } & (
  { blocks: BookBlock[] } | { failure: string }
);

const say = (text: string) => useOps.getState().notify(text);

/** The first block in view in `box`, by its number; null when nothing can be measured. */
function firstSeen(box: HTMLElement): number | null {
  if (box.clientHeight === 0) return null;
  const top = box.getBoundingClientRect().top;
  for (const element of box.querySelectorAll<HTMLElement>("[data-block]")) {
    if (element.getBoundingClientRect().bottom > top) return Number(element.dataset.block);
  }
  return null;
}

const editableBlock = (root: HTMLElement, block: number) =>
  root.querySelector<HTMLElement>(`[data-block="${block}"][contenteditable]`);

export function BookBody(props: {
  tabId: string;
  book: Book;
  active: boolean;
  session: MutableRefObject<BookSession | null>;
}) {
  const { tabId, book, active } = props;
  const data = book.data!;
  const handle = book.handle!;
  const chapters = data.chapters;
  const patch = useBookView((s) => s.patch);
  const clear = useBookView((s) => s.clear);
  const panel = useBookView((s) => s.byTab[tabId]?.panel ?? BOOK_VIEW_START.panel);
  const zoom = useBookView((s) => s.byTab[tabId]?.zoom ?? BOOK_VIEW_START.zoom);
  const asked = useBookView((s) => s.byTab[tabId]?.editing ?? BOOK_VIEW_START.editing);
  const editing = asked && !book.readOnly;

  // Where the book was left: read once, when this opening of the book is first shown.
  const [left] = useState(() => currentPlace(tabId).book);
  const [current, setCurrent] = useState(() => {
    if (left && chapters.some((c) => c.id === left.chapter)) return left.chapter;
    return (chapters.find((c) => c.linear) ?? chapters[0])?.id ?? "";
  });
  // Counts the changes to what the chapter holds, so it is read again after each.
  const [version, setVersion] = useState(0);
  const at = Math.max(
    0,
    chapters.findIndex((c) => c.id === current)
  );
  // The block to bring to the top once the chapter is drawn, and the last one seen there.
  const wanted = useRef<number | null>(left?.chapter === current ? left.block : null);
  const seen = useRef(wanted.current ?? 0);
  // The id a link or a line of the contents leads to, until its chapter is drawn.
  const wantedAnchor = useRef<string | null>(null);
  // Where the caret goes once the chapter is drawn again, and where it was last.
  const caret = useRef<Place | null>(null);
  const last = useRef<Place | null>(null);
  // Set while an operation is under way and the page does not show its result yet: what is
  // typed then would be attributed to blocks that are numbered anew.
  const locked = useRef(false);
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    patch(tabId, left ? { zoom: left.zoom } : { zoom: BOOK_VIEW_START.zoom });
  }, [patch, tabId, left]);
  useEffect(() => {
    patch(tabId, { chapter: at, chapters: chapters.length });
  }, [patch, tabId, at, chapters.length]);
  useEffect(() => () => clear(tabId), [clear, tabId]);

  const update = book.update;
  const [session] = useState(
    () =>
      new BookSession(handle, {
        changed: (answer: BookChanged) =>
          update(
            (d) => ({
              ...d,
              title: answer.title ?? d.title,
              authors: answer.authors ?? d.authors,
              language: answer.language ?? d.language,
              rightToLeft: answer.rightToLeft ?? d.rightToLeft,
              chapters: answer.chapterList ?? d.chapters,
              contents: answer.contents ?? d.contents,
              canUndo: answer.canUndo,
              canRedo: answer.canRedo,
            }),
            answer.modified
          ),
        lost: (_chapter, why) => {
          say(`What you typed was not kept: ${why}`);
          setVersion((v) => v + 1);
        },
        refused: (why) => say(`The book was not changed: ${why}`),
      })
  );
  useEffect(() => {
    props.session.current = session;
    return () => {
      if (props.session.current === session) props.session.current = null;
    };
  }, [props.session, session]);

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  useEffect(() => {
    let alive = true;
    epubBlocks(handle, current).then(
      (answer) => {
        if (alive) setLoaded({ chapter: current, version, blocks: answer.blocks });
      },
      (e: unknown) => {
        if (alive) setLoaded({ chapter: current, version, failure: errorText(toWireError(e)) });
      }
    );
    return () => {
      alive = false;
    };
  }, [handle, current, version]);
  // While a chapter is read again, what it held before stays on the page.
  const shown = loaded?.chapter === current ? loaded : null;
  const blocks = shown && "blocks" in shown ? shown.blocks : null;
  const fresh = shown?.version === version;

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
    if (wantedAnchor.current !== null && shown?.chapter === current) {
      const found = blocks.findIndex((b) => b.anchors.includes(wantedAnchor.current!));
      if (found >= 0) wanted.current = found;
      wantedAnchor.current = null;
    }
    if (wanted.current === null) {
      if (view.scrollTop !== 0 || seen.current === 0) return;
      wanted.current = seen.current;
    }
    const target = view.querySelector<HTMLElement>(`[data-block="${wanted.current}"]`);
    wanted.current = null;
    if (target && target !== view.querySelector("[data-block]")) target.scrollIntoView?.();
    else view.scrollTop = 0;
  }, [active, blocks, current, shown]);
  useEffect(() => {
    if (active) box.current?.focus({ preventScroll: true });
  }, [active]);

  // Once the page shows what an operation made, the caret is put back and typing goes on.
  useLayoutEffect(() => {
    if (!fresh) return;
    locked.current = false;
    const place = caret.current;
    caret.current = null;
    if (!place || !box.current) return;
    const element = editableBlock(box.current, place.block);
    if (element) select(element, place.from, place.to);
  }, [fresh, loaded]);

  const goTo = useCallback(
    (id: string) => {
      if (id === current) return;
      wanted.current = null;
      seen.current = 0;
      last.current = null;
      if (box.current) box.current.scrollTop = 0;
      setCurrent(id);
    },
    [current]
  );

  /** Does an operation, and shows what it changed with the caret where it belongs. */
  const apply = useCallback(
    async (make: () => Promise<BookChanged | null>, stays: Place | null, here = false) => {
      locked.current = true;
      const answer = await make();
      if (!answer) {
        locked.current = false;
        return null;
      }
      const list = answer.chapterList ?? chapters;
      let shows = answer.added ?? current;
      if (!list.some((c) => c.id === shows)) {
        shows = list[Math.min(at, list.length - 1)]!.id;
      } else if (!here && !answer.structure && answer.chapters.length > 0) {
        // What was undone or made again is elsewhere: it is shown.
        if (!answer.chapters.includes(shows)) shows = answer.chapters[0]!;
      }
      const moved = shows !== current;
      if (!moved && !answer.chapters.includes(shows)) {
        locked.current = false;
        return answer;
      }
      caret.current = answer.caret
        ? { block: answer.caret.block, from: answer.caret.offset, to: answer.caret.offset }
        : moved
          ? null
          : stays;
      if (moved) goTo(shows);
      setVersion((v) => v + 1);
      return answer;
    },
    [chapters, current, at, goTo]
  );

  const pickedNow = (): Place | null => {
    const now = box.current && picked(box.current);
    return now ? { block: now.block, from: now.from, to: now.to } : last.current;
  };
  // A menu takes the selection with it, so the last one in the text is kept.
  useEffect(() => {
    const keep = () => {
      const now = box.current && picked(box.current);
      if (now) last.current = { block: now.block, from: now.from, to: now.to };
    };
    document.addEventListener("selectionchange", keep);
    return () => document.removeEventListener("selectionchange", keep);
  }, []);

  const page = useRef<HTMLElement>(null);
  // Counts what was typed, which moves the text under what is drawn over it.
  const [edits, setEdits] = useState(0);
  const typed = (target: EventTarget) => {
    const element = (target as HTMLElement).closest<HTMLElement>("[data-block][contenteditable]");
    if (!element) return;
    session.typed(current, Number(element.dataset.block), textOf(element));
    setEdits((n) => n + 1);
  };

  const undo = () => void apply(() => session.undo(), pickedNow());
  const redo = () => void apply(() => session.redo(), pickedNow());
  const format = (style: BookStyle) => {
    const place = pickedNow();
    const element = place && box.current && editableBlock(box.current, place.block);
    if (!place || !element || place.from === place.to) return;
    const on = !allStyled(element, place.from, place.to, style);
    void apply(
      () =>
        session.edit({
          type: "format",
          chapter: current,
          block: place.block,
          from: place.from,
          to: place.to,
          style,
          on,
        }),
      place
    );
  };
  const setKind = (heading: number | null) => {
    const place = pickedNow();
    if (!place) return;
    void apply(
      () => session.edit({ type: "setKind", chapter: current, block: place.block, heading }),
      place
    );
  };
  const join = (block: number) =>
    void apply(() => session.edit({ type: "join", chapter: current, block }), null);

  // A match found, until the page shows its chapter and it is brought into view.
  const sought = useRef<BookMatch | null>(null);
  const [seekings, setSeekings] = useState(0);
  const find = useBookFind({
    handle,
    session,
    chapters,
    current,
    show: (match) => {
      sought.current = match;
      setSeekings((n) => n + 1);
      goTo(match.chapter);
    },
    put: async (matches, text) =>
      (await apply(() => session.replace(matches, text), null, true)) !== null,
  });
  useLayoutEffect(() => {
    const match = sought.current;
    if (!fresh || !match || match.chapter !== current || !page.current) return;
    sought.current = null;
    wanted.current = null;
    const block = page.current.querySelector(`[data-block="${match.block}"]`);
    if (!block) return;
    block.scrollIntoView?.({ block: "center" });
    // Editable text takes the keyboard with a selection, so there the box over it shows it.
    const selection = window.getSelection();
    if (selection && !editing) {
      selection.removeAllRanges();
      selection.addRange(rangeIn(block, match.from, match.to));
    }
  }, [fresh, loaded, current, seekings, editing]);

  const spelling = useBookSpelling(page, {
    enabled: editing && fresh,
    language: data.language,
    document: tabId,
    changed: `${current}:${version}:${edits}`,
  });
  const marks: Mark[] = spelling.marks.map((m) => ({ ...m, kind: "spell" as const }));
  if (find.match && find.match.chapter === current) marks.push({ ...find.match, kind: "match" });

  const [menu, setMenu] = useState<{ x: number; y: number; first: MenuSection[] } | null>(null);
  /** The unknown word the caret stands in or at an end of. */
  const wordAtCaret = (): Misspelling | undefined => {
    const now = box.current && picked(box.current);
    if (!now) return undefined;
    return spelling.marks.find(
      (m) => m.block === now.block && m.from <= now.to && now.from <= m.to
    );
  };
  const openMenu = (x: number, y: number, mark: Misspelling) => {
    void spellSections({
      word: mark.word,
      language: spelling.language,
      document: tabId,
      replace: (text) => {
        const element = box.current && editableBlock(box.current, mark.block);
        if (!element || textOf(element).slice(mark.from, mark.to) !== mark.word) return;
        const range = rangeIn(element, mark.from, mark.to);
        range.deleteContents();
        range.insertNode(document.createTextNode(text));
        typed(element);
      },
    }).then((first) => setMenu({ x, y, first }));
  };

  const [dialog, setDialog] = useState<"add" | "rename" | "details" | null>(null);
  const titleOf = (index: number) => chapters[index]?.title || `Chapter ${index + 1}`;
  const moveChapter = (direction: 1 | -1) => {
    if (!chapters[at + direction]) return;
    void apply(
      () => session.edit({ type: "moveChapter", chapter: current, to: at + direction }),
      null
    );
  };
  const deleteChapter = () => {
    if (chapters.length < 2) return;
    const name = titleOf(at);
    void apply(() => session.edit({ type: "deleteChapter", chapter: current }), null).then(
      (answer) => {
        if (answer) say(`Deleted “${name}”. Undo brings it back.`);
      }
    );
  };

  const commands = {
    toggleEditing: () => patch(tabId, { editing: !asked }),
    editing: () => editing,
    canEdit: () => !book.readOnly,
    undo,
    redo,
    canUndo: () => editing && (data.canUndo || session.changing()),
    canRedo: () => editing && data.canRedo,
    format,
    canFormat: () => {
      const place = editing ? pickedNow() : null;
      return place !== null && place.from !== place.to;
    },
    setKind,
    typing: () => editing && pickedNow() !== null,
    addChapter: () => setDialog("add"),
    details: () => setDialog("details"),
    renameChapter: () => setDialog("rename"),
    moveChapter,
    canMoveChapter: (direction: 1 | -1) => editing && chapters[at + direction] !== undefined,
    deleteChapter,
    canDeleteChapter: () => editing && chapters.length > 1,
    zoomIn: () => patch(tabId, { zoom: stepZoom(zoom, 1) }),
    zoomOut: () => patch(tabId, { zoom: stepZoom(zoom, -1) }),
    zoomReset: () => patch(tabId, { zoom: 1 }),
    step: (direction: 1 | -1) => {
      const next = chapters[at + direction];
      if (next) goTo(next.id);
    },
    canStep: (direction: 1 | -1) => chapters[at + direction] !== undefined,
    toggleChapters: () => patch(tabId, { panel: !panel }),
    reload: () => book.askReload(),
    canReload: () => book.phase === "ready",
    canView: () => true,
    openFind: (replacing: boolean) => {
      if (replacing && !asked) patch(tabId, { editing: true });
      find.open(replacing);
    },
    findStep: (direction: 1 | -1) => (find.bar ? find.step(direction) : find.open(false)),
  };
  const latest = useRef(commands);
  useLayoutEffect(() => {
    latest.current = commands;
  });
  useEffect(
    () =>
      registerBook(tabId, {
        toggleEditing: () => latest.current.toggleEditing(),
        editing: () => latest.current.editing(),
        canEdit: () => latest.current.canEdit(),
        undo: () => latest.current.undo(),
        redo: () => latest.current.redo(),
        canUndo: () => latest.current.canUndo(),
        canRedo: () => latest.current.canRedo(),
        format: (style) => latest.current.format(style),
        canFormat: () => latest.current.canFormat(),
        setKind: (level) => latest.current.setKind(level),
        typing: () => latest.current.typing(),
        addChapter: () => latest.current.addChapter(),
        details: () => latest.current.details(),
        renameChapter: () => latest.current.renameChapter(),
        moveChapter: (direction) => latest.current.moveChapter(direction),
        canMoveChapter: (direction) => latest.current.canMoveChapter(direction),
        deleteChapter: () => latest.current.deleteChapter(),
        canDeleteChapter: () => latest.current.canDeleteChapter(),
        zoomIn: () => latest.current.zoomIn(),
        zoomOut: () => latest.current.zoomOut(),
        zoomReset: () => latest.current.zoomReset(),
        step: (direction) => latest.current.step(direction),
        canStep: (direction) => latest.current.canStep(direction),
        toggleChapters: () => latest.current.toggleChapters(),
        reload: () => latest.current.reload(),
        canReload: () => latest.current.canReload(),
        canView: () => true,
        openFind: (replacing) => latest.current.openFind(replacing),
        findStep: (direction) => latest.current.findStep(direction),
      }),
    [tabId]
  );

  // The browser's own undo and its rich text commands would change the page without the book.
  useEffect(() => {
    const view = box.current!;
    const before = (event: InputEvent) => {
      if (event.inputType === "historyUndo" || event.inputType === "historyRedo") {
        event.preventDefault();
        if (event.inputType === "historyUndo") latest.current.undo();
        else latest.current.redo();
        return;
      }
      if (locked.current || event.inputType.startsWith("format")) event.preventDefault();
    };
    view.addEventListener("beforeinput", before);
    return () => view.removeEventListener("beforeinput", before);
  }, []);

  const follow = (event: MouseEvent | KeyboardEvent) => {
    const link = (event.target as HTMLElement).closest<HTMLElement>("a[data-link]");
    // While the text is typed in, a plain click places the caret.
    if (!link || (editing && !event.ctrlKey && !event.metaKey)) return;
    event.preventDefault();
    followBookLink(tabId, link.dataset.link!, (address) => {
      const from = chapters.find((c) => c.id === current)?.path;
      const place = from === undefined ? null : placeInBook(from, address);
      const chapter = place && chapters.find((c) => c.path === place.path);
      if (chapter) goToPlace(chapter.id, place.anchor);
      return !!chapter;
    });
  };
  const keyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter" && (!editing || e.ctrlKey || e.metaKey)) {
      follow(e);
      return;
    }
    if (!editing || e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    const now = box.current && picked(box.current);
    if (!now) return;
    if (locked.current) {
      e.preventDefault();
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (now.from !== now.to) {
        window.getSelection()!.getRangeAt(0).deleteContents();
        session.typed(current, now.block, textOf(now.element));
      }
      void apply(
        () => session.edit({ type: "split", chapter: current, block: now.block, at: now.from }),
        null
      );
    } else if (e.key === "Backspace" && now.from === 0 && now.to === 0) {
      e.preventDefault();
      if (now.block > 0) join(now.block);
    } else if (e.key === "Delete" && now.from === now.to && now.to === textOf(now.element).length) {
      e.preventDefault();
      if (blocks && now.block + 1 < blocks.length) join(now.block + 1);
    }
  };

  // The headings within the chapter in view, without the one that only repeats its title.
  const headings = (blocks ?? []).flatMap((b, block) =>
    b.kind === "heading" && b.text.trim() !== "" && b.text.trim() !== chapters[at]?.title
      ? [{ block, level: b.level ?? 1, text: b.text }]
      : []
  );
  // The lines of the book's own contents under a chapter, but for the one that is the chapter.
  const entriesOf = (c: BookChapter) =>
    data.contents.filter((e) => e.chapter === c.id && (e.anchor !== null || e.title !== c.title));
  const toBlock = (block: number) =>
    page.current?.querySelector(`[data-block="${block}"]`)?.scrollIntoView?.({ block: "start" });

  /** Shows `chapter`, at the block that holds `anchor` where one is named. */
  const goToPlace = (chapter: string, anchor: string | null) => {
    if (chapter !== current) {
      goTo(chapter);
      wantedAnchor.current = anchor;
      return;
    }
    const found =
      anchor === null ? 0 : (blocks?.findIndex((b) => b.anchors.includes(anchor)) ?? -1);
    if (found >= 0) toBlock(found);
  };

  const before = chapters[at - 1];
  const after = chapters[at + 1];
  const own = chapters[at]?.title;
  const place = `Chapter ${at + 1} of ${chapters.length}${own ? `: ${own}` : ""}`;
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
                {entriesOf(c).length > 0 && (
                  <ol aria-label={`Contents of ${titleOf(i)}`}>
                    {entriesOf(c).map((e, n) => (
                      <li key={n} data-level={e.level}>
                        <button type="button" onClick={() => goToPlace(c.id, e.anchor)}>
                          {e.title}
                        </button>
                      </li>
                    ))}
                  </ol>
                )}
                {c.id === current && entriesOf(c).length === 0 && headings.length > 0 && (
                  <ol aria-label="Headings of this chapter">
                    {headings.map((h) => (
                      <li key={h.block} data-level={h.level}>
                        <button type="button" onClick={() => toBlock(h.block)}>
                          {h.text}
                        </button>
                      </li>
                    ))}
                  </ol>
                )}
              </li>
            ))}
          </ol>
          {editing && (
            <div className="kern-book-chapter-tools">
              <button type="button" className="kern-button" onClick={() => setDialog("add")}>
                Add chapter
              </button>
              <button type="button" className="kern-button" onClick={() => setDialog("rename")}>
                Rename
              </button>
              <button
                type="button"
                className="kern-button"
                disabled={!before}
                onClick={() => moveChapter(-1)}
              >
                Move up
              </button>
              <button
                type="button"
                className="kern-button"
                disabled={!after}
                onClick={() => moveChapter(1)}
              >
                Move down
              </button>
              <button
                type="button"
                className="kern-button"
                disabled={chapters.length < 2}
                onClick={deleteChapter}
              >
                Delete
              </button>
            </div>
          )}
        </nav>
      )}
      <div className="kern-book-main">
        <p className="kern-visually-hidden" aria-live="polite" data-testid="book-announced">
          {place}
        </p>
        <div className="kern-book-bar">
          <button
            type="button"
            className="kern-button"
            aria-pressed={editing}
            disabled={book.readOnly}
            title="Ctrl+E"
            onClick={() => patch(tabId, { editing: !asked })}
          >
            Edit the book
          </button>
        </div>
        {find.bar && (
          <BookFindBar
            question={find.question}
            replacing={find.bar.replacing && editing}
            status={find.status}
            focus={find.bar.focus}
            onChange={find.change}
            onStep={find.step}
            onReplace={find.replace}
            onClose={() => {
              find.close();
              box.current?.focus({ preventScroll: true });
            }}
          />
        )}
        <div
          ref={box}
          className="kern-book-scroll"
          tabIndex={0}
          role="document"
          aria-label={place}
          onScroll={look}
          onClick={follow}
          onKeyDown={keyDown}
          onInput={(e) => {
            if (!(e.nativeEvent as InputEvent).isComposing) typed(e.target);
          }}
          onCompositionEnd={(e) => typed(e.target)}
          onContextMenu={(e) => {
            const mark = editing ? wordAtCaret() : undefined;
            if (!mark) return;
            e.preventDefault();
            openMenu(e.clientX, e.clientY, mark);
          }}
          data-testid="book-scroll"
        >
          <article
            ref={page}
            {...{ [BOOK_KEYS_ATTR]: true }}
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
            {shown && "blocks" in shown && (
              <BookPage
                key={`${shown.chapter}:${shown.version}`}
                handle={handle}
                blocks={shown.blocks}
                editable={editing}
              />
            )}
            <BookMarks
              page={page}
              marks={marks}
              redraw={`${current}:${version}:${edits}:${zoom}:${fresh}`}
            />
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
      {active && menu && <BookMenu tabId={tabId} {...menu} onClose={() => setMenu(null)} />}
      {active && dialog === "details" && (
        <BookDetailsDialog
          details={{ title: data.title, authors: data.authors, language: data.language }}
          onClose={() => setDialog(null)}
          onSave={(op) => void apply(() => session.edit(op), null)}
        />
      )}
      {active && (dialog === "add" || dialog === "rename") && (
        <ChapterDialog
          heading={dialog === "add" ? "New chapter" : "Rename the chapter"}
          title={dialog === "add" ? "" : (chapters[at]?.title ?? "")}
          action={dialog === "add" ? "Add" : "Rename"}
          onCancel={() => setDialog(null)}
          onDone={(title) => {
            setDialog(null);
            void apply(
              () =>
                session.edit(
                  dialog === "add"
                    ? { type: "addChapter", at: at + 1, title }
                    : { type: "renameChapter", chapter: current, title }
                ),
              null
            );
          }}
        />
      )}
    </div>
  );
}
