// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useEffect } from "react";
import { onShow, slidesStopMacro, type SlidesHandle } from "../../ipc";
import type { TextSession } from "../text-session";
import { allowMacros } from "./consent";

// In the window that holds the deck: what the macros of its show tell it.
export function ShowMacros(props: {
  handle: SlidesHandle;
  session: Pick<TextSession, "fromShow">;
}) {
  const { handle, session } = props;
  useEffect(() => {
    const heard = [
      onShow("kern://show-macros-allowed", (told) => {
        if (told.handle === handle) allowMacros(handle);
      }),
      onShow("kern://show-changed", (told) => {
        if (told.handle === handle) session.fromShow(told.changed);
      }),
      // A macro does not outlive the show that started it.
      onShow("kern://show-ended", (told) => {
        if (told.handle === handle) slidesStopMacro(handle).catch(() => undefined);
      }),
    ];
    return () => {
      for (const one of heard) void one?.then((stop) => stop()).catch(() => undefined);
    };
  }, [handle, session]);
  return null;
}
