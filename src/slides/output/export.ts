// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import {
  displayPath,
  docOpenElsewhere,
  entryOf,
  slidesExportPdf,
  slidesExportPicture,
  toWireError,
  type JobId,
  type Location,
  type PageChoice,
  type SlidesHandle,
  type WireEntry,
  type WirePath,
} from "../../ipc";
import type { SaveAsResult } from "../../editor/useTextDoc";
import { sameEntry } from "../../editor/same-entry";
import { extensionOf } from "../../files/file-type";
import { errorText } from "../../ops/error-text";
import { baseName } from "../../ops/labels";

// Writing a deck out as a PDF or as pictures, answering as a Save As does so its dialog can ask
// before anything already there is replaced.

/** The endings a picture of a slide may have. */
export const PICTURE_ENDINGS = { png: "png", jpeg: "jpg" } as const;
export type PictureKind = keyof typeof PICTURE_ENDINGS;

const failed = (message: string): SaveAsResult => ({ status: "failed", message });

/** The engine takes an export's path as text, which a name that is not UTF-8 cannot be. */
const asText = (path: WirePath): string | null => (path.k === "Utf8" ? path.v : null);
const NOT_TEXT = "Kern cannot export to a name with bytes that are not text. Choose another name.";

/** What is at `path` now; null where nothing is. */
async function found(path: WirePath): Promise<WireEntry | null> {
  try {
    return await entryOf(path);
  } catch (e) {
    const error = toWireError(e);
    if (error.kind === "NotFound") return null;
    throw error;
  }
}

/**
 * One file written at `target`, over what is there only when `replace` is that very thing. As with
 * Save As, a file open in an editor is never written over.
 */
async function writeOne(
  here: Location,
  target: WirePath,
  replace: WireEntry | null,
  write: (replace: boolean) => Promise<unknown>
): Promise<SaveAsResult> {
  try {
    const entry = await found(target);
    if (entry?.kind === "dir") return failed("That is a folder. Enter a file name in it.");
    if (entry && !(replace && sameEntry(entry, replace))) return { status: "exists", entry };
    if (entry) {
      const held = await docOpenElsewhere(target, here);
      if (held.state === "elsewhere") return { status: "open-elsewhere", location: held.location };
    }
    await write(entry !== null);
    return { status: "saved" };
  } catch (e) {
    const error = toWireError(e);
    if (error.kind === "Exists") {
      // Something appeared there since it was looked at: the person is asked about it.
      const entry = await found(target).catch(() => null);
      if (entry) return { status: "exists", entry };
    }
    return failed(errorText(error));
  }
}

/** `here` is the place the deck is shown, which a file's being open is judged from. */
export async function exportPdf(
  here: Location,
  handle: SlidesHandle,
  choice: PageChoice,
  target: WirePath,
  replace: WireEntry | null,
  job: JobId
): Promise<SaveAsResult> {
  const path = asText(target);
  if (path === null) return failed(NOT_TEXT);
  if (extensionOf(path) !== "pdf") return failed("Give the file a name ending in .pdf.");
  return writeOne(here, target, replace, (over) =>
    slidesExportPdf(handle, choice, path, over, job)
  );
}

export interface PictureSlide {
  id: number;
  /** Its number in the deck, from 1, which names its file among several. */
  number: number;
}

/** The files several slides are written to: `talk.png` gives `talk-01.png` and so on. */
export function pictureNames(path: string, slides: readonly PictureSlide[], count: number) {
  const dot = path.lastIndexOf(".");
  const digits = String(count).length;
  return slides.map((s) => ({
    ...s,
    path: `${path.slice(0, dot)}-${String(s.number).padStart(digits, "0")}${path.slice(dot)}`,
  }));
}

/**
 * One slide goes to `target` itself. Several go beside it, numbered; where any of those names is
 * taken, nothing is written and they are named, so nothing is replaced unasked.
 */
export async function exportPictures(
  here: Location,
  handle: SlidesHandle,
  slides: readonly PictureSlide[],
  count: number,
  width: number,
  kind: PictureKind,
  target: WirePath,
  replace: WireEntry | null,
  job: JobId
): Promise<SaveAsResult> {
  const path = asText(target);
  if (path === null) return failed(NOT_TEXT);
  const ending = extensionOf(path);
  const fits = kind === "png" ? ending === "png" : ending === "jpg" || ending === "jpeg";
  if (!fits) return failed(`Give the file a name ending in .${PICTURE_ENDINGS[kind]}.`);
  if (slides.length === 1) {
    return writeOne(here, target, replace, (over) =>
      slidesExportPicture(handle, slides[0]!.id, path, width, over, job)
    );
  }
  const files = pictureNames(path, slides, count);
  let written = 0;
  try {
    const taken: string[] = [];
    for (const file of files) {
      if (await found({ k: "Utf8", v: file.path })) {
        taken.push(baseName({ k: "Utf8", v: file.path }));
      }
    }
    if (taken.length > 0) {
      return failed(
        `Nothing was written, because these are there already: ${taken.join(", ")}. Choose another name.`
      );
    }
    for (const file of files) {
      await slidesExportPicture(handle, file.id, file.path, width, false, job);
      written += 1;
    }
    return { status: "saved" };
  } catch (e) {
    const before = written > 0 ? `${written} of ${files.length} pictures were written. ` : "";
    return failed(before + errorText(toWireError(e)));
  }
}

/** The path offered for an export: the deck's own, with another ending. */
export function exportName(path: WirePath, ending: string): string {
  return `${displayPath(path).replace(/\.[^./]*$/, "")}.${ending}`;
}
