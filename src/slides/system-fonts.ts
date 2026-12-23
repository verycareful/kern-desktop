// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { slidesSetSystemFonts, toWireError } from "../ipc";
import { errorText } from "../ops/error-text";
import { useOps } from "../ops/useOps";

// Slides are set with the system's fonts wherever a deck embeds none, and the engine learns
// them from one call, as the PDF engine does (pdf/system-fonts.ts). Every deck opened after it
// uses them, so the first deck of a window waits for it and later ones find it done.

let pending: Promise<void> | null = null;

/** Indexes the system fonts once per page load; a failure is said and tried again by the next open. */
export function ensureSlideFonts(): Promise<void> {
  pending ??= slidesSetSystemFonts().then(
    (fonts) => {
      if (fonts.unreadable_dirs > 0) {
        useOps
          .getState()
          .notify(
            `${fonts.unreadable_dirs} font folder${fonts.unreadable_dirs === 1 ? "" : "s"} could not be read, so slide text may be drawn in another font.`
          );
      }
    },
    (e: unknown) => {
      pending = null;
      useOps
        .getState()
        .notify(
          `The system fonts could not be listed, so slide text may be drawn in another font: ${errorText(toWireError(e))}`
        );
    }
  );
  return pending;
}
