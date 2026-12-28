// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
//
// A deck protected and taken out of the real app: a password set, saved and asked for again, the
// slides written as a PDF and as a picture, and a print on a session with no print portal. A
// command the capability does not grant is refused by Tauri, so a missing grant shows here.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect } from "@wdio/globals";
import { focusWindow, freshAppPerTest, kern, only, waitForWindows } from "./support/app";
import { deck } from "./support/pptx";
import { testDir } from "./support/world";

/** The debug build indexes the system's fonts before the first deck of a window, which is slow. */
const SHOWS_WITHIN_MS = 80_000;

/** The first bytes of a compound file, which a protected deck is (MS-CFB 2.2). */
const COMPOUND_FILE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

async function openDoc(file: string): Promise<void> {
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

const said = async () => String(await browser.execute("return document.body.innerText"));

async function until(what: string, done: () => Promise<boolean>): Promise<void> {
  try {
    await browser.waitUntil(done, { timeout: SHOWS_WITHIN_MS });
  } catch {
    throw new Error(`${what}; the window said: ${await said()}`);
  }
}

const present = async (selector: string) => (await browser.$(selector)).isExisting();
const slideShown = () =>
  until("the slide is not shown", () => present('[data-testid="slide-stage"] canvas'));

/** Runs an action from the slide's own menu. */
async function menu(label: string): Promise<void> {
  const stage = await browser.$('[data-testid="slide-stage"]');
  await stage.click({ button: "right" });
  const item = await browser.$(`//*[@role="menuitem"][contains(., "${label}")]`);
  await item.waitForExist({ timeout: SHOWS_WITHIN_MS });
  await browser.execute(
    `Array.from(document.querySelectorAll('[role="menuitem"]'))
       .find((m) => m.textContent.includes(arguments[0])).click();`,
    label
  );
}

const button = async (dialog: string, name: string) =>
  browser.$(`//*[@data-testid="${dialog}"]//button[normalize-space(.)="${name}"]`);

/** Gives the Save As question of an export the name it offers. */
async function chooseOfferedName(): Promise<void> {
  await until("no file question", () => present('[data-testid="save-as-dialog"] input'));
  await (await button("save-as-dialog", "Save")).click();
}

describe("slides out of the app", function () {
  this.timeout(300_000);
  freshAppPerTest();

  it("protects_a_deck_and_writes_it_out", async () => {
    const dir = testDir("slides-files");
    const file = path.join(dir, "talk.pptx");
    writeFileSync(file, deck(["First", "Second"]));

    await openDoc(file);
    await slideShown();
    await menu("Set password…");
    await until("no password question", () => present('[data-testid="set-password"]'));
    const inputs = await browser.$$('[data-testid="set-password"] input');
    await inputs[0]!.setValue("sesame");
    await inputs[1]!.setValue("sesame");
    await (await button("set-password", "Set password")).click();
    await until("the deck is not marked changed", () => present('[data-testid="status-dirty"]'));
    await press({ key: "s", code: "KeyS", ctrlKey: true });
    await until("the deck was not written protected", async () =>
      readFileSync(file).subarray(0, COMPOUND_FILE.length).equals(COMPOUND_FILE)
    );

    await closeDoc();
    await openDoc(file);
    await until("no password asked", () => present('[data-testid="password-prompt"] input'));
    const field = () => browser.$('[data-testid="password-prompt"] input');
    await (await field()).setValue("wrong");
    await (await button("password-prompt", "Open")).click();
    await until("the wrong password was not said", async () =>
      (await said()).includes("That password does not open the file.")
    );
    await (await field()).setValue("sesame");
    await (await button("password-prompt", "Open")).click();
    await slideShown();

    await menu("Export as PDF…");
    await until("no page question", () => present('[data-testid="slide-pages"]'));
    await (await button("slide-pages", "Choose file…")).click();
    await chooseOfferedName();
    const pdf = path.join(dir, "talk.pdf");
    await until("the PDF was not written", async () => existsSync(pdf));
    expect(readFileSync(pdf).subarray(0, 4).toString()).toBe("%PDF");

    await menu("Export as pictures…");
    await until("no picture question", () => present('[data-testid="slide-pictures"]'));
    await (await button("slide-pictures", "Choose file…")).click();
    await chooseOfferedName();
    const picture = path.join(dir, "talk.png");
    await until("the picture was not written", async () => existsSync(picture));
    expect(readFileSync(picture).subarray(0, PNG.length).equals(PNG)).toBe(true);

    await press({ key: "p", code: "KeyP", ctrlKey: true });
    await until("no print question", () => present('[data-testid="slide-pages"]'));
    await (await button("slide-pages", "Print")).click();
    await until("the missing print portal was not said", async () =>
      (await said()).includes("Not printed: nothing on this desktop provides a print dialog")
    );
  });
});
