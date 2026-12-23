// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { create } from "zustand";
import type { Backend, SlideInfo, SlideProblem } from "../ipc";

// The words of what a deck tells above its slides (DeckNotices.tsx).

/** That the processor draws the slides is said once in a window, not on every deck. */
export const useProcessorNotice = create<{ said: boolean; dismiss(): void }>()((set) => ({
  said: false,
  dismiss: () => set({ said: true }),
}));

/** Why the processor draws, in words; null when the GPU does. */
export function processorText(backend: Backend | undefined): string | null {
  if (!backend || backend.gpu) return null;
  const detail = backend.detail ? ` (${backend.detail})` : "";
  switch (backend.reason) {
    case "NoGpu":
      return `Slides are drawn on the processor: no graphics card can be used${detail}.`;
    case "SoftwareGpu":
      return `Slides are drawn on the processor: the graphics driver only draws in software${detail}.`;
    case "AfterCrash":
      return "Slides are drawn on the processor: Kern stopped while drawing on the graphics card last time.";
    case "Lost":
      return `Slides are drawn on the processor: the graphics card stopped answering${detail}.`;
  }
}

/** Trying again helps where the GPU failed, not where there is none. */
export const canTryAgain = (backend: Backend): boolean =>
  !backend.gpu && (backend.reason === "AfterCrash" || backend.reason === "Lost");

/** A problem with where it is: the slide by its position, or the whole deck. */
export function problemText(problem: SlideProblem, slides: readonly SlideInfo[]): string {
  if (problem.slide === null) return problem.what;
  const at = slides.findIndex((s) => s.id === problem.slide);
  return at < 0 ? problem.what : `Slide ${at + 1}: ${problem.what}`;
}
