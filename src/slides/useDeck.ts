// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  EVENT_DOC_MOVED,
  EVENT_DOC_MOVED_ONTO_OPEN,
  entryOf,
  on,
  pathKey,
  slidesClose,
  slidesOpen,
  slidesSave,
  slidesTryGpuAgain,
  toWireError,
  type Backend,
  type Location,
  type ReplacedFont,
  type SaveQuestion,
  type SlideInfo,
  type SlideProblem,
  type SlidesChanged,
  type SlidesHandle,
  type SlidesOpened,
  type UnlistenFn,
  type WireEntry,
  type WireError,
  type WirePath,
} from "../ipc";
import { giveWayToOpenTab } from "../editor/moved-onto-open";
import { sameEntry } from "../editor/same-entry";
import { useFolderWatch } from "../editor/use-folder-watch";
import { errorText } from "../ops/error-text";
import { baseName } from "../ops/labels";
import { recordRecent } from "../ops/record-recent";
import { useOps } from "../ops/useOps";
import { useDocRegistration } from "../pdf/useDocRegistration";
import { useTabs } from "../store/tabs";
import { ensureSlideFonts } from "./system-fonts";

// One open deck. The hook owns the engine's handle for it: it opens on mount and closes the
// handle when the tab goes. The deck is open at one place at a time (useDocRegistration). Its
// changes are held by the engine until saved. Its file may be renamed in Kern, or changed or
// taken away by another program, which the folder's watch notices.

export type DeckPhase = "opening" | "ready" | "failed";
export type DeckChange = "none" | "changed" | "gone";

export interface Deck {
  phase: DeckPhase;
  error?: WireError;
  handle?: SlidesHandle;
  /** Counts each time the file is opened, so what was drawn of an earlier opening is dropped. */
  opening: number;
  slides: readonly SlideInfo[];
  /** The size of every slide, in points. */
  width: number;
  height: number;
  replacedFonts: readonly ReplacedFont[];
  problems: readonly SlideProblem[];
  backend?: Backend;
  change: DeckChange;
  watchError: WireError | null;
  /** The file cannot be written, so the deck is not changed. */
  readOnly: boolean;
  /** There are changes that are not saved. */
  modified: boolean;
  /** Counts the changes made here, so that what was drawn of the deck is drawn again. */
  edits: number;
  /** What undo and redo would take back and make again. */
  undoName: string | null;
  redoName: string | null;
  saving: boolean;
  /** What a save waits to be agreed to; empty when it waits for nothing. */
  asks: readonly SaveQuestion[];
  /** What a change of the deck answered. */
  edited(answer: SlidesChanged): void;
  /** Writes the deck over its file; true when nothing is left unsaved. */
  save(accepted?: SaveQuestion[]): Promise<boolean>;
  /** Gives up on a save that asked. */
  dropAsks(): void;
  /** Reads the file again, keeping the deck on screen until it has. */
  reload(): void;
  /** What a slide or a picture says of the engine, which may know more than it did. */
  learned(news: {
    replacedFonts?: ReplacedFont[];
    problems?: SlideProblem[];
    backend?: Backend;
  }): void;
  /** Takes the GPU again after painting fell back to the processor. */
  tryGpuAgain(): void;
}

export interface DeckOptions {
  /** Where the deck is open, for the backend's registry; a tab of this id by default. */
  location?: Location;
  registered?: boolean;
  onRegistered?: (ok: boolean) => void;
}

type State = Pick<
  Deck,
  | "phase"
  | "error"
  | "handle"
  | "opening"
  | "slides"
  | "width"
  | "height"
  | "replacedFonts"
  | "problems"
  | "backend"
  | "change"
  | "readOnly"
  | "modified"
  | "edits"
  | "undoName"
  | "redoName"
  | "saving"
  | "asks"
>;

