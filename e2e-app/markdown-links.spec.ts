// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
//
// A link to another Markdown file, clicked in the preview, opens that file in Kern at the heading
// the link names, in the text and in the preview (src/editor/preview-links.ts).

import { mkdirSync, writeFileSync } from "node:fs";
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

const BEFORE = Array.from({ length: 80 }, (_, i) => `Paragraph ${i + 1}.\n`).join("\n");
const AFTER = Array.from({ length: 80 }, (_, i) => `Later ${i + 1}.\n`).join("\n");

describe("markdown links", () => {
  freshAppPerTest();

  it("a_link_to_a_heading_of_another_file_opens_it_there", async () => {
    const dir = testDir("markdown-links");
    mkdirSync(path.join(dir, "docs"));
    writeFileSync(
      path.join(dir, "docs", "my guide.md"),
      `# Guide\n\n${BEFORE}\n## Set up\n\n${AFTER}`
    );
    const readme = path.join(dir, "readme.md");
    writeFileSync(readme, "# Read me\n\nSee [the guide](docs/my%20guide.md#set-up).\n");
    expect(kern([readme]).status).toBe(0);
    const ws = await waitForWindows(
      (w) => w.some((x) => x.kind === "doc" && x.text.includes("See")),
      "a document window showing the Markdown file"
    );
    await focusWindow(only(ws, "doc").handle);
    const frame = await browser.$('iframe[title^="Preview of"]');
    await frame.waitForExist({ timeout: SHOWS_WITHIN_MS });
    await browser.switchFrame(frame);
    const link = await browser.$('a[href*="guide"]');
    await link.waitForExist({ timeout: SHOWS_WITHIN_MS });
    await link.click();
    await browser.switchFrame(null);

    // Only the lines in view are drawn, so the heading shows once the text has gone to it.
    const after = await waitForWindows(
      (w) => w.some((x) => x.text.includes("## Set up")),
      "the guide, at its heading"
    );
    const guide = after.find((x) => x.text.includes("## Set up"))!;
    expect(guide.text).not.toContain("# Guide");
    await focusWindow(guide.handle);
    const page = await browser.$('iframe[title="Preview of my guide.md"]');
    await page.waitForExist({ timeout: SHOWS_WITHIN_MS });
    await browser.switchFrame(page);
    await browser.waitUntil(
      async () =>
        (await browser.execute(() => {
          const top = document.querySelector("h2")?.getBoundingClientRect().top;
          return top !== undefined && top >= -5 && top < window.innerHeight / 2;
        })) === true,
      { timeout: SHOWS_WITHIN_MS, timeoutMsg: "the preview did not go to the heading" }
    );
    await browser.switchFrame(null);
  });
});
