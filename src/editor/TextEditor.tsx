// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import { EditorView, drawSelection, keymap, lineNumbers, type ViewUpdate } from "@codemirror/view";
import { history } from "@codemirror/commands";
import { search } from "@codemirror/search";
import {
  codeLanguage,
  displayPath,
  mimeOf,
  openDefault,
  pathKey,
  settingsGet,
  toWireError,
  type Location,
  type WireCodeLanguage,
  type WirePath,
} from "../ipc";
import { openInKern } from "../files/open-entries";
import { useViewSettings } from "../files/view-settings";
import { useOps } from "../ops/useOps";
import { useTabs } from "../store/tabs";
import { errorText } from "../ops/error-text";
import { recordRecent } from "../ops/record-recent";
import { FlashSpan, RepeatFlash } from "../ops/repeat-flash";
import { baseName } from "../ops/labels";
import { KEYS } from "./editor-keys";
import { ChangedOnDiskBanner } from "./ChangedOnDiskBanner";
import {
  DanglingLinkPrompt,
  ExternalModificationPrompt,
  RecreatePrompt,
  SaveAsDialog,
} from "./DocPrompts";
import { columnOf, useDocStatus } from "./doc-status";
import type { HandedDoc } from "./handed-doc";
import { ReadOnlyBanner } from "./ReadOnlyBanner";
import { MOVED_ONTO_OPEN } from "./read-only-text";
import { useTextDoc } from "./useTextDoc";
import { loadMarkdownKeys } from "./language";
import { codeColours } from "./code-colours";
import { diagnosticsSource, externalDiagnostics } from "./diagnostics";
import { nextDiagnostic, previousDiagnostic, setDiagnosticsEffect } from "@codemirror/lint";
import { errorEntries, registerErrors, useDocErrors, type ErrorEntry } from "./error-list";
import { ErrorPanel } from "./ErrorPanel";
import { EditorChecks } from "./EditorChecks";
import { MarkdownSide } from "./MarkdownSide";
import { MarkdownLayout } from "./MarkdownLayout";
import { isMarkdownPath, markdownViewOf } from "./markdown-view";
import type { MarkdownPreviewHandle } from "./MarkdownPreview";
import "./editor.css";

// The text editor of a document tab. CodeMirror
// 6 with line numbers, undo and redo, find and replace, and colouring by the
// file's language, which kernkraft names and colours after the text is shown
// (code-colours.ts) and which leaves the text plain when the file has none,
// with the syntax errors kernkraft finds marked (useSyntaxCheck.ts, diagnostics.ts). The text is CodeMirror's: the React side holds
// only what the user must be told (useTextDoc), and the cursor position goes
// to the status bar through its own store (doc-status.ts), so a cursor move
// does not render this component.
//
// The editor of a tab that is not shown stays mounted, hidden, so the edits,
// the undo history and the watch on the file survive a switch of tab.

/** The font size of the editor at zoom 1, before the zoom setting (store.rs ZOOM_MIN 0.25, ZOOM_MAX 5.0). */
const BASE_FONT_SIZE = "var(--kern-editor-font-size, 13px)";

const zoomTheme = (zoom: number): Extension =>
  EditorView.theme({ "&": { fontSize: `calc(${BASE_FONT_SIZE} * ${zoom})` } });

/** A zoom the settings did not give as a finite number is the unzoomed size. */
const safeZoom = (z: unknown): number => (typeof z === "number" && Number.isFinite(z) ? z : 1);

/** Puts the cursor on `entry`, in view, and gives the editor the focus. */
function goTo(v: EditorView, entry: ErrorEntry) {
  const at = Math.min(entry.from, v.state.doc.length);
  v.dispatch({ selection: { anchor: at }, scrollIntoView: true });
  v.focus();
}

