// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
//
// 3-D models in the real app, against the real engine: a model is put on a slide, turned by
// dragging and by a named view, and its animation plays in the show. A command the capability
// does not grant, or one called with the wrong arguments, is refused by Tauri, so either shows
// here. The model is put on through the engine's command, since the driver cannot work the
// system's file chooser.

import { writeFileSync } from "node:fs";
import path from "node:path";
import { expect } from "@wdio/globals";
import { focusWindow, freshAppPerTest, kern, only, waitForWindows } from "./support/app";
import { cube } from "./support/glb";
import { deck, SLIDE_PT } from "./support/pptx";
import { testDir } from "./support/world";

const SHOWS_WITHIN_MS = 80_000;
const OWN_LAYERS = 3 * 2 ** 32;
/** The model's box is a square half as high as the slide. */
const BOX_PT = SLIDE_PT.height / 2;
const PICTURES = process.env["KERN_E2E_RUNS"]!;

const said = () => browser.execute("return document.body.innerText") as Promise<string>;

async function until(what: string, done: () => Promise<boolean>): Promise<void> {
  try {
    await browser.waitUntil(done, { timeout: SHOWS_WITHIN_MS });
  } catch {
    throw new Error(`${what}; the window said: ${await said()}`);
  }
}

const exists = async (selector: string) =>
  Boolean(await browser.execute((s: string) => !!document.querySelector(s), selector));

const shows = (what: string, selector: string) => until(what, () => exists(selector));

/** Calls a command of the engine from the page of the current window. */
const invoke = <T>(command: string, args: unknown) =>
  browser.execute(
    (name: string, given: unknown) =>
      (
        window as unknown as {
          __TAURI_INTERNALS__: { invoke(c: string, a: unknown): Promise<unknown> };
        }
      ).__TAURI_INTERNALS__.invoke(`plugin:kernkraft-tauri|${name}`, given as object),
    command,
    args
  ) as Promise<T>;

const utf8 = (v: string) => ({ k: "Utf8", v });

/** The turns the model on the first slide of `file` stands at, read by a deck of its own. */
async function turnsIn(file: string): Promise<number[]> {
  const opened = await invoke<{ handle: number; slides: { id: number }[] }>("slides_open", {
    path: utf8(file),
  });
  const { handle } = opened;
  const slide = opened.slides[0]!.id;
  const content = await invoke<{ layers: { id: number; kind: string }[] }>("slides_slide", {
    handle,
    slide,
  });
  const shape = content.layers.find((l) => l.kind === "model")!.id - OWN_LAYERS;
  const info = await invoke<{ turns: number[] }>("slides_model_info", { handle, slide, shape });
  await invoke("slides_close", { handle });
  return info.turns;
}

/** Saves the deck of the current window and waits for the model in the file to turn as said. */
async function savedTurns(file: string, ok: (turns: number[]) => boolean): Promise<number[]> {
  await browser.keys(["Control", "s"]);
  let turns: number[] = [];
  await until("the saved turn", async () => {
    turns = await turnsIn(file);
    return ok(turns);
  });
  return turns;
}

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

