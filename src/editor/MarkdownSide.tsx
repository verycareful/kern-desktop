// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useRef, type RefObject } from "react";
import type { EditorView } from "@codemirror/view";
import {
  EVENT_HEADING_ASKED,
  headingTake,
  on,
  pathKey,
  toWireError,
  type WirePath,
  type WireRendered,
} from "../ipc";
import { errorText } from "../ops/error-text";
import { useOps } from "../ops/useOps";
import { LinkPrompt } from "../pdf/LinkPrompt";
import { useLinkPrompt } from "../pdf/pdf-link-prompt";
import { setExternalDiagnostics } from "./diagnostics";
import { MarkdownPreview, type MarkdownPreviewHandle, type PageProblem } from "./MarkdownPreview";
import { headingLine } from "./heading-line";
import { followPreviewLink } from "./preview-links";
import { usePreviewTheme } from "./preview-theme";
import { useEditorDoc } from "./useEditorDoc";
import { problemDiagnostics, useRendered } from "./useRendered";
import { ScrollSync, scrollTextToLine, textTopLine } from "./scroll-sync";
import { openSearchPanel } from "@codemirror/search";
import type { MarkdownView } from "./markdown-view";
import {
  closePreviewFind,
  forgetPreviewFind,
  openPreviewFind,
  previewFindOpen,
  registerMarkdownFind,
  searchPreview,
} from "./preview-find";
import { PreviewFindBar } from "./PreviewFindBar";

// The Markdown side of a Markdown file's editor: kernkraft renders the text
// after each pause in typing (useRendered); the render is shown in the
// preview, and the problems of the render and of the page that finished it
// are marked on the lines they are about while errors are shown. It is a
// component of its own so that the text it follows renders it, and not the
// editor.

