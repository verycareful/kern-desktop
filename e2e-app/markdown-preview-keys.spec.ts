// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
//
// Kern's keys work while the Markdown preview has the focus. A key pressed in the preview's
// sandboxed frame never reaches the app's window by itself; kernkraft's page passes the keys that
// can be the app's on by message, and the app takes them as if pressed there
// (src/editor/MarkdownPreview.tsx). From inside the page, Ctrl+Alt+2 shows the preview alone and
// Ctrl+F opens the preview's find bar, which marks the matches on the page.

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

const TEXT = `# Keys

Kern finds kern here, and kern there.

The end.
`;

describe("markdown preview keys", () => {
  freshAppPerTest();

  it("the_apps_keys_work_from_inside_the_preview", async () => {
    const dir = testDir("markdown-preview-keys");
    const file = path.join(dir, "markdown-preview-keys.md");
    writeFileSync(file, TEXT);
    expect(kern([file]).status).toBe(0);
    const ws = await waitForWindows(
      (w) => w.some((x) => x.kind === "doc" && x.text.includes("The end.")),
      "a document window showing the Markdown file"
    );
    await focusWindow(only(ws, "doc").handle);
    const body = await browser.$(".kern-doc-body");
    expect(await body.getAttribute("data-md-view")).toBe("split");

    const frame = await browser.$('iframe[title^="Preview of"]');
    await frame.waitForExist({ timeout: SHOWS_WITHIN_MS });
    await browser.switchFrame(frame);
    const heading = await browser.$("h1");
    await heading.waitForExist({ timeout: SHOWS_WITHIN_MS });
    // The focus goes into the page, as a click there gives it.
    await heading.click();
    await browser.keys(["Control", "Alt", "2"]);
    await browser.switchFrame(null);
    await browser.waitUntil(async () => (await body.getAttribute("data-md-view")) === "preview", {
      timeout: SHOWS_WITHIN_MS,
      timeoutMsg: "Ctrl+Alt+2 from inside the preview did not show the preview alone",
    });

    await browser.switchFrame(frame);
    await (await browser.$("h1")).click();
    await browser.keys(["Control", "f"]);
    await browser.switchFrame(null);
    const field = await browser.$('[data-testid="preview-find"] input');
    await field.waitForExist({ timeout: SHOWS_WITHIN_MS });
    await field.setValue("kern");
    const count = await browser.$('[data-testid="preview-find-count"]');
    await browser.waitUntil(async () => (await count.getText()) === "1 of 3", {
      timeout: SHOWS_WITHIN_MS,
      timeoutMsg: "the preview's find did not count the three matches",
    });
  });
});
