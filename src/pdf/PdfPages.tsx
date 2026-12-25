// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { setPdfLayout, useViewSettings } from "../files/view-settings";
import { ActionMenu } from "../keys/ActionMenu";
import type { WireError } from "../ipc";
import { errorText } from "../ops/error-text";
import { GoToPage } from "./GoToPage";
import { layoutBeforeGrid, noteLayout } from "./layout-before-grid";
import { moveTarget } from "./page-ops";
import { PageCanvas } from "./PageCanvas";
import { AnnotationLayer } from "./AnnotationLayer";
import { TextLayer } from "./TextLayer";
import { PAGE_MENU } from "./ThumbnailStrip";
import { PAGE_ITEM_ATTR, usePageDrag } from "./usePageDrag";
import { canChangePicked, canMark, deletePicked, markSelection } from "./annotation-actions";
import { usePdfSelection } from "./pdf-selection";
import { toolStateOf, usePdfTool } from "./pdf-tool";
import { copySelection, hasSelection, searchSelection, selectAllOnPage } from "./selection-actions";
import {
  clampZoom,
  FIT_WIDTH,
  PAGE_MARGIN,
  factorOf,
  layoutBoxes,
  rowAtOffset,
  scaleOf,
  snapBox,
  stepZoom,
  type PageSize,
  type Zoom,
} from "./page-geometry";
import { registerPdf, type RotateScope, type Turn } from "./pdf-controller";
import { currentPlace, notePlace, onFlushPlace } from "../store/file-places";
import { usePageSelection, selectedPages } from "./page-selection";
import { formatRanges } from "./page-range";
import { usePdfFind } from "./pdf-find";
import { usePageDialog } from "./pdf-page-dialog";
import { usePdfView } from "./pdf-view";
import type { PdfDoc } from "./usePdfDoc";
import { acrossOf, layoutOf, layoutRows, rowOfPage } from "./view-layout";

/** A wheel turn of this many pixels with Ctrl held is one zoom step. */
const WHEEL_PER_STEP = 100;
/** A wheel that counts lines, not pixels, is this many pixels a line. */
const WHEEL_LINE_PX = 16;
const DOM_DELTA_LINE = 1;
/** A spot brought into view (a match of Find) stands this fraction of the view below its top. */
const SPOT_ABOVE = 0.25;

/**
 * The part of a row's height within which the view counts as not having moved, so that an offset
 * rounded to whole pixels is not noted as a scroll. Reasoned: 2 pixels of a row 1,000 pixels tall.
 */
const PLACE_WITHIN = 0.002;

interface Anchor {
  /** The page in view: the first of its row, or the one the reader was last on if it is in the row. */
  page: number;
  /** How far down the page's row the top of the view is, as a fraction of its height. */
  frac: number;
  /** The view is at the very top of the scroll. */
  top: boolean;
}

/** Where a PDF with no place kept opens: the top of its first page, fitted to the width. */
const START = { page: 0, down: 0, zoom: null };

