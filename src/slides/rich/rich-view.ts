// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)

/** The panels and dialogs of a deck's rich content; one is open at a time. */
export type RichView =
  | "comments"
  | "equation"
  | "headerFooter"
  | "diagram"
  | "chart"
  | "ink"
  | "master"
  | "animation"
  | "model"
  | "captions"
  | "media"
  | "macros";
