// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useLayoutEffect, useRef } from "react";
import { EVENT_DROP, on, toWireError } from "../ipc";
import { errorText } from "../ops/error-text";
import { useOps } from "../ops/useOps";
import { droppedOnSlide } from "./picture-drop";
import type { TextSession } from "./text-session";

// Puts the pictures another application drops on the slide of this tab onto it. Where the
// pointer may let go is judged while it passes (ops/DropHover.tsx).
export function useSlideDrop(
  tabId: string,
  session: TextSession | null,
  slide: { width: number; height: number }
): void {
  const size = useRef(slide);
  useLayoutEffect(() => {
    size.current = slide;
  });
  useEffect(() => {
    if (!session) return;
    let live = true;
    let off: (() => void) | undefined;
    on(EVENT_DROP, (drop) => {
      const at = droppedOnSlide(drop, tabId, size.current);
      if (at) session.dropPictures(drop.paths, [at.x, at.y]);
    }).then(
      (stop) => {
        if (live) off = stop;
        else stop();
      },
      (e: unknown) =>
        useOps
          .getState()
          .notify(`Pictures cannot be dropped on this slide: ${errorText(toWireError(e))}`)
    );
    return () => {
      live = false;
      off?.();
    };
  }, [tabId, session]);
}
