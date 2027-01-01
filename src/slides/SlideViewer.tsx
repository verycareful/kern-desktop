// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  slidesCopySlides,
  showEnd,
  showStart,
  slidesDesign,
  slidesRunMacro,
  toWireError,
  type MacroRequest,
  type Location,
  type SlideOp,
  type TextRange,
  type WireError,
  type WirePath,
} from "../ipc";
import { registerDoc } from "../editor/doc-controller";
import { tabPlace } from "../editor/useTextDoc";
import type { Settled } from "../pdf/PdfViewer";
import { errorText } from "../ops/error-text";
import { baseName } from "../ops/labels";
import { GoToPage } from "../pdf/GoToPage";
import { clampZoom, FIT_WIDTH, stepZoom, type Zoom } from "../pdf/page-geometry";
import { currentPlace, notePlace, useFilePlace } from "../store/file-places";
import { useOps } from "../ops/useOps";
import { SlidePrompts } from "./SlidePrompts";
import { PasswordPrompt } from "../pdf/PasswordPrompt";
import { SetPasswordDialog } from "./SetPasswordDialog";
import { SlideOutput, type OutputKind } from "./output/SlideOutput";
import { ConvertedNotice, FontsNotice, ProblemsNotice, ProcessorNotice } from "./DeckNotices";
import { BackgroundDialog } from "./BackgroundDialog";
import { LayoutDialog } from "./LayoutDialog";
import { LinkDialog } from "./LinkDialog";
import { SectionDialog } from "./SectionDialog";
import { movePlace, sectionOf, type SlideVerb } from "./slide-ops";
import { ObjectPanel } from "./panels/ObjectPanel";
import { ReplaceBar } from "./ReplaceBar";
import { RichViews } from "./rich/RichViews";
import { useRead } from "./rich/useRead";
import { InkOverlay } from "./rich/InkOverlay";
import type { RichView } from "./rich/rich-view";
import { SaveQuestions } from "../editor/SaveQuestions";
import { KeepShowInk } from "./show/KeepShowInk";
import { KeepShowTimings } from "./show/KeepShowTimings";
import { CustomShows } from "./CustomShowsDialog";
import { MacroRun } from "./macros/MacroRun";
import { macrosAllowed } from "./macros/consent";
import { ShowMacros } from "./macros/ShowMacros";
import { SlideCanvas } from "./SlideCanvas";
import { useSlideFind } from "./slide-find";
import { SlideFindBar } from "./SlideFindBar";
import { TableDialog } from "./TableDialog";
import { ShapeDialog } from "./ShapeDialog";
import { TextSettingsDialog } from "./TextSettingsDialog";
import { SlideMenu } from "./SlideMenu";
import { SlideNotes } from "./SlideNotes";
import {
  layerOfShape,
  markAtCaret,
  markAtPoint,
  useSlideSpelling,
  type SlideMark,
} from "./useSlideSpelling";
import type { MenuSection } from "../keys/ActionMenu";
import { spellSections } from "../spell/spelling";
import { SlideSizeDialog } from "./SlideSizeDialog";
import { SlideStrip } from "./SlideStrip";
import { registerSlides, slidesController } from "./slides-controller";
import { SLIDES_VIEW_START, useSlidesView } from "./slides-view";
import { useDeck, type Deck } from "./useDeck";
import { NO_TEXT_VIEW, TextSession } from "./text-session";
import { TextToolbar } from "./TextToolbar";
import { toolId } from "./tool-id";
import { useSlideContent } from "./useSlideContent";
import { useSlideDrop } from "./useSlideDrop";
import { useSlideSearch } from "./useSlideSearch";
import "../pdf/pdf.css";
import "./slides.css";

/** Why a deck did not open, in words the person can act on. */
function openFailure(error: WireError): string {
  if (error.kind === "Altered") {
    return "It is protected, and it was changed or damaged after it was protected, so Kern does not open it.";
  }
  if (error.kind === "UnsupportedEncryption") {
    return `It is protected in a way Kern cannot open: ${errorText(error)}`;
  }
  return errorText(error);
}

