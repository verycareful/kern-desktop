// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { CorruptReport, Queued, Settings } from "../ipc";
import { SETTINGS } from "./test-settings";

// The Settings window as the app mounts it (App in a window labelled "settings"), with the one
// place a command leaves the page (Tauri's invoke) answering as the backend would and recording
// every command sent. Word wrap stands in for a setting that applies only at start, so Restart
// Kern can be offered; every setting Kern has applies at once (restart-fields.ts).

const wire = vi.hoisted(() => ({
  sent: [] as { cmd: string; args: Record<string, unknown> }[],
  handlers: {} as Record<string, (payload: unknown) => void>,
  answer: (_cmd: string, _args: Record<string, unknown>): unknown => null,
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (cmd: string, args?: Record<string, unknown>) => {
    wire.sent.push({ cmd, args: args ?? {} });
    try {
      return Promise.resolve(wire.answer(cmd, args ?? {}));
    } catch (e) {
      return Promise.reject(e);
    }
  },
  convertFileSrc: (p: string) => p,
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: (name: string, h: (e: { payload: unknown }) => void) => {
    wire.handlers[name] = (payload: unknown) => h({ payload });
    return Promise.resolve(() => undefined);
  },
}));
vi.mock("./restart-fields", () => ({ NEEDS_RESTART: ["word_wrap"] }));

import App from "../App";
import { useOps } from "../ops/useOps";
import { useCloseGuard } from "../shell/useCloseGuard";
import { useUserDirs } from "../shell/user-dirs-store";
import { useStoreErrors } from "../store/store-errors";
import { useSettingsDraft } from "./settings-draft";
import { useSettingsNav } from "./settings-nav";

const KERNKRAFT = "plugin:kernkraft-tauri|";

let stored: Settings;
/** The binds the backend holds. */
let storedBinds: Record<string, string[]>;
let queued: Queued[];
/** The next settings_set fails with this, once. */
let failSet: unknown = null;
/** The next pins_clear or recents_clear fails with this, once. */
let failClear: unknown = null;
/** What service_actions answers. */
let serviceMenus: () => unknown;

function answer(cmd: string, args: Record<string, unknown>): unknown {
  const name = cmd.startsWith(KERNKRAFT) ? cmd.slice(KERNKRAFT.length) : cmd;
  switch (name) {
    case "open_pending_take":
      return queued.splice(0);
    case "settings_get":
      return stored;
    case "settings_set": {
      if (failSet) {
        const e = failSet;
        failSet = null;
        throw e;
      }
      const patch = args.patch as Partial<Settings>;
      stored = { ...stored, ...patch, follow: { ...stored.follow, ...patch.follow } };
      return stored;
    }
    case "theme_get":
      return { css: ":root{}", tokens: { scheme: "light" }, fallbacks: [], problems: [] };
    case "user_dirs":
      return { home: { k: "Utf8", v: "/home/a" }, dirs: [] };
    case "default_apps_overview": {
      const files = { id: "files.desktop", name: "Files" };
      const kern = { id: "io.github.verycareful.kern.desktop", name: "Kern" };
      const slot = { current: files, mixed: false, choices: [files, kern] };
      return { folders: slot, pdf: slot, text: slot, unreadable: [] };
    }
    case "default_apps_set_group":
      return { not_taken: [] };
    case "default_apps_replaced":
      return 0;
    case "default_apps_types":
      return { apps: [], rows: [], unreadable: [] };
    case "fm1_status":
      return { owned: true, owner: null, reason: null };
    case "pins_clear":
    case "recents_clear": {
      if (failClear) {
        const e = failClear;
        failClear = null;
        throw e;
      }
      return { entries: [] };
    }
    case "binds_get":
      return { binds: storedBinds };
    case "binds_set": {
      for (const [id, list] of Object.entries(args.patch as Record<string, string[] | null>)) {
        if (list === null) delete storedBinds[id];
        else storedBinds[id] = list;
      }
      return { binds: storedBinds };
    }
    case "binds_clear":
      storedBinds = {};
      return { binds: storedBinds };
    case "store_errors_take":
      return [];
    case "service_actions":
      return serviceMenus();
    default:
      // theme_set_prefs, open_url, confirm_close, restart_request, restart_abandon.
      return null;
  }
}

const sent = (cmd: string) => wire.sent.filter((s) => s.cmd === cmd);

beforeEach(() => {
  (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "settings" } },
  };
  stored = { ...SETTINGS, follow: { ...SETTINGS.follow } };
  storedBinds = {};
  queued = [];
  failSet = null;
  failClear = null;
  serviceMenus = () => ({ actions: [], problems: [] });
  wire.sent = [];
  wire.handlers = {};
  wire.answer = answer;
  useSettingsDraft.getState().reset();
  useSettingsNav.setState({ section: null });
  useStoreErrors.setState({ reports: [], error: null });
  useCloseGuard.getState().reset();
  useUserDirs.getState().reset();
  useOps.setState({ notice: null, earlier: [] });
});
afterEach(async () => {
  cleanup();
  await Promise.resolve();
  delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
});

async function mount() {
  const view = render(<App />);
  await screen.findByRole("heading", { name: "Appearance", level: 1 });
  return view;
}

const nav = (name: string) =>
  fireEvent.click(within(screen.getByRole("navigation")).getByRole("button", { name }));
const save = () => act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
const pressed = (group: string, name: string) =>
  within(screen.getByRole("group", { name: group })).getByRole("button", { name });

function grantedToSettings(): Set<string> {
  const file = resolve(process.cwd(), "src-tauri/capabilities/settings.json");
  const json = JSON.parse(readFileSync(file, "utf8")) as {
    windows: string[];
    permissions: string[];
  };
  expect(json.windows).toEqual(["settings"]);
  return new Set(json.permissions);
}

