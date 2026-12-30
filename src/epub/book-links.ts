// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useOps } from "../ops/useOps";
import { classifyAddress } from "../pdf/links";
import { useLinkPrompt } from "../pdf/pdf-link-prompt";

// A link of a book: a web, mail or phone address asks first, with the whole address in view, as a
// PDF's links do. A link to another place in the book goes there, and nothing else is followed.

/** A stand-in origin, against which a book's relative addresses are resolved. */
const BOOK = "https://book.invalid/";

/** The file and the id in it that `address` names, read from the chapter file `from`. */
export function placeInBook(from: string, address: string) {
  try {
    const base = new URL(from.split("/").map(encodeURIComponent).join("/"), BOOK);
    const url = new URL(address, base);
    if (!url.href.startsWith(BOOK)) return null;
    return {
      path: decodeURIComponent(url.pathname.slice(1)),
      anchor: url.hash ? decodeURIComponent(url.hash.slice(1)) : null,
    };
  } catch {
    return null;
  }
}

/** Asks about an address outside the book, and hands one inside it to `go`. */
export function followBookLink(
  tabId: string,
  address: string,
  go: (address: string) => boolean
): void {
  const target = classifyAddress(address);
  if (target.kind === "external") {
    useLinkPrompt.getState().ask(tabId, target.url);
    return;
  }
  if (!go(address)) useOps.getState().notify("That link leads nowhere in this book.");
}
