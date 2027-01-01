// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { WireServiceAction } from "../ipc";
import { currentContext } from "../keys/actions";
import { serviceSection } from "./service-menu";

const action = (id: string, name: string, submenu: string | null = null): WireServiceAction => ({
  id,
  name,
  icon: null,
  submenu,
});

test("while_the_actions_are_looked_for_the_row_says_so", () => {
  expect(serviceSection({ state: "loading" }, vi.fn())).toEqual({
    title: "Actions",
    fold: true,
    actions: [],
    note: "Looking for actions…",
  });
});

test("no_actions_and_a_failure_are_said_in_the_submenu", () => {
  expect(serviceSection({ state: "ready", actions: [] }, vi.fn()).note).toBe(
    "No installed program has an action for this."
  );
  expect(serviceSection({ state: "failed", why: "Io: gone" }, vi.fn()).note).toBe(
    "The actions could not be listed: Io: gone"
  );
});

test("actions_of_one_submenu_title_share_a_heading_and_the_rest_come_first", () => {
  const section = serviceSection(
    {
      state: "ready",
      actions: [
        action("a.desktop/x", "X", "Compress"),
        action("b.desktop/y", "Y"),
        action("c.desktop/z", "Z", "Compress"),
        action("d.desktop/w", "W", "Wallpaper"),
      ],
    },
    vi.fn()
  );
  expect(section.note).toBeUndefined();
  expect(section.actions.map((a) => a.label)).toEqual(["Y"]);
  expect(section.parts?.map((p) => [p.title, p.actions.map((a) => a.label)])).toEqual([
    ["Compress", ["X", "Z"]],
    ["Wallpaper", ["W"]],
  ]);
});

test("choosing_an_entry_runs_its_own_action", () => {
  const run = vi.fn();
  const y = action("b.desktop/y", "Y");
  const section = serviceSection({ state: "ready", actions: [action("a.desktop/x", "X"), y] }, run);
  section.actions[1]!.run(currentContext());
  expect(run).toHaveBeenCalledExactlyOnceWith(y);
});