function permissionOf(cmd: string): string | null {
  const dashed = (name: string) => name.replace(/_/g, "-");
  if (cmd.startsWith(KERNKRAFT))
    return `kernkraft-tauri:allow-${dashed(cmd.slice(KERNKRAFT.length))}`;
  // Events are the core's, granted by core:default.
  if (cmd.startsWith("plugin:")) return null;
  return `allow-${dashed(cmd)}`;
}

test("every_command_the_settings_window_sends_is_granted_to_it", async () => {
  await mount();
  // Appearance, saved: the settings and the theme.
  fireEvent.click(pressed("Theme", "Dark"));
  await save();
  // Files: a default application is set at once, and the single types are listed.
  nav("Files");
  const folders = await screen.findByRole("combobox", { name: "Folders" });
  await waitFor(() => expect(folders).toBeEnabled());
  fireEvent.change(folders, { target: { value: "io.github.verycareful.kern.desktop" } });
  await waitFor(() => expect(sent("default_apps_set_group")).toHaveLength(1));
  const text = screen.getByRole("combobox", { name: "Text and code files" });
  await waitFor(() => expect(text).toBeEnabled());
  fireEvent.change(text, { target: { value: "io.github.verycareful.kern.desktop" } });
  await waitFor(() => expect(sent("default_apps_set_group")).toHaveLength(2));
  fireEvent.click(screen.getByRole("button", { name: "Single file types" }));
  const types = await screen.findByRole("dialog", { name: "Single file types" });
  fireEvent.click(within(types).getByRole("button", { name: "Close" }));
  // The service menus are read when their switch is turned on.
  fireEvent.click(screen.getByRole("switch", { name: "Actions of installed programs" }));
  await waitFor(() => expect(sent(`${KERNKRAFT}service_actions`)).toHaveLength(1));
  fireEvent.click(screen.getByRole("switch", { name: "Actions of installed programs" }));
  // The pins and the recents are cleared at once, after the question.
  for (const [button, cmd] of [
    ["Clear pins", "pins_clear"],
    ["Clear recents", "recents_clear"],
  ] as const) {
    fireEvent.click(screen.getByRole("button", { name: button }));
    const asked = await screen.findByRole("alertdialog");
    fireEvent.click(within(asked).getByRole("button", { name: button }));
    await waitFor(() => expect(sent(cmd)).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  }
  // Keys and mouse: a bind is added and the binds are reset, both at once.
  nav("Keys and mouse");
  fireEvent.click(await screen.findByRole("button", { name: "Add a bind to Close tab" }));
  fireEvent.keyDown(window, { key: "q", ctrlKey: true });
  await waitFor(() => expect(sent("binds_set")).toHaveLength(1));
  fireEvent.click(screen.getByRole("button", { name: "Reset all binds" }));
  fireEvent.click(
    within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Reset all binds" })
  );
  await waitFor(() => expect(sent("binds_clear")).toHaveLength(1));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  // Library: a folder typed with ~ asks for Home.
  nav("Library");
  fireEvent.change(screen.getByLabelText("Add a folder"), { target: { value: "~/Projects" } });
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  await screen.findByText("/home/a/Projects");
  // About: a link opens in the browser.
  nav("About");
  fireEvent.click(screen.getByRole("button", { name: "Source code" }));
  fireEvent.click(screen.getByRole("button", { name: "Kern for Android" }));
  // Editor: a change that needs a restart, saved, then Restart Kern.
  nav("Editor");
  fireEvent.click(screen.getByRole("switch", { name: "Wrap long lines" }));
  await save();
  fireEvent.click(await screen.findByRole("button", { name: "Restart Kern" }));
  // Closed with nothing to lose, and a restart that a window called off.
  await act(async () => wire.handlers["kern://close-requested"]?.({ restart: true }));
  await waitFor(() => expect(sent("confirm_close")).toHaveLength(1));
  await act(async () => {
    useSettingsDraft.getState().edit({ show_hidden: true });
    wire.handlers["kern://close-requested"]?.({ restart: true });
  });
  fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(sent("restart_abandon")).toHaveLength(1));

  const seen = new Set(wire.sent.map((s) => s.cmd));
  for (const must of [
    "settings_get",
    "settings_set",
    `${KERNKRAFT}theme_set_prefs`,
    `${KERNKRAFT}user_dirs`,
    `${KERNKRAFT}open_url`,
    "default_apps_overview",
    "default_apps_set_group",
    "default_apps_replaced",
    "default_apps_types",
    "pins_clear",
    "recents_clear",
    "binds_get",
    "binds_set",
    "binds_clear",
    "restart_request",
    "restart_abandon",
    "confirm_close",
    "open_pending_take",
  ]) {
    expect(seen, must).toContain(must);
  }
  const granted = grantedToSettings();
  const refused = [...seen].filter((c) => {
    const perm = permissionOf(c);
    return perm !== null && !granted.has(perm);
  });
  expect(refused).toEqual([]);
});

test("a_change_shows_at_once_and_is_stored_only_by_save_with_just_what_changed", async () => {
  await mount();
  fireEvent.click(pressed("Theme", "Dark"));
  fireEvent.click(pressed("Interface size", "125 %"));
  expect(pressed("Theme", "Dark")).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByTestId("settings-status")).toHaveTextContent("Changes not saved yet.");
  expect(sent("settings_set")).toHaveLength(0);
  await save();
  expect(sent("settings_set").map((s) => s.args.patch)).toEqual([
    { theme_mode: "dark", interface_size: 125 },
  ]);
  // The theme is handed the stored choice, with Kern's one row density.
  expect(sent(`${KERNKRAFT}theme_set_prefs`).map((s) => s.args)).toEqual([
    { follow: SETTINGS.follow, user: { mode: "dark", accent: "slate", density: "cozy" } },
  ]);
  expect(screen.getByTestId("settings-status")).toHaveTextContent(IDLE);
  expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
});

