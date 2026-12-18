// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { expect, test, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("./invoke", () => ({ invoke }));

import { openPaths } from "./app";
import { forgetLaunches, launchedWithin } from "./launches";

test("opening_files_marks_this_window_as_the_one_that_started_their_applications", async () => {
  invoke.mockResolvedValue([]);
  forgetLaunches();
  await openPaths([{ k: "Utf8", v: "/home/a/song.ogg" }], "inside", "default");
  expect(launchedWithin(1000)).toBe(true);
});
