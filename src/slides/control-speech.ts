// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import type { SlideControl } from "../ipc";
import type { Spoken } from "./slide-text";
import { isOwnLayer, shapeOf } from "./text-model";

/** What a screen reader says of a button or a label: its caption. Undefined for any other layer. */
export function captionSaid(
  controls: readonly SlideControl[] | undefined,
  layer: number
): Spoken[] | undefined {
  if (!isOwnLayer(layer)) return undefined;
  const caption = controls?.find(
    (c) => c.shape === shapeOf(layer) && c.kind !== "textBox"
  )?.caption;
  return caption ? [{ type: "text", paragraphs: [caption] }] : undefined;
}
