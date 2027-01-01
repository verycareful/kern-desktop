// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { Channel } from "@tauri-apps/api/core";
import { invoke } from "./invoke";
import type { SlidesChanged, SlidesHandle } from "./slides";
import type { Standing } from "./slides-show";

// A deck's macros: the engine's list of them with what in them to look at first, and running one
// while this side answers its boxes and draws what it changes.

const cmd = (name: string) => `plugin:kernkraft-tauri|${name}`;

export interface MacroModule {
  name: string;
  kind: "standard" | "class" | "document";
  source: string;
}

export interface MacroEntry {
  /** `Module.Name`. */
  name: string;
  /** It takes the shape that was clicked. */
  takesShape: boolean;
}

export interface MacroNotice {
  kind: "automatic" | "refused" | "hiddenText" | "unreadable";
  module: string;
  line: number | null;
  name: string | null;
}

export interface MacroFailure {
  kind: string;
  module: string | null;
  line: number | null;
  number: number | null;
  name: string | null;
  message: string;
}

export interface DeckMacros {
  modules: MacroModule[];
  macros: MacroEntry[];
  notices: MacroNotice[];
  /** Why the project cannot be read as macros, where it cannot. */
  problem: MacroFailure | null;
}

export interface MacroRequest {
  name: string;
  shape?: { slide: number; shape: number };
  /** The slide the editor shows. */
  slide?: number;
}

export type MacroQuestion =
  | { type: "message"; prompt: string; buttons: number; title: string }
  | { type: "input"; prompt: string; title: string; default: string }
  | { type: "keep"; error: MacroFailure };

export type MacroEvent =
  | MacroQuestion
  | ({ type: "changed" } & SlidesChanged)
  | ({ type: "show" } & Standing)
  | { type: "print"; line: string };

export type MacroAnswer = { button: number } | { text: string } | { keep: boolean };

export type MacroEnded = SlidesChanged & { error: MacroFailure | null; kept: boolean };

export const slidesMacros = (handle: SlidesHandle) =>
  invoke<DeckMacros>(cmd("slides_macros"), { request: { handle } });

/** Resolves when the macro ends; `hear` is given each thing it asks or does meanwhile. */
export const slidesRunMacro = (
  handle: SlidesHandle,
  request: MacroRequest,
  hear: (event: MacroEvent) => void
) => {
  const events = new Channel<MacroEvent>();
  events.onmessage = hear;
  return invoke<MacroEnded>(cmd("slides_run_macro"), {
    request: { handle, ...request },
    events,
  });
};

export const slidesAnswerMacro = (handle: SlidesHandle, answer: MacroAnswer) =>
  invoke<{ answered: boolean }>(cmd("slides_answer_macro"), { handle, answer });

export const slidesStopMacro = (handle: SlidesHandle) =>
  invoke<{ stopping: boolean }>(cmd("slides_stop_macro"), { request: { handle } });
