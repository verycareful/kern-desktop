// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
//
// The rich content of a deck in the real app, against the real engine: a chart, SmartArt, a
// comment, the footer and master view. A command the capability does not grant, or one called
// with the wrong arguments, is refused by Tauri, so either shows here.

import { writeFileSync } from "node:fs";
import path from "node:path";
import { focusWindow, freshAppPerTest, kern, only, waitForWindows } from "./support/app";
import { deck } from "./support/pptx";
import { testDir } from "./support/world";

const SHOWS_WITHIN_MS = 80_000;

const said = () => browser.execute("return document.body.innerText");

async function until(what: string, done: () => Promise<boolean>): Promise<void> {
  try {
    await browser.waitUntil(done, { timeout: SHOWS_WITHIN_MS });
  } catch {
    throw new Error(`${what}; the window said: ${String(await said())}`);
  }
}

const count = async (selector: string) =>
  Number(await browser.execute(`return document.querySelectorAll('${selector}').length`));

/** Opens a panel from the slide's own menu. */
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

/** A control of the panel called `panel`; the speaker notes are an aside too. */
const inPanel = async (panel: string, path: string) => {
  const found = await browser.$(`(//aside[@aria-label="${panel}"]${path})[1]`);
  await found.waitForExist({ timeout: SHOWS_WITHIN_MS });
  return found;
};

const press = async (panel: string, name: string) => {
  const button = await inPanel(panel, `//button[normalize-space(.)="${name}"]`);
  await button.waitForExist({ timeout: SHOWS_WITHIN_MS });
  await button.click();
};

const shows = (what: string, selector: string) =>
  until(what, async () => (await count(selector)) > 0);

describe("slides rich content", function () {
  this.timeout(300_000);
  freshAppPerTest();

  it("inserts_a_chart_and_smartart_and_reads_comments_and_masters", async () => {
    const file = path.join(testDir("slides-rich"), "talk.pptx");
    writeFileSync(file, deck(["One"]));
    expect(kern([file]).status).toBe(0);
    const ws = await waitForWindows((w) => w.some((x) => x.kind === "doc"), "a document window");
    await focusWindow(only(ws, "doc").handle);
    await shows("the slide", '[data-testid="slide-stage"]');

    await menu("Chart…");
    await press("Chart", "Column");
    await shows("the chart's data grid", 'aside[aria-label="Chart"] table input');

    await menu("SmartArt…");
    await browser.keys(["Escape"]);
    const layout = await browser.$('(//aside[@aria-label="SmartArt"]//section/button)[1]');
    await layout.waitForExist({ timeout: SHOWS_WITHIN_MS });
    await layout.click();
    await shows("the text pane", 'aside[aria-label="SmartArt"] textarea');

    await menu("Comments");
    await press("Comments", "New comment");
    const name = await inPanel("Comments", "//input");
    await name.setValue("Meera");
    await press("Comments", "Keep name");
    const box = await inPanel("Comments", "//textarea");
    await box.setValue("Check this");
    await press("Comments", "Comment");
    await until("the comment", async () => /check this/i.test(String(await said())));

    await menu("Master view and themes");
    await shows("the master panel", 'aside[aria-label="Master view"] form');
    await press("Master view", "Close master view");
    await until(
      "no refusal",
      async () => !/not allowed|could not be|was not/i.test(String(await said()))
    );
  });
});
