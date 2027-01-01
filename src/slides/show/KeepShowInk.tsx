// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useRef, useState } from "react";
import { onShow, type ShowStroke, type SlidesHandle } from "../../ipc";
import { useOps } from "../../ops/useOps";
import type { TextSession } from "../text-session";

// In the window that holds the deck: the pen marks of its show, which go into the deck as ink
// only if the person says so once the show is over.
export function KeepShowInk(props: {
  handle: SlidesHandle;
  session: Pick<TextSession, "send">;
  readOnly: boolean;
}) {
  const { handle, session, readOnly } = props;
  const strokes = useRef<ShowStroke[]>([]);
  const [asked, setAsked] = useState<ShowStroke[] | null>(null);
  useEffect(() => {
    const heard = [
      onShow("kern://show-stroke", (told) => {
        if (told.handle === handle) strokes.current.push(told.stroke);
      }),
      onShow("kern://show-erased", (told) => {
        if (told.handle !== handle) return;
        strokes.current = strokes.current.filter((s) => s.slide !== told.slide);
      }),
      onShow("kern://show-ended", (told) => {
        if (told.handle !== handle || strokes.current.length === 0) return;
        const drawn = strokes.current;
        strokes.current = [];
        if (readOnly) {
          useOps
            .getState()
            .notify("The ink drawn in the show was not kept: this presentation is read-only.");
        } else {
          setAsked(drawn);
        }
      }),
    ];
    return () => {
      for (const one of heard) void one?.then((stop) => stop()).catch(() => undefined);
    };
  }, [handle, readOnly]);

  if (!asked) return null;
  const keep = async () => {
    setAsked(null);
    for (const { slide, points, colour, width } of asked) {
      await session.send({
        type: "object",
        slide,
        op: { type: "addStroke", points, colour, width, highlighter: false },
      });
    }
  };
  return (
    <div className="kern-doc-banner" role="alertdialog" aria-label="Keep the ink?">
      <p>Keep the ink you drew in the slide show?</p>
      <span className="kern-doc-banner-actions">
        <button type="button" className="kern-button" onClick={() => void keep()}>
          Keep
        </button>
        <button type="button" className="kern-button" onClick={() => setAsked(null)}>
          Discard
        </button>
      </span>
    </div>
  );
}
