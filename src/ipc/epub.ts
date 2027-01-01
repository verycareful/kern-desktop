// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { invoke, invokeBytes, toWireError } from "./invoke";
import type { JobId } from "./pdf";
import type { WirePath } from "./wire-path";

// One typed function per `epub_*` command of the `kernkraft` plugin the app sends
// (kernkraft-tauri, src/epub_cmds.rs and kernkraft-epub-engine), and `pdf_new`. Places in a
// block's text are UTF-16 code units, as a JavaScript string counts them; a chapter is named by
// the id the book gives it.

const cmd = (name: string) => `plugin:kernkraft-tauri|${name}`;

/** The bytes of the little-endian length at the head of a picture frame. */
const FRAME_LENGTH_BYTES = 4;

/** The number `epub_open` answers; every later call names the book by it. */
export type BookHandle = number;

export interface BookChapter {
  id: string;
  /** Empty where the book's contents do not name it. */
  title: string;
  linear: boolean;
  /** The file of the book that holds it, which its links are written against. */
  path: string;
}

/** A line of the book's own contents: where it leads, and how deep it stands. */
export interface ContentsEntry {
  title: string;
  chapter: string;
  anchor: string | null;
  level: number;
}

export interface BookOpened {
  handle: BookHandle;
  title: string;
  authors: string[];
  language: string;
  rightToLeft: boolean;
  chapters: BookChapter[];
  contents: ContentsEntry[];
  canUndo: boolean;
  canRedo: boolean;
  modified: boolean;
}

export type BlockKind =
  | "heading"
  | "paragraph"
  | "listItem"
  | "quote"
  | "preformatted"
  | "tableCell"
  | "picture"
  | "rule";

export interface BookRun {
  text: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  superscript: boolean;
  subscript: boolean;
  code: boolean;
  /** Where it links to, as the book writes it. */
  link: string | null;
}

export interface BookBlock {
  kind: BlockKind;
  /** A heading's level, 1 to 6. */
  level: number | null;
  text: string;
  runs: BookRun[];
  /** Null where the text decides. */
  rtl: boolean | null;
  list: { level: number; ordered: boolean } | null;
  quote: boolean;
  cell: { table: number; row: number; column: number; header: boolean } | null;
  /** `entry` is null for a picture the book does not hold, such as one on the web. */
  picture: { entry: string | null; alt: string } | null;
  /** The ids in the block that a link can name. */
  anchors: string[];
}

export type BookStyle = "bold" | "italic" | "underline" | "strike";

export type BookOp =
  | { type: "setText"; chapter: string; block: number; text: string }
  | {
      type: "format";
      chapter: string;
      block: number;
      from: number;
      to: number;
      style: BookStyle;
      on: boolean;
    }
  /** Enter: the block becomes two, or preformatted text gets a new line. */
  | { type: "split"; chapter: string; block: number; at: number }
  /** Backspace at a block's start: it joins the one before. */
  | { type: "join"; chapter: string; block: number }
  | { type: "setKind"; chapter: string; block: number; heading: number | null }
  | { type: "addChapter"; at: number; title: string }
  | { type: "renameChapter"; chapter: string; title: string }
  | { type: "moveChapter"; chapter: string; to: number }
  | { type: "deleteChapter"; chapter: string }
  | { type: "setMetadata"; title?: string; authors?: string[]; language?: string };

export interface BookChanged {
  /** The chapters whose blocks differ. */
  chapters: string[];
  structure: boolean;
  metadata: boolean;
  added: string | null;
  caret?: { block: number; offset: number };
  chapterList?: BookChapter[];
  contents?: ContentsEntry[];
  title?: string;
  authors?: string[];
  language?: string;
  rightToLeft?: boolean;
  canUndo: boolean;
  canRedo: boolean;
  modified: boolean;
}

export interface BookMatch {
  chapter: string;
  block: number;
  from: number;
  to: number;
}