// A PowerPoint deck as a document tab shows it: the text tools, the list of slides, the slide in
// view and its speaker notes. It takes the props of the text editor, so one `DocView` can stand for either.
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
  const session = useRef<TextSession | null>(null);
  useDeckDocController(tabId, deck, session);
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
    body = (
      <DeckBody
        tabId={tabId}
        path={path}
        here={props.location ?? tabPlace(tabId)}
        deck={deck}
        active={active}
        session={session}
      />
    );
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
                {deck.modified ? "Discard my changes and reload" : "Reload"}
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
          {deck.converted && (
            <ConvertedNotice
              key={`converted-${deck.opening}`}
              lost={deck.notCarried}
              slides={deck.slides}
            />
          )}
          <FontsNotice key={`fonts-${deck.opening}`} replaced={deck.replacedFonts} />
          <ProblemsNotice
            key={`problems-${deck.opening}`}
            problems={deck.problems}
            slides={deck.slides}
          />
        </>
      )}
      {body}
      {active && deck.asks && (
        <SaveQuestions
          noun="presentation"
          asks={deck.asks.questions}
          onSave={deck.asks.agree}
          onClose={deck.dropAsks}
        />
      )}
      {active && <SlidePrompts path={path} deck={deck} />}
      {active && deck.password && (
        <PasswordPrompt
          path={path}
          wrong={deck.password.wrong}
          onSubmit={deck.unlock}
          onCancel={deck.giveUp}
        />
      )}
      {deck.phase === "ready" && deck.heldElsewhere && (
        <div className="kern-doc-banner" role="status" data-testid="slides-held">
          <p>{deck.heldElsewhere}</p>
        </div>
      )}
    </section>
  );
}

