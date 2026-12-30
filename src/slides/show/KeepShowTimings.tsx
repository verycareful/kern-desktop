// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useRef, useState } from "react";
import { onShow, type SlidesHandle } from "../../ipc";
import { useOps } from "../../ops/useOps";
import type { TextSession } from "../text-session";
import { clockText } from "./clock-text";

// In the window that holds the deck: what a rehearsal of its show took on each slide, which
// becomes the slides' timings only if the person says so once the show is over.
export function KeepShowTimings(props: {
  handle: SlidesHandle;
  session: Pick<TextSession, "send">;
  readOnly: boolean;
}) {
  const { handle, session, readOnly } = props;
  const latest = useRef<[number, number][]>([]);
  const [asked, setAsked] = useState<[number, number][] | null>(null);
  useEffect(() => {
    const heard = [
      onShow("kern://show-timings", (told) => {
        if (told.handle === handle) latest.current = told.timings;
      }),
      onShow("kern://show-ended", (told) => {
        if (told.handle !== handle || latest.current.length === 0) return;
        const timings = latest.current;
        latest.current = [];
        if (readOnly) {
          useOps
            .getState()
            .notify("The timings of the rehearsal were not kept: this presentation is read-only.");
        } else {
          setAsked(timings);
        }
      }),
    ];
    return () => {
      for (const one of heard) void one?.then((stop) => stop()).catch(() => undefined);
    };
  }, [handle, readOnly]);

  if (!asked) return null;
  const total = asked.reduce((sum, [, ms]) => sum + ms, 0);
  return (
    <div className="kern-doc-banner" role="alertdialog" aria-label="Keep the timings?">
      <p>
        The rehearsal took {clockText(total)}. Keep its timings, so that the slides move on by
        themselves?
      </p>
      <span className="kern-doc-banner-actions">
        <button
          type="button"
          className="kern-button"
          onClick={() => {
            setAsked(null);
            void session.send({ type: "rehearsed", timings: asked });
          }}
        >
          Keep
        </button>
        <button type="button" className="kern-button" onClick={() => setAsked(null)}>
          Discard
        </button>
      </span>
    </div>
  );
}
