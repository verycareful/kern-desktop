// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

/** A thumbnail is this wide on screen, in CSS pixels. */
export const THUMB_WIDTH = 120;

/**
 * The bytes of pictures kept. A thumbnail's size follows the screen's pixel ratio and the page's
 * shape (an A4 page is about 80 KB at a ratio of 1 and 325 KB at 2, and a tall receipt has no
 * limit), so the cache is bounded by bytes, not by count.
 */
export const THUMB_CACHE_BYTES = 24 * 1024 * 1024;

/** One drawn thumbnail: RGBA pixels, `width * height * 4` bytes. */
export interface Thumb {
  width: number;
  height: number;
  bytes: Uint8Array;
}

/** The key of a thumbnail: the document, its edit state, the page (from 0) and the pixel width. */
export function thumbKey(handle: number, revision: number, page: number, widthPx: number): string {
  return `${handle}:${revision}:${page}:${widthPx}`;
}

// The thumbnails drawn so far, so scrolling back over a page does not draw it again. The key
// carries the revision, so an edit makes a new key and the old picture is never shown for it; it
// ages out as the least recently used. The newest picture is kept even when it alone is over the
// cap, so the page just drawn is never drawn again at once.
export class ThumbCache {
  private readonly entries = new Map<string, Thumb>();
  private held = 0;
  constructor(private readonly capBytes = THUMB_CACHE_BYTES) {}

  get(key: string): Thumb | undefined {
    const hit = this.entries.get(key);
    if (hit === undefined) return undefined;
    // A hit becomes the most recently used.
    this.entries.delete(key);
    this.entries.set(key, hit);
    return hit;
  }

  set(key: string, thumb: Thumb): void {
    this.remove(key);
    this.entries.set(key, thumb);
    this.held += thumb.bytes.byteLength;
    while (this.held > this.capBytes && this.entries.size > 1) {
      const oldest = this.entries.keys().next();
      if (oldest.done) return;
      this.remove(oldest.value);
    }
  }

  /** Drops every thumbnail of document `handle`. */
  dropDocument(handle: number): void {
    const prefix = `${handle}:`;
    for (const key of [...this.entries.keys()]) if (key.startsWith(prefix)) this.remove(key);
  }

  /** Drops every thumbnail of page `page` (from 0) of document `handle`, whatever its revision. */
  dropPage(handle: number, page: number): void {
    for (const key of [...this.entries.keys()]) {
      const [h, , p] = key.split(":");
      if (h === String(handle) && p === String(page)) this.remove(key);
    }
  }

  get size(): number {
    return this.entries.size;
  }

  /** The bytes of the pictures held. */
  get bytes(): number {
    return this.held;
  }

  private remove(key: string): void {
    const old = this.entries.get(key);
    if (old === undefined) return;
    this.entries.delete(key);
    this.held -= old.bytes.byteLength;
  }
}

export const thumbCache = new ThumbCache();
