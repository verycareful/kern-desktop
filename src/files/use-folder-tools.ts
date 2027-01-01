// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  clipText,
  displayPath,
  openTerminal,
  runServiceAction,
  settingsGet,
  toWireError,
  type WireEntry,
  type WirePath,
  type WireServiceAction,
} from "../ipc";
import { clearCut } from "../ops/cut-store";
import { errorText } from "../ops/error-text";
import { NO_NOTES, raiseNote, type NoteList } from "../ops/note-list";
import { baseName, itemsText } from "../ops/labels";
import { useOps } from "../ops/useOps";
import { openAsEditor as openAsEditorWindow } from "../shell/layout-switch";
import { isFolder } from "./file-type";

// Copy path, Open terminal here, Open with and the service menu actions for a folder view (the
// first three each with its own key). Each acts on the selection, or on the folder itself where the
// selection says nothing: Copy path with nothing selected copies the folder's
// path, and the terminal opens in the one selected folder or else in the folder
// on show. What goes wrong is kept as a note for the view to show until it is
// dismissed; what succeeds is said in the status bar.

/**
 * Why `paths` cannot be copied as text one per line, or null when they can: a list of several
 * where a name has a line break would read as more paths than there are. One path on its own is
 * copied exactly as it is.
 */
export function listProblem(paths: readonly WirePath[]): string | null {
  if (paths.length < 2) return null;
  const odd = paths.find((p) => /[\r\n]/.test(displayPath(p)));
  return odd
    ? `the name of ${baseName(odd).replace(/[\r\n]+/g, " ")} has a line break in it, so one path per line would read as more paths than there are; copy it on its own`
    : null;
}

/** Why `path` cannot be copied as text, or null when it can. */
export function copyProblem(path: WirePath): string | null {
  // A Bytes path is one whose name is not UTF-8; its text has U+FFFD in it and names no file.
  return path.k === "Bytes"
    ? `the name of ${baseName(path)} is not valid UTF-8 text, so its path cannot be copied as text without changing it`
    : null;
}

/**
 * Puts `paths` on the clipboard as text, one per line; success is said in the status bar, a path
 * that cannot be copied or a failure goes to `note`.
 */
export function copyPaths(paths: readonly WirePath[], note: (text: string) => void): void {
  const problem = paths.map(copyProblem).find((p) => p !== null) ?? listProblem(paths);
  if (problem) {
    note(`The path was not copied: ${problem}.`);
    return;
  }
  clipText(paths.map(displayPath).join("\n")).then(
    () => {
      clearCut();
      useOps.getState().notify(`Copied the path of ${itemsText(paths)}`);
    },
    (e: unknown) => note(`The path could not be copied: ${errorText(toWireError(e))}`)
  );
}

/**
 * Opens the terminal of the settings (else the system's) in `dir`; success is said in the status
 * bar, a failure goes to `note`.
 */
export async function openTerminalIn(dir: WirePath, note: (text: string) => void): Promise<void> {
  let setting: string | null;
  try {
    setting = (await settingsGet()).terminal;
  } catch (e) {
    note(
      `No terminal was opened: the terminal setting could not be read: ${errorText(toWireError(e))}`
    );
    return;
  }
  try {
    await openTerminal(dir, setting ?? undefined);
    useOps.getState().notify(`Opened a terminal in ${baseName(dir)}`);
  } catch (e) {
    const err = toWireError(e);
    note(
      err.kind === "NoTerminal"
        ? `No terminal could be opened. Enter your terminal program under Terminal in the settings (for example kitty), or set $TERMINAL. (${err.message})`
        : `A terminal could not be opened in ${baseName(dir)}: ${errorText(err)}`
    );
  }
}

/**
 * Runs a service menu action on `paths`; that it started is said in the status bar, a failure goes
 * to `note`.
 */
export async function runServiceActionOn(
  action: WireServiceAction,
  paths: readonly WirePath[],
  note: (text: string) => void
): Promise<void> {
  let setting: string | null;
  try {
    setting = (await settingsGet()).terminal;
  } catch (e) {
    note(
      `${action.name} was not started: the terminal setting could not be read: ${errorText(toWireError(e))}`
    );
    return;
  }
  try {
    await runServiceAction(action, [...paths], setting ?? undefined);
    useOps.getState().notify(`Started ${action.name} for ${itemsText(paths)}`);
  } catch (e) {
    note(`${action.name} could not be started: ${errorText(toWireError(e))}`);
  }
}

