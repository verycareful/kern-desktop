// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { slidesModelPicture, toWireError, type ModelLook, type ModelPicture } from "../ipc";
import { errorText } from "../ops/error-text";

/**
 * The picture of a model as `look` says, asked for again as it changes. One is drawn at a time:
 * the looks passed over while one is drawn are not asked for, so the newest is next. The last
 * picture stands until the next is there.
 */
export function useModelPicture(
  look: ModelLook | null,
  onProblem: (message: string) => void
): ModelPicture | null {
  const [picture, setPicture] = useState<ModelPicture | null>(null);
  const key = look && JSON.stringify(look);
  const state = useRef({ wanted: look, asked: null as string | null, busy: false, live: true });
  const problem = useRef(onProblem);
  useLayoutEffect(() => {
    problem.current = onProblem;
  });
  useEffect(() => {
    const s = state.current;
    s.live = true;
    return () => {
      s.live = false;
    };
  }, []);
  useEffect(() => {
    const s = state.current;
    s.wanted = look;
    const ask = () => {
      const next = s.wanted;
      const asked = next && JSON.stringify(next);
      if (s.busy || !s.live || !next || asked === s.asked) return;
      s.busy = true;
      s.asked = asked;
      slidesModelPicture(next)
        .then(
          (found) => s.live && setPicture(found),
          (e: unknown) => s.live && problem.current(errorText(toWireError(e)))
        )
        .finally(() => {
          s.busy = false;
          ask();
        });
    };
    ask();
    // `look` is named by `key`.
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return picture;
}
