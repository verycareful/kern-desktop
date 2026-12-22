// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
//
// A document opens where it was left (src/store/file-places.ts): the line at the top of a text
// with long wrapped lines, whose heights are estimates until they are drawn; the view of a
// Markdown file and the line its preview was at; the page and the spot on it of a PDF. Each is
// scrolled, its window closed at once, before the pause that writes a place, and opened again.

import { writeFileSync } from "node:fs";
import path from "node:path";
import { expect } from "@wdio/globals";
import {
  SHOWS_WITHIN_MS,
  focusWindow,
  freshAppPerTest,
  kern,
  only,
  waitForWindows,
} from "./support/app";
import { pagesPdf } from "./support/pdf";
import { openPdf } from "./support/pdf-window";
import { testDir } from "./support/world";

/** Pixels a place may be off by: scroll offsets are whole pixels, each way. */
const WITHIN_PX = 3;

async function openText(file: string): Promise<void> {
  expect(kern([file]).status).toBe(0);
  const ws = await waitForWindows((w) => w.some((x) => x.kind === "doc"), "a document window");
  await focusWindow(only(ws, "doc").handle);
  await (await browser.$(".cm-content")).waitForExist({ timeout: SHOWS_WITHIN_MS });
}

/** Closes the document window in front from inside it, and waits until it is gone. */
async function closeDoc(): Promise<void> {
  await browser.execute(`
    const key = { key: "w", code: "KeyW", ctrlKey: true, bubbles: true, cancelable: true };
    setTimeout(() => window.dispatchEvent(new KeyboardEvent("keydown", key)), 0);
  `);
  const ws = await waitForWindows((w) => !w.some((x) => x.kind === "doc"), "no document window");
  await focusWindow(only(ws, "main").handle);
}

/** Turns the word wrap setting on or off, and waits until the text in front follows it. */
async function setWrap(on: boolean): Promise<void> {
  await browser.execute(
    `return window.__TAURI_INTERNALS__.invoke("settings_set", { patch: { word_wrap: ${on} } })`
  );
  await (
    await browser.$(".cm-lineWrapping")
  ).waitForExist({
    timeout: SHOWS_WITHIN_MS,
    reverse: !on,
  });
}

/** The first text line in view: its number in the file and how far above the view it starts. */
const topOfText = async () =>
  (await browser.execute(`
    const top = document.querySelector(".cm-scroller").getBoundingClientRect().top;
    for (const line of document.querySelectorAll(".cm-line")) {
      const r = line.getBoundingClientRect();
      if (r.bottom > top + 1) return { line: Number(line.textContent.match(/^\\d+/)?.[0]), above: top - r.top };
    }
    return { line: 0, above: 0 };
  `)) as { line: number; above: number };

const scrollOf = async (selector: string) =>
  Number(await browser.execute(`return document.querySelector('${selector}').scrollTop`));

async function scrollBy(selector: string, px: number, times: number): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await browser.execute(`document.querySelector('${selector}').scrollTop += ${px}`);
  }
}

/** Lines of 1 to 40 sentences, so that their wrapped heights differ widely. */
const LINES = Array.from(
  { length: 400 },
  (_, i) => `${i + 1} ${"Some prose that wraps. ".repeat(1 + ((i * 7) % 40))}`
);

