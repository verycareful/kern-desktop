// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
//
// A PowerPoint deck in the document window of the real app: it opens from outside, its slide is
// drawn by the engine, the keys step through it, find reaches its text, and it opens again at the
// slide it was left at. A command the capability does not grant is refused by Tauri, so a missing
// grant shows here as a window that cannot do what it is for.

import { writeFileSync } from "node:fs";
import path from "node:path";
import { expect } from "@wdio/globals";
import { focusWindow, freshAppPerTest, kern, only, waitForWindows } from "./support/app";
import { deck } from "./support/pptx";
import { testDir } from "./support/world";

/** The debug build indexes the system's fonts before the first deck of a window, which is slow. */
const SHOWS_WITHIN_MS = 80_000;

/** What the pictures paint in the left and in the right half of the slide in view. */
const SAMPLE = `
  const stage = document.querySelector('[data-testid="slide-stage"]');
  if (!stage) return null;
  const at = (fx) => {
    const box = stage.getBoundingClientRect();
    const x = box.left + fx * box.width;
    const y = box.top + 0.75 * box.height;
    let found = "none";
    for (const canvas of stage.querySelectorAll("canvas")) {
      const c = canvas.getBoundingClientRect();
      if (x < c.left || x > c.right || y < c.top || y > c.bottom) continue;
      const px = Math.floor(((x - c.left) / c.width) * canvas.width);
      const py = Math.floor(((y - c.top) / c.height) * canvas.height);
      const [r, g, b, a] = canvas.getContext("2d").getImageData(px, py, 1, 1).data;
      if (a === 255) found = [r, g, b].join(",");
    }
    return found;
  };
  return [at(0.25), at(0.75)];
`;

async function openDeck(file: string): Promise<void> {
  expect(kern([file]).status).toBe(0);
  const ws = await waitForWindows((w) => w.some((x) => x.kind === "doc"), "a document window");
  await focusWindow(only(ws, "doc").handle);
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

const current = async () =>
  (await browser.$('[data-testid="slide-strip"] button[aria-current="page"]')).getAttribute(
    "aria-label"
  );

async function waitForSlide(label: string): Promise<void> {
  try {
    await browser.waitUntil(async () => (await current()) === label, { timeout: SHOWS_WITHIN_MS });
  } catch {
    const said = await browser.execute("return document.body.innerText");
    throw new Error(`${label} is not in view; the window said: ${String(said)}`);
  }
}

async function waitForColours(): Promise<void> {
  let seen: unknown = null;
  try {
    await browser.waitUntil(
      async () => {
        seen = await browser.execute(SAMPLE);
        // The red rectangle over the left half; the deck paints nothing over the right, where the
        // white of the slide shows.
        return JSON.stringify(seen) === JSON.stringify(["255,0,0", "none"]);
      },
      { timeout: SHOWS_WITHIN_MS }
    );
  } catch {
    const said = await browser.execute("return document.body.innerText");
    throw new Error(
      `the slide was not drawn: ${JSON.stringify(seen)}; the window said: ${String(said)}`
    );
  }
}

/** Waits for the words of the slide in view to be in the page, where a screen reader finds them. */
async function waitForWords(testId: string, words: string): Promise<void> {
  await browser.waitUntil(
    async () =>
      String(
        await browser.execute(
          (id: string) => document.querySelector(`[data-testid="${id}"]`)?.textContent ?? "",
          testId
        )
      ).includes(words),
    { timeout: SHOWS_WITHIN_MS, timeoutMsg: `"${words}" is not among the words of ${testId}` }
  );
}

describe("slides", function () {
  this.timeout(300_000);
  freshAppPerTest();

  it("opens_draws_steps_finds_and_returns_to_the_slide", async () => {
    const dir = testDir("slides-open");
    const file = path.join(dir, "talk.pptx");
    writeFileSync(file, deck(["First", "Second", "Third"]));

    await openDeck(file);
    await waitForSlide("Slide 1");
    await waitForColours();
    await waitForWords("slide-stage", "First");

    await (await browser.$('[data-testid="slide-scroll"]')).click();
    await browser.keys(["PageDown"]);
    await waitForSlide("Slide 2");
    await waitForColours();

    await browser.keys(["Control", "f"]);
    const field = await browser.$('[data-testid="slide-find"] input');
    await field.setValue("Third");
    await waitForSlide("Slide 3");
    await expect(browser.$('[data-testid="slide-find-count"]')).toHaveText("1 of 1");

    // Closing the window keeps the place; the file opens at that slide again.
    await browser.keys(["Escape"]);
    await closeDoc();
    await openDeck(file);
    await waitForSlide("Slide 3");
  });
});
