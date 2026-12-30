// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { MacroRequest, SlideLayer, SlidesHandle } from "../../ipc";
import type { TextSession, TextView } from "../text-session";
import { AnimationPanel } from "./AnimationPanel";
import { CaptionsPanel } from "./CaptionsPanel";
import { ChartPanel } from "./ChartPanel";
import { CommentsPanel } from "./CommentsPanel";
import { DiagramPanel } from "./DiagramPanel";
import { EquationPanel } from "./EquationPanel";
import { MasterPanel } from "./MasterPanel";
import { ModelPanel } from "./ModelPanel";
import { InkPanel } from "./InkPanel";
import { MacroPanel } from "./MacroPanel";
import { MediaPanel } from "./MediaPanel";
import { HeaderFooterDialog } from "./HeaderFooterDialog";
import type { RichView } from "./rich-view";

export interface RichProps {
  session: TextSession;
  /** What is picked on the slide. */
  view: TextView;
  /** The layers of the slide in view. */
  layers: readonly SlideLayer[];
  handle: SlidesHandle;
  /** The slide in view. */
  slide: number;
  /** Rises with every change to the deck, so what was read of it is read again. */
  edits: number;
  readOnly: boolean;
  onClose(): void;
  /** Runs a macro the person chose from the list. */
  onRunMacro?(request: MacroRequest): void;
}

export function RichViews({ open, ...props }: RichProps & { open: RichView }) {
  switch (open) {
    case "animation":
      return <AnimationPanel {...props} />;
    case "media":
      return <MediaPanel {...props} />;
    case "captions":
      return <CaptionsPanel {...props} />;
    case "comments":
      return <CommentsPanel {...props} />;
    case "chart":
      return <ChartPanel {...props} />;
    case "ink":
      return <InkPanel {...props} />;
    case "macros":
      return <MacroPanel {...props} />;
    case "model":
      return <ModelPanel {...props} />;
    case "master":
      return <MasterPanel {...props} />;
    case "diagram":
      return <DiagramPanel {...props} />;
    case "equation":
      return <EquationPanel {...props} />;
    case "headerFooter":
      return <HeaderFooterDialog {...props} />;
  }
}
