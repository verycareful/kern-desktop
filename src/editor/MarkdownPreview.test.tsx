// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { act, cleanup, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, expect, test, vi } from "vitest";
import type { WireRendered } from "../ipc";
import { MarkdownPreview, type MarkdownPreviewHandle } from "./MarkdownPreview";
import { IMAGE_MISSING } from "./preview-host";
import type { PreviewTheme } from "./preview-theme";

afterEach(cleanup);

const LIGHT: PreviewTheme = {
  dark: false,
  background: "#ffffffff",
  text: "#111111ff",
  muted: "#666666ff",
  accent: "#3f5b8bff",
  surface: "#f1f2f4ff",
  border: "#ddddddff",
  textFont: '"Outfit", system-ui, sans-serif',
  codeFont: '"IBM Plex Mono", monospace',
  fontSize: 16,
};
const DARK: PreviewTheme = { ...LIGHT, dark: true, background: "#000000ff" };

const rendered = (body: string, extra: Partial<WireRendered> = {}): WireRendered => ({
  body,
  has_math: false,
  has_code: false,
  has_mermaid: false,
  problems: [],
  ...extra,
});

type Call = { kernPreview: 1; id: number; method: string; args: unknown[] };

/** Mounts a preview whose frame records what it is sent, and loads its page. */
function mount(props: Partial<Parameters<typeof MarkdownPreview>[0]> = {}) {
  const ref = createRef<MarkdownPreviewHandle>();
  const view = render(
    <MarkdownPreview rendered={null} name="notes.md" theme={LIGHT} ref={ref} {...props} />
  );
  const frame = screen.getByTitle("Preview of notes.md") as HTMLIFrameElement;
  const sent: Call[] = [];
  vi.spyOn(frame.contentWindow!, "postMessage").mockImplementation((m: unknown) => {
    sent.push(m as Call);
  });
  const fromPage = (data: unknown) =>
    act(() =>
      window.dispatchEvent(
        new MessageEvent("message", { data, source: frame.contentWindow, origin: "null" })
      )
    );
  const load = () => act(() => frame.dispatchEvent(new Event("load")));
  return { ref, view, frame, sent, fromPage, load };
}

test("the_frame_is_sandboxed_to_scripts_and_shows_the_preview_page", () => {
  const { frame } = mount();
  expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
  expect(frame.getAttribute("src")).toBe("kern-preview://localhost/preview.html");
});

test("the_page_is_given_its_strings_the_theme_and_the_render_once_it_loads", () => {
  const { view, sent, load } = mount();
  view.rerender(<MarkdownPreview rendered={rendered("<p>a</p>")} name="notes.md" theme={LIGHT} />);
  expect(sent).toEqual([]);
  load();
  expect(sent.map((c) => [c.method, c.args])).toEqual([
    ["setStrings", [{ imageMissing: IMAGE_MISSING }]],
    ["setTheme", [LIGHT]],
    ["show", [{ body: "<p>a</p>", hasMath: false, hasCode: false, hasMermaid: false, token: 1 }]],
  ]);
});

test("the_theme_follows_the_app", () => {
  const { view, sent, load } = mount();
  load();
  sent.length = 0;
  view.rerender(<MarkdownPreview rendered={null} name="notes.md" theme={DARK} />);
  expect(sent.map((c) => [c.method, c.args])).toEqual([["setTheme", [DARK]]]);
});

test("a_reloaded_page_is_told_everything_again", () => {
  const r = rendered("<p>b</p>", { has_math: true });
  const { sent, load } = mount({ rendered: r });
  load();
  sent.length = 0;
  load();
  expect(sent.map((c) => c.method)).toEqual(["setStrings", "setTheme", "show"]);
});

test("links_scrolling_and_problems_go_to_their_handlers", () => {
  const onLink = vi.fn();
  const onScrollLine = vi.fn();
  const onProblems = vi.fn();
  const r = rendered("<p>$x$</p>", { has_math: true });
  const { fromPage, load, sent } = mount({ rendered: r, onLink, onScrollLine, onProblems });
  load();
  fromPage({ kernPreview: 1, event: { type: "link", href: "https://example.org/" } });
  fromPage({ kernPreview: 1, event: { type: "scroll", line: 12 } });
  const problems = [{ lines: [3, 3], kind: "math", message: "Undefined control sequence" }];
  const token = (sent.find((c) => c.method === "show")!.args[0] as { token: number }).token;
  fromPage({ kernPreview: 1, event: { type: "problems", problems, token } });
  expect(onLink).toHaveBeenCalledWith("https://example.org/");
  expect(onScrollLine).toHaveBeenCalledWith(12);
  expect(onProblems).toHaveBeenCalledWith(problems, r);
});

test("problems_of_an_older_show_are_not_given_to_the_newer_render", () => {
  const onProblems = vi.fn();
  const a = rendered("<pre>graph bad</pre>", { has_mermaid: true });
  const b = rendered("<p>no diagram</p>");
  const { view, fromPage, load, sent } = mount({ rendered: a, onProblems });
  load();
  view.rerender(
    <MarkdownPreview rendered={b} name="notes.md" theme={LIGHT} onProblems={onProblems} />
  );
  const tokens = sent
    .filter((c) => c.method === "show")
    .map((c) => (c.args[0] as { token: number }).token);
  expect(tokens).toHaveLength(2);
  const late = [{ lines: [1, 1], kind: "diagram", message: "Parse error" }];
  fromPage({ kernPreview: 1, event: { type: "problems", problems: late, token: tokens[0] } });
  fromPage({ kernPreview: 1, event: { type: "problems", problems: late } });
  expect(onProblems).not.toHaveBeenCalled();
  fromPage({ kernPreview: 1, event: { type: "problems", problems: [], token: tokens[1] } });
  expect(onProblems).toHaveBeenCalledWith([], b);
});