// The pages of an open PDF in the layout the settings name (view-layout.ts): a continuous
// scroll, one page at a time, a spread or a grid. Sized from the engine, drawn while near the
// view, zoomed to the width of the view or by a factor. The page in view and the zoom are
// published for the status bar (pdf-view.ts) and the actions reach the zoom through the
// controller (pdf-controller.ts).
export function PdfPages(props: {
  tabId: string;
  doc: PdfDoc;
  active: boolean;
  /** The size of every page, from `usePageSizes`; null until they are read. */
  sizes: PageSize[] | null;
  /** The revision of the document `sizes` were read at (`usePageSizes`). */
  sizesAt: number;
  /** Why the sizes could not be read. */
  sizeError: WireError | null;
}) {
  const { tabId, doc, active, sizes, sizesAt, sizeError } = props;
  const scroll = useRef<HTMLDivElement>(null);
  // The document opens at the page and zoom it was left at (file-places.ts), as far as it still
  // has that page.
  const [left] = useState(() => {
    const kept = currentPlace(tabId).pdf ?? START;
    const page = Math.min(kept.page, Math.max(0, doc.pages - 1));
    return page === kept.page ? kept : { ...kept, page, down: 0 };
  });
  const [zoom, setZoom] = useState<Zoom>(
    left.zoom === null ? FIT_WIDTH : { fit: false, factor: clampZoom(left.zoom) }
  );
  const [view, setView] = useState({ width: 0, height: 0 });
  const [near, setNear] = useState<ReadonlySet<number>>(() => new Set());
  const goTo = usePdfView((s) => s.byTab[tabId]?.goTo ?? false);
  const layoutKind = useViewSettings((s) => s.pdfLayout);
  const gridAcross = useViewSettings((s) => s.pdfGridAcross);
  const layout = useMemo(() => layoutOf(layoutKind, gridAcross), [layoutKind, gridAcross]);
  const across = acrossOf(layout);
  const single = layout.kind === "single";
  // Only one page at a time shows the page in view; every other layout sets out all the pages,
  // so it does not render again as the reader scrolls from one page to the next.
  const current = usePdfView((s) => (single ? (s.byTab[tabId]?.page ?? 0) : 0));
  // The grid is the page organizer: a press on a page chooses or drags it instead of selecting its
  // text, and a click goes back to the layout the grid replaced.
  const organizer = layout.kind === "grid";
  useEffect(() => noteLayout(layoutKind), [layoutKind]);
  const patchView = usePdfView((s) => s.patch);
  const clearView = usePdfView((s) => s.clear);
  useLayoutEffect(() => patchView(tabId, { page: left.page }), [patchView, tabId, left]);

  const { pages } = doc;

  useLayoutEffect(() => {
    const el = scroll.current;
    if (!el) return;
    const measure = () => setView({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, []);

  const count = sizes?.length ?? 0;
  const shown = Math.min(current, Math.max(0, count - 1));
  // One page at a time is the page the status bar names, as one row; every other layout sets
  // out all the pages.
  const rows = useMemo(
    () => (single ? (count > 0 ? [[shown]] : []) : layoutRows(layout, count)),
    [layout, single, count, shown]
  );
  const dpr = window.devicePixelRatio || 1;
  const scale = sizes ? scaleOf(zoom, sizes, view.width, across) : 1;
  const boxes = useMemo(
    () => (sizes ? layoutBoxes(sizes, rows, scale) : null),
    [sizes, rows, scale]
  );
  const factor = factorOf(scale);
  const contentWidth = Math.max(view.width, (boxes?.width ?? 0) + 2 * PAGE_MARGIN);
  const blockLeft = (contentWidth - (boxes?.width ?? 0)) / 2;

  // The page the top of the view is on, and how far into it, so a zoom or a resize keeps what
  // the reader is looking at where it was.
  const anchor = useRef<Anchor>({
    page: left.page,
    frac: left.down,
    top: left.page === 0 && left.down === 0,
  });
  const zoomNow = useRef(zoom);
  const keepPlace = useCallback(() => {
    const { page, frac } = anchor.current;
    const z = zoomNow.current;
    const next = { page, down: frac, zoom: z.fit ? null : z.factor };
    const kept = currentPlace(tabId).pdf ?? START;
    const moved =
      next.page !== kept.page ||
      next.zoom !== kept.zoom ||
      Math.abs(next.down - kept.down) >= PLACE_WITHIN;
    if (moved) notePlace(tabId, { pdf: next });
  }, [tabId]);
  useEffect(() => {
    zoomNow.current = zoom;
    keepPlace();
  }, [zoom, keepPlace]);
  const boxesNow = useRef(boxes);
  const rowsNow = useRef(rows);
  const singleNow = useRef(single);
  useLayoutEffect(() => {
    boxesNow.current = boxes;
    rowsNow.current = rows;
    singleNow.current = single;
  });
  const onScroll = useCallback(() => {
    const el = scroll.current;
    const b = boxesNow.current;
    // One page at a time is stepped to, never scrolled to: the page is the one shown.
    if (!el || !b || singleNow.current) return;
    const index = rowAtOffset(b.rows, el.scrollTop);
    const row = b.rows[index];
    if (!row) return;
    const page = row.pages.includes(anchor.current.page)
      ? anchor.current.page
      : (row.pages[0] ?? 0);
    const frac =
      row.height > 0 ? Math.min(1, Math.max(0, (el.scrollTop - row.top) / row.height)) : 0;
    anchor.current = { page, frac, top: el.scrollTop <= 0 };
    patchView(tabId, { page });
    keepPlace();
  }, [patchView, tabId, keepPlace]);
  useEffect(
    () =>
      onFlushPlace(tabId, () => {
        // A hidden view reports no scroll.
        if (scroll.current && scroll.current.clientWidth > 0) onScroll();
      }),
    [tabId, onScroll]
  );
  // A zoom, a resize or a new layout puts the view back on the row of the page it was on, as does
  // coming on screen, since a hidden view does not scroll; a new layout starts at the top of that
  // row.
  const onScreen = view.width > 0;
  const layoutKey = `${layout.kind}:${across}`;
  const layoutNow = useRef(layoutKey);
  useLayoutEffect(() => {
    const el = scroll.current;
    if (!el || !boxes) return;
    if (layoutNow.current !== layoutKey) {
      layoutNow.current = layoutKey;
      const a = anchor.current;
      anchor.current = { page: a.page, frac: 0, top: a.top && a.page === 0 };
    }
    const a = anchor.current;
    const row = boxes.rows[rowOfPage(rowsNow.current, a.page)];
    if (!row) return;
    el.scrollTop = a.top ? 0 : Math.max(0, row.top + a.frac * row.height);
  }, [boxes, layoutKey, onScreen]);

  const showPage = useCallback(
    (page: number, at?: number) => {
      // One page at a time: the row is the page, so the spot is a fraction of it.
      const frac = at === undefined ? 0 : Math.max(0, at - SPOT_ABOVE);
      anchor.current = { page, frac, top: frac === 0 };
      patchView(tabId, { page });
      keepPlace();
    },
    [patchView, tabId, keepPlace]
  );
  const goToPage = useCallback(
    (page: number, at?: number) => {
      const el = scroll.current;
      const b = boxesNow.current;
      if (!el || !b) return;
      if (singleNow.current) {
        showPage(page, at);
        return;
      }
      const index = rowOfPage(rowsNow.current, page);
      const row = b.rows[index];
      const box = b.pages[page];
      if (!row || !box) return;
      const spot =
        at === undefined ? row.top : box.top + at * box.height - el.clientHeight * SPOT_ABOVE;
      el.scrollTop = at === undefined && index === 0 ? 0 : Math.max(0, spot);
      const frac =
        row.height > 0 ? Math.min(1, Math.max(0, (el.scrollTop - row.top) / row.height)) : 0;
      anchor.current = { page, frac, top: el.scrollTop <= 0 };
      patchView(tabId, { page });
      keepPlace();
    },
    [patchView, showPage, tabId, keepPlace]
  );
  const stepPage = useCallback(
    (direction: 1 | -1) => {
      const next = shown + direction;
      if (next >= 0 && next < count) showPage(next);
    },
    [shown, count, showPage]
  );
  // The grid as the page organizer.
  const pagesBox = useRef<HTMLDivElement>(null);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const chosenNow = usePageSelection((s) => s.byTab[tabId]?.pages);
  const chosenSet = useMemo(() => new Set(chosenNow ?? []), [chosenNow]);
  const choosePage = useCallback(
    (page: number, keys: { ctrl: boolean; shift: boolean }) =>
      usePageSelection.getState().click(tabId, page, pages, keys),
    [tabId, pages]
  );
  const leaveGrid = useCallback(
    (page: number) => {
      // The next layout puts the view on the row of this page (the anchor), at its top.
      showPage(page);
      void setPdfLayout(layoutBeforeGrid());
    },
    [showPage]
  );
  const onPageClick = useCallback(
    (page: number, e: React.MouseEvent) => {
      const keys = { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey };
      if (keys.ctrl || keys.shift) choosePage(page, keys);
      else leaveGrid(page);
    },
    [choosePage, leaveGrid]
  );
  const onPageMenu = useCallback(
    (page: number, e: React.MouseEvent) => {
      e.preventDefault();
      if (!usePageSelection.getState().byTab[tabId]?.pages.includes(page)) {
        choosePage(page, { ctrl: false, shift: false });
      }
      setMenuAt({ x: e.clientX, y: e.clientY });
    },
    [choosePage, tabId]
  );
  const drag = usePageDrag({
    container: pagesBox,
    axis: "x",
    enabled: organizer && doc.canEdit && pages > 1,
    onDrop: (from, gap) => {
      const to = moveTarget(from, gap);
      if (to === from) return;
      void doc.reorderPages(from, to).then(() => usePageSelection.getState().set(tabId, [to]));
    },
  });
  // The pages chosen before an edit that took pages out are dropped with them.
  useEffect(() => usePageSelection.getState().fit(tabId, pages), [tabId, pages]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!single || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    const direction =
      e.key === "PageDown" || e.key === "ArrowRight"
        ? 1
        : e.key === "PageUp" || e.key === "ArrowLeft"
          ? -1
          : 0;
    if (direction === 0) return;
    e.preventDefault();
    stepPage(direction);
  };

  // Which pages are within a screen of the view: only those are drawn.
  const elements = useRef(new Map<Element, number>());
  const observer = useRef<IntersectionObserver | null>(null);
  const observe = useCallback((el: Element, page: number) => {
    elements.current.set(el, page);
    observer.current?.observe(el);
  }, []);
  const unobserve = useCallback((el: Element) => {
    elements.current.delete(el);
    observer.current?.unobserve(el);
  }, []);
  useEffect(() => {
    const root = scroll.current;
    if (!root) return;
    const io = new IntersectionObserver(
      (entries) =>
        setNear((before) => {
          const next = new Set(before);
          for (const entry of entries) {
            const page = elements.current.get(entry.target);
            if (page === undefined) continue;
            if (entry.isIntersecting) next.add(page);
            else next.delete(page);
          }
          return next.size === before.size && [...next].every((p) => before.has(p)) ? before : next;
        }),
      { root, rootMargin: `${view.height}px 0px` }
    );
    observer.current = io;
    for (const el of elements.current.keys()) io.observe(el);
    return () => {
      io.disconnect();
      observer.current = null;
    };
  }, [view.height]);

  // The zoom is stepped from what the pages are at now, so a fit that is between two steps goes
  // to the next one.
  const factorNow = useRef(factor);
  useLayoutEffect(() => {
    factorNow.current = factor;
  });
  const zoomBy = useCallback((direction: 1 | -1) => {
    setZoom({ fit: false, factor: stepZoom(factorNow.current, direction) });
  }, []);
  // The edit commands read the document as it is when they run, not as it was when they were
  // registered.
  const docNow = useRef(doc);
  useLayoutEffect(() => {
    docNow.current = doc;
  });
  // The page in view, as the status bar shows it, kept inside the document.
  const shownPage = useCallback(
    () =>
      Math.max(
        0,
        Math.min(usePdfView.getState().byTab[tabId]?.page ?? 0, docNow.current.pages - 1)
      ),
    [tabId]
  );
  const rotate = useCallback(
    (degrees: Turn, scope: RotateScope) => {
      const d = docNow.current;
      // The page in view; the engine reads no pages as every page, so a document with none is
      // not asked.
      const last = d.pages - 1;
      if (last < 0) return;
      const shownNow = Math.min(shownPage(), last);
      const pages =
        scope === "all"
          ? Array.from({ length: d.pages }, (_, i) => i)
          : scope === "selection"
            ? selectedPages(tabId).filter((p) => p <= last)
            : [shownNow];
      void d.rotatePages(pages, degrees);
    },
    [shownPage, tabId]
  );
  // A change of the page order or count makes the pages chosen before it point at other pages, so
  // the choice is dropped once the change is made.
  const forgetChoice = useCallback(() => usePageSelection.getState().clear(tabId), [tabId]);
  const removeSelection = useCallback(() => {
    const chosen = selectedPages(tabId);
    void docNow.current.removePages(chosen).then(forgetChoice);
  }, [tabId, forgetChoice]);
  const askPageFile = useCallback(
    (kind: "extract" | "split") =>
      usePageDialog.getState().open(tabId, { kind, pages: formatRanges(selectedPages(tabId)) }),
    [tabId]
  );
  // What the tab held of annotations (the tool, the colour, the page lists) goes with the tab.
  useEffect(() => () => usePdfTool.getState().forget(tabId), [tabId]);
  useEffect(
    () =>
      registerPdf(tabId, {
        zoomIn: () => zoomBy(1),
        zoomOut: () => zoomBy(-1),
        zoomFit: () => setZoom(FIT_WIDTH),
        askGoToPage: () => patchView(tabId, { goTo: true }),
        goToPage,
        rotate,
        hasPageSelection: () => selectedPages(tabId).length > 0,
        removeSelection,
        askMerge: () => usePageDialog.getState().open(tabId, { kind: "merge" }),
        askBlankPages: () =>
          usePageDialog.getState().open(tabId, { kind: "blank", page: shownPage() }),
        askExtract: () => askPageFile("extract"),
        askSplit: () => askPageFile("split"),
        canPageFiles: () =>
          docNow.current.phase === "ready" && docNow.current.pages > 0 && !docNow.current.moving,
        undo: () => void docNow.current.undo().then(forgetChoice),
        redo: () => void docNow.current.redo().then(forgetChoice),
        canEdit: () => docNow.current.canEdit,
        canUndo: () => docNow.current.canEdit && docNow.current.canUndo,
        canRedo: () => docNow.current.canEdit && docNow.current.canRedo,
        askCompactedCopy: () => docNow.current.askCompactedCopy(),
        canCompactedCopy: () => docNow.current.phase === "ready" && !docNow.current.moving,
        askReload: () => docNow.current.askReload(),
        canReload: () =>
          docNow.current.phase === "ready" && !docNow.current.moving && !docNow.current.busy(),
        hasSelection: () => hasSelection(tabId),
        copySelection: () => void copySelection(tabId, docNow.current),
        searchSelection: () => void searchSelection(tabId, docNow.current),
        selectAll: () => {
          const d = docNow.current;
          if (d.pages > 0) void selectAllOnPage(tabId, d, shownPage());
        },
        canSelectAll: () => docNow.current.phase === "ready" && docNow.current.pages > 0,
        tool: () => toolStateOf(tabId).tool,
        setTool: (tool) => {
          usePdfSelection.getState().clear(tabId);
          usePdfTool.getState().setTool(tabId, tool);
        },
        canAnnotate: () => docNow.current.canEdit,
        mark: (kind) => void markSelection(tabId, docNow.current, kind),
        canMark: () => canMark(tabId, docNow.current),
        hasPickedAnnotation: () => canChangePicked(tabId, docNow.current),
        deletePicked: () => void deletePicked(tabId, docNow.current),
        openFind: () => usePdfFind.getState().open(tabId),
        findStep: (direction) => {
          const find = usePdfFind.getState();
          if (find.byTab[tabId]?.open) find.step(tabId, direction);
          else find.open(tabId);
        },
        canFind: () => docNow.current.phase === "ready" && docNow.current.pages > 0,
      }),
    [
      tabId,
      zoomBy,
      patchView,
      goToPage,
      rotate,
      shownPage,
      removeSelection,
      askPageFile,
      forgetChoice,
    ]
  );

  // Ctrl and the wheel zoom. React's own wheel handler is passive and could not keep the
  // webview from zooming the whole page, so the listener is added here.
  useEffect(() => {
    const el = scroll.current;
    if (!el) return;
    let turned = 0;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      turned += e.deltaMode === DOM_DELTA_LINE ? e.deltaY * WHEEL_LINE_PX : e.deltaY;
      while (Math.abs(turned) >= WHEEL_PER_STEP) {
        zoomBy(turned < 0 ? 1 : -1);
        turned -= Math.sign(turned) * WHEEL_PER_STEP;
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomBy]);

  useEffect(() => {
    patchView(tabId, { pages, zoom: sizes ? factor : 0 });
  }, [patchView, tabId, pages, sizes, factor]);
  useEffect(() => () => clearView(tabId), [clearView, tabId]);

  return (
    <>
      <div
        ref={scroll}
        className="kern-pdf-scroll"
        tabIndex={0}
        role="document"
        aria-label="Pages"
        data-testid="pdf-scroll"
        onScroll={onScroll}
        onKeyDown={onKeyDown}
      >
        {sizeError && (
          <div className="kern-doc-note" role="alert" data-testid="pdf-sizes-failed">
            <p>The pages could not be measured.</p>
            <p>{errorText(sizeError)}</p>
          </div>
        )}
        {!sizeError && !boxes && (
          <div className="kern-doc-note" role="status" data-testid="pdf-measuring">
            <p>Reading the pages…</p>
          </div>
        )}
        {boxes && sizes && (
          <div
            ref={pagesBox}
            className="kern-pdf-pages"
            style={{ width: contentWidth, height: boxes.total }}
            data-testid="pdf-pages"
            data-zoom={factor}
            data-organizer={organizer ? "true" : undefined}
            onPointerDown={drag.onPointerDown}
          >
            {sizes.map((size, page) => {
              const placed = boxes.pages[page];
              if (!placed) return null;
              // The page stands on whole device pixels, so its picture is not resampled.
              const box = snapBox({ ...placed, left: blockLeft + placed.left }, size, dpr);
              return (
                <PageItem
                  key={page}
                  tabId={tabId}
                  doc={doc}
                  page={page}
                  size={size}
                  left={box.left}
                  top={box.top}
                  width={box.width}
                  height={box.height}
                  visible={near.has(page)}
                  current={(doc.pageRevisions[page] ?? 0) <= sizesAt}
                  organizer={organizer}
                  chosen={organizer && chosenSet.has(page)}
                  observe={observe}
                  unobserve={unobserve}
                  onPageClick={onPageClick}
                  onPageMenu={onPageMenu}
                  onRemove={removeSelection}
                />
              );
            })}
          </div>
        )}
      </div>
      {menuAt && (
        <ActionMenu
          sections={PAGE_MENU()}
          x={menuAt.x}
          y={menuAt.y}
          targetId={tabId}
          onClose={() => setMenuAt(null)}
        />
      )}
      {active && goTo && boxes && (
        <GoToPageOfTab
          tabId={tabId}
          pages={pages}
          onGo={(page) => {
            patchView(tabId, { goTo: false });
            goToPage(page);
          }}
          onCancel={() => patchView(tabId, { goTo: false })}
        />
      )}
    </>
  );
}

/** The Go to page box, starting from the page in view, which it reads when it opens. */
function GoToPageOfTab(props: {
  tabId: string;
  pages: number;
  onGo(page: number): void;
  onCancel(): void;
}) {
  const current = usePdfView((s) => s.byTab[props.tabId]?.page ?? 0);
  return (
    <GoToPage pages={props.pages} current={current} onGo={props.onGo} onCancel={props.onCancel} />
  );
}

// One page and its layers. Its props are what this page shows, so a render of the page list
// (a page entering the drawn band, a zoom) renders only the pages whose props changed.
const PageItem = memo(function PageItem(props: {
  tabId: string;
  doc: PdfDoc;
  page: number;
  size: PageSize;
  left: number;
  top: number;
  width: number;
  height: number;
  /** Near the view, so drawn. */
  visible: boolean;
  /** The page's size was read at its current revision. */
  current: boolean;
  organizer: boolean;
  chosen: boolean;
  observe(el: Element, page: number): void;
  unobserve(el: Element): void;
  onPageClick(page: number, e: React.MouseEvent): void;
  onPageMenu(page: number, e: React.MouseEvent): void;
  onRemove(): void;
}) {
  const { tabId, doc, page, size, visible, current, organizer, chosen } = props;
  return (
    <PageSlot
      page={page}
      left={props.left}
      top={props.top}
      width={props.width}
      height={props.height}
      chosen={chosen}
      organizer={organizer}
      observe={props.observe}
      unobserve={props.unobserve}
    >
      <PageCanvas
        doc={doc}
        page={page}
        size={size}
        cssWidth={props.width}
        visible={visible}
        current={current}
      />
      {organizer ? (
        <PageOverlay
          page={page}
          chosen={chosen}
          onClick={props.onPageClick}
          onMenu={props.onPageMenu}
          onRemove={props.onRemove}
        />
      ) : (
        <>
          <TextLayer tabId={tabId} doc={doc} page={page} visible={visible} current={current} />
          <AnnotationLayer
            tabId={tabId}
            doc={doc}
            page={page}
            size={size}
            cssWidth={props.width}
            visible={visible}
            current={current}
          />
        </>
      )}
    </PageSlot>
  );
});

const PageSlot = memo(function PageSlot(props: {
  page: number;
  left: number;
  top: number;
  width: number;
  height: number;
  /** The grid is the organizer and this page is one of the pages chosen in it. */
  chosen: boolean;
  /** The page can be dragged to another place. */
  organizer: boolean;
  observe(el: Element, page: number): void;
  unobserve(el: Element): void;
  children: React.ReactNode;
}) {
  const { page, observe, unobserve } = props;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    observe(el, page);
    return () => unobserve(el);
  }, [page, observe, unobserve]);
  return (
    <div
      ref={box}
      className={`kern-pdf-page${props.chosen ? " kern-pdf-page-chosen" : ""}`}
      role="group"
      aria-label={`Page ${page + 1}`}
      data-page={page}
      {...(props.organizer ? { [PAGE_ITEM_ATTR]: page } : {})}
      style={{ left: props.left, top: props.top, width: props.width, height: props.height }}
    >
      {props.children}
    </div>
  );
});

// What covers a page of the grid: one button that goes back to the previous layout at that page, or,
// with Ctrl or Shift, chooses it with the others. Delete removes the chosen pages.
const PageOverlay = memo(function PageOverlay(props: {
  page: number;
  chosen: boolean;
  onClick(page: number, e: React.MouseEvent): void;
  onMenu(page: number, e: React.MouseEvent): void;
  onRemove(): void;
}) {
  const { page, chosen } = props;
  return (
    <button
      type="button"
      className="kern-pdf-page-overlay"
      aria-label={chosen ? `Open page ${page + 1}, chosen` : `Open page ${page + 1}`}
      aria-pressed={chosen}
      onClick={(e) => props.onClick(page, e)}
      onContextMenu={(e) => props.onMenu(page, e)}
      onKeyDown={(e) => {
        if (e.key === "Delete" && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
          e.preventDefault();
          props.onRemove();
        }
      }}
    />
  );
});