test("the_main_window_layout_offers_the_file_manager_and_greys_the_editor", async () => {
  await mount();
  nav("Files");
  expect(pressed("Main window layout", "File manager")).toHaveAttribute("aria-pressed", "true");
  const editor = pressed("Main window layout", "Editor");
  expect(editor).toBeDisabled();
  fireEvent.click(editor);
  expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  expect(screen.getByText(/not available for the main window yet/)).toBeInTheDocument();
});

test("a_save_without_a_theme_field_leaves_the_theme_alone", async () => {
  await mount();
  nav("Files");
  fireEvent.click(screen.getByRole("switch", { name: "Show hidden items" }));
  await save();
  expect(sent("settings_set").map((s) => s.args.patch)).toEqual([{ show_hidden: true }]);
  expect(sent(`${KERNKRAFT}theme_set_prefs`)).toHaveLength(0);
});

test("revert_drops_the_changes_and_a_change_undone_by_hand_is_no_change", async () => {
  await mount();
  fireEvent.click(pressed("Theme", "Dark"));
  fireEvent.click(pressed("Theme", "System"));
  expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  fireEvent.click(pressed("Theme", "Light"));
  fireEvent.click(screen.getByRole("button", { name: "Revert" }));
  expect(pressed("Theme", "System")).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
});

test("a_change_made_elsewhere_shows_in_what_was_not_changed_here", async () => {
  await mount();
  fireEvent.click(pressed("Theme", "Dark"));
  act(() =>
    wire.handlers["kern://settings-changed"]?.({
      ...stored,
      interface_size: 80,
      theme_mode: "light",
    })
  );
  // The interface size follows the store; the theme keeps the change made here.
  expect(pressed("Interface size", "80 %")).toHaveAttribute("aria-pressed", "true");
  expect(pressed("Theme", "Dark")).toHaveAttribute("aria-pressed", "true");
  await save();
  expect(sent("settings_set").map((s) => s.args.patch)).toEqual([{ theme_mode: "dark" }]);
});

test("a_save_that_fails_keeps_the_changes_and_says_why", async () => {
  await mount();
  failSet = { kind: "Io", message: "disk full", path: null, details: null };
  fireEvent.click(pressed("Theme", "Dark"));
  await save();
  expect(screen.getByTestId("settings-problem")).toHaveTextContent(
    /The settings were not saved: .*disk full/
  );
  expect(pressed("Theme", "Dark")).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  await save();
  expect(screen.queryByTestId("settings-problem")).not.toBeInTheDocument();
});

const ctrlS = (target: Element | Document = document.body) =>
  act(async () => {
    fireEvent.keyDown(target, { key: "s", ctrlKey: true });
  });

test("ctrl_s_saves", async () => {
  await mount();
  fireEvent.click(pressed("Theme", "Dark"));
  await ctrlS(screen.getByTestId("settings-window"));
  expect(sent("settings_set")).toHaveLength(1);
});

test("ctrl_s_saves_with_the_focus_on_the_page_in_a_field_and_on_a_button", async () => {
  await mount();
  // A window that has just opened has no focused element: the key goes to the page.
  expect(document.activeElement).toBe(document.body);
  fireEvent.click(pressed("Theme", "Dark"));
  await ctrlS(document.body);
  expect(sent("settings_set").map((s) => s.args.patch)).toEqual([{ theme_mode: "dark" }]);
  expect(screen.getByRole("status")).not.toHaveTextContent("Changes not saved yet");

  fireEvent.click(pressed("Theme", "Light"));
  const search = screen.getByRole("searchbox");
  search.focus();
  await ctrlS(search);
  expect(sent("settings_set")).toHaveLength(2);

  fireEvent.click(pressed("Theme", "Dark"));
  const button = pressed("Theme", "Dark");
  button.focus();
  await ctrlS(button);
  expect(sent("settings_set")).toHaveLength(3);
});

test("ctrl_s_does_what_the_save_button_does_and_nothing_when_that_is_off", async () => {
  await mount();
  // Nothing changed: Save is off, and so is the key.
  expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  await ctrlS();
  expect(sent("settings_set")).toHaveLength(0);
  // Other chords with an S are not it.
  fireEvent.click(pressed("Theme", "Dark"));
  await act(async () => {
    fireEvent.keyDown(document.body, { key: "s", ctrlKey: true, shiftKey: true });
    fireEvent.keyDown(document.body, { key: "s", ctrlKey: true, altKey: true });
    fireEvent.keyDown(document.body, { key: "s" });
  });
  expect(sent("settings_set")).toHaveLength(0);
});

test("ctrl_s_is_a_bind_and_not_a_save_while_a_bind_is_being_captured", async () => {
  await mount();
  fireEvent.click(pressed("Theme", "Dark"));
  nav("Keys and mouse");
  fireEvent.click(screen.getAllByRole("button", { name: /^Add a bind to / })[0]!);
  await ctrlS(document.body);
  expect(sent("settings_set")).toHaveLength(0);
});

test("the_key_stops_saving_when_the_window_is_gone", async () => {
  const view = await mount();
  fireEvent.click(pressed("Theme", "Dark"));
  view.unmount();
  await ctrlS(document.body);
  expect(sent("settings_set")).toHaveLength(0);
});

const IDLE = "Changes apply when you press Save, except where marked.";
const AT_ONCE = "Happens at once, not at Save.";

test("the_bar_says_the_same_in_every_category_and_in_a_search", async () => {
  await mount();
  const bar = () => screen.getByTestId("settings-status");
  expect(bar().textContent).toBe(IDLE);
  for (const category of ["Files", "Keys and mouse", "About"]) {
    nav(category);
    expect(bar().textContent).toBe(IDLE);
  }
  fireEvent.change(screen.getByRole("searchbox", { name: "Search settings" }), {
    target: { value: "shortcut" },
  });
  await screen.findByRole("region", { name: "Binds" });
  expect(bar().textContent).toBe(IDLE);
  // The binds and Reset all binds, both found.
  expect(screen.getAllByText(AT_ONCE)).toHaveLength(2);
});

