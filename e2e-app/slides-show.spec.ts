// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
//
// The slide show in the real app: F5 opens its window, the engine draws the slide in it, keys move
// through the deck to the black end screen and out, and nothing is fetched from outside the app.
// The window is granted its commands by capabilities/show.json, so a missing grant shows here.

import { writeFileSync } from "node:fs";
import path from "node:path";
import { expect } from "@wdio/globals";
import { focusWindow, freshAppPerTest, kern, only, waitForWindows } from "./support/app";
import { CLIP_SECONDS, deck } from "./support/pptx";
import { testDir } from "./support/world";

/** The debug build indexes the system's fonts before the first deck of a window, which is slow. */
const SHOWS_WITHIN_MS = 80_000;

/** The colour the show's pictures paint a quarter across and three quarters down. */
const SAMPLE = `
  const stage = document.querySelector('[data-testid="show-stage"]');
  if (!stage) return null;
  const box = stage.getBoundingClientRect();
  const x = box.left + 0.25 * box.width;
  const y = box.top + 0.75 * box.height;
  let found = null;
  for (const canvas of stage.querySelectorAll("canvas")) {
    const c = canvas.getBoundingClientRect();
    if (x < c.left || x > c.right || y < c.top || y > c.bottom) continue;
    const px = Math.floor(((x - c.left) / c.width) * canvas.width);
    const py = Math.floor(((y - c.top) / c.height) * canvas.height);
    const [r, g, b, a] = canvas.getContext("2d").getImageData(px, py, 1, 1).data;
    if (a === 255) found = [r, g, b].join(",");
  }
  return found;
`;

const said = () => browser.execute("return document.body.innerText") as Promise<string>;

/** The handle of the window showing the deck, once there is one. */
async function showWindow(): Promise<string> {
  let found = "";
  await browser.waitUntil(
    async () => {
      for (const handle of await browser.getWindowHandles()) {
        await browser.switchToWindow(handle);
        if (await browser.$('[data-testid="show"]').isExisting()) found = handle;
      }
      return found !== "";
    },
    { timeout: SHOWS_WITHIN_MS, timeoutMsg: "no show window" }
  );
  await browser.switchToWindow(found);
  return found;
}

