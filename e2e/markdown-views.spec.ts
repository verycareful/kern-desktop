// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { test, expect, EMPTY_PINNED_RECENT } from "./support/mockInvoke";

// The three views of a Markdown file: Ctrl+Alt+1 shows the text alone, Ctrl+Alt+2 the preview
// alone and Ctrl+Alt+3 both, and the View menu marks the one chosen. The preview page itself is
// not served here (no backend), so only which side shows is checked. The mocks are serialised
// into the page, so each is self-contained.
const FILE = { k: "Utf8", v: "/home/tester/notes.md" };

const mocks = {
  open_pending_take: [{ event: "kern://open", payload: { kind: "doc_tab", path: FILE } }],
  settings_get: {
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
    word_wrap: false,
    show_errors: true,
    editor_zoom: 1,
    interface_size: 90,
  },
  "plugin:kernkraft-tauri|theme_get": { css: ":root{}", tokens: {}, fallbacks: [], problems: [] },
  "plugin:kernkraft-tauri|text_open": {
    path: FILE,
    text: "# Notes\n\nSome *text*.\n",
    ending: "lf",
    bom: false,
    read_only: null,
    stamp: "s1:13:0:1:1:0",
  },
  "plugin:kernkraft-tauri|markdown_render": {
    body: "<h1>Notes</h1>",
    has_math: false,
    has_code: false,
    has_mermaid: false,
    problems: [],
  },
  "plugin:kernkraft-tauri|watch_dir": null,
  "plugin:kernkraft-tauri|unwatch_dir": null,
  "plugin:kernkraft-tauri|undo_state": { undo: null, redo: null },
  "plugin:kernkraft-tauri|text_check": "same",
  "plugin:kernkraft-tauri|user_dirs": { home: { k: "Utf8", v: "/home/tester" }, dirs: [] },
  "plugin:kernkraft-tauri|volumes_list": { mounted: [], unmounted: [], problems: [] },
  "plugin:kernkraft-tauri|volumes_problems_take": [],
  doc_opened: null,
  doc_closed: null,
  recent_touch: { entries: [] },
  ...EMPTY_PINNED_RECENT,
};

test("the_three_views_switch_by_key", async ({ page, mockTauri }) => {
  await mockTauri(mocks);
  await page.goto("/");

  const text = page.locator(".cm-content");
  const preview = page.getByTestId("markdown-preview");
  await expect(text).toContainText("Some *text*.");
  // Both sides to start with.
  await expect(preview).toBeVisible();

  await text.click();
  await page.keyboard.press("Control+Alt+2");
  await expect(preview).toBeVisible();
  await expect(text).toBeHidden();

  // Preview alone takes the focus into the preview's frame. In the app the page there passes
  // Kern's keys on (MarkdownPreview's tests), but here the kern-preview scheme is not served, so
  // the frame holds no page; the key is pressed from the main page instead.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Control+Alt+1");
  await expect(text).toBeVisible();
  await expect(preview).toBeHidden();

  await page.keyboard.press("Control+Alt+3");
  await expect(text).toBeVisible();
  await expect(preview).toBeVisible();
});

test("next_error_in_preview_shows_the_text_at_the_error", async ({ page, mockTauri }) => {
  const line = 150;
  const text = Array.from({ length: 200 }, (_, i) =>
    i + 1 === line ? "![x](x.png)" : `line ${i + 1}`
  ).join("\n");
  const problem = { lines: [line, line], kind: "image_missing", message: "x.png was not found" };
  await mockTauri({
    ...mocks,
    // Left in Preview, so the text has not been on screen when the key is pressed.
    place_get: { markdown_view: "preview", text: { top: 40, line: 40, column: 0 } },
    "plugin:kernkraft-tauri|text_open": { ...mocks["plugin:kernkraft-tauri|text_open"], text },
    "plugin:kernkraft-tauri|markdown_render": {
      ...mocks["plugin:kernkraft-tauri|markdown_render"],
      problems: [problem],
    },
  });
  await page.goto("/");
  await expect(page.getByTestId("status-errors")).toHaveText("1 error");
  await expect(page.locator(".cm-content")).toBeHidden();

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("F8");
  await expect(page.getByTestId("markdown-preview")).toBeVisible();
  await expect(page.getByTestId("status-position")).toHaveText(new RegExp(`^Ln ${line},`));
  await expect(page.locator(".cm-line", { hasText: "![x](x.png)" })).toBeInViewport();
  // It stays there: the place the text was left at does not win.
  await page.waitForTimeout(300);
  await expect(page.locator(".cm-line", { hasText: "![x](x.png)" })).toBeInViewport();
});
