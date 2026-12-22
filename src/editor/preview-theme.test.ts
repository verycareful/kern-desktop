// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { expect, test } from "vitest";
import { previewTheme } from "./preview-theme";

function root(tokens: Record<string, string>): HTMLElement {
  const el = document.createElement("div");
  for (const [k, v] of Object.entries(tokens)) el.style.setProperty(`--kern-${k}`, v);
  document.body.append(el);
  return el;
}

test("the_preview_takes_the_apps_tokens_and_its_link_colour_as_accent", () => {
  const el = root({
    scheme: "dark",
    bg: "#000000ff",
    text: "#eeeeeeff",
    "text-dim": "#999999ff",
    link: "#88aaffff",
    sunken: "#161617ff",
    border: "#333333ff",
    accent: "#ff0000ff",
    "font-ui": '"Noto Sans", system-ui',
    "font-mono": "Fira Code",
  });
  expect(previewTheme(el, 1.5)).toEqual({
    dark: true,
    background: "#000000ff",
    text: "#eeeeeeff",
    muted: "#999999ff",
    accent: "#88aaffff",
    surface: "#161617ff",
    border: "#333333ff",
    textFont: '"Noto Sans", system-ui',
    codeFont: "Fira Code",
    fontSize: 24,
  });
  el.remove();
});

test("a_zoom_that_is_not_a_positive_number_is_the_unzoomed_size", () => {
  const el = root({ scheme: "light" });
  expect(previewTheme(el, Number.NaN).fontSize).toBe(16);
  expect(previewTheme(el, 0).fontSize).toBe(16);
  el.remove();
});

test("a_light_scheme_is_not_dark", () => {
  const el = root({ scheme: "light" });
  expect(previewTheme(el).dark).toBe(false);
  el.remove();
});
