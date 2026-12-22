// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { isAppKey, PREVIEW_URL, PreviewHost, type PreviewEvent } from "./preview-host";

let frame: HTMLIFrameElement;
let sent: unknown[];
let events: PreviewEvent[];
let host: PreviewHost;

beforeEach(() => {
  frame = document.createElement("iframe");
  document.body.append(frame);
  sent = [];
  events = [];
  host = new PreviewHost(frame, (e) => events.push(e));
  recordSent();
});

/** Records what the frame is sent. A host gives the frame its address, and with it a new window. */
function recordSent() {
  vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation((m: unknown) => {
    sent.push(m);
  });
}

afterEach(() => {
  host.dispose();
  frame.remove();
});

/** A message as the page in the frame would send it, or as `source` with `origin` would. */
function fromPage(data: unknown, source: Window | null = frame.contentWindow, origin = "null") {
  window.dispatchEvent(new MessageEvent("message", { data, source, origin }));
}

const loaded = () => frame.dispatchEvent(new Event("load"));

test("the_page_starts_to_load_only_once_its_load_is_listened_for", () => {
  const other = document.createElement("iframe");
  const addressAtListen: (string | null)[] = [];
  const listen = other.addEventListener.bind(other);
  vi.spyOn(other, "addEventListener").mockImplementation((type: string, on: unknown) => {
    if (type === "load") addressAtListen.push(other.getAttribute("src"));
    listen(type, on as EventListener);
  });
  const late = new PreviewHost(other, () => undefined);
  expect(addressAtListen).toEqual([null]);
  expect(other.getAttribute("src")).toBe(PREVIEW_URL);
  late.dispose();
});

const pressed = (key: unknown, over: object = {}) =>
  ({
    type: "key",
    key,
    code: "KeyF",
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    ...over,
  }) as Extract<PreviewEvent, { type: "key" }>;

test.each([
  ["f", { ctrlKey: true }],
  ["F8", {}],
  ["F12", { shiftKey: true }],
  ["ArrowLeft", { altKey: true }],
  ["c", { ctrlKey: true, shiftKey: true }],
])("%s_with_%o_can_be_a_key_of_the_app", (key, held) => {
  expect(isAppKey(pressed(key, held))).toBe(true);
});

test.each([
  ["f", {}],
  ["Delete", { shiftKey: true }],
  ["F13", {}],
  ["c", { ctrlKey: true }],
  ["Insert", { metaKey: true }],
  ["f", { ctrlKey: "yes" }],
  [{ key: "f" }, { ctrlKey: true }],
  ["f", { ctrlKey: true, code: 70 }],
])("%s_with_%o_is_not_a_key_of_the_app", (key, held) => {
  expect(isAppKey(pressed(key, held))).toBe(false);
});

test("calls_wait_for_the_page_to_load_and_are_answered_by_id", async () => {
  const shown = host.call("show", { body: "<p>a</p>" });
  const found = host.call("find", "a", { wholeWord: true });
  expect(sent).toEqual([]);
  loaded();
  expect(sent).toEqual([
    { kernPreview: 1, id: 1, method: "show", args: [{ body: "<p>a</p>" }] },
    { kernPreview: 1, id: 2, method: "find", args: ["a", { wholeWord: true }] },
  ]);
  fromPage({ kernPreview: 1, id: 2, result: { total: 3 } });
  fromPage({ kernPreview: 1, id: 1, result: null });
  await expect(found).resolves.toEqual({ total: 3 });
  await expect(shown).resolves.toBeNull();
});

test("an_error_from_the_page_refuses_the_call", async () => {
  loaded();
  const call = host.call("scrollToLine", 4);
  fromPage({ kernPreview: 1, id: 1, error: "no such line" });
  await expect(call).rejects.toThrow("no such line");
});

test("the_pages_events_reach_the_app", () => {
  loaded();
  fromPage({ kernPreview: 1, event: { type: "link", href: "notes.md" } });
  expect(events).toEqual([{ type: "link", href: "notes.md" }]);
});

test("messages_from_anything_but_the_frame_with_its_opaque_origin_are_ignored", async () => {
  loaded();
  const call = host.call("topLine");
  let settled = false;
  void call.then(
    () => (settled = true),
    () => (settled = true)
  );
  const other = document.createElement("iframe");
  document.body.append(other);
  fromPage({ kernPreview: 1, id: 1, result: 9 }, other.contentWindow);
  fromPage({ kernPreview: 1, id: 1, result: 9 }, window);
  fromPage({ kernPreview: 1, id: 1, result: 9 }, frame.contentWindow, "tauri://localhost");
  fromPage({ kernPreview: 1, event: { type: "link", href: "x" } }, other.contentWindow);
  fromPage({ id: 1, result: 9 });
  await Promise.resolve();
  expect(settled).toBe(false);
  expect(events).toEqual([]);
  other.remove();
});

test("a_page_that_loads_again_refuses_what_it_was_asked_before", async () => {
  loaded();
  const before = host.call("topLine");
  loaded();
  await expect(before).rejects.toThrow("loaded again");
  const after = host.call("topLine");
  fromPage({ kernPreview: 1, id: 2, result: 7 });
  await expect(after).resolves.toBe(7);
});

test("a_closed_host_refuses_calls_and_hears_nothing", async () => {
  const waiting = host.call("show", { body: "" });
  host.dispose();
  await expect(waiting).rejects.toThrow("closed");
  await expect(host.call("topLine")).rejects.toThrow("closed");
  fromPage({ kernPreview: 1, event: { type: "scroll", line: 3 } });
  expect(events).toEqual([]);
});

test("the_caller_is_told_when_the_page_loads_again_and_not_on_the_first_load", () => {
  host.dispose();
  const reloads: number[] = [];
  host = new PreviewHost(
    frame,
    () => undefined,
    () => reloads.push(sent.length)
  );
  recordSent();
  loaded();
  expect(reloads).toEqual([]);
  void host.call("topLine").catch(() => undefined);
  loaded();
  expect(reloads).toEqual([1]);
});