test("the_panel_order_note_does_not_claim_to_apply_before_save", async () => {
  await mount();
  nav("Files");
  expect(
    screen.getByText("The three columns of the file manager, left to right.")
  ).toBeInTheDocument();
});

test("closing_with_changes_not_saved_asks_and_cancel_keeps_the_window", async () => {
  await mount();
  fireEvent.click(pressed("Theme", "Dark"));
  await act(async () => wire.handlers["kern://close-requested"]?.(null));
  const prompt = await screen.findByTestId("settings-close-prompt");
  fireEvent.click(within(prompt).getByRole("button", { name: "Cancel" }));
  await waitFor(() => expect(screen.queryByTestId("settings-close-prompt")).toBeNull());
  expect(sent("confirm_close")).toHaveLength(0);
  expect(pressed("Theme", "Dark")).toHaveAttribute("aria-pressed", "true");
  // A plain close calls no restart off.
  expect(sent("restart_abandon")).toHaveLength(0);
});

test("closing_without_saving_drops_the_changes_and_closes", async () => {
  await mount();
  fireEvent.click(pressed("Theme", "Dark"));
  await act(async () => wire.handlers["kern://close-requested"]?.(null));
  fireEvent.click(await screen.findByRole("button", { name: "Close without saving" }));
  await waitFor(() => expect(sent("confirm_close")).toHaveLength(1));
  expect(sent("settings_set")).toHaveLength(0);
});

test("save_in_the_close_question_saves_then_closes_and_a_failed_save_keeps_the_window", async () => {
  await mount();
  fireEvent.click(pressed("Theme", "Dark"));
  failSet = { kind: "Io", message: "disk full", path: null, details: null };
  await act(async () => wire.handlers["kern://close-requested"]?.(null));
  await act(async () =>
    fireEvent.click(
      within(await screen.findByTestId("settings-close-prompt")).getByRole("button", {
        name: "Save",
      })
    )
  );
  expect(sent("confirm_close")).toHaveLength(0);
  expect(screen.getByTestId("settings-problem")).toHaveTextContent("disk full");
  await act(async () => wire.handlers["kern://close-requested"]?.(null));
  await act(async () =>
    fireEvent.click(
      within(await screen.findByTestId("settings-close-prompt")).getByRole("button", {
        name: "Save",
      })
    )
  );
  await waitFor(() => expect(sent("confirm_close")).toHaveLength(1));
  expect(stored.theme_mode).toBe("dark");
});

test("restart_is_offered_only_once_a_change_that_needs_it_is_saved", async () => {
  await mount();
  nav("Files");
  fireEvent.click(screen.getByRole("switch", { name: "Show hidden items" }));
  await save();
  expect(screen.queryByRole("button", { name: "Restart Kern" })).not.toBeInTheDocument();
  nav("Editor");
  fireEvent.click(screen.getByRole("switch", { name: "Wrap long lines" }));
  expect(screen.queryByRole("button", { name: "Restart Kern" })).not.toBeInTheDocument();
  await save();
  expect(screen.getByTestId("settings-status")).toHaveTextContent(
    "Saved. Kern applies some of it when it starts again."
  );
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Restart Kern" })));
  expect(sent("restart_request")).toHaveLength(1);
});

test("a_restart_that_cannot_be_asked_says_why", async () => {
  await mount();
  nav("Editor");
  fireEvent.click(screen.getByRole("switch", { name: "Wrap long lines" }));
  await save();
  wire.answer = (cmd, args) => {
    if (cmd === "restart_request") {
      throw {
        kind: "Window",
        message: "it could not ask main to close",
        path: null,
        details: null,
      };
    }
    return answer(cmd, args);
  };
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Restart Kern" })));
  expect(await screen.findByText(/it could not ask main to close/)).toBeInTheDocument();
});

test("search_shows_every_row_it_finds_under_its_category", async () => {
  await mount();
  const search = screen.getByRole("searchbox", { name: "Search settings" });
  fireEvent.change(search, { target: { value: "accent" } });
  // Two rows of Appearance, nothing else.
  expect(screen.getByRole("heading", { name: "Appearance", level: 2 })).toBeInTheDocument();
  expect(screen.getByRole("group", { name: "Accent colour" })).toBeInTheDocument();
  expect(
    screen.getByRole("switch", { name: "Follow the system: accent colour" })
  ).toBeInTheDocument();
  expect(screen.queryByRole("group", { name: "Theme" })).not.toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Files" })).not.toBeInTheDocument();

  fireEvent.change(search, { target: { value: "HIDDEN dot" } });
  expect(screen.getByRole("heading", { name: "Files", level: 2 })).toBeInTheDocument();
  expect(screen.getByRole("switch", { name: "Show hidden items" })).toBeInTheDocument();

  fireEvent.change(search, { target: { value: "nothing like it" } });
  expect(screen.getByText("No setting matches “nothing like it”.")).toBeInTheDocument();

  // A category picked clears the search.
  nav("About");
  expect(search).toHaveValue("");
  expect(screen.getByRole("heading", { name: "About", level: 1 })).toBeInTheDocument();
  expect(screen.getByText("Nothing leaves this computer")).toBeInTheDocument();
});

test("the_window_opens_at_the_category_it_was_asked_for", async () => {
  queued = [{ event: "kern://open", payload: { kind: "settings_section", section: "about" } }];
  render(<App />);
  const about = await screen.findByRole("heading", { name: "About", level: 1 });
  await waitFor(() => expect(about).toHaveFocus());
  expect(screen.getByTestId("about-version")).toBeInTheDocument();
  expect(useSettingsNav.getState().section).toBeNull();
  // Asked again while open, for a category it does not have: it says so and stays.
  act(() => wire.handlers["kern://open"]?.({ kind: "settings_section", section: "plugins" }));
  expect(
    await screen.findByText(/category “plugins”, which this version does not have/)
  ).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "About", level: 1 })).toBeInTheDocument();
});

