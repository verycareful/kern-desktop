// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
//
// The header of the search results and of the Library sits flush under the gap above it at every
// interface size. The window is zoomed by a fraction at 90, 110 and 125 %, so the top of the
// results lands between two device pixels there; the row of pixels it starts in must show the gap
// and the header, never a row of the results scrolling under the header.

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { freshAppPerTest, kern, rowSelector, waitForWindows } from "./support/app";
import { decodePng } from "./support/png";
import { testDir } from "./support/world";

/** Hits: far more than the window shows, so they scroll under the header. */
const FILES = 120;
/** Scroll positions tried: a row is 40 px high, so these cross every offset of it a pixel apart. */
const SCROLLS = [400, 403, 407, 411, 414, 418, 422, 425, 429, 433, 436];
const SIZES = [90, 100, 110, 125];
/** Hits shown before the measuring starts: enough to scroll past every position tried. */
const SHOWN_HITS = 10;

async function startAt(size: number, settings: Record<string, unknown> = {}): Promise<void> {
  const config = path.join(process.env.XDG_CONFIG_HOME as string, "kern");
  mkdirSync(config, { recursive: true });
  writeFileSync(
    path.join(config, "settings.json"),
    JSON.stringify({ interface_size: size, ...settings })
  );
  await browser.reloadSession();
  await waitForWindows((ws) => ws.some((w) => w.kind === "main" && w.ready));
}

/** Text files: the Library lists text documents, and a search lists every name that matches. */
function fill(dir: string): void {
  for (let i = 0; i < FILES; i++) {
    writeFileSync(path.join(dir, `file-${String(i).padStart(3, "0")}.txt`), "x\n");
  }
}

async function waitForHits(view: string): Promise<void> {
  await browser
    .waitUntil(
      async () =>
        ((await browser.execute(
          `return document.querySelectorAll('[data-testid="${view}"] [data-testid="scan-hit"]').length`
        )) as number) > SHOWN_HITS,
      { timeout: 30_000, timeoutMsg: `the hits in ${view}` }
    )
    .catch(async (e) => {
      const said = (await browser.execute(
        `const v = document.querySelector('[data-testid="${view}"]'); return v ? v.innerText.slice(0, 400) : "no view: " + document.body.innerText.slice(0, 400)`
      )) as string;
      throw new Error(`${String(e)}; the view shows: ${said.replace(/\n/g, " | ")}`);
    });
}

/** Scrolls the results of `view` to each position and checks the device pixel row they start in. */
async function expectFlush(view: string, size: number): Promise<void> {
  for (const scrollTop of SCROLLS) {
    const where = (await browser.execute(`
      const scroller = document.querySelector('[data-testid="${view}"] .kern-hits');
      scroller.scrollTop = ${scrollTop};
      const box = scroller.getBoundingClientRect();
      return { top: box.top, left: box.left, right: box.right, ratio: devicePixelRatio };
    `)) as { top: number; left: number; right: number; ratio: number };
    await browser.pause(150);
    const shot = decodePng(Buffer.from(await browser.takeScreenshot(), "base64"));
    // The row of device pixels the scroller's clip starts in is the one that holds its top edge.
    const y = Math.floor(where.top * where.ratio);
    const from = Math.ceil(where.left * where.ratio) + 8;
    const to = Math.floor(where.right * where.ratio) - 8;
    const foreign: string[] = [];
    for (let x = from; x < to; x++) {
      const here = shot.at(x, y);
      // What the gap above shows there, or what the header shows there, or the row's first pixel.
      const known = [shot.at(x, y - 3), shot.at(x, y + 3), shot.at(from, y)];
      if (!known.includes(here)) foreign.push(`${x}:${here}`);
    }
    if (foreign.length > 0) {
      throw new Error(
        `${view} at ${size} % (scroll ${scrollTop}, top ${where.top} css px, device row ${y}) ${foreign.length} pixels of the row are neither the gap's nor the header's: ${foreign.slice(0, 5).join(" ")}`
      );
    }
  }
}

describe("results header", function () {
  // Each case starts the app again.
  this.timeout(180_000);
  freshAppPerTest();

  for (const size of SIZES) {
    it(`the_search_results_header_sits_flush_at_${size}_percent`, async () => {
      await startAt(size);
      const dir = testDir(`results-header-search-${size}`);
      fill(dir);
      kern([dir]);
      await waitForWindows(
        (w) => w.some((x) => x.kind === "main" && x.rows.some((r) => r.name === "file-005.txt")),
        "the folder listing"
      );
      await (await browser.$(rowSelector("file-005.txt"))).click();
      await browser.keys(["Control", "f"]);
      await browser.keys("file".split(""));
      await waitForHits("search-view");
      await expectFlush("search-view", size);
    });

    it(`the_library_header_sits_flush_at_${size}_percent`, async () => {
      const dir = testDir(`results-header-library-${size}`);
      fill(dir);
      await startAt(size, {
        scan_documents: false,
        scan_downloads: false,
        scan_roots: [{ k: "Utf8", v: dir }],
      });
      // Pressed from the page: at 125 % the driver's click misses the place. The Library may be on
      // show already, from the tabs the last run left.
      await browser.execute(`
        const library = document.querySelector('[data-testid="places-strip"] [aria-label="Library"] button');
        if (library.getAttribute("aria-current") !== "page") library.click();
      `);
      await (
        await browser.$('[data-testid="documents-view"]')
      ).waitForDisplayed({ timeout: 20_000 });
      await waitForHits("documents-view");
      await expectFlush("documents-view", size);
    });
  }
});
