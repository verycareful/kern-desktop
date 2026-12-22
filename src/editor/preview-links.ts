// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { headingAsk, linkedFile, toWireError, type LinkedFile, type WirePath } from "../ipc";
import { openInKern } from "../files/open-entries";
import { errorText } from "../ops/error-text";
import { useOps } from "../ops/useOps";
import { classifyAddress } from "../pdf/links";
import { useLinkPrompt } from "../pdf/pdf-link-prompt";
import { isMarkdownPath } from "./markdown-view";

// A click on a link in the Markdown preview. The page never follows a link: it tells the app. A
// web, mail or phone address goes the way a PDF's links go (src/pdf/link-actions.ts): it asks
// first in the tab's LinkPrompt, with the whole address in view. A link to a local file, read from
// the document's folder, opens it in Kern, at the heading the link names. Anything else is not
// followed and says so. A link to a place in the page ("#heading") is the page's own: it scrolls
// there by itself, and the app does nothing.

const say = (text: string) => useOps.getState().notify(text);

/** `text` with its % escapes decoded; null when they do not make text. */
function decoded(text: string): string | null {
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
}

/** The file and heading `href` names, or null when it is no relative link to a file. */
export function fileLink(href: string): { file: string; heading: string | null } | null {
  if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) return null;
  const hash = href.indexOf("#");
  const address = hash < 0 ? href : href.slice(0, hash);
  const file = decoded(address.split("?")[0]!);
  if (!file) return null;
  const fragment = hash < 0 ? "" : href.slice(hash + 1);
  return { file, heading: (decoded(fragment) ?? fragment) || null };
}

const NOT_OPENED: Record<Exclude<LinkedFile["state"], "file">, string> = {
  missing: "there is no such file",
  folder: "it is a folder",
  other_type: "Kern does not open files of its type",
};

async function openLinkedFile(document: WirePath, file: string, heading: string | null) {
  const notOpened = (why: string) => say(`${file} was not opened: ${why}`);
  try {
    const found = await linkedFile(document, file);
    if (found.state !== "file") {
      notOpened(NOT_OPENED[found.state]);
      return;
    }
    const errors = await openInKern([found.path]);
    errors.forEach((e) => notOpened(errorText(e)));
    if (errors.length === 0 && heading !== null && isMarkdownPath(found.path)) {
      await headingAsk(found.path, heading);
    }
  } catch (e) {
    notOpened(errorText(toWireError(e)));
  }
}

/** Follows the preview link `href` of tab `tabId`, which shows `document`. */
export async function followPreviewLink(
  tabId: string,
  document: WirePath,
  href: string
): Promise<void> {
  if (href.startsWith("#")) return;
  const target = classifyAddress(href);
  if (target.kind === "external") {
    useLinkPrompt.getState().ask(tabId, target.url);
    return;
  }
  const link = fileLink(href);
  if (link) await openLinkedFile(document, link.file, link.heading);
  else {
    say(
      "Kern does not follow this link: it does not lead to a place in the document, a file, a web address, mail or a phone number"
    );
  }
}