test("the_logo_in_the_sidebar_shows_about", async () => {
  await mount();
  fireEvent.click(screen.getByRole("button", { name: "About Kern" }));
  expect(await screen.findByRole("heading", { name: "About", level: 1 })).toBeInTheDocument();
});

test("a_followed_accent_disables_the_swatches_until_the_switch_is_off", async () => {
  await mount();
  expect(
    within(screen.getByRole("group", { name: "Accent colour" })).getByRole("button", {
      name: "Indigo",
    })
  ).toBeDisabled();
  fireEvent.click(screen.getByRole("switch", { name: "Follow the system: accent colour" }));
  const indigo = within(screen.getByRole("group", { name: "Accent colour" })).getByRole("button", {
    name: "Indigo",
  });
  expect(indigo).toBeEnabled();
  fireEvent.click(indigo);
  await save();
  expect(sent("settings_set").map((s) => s.args.patch)).toEqual([
    { follow: { accent: false }, accent: "indigo" },
  ]);
});

test("a_library_folder_already_listed_is_refused_and_one_removed_is_saved_away", async () => {
  stored = { ...stored, scan_roots: [{ k: "Utf8", v: "/home/a/Projects" }] };
  await mount();
  nav("Library");
  fireEvent.change(screen.getByLabelText("Add a folder"), { target: { value: "~/Projects" } });
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("is already in the list");
  fireEvent.click(screen.getByRole("button", { name: /^Remove / }));
  await save();
  expect(sent("settings_set").map((s) => s.args.patch)).toEqual([{ scan_roots: [] }]);
});

test("the_editor_text_size_steps_by_a_quarter_and_stops_at_the_ends", async () => {
  stored = { ...stored, editor_zoom: 4.75 };
  await mount();
  nav("Editor");
  fireEvent.click(screen.getByRole("button", { name: "Larger text" }));
  expect(screen.getByLabelText("Text size")).toHaveTextContent("500%");
  expect(screen.getByRole("button", { name: "Larger text" })).toBeDisabled();
});

test("the_pdf_section_saves_the_layout_and_steps_the_grid_columns_inside_1_to_12", async () => {
  stored = { ...stored, pdf_grid_across: 11 };
  await mount();
  nav("PDF");
  expect(pressed("Page layout", "Continuous scroll")).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(pressed("Page layout", "Grid"));
  fireEvent.click(screen.getByRole("button", { name: "More columns" }));
  expect(screen.getByLabelText("Grid columns")).toHaveTextContent("12");
  expect(screen.getByRole("button", { name: "More columns" })).toBeDisabled();
  await save();
  expect(sent("settings_set").map((s) => s.args.patch)).toEqual([
    { pdf_layout: "grid", pdf_grid_across: 12 },
  ]);
  expect(stored.pdf_layout).toBe("grid");
});

test("the_pdf_grid_columns_stop_at_one", async () => {
  stored = { ...stored, pdf_grid_across: 2 };
  await mount();
  nav("PDF");
  fireEvent.click(screen.getByRole("button", { name: "Fewer columns" }));
  expect(screen.getByLabelText("Grid columns")).toHaveTextContent("1");
  expect(screen.getByRole("button", { name: "Fewer columns" })).toBeDisabled();
});

test("the_pdf_section_saves_the_side_of_each_panel_and_keeps_its_folded_state", async () => {
  stored = {
    ...stored,
    pdf_panels: {
      thumbnails: { side: "left", collapsed: true },
      tools: { side: "right", collapsed: false },
    },
  };
  await mount();
  nav("PDF");
  expect(pressed("Thumbnails panel", "Left")).toHaveAttribute("aria-pressed", "true");
  expect(pressed("Tools panel", "Right")).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(pressed("Thumbnails panel", "Bottom"));
  fireEvent.click(pressed("Tools panel", "Left"));
  await save();
  expect(sent("settings_set").map((s) => s.args.patch)).toEqual([
    {
      pdf_panels: {
        thumbnails: { side: "bottom", collapsed: true },
        tools: { side: "left", collapsed: false },
      },
    },
  ]);
});

test("the_tools_picker_offers_the_top_and_the_thumbnails_picker_does_not", async () => {
  await mount();
  nav("PDF");
  const names = (group: string) =>
    within(screen.getByRole("group", { name: group }))
      .getAllByRole("button")
      .map((b) => b.textContent);
  expect(names("Thumbnails panel")).toEqual(["Left", "Right", "Bottom"]);
  expect(names("Tools panel")).toEqual(["Top", "Left", "Right", "Bottom"]);
  fireEvent.click(pressed("Tools panel", "Top"));
  await save();
  expect(sent("settings_set").map((s) => s.args.patch)).toEqual([
    {
      pdf_panels: {
        thumbnails: { side: "left", collapsed: false },
        tools: { side: "top", collapsed: false },
      },
    },
  ]);
});

test("searching_for_sidebar_finds_both_panel_rows", async () => {
  await mount();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "sidebar" } });
  expect(await screen.findByRole("group", { name: "Thumbnails panel" })).toBeInTheDocument();
  expect(screen.getByRole("group", { name: "Tools panel" })).toBeInTheDocument();
});

test("searching_for_grid_finds_the_pdf_rows", async () => {
  await mount();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "grid" } });
  expect(await screen.findByRole("group", { name: "Page layout" })).toBeInTheDocument();
  expect(screen.getByLabelText("Grid columns")).toBeInTheDocument();
});

