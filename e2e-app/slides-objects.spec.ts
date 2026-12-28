// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
//
// Working with objects on a slide in the real app, against the real engine: drag, size by a
// handle and by keys, turn, duplicate, group, insert from the slide's menu, delete, undo, save
// and open again. A command the capability does not grant is refused by Tauri, so a missing
// grant shows here.

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect } from "@wdio/globals";
import { focusWindow, freshAppPerTest, kern, only, waitForWindows } from "./support/app";
import { deck, part, SLIDE_PT } from "./support/pptx";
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

async function openDeck(file: string): Promise<void> {
  expect(kern([file]).status).toBe(0);
  const ws = await waitForWindows((w) => w.some((x) => x.kind === "doc"), "a document window");
  await focusWindow(only(ws, "doc").handle);
}

/** Where a point of the slide is in the window. */
async function onScreen(x: number, y: number): Promise<{ x: number; y: number }> {
  const [left, top, width] = (await browser.execute(`
    const box = document.querySelector('[data-testid="slide-stage"]').getBoundingClientRect();
    return [box.left, box.top, box.width];
  `)) as [number, number, number];
  const scale = width / SLIDE_PT.width;
  return { x: Math.round(left + x * scale), y: Math.round(top + y * scale) };
}

async function drag(from: [number, number], to: [number, number]): Promise<void> {
  const [a, b] = [await onScreen(...from), await onScreen(...to)];
  await browser.action("pointer").move(a).down().move(b).up().perform();
}

async function pressSlide(x: number, y: number): Promise<void> {
  const at = await onScreen(x, y);
  await browser.action("pointer").move(at).down().up().perform();
}

/** The outline of the object in hand: left, top, width and height in slide points. */
async function picked(): Promise<number[] | null> {
  return (await browser.execute(`
    const r = document.querySelector('[data-testid="slide-picked"]');
    return r && ["x", "y", "width", "height"].map((a) => Number(r.getAttribute(a)));
  `)) as number[] | null;
}

const near = (box: number[] | null, want: number[]) =>
  !!box && want.every((side, i) => Math.abs(box[i]! - side) < 3);

const becomes = (what: string, want: number[]) =>
  until(what, async () => near(await picked(), want));

const count = async (selector: string) =>
  Number(await browser.execute(`return document.querySelectorAll('${selector}').length`));

const LAYERS = ".kern-slide-layer";

async function menu(at: [number, number], label: string): Promise<void> {
  const p = await onScreen(...at);
  await browser.action("pointer").move(p).down({ button: 2 }).up({ button: 2 }).perform();
  const item = await browser.$(`//*[@role="menuitem"][contains(., "${label}")]`);
  await item.waitForExist({ timeout: SHOWS_WITHIN_MS });
  await browser.execute(
    `Array.from(document.querySelectorAll('[role="menuitem"]'))
       .find((m) => m.textContent.includes(arguments[0])).click();`,
    label
  );
}

