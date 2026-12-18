// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import type { WirePath } from "./wire-path";

// Mirrors kernkraft-tauri's WireError (src/error.rs). `kind` is the name of
// the error variant; a call Tauri itself rejects (missing key, ACL denial,
// unknown command) arrives as a plain string and is turned into kind "Ipc".
export interface WireError {
  kind: string;
  message: string;
  /** Always present on the wire, null when the error has none. */
  path: WirePath | null;
  details: WireDetails | null;
}

export interface WireItemError {
  path: WirePath;
  error: WireError;
}

/** One move or rename made by an undo or redo: the path the item had before it and the one it has. */
export interface WireMove {
  from: WirePath;
  to: WirePath;
}

// kernkraft-tauri's WireDetails: serde tag "k", fields as written in Rust.
export type WireDetails =
  | {
      k: "Partial";
      done: WirePath[];
      moved: WireMove[];
      not_done: WirePath[];
      cause: WireError;
      warnings: WireItemError[];
    }
  | { k: "SourceNotRemoved"; copy: WirePath; left: WirePath; cause: WireError }
  | { k: "XattrsNotKept"; names: string[] }
  | { k: "Changed"; what: string }
  | { k: "Irreversible"; reason: string }
  | { k: "ReadOnly"; reason: string }
  | {
      k: "EjectIncomplete";
      unmounted: WirePath[];
      locked: string[];
      failed: string;
      cause: WireError;
    };

export function isWireError(e: unknown): e is WireError {
  return (
    typeof e === "object" &&
    e !== null &&
    typeof (e as { kind?: unknown }).kind === "string" &&
    typeof (e as { message?: unknown }).message === "string"
  );
}

// Normalises whatever a rejected invoke carries into a WireError.
export function toWireError(e: unknown): WireError {
  if (isWireError(e)) return e;
  const message = typeof e === "string" ? e : e instanceof Error ? e.message : String(e);
  return { kind: "Ipc", message, path: null, details: null };
}

// The one place a command is invoked. Arguments are camelCase, as Tauri maps
// them onto the commands' snake_case parameters. A failure rejects with a
// WireError.
export async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await tauriInvoke<T>(command, args);
  } catch (e) {
    throw toWireError(e);
  }
}

// The same for a command that answers raw bytes (a `tauri::ipc::Response`, as `pdf_render`
// does): Tauri hands those over as an ArrayBuffer. Anything else is a broken bridge, not bytes.
export async function invokeBytes(
  command: string,
  args?: Record<string, unknown>
): Promise<Uint8Array> {
  const answer = await invoke<unknown>(command, args);
  if (!(answer instanceof ArrayBuffer)) {
    throw toWireError(`${command} answered something other than bytes`);
  }
  return new Uint8Array(answer);
}
