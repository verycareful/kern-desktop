// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { SlidesHandle } from "../../ipc";
import type { TextSession } from "../text-session";
import { CommentsPanel } from "./CommentsPanel";
import type { RichView } from "./rich-view";

export interface RichProps {
  session: TextSession;
  handle: SlidesHandle;
  /** The slide in view. */
  slide: number;
  /** Rises with every change to the deck, so what was read of it is read again. */
  edits: number;
  readOnly: boolean;
  onClose(): void;
}

export function RichViews({ view, ...props }: RichProps & { view: RichView }) {
  switch (view) {
    case "comments":
      return <CommentsPanel {...props} />;
  }
}