describe("slides objects", function () {
  this.timeout(300_000);
  freshAppPerTest();

  it("moves_sizes_copies_groups_inserts_and_saves", async () => {
    const file = path.join(testDir("slides-objects"), "talk.pptx");
    writeFileSync(file, deck(["First"]));
    const before = readFileSync(file);
    await openDeck(file);
    await until("the slide is not shown", async () => (await count(`${LAYERS} canvas`)) > 0);
    const shown = await count(LAYERS);

    // The red rectangle is 360 by 540 at the slide's corner; its right edge picks it.
    await drag([359, 270], [459, 270]);
    await becomes("the drag did not move the rectangle", [100, 0, 360, 540]);
    // Its bottom right handle makes it smaller. (The drag above asked the engine for guides.)
    expect(String(await said())).not.toContain("could not be done");
    await drag([460, 540], [300, 300]);
    await becomes("the handle did not size the rectangle", [100, 0, 200, 300]);
    await browser.keys(["ArrowRight"]);
    await becomes("the arrow did not move it", [106, 0, 200, 300]);
    await browser.keys(["Control", "z"]);
    await becomes("undo did not move it back", [100, 0, 200, 300]);

    await browser.keys(["Control", "d"]);
    await until("no copy was made", async () => (await count(LAYERS)) === shown + 1);
    await browser.keys(["Control", "a"]);
    await until("both are not picked", async () => {
      return (await count('[data-testid="slide-also-picked"]')) === 1;
    });
    await browser.keys(["Control", "g"]);
    await until("they were not grouped", async () => (await count(LAYERS)) === shown);

    await menu([600, 400], "Insert ellipse");
    await becomes("no ellipse in the middle", [324, 234, 72, 72]);
    await browser.keys(["Delete"]);
    await until("the ellipse was not deleted", async () => (await count(LAYERS)) === shown);
    await menu([600, 400], "Insert text box");
    await until("no text box was made", async () => (await count(LAYERS)) === shown + 1);
    await browser.keys("typed here");

    // A 5 by 2 table, 480 by 58 pt mid slide; Tab from its last cell adds a row and goes there.
    await menu([680, 500], "Insert table");
    await (await browser.$('[data-testid="slide-table-size"] button[type="submit"]')).click();
    await until("no table was made", async () => (await count(LAYERS)) === shown + 2);
    await pressSlide(550, 285);
    await until("no caret in the last cell", async () => {
      return (await count('[data-testid="slide-caret"]')) === 1;
    });
    await browser.keys(["Tab"]);
    await browser.keys("new row");
    // What the engine is asked for has to be what it reads: a refusal is said in the window.
    const refused = async () => /could not be done[^\n]*/.exec(String(await said()))?.[0] ?? "";
    for (const entry of ["All borders", "No borders", "Insert column right", "No cell fill"]) {
      await pressSlide(550, 314);
      await until("no caret in a cell", async () => {
        return (await count('[data-testid="slide-caret"]')) === 1;
      });
      await menu([680, 500], entry);
      await browser.pause(500);
      expect(`${entry}: ${await refused()}`).toBe(`${entry}: `);
    }

    await menu([680, 500], "Objects and format panel");
    // The second object from the front is the text box.
    const listed = (at: number) =>
      browser.$(`(//aside//ul/li/button[contains(@class, "kern-slide-object")])[${at}]`);
    await (await listed(2)).click();
    const description = () => browser.$('//form[@aria-label="Alt text"]//textarea');
    await (await description()).waitForExist({ timeout: SHOWS_WITHIN_MS });
    await (await description()).setValue("what it says");
    const sits = await browser.$(
      '//form[@aria-label="Text box"]//label[contains(., "Text sits")]//select'
    );
    await sits.selectByAttribute("value", "bottom");
    for (const [label, value] of [
      ["Bevel", "circle"],
      ["View", "isometricTopUp"],
    ]) {
      const field = await browser.$(
        `//form[@aria-label="3-D format"]//label[contains(., "${label}")]//select`
      );
      await field.scrollIntoView();
      await field.selectByAttribute("value", value!);
    }
    for (const [form, button] of [
      ["3-D format", "Apply"],
      ["Fill", "Gradient"],
      ["Fill", "Apply"],
      ["Line", "Apply"],
      ["Effects", "Apply"],
      ["Name", "Apply"],
      ["Text box", "Apply"],
      ["Alt text", "Apply"],
    ]) {
      const pressed = await browser.$(
        `//form[@aria-label="${form}"]//button[contains(., "${button}")]`
      );
      await pressed.scrollIntoView();
      await pressed.click();
      await browser.pause(500);
      expect(`${form} ${button}: ${await refused()}`).toBe(`${form} ${button}: `);
    }

    // What was written is what the engine then reports: the object is picked again.
    await (await listed(1)).click();
    await (await listed(2)).click();
    await until("the description did not stay", async () => {
      const field = await description();
      return (await field.isExisting()) && (await field.getValue()) === "what it says";
    });

    const layers = await count(LAYERS);
    await (await browser.$('(//aside//ul/li/button[starts-with(@aria-label, "Hide")])[1]')).click();
    await until("the object was not hidden", async () => (await count(LAYERS)) === layers - 1);
    await (await browser.$('//aside//ul/li/button[starts-with(@aria-label, "Show")]')).click();
    await until("the object was not shown again", async () => (await count(LAYERS)) === layers);
    expect(await refused()).toBe("");

    await browser.keys(["Control", "s"]);
    await until("the file was not written", async () => !readFileSync(file).equals(before));
    await until("the deck still counts as changed", async () => {
      return (await count('[data-testid="status-dirty"]')) === 0;
    });
    const written = part(readFileSync(file), "ppt/slides/slide1.xml").toString();
    expect(written).toContain('<a:camera prst="isometricTopUp"');
    expect(written).toContain("<a:bevelT");
    await browser.keys(["Control", "f"]);
    const field = await browser.$('[data-testid="slide-find"] input');
    const found = await browser.$('[data-testid="slide-find-count"]');
    for (const typed of ["typed here", "new row"]) {
      await field.setValue(typed);
      await until(`${typed} is not found`, async () => (await found.getText()) === "1 of 1");
    }
  });
});
