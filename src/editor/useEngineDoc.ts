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
  toWireError,
  type Location,
  type UnlistenFn,
  type WireEntry,
  type WireError,
  type WirePath,
  type WireReadOnly,
} from "../ipc";
import { errorText } from "../ops/error-text";
import { baseName } from "../ops/labels";
import { recordRecent } from "../ops/record-recent";
import { useOps } from "../ops/useOps";
import { useDocRegistration } from "../pdf/useDocRegistration";
import { useTabs } from "../store/tabs";
import { giveWayToOpenTab } from "./moved-onto-open";
import { sameEntry } from "./same-entry";
import { useFolderWatch } from "./use-folder-watch";
import { tabPlace, type SaveAsResult } from "./useTextDoc";

// One document an engine holds open behind a handle, a presentation or a book. The hook owns the
// handle: it opens on mount and closes the handle when the tab goes. The document is open at one
// place at a time (useDocRegistration). Its changes are held by the engine until saved. Its file
// may be renamed in Kern, or changed or taken away by another program, which the folder's watch
// notices.

export type EnginePhase = "opening" | "ready" | "failed";
export type EngineChange = "none" | "changed" | "gone";

/** What a pending question to the user is about. */
export type EnginePrompt =
  /** The file changed on disk: Reload, Overwrite, Save As or Cancel. */
  | "external"
  /** The file was deleted on disk and saving would create it again. */
  | "recreate"
  | "saveAs"
  /** Reload was asked for while changes would be lost by it. */
  | "reload";

/** A save that waits for the person to agree to what it would lose. */
export interface EngineAsks<Q> {
  questions: readonly Q[];
  /** Saves again with what was agreed to. */
  agree(): void;
}

/** What opening a document gives. */
export interface Opened<H, D> {
  handle: H;
  data: D;
  readOnly: boolean;
  /**
   * Why the file itself is never written, in words: the document is only saved as another file.
   * Absent for one that is saved over its own file.
   */
  saveAsOnly?: string;
}

/** What the engine of one kind of document does. */
export interface DocEngine<H, D, Q> {
  /** What the thing is, in words: "presentation" or "book". */
  noun: string;
  /** A document that needs a `password` fails with `PasswordNeeded` or `WrongPassword`. */
  open(path: WirePath, password?: string): Promise<Opened<H, D>>;
  close(handle: H): Promise<unknown>;
  /** With `as`, writes to another path, which becomes the document's. */
  save(
    handle: H,
    accepted: Q[],
    as?: { path: WirePath; replace: boolean }
  ): Promise<{ saved: boolean; asks: Q[]; modified: boolean }>;
  /** Reads more of an opened document, given while it is still the one open. */
  after?(handle: H, path: WirePath, give: (news: Partial<D>) => void): void;
  /** Whether Save As can write this kind of document at `path`. */
  saveable(path: WirePath): boolean;
  /** Why Save As refuses a name that is not `saveable`. */
  wrongName: string;
}

export interface EngineDocOptions {
  /** Where the document is open, for the backend's registry; a tab of this id by default. */
  location?: Location;
  registered?: boolean;
  onRegistered?: (ok: boolean) => void;
}

export interface EngineDoc<H, D, Q> {
  phase: EnginePhase;
  error?: WireError;
  handle?: H;
  /** Counts each time the file is opened, so what was drawn of an earlier opening is dropped. */
  opening: number;
  /** What the engine said of the document; absent until it is read. */
  data?: D;
  change: EngineChange;
  watchError: WireError | null;
  /** The file cannot be written, or is open elsewhere, so the document is not changed. */
  readOnly: boolean;
  /** Set when another window or tab holds the file, in words. */
  heldElsewhere: string | null;
  /** Set when the file is never written, in words; Save then asks for another file. */
  saveAsOnly: string | null;
  prompt: EnginePrompt | null;
  /** The file waits for its password; `wrong` after one that was typed did not open it. */
  password: { wrong: boolean } | null;
  /** Opens the file with the password that was typed. */
  unlock(password: string): void;
  /** The password was not given. */
  giveUp(): void;
  /** There are changes that are not saved. */
  modified: boolean;
  saving: boolean;
  /** What a save waits to be agreed to; null when it waits for nothing. */
  asks: EngineAsks<Q> | null;
  /** Takes what a change or a picture said of the document. */
  update(change: (data: D) => D, modified?: boolean): void;
  /** Writes the document over its file; true when nothing is left unsaved. */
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
  /** Reads the file again, keeping the document on screen until it has. */
  reload(): void;
}

