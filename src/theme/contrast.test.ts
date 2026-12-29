// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import { CODE_CONTRAST, contrast } from "./code-colours";

// The text of the slide and book views against Kern's own light and dark colours, as WCAG 2.1
// asks of text (1.4.3, 4.5:1). A system theme brings colours of its own.

type Rgb = [number, number, number];

const read = (path: string) =>
  readFileSync(resolve(process.cwd(), path), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

const base = read("src/theme/base.css");
const dark = /@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{([^}]*)\}/.exec(base)![1]!;
const light = /:root\s*\{([^}]*)\}/.exec(base)![1]!;

const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;

/** A `color` value of the stylesheets as drawn in a scheme. */
function drawn(value: string, scheme: string): Rgb {
  const mix = /^color-mix\(in srgb, (var\([^)]*\)) (\d+)%, (var\([^)]*\))\)$/.exec(value);
  if (mix) {
    const [a, b] = [drawn(mix[1]!, scheme), drawn(mix[3]!, scheme)];
    const share = Number(mix[2]) / 100;
    return a.map((v, i) => v * share + b[i]! * (1 - share)) as Rgb;
  }
  const name = /^var\((--kern-[a-z-]+)\)$/.exec(value)?.[1];
  expect(name, `a colour this test cannot resolve: ${value}`).toBeDefined();
  const declared = new RegExp(`${name}:\\s*(#[0-9a-f]{6})`);
  return rgb((declared.exec(scheme) ?? declared.exec(light))![1]!);
}

test.each(["src/slides/slides.css", "src/epub/epub.css"])(
  "text_in_%s_can_be_read_on_the_background",
  (path) => {
    const colours = [...read(path).matchAll(/(?:^|[;{\s])color:\s*([^;]+);/g)]
      .map((m) => m[1]!)
      // An inherited colour is the one its parent declares, which is checked where it stands.
      .filter((colour) => colour !== "inherit");
    expect(colours.length).toBeGreaterThan(0);
    for (const scheme of [light, dark]) {
      const background = drawn("var(--kern-bg)", scheme);
      for (const colour of colours) {
        expect(contrast(drawn(colour, scheme), background), colour).toBeGreaterThanOrEqual(
          CODE_CONTRAST
        );
      }
    }
  }
);

test("the_dim_text_colour_can_be_read_on_the_background", () => {
  for (const scheme of [light, dark]) {
    const background = drawn("var(--kern-bg)", scheme);
    expect(contrast(drawn("var(--kern-text-dim)", scheme), background)).toBeGreaterThanOrEqual(
      CODE_CONTRAST
    );
  }
});