export type BookQuestion = "removesSignature";

export interface BookSaved {
  saved: boolean;
  asks: BookQuestion[];
  modified: boolean;
}

export const epubOpen = (path: WirePath, job?: JobId) =>
  invoke<BookOpened>(cmd("epub_open"), { path, job });

export const epubClose = (handle: BookHandle) =>
  invoke<{ closed: boolean }>(cmd("epub_close"), { handle });

export const epubBlocks = (handle: BookHandle, chapter: string) =>
  invoke<{ blocks: BookBlock[] }>(cmd("epub_blocks"), { handle, chapter });

export const epubEdit = (handle: BookHandle, op: BookOp) =>
  invoke<BookChanged>(cmd("epub_edit"), { request: { handle, op } });

export const epubUndo = (handle: BookHandle) => invoke<BookChanged>(cmd("epub_undo"), { handle });

export const epubRedo = (handle: BookHandle) => invoke<BookChanged>(cmd("epub_redo"), { handle });

export const epubFind = (
  handle: BookHandle,
  query: string,
  matchCase: boolean,
  wholeWord: boolean
) => invoke<{ matches: BookMatch[] }>(cmd("epub_find"), { handle, query, matchCase, wholeWord });

export const epubReplace = (handle: BookHandle, matches: BookMatch[], text: string) =>
  invoke<BookChanged>(cmd("epub_replace"), { handle, matches, with: text });

/** Saves over the book's own file, or with `as` to another path, which becomes the book's. */
export const epubSave = (
  handle: BookHandle,
  accepted: BookQuestion[],
  as?: { path: WirePath; replace: boolean }
) =>
  invoke<BookSaved>(cmd("epub_save"), {
    handle,
    path: as?.path ?? null,
    copy: false,
    replace: as?.replace ?? false,
    accepted,
  });

export interface NewBook {
  path: WirePath;
  title: string;
  author: string;
  /** A BCP 47 tag. */
  language: string;
  chapterTitle: string;
}

/** Writes a new book where nothing is, and opens it. */
export const epubCreate = (book: NewBook) => invoke<BookOpened>(cmd("epub_create"), { ...book });

/** Writes a new PDF of `pages` blank pages, in points, where nothing is. */
export const pdfNew = (out: WirePath, width: number, height: number, pages: number) =>
  invoke<WirePath>(cmd("pdf_new"), { out, width, height, pages });

/** One picture of the book: its bytes and media type. */
export async function epubImage(
  handle: BookHandle,
  entry: string
): Promise<{ type: string; bytes: Uint8Array }> {
  return readPictureFrame(await invokeBytes(cmd("epub_image"), { handle, entry }));
}

/**
 * Reads a picture frame: a 32-bit little-endian length, that many bytes of JSON (`type`,
 * `length`), then the picture's bytes. A frame of any other shape is a broken bridge.
 */
export function readPictureFrame(frame: Uint8Array): { type: string; bytes: Uint8Array } {
  const broken = (what: string) => toWireError(`epub_image answered a broken frame: ${what}`);
  if (frame.length < FRAME_LENGTH_BYTES) throw broken("it is shorter than its length");
  const view = new DataView(frame.buffer, frame.byteOffset, frame.length);
  const start = FRAME_LENGTH_BYTES + view.getUint32(0, true);
  if (start > frame.length) throw broken("the answer runs past its end");
  let answer: unknown;
  try {
    answer = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(frame.subarray(FRAME_LENGTH_BYTES, start))
    );
  } catch (e) {
    throw broken(`the answer is not JSON (${e instanceof Error ? e.message : String(e)})`);
  }
  const { type, length } = (answer ?? {}) as Record<string, unknown>;
  const bytes = frame.subarray(start);
  if (typeof type !== "string" || length !== bytes.length) {
    throw broken("the answer does not describe its bytes");
  }
  return { type, bytes };
}
