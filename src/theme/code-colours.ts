// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { ThemeTokens } from "../ipc";

// The editor's colours for the kinds of code kernkraft finds, the same as Kern Android's
// (CodeHue in its Color.kt), so a file looks alike in both. Each has a tone for a light
// background and one for a dark one, at least 4.5:1 on Kern's own white and black. A theme from
// the system can have any background, so each colour is checked against it and, below 4.5:1,
// mixed toward the theme's text colour until it reads. They do not follow the accent, so the
// kinds stay apart whatever the accent is. Written as --kern-code-<kind> (editor.css).

/** The kinds and their light and dark tones. */
export const CODE_HUES = {
  keyword: ["#7a3bb0", "#c3a1f5"],
  string: ["#2e7d3c", "#8bd49a"],
  number: ["#a8540a", "#f0a564"],
  type: ["#0b6e8a", "#6cc7de"],
  function: ["#2350b8", "#8cb0ff"],
  property: ["#9c2f6e", "#ee93c4"],
  tag: ["#b02a3a", "#f2919a"],
  operator: ["#5f636b", "#a1a1a8"],
  comment: ["#6e737c", "#85858d"],
} as const satisfies Record<string, readonly [string, string]>;

export type CodeKind = keyof typeof CODE_HUES;

/** The contrast a code colour needs on the editor's background (WCAG AA for text). */
export const CODE_CONTRAST = 4.5;

type Rgb = [number, number, number];

/** `#rgb`, `#rrggbb` or `#rrggbbaa` as red, green and blue from 0 to 255; null otherwise. */
function rgb(hex: unknown): Rgb | null {
  if (typeof hex !== "string") return null;
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(hex.trim());
  if (!m) return null;
  const h = m[1]!.length === 3 ? [...m[1]!].map((c) => c + c).join("") : m[1]!.slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
}

const luminance = ([r, g, b]: Rgb) => {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};

/** The WCAG contrast ratio of two colours. */
export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const hex = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

/** `tone` as it shows on `bg`: itself, or mixed toward `text` in tenths until it reaches 4.5:1. */
export function readableOn(tone: string, bg: unknown, text: unknown): string {
  const t = rgb(tone);
  const b = rgb(bg);
  const x = rgb(text);
  if (!t || !b || !x) return tone;
  for (let tenth = 0; tenth <= 10; tenth++) {
    const mixed = t.map((v, i) => v + ((x[i]! - v) * tenth) / 10) as Rgb;
    if (contrast(mixed, b) >= CODE_CONTRAST || tenth === 10) return hex(mixed);
  }
  return tone;
}

/**
 * The code colours for `tokens`' scheme and background, as `:root` custom properties; Kern's own
 * light tones, unchecked, when the theme names no scheme or colours.
 */
export function codeColourCss(
  tokens: Partial<Pick<ThemeTokens, "scheme" | "bg" | "text">> | undefined
): string {
  const dark = tokens?.scheme === "dark";
  const props = (Object.keys(CODE_HUES) as CodeKind[]).map((kind) => {
    const tone = CODE_HUES[kind][dark ? 1 : 0];
    return `--kern-code-${kind}:${readableOn(tone, tokens?.bg, tokens?.text)};`;
  });
  return `:root{${props.join("")}}`;
}