type State<H, D, Q> = Pick<
  EngineDoc<H, D, Q>,
  | "phase"
  | "error"
  | "handle"
  | "opening"
  | "data"
  | "change"
  | "readOnly"
  | "heldElsewhere"
  | "modified"
  | "saving"
  | "asks"
  | "prompt"
  | "password"
  | "saveAsOnly"
> & { held: WireReadOnly | null; fileReadOnly: boolean };

const start = <H, D, Q>(): State<H, D, Q> => ({
  phase: "opening",
  opening: 0,
  change: "none",
  readOnly: false,
  fileReadOnly: false,
  held: null,
  heldElsewhere: null,
  prompt: null,
  password: null,
  saveAsOnly: null,
  modified: false,
  saving: false,
  asks: null,
});

const say = (text: string) => useOps.getState().notify(text);

type Written<Q> =
  | { kind: "saved"; modified: boolean }
  | { kind: "asks"; questions: Q[] }
  | { kind: "failed"; message: string };

/** Why Save writes nothing to the file at `path`. */
const readOnlyText = (path: WirePath, held: WireReadOnly | null) =>
  held
    ? `${baseName(path)} is open in another window or tab, so it is not saved from here. Use Save As.`
    : `${baseName(path)} is read-only. Use Save As to keep your changes in another file.`;

