// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { DefaultAppsOverview, DefaultAppsTypes } from "../ipc";
import { DefaultApps } from "./DefaultApps";

const KERN = { id: "io.github.verycareful.kern.desktop", name: "Kern" };
const PAD = { id: "pad.desktop", name: "Pad" };
const NAUTILUS = { id: "files.desktop", name: "Files" };

const backend = vi.hoisted(() => ({
  sent: [] as unknown[][],
  replaced: 0,
  notTaken: [] as string[],
  fmService: null as unknown,
  fails: false,
  overview: null as unknown,
  types: null as unknown,
}));

vi.mock("../ipc", async (orig) => ({
  ...(await orig<typeof import("../ipc")>()),
  defaultAppsOverview: () => Promise.resolve(backend.overview),
  defaultAppsTypes: () => Promise.resolve(backend.types),
  defaultAppsReplaced: () => Promise.resolve(backend.replaced),
  defaultAppsSetGroup: (group: string, id: string) => {
    backend.sent.push(["group", group, id]);
    if (backend.fails) return Promise.reject({ kind: "Apps", message: "xdg-mime failed" });
    return Promise.resolve({ not_taken: backend.notTaken, fm_service: backend.fmService });
  },
  defaultAppsSetType: (mime: string, id: string) => {
    backend.sent.push(["type", mime, id]);
    return Promise.resolve({ not_taken: backend.notTaken });
  },
  fm1Status: () => Promise.resolve({ owned: true, owner: null, reason: null }),
}));

beforeEach(() => {
  backend.sent = [];
  backend.replaced = 0;
  backend.notTaken = [];
  backend.fmService = null;
  backend.fails = false;
  backend.overview = {
    folders: { current: NAUTILUS, mixed: false, choices: [NAUTILUS, KERN] },
    pdf: { current: null, mixed: false, choices: [KERN] },
    slides: { current: null, mixed: false, choices: [KERN] },
    books: { current: null, mixed: false, choices: [KERN] },
    text: { current: PAD, mixed: true, choices: [PAD, KERN] },
    unreadable: [],
  } satisfies DefaultAppsOverview;
  backend.types = {
    apps: [KERN, PAD],
    rows: [
      { mime: "text/html", current: PAD.id, handled: false, choices: [PAD.id, KERN.id] },
      { mime: "text/rust", current: null, handled: true, choices: [KERN.id] },
    ],
    unreadable: [],
  } satisfies DefaultAppsTypes;
});

const select = async (name: string) => {
  const found = await screen.findByRole("combobox", { name });
  await waitFor(() => expect(found).toBeEnabled());
  return found as HTMLSelectElement;
};

test("each_group_shows_what_opens_it_and_mixed_when_its_types_differ", async () => {
  render(<DefaultApps />);
  expect((await select("Folders")).value).toBe(NAUTILUS.id);
  expect((await select("PDF documents")).selectedOptions[0]!.textContent).toBe("None");
  expect((await select("Text and code files")).selectedOptions[0]!.textContent).toBe("Mixed");
  expect(screen.getByTestId("fm1-status")).toHaveTextContent("FileManager1");
});

