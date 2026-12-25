// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useOps } from "../ops/useOps";
import { classifyAddress } from "../pdf/links";
import { useLinkPrompt } from "../pdf/pdf-link-prompt";

// A link of a book: a web, mail or phone address asks first, with the whole address in view, as a
// PDF's links do. A link to another place in the book is not followed yet, and nothing else is.

export function followBookLink(tabId: string, address: string): void {
  const target = classifyAddress(address);
  if (target.kind === "external") {
    useLinkPrompt.getState().ask(tabId, target.url);
    return;
  }
  useOps.getState().notify("Kern cannot follow links inside a book yet.");
}
