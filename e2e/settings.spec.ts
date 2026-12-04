// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { test, expect, EMPTY_PINNED_RECENT } from "./support/mockInvoke";

// The mocks are serialised into the page, so each is self-contained.
const SETTINGS = {
  follow: { colours: true, accent: true, fonts: true, radius: true },
  theme_mode: "system",
  accent: "slate",
  density: "cozy",
  show_hidden: false,
  view_mode: "list",
  default_layout: "file_manager",
  new_tab_folder: null,
  new_tab_default: "folder",
  pdf_layout: "scroll",
  pdf_grid_across: 4,
  pdf_panels: {
    thumbnails: { side: "left", collapsed: false },
    tools: { side: "right", collapsed: false },
  },
  interface_size: 100,
  terminal: null,
};

test("the_version_beside_the_logo_is_centred_on_the_mark", async ({ page, mockTauri }) => {
  await mockTauri({
    open_pending_take: [],
    settings_get: SETTINGS,
    ...EMPTY_PINNED_RECENT,
    "plugin:kernkraft-tauri|user_dirs": { home: { k: "Utf8", v: "/home/t" }, dirs: [] },
    "plugin:kernkraft-tauri|theme_get": { css: ":root{}", tokens: {}, fallbacks: [], problems: [] },
  });
  // This page is the Settings window.
  await page.addInitScript(() => {
    const w = window as unknown as { __TAURI_INTERNALS__: { metadata: unknown } };
    w.__TAURI_INTERNALS__.metadata = {
      currentWindow: { label: "settings" },
      currentWebview: { label: "settings" },
    };
  });
  await page.goto("/");
  const logo = page.locator(".kern-settings-nav-foot .kern-logo");
  await expect(logo).toBeVisible();
  const m = await logo.evaluate((el) => {
    const mark = el.querySelector(".kern-logo-mark")!.getBoundingClientRect();
    const ver = el.querySelector(".kern-logo-version")!;
    const box = ver.getBoundingClientRect();
    return {
      markMid: mark.top + mark.height / 2,
      verMid: box.top + box.height / 2,
      verHeight: box.height,
      fontSize: parseFloat(getComputedStyle(ver).fontSize),
    };
  });
  // The box is the digits' cap height, well under the font size, so its middle is theirs.
  expect(m.verHeight).toBeLessThan(m.fontSize);
  expect(Math.abs(m.verMid - m.markMid)).toBeLessThanOrEqual(0.5);
});

test("about_s_what_s_new_shows_the_built_in_changelog_formatted", async ({ page, mockTauri }) => {
  await mockTauri({
    open_pending_take: [],
    settings_get: SETTINGS,
    ...EMPTY_PINNED_RECENT,
    "plugin:kernkraft-tauri|user_dirs": { home: { k: "Utf8", v: "/home/t" }, dirs: [] },
    "plugin:kernkraft-tauri|theme_get": { css: ":root{}", tokens: {}, fallbacks: [], problems: [] },
  });
  await page.addInitScript(() => {
    const w = window as unknown as { __TAURI_INTERNALS__: { metadata: unknown } };
    w.__TAURI_INTERNALS__.metadata = {
      currentWindow: { label: "settings" },
      currentWebview: { label: "settings" },
    };
  });
  await page.goto("/");
  await page.getByRole("button", { name: "About", exact: true }).click();
  await page.getByRole("button", { name: "What's new" }).click();
  const dialog = page.getByRole("dialog", { name: "What's new in Kern" });
  await expect(
    dialog.getByRole("heading", { name: "0.2.1.1 - 1 December 2026, 18:43 IST" })
  ).toBeVisible();
  const changes = dialog.locator(".kern-releases");
  await expect(changes).not.toContainText("**");
  await expect(changes).not.toContainText("](");
  await expect(changes.getByRole("heading", { name: "Results" })).toHaveCount(0);
  // The text scrolls inside the dialog, and Close stays in view.
  expect(await changes.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  await expect(dialog.getByRole("button", { name: "Close" })).toBeInViewport();
  if (process.env["KERN_SHOT"]) await page.screenshot({ path: process.env["KERN_SHOT"] });
});

test("files_default_apps_rows_and_the_single_types_dialog", async ({ page, mockTauri }) => {
  const kern = { id: "io.github.verycareful.kern.desktop", name: "Kern" };
  const other = { id: "org.example.pad.desktop", name: "Pad" };
  await mockTauri({
    open_pending_take: [],
    settings_get: SETTINGS,
    ...EMPTY_PINNED_RECENT,
    "plugin:kernkraft-tauri|user_dirs": { home: { k: "Utf8", v: "/home/t" }, dirs: [] },
    "plugin:kernkraft-tauri|theme_get": { css: ":root{}", tokens: {}, fallbacks: [], problems: [] },
    fm1_status: { owned: true, owner: null, reason: null },
    default_apps_overview: {
      folders: { current: kern, mixed: false, choices: [kern, other] },
      pdf: { current: null, mixed: false, choices: [kern] },
      text: { current: other, mixed: true, choices: [other, kern] },
      unreadable: [],
    },
    default_apps_types: {
      unreadable: [],
      apps: [kern, other],
      rows: [
        { mime: "application/pdf", current: null, handled: true, choices: [kern.id] },
        { mime: "text/html", current: other.id, handled: false, choices: [other.id, kern.id] },
        {
          mime: "text/x-a-rather-long-type-name-that-has-to-wrap",
          current: kern.id,
          handled: true,
          choices: [kern.id],
        },
      ],
    },
  });
  await page.addInitScript(() => {
    const w = window as unknown as { __TAURI_INTERNALS__: { metadata: unknown } };
    w.__TAURI_INTERNALS__.metadata = {
      currentWindow: { label: "settings" },
      currentWebview: { label: "settings" },
    };
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Files", exact: true }).click();
  const folders = page.getByRole("combobox", { name: "Folders" });
  await expect(folders).toBeEnabled();
  await page.getByRole("button", { name: "Single file types" }).scrollIntoViewIfNeeded();
  const shot = process.env["KERN_SHOT_DIR"];
  if (shot) await page.screenshot({ path: `${shot}/default-apps-rows.png` });
  await page.getByRole("button", { name: "Single file types" }).click();
  const dialog = page.getByRole("dialog", { name: "Single file types" });
  await expect(dialog.getByRole("combobox", { name: "text/html" })).toBeInViewport();
  await expect(dialog.getByRole("button", { name: "Close" })).toBeInViewport();
  if (shot) await page.screenshot({ path: `${shot}/single-types.png` });
});
