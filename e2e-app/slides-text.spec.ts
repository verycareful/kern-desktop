// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
//
// Typing on a slide in the real app: a click puts the caret in the text, keys type there, undo
// takes them back, Ctrl+S writes the file, and the file opened again holds what was saved. A
// command the capability does not grant is refused by Tauri, so a missing grant shows here.

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect } from "@wdio/globals";
import { focusWindow, freshAppPerTest, kern, only, waitForWindows } from "./support/app";
import { deck } from "./support/pptx";
import { testDir } from "./support/world";

/** The debug build indexes the system's fonts before the first deck of a window, which is slow. */
const SHOWS_WITHIN_MS = 80_000;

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

/** What the window says, for a failure's message. */
const said = () => browser.execute("return document.body.innerText");

async function until(what: string, done: () => Promise<boolean>): Promise<void> {
  try {
    await browser.waitUntil(done, { timeout: SHOWS_WITHIN_MS });
  } catch {
    throw new Error(`${what}; the window said: ${String(await said())}`);
  }
}

/** A press on the slide, `x` and `y` slide points of the 720 point wide slide from its corner. */
async function pressSlide(x: number, y: number): Promise<void> {
  const [left, top, width] = (await browser.execute(`
    const box = document.querySelector('[data-testid="slide-stage"]').getBoundingClientRect();
    return [box.left, box.top, box.width];
  `)) as [number, number, number];
  const scale = width / 720;
  await browser
    .action("pointer")
    .move({ x: Math.round(left + x * scale), y: Math.round(top + y * scale) })
    .down()
    .up()
    .perform();
}

const present = async (selector: string) => (await browser.$(selector)).isExisting();

/** How many places the find bar answers for `query`, closing the bar again. */
async function findCount(query: string, expected: string): Promise<void> {
  await browser.keys(["Control", "f"]);
  const field = await browser.$('[data-testid="slide-find"] input');
  await field.setValue(query);
  const count = await browser.$('[data-testid="slide-find-count"]');
  await until(`find did not answer ${expected} for ${query}`, async () => {
    return (await count.getText()) === expected;
  });
  await browser.keys(["Escape"]);
}

describe("slides text", function () {
  this.timeout(300_000);
  freshAppPerTest();

  it("types_undoes_saves_and_reopens", async () => {
    const dir = testDir("slides-text");
    const file = path.join(dir, "talk.pptx");
    writeFileSync(file, deck(["First"]));
    const before = readFileSync(file);

    await openDeck(file);
    await until("the slide is not shown", () => present('[data-testid="slide-stage"] canvas'));
    // In the text at the top of the red rectangle.
    await pressSlide(20, 15);
    await until("no caret after the press", () => present('[data-testid="slide-caret"]'));

    await browser.keys(["End"]);
    await browser.keys("gone");
    await until("the typing made no change", () => present('[data-testid="status-dirty"]'));
    await browser.keys(["Control", "z"]);
    await until("undo did not take the typing back", async () => {
      return !(await present('[data-testid="status-dirty"]'));
    });
    await findCount("Firstgone", "No matches");

    await pressSlide(20, 15);
    await until("no caret after the second press", () => present('[data-testid="slide-caret"]'));
    await browser.keys(["End"]);
    await browser.keys(" kept");
    await until("the typing made no change", () => present('[data-testid="status-dirty"]'));
    await browser.keys(["Control", "s"]);
    await until("the file was not written", async () => !readFileSync(file).equals(before));
    await until("the deck still counts as changed", async () => {
      return !(await present('[data-testid="status-dirty"]'));
    });

    await closeDoc();
    await openDeck(file);
    await until("the slide is not shown again", () => present('[data-testid="slide-scroll"]'));
    await findCount("First kept", "1 of 1");
  });
});
