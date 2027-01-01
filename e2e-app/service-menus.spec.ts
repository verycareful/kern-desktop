// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
//
// The action of an installed KDE service menu, from the switch in Settings to the program that
// runs: offered in the folder's right-click menu under Actions, and given the selected file. A
// service menu that is not trusted is listed in Settings with the reason, and offers nothing.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect } from "@wdio/globals";
import {
  SHOWS_WITHIN_MS,
  focusWindow,
  freshAppPerTest,
  kern,
  only,
  rowSelector,
  waitForWindows,
} from "./support/app";
import { testDir } from "./support/world";

const EXECUTABLE = 0o755;
const PLAIN = 0o644;

const serviceMenu = (name: string, exec: string) =>
  [
    "[Desktop Entry]",
    "Type=Service",
    "MimeType=text/plain;",
    "Actions=go;",
    "X-KDE-Submenu=Test programs",
    "",
    "[Desktop Action go]",
    `Name=${name}`,
    `Exec=${exec}`,
    "",
  ].join("\n");

describe("service menus", function () {
  this.timeout(120_000);
  freshAppPerTest();

  it("an_action_turned_on_in_settings_runs_its_program_on_the_selected_file", async () => {
    const tools = testDir("service-tools");
    const out = path.join(tools, "out.txt");
    const script = path.join(tools, "record.sh");
    writeFileSync(
      script,
      `#!/bin/sh\nprintf '%s\\n' "$@" > '${out}.part'\nmv '${out}.part' '${out}'\n`,
      {
        mode: EXECUTABLE,
      }
    );
    const menus = path.join(process.env.XDG_DATA_HOME as string, "kio", "servicemenus");
    mkdirSync(menus, { recursive: true });
    writeFileSync(path.join(menus, "good.desktop"), serviceMenu("Record it", `${script} %F`), {
      mode: EXECUTABLE,
    });
    writeFileSync(path.join(menus, "saved.desktop"), serviceMenu("Never", `${script} %F`), {
      mode: PLAIN,
    });
    const dir = testDir("service-files");
    const file = path.join(dir, "it's $HOME.txt");
    writeFileSync(file, "x\n");
    kern([dir]);
    const listed = await waitForWindows(
      (w) => w.some((x) => x.kind === "main" && x.rows.length > 0),
      "the main window listing the folder"
    );
    const main = only(listed, "main").handle;

    // Settings > Files: the switch, and the menu that cannot be used.
    await browser.keys(["Control", ","]);
    await browser.waitUntil(
      async () => {
        for (const handle of await browser.getWindowHandles()) {
          await browser.switchToWindow(handle);
          if (await browser.$('[data-testid="settings-window"]').isExisting()) return true;
        }
        return false;
      },
      { timeout: SHOWS_WITHIN_MS, timeoutMsg: "the Settings window did not open" }
    );
    await browser.$("nav").$("button=Files").click();
    const toggle = await browser.$('button[aria-label="Actions of installed programs"]');
    await toggle.waitForExist({ timeout: SHOWS_WITHIN_MS });
    await toggle.click();
    const refused = await browser.$(".kern-settings-problems");
    await refused.waitForExist({ timeout: SHOWS_WITHIN_MS });
    expect(await refused.getProperty("textContent")).toMatch(/saved\.desktop.*not trusted/);
    await browser.keys(["Control", "s"]);
    const status = await browser.$('[data-testid="settings-status"]');
    await browser.waitUntil(
      async () => (await status.getText()).trim() !== "Changes not saved yet.",
      { timeout: SHOWS_WITHIN_MS, timeoutMsg: "the setting was not saved" }
    );

    // The folder: right-click, Actions, the entry under its heading.
    await focusWindow(main);
    const row = await browser.$(rowSelector(path.basename(file)));
    await row.waitForClickable({ timeout: SHOWS_WITHIN_MS });
    await row.click({ button: "right" });
    const actions = await browser.$('//button[@role="menuitem"][span[text()="Actions"]]');
    await actions.waitForClickable({ timeout: SHOWS_WITHIN_MS });
    await actions.click();
    const entry = await browser.$(
      '//ul[@role="group"][@aria-label="Test programs"]//button[span[text()="Record it"]]'
    );
    await entry.waitForClickable({ timeout: SHOWS_WITHIN_MS });
    expect(await browser.$('//button[span[text()="Never"]]').isExisting()).toBe(false);
    await entry.click();
    await browser.waitUntil(() => existsSync(out), {
      timeout: SHOWS_WITHIN_MS,
      timeoutMsg: "the program did not run",
    });
    expect(readFileSync(out, "utf8")).toBe(`${file}\n`);
  });
});
