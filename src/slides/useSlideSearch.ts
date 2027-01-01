// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useLayoutEffect, useRef } from "react";
import { slidesCancel, slidesSearch, toWireError, type SlideInfo, type SlidesHandle } from "../ipc";
import { errorText } from "../ops/error-text";
import { nextJobId } from "../pdf/jobs";
import { firstMatchFrom, SLIDE_FIND_START, useSlideFind } from "./slide-find";

/**
 * Searches the deck whenever the question of the tab's open find bar changes, stopping the
 * search before it. The match in view starts at the slide in view.
 */
export function useSlideSearch(
  tabId: string,
  handle: SlidesHandle | undefined,
  slides: readonly SlideInfo[],
  current: number
): void {
  const open = useSlideFind((s) => s.byTab[tabId]?.open ?? false);
  const query = useSlideFind((s) => s.byTab[tabId]?.query ?? "");
  const matchCase = useSlideFind((s) => s.byTab[tabId]?.matchCase ?? false);
  const latest = useRef({ slides, current });
  useLayoutEffect(() => {
    latest.current = { slides, current };
  });
  useEffect(() => {
    const { patch } = useSlideFind.getState();
    if (!open || handle === undefined || query.trim() === "") {
      patch(tabId, {
        matches: SLIDE_FIND_START.matches,
        current: -1,
        searching: false,
        error: null,
      });
      return;
    }
    const job = nextJobId();
    let stale = false;
    let running = true;
    patch(tabId, { matches: [], current: -1, searching: true, error: null });
    slidesSearch(handle, query, matchCase, job).then(
      ({ matches }) => {
        running = false;
        if (stale) return;
        const positions = new Map(latest.current.slides.map((s, i) => [s.id, i]));
        patch(tabId, {
          matches,
          current: firstMatchFrom(matches, positions, latest.current.current),
          searching: false,
        });
      },
      (e: unknown) => {
        running = false;
        const error = toWireError(e);
        if (!stale) patch(tabId, { searching: false, error: errorText(error) });
      }
    );
    return () => {
      stale = true;
      if (running) void slidesCancel(job).catch(() => undefined);
    };
  }, [tabId, handle, open, query, matchCase]);
  useEffect(() => () => useSlideFind.getState().clear(tabId), [tabId]);
}
