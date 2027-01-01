// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { WirePath } from "./wire-path";
import { invoke } from "./invoke";
import type { JobId } from "./pdf";
import type { SlidesHandle } from "./slides";

// Taking a deck out of the app: a PDF (kernkraft-slides-engine `ExportPdfRequest`), one slide as
// a picture (`ExportPictureRequest`), and printing, which is Kern's own command.

export type PrintLayout = "slides" | "handouts" | "notes" | "outline";
export type PaperSize = "a4" | "letter";

/** What goes on the pages, whether they are saved or printed. */
export interface PageChoice {
  layout: PrintLayout;
  /** Slides a sheet of handouts. */
  perPage: 1 | 2 | 3 | 4 | 6 | 9;
  /** The ids of the slides wanted; all of them where absent. */
  slides?: number[];
  hidden: boolean;
  frames: boolean;
  grey: boolean;
  /** For the layouts on paper; the page of the slides layout is the slide's own. */
  paper: PaperSize;
}

/** `replace` lets a file already at `path` be written over; without it the error is `Exists`. */
export const slidesExportPdf = (
  handle: SlidesHandle,
  choice: PageChoice,
  path: WirePath,
  replace: boolean,
  job?: JobId
) =>
  invoke<Record<string, never>>("plugin:kernkraft-tauri|slides_export_pdf", {
    request: { handle, path, replace, job, ...choice },
  });

/** `width` in pixels; the ending of `path` says PNG or JPEG. */
export const slidesExportPicture = (
  handle: SlidesHandle,
  slide: number,
  path: WirePath,
  width: number,
  replace: boolean,
  job?: JobId
) =>
  invoke<Record<string, never>>("plugin:kernkraft-tauri|slides_export_picture", {
    request: { handle, slide, path, width, replace, job },
  });

/** How the print dialog was left. */
export type PrintEnd = "sent" | "cancelled";

/** Prints the deck through the desktop's print portal; `title` names the job. */
export const slidesPrint = (handle: SlidesHandle, choice: PageChoice, title: string) =>
  invoke<PrintEnd>("slides_print", { handle, choice, title });
