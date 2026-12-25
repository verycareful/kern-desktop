// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  docClosed,
  docOpenElsewhere,
  recentTouch,
  EVENT_DOC_MOVED,
  EVENT_DOC_MOVED_ONTO_OPEN,
  entryOf,
  on,
  pathKey,
  slidesClose,
  slidesSections,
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
  type WireReadOnly,
} from "../ipc";
import { giveWayToOpenTab } from "../editor/moved-onto-open";
import { sameEntry } from "../editor/same-entry";
import type { SaveAsResult } from "../editor/useTextDoc";
import { useFolderWatch } from "../editor/use-folder-watch";
import { errorText } from "../ops/error-text";
import { baseName } from "../ops/labels";
import { recordRecent } from "../ops/record-recent";
import { useOps } from "../ops/useOps";
import { tabPlace } from "../editor/useTextDoc";
import { useDocRegistration } from "../pdf/useDocRegistration";
import { useTabs } from "../store/tabs";
import { chartDateFormat } from "./date-format";
import { isDeckPath, DECK_KINDS_NOTE } from "./deck-kind";
import type { Section } from "./slide-ops";
import { ensureSlideFonts } from "./system-fonts";

// One open deck. The hook owns the engine's handle for it: it opens on mount and closes the
// handle when the tab goes. The deck is open at one place at a time (useDocRegistration). Its
// changes are held by the engine until saved. Its file may be renamed in Kern, or changed or
// taken away by another program, which the folder's watch notices.

export type DeckPhase = "opening" | "ready" | "failed";
export type DeckChange = "none" | "changed" | "gone";

/** What a pending question to the user is about. */
export type DeckPrompt =
  /** The file changed on disk: Reload, Overwrite, Save As or Cancel. */
  | "external"
  /** The file was deleted on disk and saving would create it again. */
  | "recreate"
  | "saveAs"
  /** Reload was asked for while changes would be lost by it. */
  | "reload";

/** A save that waits for the person to agree to what it would lose. */
export interface DeckAsks {
  questions: readonly SaveQuestion[];
  /** Saves again with what was agreed to. */
  agree(): void;
}