const START: State = {
  phase: "opening",
  opening: 0,
  slides: [],
  width: 0,
  height: 0,
  replacedFonts: [],
  problems: [],
  change: "none",
  readOnly: false,
  modified: false,
  edits: 0,
  undoName: null,
  redoName: null,
  saving: false,
  asks: [],
};

const say = (text: string) => useOps.getState().notify(text);

const ready = (s: State, opened: SlidesOpened, opening: number): State => ({
  ...s,
  phase: "ready",
  error: undefined,
  handle: opened.handle,
  opening,
  slides: opened.slides,
  width: opened.width,
  height: opened.height,
  replacedFonts: opened.replacedFonts,
  problems: opened.problems,
  backend: opened.backend,
  change: "none",
  readOnly: opened.readOnly,
  modified: false,
  edits: 0,
  undoName: null,
  redoName: null,
  saving: false,
  asks: [],
});

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function useDeck(tabId: string, path: WirePath, opts: DeckOptions = {}): Deck {
  const [state, setState] = useState<State>(START);
  const key = pathKey(path);
  const latestPath = useRef(path);
  useLayoutEffect(() => {
    latestPath.current = path;
  });
  // Which open the answer belongs to: an answer that is not the latest closes what it opened.
  const generation = useRef(0);
  const handle = useRef<SlidesHandle | null>(null);
  // The path a rename gave the deck: the same file, not one to open again.
  const ownedKey = useRef<string | null>(null);
  // What the file looked like when it was opened, which tells whether it changed since.
  const entry = useRef<WireEntry | null>(null);

  const close = useCallback((h: SlidesHandle) => {
    slidesClose(h).catch((e: unknown) =>
      say(`${baseName(latestPath.current)} could not be closed: ${errorText(toWireError(e))}`)
    );
  }, []);

  const open = useCallback(async () => {
    const mine = ++generation.current;
    const at = latestPath.current;
    try {
      await ensureSlideFonts();
      // Looked at before it is read, so a change while it is read is noticed.
      const before = await entryOf(at).catch(() => null);
      const opened = await slidesOpen(at);
      if (mine !== generation.current) {
        close(opened.handle);
        return;
      }
      const previous = handle.current;
      handle.current = opened.handle;
      if (previous !== null) close(previous);
      else void recordRecent(at);
      entry.current = before;
      setState((s) => ready(s, opened, mine));
    } catch (e) {
      if (mine !== generation.current) return;
      const error = toWireError(e);
      if (handle.current !== null) {
        // The deck on screen stays; the file it could not be read from again is still changed.
        say(`${baseName(at)} could not be reloaded: ${errorText(error)}`);
        return;
      }
      setState({ ...START, phase: "failed", error });
    }
  }, [close]);

  useEffect(() => {
    if (ownedKey.current === key) return;
    void open();
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () => () => {
      generation.current += 1;
      const h = handle.current;
      handle.current = null;
      if (h !== null) close(h);
    },
    [close]
  );

  const isReady = state.phase === "ready";
  // A save under way changes the file itself, which is not another program's doing.
  const writing = useRef<Promise<boolean> | null>(null);
  const check = useCallback(async (): Promise<DeckChange | null> => {
    await writing.current;
    const opened = entry.current;
    if (opened === null) return null;
    const at = latestPath.current;
    let change: DeckChange;
    try {
      change = sameEntry(opened, await entryOf(at)) ? "none" : "changed";
    } catch (e) {
      const error = toWireError(e);
      if (error.kind !== "NotFound") {
        say(`Kern could not check whether ${baseName(at)} changed on disk: ${errorText(error)}`);
        return null;
      }
      change = "gone";
    }
    setState((s) => (s.change === change ? s : { ...s, change }));
    return change;
  }, []);
  const onChanged = useCallback(async () => void (await check()), [check]);
  const onGone = useCallback(() => setState((s) => ({ ...s, change: "gone" })), []);
  const watchError = useFolderWatch({
    tabId,
    path,
    ready: isReady,
    onChanged,
    check,
    onGone,
  });

  // Renamed or moved inside Kern: the backend registered the new path already, and the bytes the
  // engine holds are the file's, whatever it is called now.
  useEffect(() => {
    if (!isReady) return;
    let alive = true;
    const unlisten: UnlistenFn[] = [];
    const listen = (promise: Promise<UnlistenFn>) =>
      promise.then(
        (off) => {
          if (alive) unlisten.push(off);
          else off();
        },
        (e: unknown) =>
          say(
            `${baseName(latestPath.current)} will not follow a rename: ${errorText(toWireError(e))}`
          )
      );
    void listen(
      on(EVENT_DOC_MOVED, (ev) => {
        if (pathKey(latestPath.current) !== pathKey(ev.from)) return;
        ownedKey.current = pathKey(ev.to);
        latestPath.current = ev.to;
        useTabs.getState().retargetDoc(tabId, ev.to);
      })
    );
    void listen(
      on(EVENT_DOC_MOVED_ONTO_OPEN, (ev) => {
        if (pathKey(latestPath.current) === pathKey(ev.from)) {
          giveWayToOpenTab(tabId, ev.from, ev.to);
        }
      })
    );
    return () => {
      alive = false;
      unlisten.forEach((u) => u());
    };
  }, [isReady, tabId]);

  useDocRegistration({
    tabId,
    path,
    location: opts.location,
    registered: opts.registered,
    ready: isReady,
    // Nothing is written, so a file held elsewhere changes nothing here.
    onHeld: () => undefined,
    onRegistered: opts.onRegistered,
  });

  const learned = useCallback<Deck["learned"]>((news) => {
    setState((s) => {
      const changed = (Object.keys(news) as (keyof typeof news)[]).filter(
        (k) => news[k] !== undefined && !same(news[k], s[k])
      );
      if (changed.length === 0) return s;
      return { ...s, ...Object.fromEntries(changed.map((k) => [k, news[k]])) };
    });
  }, []);

  const tryGpuAgain = useCallback(() => {
    slidesTryGpuAgain().then(
      (answer) => learned({ backend: answer.backend }),
      (e: unknown) => say(`The GPU was not taken again: ${errorText(toWireError(e))}`)
    );
  }, [learned]);

  const reload = useCallback(() => void open(), [open]);

  const edited = useCallback<Deck["edited"]>((answer) => {
    setState((s) => ({
      ...s,
      slides: answer.slides ?? s.slides,
      modified: answer.modified,
      edits: s.edits + 1,
      undoName: answer.undo,
      redoName: answer.redo,
    }));
  }, []);

  const save = useCallback<Deck["save"]>((accepted = []) => {
    if (writing.current) return writing.current;
    const h = handle.current;
    if (h === null) return Promise.resolve(false);
    const at = latestPath.current;
    setState((s) => ({ ...s, saving: true, asks: [] }));
    const write = async () => {
      try {
        const answer = await slidesSave(h, accepted);
        if (!answer.saved) {
          setState((s) => ({ ...s, saving: false, asks: answer.asks }));
          return false;
        }
        entry.current = await entryOf(at).catch(() => null);
        setState((s) => ({ ...s, saving: false, modified: answer.modified, change: "none" }));
        say(`Saved ${baseName(at)}`);
        return !answer.modified;
      } catch (e) {
        setState((s) => ({ ...s, saving: false }));
        say(`${baseName(at)} was not saved: ${errorText(toWireError(e))}`);
        return false;
      }
    };
    writing.current = write().finally(() => {
      writing.current = null;
    });
    return writing.current;
  }, []);

  const dropAsks = useCallback(() => setState((s) => ({ ...s, asks: [] })), []);

  useEffect(() => {
    useTabs.getState().setDirty(tabId, state.modified);
  }, [tabId, state.modified]);

  return { ...state, watchError, reload, learned, tryGpuAgain, edited, save, dropAsks };
}
