// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { configDefaults, defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { changelogReleases } from "./vite.config";

const TESTS = "src/**/*.{test,spec}.{ts,tsx}";

// The files that hold a time budget. They run after every other test file has
// finished, so the time they measure is not shared with other workers.
const TIMED = ["src/files/sort.test.ts"];

// Separate from vite.config.ts so the Tauri build and the test runner do not
// share options. The one plugin both need makes a module the sources import.
export default defineConfig({
  plugins: [react(), changelogReleases()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test-setup.ts"],
    css: false,
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: [TESTS],
          exclude: [...configDefaults.exclude, ...TIMED],
          sequence: { groupOrder: 0 },
        },
      },
      {
        extends: true,
        test: { name: "timed", include: TIMED, sequence: { groupOrder: 1 } },
      },
    ],
  },
});
