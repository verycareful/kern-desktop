// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { test, expect, EMPTY_PINNED_RECENT } from "./support/mockInvoke";

// Syntax errors in the editor: the marks, the count in the status bar, the error list and the
// keys, and the setting that hides them. The mocks are serialised into the page, so each is
// self-contained.
const FILE = { k: "Utf8", v: "/home/tester/main.rs" };
// Two missing semicolons: the stand-in for kernkraft's check below marks the `let` after each, on
// lines 3 and 5.
const BROKEN = "fn main() {\n    let a = 1\n    let b = 2;\n    let c = 3\n    let d = 4;\n}\n";
const VALID = "fn main() {\n    let a = 1;\n}\n";

const opened = (text: string) => ({
  path: FILE,
  text,
  ending: "lf",
  bom: false,
  read_only: null,
  stamp: "s1:13:0:1:1:0",
});

const common = (text: string, showErrors: boolean) => ({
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
    show_errors: showErrors,
    editor_zoom: 1,
    interface_size: 90,
  },
  "plugin:kernkraft-tauri|theme_get": { css: ":root{}", tokens: {}, fallbacks: [], problems: [] },
  "plugin:kernkraft-tauri|text_open": opened(text),
  "plugin:kernkraft-tauri|watch_dir": null,
  "plugin:kernkraft-tauri|unwatch_dir": null,
  "plugin:kernkraft-tauri|undo_state": { undo: null, redo: null },
  "plugin:kernkraft-tauri|text_check": "same",
  "plugin:kernkraft-tauri|user_dirs": { home: { k: "Utf8", v: "/home/tester" }, dirs: [] },
  "plugin:kernkraft-tauri|volumes_list": { mounted: [], unmounted: [], problems: [] },
  "plugin:kernkraft-tauri|volumes_problems_take": [],
  "plugin:kernkraft-tauri|code_language": { id: "rust", name: "Rust", syntax_format: null },
  // The open text is kept on the window, as each mock is a function of its own there.
  "plugin:kernkraft-tauri|code_open": (args: Record<string, unknown>) => {
    (window as unknown as { codeText: string }).codeText = String(args.text);
    return { handle: 1, revision: 0 };
  },
  "plugin:kernkraft-tauri|code_edit": (args: Record<string, unknown>) => {
    const page = window as unknown as { codeText: string };
    const changes = args.changes as { from: number; to: number; text: string }[];
    for (const c of [...changes].reverse()) {
      page.codeText = page.codeText.slice(0, c.from) + c.text + page.codeText.slice(c.to);
    }
    return Number(args.revision) + 1;
  },
  "plugin:kernkraft-tauri|code_highlight": { spans: [], complete: true },
  // An unexpected `let` after a line that lacks its semicolon, as kernkraft reports one.
  "plugin:kernkraft-tauri|code_check": () => {
    const errors: { from: number; to: number; kind: string; symbol: string }[] = [];
    let at = 0;
    let open = false;
    for (const line of (window as unknown as { codeText: string }).codeText.split("\n")) {
      const lead = line.length - line.trimStart().length;
      if (open && line.trimStart().startsWith("let")) {
        errors.push({ from: at + lead, to: at + lead + 3, kind: "unexpected", symbol: "let" });
      }
      open = line.trimStart().startsWith("let") && !line.trimEnd().endsWith(";");
      at += line.length + 1;
    }
    return { errors, complete: true };
  },
  doc_opened: null,
  doc_closed: null,
  recent_touch: { entries: [] },
  ...EMPTY_PINNED_RECENT,
});

test("errors_are_marked_counted_listed_and_reached_by_key", async ({ page, mockTauri }) => {
  await mockTauri(common(BROKEN, true));
  await page.goto("/");

  const editor = page.locator(".cm-content");
  await expect(editor).toContainText("let d = 4;");
  await expect(page.locator(".cm-lintRange-error")).toHaveCount(2);
  await expect(page.getByTestId("status-errors")).toHaveText("2 errors");

  await editor.click();
  await page.keyboard.press("Control+Home");
  await page.keyboard.press("F8");
  await expect(page.getByTestId("status-position")).toHaveText(/^Ln 3,/);
  await page.keyboard.press("F8");
  await expect(page.getByTestId("status-position")).toHaveText(/^Ln 5,/);
  // From the last error, F8 wraps to the first.
  await page.keyboard.press("F8");
  await expect(page.getByTestId("status-position")).toHaveText(/^Ln 3,/);
  await page.keyboard.press("Shift+F8");
  await expect(page.getByTestId("status-position")).toHaveText(/^Ln 5,/);

  await page.keyboard.press("Control+Shift+M");
  const panel = page.getByRole("region", { name: "Errors in main.rs" });
  await expect(panel).toBeVisible();
  const entries = panel.getByRole("button", { name: /^Ln / });
  await expect(entries).toHaveText(["Ln 3, Col 5Unexpected let", "Ln 5, Col 5Unexpected let"]);
  await entries.first().focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("status-position")).toHaveText("Ln 3, Col 5");
  await page.keyboard.press("Control+Shift+M");
  await expect(panel).toHaveCount(0);

  // Fixing both errors takes the marks and the count away.
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Control+a");
  await page.keyboard.type("fn main() {}\n");
  await expect(page.locator(".cm-lintRange-error")).toHaveCount(0);
  await expect(page.getByTestId("status-errors")).toHaveCount(0);
});

test("a_valid_file_has_no_marks_and_no_count", async ({ page, mockTauri }) => {
  await mockTauri(common(VALID, true));
  await page.goto("/");
  await expect(page.locator(".cm-content")).toContainText("let a = 1;");
  await page.locator(".cm-content").click();
  await page.keyboard.press("F8");
  await expect(page.getByTestId("status-notice")).toContainText("No errors in this file");
  await expect(page.locator(".cm-lintRange-error")).toHaveCount(0);
  await expect(page.getByTestId("status-errors")).toHaveCount(0);
});

test("with_the_setting_off_no_errors_are_marked_or_counted", async ({ page, mockTauri }) => {
  await mockTauri(common(BROKEN, false));
  await page.goto("/");
  await expect(page.locator(".cm-content")).toContainText("let d = 4;");
  // Past the time the text must rest before errors are looked for.
  await page.waitForTimeout(1500);
  await expect(page.locator(".cm-lintRange-error")).toHaveCount(0);
  await expect(page.locator(".cm-lint-marker-error")).toHaveCount(0);
  await expect(page.getByTestId("status-errors")).toHaveCount(0);
});
