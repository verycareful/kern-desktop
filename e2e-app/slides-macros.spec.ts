// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
//
// Macros in the real app: opening a deck runs none, a run from the list shows the code and asks,
// the macro's box is answered, its change is saved with the macros kept, and a button of the show
// runs it in the show's window. Both windows need their grants, so a missing one shows here.

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { inflateRawSync } from "node:zlib";
import { expect } from "@wdio/globals";
import { focusWindow, freshAppPerTest, kern, only, waitForWindows } from "./support/app";
import { vbaProject } from "./support/macro";
import { deck } from "./support/pptx";
import { testDir } from "./support/world";

/** The debug build indexes the system's fonts before the first deck of a window, which is slow. */
const SHOWS_WITHIN_MS = 80_000;

/** One part of a ZIP archive, found by its local header. */
function part(archive: Buffer, name: string): Buffer {
  for (let at = 0; at + 4 <= archive.length; at++) {
    // The central directory's entries have the sizes, which a local header may leave out.
    if (archive.readUInt32LE(at) !== 0x02014b50) continue;
    const length = archive.readUInt16LE(at + 28);
    if (archive.toString("utf8", at + 46, at + 46 + length) !== name) continue;
    const size = archive.readUInt32LE(at + 20);
    const local = archive.readUInt32LE(at + 42);
    const data = local + 30 + archive.readUInt16LE(local + 26) + archive.readUInt16LE(local + 28);
    const stored = archive.subarray(data, data + size);
    return archive.readUInt16LE(at + 10) === 0 ? stored : inflateRawSync(stored);
  }
  throw new Error(`no part ${name}`);
}

const key = (name: string, extra = "") =>
  browser.execute(`
    const key = { key: "${name}", code: "${name}", bubbles: true, cancelable: true ${extra} };
    setTimeout(() => window.dispatchEvent(new KeyboardEvent("keydown", key)), 0);
  `);

/** Presses the button named `label`, within the dialog `within` where one is named. */
const press = async (label: string, within?: string) => {
  const scope = within ? `//*[@data-testid="${within}"]` : "";
  const button = await browser.$(
    `${scope}//button[normalize-space()="${label}" or @aria-label="${label}"]`
  );
  await button.waitForClickable({ timeout: SHOWS_WITHIN_MS });
  await button.click();
};

const there = (testId: string) =>
  browser.$(`[data-testid="${testId}"]`).waitForExist({ timeout: SHOWS_WITHIN_MS });
const gone = (testId: string) =>
  browser.$(`[data-testid="${testId}"]`).waitForExist({ timeout: SHOWS_WITHIN_MS, reverse: true });

describe("macros", function () {
  this.timeout(300_000);
  freshAppPerTest();

  it("a_macro_runs_only_when_asked_for_and_from_a_button_of_the_show", async () => {
    const file = path.join(testDir("slides-macros"), "quiz.pptm");
    writeFileSync(file, deck(["First", "Second"], false, vbaProject()));
    expect(kern([file]).status).toBe(0);
    const ws = await waitForWindows((w) => w.some((x) => x.kind === "doc"), "a document window");
    const doc = only(ws, "doc").handle;
    await focusWindow(doc);
    await browser
      .$('[data-testid="slide-stage"] canvas')
      .waitForExist({ timeout: SHOWS_WITHIN_MS });
    expect(await browser.$('[data-testid="macro-ask"]').isExisting()).toBe(false);

    await key("F8", ", altKey: true");
    await press("Run Module1.Go");
    await there("macro-ask");
    await browser.waitUntil(
      async () => (await browser.$('[data-testid="macro-ask"]').getText()).includes("Add a point?"),
      { timeout: SHOWS_WITHIN_MS, timeoutMsg: "the code was not shown" }
    );
    await press("Run", "macro-ask");
    await there("macro-box");
    await press("Yes", "macro-box");
    await gone("macro-box");

    const before = readFileSync(file);
    await key("s", ", ctrlKey: true");
    await browser.waitUntil(async () => !readFileSync(file).equals(before), {
      timeout: SHOWS_WITHIN_MS,
      timeoutMsg: "the file was not written",
    });
    const saved = readFileSync(file);
    expect(part(saved, "ppt/slides/slide1.xml").toString()).toContain("Scored");
    expect(part(saved, "ppt/vbaProject.bin").equals(vbaProject())).toBe(true);

    // The show's button: the yes given to the list holds, so the box comes straight away.
    await key("F5");
    await browser.waitUntil(
      async () => {
        for (const handle of await browser.getWindowHandles()) {
          await browser.switchToWindow(handle);
          const drawn = `return document.querySelector('[data-testid="show-stage"] canvas') !== null`;
          if (await browser.execute(drawn)) return true;
        }
        return false;
      },
      { timeout: SHOWS_WITHIN_MS, timeoutMsg: "no show window" }
    );
    // A quarter across and three quarters down is on the shape that runs the macro.
    await browser.execute(`
      const stage = document.querySelector('[data-testid="show-stage"]');
      const box = stage.getBoundingClientRect();
      const at = {
        bubbles: true, cancelable: true, button: 0,
        clientX: box.left + 0.25 * box.width, clientY: box.top + 0.75 * box.height,
      };
      stage.dispatchEvent(new PointerEvent("pointerdown", at));
      stage.dispatchEvent(new PointerEvent("pointerup", at));
    `);
    await there("macro-box");
    expect(await browser.$('[data-testid="macro-ask"]').isExisting()).toBe(false);
    await press("No", "macro-box");
    await gone("macro-box");
    expect(await browser.$('[data-testid="show"] [role="status"]').isExisting()).toBe(false);
  });
});