export function TextEditor(props: {
  tabId: string;
  path: WirePath;
  active: boolean;
  /** Where the document is open; a tab of `tabId` when not given. */
  location?: Location;
  /** The document as another window handed it over. */
  handed?: HandedDoc;
  /** Registered as open here before the editor mounted. */
  registered?: boolean;
  /**
   * Called once: with ok when the document is open and registered with the backend, else with why
   * it is not (the file could not be opened, the registration was refused). A document moved here
   * from another window is acknowledged on it.
   */
  onSettled?: (result: { ok: true } | { ok: false; reason: string }) => void;
}) {
  const { tabId, path, active } = props;
  const settled = useRef(false);
  const onSettled = useRef(props.onSettled);
  useLayoutEffect(() => {
    onSettled.current = props.onSettled;
  });
  const settle = (result: { ok: true } | { ok: false; reason: string }) => {
    if (settled.current) return;
    settled.current = true;
    onSettled.current?.(result);
  };
  const doc = useTextDoc(tabId, path, {
    location: props.location,
    handed: props.handed,
    registered: props.registered,
    onRegistered: (ok) =>
      settle(
        ok
          ? { ok: true }
          : { ok: false, reason: "the document could not be registered as open in this window" }
      ),
  });
  useEffect(() => {
    if (doc.phase === "failed") {
      settle({
        ok: false,
        reason: `${baseName(path)} could not be opened${doc.error ? `: ${errorText(doc.error)}` : ""}`,
      });
    }
    // `settle` only reads refs.
  }, [doc.phase]); // eslint-disable-line react-hooks/exhaustive-deps
  const wordWrap = useViewSettings((s) => s.wordWrap);
  const zoom = safeZoom(useViewSettings((s) => s.editorZoom));
  const showErrors = useViewSettings((s) => s.showErrors);
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  // The same view as state, for the parts that follow its text (EditorChecks).
  const [shownView, setShownView] = useState<EditorView | null>(null);
  // The file's language as kernkraft names it, which its checks take; null for a file with none,
  // and for Markdown, whose problems come with its render.
  const [code, setCode] = useState<WireCodeLanguage | null>(null);
  const scrollTop = useRef(0);
  const [openError, setOpenError] = useState<string | null>(null);
  const parts = useRef({
    readOnly: new Compartment(),
    wrap: new Compartment(),
    zoom: new Compartment(),
    language: new Compartment(),
    errors: new Compartment(),
  });

  // What the editor's callbacks read, so they need not be rebuilt with each render.
  // A document moving to another window takes no edits: one made after its state was taken would be lost.
  const isReadOnly = doc.readOnly !== null || doc.moving;
  const latest = useRef({ edited: doc.edited, readOnly: isReadOnly, wordWrap, zoom, showErrors });
  useLayoutEffect(() => {
    latest.current = { edited: doc.edited, readOnly: isReadOnly, wordWrap, zoom, showErrors };
  });

  // Another place has this file open (the registry refused this tab): with nothing typed here the
  // tab goes and that place is brought forward; with edits it stays, read-only (the banner says
  // why), so nothing typed is lost.
  const heldElsewhere = doc.readOnly?.kind === "OpenElsewhere";
  useEffect(() => {
    if (!heldElsewhere || doc.dirty) return;
    useTabs.getState().close(tabId);
    const detail = doc.readOnly?.detail ?? "this file is already open in another place";
    useOps.getState().notify(`${baseName(path)}: ${detail}, so it is shown there.`);
    void openInKern([path]).then((errors) =>
      errors.forEach((e) => useOps.getState().notify(`${baseName(path)}: ${errorText(e)}`))
    );
    // Only the moment the refusal is known and the tab is clean decides.
  }, [heldElsewhere, doc.dirty]); // eslint-disable-line react-hooks/exhaustive-deps

  const ready = doc.phase === "ready";
  const initial = doc.doc;

  // ---- the CodeMirror view: built for each document the hook hands over ----
  useEffect(() => {
    if (!ready || !initial || !host.current) return;
    const publish = (state: EditorState) => {
      const head = state.selection.main.head;
      const line = state.doc.lineAt(head);
      useDocStatus
        .getState()
        .patch(tabId, { line: line.number, col: columnOf(line.text, head, line.from) });
    };
    const state = EditorState.create({
      doc: initial,
      extensions: [
        lineNumbers(),
        history(),
        drawSelection(),
        search({ top: true }),
        keymap.of(KEYS),
        EditorView.updateListener.of((u: ViewUpdate) => {
          if (u.docChanged) latest.current.edited(u.state.doc);
          if (u.docChanged || u.selectionSet) publish(u.state);
          const marked = u.transactions.some((tr) =>
            tr.effects.some((e) => e.is(setDiagnosticsEffect))
          );
          if (marked || u.docChanged) useDocErrors.getState().set(tabId, errorEntries(u.state));
        }),
        parts.current.readOnly.of(EditorState.readOnly.of(latest.current.readOnly)),
        parts.current.wrap.of(latest.current.wordWrap ? EditorView.lineWrapping : []),
        parts.current.zoom.of(zoomTheme(latest.current.zoom)),
        parts.current.language.of([]),
        // The outside lists stay while the setting is off, so turning it on shows them again.
        externalDiagnostics(),
        parts.current.errors.of(latest.current.showErrors ? diagnosticsSource() : []),
        EditorView.contentAttributes.of({ "aria-label": `Text of ${baseName(path)}` }),
      ],
    });
    const v = new EditorView({ state, parent: host.current });
    view.current = v;
    setShownView(v);
    publish(state);
    const unregisterErrors = registerErrors(tabId, {
      next: () => {
        nextDiagnostic(v);
        v.focus();
      },
      previous: () => {
        previousDiagnostic(v);
        v.focus();
      },
      goTo: (entry) => goTo(v, entry),
    });
    // The offset is taken as the user scrolls, while the tab is shown: a hidden element reports
    // none, so it cannot be read once the tab has been hidden.
    const scroller = v.scrollDOM;
    const onScroll = () => {
      if (!scroller.closest("[hidden]")) scrollTop.current = scroller.scrollTop;
    };
    scroller.addEventListener("scroll", onScroll);
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      unregisterErrors();
      useDocErrors.getState().clear(tabId);
      v.destroy();
      view.current = null;
      setShownView(null);
    };
    // `path` only names the editor for assistive technology; the view is rebuilt per document.
  }, [ready, initial, tabId]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- settings and read-only state, applied to the view that is there ----
  useEffect(() => {
    view.current?.dispatch({
      effects: parts.current.readOnly.reconfigure(EditorState.readOnly.of(isReadOnly)),
    });
  }, [isReadOnly, ready, initial]);
  useEffect(() => {
    view.current?.dispatch({
      effects: parts.current.wrap.reconfigure(wordWrap ? EditorView.lineWrapping : []),
    });
  }, [wordWrap, ready, initial]);
  useEffect(() => {
    view.current?.dispatch({ effects: parts.current.zoom.reconfigure(zoomTheme(zoom)) });
  }, [zoom, ready, initial]);
  // With the setting off there are no marks, no list and no count; turned on, the text is
  // looked at again.
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    v.dispatch({
      effects: parts.current.errors.reconfigure(showErrors ? diagnosticsSource() : []),
    });
    if (!showErrors) useDocErrors.getState().clear(tabId);
  }, [showErrors, ready, initial, tabId]);

  // ---- the language: kernkraft names it from the file's name, else its MIME type, after the
  // text shows. A code file is coloured and checked by kernkraft (code-colours.ts,
  // useSyntaxCheck.ts), Markdown coloured by kernkraft with CodeMirror's Markdown keys. A rename to another kind of file changes the
  // colouring; an answer for a name the tab no longer has, or for a view since replaced, is
  // dropped. ----
  const pathId = pathKey(path);
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    let current = true;
    const apply = (ext: Extension, language: WireCodeLanguage | null) => {
      if (current && view.current === v) {
        v.dispatch({ effects: parts.current.language.reconfigure(ext) });
        setCode(language);
      }
    };
    const shown = displayPath(path);
    void (async () => {
      let found: WireCodeLanguage | null = null;
      try {
        found = await codeLanguage(shown);
      } catch (e) {
        // kernkraft could not be asked: say so once, as for a language that fails to load.
        if (current) {
          useOps
            .getState()
            .notify(
              `${baseName(path)} is shown without colours: its language could not be read (${e instanceof Error ? e.message : String(e)}).`
            );
        }
      }
      if (!found) {
        try {
          found = await codeLanguage(shown, (await mimeOf(path)).mime);
        } catch {
          // No MIME type to go by: the text stays plain, as for any file with no language.
        }
      }
      if (!current) return;
      if (!found) {
        apply([], null);
        return;
      }
      apply(codeColours(found.id), found.id === "markdown" ? null : found);
      if (found.id !== "markdown") return;
      // Markdown is coloured by kernkraft too; CodeMirror's Markdown support adds its editing
      // keys (lists and quotes carried on to the next line). If it fails to load, the colours
      // stay and the keys are the plain ones.
      try {
        const keys = await loadMarkdownKeys();
        if (current && view.current === v) {
          v.dispatch({
            effects: parts.current.language.reconfigure([keys, codeColours("markdown")]),
          });
        }
      } catch {
        // The colours shown already stand.
      }
    })();
    return () => {
      current = false;
    };
    // `path` is read through `pathId`, which names the same path.
  }, [pathId, ready, initial]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- focus and scroll follow the tab being shown ----
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    if (active) {
      v.scrollDOM.scrollTop = scrollTop.current;
      v.focus();
    }
  }, [active, ready, initial]);

  const name = baseName(path);
  const markdown = isMarkdownPath(path);
  const mdView = useTabs((s) => markdownViewOf(s.tabs.find((t) => t.id === tabId)));
  const preview = useRef<MarkdownPreviewHandle>(null);

  // ---- a Markdown view chosen while the tab is in front takes the focus to its side ----
  const shownMdView = useRef(mdView);
  useEffect(() => {
    if (!markdown || shownMdView.current === mdView) return;
    shownMdView.current = mdView;
    if (!active) return;
    if (mdView === "preview") preview.current?.focus();
    else view.current?.focus();
  }, [mdView, markdown, active]);

  const openInDefaultApp = async () => {
    setOpenError(null);
    try {
      const terminal = (await settingsGet()).terminal;
      await openDefault([path], terminal ?? undefined);
    } catch (e) {
      setOpenError(`${name} could not be opened: ${errorText(toWireError(e))}`);
      return;
    }
    void recordRecent(path);
  };

  let body;
  if (doc.phase === "loading") {
    body = (
      <div className="kern-doc-note" role="status" data-testid="doc-loading">
        <p>Opening {name}…</p>
      </div>
    );
  } else if (doc.phase === "failed") {
    const tooLarge = doc.error?.kind === "TooLargeToOpen";
    body = (
      <div className="kern-doc-note" role="alert" data-testid="doc-failed">
        <p>
          {tooLarge
            ? `${name} is too large to open in Kern's editor.`
            : `${name} could not be opened.`}
        </p>
        {doc.error && <p>{errorText(doc.error)}</p>}
        {tooLarge && (
          <button type="button" className="kern-button" onClick={() => void openInDefaultApp()}>
            Open in default app
          </button>
        )}
        {openError && <p role="alert">{openError}</p>}
      </div>
    );
  } else {
    body = null;
  }

  return (
    <section
      className="kern-doc-editor"
      hidden={!active}
      aria-label={`Editor for ${name}`}
      data-testid="text-editor"
      data-tab-id={tabId}
    >
      {ready && doc.readOnly && <ReadOnlyBanner readOnly={doc.readOnly} />}
      {ready && doc.deletedOnDisk && (
        <ChangedOnDiskBanner
          kind="deleted"
          dirty={doc.dirty}
          onReload={() => void doc.reload()}
          onSaveAs={doc.askSaveAs}
        />
      )}
      {ready && doc.changedOnDisk && !doc.deletedOnDisk && (
        <ChangedOnDiskBanner
          kind="changed"
          dirty={doc.dirty}
          onReload={() => void doc.reload()}
          onSaveAs={doc.askSaveAs}
        />
      )}
      {ready && doc.watchError && (
        <div className="kern-doc-banner kern-flash-host" role="alert" data-testid="watch-banner">
          <p>
            Kern cannot watch the folder of this file, so it will not notice if the file changes or
            is deleted ({errorText(doc.watchError)}).
          </p>
          <RepeatFlash watch={doc.watchError} />
        </div>
      )}
      {ready && doc.moving && (
        <div className="kern-doc-banner" role="status" data-testid="doc-moving">
          <p>Moving {name} to another window…</p>
        </div>
      )}
      {doc.problem && (
        <div className="kern-doc-banner kern-flash-host" role="alert" data-testid="doc-problem">
          <p>{doc.problem}</p>
          <FlashSpan count={doc.problemRepeats} />
        </div>
      )}
      {body}
      <MarkdownLayout view={markdown ? mdView : null} hidden={!ready}>
        <div className="kern-doc-host" ref={host} data-testid="editor-host" />
        {ready && markdown && shownView && (
          <MarkdownSide
            tabId={tabId}
            view={shownView}
            path={path}
            name={name}
            showErrors={showErrors}
            mdView={mdView}
            active={active}
            preview={preview}
          />
        )}
      </MarkdownLayout>
      {ready && showErrors && shownView && (
        <EditorChecks view={shownView} path={path} language={code} />
      )}
      {ready && (
        <ErrorPanel
          tabId={tabId}
          name={name}
          onGoTo={(entry) => {
            if (view.current) goTo(view.current, entry);
          }}
          onClose={() => {
            useDocErrors.getState().setPanel(tabId, false);
            view.current?.focus();
          }}
        />
      )}
      {ready && active && doc.prompt === "external" && (
        <ExternalModificationPrompt
          path={path}
          dirty={doc.dirty}
          onReload={() => void doc.reload()}
          onOverwrite={() => void doc.overwrite()}
          onSaveAs={doc.askSaveAs}
          onCancel={doc.cancelPrompt}
        />
      )}
      {ready && active && doc.prompt === "dangling" && (
        <DanglingLinkPrompt
          path={path}
          onCreate={() => void doc.overwrite()}
          onSaveAs={doc.askSaveAs}
          onCancel={doc.cancelPrompt}
        />
      )}
      {ready && active && doc.prompt === "recreate" && (
        <RecreatePrompt
          path={path}
          onRecreate={() => void doc.overwrite()}
          onSaveAs={doc.askSaveAs}
          onCancel={doc.cancelPrompt}
        />
      )}
      {ready && active && doc.prompt === "saveAs" && (
        <SaveAsDialog
          path={path}
          lossyNote={
            doc.readOnly &&
            doc.readOnly.kind !== "TooLarge" &&
            doc.readOnly.kind !== "NoWritePermission" &&
            doc.readOnly.kind !== MOVED_ONTO_OPEN
              ? "The text shown is a lossy copy of this file. Save As keeps it as shown."
              : null
          }
          save={doc.saveAs}
          onCancel={doc.cancelPrompt}
        />
      )}
    </section>
  );
}