test("about_shows_the_licence_in_a_dialog_and_each_link_opens_its_address", async () => {
  await mount();
  nav("About");
  const source = screen.getByRole("button", { name: "Source code" });
  expect(source).toHaveAccessibleDescription("github.com/verycareful/kern-desktop");
  fireEvent.click(screen.getByRole("button", { name: "kernkraft" }));
  fireEvent.click(source);
  fireEvent.click(screen.getByRole("button", { name: "Kern for Android" }));
  await waitFor(() => expect(sent(`${KERNKRAFT}open_url`)).toHaveLength(3));
  expect(sent(`${KERNKRAFT}open_url`).map((s) => s.args.url)).toEqual([
    "https://github.com/verycareful/kernkraft",
    "https://github.com/verycareful/kern-desktop",
    "https://github.com/verycareful/kern-android",
  ]);
  expect(screen.queryByTestId("licence-dialog")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Licence" }));
  const dialog = await screen.findByTestId("licence-dialog");
  expect(within(dialog).getByTestId("licence-text")).toHaveTextContent(
    "GNU AFFERO GENERAL PUBLIC LICENSE"
  );
  fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  expect(screen.queryByTestId("licence-dialog")).not.toBeInTheDocument();
});

test("about_s_what_s_new_row_shows_every_release", async () => {
  await mount();
  nav("About");
  fireEvent.click(screen.getByRole("button", { name: "What's new" }));
  const dialog = await screen.findByRole("dialog", { name: "What's new in Kern" });
  expect(within(dialog).getByRole("heading", { name: /^0\.1\.0\.0 / })).toBeInTheDocument();
  expect(within(dialog).getByRole("heading", { name: /^0\.2\.1\.2 / })).toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

test("the_error_log_switch_is_on_by_default_says_where_the_file_is_and_is_saved_at_save", async () => {
  await mount();
  nav("About");
  const toggle = screen.getByRole("switch", { name: "Write an error log" });
  expect(toggle).toHaveAttribute("aria-checked", "true");
  expect(screen.getByText(/kern\.log in \$XDG_STATE_HOME\/kern/)).toBeInTheDocument();
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute("aria-checked", "false");
  await save();
  expect(sent("settings_set").map((s) => s.args.patch)).toEqual([{ error_log: false }]);
  expect(stored.error_log).toBe(false);
});

const CLICK_GROUPS = [
  { name: "Left panel opens with", key: "single_click_left", single: true },
  { name: "Right panel opens with", key: "single_click_right", single: false },
  { name: "File manager opens with", key: "single_click_centre", single: false },
  { name: "Editor window opens with", key: "single_click_editor", single: false },
] as const;

test("the_left_panel_opens_on_a_single_click_by_default_and_the_other_areas_on_a_double_click", async () => {
  await mount();
  nav("Files");
  for (const g of CLICK_GROUPS) {
    const group = within(screen.getByRole("group", { name: g.name }));
    expect(group.getByRole("button", { name: "Single click" })).toHaveAttribute(
      "aria-pressed",
      String(g.single)
    );
    expect(group.getByRole("button", { name: "Double click" })).toHaveAttribute(
      "aria-pressed",
      String(!g.single)
    );
  }
});

test("each_click_choice_is_saved_at_save_on_its_own_key", async () => {
  await mount();
  nav("Files");
  const pick = (group: string, label: string) =>
    fireEvent.click(
      within(screen.getByRole("group", { name: group })).getByRole("button", { name: label })
    );
  pick("Left panel opens with", "Double click");
  pick("Right panel opens with", "Single click");
  pick("File manager opens with", "Single click");
  pick("Editor window opens with", "Single click");
  await save();
  expect(sent("settings_set").map((s) => s.args.patch)).toEqual([
    {
      single_click_left: false,
      single_click_right: true,
      single_click_centre: true,
      single_click_editor: true,
    },
  ]);
  expect(stored.single_click_left).toBe(false);
  expect(stored.single_click_right).toBe(true);
  expect(stored.single_click_centre).toBe(true);
  expect(stored.single_click_editor).toBe(true);
});

test("a_click_choice_changed_in_one_area_leaves_the_other_three_as_they_were", async () => {
  await mount();
  nav("Files");
  fireEvent.click(
    within(screen.getByRole("group", { name: "Editor window opens with" })).getByRole("button", {
      name: "Single click",
    })
  );
  await save();
  expect(sent("settings_set").map((s) => s.args.patch)).toEqual([{ single_click_editor: true }]);
});

test("the_click_choices_are_found_by_searching_for_double_click", async () => {
  await mount();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "double click" } });
  for (const g of CLICK_GROUPS) {
    expect(screen.getByRole("group", { name: g.name })).toBeInTheDocument();
  }
});

test("a_search_for_the_editor_window_finds_only_its_click_choice", async () => {
  await mount();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "editor window" } });
  expect(screen.getByRole("group", { name: "Editor window opens with" })).toBeInTheDocument();
  expect(screen.queryByRole("group", { name: "Right panel opens with" })).toBeNull();
});

test("the_error_log_switch_is_found_by_searching_for_a_crash_log", async () => {
  await mount();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "crash" } });
  expect(screen.getByRole("switch", { name: "Write an error log" })).toBeInTheDocument();
});