export interface FolderTools {
  copyPath(): void;
  canOpenTerminal(): boolean;
  openTerminalHere(): void;
  /** True when exactly one file (not a folder) is selected. */
  canOpenWith(): boolean;
  openWith(): void;
  canOpenAsEditor(): boolean;
  openAsEditor(): void;
  /** The folder Open as editor opens: the one selected folder, or else the folder on show. */
  editorRoot(): WirePath;
  /** True when there is a selection, or else the folder on show is listed. */
  canPin(): boolean;
  /** What Pin pins: the selected items, or else the folder on show. */
  pinTargets(): WirePath[];
  /** What the service menu actions are for: the selected items, or else the folder on show. */
  serviceTargets(): WirePath[];
  runService(action: WireServiceAction, paths: readonly WirePath[]): void;
  /** The file the Open with dialog is open for. */
  choosing: WireEntry | null;
  closeOpenWith(): void;
  notes: readonly string[];
  /** How many times a note already listed was raised again (the view flashes on each). */
  noteRepeats: number;
  dismissNotes(): void;
}

export function useFolderTools(args: {
  folder: WirePath;
  /** True when the folder is listed. */
  listed(): boolean;
  /** The selected entries in list order; never the outlined one. */
  selected(): WireEntry[];
}): FolderTools {
  const latest = useRef(args);
  useLayoutEffect(() => {
    latest.current = args;
  });
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const [notes, setNotes] = useState<NoteList>(NO_NOTES);
  const [choosing, setChoosing] = useState<WireEntry | null>(null);
  const note = useCallback((text: string) => {
    if (alive.current) setNotes((n) => raiseNote(n, text));
  }, []);

  const copyPath = useCallback(() => {
    const picked = latest.current.selected().map((e) => e.path);
    copyPaths(picked.length > 0 ? picked : [latest.current.folder], note);
  }, [note]);

  const openTerminalHere = useCallback(() => {
    const picked = latest.current.selected();
    const only = picked.length === 1 ? picked[0] : undefined;
    void openTerminalIn(only && isFolder(only) ? only.path : latest.current.folder, note);
  }, [note]);

  const canOpenWith = useCallback(() => {
    const picked = latest.current.selected();
    return picked.length === 1 && !isFolder(picked[0]!);
  }, []);
  const openWith = useCallback(() => {
    const picked = latest.current.selected();
    if (picked.length === 1 && !isFolder(picked[0]!)) setChoosing(picked[0]!);
  }, []);

  const editorRoot = useCallback((): WirePath => {
    const picked = latest.current.selected();
    const only = picked.length === 1 ? picked[0] : undefined;
    return only && isFolder(only) ? only.path : latest.current.folder;
  }, []);
  const openAsEditor = useCallback(() => {
    void openAsEditorWindow(editorRoot());
  }, [editorRoot]);

  const canPin = useCallback(
    () => latest.current.selected().length > 0 || latest.current.listed(),
    []
  );
  // The selected items, or else the folder on show.
  const targets = useCallback((): WirePath[] => {
    const picked = latest.current.selected().map((e) => e.path);
    return picked.length > 0 ? picked : [latest.current.folder];
  }, []);
  const runService = useCallback(
    (action: WireServiceAction, paths: readonly WirePath[]) => {
      void runServiceActionOn(action, paths, note);
    },
    [note]
  );

  return useMemo(
    () => ({
      copyPath,
      canOpenTerminal: () => latest.current.listed(),
      openTerminalHere,
      canOpenWith,
      openWith,
      canOpenAsEditor: () => latest.current.listed(),
      openAsEditor,
      editorRoot,
      canPin,
      pinTargets: targets,
      serviceTargets: targets,
      runService,
      choosing,
      closeOpenWith: () => setChoosing(null),
      notes: notes.texts,
      noteRepeats: notes.repeats,
      dismissNotes: () => setNotes(NO_NOTES),
    }),
    [
      copyPath,
      openTerminalHere,
      canOpenWith,
      openWith,
      openAsEditor,
      editorRoot,
      canPin,
      targets,
      runService,
      choosing,
      notes,
    ]
  );
}
