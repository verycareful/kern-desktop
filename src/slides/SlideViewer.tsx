// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Location, WireError, WirePath } from "../ipc";
import { registerDoc } from "../editor/doc-controller";
import type { Settled } from "../pdf/PdfViewer";
import { errorText } from "../ops/error-text";
import { baseName } from "../ops/labels";
import { GoToPage } from "../pdf/GoToPage";
import { clampZoom, FIT_WIDTH, stepZoom, type Zoom } from "../pdf/page-geometry";
import { currentPlace, notePlace, useFilePlace } from "../store/file-places";
import { FontsNotice, ProblemsNotice, ProcessorNotice } from "./DeckNotices";
import { SlideCanvas } from "./SlideCanvas";
import { useSlideFind } from "./slide-find";
import { SlideFindBar } from "./SlideFindBar";
import { SlideStrip } from "./SlideStrip";
import { registerSlides } from "./slides-controller";
import { SLIDES_VIEW_START, useSlidesView } from "./slides-view";
import { useDeck, type Deck } from "./useDeck";
import { useSlideContent } from "./useSlideContent";
import { useSlideSearch } from "./useSlideSearch";
import "../pdf/pdf.css";
import "./slides.css";

/** Why a deck did not open, in words the person can act on. */
function openFailure(error: WireError): string {
  if (error.kind === "Package" && /encrypted/i.test(error.message)) {
    return "It is protected by a password, and Kern cannot open protected presentations yet.";
  }
  return errorText(error);
}

