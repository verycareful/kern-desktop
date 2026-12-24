// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
//
// Slides as a whole in the real app: a slide is added from a layout, the deck saved, saved as
// another file and each opened again. A command the capability does not grant is refused by
// Tauri, so a missing grant shows here.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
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

/** Sends a key to the window from inside it, for those the driver's own keys would not reach. */
const press = (init: Record<string, unknown>) =>
  browser.execute(
    `const key = { ...arguments[0], bubbles: true, cancelable: true };
     setTimeout(() => window.dispatchEvent(new KeyboardEvent("keydown", key)), 0);`,
    init
  );

async function closeDoc(): Promise<void> {
  await press({ key: "w", code: "KeyW", ctrlKey: true });
  const ws = await waitForWindows((w) => !w.some((x) => x.kind === "doc"), "no document window");
  await focusWindow(only(ws, "main").handle);
}

const said = () => browser.execute("return document.body.innerText");

async function until(what: string, done: () => Promise<boolean>): Promise<void> {
  try {
    await browser.waitUntil(done, { timeout: SHOWS_WITHIN_MS });
  } catch {
    throw new Error(`${what}; the window said: ${String(await said())}`);
  }
}

const present = async (selector: string) => (await browser.$(selector)).isExisting();
const slideCount = async () =>
  (await browser.execute(
    "return document.querySelectorAll('[data-testid=\"slide-strip\"] li').length"
  )) as number;

describe("slides edit and save", function () {
  this.timeout(300_000);
  freshAppPerTest();

  it("adds_a_slide_saves_and_saves_as", async () => {
    const dir = testDir("slides-edit-save");
    const file = path.join(dir, "talk.pptx");
    const other = path.join(dir, "copy.pptx");
    writeFileSync(file, deck(["First"]));
    const before = readFileSync(file);

    await openDeck(file);
    await until("the slide is not shown", () => present('[data-testid="slide-stage"] canvas'));
    await press({ key: "m", code: "KeyM", ctrlKey: true });
    await until("no layouts offered", () => present('[data-testid="slide-layouts"] li button'));
    await (await browser.$('[data-testid="slide-layouts"] li button')).click();
    await until("no second slide", async () => (await slideCount()) === 2);
    await press({ key: "s", code: "KeyS", ctrlKey: true });
    await until("the file was not written", async () => !readFileSync(file).equals(before));

    await press({ key: "s", code: "KeyS", ctrlKey: true, shiftKey: true });
    await until("no Save As question", () => present('[data-testid="save-as-dialog"] input'));
    await (await browser.$('[data-testid="save-as-dialog"] input')).setValue(other);
    await browser.keys(["Enter"]);
    await until("the other file was not written", async () => existsSync(other));

    await closeDoc();
    await openDeck(other);
    await until("the new file does not hold two slides", async () => (await slideCount()) === 2);
  });
});
