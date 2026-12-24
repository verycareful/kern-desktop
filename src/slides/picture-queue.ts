// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { toWireError, type SlidePicture, type WireError } from "../ipc";
import { nextJobId } from "../pdf/jobs";
import type { Want } from "./layer-plan";

// The pictures of a slide are asked for one at a time, in the order given: the engine paints on
// one thread, so more in flight would only wait there and could not be taken back in order. A
// picture no longer wanted is cancelled, and one that arrives anyway is dropped. One whose layer
// merely changed again is let finish: while typing, cancelling it would leave nothing to show.

export interface PictureSource {
  draw(want: Want, job: number): Promise<SlidePicture>;
  cancel(job: number): Promise<unknown>;
  drawn(want: Want, picture: SlidePicture): void;
  failed(want: Want, error: WireError): void;
}

export const wantKey = (w: Want): string =>
  `${w.layer}/${w.revision}/${w.scale}/${w.area ? w.area.join(",") : "whole"}`;

/** Whether `w` asks for the same picture of a later revision of the layer. */
const isNewer = (w: Want, than: Want): boolean =>
  w.revision > than.revision && wantKey({ ...w, revision: than.revision }) === wantKey(than);

export class PictureQueue {
  private waiting: Want[] = [];
  private current: { key: string; want: Want; job: number; dropped: boolean } | null = null;
  private closed = false;

  constructor(private readonly source: PictureSource) {}

  /** Replaces what is wanted; the one being drawn goes on while it is still among them. */
  set(wants: readonly Want[]): void {
    if (this.closed) return;
    let waiting = [...wants];
    const current = this.current;
    if (current) {
      const kept = waiting.some((w) => wantKey(w) === current.key);
      if (kept) waiting = waiting.filter((w) => wantKey(w) !== current.key);
      const outrun = waiting.some((w) => isNewer(w, current.want));
      if (current.dropped === false && !kept && !outrun) {
        current.dropped = true;
        void this.source.cancel(current.job).catch(() => undefined);
      } else if (kept) {
        current.dropped = false;
      }
    }
    this.waiting = waiting;
    this.next();
  }

  /** Cancels what is being drawn and asks for nothing more. */
  close(): void {
    this.set([]);
    this.closed = true;
  }

  private next(): void {
    if (this.current) return;
    const want = this.waiting.shift();
    if (!want) return;
    const current = { key: wantKey(want), want, job: nextJobId(), dropped: false };
    this.current = current;
    void this.source
      .draw(want, current.job)
      .then(
        (picture) => {
          if (!current.dropped) this.source.drawn(want, picture);
        },
        (e: unknown) => {
          const error = toWireError(e);
          // A cancelled picture that is wanted again is asked for again.
          if (error.kind === "Cancelled") {
            if (!current.dropped) this.waiting.unshift(want);
            return;
          }
          if (!current.dropped) this.source.failed(want, error);
        }
      )
      .finally(() => {
        this.current = null;
        this.next();
      });
  }
}