test("a_link_that_cannot_be_opened_says_why", async () => {
  await mount();
  nav("About");
  wire.answer = (cmd, args) => {
    if (cmd === `${KERNKRAFT}open_url`) {
      throw { kind: "NoApp", message: "no browser", path: null, details: null };
    }
    return answer(cmd, args);
  };
  fireEvent.click(screen.getByRole("button", { name: "Source code" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /github.com\/verycareful\/kern-desktop could not be opened: .*no browser/
  );
});

test("the_new_tab_folder_is_home_or_a_folder_typed_as_a_path", async () => {
  await mount();
  nav("Files");
  expect(pressed("New tab folder", "Home")).toHaveAttribute("aria-pressed", "true");
  // Another folder changes nothing until a path is taken.
  fireEvent.click(pressed("New tab folder", "Another folder"));
  const field = screen.getByLabelText("Folder for new tabs");
  fireEvent.change(field, { target: { value: "projects" } });
  fireEvent.blur(field);
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  fireEvent.change(field, { target: { value: "~/Projects" } });
  fireEvent.keyDown(field, { key: "Enter" });
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  await save();
  expect(sent("settings_set").map((s) => s.args.patch)).toEqual([
    { new_tab_folder: { k: "Utf8", v: "/home/a/Projects" } },
  ]);
  // Home again stores none.
  fireEvent.click(pressed("New tab folder", "Home"));
  expect(screen.queryByLabelText("Folder for new tabs")).toBeNull();
  await save();
  expect(sent("settings_set")[1]!.args.patch).toEqual({ new_tab_folder: null });
});

test("a_stored_new_tab_folder_shows_as_another_folder_with_its_path", async () => {
  stored = { ...stored, new_tab_folder: { k: "Utf8", v: "/srv/work" } };
  await mount();
  nav("Files");
  expect(pressed("New tab folder", "Another folder")).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByLabelText("Folder for new tabs")).toHaveValue("/srv/work");
});

test("ctrl_t_opens_the_new_tab_folder_or_the_current_folder", async () => {
  await mount();
  nav("Files");
  expect(pressed("Ctrl+T opens", "New tab folder")).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(pressed("Ctrl+T opens", "Current folder"));
  await save();
  expect(sent("settings_set").map((s) => s.args.patch)).toEqual([{ new_tab_default: "current" }]);
});

test("after_closing_a_tab_goes_to_the_tab_used_last_or_the_one_beside_it", async () => {
  await mount();
  nav("Files");
  const label = "After closing a tab";
  expect(pressed(label, "Go to the tab used last")).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(pressed(label, "Go to the tab beside it"));
  await save();
  expect(sent("settings_set").map((s) => s.args.patch)).toEqual([{ tab_after_close: "neighbour" }]);
});

test("a_search_for_ctrl_w_finds_the_after_closing_a_tab_row", async () => {
  await mount();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "ctrl+w" } });
  expect(screen.getByText("After closing a tab")).toBeInTheDocument();
});

test("the_time_of_day_in_dates_follows_the_system_or_is_set_to_12_or_24_hours", async () => {
  await mount();
  nav("Files");
  expect(pressed("Time of day in dates", "System default")).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(pressed("Time of day in dates", "24-hour"));
  await save();
  expect(sent("settings_set").map((s) => s.args.patch)).toEqual([{ time_format: "24" }]);
});

test("the_right_click_menu_is_standard_collapsed_or_expanded", async () => {
  await mount();
  nav("Files");
  const label = "Right-click menu of the file manager";
  expect(pressed(label, "Standard")).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(pressed(label, "Collapsed"));
  await save();
  expect(sent("settings_set").map((s) => s.args.patch)).toEqual([{ folder_menu: "collapsed" }]);
});

test("a_search_for_submenu_finds_the_right_click_menu_row", async () => {
  await mount();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "submenu" } });
  expect(screen.getByText("Right-click menu of the file manager")).toBeInTheDocument();
});

test("clear_pins_and_clear_recents_buttons_share_one_sizing_class", async () => {
  await mount();
  nav("Files");
  // jsdom does no layout, so this checks the shared class that the stylesheet sizes, not the pixels.
  for (const name of ["Clear pins", "Clear recents"]) {
    expect(screen.getByRole("button", { name })).toHaveClass("kern-settings-clear");
  }
});

