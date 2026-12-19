// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { useOps } from "../ops/useOps";
import { classifyAddress } from "../pdf/links";
import { useLinkPrompt } from "../pdf/pdf-link-prompt";

// A click on a link in the Markdown preview. The page never follows a link: it tells the app,
// which goes the way a PDF's links go (src/pdf/link-actions.ts): a web, mail or phone address
// asks first in the tab's LinkPrompt, with the whole address in view, and anything else is not
// followed and says so. A link to a place in the page ("#heading") is the page's own: it scrolls
// there by itself, and the app does nothing.

/** Follows the preview link `href` of tab `tabId`. */
export function followPreviewLink(tabId: string, href: string): void {
  if (href.startsWith("#")) return;
  const target = classifyAddress(href);
  if (target.kind === "external") {
    useLinkPrompt.getState().ask(tabId, target.url);
    return;
  }
  useOps
    .getState()
    .notify(
      "Kern does not follow this link: it does not lead to a place in the document, a web address, mail or a phone number"
    );
}