describe("slides 3-D models", function () {
  this.timeout(300_000);
  freshAppPerTest();

  it("a_model_is_turned_by_dragging_and_by_a_view_and_moves_in_the_show", async () => {
    const dir = testDir("slides-models");
    const plain = path.join(dir, "plain.pptx");
    const model = path.join(dir, "cube.glb");
    const file = path.join(dir, "models.pptx");
    writeFileSync(plain, deck(["One"]));
    writeFileSync(model, cube());
    expect(kern([plain]).status).toBe(0);
    let ws = await waitForWindows((w) => w.some((x) => x.kind === "doc"), "a document window");
    const first = only(ws, "doc").handle;
    await focusWindow(first);
    await shows("the slide", '[data-testid="slide-stage"] canvas');

    // The same deck with the model on its slide, written beside it.
    const opened = await invoke<{ handle: number; slides: { id: number }[] }>("slides_open", {
      path: utf8(plain),
    });
    const { handle } = opened;
    const side = BOX_PT;
    const at = [(SLIDE_PT.width - side) / 2, (SLIDE_PT.height - side) / 2, side, side];
    await invoke("slides_insert_model", {
      handle,
      slide: opened.slides[0]!.id,
      path: utf8(model),
      at,
    });
    await invoke("slides_save", {
      handle,
      path: utf8(file),
      copy: false,
      replace: false,
      accepted: [],
    });
    await invoke("slides_close", { handle });

    expect(kern([file]).status).toBe(0);
    ws = await waitForWindows(
      (w) => w.filter((x) => x.kind === "doc").length === 2,
      "a second document window"
    );
    const doc = ws.find((w) => w.kind === "doc" && w.handle !== first)!.handle;
    await focusWindow(doc);
    await shows("the model", '[data-testid="slide-stage"] [aria-label^="3D Model"] canvas');

    const stage = await browser.$('[data-testid="slide-stage"]');
    const cssPerPt = Number((await stage.getSize("width")) / SLIDE_PT.width);
    await stage.click();
    await shows("the turn handle", '[data-testid="slide-model-handle"]');

    // A quarter of the box to the right: 45 degrees about the vertical.
    // The box is mid slide, so its handle is at the middle of the stage.
    const origin = stage;
    const drag = Math.round((BOX_PT / 4) * cssPerPt);
    await browser
      .action("pointer")
      .move({ origin })
      .down()
      .move({ origin: "pointer", x: drag, y: 0, duration: 300 })
      .perform(true);
    await shows("the model as dragged", '[data-testid="slide-model-preview"]');
    await browser.saveScreenshot(path.join(PICTURES, "models-turning.png"));
    await browser.action("pointer").up().perform();
    await until("the turned model drawn on the slide", async () => {
      return !(await exists('[data-testid="slide-model-preview"]'));
    });
    const dragged = await savedTurns(file, (t) => Math.abs(t[1]! - 45) < 3);
    expect(Math.abs(dragged[0]!)).toBeLessThan(1);
    await browser.saveScreenshot(path.join(PICTURES, "models-turned.png"));

    await menu("3D model views");
    const top = await browser.$('//aside[@aria-label="3D model"]//button[.="Top"]');
    await top.waitForExist({ timeout: SHOWS_WITHIN_MS });
    await top.click();
    const xIs = (value: string) => async () => {
      const x = await browser.$('//aside[@aria-label="3D model"]//label[contains(., "X")]/input');
      return (await x.getValue()) === value;
    };
    await until("the field of the top view", xIs("90"));
    await savedTurns(file, (t) => Math.abs(t[0]! - 90) < 1);
    await browser.saveScreenshot(path.join(PICTURES, "models-top.png"));
    const reset = await browser.$('//aside[@aria-label="3D model"]//button[.="Reset"]');
    await reset.click();
    await until("the field of the reset view", xIs("0"));
    await savedTurns(file, (t) => t.every((turn) => Math.abs(turn) < 1));

    await browser.execute(`
      const key = { key: "F5", code: "F5", bubbles: true, cancelable: true };
      setTimeout(() => window.dispatchEvent(new KeyboardEvent("keydown", key)), 0);
    `);
    await until("the model playing in the show", async () => {
      for (const handle of await browser.getWindowHandles()) {
        await browser.switchToWindow(handle);
        if (await exists('[data-testid="show-model"]')) return true;
      }
      return false;
    });
    // The animation turns the cube about the vertical, so the frames differ as it plays.
    const frame = () =>
      browser.execute(() =>
        document.querySelector<HTMLCanvasElement>('[data-testid="show-model"]')!.toDataURL()
      ) as Promise<string>;
    const early = await frame();
    await until("the animation moving on", async () => (await frame()) !== early);
    await browser.saveScreenshot(path.join(PICTURES, "models-show.png"));
    expect(await exists('[data-testid="show"] [role="status"]')).toBe(false);
    await browser.keys(["Escape"]).catch(() => undefined);
  });
});
