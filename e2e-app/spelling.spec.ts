// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
//
// Spelling in the real app: a word the bundled dictionary does not know is underlined in a text
// file and on a slide, a suggestion from the right click takes its place, and a word added to the
// dictionary loses its underline and is kept in the settings. A command the capability does not
// grant is refused by Tauri, so a missing grant shows here.

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect } from "@wdio/globals";
import { focusWindow, freshAppPerTest, kern, waitForWindows } from "./support/app";
import { deck } from "./support/pptx";
import { testDir } from "./support/world";

/** The debug build indexes the system's fonts before the first deck of a window, which is slow. */
const SHOWS_WITHIN_MS = 80_000;

/** What the window says, for a failure's message. */
const said = () => browser.execute("return document.body.innerText");

async function until(what: string, done: () => Promise<boolean>): Promise<void> {
  try {
    await browser.waitUntil(done, { timeout: SHOWS_WITHIN_MS });
  } catch {
    throw new Error(`${what}; the window said: ${String(await said())}`);
  }
}

/** Opens `file` and brings the window that is not the file manager to the front. */
async function openInWindow(file: string): Promise<void> {
  expect(kern([file]).status).toBe(0);
  const ws = await waitForWindows((w) => w.some((x) => x.kind !== "main"), "a window for the file");
  await focusWindow(ws.find((x) => x.kind !== "main")!.handle);
}

const underlined = async () =>
  (await browser.execute(
    `return Array.from(document.querySelectorAll('.kern-misspelled'), (e) => e.textContent)`
  )) as string[];

/** A right click in the middle of the element, `up` pixels above it. */
async function rightClick(selector: string, up = 0): Promise<void> {
  const [x, y] = (await browser.execute(
    `const r = document.querySelector(arguments[0]).getBoundingClientRect();
     return [r.left + r.width / 2, r.top + r.height / 2];`,
    selector
  )) as [number, number];
  await browser
    .action("pointer")
    .move({ x: Math.round(x), y: Math.round(y - up) })
    .down({ button: 2 })
    .up({ button: 2 })
    .perform();
}

async function choose(label: string): Promise<void> {
  const item = await browser.$(`//*[@role="menuitem"][normalize-space(.)="${label}"]`);
  await until(`the menu does not offer ${label}`, () => item.isExisting());
  await item.click();
}

describe("spelling", function () {
  this.timeout(300_000);
  freshAppPerTest();

  it("underlines_replaces_and_learns_words_of_a_text_file", async () => {
    const file = path.join(testDir("spelling-text"), "note.txt");
    writeFileSync(file, "teh end of the zoxidey\n");

    await openInWindow(file);
    await until("the words are not underlined", async () => {
      return (await underlined()).join() === "teh,zoxidey";
    });
    await rightClick(".kern-misspelled");
    await choose("the");
    await until("the suggestion did not take the word's place", async () => {
      return (await underlined()).join() === "zoxidey";
    });
    await rightClick(".kern-misspelled");
    await choose("Add to dictionary");
    await until("the added word is still underlined", async () => {
      return (await underlined()).length === 0;
    });
    const settings = path.join(process.env["XDG_CONFIG_HOME"]!, "kern", "settings.json");
    expect(JSON.parse(readFileSync(settings, "utf8")).spelling_words).toEqual(["zoxidey"]);
    await browser.keys(["Control", "s"]);
    await until("the file was not written", async () => {
      return readFileSync(file, "utf8") === "the end of the zoxidey\n";
    });
  });

  it("underlines_an_unknown_word_of_a_slide", async () => {
    const file = path.join(testDir("spelling-slide"), "talk.pptx");
    writeFileSync(file, deck(["Teh talk"]));

    await openInWindow(file);
    await until("the word on the slide is not underlined", async () => {
      return (await browser.$('[data-testid="slide-misspelled"][data-word="Teh"]')).isExisting();
    });
    // On the word itself, over its underline.
    await rightClick('[data-testid="slide-misspelled"] path', 6);
    await choose("The");
    await until("the suggestion did not take the word's place", async () => {
      return !(await (await browser.$('[data-testid="slide-misspelled"]')).isExisting());
    });
    await until("the deck does not count as changed", async () => {
      return (await browser.$('[data-testid="status-dirty"]')).isExisting();
    });
  });
});