// The panes of an open deck, and the actions that act on them.
function DeckBody({
  tabId,
  path,
  here,
  deck,
  active,
  session: sessionRef,
}: {
  tabId: string;
  path: WirePath;
  /** Where the deck is shown. */
  here: Location;
  deck: Deck;
  active: boolean;
  /** Where the document controller reaches the typing under way. */
  session: React.RefObject<TextSession | null>;
}) {
  const { handle } = deck;
  const [rich, setRich] = useState<RichView | null>(null);
  /** The macro being run, and a count that starts each run afresh. */
  const [macro, setMacro] = useState<{ request: MacroRequest; run: number } | null>(null);
  const runs = useRef(0);
  // Master view shows the masters and layouts where the slides are, each drawn and edited as one.
  const master = rich === "master";
  const design = useRead(`${handle}/${master}`, deck.edits, () =>
    master && handle !== undefined ? slidesDesign(handle) : Promise.resolve(null)
  );
  const pages = useMemo(
    () =>
      design.value?.masters.flatMap((m) =>
        [m, ...m.layouts].map((p) => ({ id: p.page, name: p.name, hidden: false }))
      ),
    [design.value]
  );
  const slides = (master && pages) || deck.slides;
  // The deck opens at the slide and zoom it was left at, as far as it still has that slide.
  const [left] = useState(() => currentPlace(tabId).slides);
  // The slide in view is kept by its id, so that it stays in view when slides are added, moved
  // or taken away; where it was tells which slide takes its place.
  const [place, setPlace] = useState(() => {
    const index = Math.max(
      0,
      slides.findIndex((s) => s.id === left?.slide)
    );
    return { id: slides[index]?.id, index };
  });
  const found = slides.findIndex((s) => s.id === place.id);
  const shown = found >= 0 ? found : Math.min(place.index, slides.length - 1);
  if (place.index !== shown || place.id !== slides[shown]!.id) {
    setPlace({ id: slides[shown]!.id, index: shown });
  }
  const slidesNow = useRef(slides);
  const shownNow = useRef(shown);
  useLayoutEffect(() => {
    slidesNow.current = slides;
    shownNow.current = shown;
  });
  // A show of this deck ends with it: the engine's deck it reads is closed.
  useEffect(() => {
    if (handle === undefined) return;
    return () => void showEnd(handle)?.catch(() => undefined);
  }, [handle]);
  const setCurrent = useCallback((to: number | ((at: number) => number)) => {
    setPlace((old) => {
      const list = slidesNow.current;
      const held = list.findIndex((s) => s.id === old.id);
      const from = held >= 0 ? held : Math.min(old.index, list.length - 1);
      const index = typeof to === "function" ? to(from) : to;
      return { id: list[index]?.id, index };
    });
  }, []);
  const [zoom, setZoom] = useState<Zoom>(
    left?.zoom != null ? { fit: false, factor: clampZoom(left.zoom) } : FIT_WIDTH
  );
  const slide = slides[shown]!;
  const named = slide.name ? `: ${slide.name}` : "";
  const slideLabel = `${master ? "Master or layout" : "Slide"} ${shown + 1} of ${slides.length}${named}`;
  // The slide to come back to from master view.
  const back = useRef(place);
  const openRich = (view: RichView | null) => {
    const next = view === rich ? null : view;
    if (next === "master") {
      back.current = place;
      setPlace({ id: undefined, index: 0 });
    } else if (master) {
      setPlace(back.current);
    }
    setRich(next);
  };
  const openRichNow = useRef(openRich);
  useLayoutEffect(() => {
    openRichNow.current = openRich;
  });
  const load = useSlideContent(deck, slide.id);
  const view = useSlidesView((s) => s.byTab[tabId] ?? SLIDES_VIEW_START);
  const patch = useSlidesView((s) => s.patch);
  const clear = useSlidesView((s) => s.clear);
  useSlideSearch(tabId, handle, slides, shown);
  const find = useSlideFind((s) => s.byTab[tabId]);
  const match = find?.open ? find.matches[find.current] : undefined;
  const thumbs = useChangedSlides();
  const [replacing, setReplacing] = useState(0);
  const [linking, setLinking] = useState(false);
  const [sizing, setSizing] = useState(false);
  const [shaping, setShaping] = useState<"insert" | "crop" | null>(null);
  const [styling, setStyling] = useState(false);
  const [customising, setCustomising] = useState(false);
  const [dialog, setDialog] = useState<"size" | "background" | null>(null);
  const [securing, setSecuring] = useState(false);
  const [output, setOutput] = useState<OutputKind | null>(null);
  const [panel, setPanel] = useState(false);
  const [listMenu, setListMenu] = useState<{ x: number; y: number } | null>(null);
  const [layoutFor, setLayoutFor] = useState<"new" | "layout" | null>(null);
  const [naming, setNaming] = useState<"section" | "renameSection" | null>(null);
  // Slides chosen with the one in view; it alone when the list was only clicked.
  const [picked, setPicked] = useState<readonly number[]>([]);
  const chosen = useMemo(() => {
    const here = slides.filter((s) => picked.includes(s.id)).map((s) => s.id);
    return new Set(here.includes(slide.id) ? here : [slide.id]);
  }, [picked, slides, slide.id]);
  const pasteReady = useRef(false);
  const [menuAt, setMenuAt] = useState<{ x: number; y: number; first?: MenuSection[] } | null>(
    null
  );
  // A match of find and replace to select once its slide is read.
  const [showing, setShowing] = useState<TextRange | null>(null);

  // What the session asks of the view as it stands when it asks.
  const seen = { slide: slide.id, content: load.content, deck, refresh: load.refresh };
  const now = useRef({ ...seen, mark: thumbs.mark, grid: view.grid });
  useLayoutEffect(() => {
    now.current = { ...seen, mark: thumbs.mark, grid: view.grid };
  });
  // One for each open handle, made with it so that the slide never shows without one.
  const session = useMemo(() => {
    if (handle === undefined) return null;
    return new TextSession({
      handle,
      slide: () => now.current.slide,
      size: () => now.current.deck,
      grid: () => now.current.grid,
      layers: () => now.current.content?.layers ?? [],
      controls: () => now.current.content?.controls ?? [],
      readOnly: () => now.current.deck.readOnly,
      say: (text) => useOps.getState().notify(text),
      // A slide just made is not in the list yet: its id is enough.
      show: (id) => setPlace((old) => ({ ...old, id })),
      changed: (answer) => {
        now.current.deck.edited(answer);
        now.current.mark([...answer.redrawn, ...answer.layers.map((l) => l.slide)]);
        const here = now.current.slide;
        if (answer.redrawn.includes(here) || answer.layers.some((l) => l.slide === here)) {
          now.current.refresh();
        }
      },
    });
  }, [handle]);
  useEffect(() => {
    session?.open();
    sessionRef.current = session;
    return () => {
      session?.close();
      sessionRef.current = null;
    };
  }, [session, sessionRef]);
  const textView = useSyncExternalStore(
    session ? session.subscribe : subscribeNothing,
    session ? session.snapshot : noText
  );
  useEffect(() => session?.leave(), [session, slide.id]);
  const marks = useSlideSpelling(handle, slide.id, load.content, tabId, textView.selection);
  /** The menu at a place of the window, over `mark` where it is one. */
  const openMenu = (x: number, y: number, mark?: SlideMark) => {
    if (!mark) {
      setMenuAt({ x, y });
      return;
    }
    const { target, from, to, word, language } = mark;
    void spellSections({
      word,
      language,
      document: tabId,
      replace:
        session && !deck.readOnly
          ? (text) => session.replace({ target, from, to }, text)
          : undefined,
    }).then((first) => setMenuAt({ x, y, first }));
  };
  useSlideDrop(tabId, deck.readOnly ? null : session, deck);
  useEffect(() => {
    if (!session || !showing || showing.target.slide !== slide.id || !load.content) return;
    const layer = layerOfShape(load.content.layers, showing.target.shape);
    if (layer !== undefined) session.show(showing, layer);
    setShowing(null);
  }, [session, showing, slide.id, load.content]);

  useEffect(() => {
    if (master) return;
    notePlace(tabId, { slides: { slide: slide.id, zoom: zoom.fit ? null : zoom.factor } });
  }, [tabId, slide.id, zoom, master]);
  useEffect(() => {
    patch(tabId, { slide: shown, slides: slides.length });
  }, [patch, tabId, shown, slides.length]);
  useEffect(() => () => clear(tabId), [clear, tabId]);

  const goTo = useCallback(
    (index: number) => {
      setPicked([]);
      setCurrent(Math.max(0, Math.min(index, slides.length - 1)));
    },
    [slides.length, setCurrent]
  );
  const pick = (index: number, how: "add" | "range") => {
    const id = slides[index]!.id;
    if (how === "range") {
      const [from, to] = [Math.min(shown, index), Math.max(shown, index)];
      setPicked(slides.slice(from, to + 1).map((s) => s.id));
    } else if (!chosen.has(id)) {
      setPicked([...chosen, id]);
      setCurrent(index);
    } else if (chosen.size > 1) {
      const rest = [...chosen].filter((c) => c !== id);
      setPicked(rest);
      setCurrent(slides.findIndex((s) => s.id === rest[rest.length - 1]));
    }
  };

  const ids = () => slides.map((s) => s.id);
  const canSlide = (verb: SlideVerb) => {
    if (master) return false;
    if (verb === "copy") return true;
    if (deck.readOnly || session === null) return false;
    const section = sectionOf(deck.sections, slide.id);
    if (verb === "paste" || verb === "pasteSource") return pasteReady.current;
    if (verb === "renameSection" || verb === "removeSection") return section !== undefined;
    if (verb === "up" || verb === "down" || verb === "top" || verb === "bottom") {
      return movePlace(ids(), chosen, verb) !== null;
    }
    return true;
  };
  const slideDo = (verb: SlideVerb) => {
    if (master) return;
    if (!session || !canSlide(verb)) return;
    const list = [...chosen];
    const op = (o: SlideOp) => session.deck({ type: "slides", op: o }, ids());
    const copy = () =>
      slidesCopySlides(session.handle, list).then(
        () => {
          pasteReady.current = true;
          return true;
        },
        (e: unknown) => {
          useOps.getState().notify(`The slides were not copied: ${errorText(toWireError(e))}`);
          return false;
        }
      );
    switch (verb) {
      case "new":
        setLayoutFor("new");
        break;
      case "layout":
        setLayoutFor("layout");
        break;
      case "duplicate":
        op({ type: "duplicate", slides: list });
        break;
      case "delete":
        setPicked([]);
        op({ type: "delete", slides: list });
        break;
      case "up":
      case "down":
      case "top":
      case "bottom":
        setPicked(list);
        op({ type: "move", slides: list, to: movePlace(ids(), chosen, verb)! });
        break;
      case "hide":
        op({
          type: "hide",
          slides: list,
          hidden: slides.some((s) => chosen.has(s.id) && !s.hidden),
        });
        break;
      case "reset":
        op({ type: "reset", slides: list });
        break;
      case "copy":
        void copy();
        break;
      case "cut":
        void copy().then((copied) => {
          if (copied) op({ type: "delete", slides: list });
        });
        break;
      case "paste":
      case "pasteSource":
        session.deck(
          {
            type: "pasteSlides",
            at: shown + 1,
            look: verb === "paste" ? "target" : "source",
          },
          ids()
        );
        break;
      case "section":
      case "renameSection":
        setNaming(verb);
        break;
      case "size":
      case "background":
        setDialog(verb);
        break;
      case "removeSection":
        op({
          type: "setSection",
          at: sectionOf(deck.sections, slide.id)!.slides[0]!,
          name: null,
        });
        break;
    }
  };
  const dropSlides = (index: number) => {
    if (master) return;
    const rest = slides.slice(0, index).filter((s) => !chosen.has(s.id)).length;
    const order = ids();
    const kept = order.filter((id) => !chosen.has(id));
    const made = [
      ...kept.slice(0, rest),
      ...order.filter((id) => chosen.has(id)),
      ...kept.slice(rest),
    ];
    if (made.some((id, i) => id !== order[i])) {
      session?.deck({ type: "slides", op: { type: "move", slides: [...chosen], to: rest } }, order);
    }
  };
  const slideNow = useRef({ slideDo, canSlide });
  useLayoutEffect(() => {
    slideNow.current = { slideDo, canSlide };
  });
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
    [slides.length, setCurrent]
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
        toggleGrid: () => patch(tabId, { grid: !useSlidesView.getState().byTab[tabId]?.grid }),
        slide: (verb) => slideNow.current.slideDo(verb),
        canSlide: (verb) => slideNow.current.canSlide(verb),
        toggleNotes: () =>
          patch(tabId, { notes: !(useSlidesView.getState().byTab[tabId]?.notes ?? true) }),
        present: (from, presenter = false, how = {}) => {
          const at = deckNow.current;
          if (at.handle === undefined) return;
          showStart({
            handle: at.handle,
            from: from === "current" ? (slidesNow.current[shownNow.current]?.id ?? null) : null,
            custom: how.custom ?? null,
            rehearse: how.rehearse ?? false,
            presenter,
            readOnly: at.readOnly,
            macrosAllowed: macrosAllowed(at.handle),
            width: at.width,
            height: at.height,
            slides: at.slides,
          }).catch((e: unknown) =>
            useOps.getState().notify(`The slide show did not start: ${errorText(toWireError(e))}`)
          );
        },
        reload: () => deckNow.current.askReload(),
        canReload: () => deckNow.current.phase === "ready",
        canView: () => deckNow.current.phase === "ready",
        openFind: () => useSlideFind.getState().open(tabId),
        text: () => session,
        picked: () => session !== null && session.snapshot().selection.kind !== "none",
        typing: () => session?.snapshot().selection.kind === "text",
        canEdit: () => deckNow.current.phase === "ready" && !deckNow.current.readOnly,
        undoName: () => deckNow.current.undoName,
        redoName: () => deckNow.current.redoName,
        openReplace: () => setReplacing((n) => n + 1),
        openLink: () => setLinking(true),
        openTable: () => setSizing(true),
        openShapes: () => setShaping("insert"),
        openCrop: () => setShaping("crop"),
        openTextSettings: () => setStyling(true),
        openCustomShows: () => setCustomising(true),
        askPassword: () => setSecuring(true),
        openOutput: (kind) => setOutput(kind),
        removePassword: () => {
          void (async () => {
            await session?.idle();
            await deckNow.current.setPassword(null);
          })();
        },
        hasPassword: () => deckNow.current.protected,
        togglePanel: () => setPanel((open) => !open),
        openRich: (view) => openRichNow.current(view),
        focusTool: (tool) => document.getElementById(toolId(tabId, tool))?.focus(),
        findStep: (direction) => {
          const found = useSlideFind.getState();
          if (found.byTab[tabId]?.open) found.step(tabId, direction);
          else found.open(tabId);
        },
      }),
    [tabId, zoomBy, patch, step, session]
  );

  const backend = useCallback(
    (b: Parameters<Deck["learned"]>[0]["backend"]) => deckNow.current.learned({ backend: b }),
    []
  );

  // Escape leaves master view once nothing on the page is picked; what was changed stays.
  useEffect(() => {
    if (!master || !active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (session && session.snapshot().selection.kind !== "none") return;
      openRichNow.current(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [master, active, session]);

  const giveBack = () =>
    document
      .querySelector<HTMLElement>(`[data-tab-id="${tabId}"] [data-testid="slide-input"]`)
      ?.focus();

  if (handle === undefined || session === null) return null;
  return (
    <>
      {!deck.readOnly && (
        <TextToolbar
          tabId={tabId}
          session={session}
          view={textView}
          onLink={() => setLinking(true)}
          onDone={giveBack}
        />
      )}
      <SlideFindBar tabId={tabId} />
      <KeepShowInk handle={handle} session={session} readOnly={deck.readOnly} />
      <KeepShowTimings handle={handle} session={session} readOnly={deck.readOnly} />
      <ShowMacros handle={handle} session={session} />
      {macro && (
        <MacroRun
          key={macro.run}
          handle={handle}
          request={macro.request}
          start={(hear) =>
            session.macro((changed) =>
              slidesRunMacro(handle, macro.request, (event) =>
                event.type === "changed" ? changed(event) : hear(event)
              )
            )
          }
          onClose={() => setMacro(null)}
        />
      )}
      {replacing > 0 && (
        <ReplaceBar
          handle={handle}
          session={session}
          slides={slides}
          current={shown}
          focus={replacing}
          onShow={(range) => {
            const at = slides.findIndex((s) => s.id === range.target.slide);
            if (at >= 0) setCurrent(at);
            setShowing(range);
          }}
          onClose={() => setReplacing(0)}
        />
      )}
      <div
        className="kern-slides-body"
        // The menu key over an unknown word at the caret, ahead of what else takes the key.
        onKeyDownCapture={(e) => {
          if (e.key !== "ContextMenu" && !(e.key === "F10" && e.shiftKey)) return;
          // The notes box opens a menu of its own.
          if ((e.target as Element).closest("[data-testid='slide-notes']")) return;
          const mark = markAtCaret(marks, textView.selection);
          if (!mark) return;
          e.preventDefault();
          e.stopPropagation();
          const drawn = e.currentTarget.querySelector(`[data-mark="${marks.indexOf(mark)}"]`);
          const box = drawn?.getBoundingClientRect();
          openMenu(box?.left ?? 0, box?.bottom ?? 0, mark);
        }}
      >
        {view.strip && (
          <SlideStrip
            key={deck.opening}
            handle={handle}
            opening={deck.opening}
            slides={slides}
            width={deck.width}
            height={deck.height}
            current={shown}
            versions={thumbs.versions}
            onChoose={goTo}
            chosen={chosen}
            sections={deck.sections}
            onPick={pick}
            onSlide={slideDo}
            onDrop={dropSlides}
            onMenu={(x, y) => setListMenu({ x, y })}
          />
        )}
        <div className="kern-slides-centre">
          {/* Outside the canvas, which is made afresh for each slide: a region that is new to
              the page is not announced. */}
          <p className="kern-visually-hidden" aria-live="polite" data-testid="slide-announced">
            {slideLabel}
          </p>
          <SlideCanvas
            key={`${deck.opening}/${slide.id}`}
            handle={handle}
            slide={slide.id}
            label={slideLabel}
            overlay={
              rich === "ink" &&
              !deck.readOnly && (
                <InkOverlay
                  session={session}
                  slide={slide.id}
                  width={deck.width}
                  height={deck.height}
                />
              )
            }
            width={deck.width}
            height={deck.height}
            content={load.content}
            error={load.error}
            zoom={zoom}
            onFactor={onFactor}
            onZoomBy={zoomBy}
            onStep={step}
            onBackend={backend}
            marks={marks}
            onMenu={(x, y, at) =>
              openMenu(x, y, at ? markAtPoint(marks, load.content?.layers ?? [], at) : undefined)
            }
            grid={view.grid}
            onOutdated={load.refresh}
            highlight={match && match.slide === slide.id ? match.layer : undefined}
            session={session}
            view={textView}
            edited={deck.edits > 0}
            dropTab={deck.readOnly ? undefined : tabId}
          />
          {view.notes && !master && (
            <SlideNotes
              key={`notes/${deck.opening}/${slide.id}`}
              tabId={tabId}
              slide={slide.id}
              notes={load.content?.notes}
              readOnly={deck.readOnly}
              session={session}
            />
          )}
        </div>
        {panel && session && !deck.readOnly && (
          <ObjectPanel
            session={session}
            view={textView}
            slide={slide.id}
            layers={load.content?.layers ?? []}
            onClose={() => setPanel(false)}
          />
        )}
        {rich && session && (
          <RichViews
            open={rich}
            view={textView}
            layers={load.content?.layers ?? []}
            session={session}
            handle={handle}
            slide={slide.id}
            edits={deck.edits}
            readOnly={deck.readOnly}
            onClose={() => openRich(null)}
            onRunMacro={(request) => setMacro({ request, run: ++runs.current })}
          />
        )}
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
      {active && linking && (
        <LinkDialog
          slides={slides}
          onLink={(link) => session.link(link)}
          onClose={() => setLinking(false)}
        />
      )}
      {active && menuAt && <SlideMenu tabId={tabId} {...menuAt} onClose={() => setMenuAt(null)} />}
      {active && listMenu && (
        <SlideMenu tabId={tabId} {...listMenu} list onClose={() => setListMenu(null)} />
      )}
      {active && layoutFor && (
        <LayoutDialog
          handle={handle}
          title={layoutFor === "new" ? "New slide" : "Change layout"}
          onPick={(layout) =>
            session.deck(
              {
                type: "slides",
                op:
                  layoutFor === "new"
                    ? { type: "add", at: shown + 1, layout }
                    : { type: "changeLayout", slides: [...chosen], layout },
              },
              ids()
            )
          }
          onClose={() => setLayoutFor(null)}
        />
      )}
      {active && naming && (
        <SectionDialog
          title={naming === "section" ? "Add section" : "Rename section"}
          name={naming === "section" ? "" : (sectionOf(deck.sections, slide.id)?.name ?? "")}
          onName={(name) =>
            session.deck(
              {
                type: "slides",
                op: {
                  type: "setSection",
                  at:
                    naming === "section"
                      ? slide.id
                      : sectionOf(deck.sections, slide.id)!.slides[0]!,
                  name,
                },
              },
              ids()
            )
          }
          onClose={() => setNaming(null)}
        />
      )}
      {active && dialog === "size" && (
        <SlideSizeDialog
          width={deck.width}
          height={deck.height}
          onSize={(width, height, scale) =>
            session.deck({ type: "slides", op: { type: "setSize", width, height, scale } }, ids())
          }
          onClose={() => setDialog(null)}
        />
      )}
      {active && securing && (
        <SetPasswordDialog
          changing={deck.protected}
          onSet={(password) => {
            void (async () => {
              await session?.idle();
              await deckNow.current.setPassword(password);
            })();
          }}
          onClose={() => setSecuring(false)}
        />
      )}
      {active && output && handle !== undefined && (
        <SlideOutput
          kind={output}
          path={path}
          here={here}
          handle={handle}
          deck={{ slides: deck.slides, current: slide.id, selected: chosen }}
          settle={async () => session?.idle()}
          onClose={() => setOutput(null)}
        />
      )}
      {active && dialog === "background" && (
        <BackgroundDialog
          onPicture={(tile, all) => session.pictureFill([], tile, all ? ids() : [...chosen])}
          onFill={(fill, all) =>
            session.deck(
              {
                type: "slides",
                op: { type: "setBackground", slides: all ? ids() : [...chosen], fill },
              },
              ids()
            )
          }
          onClose={() => setDialog(null)}
        />
      )}
      {active && styling && (
        <TextSettingsDialog
          onApply={({ paragraph, run, list }) => {
            if (Object.keys(paragraph).length > 0) session?.paragraph(paragraph);
            if (Object.keys(run).length > 0) session?.format(run);
            if (list !== null) session?.setList(list);
          }}
          onPictureBullet={() => session?.pictureBullet()}
          onClose={() => setStyling(false)}
        />
      )}
      {active && customising && session && (
        <CustomShows
          handle={handle}
          slide={slide.id}
          edits={deck.edits}
          slides={deck.slides}
          readOnly={deck.readOnly}
          onEdit={(op) => void session.send({ type: "customShow", op })}
          onShow={(custom) => {
            setCustomising(false);
            slidesController(tabId)?.present("start", false, { custom });
          }}
          onClose={() => setCustomising(false)}
        />
      )}
      {active && shaping && (
        <ShapeDialog
          title={shaping === "crop" ? "Crop to shape" : "Insert shape"}
          onChoose={(preset) =>
            shaping === "crop"
              ? session?.cropToShape(preset)
              : session?.insertObject({ kind: "shape", preset })
          }
          onClose={() => setShaping(null)}
        />
      )}
      {active && sizing && (
        <TableDialog
          onInsert={(rows, columns) => session?.insertObject({ kind: "table", rows, columns })}
          onClose={() => setSizing(false)}
        />
      )}
    </>
  );
}

// What the document actions and the close question reach of an open deck. A deck has no state to
// hand to another window, so a clean one is opened afresh there and a changed one is not moved:
// its changes would be lost with this window.
function useDeckDocController(
  tabId: string,
  deck: Deck,
  session: React.RefObject<TextSession | null>
): void {
  const latest = useRef(deck);
  useLayoutEffect(() => {
    latest.current = deck;
  });
  useEffect(() => {
    const ready = () => latest.current.phase === "ready";
    // Keys still with the engine are changes too.
    const changed = () => latest.current.modified || (session.current?.changing() ?? false);
    return registerDoc(tabId, {
      save: () => {
        void session.current?.idle().then(() => latest.current.save());
      },
      askSaveAs: () => {
        void session.current?.idle().then(() => latest.current.askSaveAs());
      },
      canSave: () =>
        ready() &&
        !latest.current.saving &&
        // An old presentation's Save asks for the new file, changed or not.
        (latest.current.saveAsOnly !== null ||
          (!latest.current.readOnly && (changed() || latest.current.change === "gone"))),
      canSaveAs: () => ready() && !latest.current.saving,
      whySaveRefused: () => {
        const d = latest.current;
        if (!ready()) return null;
        if (d.saving) return "A save is already under way.";
        if (d.saveAsOnly) return null;
        if (d.heldElsewhere) return d.heldElsewhere;
        return d.readOnly
          ? "This presentation is read-only. Use Save As to keep it in another file."
          : null;
      },
      closeRisk: () => {
        const d = latest.current;
        if (!ready() || !(changed() || d.change === "gone")) return null;
        return {
          dirty: changed(),
          deleted: d.change === "gone",
          // The close question's Save would have nowhere to write.
          readOnly: d.readOnly || d.saveAsOnly !== null,
        };
      },
      saveForClose: async () => {
        await session.current?.idle();
        return latest.current.saveForClose();
      },
      snapshot: () => null,
      settled: ready,
      setMoving: () => undefined,
      busy: () => latest.current.saving,
      whyNotMovable: () =>
        changed()
          ? "it has changes that are not saved (save this presentation before moving it to another window)"
          : null,
    });
  }, [tabId, session]);
}

/** How long the typing rests before the slide list draws what changed, in milliseconds. */
const THUMBNAIL_REST_MS = 600;

/** How often each slide changed, counted up once its changes rest. */
function useChangedSlides() {
  const [versions, setVersions] = useState<ReadonlyMap<number, number>>(() => new Map());
  const waiting = useRef(new Set<number>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    []
  );
  const mark = useCallback((slides: number[]) => {
    slides.forEach((s) => waiting.current.add(s));
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const changed = [...waiting.current];
      waiting.current.clear();
      setVersions((old) => {
        const next = new Map(old);
        changed.forEach((s) => next.set(s, (next.get(s) ?? 0) + 1));
        return next;
      });
    }, THUMBNAIL_REST_MS);
  }, []);
  return { versions, mark };
}

const subscribeNothing = () => () => undefined;
const noText = () => NO_TEXT_VIEW;