export function useEngineDoc<H, D, Q>(
  tabId: string,
  path: WirePath,
  engine: DocEngine<H, D, Q>,
  opts: EngineDocOptions = {}
): EngineDoc<H, D, Q> {
  const [state, setState] = useState<State<H, D, Q>>(start<H, D, Q>);
  const key = pathKey(path);
  const latestPath = useRef(path);
  const latestEngine = useRef(engine);
  useLayoutEffect(() => {
    latestPath.current = path;
    latestEngine.current = engine;
  });
  // Which open the answer belongs to: an answer that is not the latest closes what it opened.
  const generation = useRef(0);
  const handle = useRef<H | null>(null);
  // The path a rename gave the document: the same file, not one to open again.
  const ownedKey = useRef<string | null>(null);
  // What the file looked like when it was opened, which tells whether it changed since.
  const entry = useRef<WireEntry | null>(null);
  // What the document was opened with, so Reload does not ask for it again.
  const secret = useRef<string | undefined>(undefined);

  const close = useCallback((h: H) => {
    latestEngine.current
      .close(h)
      .catch((e: unknown) =>
        say(`${baseName(latestPath.current)} could not be closed: ${errorText(toWireError(e))}`)
      );
  }, []);

  const open = useCallback(
    async (password?: string, typed = false) => {
      const mine = ++generation.current;
      const at = latestPath.current;
      try {
        // Looked at before it is read, so a change while it is read is noticed.
        const before = await entryOf(at).catch(() => null);
        const opened = await latestEngine.current.open(at, password);
        if (mine !== generation.current) {
          close(opened.handle);
          return;
        }
        const previous = handle.current;
        handle.current = opened.handle;
        secret.current = password;
        if (previous !== null) close(previous);
        else void recordRecent(at);
        entry.current = before;
        setState((s) => ({
          ...s,
          phase: "ready",
          error: undefined,
          handle: opened.handle,
          opening: mine,
          data: opened.data,
          change: "none",
          fileReadOnly: opened.readOnly,
          saveAsOnly: opened.saveAsOnly ?? null,
          prompt: null,
          password: null,
          modified: false,
          saving: false,
          asks: null,
        }));
        latestEngine.current.after?.(opened.handle, at, (news) => {
          if (mine !== generation.current) return;
          setState((s) => (s.data ? { ...s, data: { ...s.data, ...news } } : s));
        });
      } catch (e) {
        if (mine !== generation.current) return;
        const error = toWireError(e);
        if (error.kind === "PasswordNeeded" || error.kind === "WrongPassword") {
          // A document already on screen stays there behind the question.
          setState((s) => ({ ...s, password: { wrong: typed && error.kind === "WrongPassword" } }));
          return;
        }
        if (handle.current !== null) {
          // The document on screen stays; the file it could not be read from again is still changed.
          say(`${baseName(at)} could not be reloaded: ${errorText(error)}`);
          return;
        }
        setState({ ...start<H, D, Q>(), phase: "failed", error });
      }
    },
    [close]
  );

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
  const writing = useRef<Promise<Written<Q>> | null>(null);
  const check = useCallback(async (): Promise<EngineChange | null> => {
    await writing.current;
    const opened = entry.current;
    if (opened === null) return null;
    const at = latestPath.current;
    let change: EngineChange;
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

  const reload = useCallback(() => void open(secret.current), [open]);

  const unlock = useCallback(
    (password: string) => {
      setState((s) => ({ ...s, password: null }));
      void open(password, true);
    },
    [open]
  );
  const giveUp = useCallback(() => {
    if (handle.current !== null) {
      setState((s) => ({ ...s, password: null }));
      return;
    }
    const message = `${baseName(latestPath.current)} is protected and no password was given.`;
    setState({
      ...start<H, D, Q>(),
      phase: "failed",
      error: { kind: "NoPassword", message, path: null, details: null },
    });
  }, []);

  // What the callbacks below read, as it stands when they run.
  const now = useRef(state);
  useLayoutEffect(() => {
    now.current = state;
  });
  const setPrompt = useCallback((prompt: EnginePrompt | null) => {
    setState((s) => ({ ...s, prompt }));
  }, []);
  const cancelPrompt = useCallback(() => setPrompt(null), [setPrompt]);
  const dropAsks = useCallback(() => setState((s) => ({ ...s, asks: null })), []);

  /** The path the document now is at, after being written there. */
  const follow = useCallback(
    async (target: WirePath) => {
      ownedKey.current = pathKey(target);
      latestPath.current = target;
      useTabs.getState().retargetDoc(tabId, target);
      entry.current = await entryOf(target).catch(() => null);
      // Nothing else holds the file just written, and it can be written again.
      setState((s) => ({
        ...s,
        change: "none",
        fileReadOnly: false,
        held: null,
        saveAsOnly: null,
      }));
      recentTouch(target).catch((e: unknown) =>
        say(`${baseName(target)} could not be added to Recent: ${errorText(toWireError(e))}`)
      );
    },
    [tabId]
  );

  // Writes the document: over its own file, or with `to` as the file at that path, which `replace`
  // lets be written over. One write at a time; a second asked meanwhile takes its answer.
  const write = useCallback(
    (to: WirePath | null, replace: boolean, accepted: Q[]): Promise<Written<Q>> => {
      if (writing.current) return writing.current;
      const h = handle.current;
      if (h === null)
        return Promise.resolve({
          kind: "failed",
          message: `No ${latestEngine.current.noun} is open.`,
        });
      const at = to ?? latestPath.current;
      setState((s) => ({ ...s, saving: true, asks: null }));
      const run = async (): Promise<Written<Q>> => {
        try {
          const answer = to
            ? await latestEngine.current.save(h, accepted, { path: to, replace })
            : await latestEngine.current.save(h, accepted);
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

  /** A write over the document's own path, with what the person is told of it. */
  const settle = useCallback(
    async (to: WirePath | null, replace: boolean, accepted: Q[]): Promise<boolean> => {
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
    if (s.saveAsOnly) {
      setPrompt("saveAs");
      return false;
    }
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
    if (s.saveAsOnly) {
      say(s.saveAsOnly);
      return false;
    }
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
    if (s.held || s.fileReadOnly || s.saveAsOnly) return;
    setPrompt(null);
    await settle(latestPath.current, which === "external", []);
  }, [settle, setPrompt]);

  const askSaveAs = useCallback(() => {
    if (now.current.phase === "ready") setPrompt("saveAs");
  }, [setPrompt]);

  const saveAsWith = useCallback(
    async (target: WirePath, replace: WireEntry | null, accepted: Q[]): Promise<SaveAsResult> => {
      const from = latestPath.current;
      const failed = (message: string): SaveAsResult => ({ status: "failed", message });
      if (handle.current === null)
        return failed(`There is no open ${latestEngine.current.noun} to save.`);
      if (writing.current) return failed("A save is already under way.");
      if (!latestEngine.current.saveable(target)) return failed(latestEngine.current.wrongName);
      const targetKey = pathKey(target);
      if (targetKey === pathKey(from)) {
        return failed(now.current.saveAsOnly ?? "That is this file. Use Save to write it.");
      }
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
  const saveAs = useCallback<EngineDoc<H, D, Q>["saveAs"]>(
    (target, replace) => saveAsWith(target, replace, []),
    [saveAsWith]
  );

  const askReload = useCallback(() => {
    if (now.current.phase !== "ready") return;
    if (now.current.modified) setPrompt("reload");
    else reload();
  }, [reload, setPrompt]);

  const update = useCallback((change: (data: D) => D, modified?: boolean) => {
    setState((s) =>
      s.data ? { ...s, data: change(s.data), modified: modified ?? s.modified } : s
    );
  }, []);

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
    unlock,
    giveUp,
    update,
    save,
    saveForClose,
    overwrite,
    askSaveAs,
    saveAs,
    cancelPrompt,
    dropAsks,
  };
}