test("the_group_and_the_single_types_say_a_choice_does_not_wait_for_save", async () => {
  render(<DefaultApps />);
  const group = screen.getByRole("region", { name: "Default apps" });
  expect(within(group).getByText("Happens at once, not at Save.")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Single file types" }));
  const dialog = await screen.findByRole("dialog", { name: "Single file types" });
  expect(within(dialog).getByText("Happens at once, not at Save.")).toBeInTheDocument();
});

test("choosing_an_app_sets_it_at_once", async () => {
  render(<DefaultApps />);
  fireEvent.change(await select("Folders"), { target: { value: KERN.id } });
  await waitFor(() => expect(backend.sent).toEqual([["group", "folders", KERN.id]]));
});

test("replacing_other_choices_for_text_is_asked_first", async () => {
  backend.replaced = 3;
  render(<DefaultApps />);
  fireEvent.change(await select("Text and code files"), { target: { value: KERN.id } });
  const asked = await screen.findByRole("alertdialog");
  expect(asked).toHaveTextContent("3 file types have another application chosen");
  fireEvent.click(within(asked).getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(backend.sent).toEqual([]);

  fireEvent.change(await select("Text and code files"), { target: { value: KERN.id } });
  fireEvent.click(
    within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Replace" })
  );
  await waitFor(() => expect(backend.sent).toEqual([["group", "text", KERN.id]]));
});

test("one_other_choice_is_asked_about_in_the_singular", async () => {
  backend.replaced = 1;
  render(<DefaultApps />);
  fireEvent.change(await select("Text and code files"), { target: { value: KERN.id } });
  expect(await screen.findByRole("alertdialog")).toHaveTextContent(
    "1 file type has another application chosen. Replace that choice?"
  );
});

test("a_type_that_did_not_take_is_named", async () => {
  backend.notTaken = ["inode/directory"];
  render(<DefaultApps />);
  fireEvent.change(await select("Folders"), { target: { value: KERN.id } });
  expect(await screen.findByRole("alert")).toHaveTextContent("inode/directory");
});

// The default changed; only the file that lets other programs start Kern could not be written.
test("a_service_file_that_could_not_be_written_is_said_and_the_choice_is_shown", async () => {
  backend.fmService = {
    kind: "NotKerns",
    message: "Kern is the default file manager, but other applications cannot start it",
    path: null,
    details: null,
  };
  render(<DefaultApps />);
  await select("Folders");
  backend.overview = {
    ...(backend.overview as DefaultAppsOverview),
    folders: { current: KERN, mixed: false, choices: [NAUTILUS, KERN] },
  };
  fireEvent.change(await select("Folders"), { target: { value: KERN.id } });
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Kern is the default file manager, but other applications cannot start it."
  );
  await waitFor(async () => expect((await select("Folders")).value).toBe(KERN.id));
});

test("a_failure_is_said", async () => {
  backend.fails = true;
  render(<DefaultApps />);
  fireEvent.change(await select("Folders"), { target: { value: KERN.id } });
  expect(await screen.findByRole("alert")).toHaveTextContent("xdg-mime failed");
});

test("single_types_are_listed_filtered_and_set_one_at_a_time", async () => {
  render(<DefaultApps />);
  fireEvent.click(screen.getByRole("button", { name: "Single file types" }));
  const dialog = await screen.findByRole("dialog", { name: "Single file types" });
  expect(await within(dialog).findByText("Usually opened by another app")).toBeInTheDocument();
  fireEvent.change(within(dialog).getByRole("searchbox"), { target: { value: "html" } });
  expect(within(dialog).queryByRole("combobox", { name: "text/rust" })).toBeNull();
  fireEvent.change(within(dialog).getByRole("combobox", { name: "text/html" }), {
    target: { value: KERN.id },
  });
  await waitFor(() => expect(backend.sent).toEqual([["type", "text/html", KERN.id]]));
  fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

const BROKEN = "/home/a/.config/mimeapps.list:3: malformed mimeapps.list line";
const SYSTEM = "/etc/xdg/mimeapps.list:1: malformed mimeapps.list line";

// What is shown leaves an unread file out, so it is said before anything is chosen.
test("a_list_that_cannot_be_read_is_named_with_what_follows_from_it", async () => {
  const unreadable = [
    { why: BROKEN, own: true },
    { why: SYSTEM, own: false },
  ];
  backend.overview = { ...(backend.overview as DefaultAppsOverview), unreadable };
  backend.types = { ...(backend.types as DefaultAppsTypes), unreadable };
  render(<DefaultApps />);
  const own = `${BROKEN}. What is shown here leaves that file out, and no default can be changed until it is mended.`;
  const system = `${SYSTEM}. What is shown here leaves that file out.`;
  expect(await screen.findByText(own)).toHaveAttribute("role", "alert");
  expect(screen.getByText(system)).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: /Single file types/ }));
  const dialog = await screen.findByTestId("single-types-dialog");
  expect(await within(dialog).findByText(own)).toBeInTheDocument();
});

test("nothing_is_said_when_every_list_was_read", async () => {
  render(<DefaultApps />);
  await select("Folders");
  expect(screen.queryByRole("alert")).toBeNull();
});
