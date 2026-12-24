// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
/** The number a field holds, or `none` while it holds no number. */
export const numberIn = (text: string, none: number): number =>
  text.trim() === "" || Number.isNaN(Number(text)) ? none : Number(text);

/** A colour input's `#rrggbb` as the engine takes it. */
export const rgb = (value: string) => ({ rgb: value.slice(1).toUpperCase() });

/** A field filled in per cent, as a share of one. */
export const share = (percent: string) => numberIn(percent, 0) / 100;