// A PowerPoint deck as a document tab shows it: the list of slides, the slide in view and its
// speaker notes. It takes the props of the text editor, so one `DocView` can stand for either.
export function SlideViewer(props: {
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
  const deck = useDeck(tabId, path, {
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
  useDeckDocController(tabId, deck);
  useEffect(() => {
    if (deck.phase === "failed") {
      settle({
        ok: false,
        reason: `${baseName(path)} could not be opened${deck.error ? `: ${openFailure(deck.error)}` : ""}`,
      });
    }
    // `settle` only reads refs.
  }, [deck.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  const name = baseName(path);
  let body;
  if (deck.phase === "opening" || (deck.phase === "ready" && !placeRead)) {
    body = (
      <div className="kern-doc-note" role="status" data-testid="slides-opening">
        <p>Opening {name}…</p>
      </div>
    );
  } else if (deck.phase === "failed") {
    body = (
      <div className="kern-doc-note" role="alert" data-testid="slides-failed">
        <p>{name} could not be opened.</p>
        {deck.error && <p>{openFailure(deck.error)}</p>}
      </div>
    );
  } else if (deck.slides.length === 0) {
    body = (
      <div className="kern-doc-note" role="status" data-testid="slides-empty">
        <p>{name} has no slides.</p>
      </div>
    );
  } else {
    body = <DeckBody tabId={tabId} deck={deck} active={active} />;
  }

  return (
    <section
      className="kern-doc-editor kern-slides"
      hidden={!active}
      aria-label={`Presentation viewer for ${name}`}
      data-testid="slide-viewer"
      data-tab-id={tabId}
    >
      {deck.phase === "ready" && deck.change !== "none" && (
        <div
          className="kern-doc-banner"
          role="alert"
          data-testid={deck.change === "gone" ? "slides-gone" : "slides-changed"}
        >
          <p>
            {deck.change === "gone"
              ? "This file was moved or deleted on the disk. The presentation is still shown here."
              : "This file was changed on the disk by another program."}
          </p>
          {deck.change === "changed" && (
            <span className="kern-doc-banner-actions">
              <button type="button" className="kern-button" onClick={deck.reload}>
                Reload
              </button>
            </span>
          )}
        </div>
      )}
      {deck.phase === "ready" && deck.watchError && (
        <div className="kern-doc-banner" role="alert" data-testid="slides-watch-banner">
          <p>
            Kern cannot watch the folder of this file, so it will not notice if the file changes or
            is deleted ({errorText(deck.watchError)}).
          </p>
        </div>
      )}
      {deck.phase === "ready" && (
        <>
          <ProcessorNotice backend={deck.backend} onTryAgain={deck.tryGpuAgain} />
          <FontsNotice key={`fonts-${deck.opening}`} replaced={deck.replacedFonts} />
          <ProblemsNotice
            key={`problems-${deck.opening}`}
            problems={deck.problems}
            slides={deck.slides}
          />
        </>
      )}
      {body}
    </section>
  );
}

// The panes of an open deck, and the actions that act on them.
function DeckBody({ tabId, deck, active }: { tabId: string; deck: Deck; active: boolean }) {
  const { handle, slides } = deck;
  // The deck opens at the slide and zoom it was left at, as far as it still has that slide.
  const [left] = useState(() => currentPlace(tabId).slides);
  const [current, setCurrent] = useState(() =>
    Math.max(
      0,
      slides.findIndex((s) => s.id === left?.slide)
    )
  );
  const [zoom, setZoom] = useState<Zoom>(
    left?.zoom != null ? { fit: false, factor: clampZoom(left.zoom) } : FIT_WIDTH
  );
  const shown = Math.min(current, slides.length - 1);
  const slide = slides[shown]!;
  const load = useSlideContent(deck, slide.id);
  const view = useSlidesView((s) => s.byTab[tabId] ?? SLIDES_VIEW_START);
  const patch = useSlidesView((s) => s.patch);
  const clear = useSlidesView((s) => s.clear);
  useSlideSearch(tabId, handle, slides, shown);
  const find = useSlideFind((s) => s.byTab[tabId]);
  const match = find?.open ? find.matches[find.current] : undefined;

  useEffect(() => {
    notePlace(tabId, { slides: { slide: slide.id, zoom: zoom.fit ? null : zoom.factor } });
  }, [tabId, slide.id, zoom]);
  useEffect(() => {
    patch(tabId, { slide: shown, slides: slides.length });
  }, [patch, tabId, shown, slides.length]);
  useEffect(() => () => clear(tabId), [clear, tabId]);

  const goTo = useCallback(
    (index: number) => setCurrent(Math.max(0, Math.min(index, slides.length - 1))),
    [slides.length]
  );
  // A match on another slide brings that slide into view.
  const matchSlide = match?.slide;
  const matchAt = find?.current;
  useEffect(() => {
    const at = slides.findIndex((s) => s.id === matchSlide);
    if (at >= 0) setCurrent(at);
  }, [matchSlide, matchAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const factor = useRef(1);
  const onFactor = useCallback(
    (f: number) => {
      factor.current = f;
      patch(tabId, { zoom: f });
    },
    [patch, tabId]
  );
  const zoomBy = useCallback((direction: 1 | -1) => {
    setZoom({ fit: false, factor: stepZoom(factor.current, direction) });
  }, []);
  const step = useCallback(
    (to: "next" | "previous" | "first" | "last") =>
      setCurrent((c) => {
        const last = slides.length - 1;
        const next = { next: c + 1, previous: c - 1, first: 0, last }[to];
        return Math.max(0, Math.min(next, last));
      }),
    [slides.length]
  );

  const deckNow = useRef(deck);
  useLayoutEffect(() => {
    deckNow.current = deck;
  });
  useEffect(
    () =>
      registerSlides(tabId, {
        zoomIn: () => zoomBy(1),
        zoomOut: () => zoomBy(-1),
        zoomFit: () => setZoom(FIT_WIDTH),
        askGoToSlide: () => patch(tabId, { goTo: true }),
        step: (direction) => step(direction === 1 ? "next" : "previous"),
        toggleStrip: () =>
          patch(tabId, { strip: !(useSlidesView.getState().byTab[tabId]?.strip ?? true) }),
        toggleNotes: () =>
          patch(tabId, { notes: !(useSlidesView.getState().byTab[tabId]?.notes ?? true) }),
        reload: () => deckNow.current.reload(),
        canReload: () => deckNow.current.phase === "ready",
        canView: () => deckNow.current.phase === "ready",
        openFind: () => useSlideFind.getState().open(tabId),
        findStep: (direction) => {
          const found = useSlideFind.getState();
          if (found.byTab[tabId]?.open) found.step(tabId, direction);
          else found.open(tabId);
        },
      }),
    [tabId, zoomBy, patch, step]
  );

  const backend = useCallback(
    (b: Parameters<Deck["learned"]>[0]["backend"]) => deckNow.current.learned({ backend: b }),
    []
  );

  if (handle === undefined) return null;
  return (
    <>
      <SlideFindBar tabId={tabId} />
      <div className="kern-slides-body">
        {view.strip && (
          <SlideStrip
            key={deck.opening}
            handle={handle}
            opening={deck.opening}
            slides={slides}
            width={deck.width}
            height={deck.height}
            current={shown}
            onChoose={goTo}
          />
        )}
        <div className="kern-slides-centre">
          <SlideCanvas
            key={`${deck.opening}/${slide.id}`}
            handle={handle}
            slide={slide.id}
            width={deck.width}
            height={deck.height}
            content={load.content}
            error={load.error}
            zoom={zoom}
            onFactor={onFactor}
            onZoomBy={zoomBy}
            onStep={step}
            onBackend={backend}
            onOutdated={load.refresh}
            highlight={match && match.slide === slide.id ? match.layer : undefined}
          />
          {view.notes && (
            <aside
              className="kern-slide-notes"
              aria-label="Speaker notes"
              data-testid="slide-notes"
            >
              {load.content?.notes ? (
                <p>{load.content.notes}</p>
              ) : (
                <p className="kern-slide-notes-none">
                  {load.content ? "This slide has no notes." : ""}
                </p>
              )}
            </aside>
          )}
        </div>
      </div>
      {active && view.goTo && (
        <GoToPage
          noun="slide"
          pages={slides.length}
          current={shown}
          onGo={(index) => {
            patch(tabId, { goTo: false });
            goTo(index);
          }}
          onCancel={() => patch(tabId, { goTo: false })}
        />
      )}
    </>
  );
}

// What the document actions and the close question reach of an open deck. A deck is not changed,
// so closing it loses nothing and it has nothing to hand to another window, which opens the file.
function useDeckDocController(tabId: string, deck: Deck): void {
  const latest = useRef(deck);
  useLayoutEffect(() => {
    latest.current = deck;
  });
  useEffect(() => {
    const ready = () => latest.current.phase === "ready";
    return registerDoc(tabId, {
      save: () => undefined,
      askSaveAs: () => undefined,
      canSave: () => false,
      canSaveAs: () => false,
      whySaveRefused: () =>
        ready()
          ? "Kern shows presentations without editing them, so there is nothing to save."
          : null,
      closeRisk: () => null,
      saveForClose: async () => true,
      snapshot: () => null,
      settled: ready,
      setMoving: () => undefined,
      busy: () => false,
    });
  }, [tabId]);
}