test("the_handle_finds_and_scrolls_in_the_page", async () => {
  const { ref, sent, fromPage, load } = mount();
  load();
  sent.length = 0;
  const found = ref.current!.find("kern", { wholeWord: true });
  const call = sent[0]!;
  expect([call.method, call.args]).toEqual(["find", ["kern", { wholeWord: true }]]);
  fromPage({ kernPreview: 1, id: call.id, result: { total: 2 } });
  await expect(found).resolves.toEqual({ total: 2 });

  const step = ref.current!.findStep(-1);
  fromPage({ kernPreview: 1, id: sent[1]!.id, result: { current: 2, total: 2 } });
  await expect(step).resolves.toEqual({ current: 2, total: 2 });

  const scrolled = ref.current!.scrollToLine(40);
  expect([sent[2]!.method, sent[2]!.args]).toEqual(["scrollToLine", [40]]);
  fromPage({ kernPreview: 1, id: sent[2]!.id, result: null });
  await expect(scrolled).resolves.toBeUndefined();
});

test("a_call_the_page_refuses_answers_null", async () => {
  const { ref, sent, fromPage, load } = mount();
  load();
  sent.length = 0;
  const found = ref.current!.find("(");
  fromPage({ kernPreview: 1, id: sent[0]!.id, error: "bad pattern" });
  await expect(found).resolves.toBeNull();
});

test("a_render_waits_while_the_preview_is_not_on_screen", () => {
  const r = rendered("<p>later</p>");
  const { view, sent, load } = mount({ rendered: r, shown: false });
  load();
  expect(sent.map((c) => c.method)).toEqual(["setStrings", "setTheme"]);
  view.rerender(<MarkdownPreview rendered={r} shown name="notes.md" theme={LIGHT} />);
  expect(sent.map((c) => c.method)).toEqual(["setStrings", "setTheme", "show"]);
});

test("a_key_the_page_passes_on_is_pressed_on_the_frame_for_the_apps_keys", () => {
  const { frame, fromPage, load } = mount();
  load();
  const heard: KeyboardEvent[] = [];
  const listen = (e: Event) => heard.push(e as KeyboardEvent);
  window.addEventListener("keydown", listen);
  fromPage({
    kernPreview: 1,
    event: {
      type: "key",
      key: "f",
      code: "KeyF",
      ctrlKey: true,
      altKey: false,
      shiftKey: false,
      metaKey: false,
    },
  });
  window.removeEventListener("keydown", listen);
  expect(heard).toHaveLength(1);
  expect(heard[0]).toMatchObject({ key: "f", code: "KeyF", ctrlKey: true, altKey: false });
  expect(heard[0]!.target).toBe(frame);
});

test("a_key_that_cannot_be_the_apps_is_not_pressed", () => {
  const { fromPage, load } = mount();
  load();
  const heard = vi.fn();
  window.addEventListener("keydown", heard);
  fromPage({ kernPreview: 1, event: { type: "key", key: "Delete", code: "Delete" } });
  window.removeEventListener("keydown", heard);
  expect(heard).not.toHaveBeenCalled();
});

test("the_owner_is_told_when_the_newest_render_is_drawn_and_not_of_an_older_one", async () => {
  const onDrawn = vi.fn();
  const { view, sent, fromPage, load } = mount({ rendered: rendered("<p>a</p>"), onDrawn });
  load();
  view.rerender(
    <MarkdownPreview
      rendered={rendered("<p>b</p>")}
      name="notes.md"
      theme={LIGHT}
      onDrawn={onDrawn}
    />
  );
  const [older, newest] = sent.filter((c) => c.method === "show");
  fromPage({ kernPreview: 1, id: older!.id, result: null });
  await act(async () => undefined);
  expect(onDrawn).not.toHaveBeenCalled();
  fromPage({ kernPreview: 1, id: newest!.id, result: null });
  await act(async () => undefined);
  expect(onDrawn).toHaveBeenCalledTimes(1);
});

test("the_handle_says_whether_the_page_has_the_focus", () => {
  const { ref, frame } = mount();
  expect(ref.current!.hasFocus()).toBe(false);
  frame.focus();
  expect(ref.current!.hasFocus()).toBe(document.activeElement === frame);
});

test("a_frame_shown_again_is_made_to_paint_once", async () => {
  const { view, frame } = mount({ shown: true });
  expect(frame.style.transform).toBe("");
  view.rerender(<MarkdownPreview rendered={null} shown={false} name="notes.md" theme={LIGHT} />);
  expect(frame.style.transform).toBe("");
  view.rerender(<MarkdownPreview rendered={null} shown name="notes.md" theme={LIGHT} />);
  // A tab chosen again, or Edit left for Preview: one change of style asks for a paint.
  expect(frame.style.transform).not.toBe("");
  await act(() => new Promise((r) => requestAnimationFrame(() => r(undefined))));
  expect(frame.style.transform).toBe("");
});
