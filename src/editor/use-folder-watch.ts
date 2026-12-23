// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  EVENT_DIR_CHANGED,
  EVENT_DIR_GONE,
  on,
  parent,
  pathKey,
  toWireError,
  unwatchDir,
  watchDir,
  type DirEvent,
  type UnlistenFn,
  type WireError,
  type WirePath,
} from "../ipc";
import { errorText } from "../ops/error-text";
import { baseName } from "../ops/labels";
import { useOps } from "../ops/useOps";
import { watchKeyOf } from "./useTextDoc";

// The watch on the folder of a document that is open, for as long as it is open at its path, so
// that a change another program makes to the file is noticed.

export interface FolderWatch {
  tabId: string;
  /** The path of the document as it is now. */
  path: WirePath;
  /** Watching starts when the document has opened and ends with it. */
  ready: boolean;
  /** Something changed in the folder. */
  onChanged(ev: DirEvent): void | Promise<void>;
  /** Looks at the file now; answers `gone` when nothing is at the path, null when it cannot tell. */
  check(): Promise<"changed" | "gone" | "none" | null>;
  /** The folder went and no error says why: the file went with it. */
  onGone(): void;
}

const say = (text: string) => useOps.getState().notify(text);

/** Watches the folder of `path`; answers why it cannot, when the watch could not be set or ended. */
export function useFolderWatch(watch: FolderWatch): WireError | null {
  const { tabId, path, ready } = watch;
  const key = pathKey(path);
  const [watchError, setWatchError] = useState<WireError | null>(null);
  const latest = useRef(watch);
  useLayoutEffect(() => {
    latest.current = watch;
  });
  const chain = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    if (!ready) return;
    const watchKey = watchKeyOf(tabId);
    const target = path;
    let alive = true;
    let watching = false;
    const unlisten: UnlistenFn[] = [];

    const stop = () => {
      if (!watching) return;
      watching = false;
      chain.current = chain.current.then(() =>
        unwatchDir(watchKey).catch((e: unknown) =>
          say(
            `The watch on the folder of ${baseName(target)} did not end: ${errorText(toWireError(e))}`
          )
        )
      );
    };
    const start = async () => {
      await chain.current;
      if (!alive || watching) return;
      const folder = parent(target);
      if (!folder) {
        setWatchError({
          kind: "Ipc",
          message: "the file has no folder to watch",
          path: null,
          details: null,
        });
        return;
      }
      try {
        await watchDir(watchKey, folder);
        watching = true;
        if (!alive) stop();
        else setWatchError(null);
      } catch (e) {
        if (alive) setWatchError(toWireError(e));
      }
    };

    (async () => {
      // Subscribe first, so a change between the open and the watch is not missed.
      try {
        const [changed, gone] = await Promise.all([
          on(EVENT_DIR_CHANGED, (ev) => {
            if (ev.key === watchKey) void latest.current.onChanged(ev);
          }),
          on(EVENT_DIR_GONE, (ev) => {
            if (ev.key !== watchKey) return;
            watching = false;
            if (ev.error) setWatchError(ev.error);
            // The folder is gone, so the file is too, unless it came back: the check says.
            void latest.current.check().then((found) => {
              if (alive && !ev.error && found !== "gone") void start();
            });
            if (!ev.error) latest.current.onGone();
          }),
        ]);
        if (alive) unlisten.push(changed, gone);
        else {
          changed();
          gone();
        }
      } catch (e) {
        if (alive) setWatchError(toWireError(e));
      }
      await start();
      // A change between the open and the watch is found now.
      if (alive) void latest.current.check();
    })();

    return () => {
      alive = false;
      unlisten.forEach((u) => u());
      stop();
    };
    // `path` is read through `key`, which names the same path.
  }, [ready, tabId, key]); // eslint-disable-line react-hooks/exhaustive-deps
  return watchError;
}