describe("file places", function () {
  this.timeout(240_000);
  freshAppPerTest();

  it("a_text_opens_at_the_line_it_was_left_at", async () => {
    const file = path.join(testDir("places-text"), "long.txt");
    writeFileSync(file, LINES.join("\n"));
    await openText(file);
    await setWrap(true);
    await scrollBy(".cm-scroller", 900, 12);
    await browser.waitUntil(async () => (await topOfText()).line > 5);
    const left = await topOfText();
    // Opened twice, so a place that creeps a little each time shows.
    for (let i = 0; i < 2; i += 1) {
      await closeDoc();
      await openText(file);
      await browser.waitUntil(
        async () => {
          const now = await topOfText();
          return now.line === left.line && Math.abs(now.above - left.above) <= WITHIN_PX;
        },
        {
          timeout: SHOWS_WITHIN_MS,
          timeoutMsg: `opening ${i + 1} did not come back to line ${left.line}, ${left.above}px in`,
        }
      );
    }
  });

  // A window may read the settings after its text is shown, which then changes every line's height.
  it("a_text_stays_at_its_line_when_the_line_heights_change_after_it_opens", async () => {
    const file = path.join(testDir("places-reflow"), "long.txt");
    writeFileSync(file, LINES.join("\n"));
    await openText(file);
    await setWrap(true);
    await scrollBy(".cm-scroller", 900, 12);
    await browser.waitUntil(async () => (await topOfText()).line > 5);
    const { line } = await topOfText();
    await closeDoc();
    await openText(file);
    await browser.waitUntil(async () => (await topOfText()).line === line);
    for (const on of [false, true]) {
      await setWrap(on);
      // Time for the text to be drawn again and to settle.
      await browser.pause(400);
      expect((await topOfText()).line).toBe(line);
    }
    await closeDoc();
    await openText(file);
    await browser.waitUntil(async () => (await topOfText()).line === line, {
      timeout: SHOWS_WITHIN_MS,
      timeoutMsg: `the change of the line heights moved the place kept from line ${line}`,
    });
  });

  it("a_markdown_file_opens_in_its_preview_where_it_was_left", async () => {
    const file = path.join(testDir("places-markdown"), "long.md");
    writeFileSync(file, `# Title\n\n${LINES.join("\n\n")}\n`);
    await openText(file);
    await browser.keys(["Control", "Alt", "2"]);
    const body = await browser.$(".kern-doc-body");
    await browser.waitUntil(async () => (await body.getAttribute("data-md-view")) === "preview");
    const frame = async () => browser.switchFrame(await browser.$('iframe[title^="Preview of"]'));
    const y = async () => Number(await browser.execute("return window.scrollY"));
    await frame();
    await (await browser.$("h1")).waitForExist({ timeout: SHOWS_WITHIN_MS });
    await browser.execute("window.scrollTo(0, 6000)");
    await browser.waitUntil(async () => (await y()) === 6000);
    await browser.switchFrame(null);
    // The page tells the app of its scroll a frame later.
    await browser.pause(200);
    await closeDoc();

    await openText(file);
    expect(await (await browser.$(".kern-doc-body")).getAttribute("data-md-view")).toBe("preview");
    await frame();
    await (await browser.$("h1")).waitForExist({ timeout: SHOWS_WITHIN_MS });
    let at = 0;
    await browser
      .waitUntil(async () => Math.abs((at = await y()) - 6000) <= WITHIN_PX, {
        timeout: SHOWS_WITHIN_MS,
        timeoutMsg: "the preview did not come back to 6000px",
      })
      .catch((e: unknown) => {
        throw new Error(`${String(e)}; it was at ${at}px`);
      });
    await browser.switchFrame(null);
  });

  it("a_pdf_opens_at_the_page_and_zoom_it_was_left_at", async () => {
    const file = path.join(testDir("places-pdf"), "pages.pdf");
    writeFileSync(file, pagesPdf(12));
    const pages = '[data-testid="pdf-scroll"]';
    const zoom = async () =>
      (await browser.$('[data-testid="pdf-pages"]')).getAttribute("data-zoom");
    await openPdf(file);
    await browser.keys(["Control", "="]);
    await scrollBy(pages, 700, 5);
    await browser.pause(200);
    const [left, leftZoom] = [await scrollOf(pages), await zoom()];
    expect(left).toBeGreaterThan(1000);
    await closeDoc();
    await openPdf(file);
    await browser.waitUntil(async () => Math.abs((await scrollOf(pages)) - left) <= WITHIN_PX, {
      timeout: SHOWS_WITHIN_MS,
      timeoutMsg: `the PDF did not come back to ${left}px`,
    });
    expect(await zoom()).toBe(leftZoom);
  });
});
