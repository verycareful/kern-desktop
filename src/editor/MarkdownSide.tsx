// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useRef, type RefObject } from "react";
import type { EditorView } from "@codemirror/view";
import type { Text } from "@codemirror/state";
import type { WirePath, WireRendered } from "../ipc";
import { errorText } from "../ops/error-text";
import { useOps } from "../ops/useOps";
import { LinkPrompt } from "../pdf/LinkPrompt";
import { useLinkPrompt } from "../pdf/pdf-link-prompt";
import { setExternalDiagnostics } from "./diagnostics";
import { MarkdownPreview, type MarkdownPreviewHandle, type PageProblem } from "./MarkdownPreview";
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
  const { rendered, error } = useRendered(path, doc);
  const theme = usePreviewTheme();
  const linkUrl = useLinkPrompt((s) => s.byTab[tabId]);
  const closeLink = useLinkPrompt((s) => s.close);
  // The text each render was made from: a render only arrives for the text as it is.
  const renderedFrom = useRef(new WeakMap<WireRendered, Text>());

  useEffect(() => {
    if (!view.dom.isConnected) return;
    if (rendered) renderedFrom.current.set(rendered, view.state.doc);
    const list =
      showErrors && rendered ? problemDiagnostics(view.state.doc, rendered.problems) : null;
    view.dispatch({ effects: setExternalDiagnostics.of({ source: "markdown", list }) });
  }, [rendered, showErrors, view]);

  // The page's last problems, to mark again when the setting is turned back on.
  const lastPage = useRef<{ problems: PageProblem[]; from: WireRendered } | null>(null);
  const markPage = () => {
    const last = lastPage.current;
    // Problems of a render the text has moved on from would land on the wrong lines; the next
    // render brings them again.
    if (!last || !showErrors || !view.dom.isConnected) return;
    if (renderedFrom.current.get(last.from) !== view.state.doc) return;
    const list = problemDiagnostics(view.state.doc, last.problems, "preview");
    view.dispatch({ effects: setExternalDiagnostics.of({ source: "preview", list }) });
  };

  useEffect(() => {
    if (!view.dom.isConnected) return;
    if (showErrors) markPage();
    else view.dispatch({ effects: setExternalDiagnostics.of({ source: "preview", list: null }) });
    // markPage reads this render's values; it runs again only when the setting changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showErrors, view]);

  const onProblems = (problems: PageProblem[], from: WireRendered) => {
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
  const place = () => {
    const line = mdView === "split" ? (props.textTop?.() ?? 1) : (props.startTop ?? 1);
    if (line <= 1) return false;
    if (sync.current) sync.current.placePreview(line);
    else void preview.current?.scrollToLine(line);
    return true;
  };
  useEffect(() => {
    if (!rendered || !shown || placing.current !== "first") return;
    placing.current = place() ? "again" : null;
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
    }
    sync.current?.previewScrolled(line);
    props.onPreviewTop?.(line);
  };
  const onDrawn = () => {
    if (placing.current !== "again") return;
    placing.current = null;
    place();
  };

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

  // The preview's find bar goes with the preview; a new render is searched again.
  useEffect(() => {
    if (mdView === "edit") closePreviewFind(tabId);
  }, [mdView, tabId]);
  useEffect(() => {
    if (rendered && previewFindOpen(tabId)) void searchPreview(tabId);
  }, [rendered, tabId]);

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
        onLink={(href) => followPreviewLink(tabId, href)}
        onScrollLine={onPreviewScroll}
        bar={<PreviewFindBar tabId={tabId} onClose={() => preview.current?.focus()} />}
        onProblems={onProblems}
      />
      {linkUrl !== undefined && (
        <LinkPrompt url={linkUrl} holder="This document" onClose={() => closeLink(tabId)} />
      )}
    </>
  );
}
