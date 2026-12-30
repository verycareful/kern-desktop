// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
const SECOND_MS = 1000;

/** A length of time as `h:mm:ss`. */
export const clockText = (ms: number) => {
  const s = Math.floor(ms / SECOND_MS);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
};
