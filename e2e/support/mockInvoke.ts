// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { test as base, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import type { WindowLayout } from "../../src/ipc/app";

/**
 * Command name to canned response. A value may be a literal or a function of
 * the invoke arguments; functions must be self-contained, since they are
 * serialised into the page.
 */
export type MockResponses = Record<string, unknown | ((args: Record<string, unknown>) => unknown)>;

/** Kern's own store commands with nothing pinned or recent, for the Pinned and Recent panel. */
export const EMPTY_PINNED_RECENT: MockResponses = {
  prune: {
    pins_removed: [],
    recents_removed: [],
    pins_skipped: false,
    recents_skipped: false,
    errors: [],
    corrupt: [],
    pins: { entries: [] },
    recents: { entries: [] },
  },
  pins_get: { entries: [] },
  store_errors_take: [],
};

/** The window layout of a user who never chose one, as layout_get answers. */
export const NO_LAYOUT: WindowLayout = {
  left_width: 280,
  left_open: true,
  right_width: 280,
  tree_root: null,
};

export type InvokeCall = { cmd: string; args: Record<string, unknown> };

/**
 * Install `window.__TAURI_INTERNALS__.invoke` before the app's scripts run, so
 * a plain Chromium page with no Rust backend can boot. Anything unmocked
 * resolves to null and logs a warning.
 */
export async function installTauriMocks(page: Page, handlers: MockResponses = {}): Promise<void> {
  // Every window reads its stored layout and binds once; a test that cares overrides them.
  const literals: Record<string, unknown> = {
    layout_get: NO_LAYOUT,
    binds_get: { binds: {} },
    place_get: null,
    place_put: null,
    // A record newer than any release: What's new stays shut.
    whats_new_get: { previous: "999.0.0.0" },
    whats_new_seen: null,
  };
  const fns: Record<string, string> = {};
  for (const [name, value] of Object.entries(handlers)) {
    if (typeof value === "function") fns[name] = `(${value.toString()})`;
    else literals[name] = value;
  }
  // The backend always answers with both panel orders and the menu shape; a test's partial settings
  // get the defaults.
  const settings = literals["settings_get"];
  if (settings !== null && typeof settings === "object") {
    literals["settings_get"] = {
      panel_order: ["places", "folder", "pinned"],
      editor_panel_order: ["places", "pinned"],
      folder_menu: "standard",
      service_menus: false,
      ...settings,
    };
  }

  await page.addInitScript(
    ({ literals, fns }) => {
      const compiled: Record<string, (args: Record<string, unknown>) => unknown> = {};
      for (const [name, source] of Object.entries(fns)) {
        compiled[name] = (0, eval)(source as string);
      }
      const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];
      (window as unknown as { __tauriCalls: typeof calls }).__tauriCalls = calls;

      // Event subscriptions: the API calls plugin:event|listen with the handler (transformCallback
      // below returns it unchanged) and, to unsubscribe, unregisterListener on this object. Nothing
      // is delivered by itself; a test or a mock command delivers one with window.__tauriEmit.
      let nextEventId = 1;
      const listeners: Array<{ event: string; id: number; handler: (e: unknown) => void }> = [];
      (
        window as unknown as { __TAURI_EVENT_PLUGIN_INTERNALS__: unknown }
      ).__TAURI_EVENT_PLUGIN_INTERNALS__ = {
        unregisterListener: (event: string, id: number) => {
          const at = listeners.findIndex((l) => l.event === event && l.id === id);
          if (at >= 0) listeners.splice(at, 1);
        },
      };
      (window as unknown as { __tauriEmit: unknown }).__tauriEmit = (
        event: string,
        payload: unknown
      ) => {
        for (const l of listeners.filter((x) => x.event === event)) {
          l.handler({ event, id: l.id, payload });
        }
      };

      const invoke = (cmd: string, args: Record<string, unknown> = {}) => {
        calls.push({ cmd, args });
        if (cmd === "plugin:event|listen") {
          const id = nextEventId++;
          listeners.push({
            event: args.event as string,
            id,
            handler: args.handler as (e: unknown) => void,
          });
          return Promise.resolve(id);
        }
        if (cmd === "plugin:event|unlisten") return Promise.resolve(null);
        const handler = compiled[cmd];
        if (handler) return Promise.resolve(handler(args));
        if (cmd in literals) return Promise.resolve(literals[cmd]);
        console.warn(`[mockInvoke] unmocked Tauri command: ${cmd}`);
        return Promise.resolve(null);
      };

      (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
        invoke,
        transformCallback: (callback: unknown) => callback,
        convertFileSrc: (path: string) => `asset://localhost/${encodeURIComponent(path)}`,
        metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
      };
    },
    { literals, fns }
  );
}

/** Delivers an event to the page's listeners, as the backend would. */
export async function emitTauriEvent(page: Page, event: string, payload: unknown): Promise<void> {
  await page.evaluate(
    ([e, p]) =>
      (window as unknown as { __tauriEmit: (e: string, p: unknown) => void }).__tauriEmit(
        e as string,
        p
      ),
    [event, payload] as const
  );
}

/** The IPC calls the page made during the test. */
export async function getInvokeCalls(page: Page): Promise<InvokeCall[]> {
  return page.evaluate(
    () => (window as unknown as { __tauriCalls?: InvokeCall[] }).__tauriCalls ?? []
  );
}

/** Playwright's `test` with the IPC mock installed for every test. */
export const test = base.extend<{
  _autoTauriMock: void;
  mockTauri: (handlers: MockResponses) => Promise<void>;
  invokeCalls: () => Promise<InvokeCall[]>;
}>({
  _autoTauriMock: [
    async ({ page }, use) => {
      await installTauriMocks(page);
      await use();
    },
    { auto: true },
  ],
  mockTauri: async ({ page }, use) => {
    await use((handlers) => installTauriMocks(page, handlers));
  },
  invokeCalls: async ({ page }, use) => {
    await use(() => getInvokeCalls(page));
  },
});

export { expect };
