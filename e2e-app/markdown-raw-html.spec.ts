// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
//
// The Markdown preview is isolated: raw HTML in a document neither runs, nor loads anything, nor
// navigates, and the page cannot reach the app. The preview is kernkraft's page in an iframe
// sandboxed with allow-scripts only, served under kern-preview: with a content policy that admits
// the bundle's own scripts and nothing else (src/editor/preview-host.ts). Each attempt below
// would leave a mark that this test looks for.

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
import { testDir } from "./support/world";

const RAW_HTML = `# Raw HTML

<script>document.body.setAttribute("data-script-ran", "1"); parent.document.title = "reached";</script>

<img src="missing.png" alt="x" onerror="document.body.setAttribute('data-onerror-ran', '1')">

<svg width="10" height="10" onload="document.body.setAttribute('data-svg-ran', '1')"></svg>

<iframe src="https://example.com/" id="framed"></iframe>

<meta http-equiv="refresh" content="0;url=https://example.com/">

The end.
`;

const REFRESHES_ITSELF = `# Again and again

<meta http-equiv="refresh" content="0">

The end.
`;

/**
 * Opens `text` as a Markdown file in a window of its own and switches to its preview once the page
 * shows the document; the title the window had.
 */
async function openInPreview(name: string, text: string): Promise<string> {
  const file = path.join(testDir(name), `${name}.md`);
  writeFileSync(file, text);
  expect(kern([file]).status).toBe(0);
  const ws = await waitForWindows(
    (w) => w.some((x) => x.kind === "doc" && x.text.includes("The end.")),
    "a document window showing the Markdown file"
  );
  await focusWindow(only(ws, "doc").handle);
  const title = await browser.getTitle();
  const frame = await browser.$('iframe[title^="Preview of"]');
  await frame.waitForExist({ timeout: SHOWS_WITHIN_MS });
  expect(await frame.getAttribute("sandbox")).toBe("allow-scripts");
  await browser.switchFrame(frame);
  // The body has arrived once the heading is there.
  await browser.waitUntil(
    async () => (await browser.execute("return document.querySelector('h1') ? 1 : 0")) === 1,
    { timeout: SHOWS_WITHIN_MS, timeoutMsg: "the preview never showed the document" }
  );
  return title;
}

describe("markdown preview isolation", () => {
  freshAppPerTest();

  it("a_page_that_refreshes_itself_is_loaded_once", async () => {
    await openInPreview("markdown-self-refresh", REFRESHES_ITSELF);
    // A page that loads again loses this.
    await browser.execute("window.seenBefore = true");
    await browser.pause(2_000);
    const seen = await browser.execute("return window.seenBefore === true");
    const refreshes = await browser.execute(
      "return document.querySelectorAll('meta[http-equiv=refresh]').length"
    );
    await browser.switchFrame(null);
    expect(seen).toBe(true);
    expect(refreshes).toBe(0);
  });

  it("raw_html_in_a_preview_neither_runs_nor_loads_nor_navigates", async () => {
    const titleBefore = await openInPreview("markdown-raw-html", RAW_HTML);
    // Long enough for a refresh of 0 seconds, an error handler and a frame load to have happened.
    await browser.pause(2_000);
    const inside = (await browser.execute(`
      const framed = document.getElementById('framed');
      return {
        href: location.href,
        scriptRan: document.body.getAttribute('data-script-ran'),
        onerrorRan: document.body.getAttribute('data-onerror-ran'),
        svgRan: document.body.getAttribute('data-svg-ran'),
        framedThere: !!framed,
        network: performance.getEntriesByType('resource')
          .map((e) => e.name)
          .filter((n) => !n.startsWith('kern-preview:')),
        tauri: typeof window.__TAURI__ !== 'undefined' || typeof window.__TAURI_INTERNALS__ !== 'undefined',
      };
    `)) as {
      href: string;
      scriptRan: string | null;
      onerrorRan: string | null;
      svgRan: string | null;
      framedThere: boolean;
      network: string[];
      tauri: boolean;
    };
    await browser.switchFrame(null);

    expect(inside.href).toBe("kern-preview://localhost/preview.html");
    expect(inside.scriptRan).toBeNull();
    expect(inside.onerrorRan).toBeNull();
    expect(inside.svgRan).toBeNull();
    // The iframe of the document is kept as written, and its address is never loaded.
    expect(inside.framedThere).toBe(true);
    expect(inside.network).toEqual([]);
    expect(inside.tauri).toBe(false);
    // Nothing reached the app's own page.
    expect(await browser.getTitle()).toBe(titleBefore);
    expect(only(await waitForWindows((w) => w.length >= 1), "doc").text).toContain("The end.");
  });
});
