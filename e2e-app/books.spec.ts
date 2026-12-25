// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
//
// An EPUB book as a whole in the real app: it is opened, typed in, given a chapter, saved and
// opened again. A command the capability does not grant is refused by Tauri, so a missing
// grant shows here, and so does anything the webview does with editable text that the unit
// tests' page does not.

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect } from "@wdio/globals";
import { focusWindow, freshAppPerTest, kern, only, waitForWindows } from "./support/app";
import { book } from "./support/epub";
import { testDir } from "./support/world";

/** The debug build loads slowly the first time in a window. */
const SHOWS_WITHIN_MS = 60_000;

async function openBook(file: string): Promise<void> {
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
const paragraphs = async () =>
  (await browser.execute(
    "return [...document.querySelectorAll('.kern-book-page [data-block]')].map((e) => e.textContent)"
  )) as string[];
const chapters = async () =>
  (await browser.execute(
    "return [...document.querySelectorAll('.kern-book-chapters li')].map((e) => e.textContent)"
  )) as string[];

describe("books", function () {
  this.timeout(300_000);
  freshAppPerTest();

  it("opens_edits_saves_and_reopens_a_book", async () => {
    const dir = testDir("books-edit-save");
    const file = path.join(dir, "tales.epub");
    writeFileSync(file, book(["Once", "Twice"]));
    const before = readFileSync(file);

    await openBook(file);
    await until("the text is not shown", async () => (await paragraphs())[0] === "Once");
    expect(await chapters()).toEqual(["Part 1", "Part 2"]);

    await press({ key: "e", code: "KeyE", ctrlKey: true });
    await until("the text cannot be typed in", () =>
      present('.kern-book-page [data-block="0"][contenteditable]')
    );
    // Typed by the driver, so the webview's own editing is what changes the page.
    await (await browser.$('.kern-book-page [data-block="0"]')).click();
    await browser.keys(["End"]);
    await browser.keys(" upon a time");
    await until("the typing did not make the book unsaved", () =>
      present('[data-testid="status-dirty"]')
    );
    // Enter splits the paragraph at the caret, and typing goes on in the new one.
    await browser.keys(["Enter"]);
    await until("the paragraph was not split", async () => (await paragraphs()).length === 2);
    await browser.keys("There");
    await until("the second paragraph does not hold what was typed", async () => {
      const found = await paragraphs();
      return found[1] === "There";
    });
    await browser.keys(["Control", "z"]);
    await until("undo did not take the typing back", async () => (await paragraphs())[1] === "");
    await browser.keys(["Control", "y"]);
    await until("redo did not bring it back", async () => (await paragraphs())[1] === "There");

    await press({ key: "s", code: "KeyS", ctrlKey: true });
    await until("the file was not written", async () => !readFileSync(file).equals(before));
    await until("the book still counts as unsaved", async () => {
      return !(await present('[data-testid="status-dirty"]'));
    });

    await closeDoc();
    await openBook(file);
    await until("what was typed is not in the saved file", async () => {
      const found = await paragraphs();
      return found[0] === "Once upon a time" && found[1] === "There";
    });
  });
});