export function MarkdownSide(props: {
  tabId: string;
  view: EditorView;
  path: WirePath;
  name: string;
  showErrors: boolean;
  /**
   * The tab's view: in Edit the page is not drawn; side by side the two are kept scrolled in
   * step. Side by side when not given.
   */
  mdView?: MarkdownView;
  /**
   * False while the tab is in the background: its page is hidden and cannot lay out a diagram,
   * so a render waits until the tab is shown. True when not given.
   */
  active?: boolean;
  preview?: RefObject<MarkdownPreviewHandle | null>;
  /** The source line the preview was left at; its start when not given. */
  startTop?: number;
  /** The source line now at the top of the text. */
  textTop?: () => number;
  /** A link asked for the heading at source line `line`; the preview goes there by itself. */
  onHeading?: (line: number) => void;
  /** The user has scrolled the preview; `line` is the source line now at its top. */
  onPreviewTop?: (line: number) => void;
}) {
  const { tabId, view, path, name, showErrors } = props;
  const own = useRef<MarkdownPreviewHandle>(null);
  const preview = props.preview ?? own;
  const mdView = props.mdView ?? "split";
  const syncScroll = mdView === "split";
  const sync = useRef<ScrollSync | null>(null);
  const doc = useEditorDoc(view);
  const { rendered, source, error } = useRendered(path, doc);
  const theme = usePreviewTheme();
  const linkUrl = useLinkPrompt((s) => s.byTab[tabId]);
  const closeLink = useLinkPrompt((s) => s.close);

  // Problems of a render the text has moved on from would land on the wrong lines; the next
  // render brings them again.
  useEffect(() => {
    if (!view.dom.isConnected) return;
    if (showErrors && (!source || source !== view.state.doc)) return;
    const list =
      showErrors && rendered && source ? problemDiagnostics(source, rendered.problems) : null;
    view.dispatch({ effects: setExternalDiagnostics.of({ source: "markdown", list }) });
  }, [rendered, source, showErrors, view]);

  // The page's last problems, to mark again when the setting is turned back on.
  const lastPage = useRef<{ problems: PageProblem[]; from: WireRendered } | null>(null);
  const markPage = () => {
    const last = lastPage.current;
    if (!last || !showErrors || !view.dom.isConnected) return;
    if (last.from !== rendered || !source || source !== view.state.doc) return;
    const list = problemDiagnostics(source, last.problems, "preview");
    view.dispatch({ effects: setExternalDiagnostics.of({ source: "preview", list }) });
  };

  useEffect(() => {
    if (!view.dom.isConnected) return;
    if (showErrors) markPage();
    else view.dispatch({ effects: setExternalDiagnostics.of({ source: "preview", list: null }) });
    // markPage reads this render's values; it runs again only when the setting changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showErrors, view]);

  // A file renamed to another type keeps its editor and loses this side, and its problems with it.
  useEffect(
    () => () => {
      if (!view.dom.isConnected) return;
      view.dispatch({
        effects: (["markdown", "preview"] as const).map((source) =>
          setExternalDiagnostics.of({ source, list: null })
        ),
      });
    },
    [view]
  );

  // The render the page last finished drawing.
  const drawn = useRef<WireRendered | null>(null);
  const onProblems = (problems: PageProblem[], from: WireRendered) => {
    drawn.current = from;
    onDrawn();
    lastPage.current = { problems, from };
    markPage();
  };

  useEffect(() => {
    if (!syncScroll) return;
    const s = new ScrollSync({
      scrollText: (line) => {
        if (view.dom.isConnected) scrollTextToLine(view, line);
      },
      scrollPreview: (line) => void preview.current?.scrollToLine(line),
    });
    sync.current = s;
    // One look per frame, however fast the wheel turns.
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (view.dom.isConnected) s.textScrolled(textTopLine(view));
      });
    };
    view.scrollDOM.addEventListener("scroll", onScroll);
    return () => {
      view.scrollDOM.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
      sync.current = null;
    };
  }, [syncScroll, view, preview]);

  // The preview's first render is shown where the preview was left, or side by side where the
  // text is. The page may still grow as it draws maths and diagrams, so it is placed again when
  // it reports them done (its problems, an empty list included), unless the user has scrolled it.
  const placing = useRef<"first" | "again" | null>("first");
  const shown = (props.active ?? true) && mdView !== "edit";
  // The line of the heading a link asked for, until the preview is there.
  const headingAt = useRef<number | null>(null);
  const place = () => {
    const left = mdView === "split" ? props.textTop?.() : props.startTop;
    const line = headingAt.current ?? left ?? 1;
    if (line <= 1 && headingAt.current === null) return false;
    if (sync.current) sync.current.placePreview(line);
    else void preview.current?.scrollToLine(line);
    return true;
  };
  const placeFirst = () => {
    if (!rendered || !shown || placing.current !== "first") return;
    const moved = place();
    if (moved && drawn.current !== rendered) placing.current = "again";
    else {
      placing.current = null;
      headingAt.current = null;
    }
  };
  useEffect(() => {
    placeFirst();
    // `place` reads this render's values, and runs for the first render shown only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rendered, shown]);
  const placedAt = useRef<number | null>(null);
  const onPreviewScroll = (line: number) => {
    if (placing.current === "again") {
      // The first scroll is the placing's own; one away from it is the user's.
      placedAt.current ??= line;
      if (Math.abs(line - placedAt.current) < 1) return;
      placing.current = null;
      headingAt.current = null;
    }
    sync.current?.previewScrolled(line);
    props.onPreviewTop?.(line);
  };
  const onDrawn = () => {
    if (placing.current !== "again") return;
    placing.current = null;
    place();
    headingAt.current = null;
  };

  // ---- the heading a link to this file asked for ----
  const heading = useRef<string | null>(null);
  const goToHeading = () => {
    const wanted = heading.current;
    if (wanted === null || !rendered) return;
    heading.current = null;
    const line = headingLine(rendered.body, wanted);
    if (line === null) {
      useOps.getState().notify(`${name} has no heading #${wanted}`);
      return;
    }
    props.onHeading?.(line);
    if (mdView === "edit") return;
    headingAt.current = line;
    placing.current = "first";
    placeFirst();
  };
  const latestGo = useRef(goToHeading);
  useEffect(() => {
    latestGo.current = goToHeading;
    // With a render just arrived, a heading that waited for it is gone to.
    goToHeading();
  });
  const pathId = pathKey(path);
  useEffect(() => {
    let current = true;
    const take = () => {
      headingTake(path).then(
        (asked) => {
          if (!current || asked === null) return;
          heading.current = asked;
          latestGo.current();
        },
        (e: unknown) => {
          if (current) {
            const why = errorText(toWireError(e));
            useOps.getState().notify(`The heading asked for in ${name} is not known: ${why}`);
          }
        }
      );
    };
    const listening = on(EVENT_HEADING_ASKED, take);
    // One asked for before this listened is taken once it does.
    listening.then(take, () => undefined);
    return () => {
      current = false;
      listening.then(
        (off) => off(),
        () => undefined
      );
    };
    // `path` is read through `pathId`, which names the same path.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathId]);

  // Ctrl+F goes to the side in use: the preview when it is shown alone or has the focus, else
  // the text's own find.
  const viewNow = useRef(mdView);
  viewNow.current = mdView;
  useEffect(() => {
    const off = registerMarkdownFind(tabId, {
      preview: () => preview.current,
      find: () => {
        const v = viewNow.current;
        if (v === "preview" || (v === "split" && preview.current?.hasFocus())) {
          openPreviewFind(tabId);
        } else {
          view.focus();
          openSearchPanel(view);
        }
      },
    });
    return () => {
      off();
      forgetPreviewFind(tabId);
    };
  }, [tabId, view, preview]);

  // The preview's find bar goes with the preview.
  useEffect(() => {
    if (mdView === "edit") closePreviewFind(tabId);
  }, [mdView, tabId]);
  // A new render is searched once the page has drawn all of it: colours and diagrams replace the
  // text a match was marked in.
  const searchAgain = () => {
    if (previewFindOpen(tabId)) void searchPreview(tabId);
  };

  const why = error ? errorText(error) : null;
  useEffect(() => {
    if (why) useOps.getState().notify(`${name} could not be rendered: ${why}`);
    // Said once for each new reason.
  }, [why]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <MarkdownPreview
        ref={preview}
        rendered={rendered}
        shown={shown}
        name={name}
        theme={theme}
        onLink={(href) => void followPreviewLink(tabId, path, href)}
        onScrollLine={onPreviewScroll}
        bar={<PreviewFindBar tabId={tabId} onClose={() => preview.current?.focus()} />}
        onProblems={onProblems}
        onDrawn={searchAgain}
      />
      {linkUrl !== undefined && (
        <LinkPrompt url={linkUrl} holder="This document" onClose={() => closeLink(tabId)} />
      )}
    </>
  );
}
