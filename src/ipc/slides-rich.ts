// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { invoke } from "./invoke";
import type { SlidesHandle, TextPos, TextTarget } from "./slides";

// Comments and the other rich content of a deck: what is read about it, and the edits it takes
// through `slides_edit`.

const cmd = (name: string) => `plugin:kernkraft-tauri|${name}`;

export interface SlideReply {
  id: string;
  author: string;
  initials: string;
  /** ISO 8601; UTC with no zone mark for comments made by Kern. */
  created: string;
  text: string;
}

export interface SlideComment extends SlideReply {
  resolved: boolean;
  position: [x: number, y: number] | null;
  replies: SlideReply[];
}

export interface SlideComments {
  /** A deck keeps one kind of comment; a classic one cannot be resolved. */
  kind: "modern" | "classic";
  comments: SlideComment[];
}

export const slidesComments = (handle: SlidesHandle, slide: number) =>
  invoke<SlideComments>(cmd("slides_comments"), { request: { handle, slide } });

export type CommentOp =
  | { type: "add"; author: string; initials: string; text: string }
  | { type: "reply"; comment: string; author: string; initials: string; text: string }
  | { type: "edit"; comment: string; text: string }
  | { type: "delete"; comment: string }
  | { type: "resolve"; comment: string; resolved: boolean };

export interface EquationEdit {
  type: "insertEquation" | "setEquation";
  target: TextTarget;
  /** Where it is put, or where the one changed starts. */
  at: TextPos;
  linear: string;
  display: boolean;
}

export type DateShown = { type: "auto"; format: string } | { type: "fixed"; text: string };

/** What a slide's footer row shows; a field left out is off. */
export interface FooterSettings {
  footer?: string;
  number?: boolean;
  date?: DateShown;
  hideOnTitle?: boolean;
}

export const slidesHeaderFooter = (handle: SlidesHandle, slide: number) =>
  invoke<{ slide: FooterSettings }>(cmd("slides_header_footer"), { request: { handle, slide } });

export type RichEdit =
  | { type: "comment"; slide: number; op: CommentOp }
  | EquationEdit
  | {
      type: "slides";
      /** No `slides` means every one, with the masters and layouts. */
      op: { type: "setHeaderFooter"; slides?: number[]; settings: FooterSettings };
    };