test("clear_pins_asks_first_and_cancel_clears_nothing", async () => {
  await mount();
  nav("Files");
  fireEvent.click(screen.getByRole("button", { name: "Clear pins" }));
  const asked = await screen.findByRole("alertdialog", { name: "Clear all pins?" });
  // The safe answer has the focus.
  await waitFor(() => expect(within(asked).getByRole("button", { name: "Cancel" })).toHaveFocus());
  fireEvent.click(within(asked).getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  // Escape is no too.
  fireEvent.click(screen.getByRole("button", { name: "Clear pins" }));
  await screen.findByRole("alertdialog");
  fireEvent.keyDown(screen.getByRole("button", { name: "Cancel" }), { key: "Escape" });
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(sent("pins_clear")).toHaveLength(0);
  expect(screen.queryByText("The pins are cleared.")).toBeNull();
});

test("clear_pins_and_clear_recents_each_clear_their_own_list_and_say_so", async () => {
  await mount();
  nav("Files");
  fireEvent.click(screen.getByRole("button", { name: "Clear pins" }));
  fireEvent.click(
    within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Clear pins" })
  );
  expect(await screen.findByText("The pins are cleared.")).toBeInTheDocument();
  expect(sent("pins_clear")).toHaveLength(1);
  expect(sent("recents_clear")).toHaveLength(0);
  // Settings are not touched by it: nothing is waiting to be saved.
  expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

  fireEvent.click(screen.getByRole("button", { name: "Clear recents" }));
  const asked = await screen.findByRole("alertdialog", { name: "Clear all recents?" });
  fireEvent.click(within(asked).getByRole("button", { name: "Clear recents" }));
  expect(await screen.findByText("The recents are cleared.")).toBeInTheDocument();
  expect(sent("recents_clear")).toHaveLength(1);
  expect(sent("pins_clear")).toHaveLength(1);
});

test("a_clear_that_fails_says_why_and_asking_again_wipes_the_old_answer", async () => {
  await mount();
  nav("Files");
  failClear = { kind: "Io", message: "disk full", path: null, details: null };
  fireEvent.click(screen.getByRole("button", { name: "Clear recents" }));
  fireEvent.click(
    within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Clear recents" })
  );
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("The recents could not be cleared");
  expect(alert).toHaveTextContent("disk full");
  expect(screen.queryByRole("alertdialog")).toBeNull();
  // The next question starts clean, and a yes this time works.
  fireEvent.click(screen.getByRole("button", { name: "Clear recents" }));
  await screen.findByRole("alertdialog");
  expect(screen.queryByText(/could not be cleared/)).toBeNull();
  fireEvent.click(
    within(screen.getByRole("alertdialog")).getByRole("button", { name: "Clear recents" })
  );
  expect(await screen.findByText("The recents are cleared.")).toBeInTheDocument();
});

test("the_clear_rows_are_found_by_searching_for_unpin_and_history", async () => {
  await mount();
  const search = screen.getByRole("searchbox");
  fireEvent.change(search, { target: { value: "unpin" } });
  expect(await screen.findByRole("button", { name: "Clear pins" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Clear recents" })).toBeNull();
  fireEvent.change(search, { target: { value: "history" } });
  expect(await screen.findByRole("button", { name: "Clear recents" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Clear pins" })).toBeNull();
});

test("the_keys_category_is_found_by_search_and_an_unreadable_binds_file_is_reported_in_it", async () => {
  await mount();
  fireEvent.change(screen.getByRole("searchbox", { name: "Search settings" }), {
    target: { value: "middle click" },
  });
  expect(await screen.findByRole("heading", { name: "Keys and mouse" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Appearance" })).toBeNull();
  const report: CorruptReport = {
    file: "binds.json",
    moved_to: { k: "Utf8", v: "/c/kern/binds.json.corrupt-1" },
    field: null,
    reason: "not an object",
  };
  act(() => useStoreErrors.setState({ reports: [report] }));
  expect(await screen.findByText(/binds\.json could not be read/)).toBeInTheDocument();
});

test("the_panel_orders_start_as_the_layout_has_always_been", async () => {
  await mount();
  nav("Files");
  const order = (name: string) =>
    [...screen.getByRole("group", { name }).querySelectorAll("[data-panel]")].map((c) =>
      c.getAttribute("data-panel")
    );
  expect(order("File manager panel order")).toEqual(["places", "folder", "pinned"]);
  expect(order("Editor window panel order")).toEqual(["places", "pinned"]);
});

test("a_moved_panel_is_saved_at_save_as_the_whole_order_on_its_own_key", async () => {
  await mount();
  nav("Files");
  const group = within(screen.getByRole("group", { name: "File manager panel order" }));
  fireEvent.click(group.getByRole("button", { name: "Move Pinned and Recent left" }));
  await save();
  expect(sent("settings_set").map((s) => s.args.patch)).toEqual([
    { panel_order: ["places", "pinned", "folder"] },
  ]);
  expect(stored.panel_order).toEqual(["places", "pinned", "folder"]);
});

test("the_editor_panels_swap_sides_and_the_other_order_is_left_alone", async () => {
  await mount();
  nav("Files");
  const group = within(screen.getByRole("group", { name: "Editor window panel order" }));
  fireEvent.click(group.getByRole("button", { name: "Move Places and folders right" }));
  await save();
  expect(sent("settings_set").map((s) => s.args.patch)).toEqual([
    { editor_panel_order: ["pinned", "places"] },
  ]);
});

test("a_moved_panel_can_be_reverted_before_save", async () => {
  await mount();
  nav("Files");
  fireEvent.click(screen.getByRole("button", { name: "Move Files right" }));
  fireEvent.click(screen.getByRole("button", { name: "Move Files left" }));
  await save();
  expect(sent("settings_set")).toEqual([]);
});

test("the_panel_orders_are_found_by_searching_for_panels", async () => {
  await mount();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "panel order" } });
  expect(screen.getByRole("group", { name: "File manager panel order" })).toBeInTheDocument();
  expect(screen.getByRole("group", { name: "Editor window panel order" })).toBeInTheDocument();
  expect(screen.queryByRole("group", { name: "Left panel opens with" })).toBeNull();
});

test("show_syntax_errors_is_an_editor_switch_that_saves_show_errors", async () => {
  await mount();
  nav("Editor");
  const toggle = screen.getByRole("switch", { name: "Show syntax errors" });
  expect(toggle).toHaveAttribute("aria-checked", "true");
  fireEvent.click(toggle);
  await save();
  expect(sent("settings_set").map((s) => s.args.patch)).toEqual([{ show_errors: false }]);
});

test("actions_of_installed_programs_are_off_and_no_service_menu_is_read_until_they_are_on", async () => {
  serviceMenus = () => ({
    actions: [],
    problems: [
      { kind: "UntrustedServiceMenu", message: "/s/renver.desktop: not trusted", path: null },
    ],
  });
  await mount();
  nav("Files");
  const toggle = screen.getByRole("switch", { name: "Actions of installed programs" });
  expect(toggle).toHaveAttribute("aria-checked", "false");
  expect(sent(`${KERNKRAFT}service_actions`)).toEqual([]);
  fireEvent.click(toggle);
  expect(await screen.findByText("1 service menu entry cannot be used")).toBeInTheDocument();
  expect(screen.getByText(/renver\.desktop: not trusted/)).toBeInTheDocument();
  expect(sent(`${KERNKRAFT}service_actions`).map((s) => s.args)).toEqual([{ paths: [] }]);
  await save();
  expect(sent("settings_set").map((s) => s.args.patch)).toEqual([{ service_menus: true }]);
  // Off again, the list goes with it.
  fireEvent.click(toggle);
  await waitFor(() => expect(screen.queryByText(/cannot be used/)).toBeNull());
});

test("service_menus_that_cannot_be_read_are_said_under_the_switch", async () => {
  serviceMenus = () => {
    throw { kind: "Io", message: "no home directory", path: null, details: null };
  };
  stored = { ...stored, service_menus: true };
  await mount();
  nav("Files");
  expect(
    await screen.findByText("The service menus could not be read: Io: no home directory")
  ).toBeInTheDocument();
});

test("a_search_for_dolphin_finds_the_service_menus_row", async () => {
  await mount();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "dolphin" } });
  expect(screen.getByRole("switch", { name: "Actions of installed programs" })).toBeInTheDocument();
});