export interface Deck {
  phase: DeckPhase;
  error?: WireError;
  handle?: SlidesHandle;
  /** Counts each time the file is opened, so what was drawn of an earlier opening is dropped. */
  opening: number;
  slides: readonly SlideInfo[];
  /** Empty for a deck without sections. */
  sections: readonly Section[];
  /** The size of every slide, in points. */
  width: number;
  height: number;
  replacedFonts: readonly ReplacedFont[];
  problems: readonly SlideProblem[];
  backend?: Backend;
  change: DeckChange;
  watchError: WireError | null;
  /** The file cannot be written, or is open elsewhere, so the deck is not changed. */
  readOnly: boolean;
  /** Set when another window or tab holds the file, in words. */
  heldElsewhere: string | null;
  prompt: DeckPrompt | null;
  /** There are changes that are not saved. */
  modified: boolean;
  /** Counts the changes made here, so that what was drawn of the deck is drawn again. */
  edits: number;
  /** What undo and redo would take back and make again. */
  undoName: string | null;
  redoName: string | null;
  saving: boolean;
  /** What a save waits to be agreed to; null when it waits for nothing. */
  asks: DeckAsks | null;
  /** What a change of the deck answered. */
  edited(answer: SlidesChanged): void;
  /** Writes the deck over its file; true when nothing is left unsaved. */
  save(): Promise<boolean>;
  /** Saves for a close; true when nothing is lost by closing now. */
  saveForClose(): Promise<boolean>;
  /** The person chose to write over, or to create again, a file another program changed. */
  overwrite(): Promise<void>;
  askSaveAs(): void;
  saveAs(target: WirePath, replace: WireEntry | null): Promise<SaveAsResult>;
  /** Reloads at once when nothing is lost by it, else asks. */
  askReload(): void;
  cancelPrompt(): void;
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
  | "sections"
  | "width"
  | "height"
  | "replacedFonts"
  | "problems"
  | "backend"
  | "change"
  | "readOnly"
  | "heldElsewhere"
  | "modified"
  | "edits"
  | "undoName"
  | "redoName"
  | "saving"
  | "asks"
  | "prompt"
> & { held: WireReadOnly | null; fileReadOnly: boolean };

const START: State = {
  phase: "opening",
  opening: 0,
  slides: [],
  sections: [],
  width: 0,
  height: 0,
  replacedFonts: [],
  problems: [],
  change: "none",
  readOnly: false,
  fileReadOnly: false,
  held: null,
  heldElsewhere: null,
  prompt: null,
  modified: false,
  edits: 0,
  undoName: null,
  redoName: null,
  saving: false,
  asks: null,
};

const say = (text: string) => useOps.getState().notify(text);

const ready = (s: State, opened: SlidesOpened, opening: number): State => ({
  ...s,
  phase: "ready",
  error: undefined,
  handle: opened.handle,
  opening,
  slides: opened.slides,
  sections: [],
  width: opened.width,
  height: opened.height,
  replacedFonts: opened.replacedFonts,
  problems: opened.problems,
  backend: opened.backend,
  change: "none",
  fileReadOnly: opened.readOnly,
  prompt: null,
  modified: false,
  edits: 0,
  undoName: null,
  redoName: null,
  saving: false,
  asks: null,
});

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

type Written =
  | { kind: "saved"; modified: boolean }
  | { kind: "asks"; questions: SaveQuestion[] }
  | { kind: "failed"; message: string };

/** Why Save writes nothing to the file at `path`. */
const readOnlyText = (path: WirePath, held: WireReadOnly | null) =>
  held
    ? `${baseName(path)} is open in another window or tab, so it is not saved from here. Use Save As.`
    : `${baseName(path)} is read-only. Use Save As to keep your changes in another file.`;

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
      const opened = await slidesOpen(at, undefined, await chartDateFormat());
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
      slidesSections(opened.handle).then(
        (sections) => {
          if (mine === generation.current) setState((s) => ({ ...s, sections }));
        },
        (e: unknown) =>
          say(`The sections of ${baseName(at)} could not be read: ${errorText(toWireError(e))}`)
      );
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
  const writing = useRef<Promise<Written> | null>(null);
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

