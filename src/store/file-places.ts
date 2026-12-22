// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useRef, useState } from "react";
import { pathKey, placeGet, placePut, toWireError, type Place, type WirePath } from "../ipc";
import { errorText } from "../ops/error-text";
import { baseName } from "../ops/labels";
import { useOps } from "../ops/useOps";
import { boundedRead } from "./bounded-read";

// Where the user was in each open document and how it was shown, kept in places.json (store.rs
// Place) so a file opens where it was left. The view of a document reads its place before it
// shows anything and notes each change here; what was noted is written a moment after the last
// change, and at once when the document closes, its window closes or it moves to another window.

/**
 * How long a change waits for the next before it is written: a scroll is one write, at its end.
 * It spares the disk a write for each frame of a scroll. Reasoned, not measured: longer than the
 * gaps between turns of a wheel; a crash loses the last second of scrolling, a close nothing.
 */
export const PLACE_DELAY_MS = 1000;

/**
 * How long a document waits for its place; one that is not read by then opens at its start. It
 * keeps a disk that does not answer from holding back the text. Reasoned, not measured: the read is
 * of one small file, so two seconds is far more than it takes, and is as long as a user should wait
 * at 'Opening' for nothing but a scroll position.
 */
export const PLACE_READ_BOUND_MS = 2000;

interface Keeper {
  path: WirePath;
  /** The place as read and noted since. */
  known: Place;
  /** What was noted and is not written yet. */
  unsaved: Place;
  timer: ReturnType<typeof setTimeout> | undefined;
  writing: Promise<void>;
  /** A write failed and was said; the next failure is not, until one succeeds. */
  failing: boolean;
}

const keepers = new Map<string, Keeper>();
/** What notes the scroll of each document as it is now, by tab id. */
const looks = new Map<string, () => void>();

/**
 * `look` notes where document `tabId` is scrolled to. Scrolls are noted as frames are drawn, so
 * the last one before a close may not be yet: `flushPlaces` looks first. The returned function
 * takes it away again.
 */
export function onFlushPlace(tabId: string, look: () => void): () => void {
  looks.set(tabId, look);
  return () => {
    if (looks.get(tabId) === look) looks.delete(tabId);
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function write(k: Keeper): Promise<void> {
  clearTimeout(k.timer);
  k.timer = undefined;
  if (Object.keys(k.unsaved).length === 0) return k.writing;
  const { path, unsaved } = k;
  k.unsaved = {};
  k.writing = k.writing.then(async () => {
    try {
      await placePut(path, unsaved);
      k.failing = false;
    } catch (e) {
      // The next write carries what this one did not, under anything noted since.
      if (pathKey(k.path) === pathKey(path)) k.unsaved = { ...unsaved, ...k.unsaved };
      if (k.failing) return;
      k.failing = true;
      useOps
        .getState()
        .notify(`Your place in ${baseName(path)} could not be saved: ${errorText(toWireError(e))}`);
    }
  });
  return k.writing;
}

/** Notes the parts of the place in document `tabId` that `part` has. */
export function notePlace(tabId: string, part: Place): void {
  const k = keepers.get(tabId);
  if (!k) return;
  const changed = Object.entries(part).filter(
    ([name, value]) => value !== undefined && !same(k.known[name as keyof Place], value)
  );
  if (changed.length === 0) return;
  const news = Object.fromEntries(changed) as Place;
  k.known = { ...k.known, ...news };
  k.unsaved = { ...k.unsaved, ...news };
  clearTimeout(k.timer);
  k.timer = setTimeout(() => void write(k), PLACE_DELAY_MS);
}

/** The place in document `tabId` as it is now; empty when none is kept. */
export const currentPlace = (tabId: string): Place => keepers.get(tabId)?.known ?? {};

/** Writes the place in `tabId`, or in every document of the window, as it is now; never rejects. */
export async function flushPlaces(tabId?: string): Promise<void> {
  for (const [id, look] of looks) if (tabId === undefined || tabId === id) look();
  const some = tabId === undefined ? [...keepers.values()] : [keepers.get(tabId)];
  await Promise.all(some.map((k) => k && write(k)));
}

/**
 * Keeps the place in document `tabId` while the caller is mounted. False until the place it was
 * left at is read (`currentPlace`), or could not be, which is said.
 */
export function useFilePlace(tabId: string, path: WirePath): boolean {
  const [ready, setReady] = useState(false);
  const pathNow = useRef(path);
  useEffect(() => {
    let alive = true;
    const k: Keeper = {
      path: pathNow.current,
      known: {},
      unsaved: {},
      timer: undefined,
      writing: Promise.resolve(),
      failing: false,
    };
    keepers.set(tabId, k);
    boundedRead(placeGet(k.path), PLACE_READ_BOUND_MS)
      .then(
        (place) => {
          k.known = { ...place, ...k.known };
        },
        (e: unknown) => {
          if (!alive) return;
          useOps
            .getState()
            .notify(
              `${baseName(k.path)} opens at its start: your last place in it could not be read (${errorText(toWireError(e))}).`
            );
        }
      )
      .finally(() => {
        if (alive) setReady(true);
      });
    return () => {
      alive = false;
      void write(k);
      if (keepers.get(tabId) === k) keepers.delete(tabId);
    };
  }, [tabId]);

  // A document renamed or saved under another name keeps its place there.
  const id = pathKey(path);
  useEffect(() => {
    pathNow.current = path;
    const k = keepers.get(tabId);
    if (!k || pathKey(k.path) === id) return;
    void write(k);
    k.path = path;
    k.unsaved = { ...k.known };
    void write(k);
    // `path` is read through `id`, which names the same path.
  }, [tabId, id]); // eslint-disable-line react-hooks/exhaustive-deps

  return ready;
}