describe("slide show", function () {
  this.timeout(300_000);
  freshAppPerTest();

  it("f5_shows_the_deck_and_the_last_click_ends_on_black_then_leaves", async () => {
    const file = path.join(testDir("slides-show"), "talk.pptx");
    writeFileSync(file, deck(["First", "Second"]));
    expect(kern([file]).status).toBe(0);
    const ws = await waitForWindows((w) => w.some((x) => x.kind === "doc"), "a document window");
    const doc = only(ws, "doc").handle;
    await focusWindow(doc);
    await browser
      .$('[data-testid="slide-stage"] canvas')
      .waitForExist({ timeout: SHOWS_WITHIN_MS });

    await browser.execute(`
      const key = { key: "F5", code: "F5", bubbles: true, cancelable: true };
      setTimeout(() => window.dispatchEvent(new KeyboardEvent("keydown", key)), 0);
    `);
    await showWindow();
    await browser.waitUntil(async () => (await browser.execute(SAMPLE)) === "255,0,0", {
      timeout: SHOWS_WITHIN_MS,
      timeoutMsg: "the slide was not drawn in the show",
    });
    // The words are in the page for a screen reader, read by the show window's own commands.
    await browser.waitUntil(
      async () =>
        String(
          await browser.execute(
            "return document.querySelector('[data-testid=\"show\"]')?.textContent ?? ''"
          )
        ).includes("Slide 1 of 2First"),
      { timeout: SHOWS_WITHIN_MS, timeoutMsg: "the show's words are not in the page" }
    );

    expect(await browser.$('[data-testid="show"] [role="status"]').isExisting()).toBe(false);
    const fetched = (await browser.execute(
      "return performance.getEntriesByType('resource').map((e) => e.name)"
    )) as string[];
    expect(
      fetched.filter((u) => !/^(tauri:|ipc:|asset:|data:|blob:|http:\/\/ipc\.localhost)/.test(u))
    ).toEqual([]);

    await browser.keys(["PageDown"]);
    await browser.keys(["PageDown"]);
    const end = await browser.$('[data-testid="show-end"]');
    await end.waitForExist({ timeout: SHOWS_WITHIN_MS }).catch(async () => {
      throw new Error(`no end screen; the show said: ${await said()}`);
    });
    const open = (await browser.getWindowHandles()).length;
    // The window goes with this key, so the driver may find no window to finish the key in.
    await browser.keys(["PageDown"]).catch(() => undefined);
    await browser.switchToWindow(doc);
    await browser.waitUntil(async () => (await browser.getWindowHandles()).length === open - 1, {
      timeout: SHOWS_WITHIN_MS,
      timeoutMsg: "the show window did not close",
    });
  });

  it("presenter_view_moves_the_show_and_hears_where_it_stands", async () => {
    const file = path.join(testDir("slides-presenter"), "talk.pptx");
    writeFileSync(file, deck(["First", "Second"]));
    expect(kern([file]).status).toBe(0);
    const ws = await waitForWindows((w) => w.some((x) => x.kind === "doc"), "a document window");
    await focusWindow(only(ws, "doc").handle);
    await browser
      .$('[data-testid="slide-stage"] canvas')
      .waitForExist({ timeout: SHOWS_WITHIN_MS });
    await browser.execute(`
      const key = { key: "F5", code: "F5", altKey: true, bubbles: true, cancelable: true };
      setTimeout(() => window.dispatchEvent(new KeyboardEvent("keydown", key)), 0);
    `);
    await browser.waitUntil(
      async () => {
        for (const handle of await browser.getWindowHandles()) {
          await browser.switchToWindow(handle);
          if (await browser.$('[data-testid="presenter-current"]').isExisting()) return true;
        }
        return false;
      },
      { timeout: SHOWS_WITHIN_MS, timeoutMsg: "no presenter view heard from the show" }
    );
    await (await browser.$("button=Next")).click();
    await browser.waitUntil(
      async () =>
        ((await browser.execute("return document.body.innerText")) as string).includes(
          "Slide 2 of 2"
        ),
      { timeout: SHOWS_WITHIN_MS, timeoutMsg: "the show did not move" }
    );
    await (await browser.$("button=End show")).click().catch(() => undefined);
  });

  it("a_clip_in_the_deck_is_read_and_decoded_by_the_system", async () => {
    const file = path.join(testDir("slides-clip"), "talk.pptx");
    writeFileSync(file, deck(["First"], true));
    expect(kern([file]).status).toBe(0);
    const ws = await waitForWindows((w) => w.some((x) => x.kind === "doc"), "a document window");
    await focusWindow(only(ws, "doc").handle);
    await browser.$('[data-testid="slide-stage"]').waitForExist({ timeout: SHOWS_WITHIN_MS });
    await browser.execute(`
      const key = { key: "F5", code: "F5", bubbles: true, cancelable: true };
      setTimeout(() => window.dispatchEvent(new KeyboardEvent("keydown", key)), 0);
    `);
    await showWindow();
    await browser.$('[data-testid="show-media"]').waitForExist({ timeout: SHOWS_WITHIN_MS });
    const read = () =>
      browser.execute(`
        const clip = document.querySelector('[data-testid="show-media"]');
        return [clip.readyState > 0, Math.round(clip.duration), clip.error?.code ?? 0];
      `);
    let seen: unknown = null;
    await browser
      .waitUntil(
        async () => {
          seen = await read();
          return JSON.stringify(seen) === JSON.stringify([true, CLIP_SECONDS, 0]);
        },
        { timeout: SHOWS_WITHIN_MS }
      )
      .catch(async () => {
        throw new Error(`the clip was not read: ${JSON.stringify(seen)}; ${await said()}`);
      });
    await browser.keys(["Escape"]).catch(() => undefined);
  });

  it("a_transition_chosen_in_the_panel_is_written_and_plays_in_the_show", async () => {
    const file = path.join(testDir("slides-transition"), "talk.pptx");
    writeFileSync(file, deck(["First", "Second"]));
    expect(kern([file]).status).toBe(0);
    const ws = await waitForWindows((w) => w.some((x) => x.kind === "doc"), "a document window");
    const doc = only(ws, "doc").handle;
    await focusWindow(doc);
    await browser.$('[data-testid="slide-stage"]').waitForExist({ timeout: SHOWS_WITHIN_MS });
    const press = (key: string, mods: string) =>
      browser.execute(`
        const key = { key: "${key}", ${mods} bubbles: true, cancelable: true };
        setTimeout(() => window.dispatchEvent(new KeyboardEvent("keydown", key)), 0);
      `);

    await (await browser.$('[data-testid="slide-strip"] button[aria-label="Slide 2"]')).click();
    await press("a", 'code: "KeyA", ctrlKey: true, altKey: true,');
    const effect = await browser.$('select[aria-label="Transition effect"]');
    await effect.waitForExist({ timeout: SHOWS_WITHIN_MS });
    await effect.selectByAttribute("value", "push");
    await browser.waitUntil(async () => (await effect.getValue()) === "push", {
      timeout: SHOWS_WITHIN_MS,
      timeoutMsg: "the transition was not written",
    });

    await press("F5", 'code: "F5",');
    await showWindow();
    await browser.$('[data-testid="show-stage"]').waitForExist({ timeout: SHOWS_WITHIN_MS });
    await browser.keys(["PageDown"]);
    const change = await browser.$('[data-testid="show-change"]');
    await change.waitForExist({ timeout: SHOWS_WITHIN_MS, timeoutMsg: "no transition played" });
    await change.waitForExist({ reverse: true, timeout: SHOWS_WITHIN_MS });
    expect(await browser.$('[data-testid="show"] [role="status"]').isExisting()).toBe(false);
    await browser.keys(["Escape"]).catch(() => undefined);
  });

  it("captions_added_to_a_clip_are_read_by_the_show", async () => {
    const dir = testDir("slides-captions");
    const file = path.join(dir, "talk.pptx");
    const track = path.join(dir, "talk.vtt");
    writeFileSync(file, deck(["First"], true));
    writeFileSync(track, "WEBVTT\n\n00:00.000 --> 00:02.000\nA chime rings.\n");

    // The captions are added and saved from the main window, which holds no tab of the deck.
    const ws = await waitForWindows((w) => w.some((x) => x.kind === "main"), "the main window");
    await focusWindow(only(ws, "main").handle);
    const added = await browser.execute(`
      const call = window.__TAURI_INTERNALS__.invoke;
      const cmd = (name) => "plugin:kernkraft-tauri|" + name;
      const utf8 = (v) => ({ k: "Utf8", v });
      return (async () => {
        const { handle } = await call(cmd("slides_open"), { path: utf8(${JSON.stringify(file)}) });
        const clip = { handle, slide: 256, shape: 9, path: utf8(${JSON.stringify(track)}) };
        await call(cmd("slides_add_caption"), clip);
        const save = { handle, path: null, copy: false, replace: false, accepted: [] };
        await call(cmd("slides_save"), save);
        await call(cmd("slides_close"), { handle });
        return "saved";
      })().catch((e) => JSON.stringify(e));
    `);
    expect(added).toBe("saved");

    expect(kern([file]).status).toBe(0);
    const open = await waitForWindows((w) => w.some((x) => x.kind === "doc"), "a document window");
    await focusWindow(only(open, "doc").handle);
    await browser.$('[data-testid="slide-stage"]').waitForExist({ timeout: SHOWS_WITHIN_MS });
    await browser.execute(`
      const key = { key: "F5", code: "F5", bubbles: true, cancelable: true };
      setTimeout(() => window.dispatchEvent(new KeyboardEvent("keydown", key)), 0);
    `);
    await showWindow();
    let seen: unknown = null;
    await browser
      .waitUntil(
        async () => {
          seen = await browser.execute(`
            const read = document.querySelector('[data-testid="show-media"] track')?.track;
            return read ? Array.from(read.cues ?? [], (c) => c.text) : null;
          `);
          return JSON.stringify(seen) === JSON.stringify(["A chime rings."]);
        },
        { timeout: SHOWS_WITHIN_MS }
      )
      .catch(async () => {
        throw new Error(`the captions were not read: ${JSON.stringify(seen)}; ${await said()}`);
      });
    await browser.keys(["Escape"]).catch(() => undefined);
  });
});