  const onHeld = useCallback((held: WireReadOnly | null) => {
    setState((s) => ({ ...s, held }));
  }, []);
  const registration = useDocRegistration({
    tabId,
    path,
    location: opts.location,
    registered: opts.registered,
    ready: isReady,
    onHeld,
    onRegistered: opts.onRegistered,
  });
  const here = opts.location ?? tabPlace(tabId);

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
      sections: answer.sections ?? s.sections,
      width: answer.width ?? s.width,
      height: answer.height ?? s.height,
      modified: answer.modified,
      edits: s.edits + 1,
      undoName: answer.undo,
      redoName: answer.redo,
    }));
  }, []);

  // What the callbacks below read, as it stands when they run.
  const now = useRef(state);
  useLayoutEffect(() => {
    now.current = state;
  });
  const setPrompt = useCallback((prompt: DeckPrompt | null) => {
    setState((s) => ({ ...s, prompt }));
  }, []);
  const cancelPrompt = useCallback(() => setPrompt(null), [setPrompt]);
  const dropAsks = useCallback(() => setState((s) => ({ ...s, asks: null })), []);

  /** The path the deck now is at, after being written there. */
  const follow = useCallback(
    async (target: WirePath) => {
      ownedKey.current = pathKey(target);
      latestPath.current = target;
      useTabs.getState().retargetDoc(tabId, target);
      entry.current = await entryOf(target).catch(() => null);
      // Nothing else holds the file just written, and it can be written again.
      setState((s) => ({ ...s, change: "none", fileReadOnly: false, held: null }));
      recentTouch(target).catch((e: unknown) =>
        say(`${baseName(target)} could not be added to Recent: ${errorText(toWireError(e))}`)
      );
    },
    [tabId]
  );

  // Writes the deck: over its own file, or with `to` as the file at that path, which `replace`
  // lets be written over. One write at a time; a second asked meanwhile takes its answer.
  const write = useCallback(
    (to: WirePath | null, replace: boolean, accepted: SaveQuestion[]): Promise<Written> => {
      if (writing.current) return writing.current;
      const h = handle.current;
      if (h === null) return Promise.resolve({ kind: "failed", message: "No deck is open." });
      const at = to ?? latestPath.current;
      setState((s) => ({ ...s, saving: true, asks: null }));
      const run = async (): Promise<Written> => {
        try {
          const answer = to
            ? await slidesSave(h, accepted, { path: to, replace })
            : await slidesSave(h, accepted);
          if (!answer.saved) {
            setState((s) => ({ ...s, saving: false }));
            return { kind: "asks", questions: answer.asks };
          }
          if (to) await follow(to);
          else entry.current = await entryOf(at).catch(() => null);
          setState((s) => ({
            ...s,
            saving: false,
            modified: answer.modified,
            change: "none",
            prompt: null,
          }));
          say(`Saved ${baseName(at)}`);
          return { kind: "saved", modified: answer.modified };
        } catch (e) {
          setState((s) => ({ ...s, saving: false }));
          return { kind: "failed", message: errorText(toWireError(e)) };
        }
      };
      const running = run().finally(() => {
        writing.current = null;
      });
      writing.current = running;
      return running;
    },
    [follow]
  );

  /** A write over the deck's own path, with what the person is told of it. */
  const settle = useCallback(
    async (to: WirePath | null, replace: boolean, accepted: SaveQuestion[]): Promise<boolean> => {
      const name = baseName(latestPath.current);
      const r = await write(to, replace, accepted);
      if (r.kind === "saved") return !r.modified;
      if (r.kind === "asks") {
        setState((s) => ({
          ...s,
          asks: {
            questions: r.questions,
            agree: () => void settle(to, replace, [...accepted, ...r.questions]),
          },
        }));
        return false;
      }
      // The engine writes nothing over a file another program changed or took away: the person
      // is asked what to do, and any other failure is told as it is.
      const change = to ? "none" : await check();
      if (change === "changed") setPrompt("external");
      else if (change === "gone") setPrompt("recreate");
      else say(`${name} was not saved: ${r.message}`);
      return false;
    },
    [write, check, setPrompt]
  );

  const save = useCallback(async (): Promise<boolean> => {
    const s = now.current;
    if (s.phase !== "ready" || writing.current) return false;
    if (s.held || s.fileReadOnly) {
      say(readOnlyText(latestPath.current, s.held));
      return false;
    }
    if (s.change === "gone") {
      setPrompt("recreate");
      return false;
    }
    return settle(null, false, []);
  }, [settle, setPrompt]);

  const saveForClose = useCallback(async (): Promise<boolean> => {
    const s = now.current;
    if (s.phase !== "ready") return true;
    if (s.held || s.fileReadOnly) {
      say(readOnlyText(latestPath.current, s.held));
      return false;
    }
    if (s.change === "gone") return settle(latestPath.current, false, []);
    return settle(null, false, []);
  }, [settle]);

  const overwrite = useCallback(async (): Promise<void> => {
    const s = now.current;
    const which = s.prompt;
    if (which !== "external" && which !== "recreate") return;
    if (s.held || s.fileReadOnly) return;
    setPrompt(null);
    await settle(latestPath.current, which === "external", []);
  }, [settle, setPrompt]);

  const askSaveAs = useCallback(() => {
    if (now.current.phase === "ready") setPrompt("saveAs");
  }, [setPrompt]);

  const saveAsWith = useCallback(
    async (
      target: WirePath,
      replace: WireEntry | null,
      accepted: SaveQuestion[]
    ): Promise<SaveAsResult> => {
      const from = latestPath.current;
      const failed = (message: string): SaveAsResult => ({ status: "failed", message });
      if (handle.current === null) return failed("There is no open presentation to save.");
      if (writing.current) return failed("A save is already under way.");
      if (!isDeckPath(target)) return failed(DECK_KINDS_NOTE);
      const targetKey = pathKey(target);
      if (targetKey === pathKey(from)) return failed("That is this file. Use Save to write it.");
      const other = useTabs
        .getState()
        .tabs.find((t) => t.kind === "doc" && t.id !== tabId && pathKey(t.path) === targetKey);
      if (other) return failed("That file is open in another tab. Close it first.");
      // Open anywhere else, by any name: never written over. A path found free is held for this
      // document in the same step, so nothing can open it between this check and the write.
      await registration.settled();
      const letGo = () =>
        docClosed(target, here).catch((e: unknown) =>
          say(`${baseName(target)} could not be let go: ${errorText(toWireError(e))}`)
        );
      let held: Awaited<ReturnType<typeof docOpenElsewhere>>;
      try {
        held = await docOpenElsewhere(target, here, true);
      } catch (e) {
        // The reply may have been lost after the hold was made: it is let go.
        await letGo();
        return failed(
          `Kern could not tell whether that file is open elsewhere, so nothing was saved: ${errorText(toWireError(e))}`
        );
      }
      if (registration.unmounted()) {
        if (held.state === "free") await letGo();
        return failed("The tab was closed, so nothing was saved.");
      }
      if (held.state === "own") {
        return failed("That is this file under another name. Use Save to write it.");
      }
      if (held.state === "elsewhere") return { status: "open-elsewhere", location: held.location };

      const outcome = await (async (): Promise<SaveAsResult> => {
        // Only what the person was shown and agreed to replace is written over.
        let over = false;
        try {
          const found = await entryOf(target);
          if (found.kind === "dir") return failed("That is a folder. Enter a file name in it.");
          if (!replace || !sameEntry(found, replace)) return { status: "exists", entry: found };
          over = true;
        } catch (e) {
          const err = toWireError(e);
          // Nothing there is the case that goes on; anything else is not guessed at.
          if (err.kind !== "NotFound") return failed(errorText(err));
        }
        const r = await write(target, over, accepted);
        if (r.kind === "saved") return { status: "saved" };
        if (r.kind === "asks") {
          setState((s) => ({
            ...s,
            prompt: null,
            asks: {
              questions: r.questions,
              agree: () => {
                void saveAsWith(target, replace, [...accepted, ...r.questions]).then((again) => {
                  if (again.status === "failed") say(`Not saved: ${again.message}`);
                  else if (again.status !== "saved" && again.status !== "asked") {
                    say(`${baseName(target)} changed meanwhile, so nothing was saved.`);
                  }
                });
              },
            },
          }));
          return { status: "asked" };
        }
        // Something appeared at the path since it was found free: the person is asked about it.
        if (!over) {
          try {
            return { status: "exists", entry: await entryOf(target) };
          } catch {
            return failed(r.message);
          }
        }
        return failed(r.message);
      })();
      if (outcome.status !== "saved" || registration.unmounted()) await letGo();
      return outcome;
    },
    [tabId, here, registration, write]
  );
  const saveAs = useCallback<Deck["saveAs"]>(
    (target, replace) => saveAsWith(target, replace, []),
    [saveAsWith]
  );

  const askReload = useCallback(() => {
    if (now.current.phase !== "ready") return;
    if (now.current.modified) setPrompt("reload");
    else reload();
  }, [reload, setPrompt]);

  useEffect(() => {
    useTabs.getState().setDirty(tabId, state.modified);
  }, [tabId, state.modified]);

  const { held, fileReadOnly, ...shown } = state;
  return {
    ...shown,
    readOnly: fileReadOnly || held !== null,
    heldElsewhere: held ? readOnlyText(path, held) : null,
    watchError,
    reload,
    askReload,
    learned,
    tryGpuAgain,
    edited,
    save,
    saveForClose,
    overwrite,
    askSaveAs,
    saveAs,
    cancelPrompt,
    dropAsks,
  };
}
