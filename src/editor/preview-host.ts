// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

// The app's side of the Markdown preview page. The page is kernkraft's bundle,
// served from memory under the kern-preview scheme (kernkraft-tauri) with a
// content policy that lets no script of the document run and nothing load
// from the network. It is shown in an iframe sandboxed with allow-scripts
// only, so it has an origin of its own ("null") and cannot reach this window,
// its DOM or Tauri. The two talk only by message: a call is
// { kernPreview: 1, id, method, args }, answered with the same id; the page's
// events (problems, link clicks, scrolling) arrive as { kernPreview: 1, event }
// (kernkraft crates/kernkraft-markdown/preview/README.md). A message counts
// only when it comes from this frame's window with the opaque origin.

export const PREVIEW_URL = "kern-preview://localhost/preview.html";

/** The iframe's sandbox: scripts, and nothing that would join it to the app's origin. */
export const PREVIEW_SANDBOX = "allow-scripts";

/** The label the page gives an image that cannot be shown, before its description. */
export const IMAGE_MISSING = "Image not shown";

const PROTOCOL = 1;

export type PreviewEvent =
  | {
      type: "problems";
      problems: { lines: [number, number]; kind: string; message: string }[];
      /** The token of the show the problems are about. */
      token?: unknown;
    }
  | { type: "link"; href: string }
  | { type: "scroll"; line: number }
  | {
      /** A key pressed in the page that can be the app's (kernkraft K-17). */
      type: "key";
      key: string;
      code: string;
      ctrlKey: boolean;
      altKey: boolean;
      shiftKey: boolean;
      metaKey: boolean;
    };

export type PreviewMethod =
  | "show"
  | "setStrings"
  | "setTheme"
  | "find"
  | "findStep"
  | "findClear"
  | "scrollToLine"
  | "topLine";

/** Keys that act on the page's own text with Ctrl or Meta alone: copy, cut, paste, select all. */
const PAGE_KEYS = new Set(["a", "c", "v", "x", "insert"]);

/**
 * Whether `e`, a key the page says was pressed there, can be one of the app's: F1 to F12, or any
 * with Ctrl, Alt or Meta that is not the page's own. The page passes on no others; this holds
 * should a document's script ever send one in its place.
 */
export function isAppKey(e: Extract<PreviewEvent, { type: "key" }>): boolean {
  if (typeof e.key !== "string" || typeof e.code !== "string") return false;
  if (/^F([1-9]|1[0-2])$/.test(e.key)) return true;
  const [ctrl, alt, shift, meta] = [e.ctrlKey, e.altKey, e.shiftKey, e.metaKey].map(
    (held) => held === true
  );
  if (!ctrl && !alt && !meta) return false;
  return alt || shift || !PAGE_KEYS.has(e.key.toLowerCase());
}

type Pending = { resolve(value: unknown): void; reject(error: Error): void };

/** Calls into the page in `frame`, and hands its events to `onEvent`. */
export class PreviewHost {
  private readonly frame: HTMLIFrameElement;
  private readonly onEvent: (event: PreviewEvent) => void;
  private readonly onReload: () => void;
  private readonly pending = new Map<number, Pending>();
  private queue: { id: number; method: PreviewMethod; args: unknown[] }[] = [];
  private loaded = false;
  private nextId = 1;
  private disposed = false;

  /**
   * Loads the page in `frame`, which must not have an address yet: a page that loaded before
   * this listens would be waited for in vain. `onReload` is told when the page loads again after its first load (the frame reloaded): the
   * new page knows nothing it was told, so the caller tells it again.
   */
  constructor(
    frame: HTMLIFrameElement,
    onEvent: (event: PreviewEvent) => void,
    onReload: () => void = () => undefined
  ) {
    this.frame = frame;
    this.onEvent = onEvent;
    this.onReload = onReload;
    window.addEventListener("message", this.onMessage);
    frame.addEventListener("load", this.onLoad);
    frame.src = PREVIEW_URL;
  }

  /** Calls `method` in the page; calls made before the page has loaded wait for it. */
  call<T = unknown>(method: PreviewMethod, ...args: unknown[]): Promise<T> {
    if (this.disposed) return Promise.reject(new Error("the preview is closed"));
    const id = this.nextId++;
    const answer = new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    });
    if (this.loaded) this.post({ id, method, args });
    else this.queue.push({ id, method, args });
    return answer;
  }

  /** Stops listening; every call still waiting is refused. */
  dispose(): void {
    this.disposed = true;
    window.removeEventListener("message", this.onMessage);
    this.frame.removeEventListener("load", this.onLoad);
    for (const p of this.pending.values()) p.reject(new Error("the preview is closed"));
    this.pending.clear();
    this.queue = [];
  }

  private post(call: { id: number; method: PreviewMethod; args: unknown[] }) {
    // The page's origin is opaque, so no origin can be named; the message goes to this frame's
    // window and nowhere else.
    this.frame.contentWindow?.postMessage({ kernPreview: PROTOCOL, ...call }, "*");
  }

  private readonly onLoad = () => {
    // A page that loads again (the frame reloaded) has lost what it was asked: those calls are
    // refused, and the caller is told so it can tell the new page again.
    const again = this.loaded;
    if (again) {
      for (const p of this.pending.values()) p.reject(new Error("the preview page loaded again"));
      this.pending.clear();
    }
    this.loaded = true;
    const queued = this.queue;
    this.queue = [];
    for (const call of queued) this.post(call);
    if (again) this.onReload();
  };

  private readonly onMessage = (message: MessageEvent) => {
    if (message.source !== this.frame.contentWindow || message.origin !== "null") return;
    const data: unknown = message.data;
    if (!data || typeof data !== "object") return;
    const m = data as {
      kernPreview?: unknown;
      id?: unknown;
      result?: unknown;
      error?: unknown;
      event?: unknown;
    };
    if (m.kernPreview !== PROTOCOL) return;
    if (typeof m.id === "number") {
      const p = this.pending.get(m.id);
      if (!p) return;
      this.pending.delete(m.id);
      if (typeof m.error === "string") p.reject(new Error(m.error));
      else p.resolve(m.result);
      return;
    }
    if (m.event && typeof m.event === "object") this.onEvent(m.event as PreviewEvent);
  };
}
