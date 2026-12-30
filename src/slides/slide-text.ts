// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (c) 2026 Sricharan Suresh (github.com/verycareful)
import {
  LINE_BREAK,
  slidesChartData,
  slidesDiagram,
  slidesObjectDetails,
  slidesObjects,
  slidesParagraphs,
  toWireError,
  type DiagramItem,
  type SlideLayer,
  type SlideObject,
  type SlidesHandle,
  type TextTarget,
} from "../ipc";
import { errorText } from "../ops/error-text";
import { isOwnLayer, noText, shapeOf } from "./text-model";

// What a screen reader says of one object of a slide. The slide is drawn as pictures, so its
// words are read from the engine and put in the page beside them.

export type Spoken =
  | { type: "text"; paragraphs: string[] }
  | { type: "table"; rows: string[][] }
  | { type: "list"; items: DiagramItem[] }
  | { type: "failed"; reason: string };

/** What an equation's text holds in place of the equation. */
const EQUATION_MARK = "\ufffc";

/** A body's paragraphs as said: an equation in its linear form, a broken line as a space. */
async function paragraphsOf(handle: SlidesHandle, target: TextTarget): Promise<string[]> {
  const { paragraphs, equations } = await slidesParagraphs(handle, target);
  return paragraphs.map((text, paragraph) => {
    let next = 0;
    const inOrder = equations.filter((e) => e.paragraph === paragraph);
    return text
      .split(EQUATION_MARK)
      .reduce((said, after) => said + (inOrder[next++]?.linear ?? "") + after)
      .split(LINE_BREAK)
      .join(" ");
  });
}

const textOf = (paragraphs: string[]): Spoken[] =>
  paragraphs.some((p) => p.trim() !== "") ? [{ type: "text", paragraphs }] : [];

/** The cells of a table, row by row; null where the shape is not a table. */
async function tableOf(
  handle: SlidesHandle,
  slide: number,
  shape: number
): Promise<string[][] | null> {
  const cell = async (row: number, column: number) => {
    try {
      return await paragraphsOf(handle, { slide, shape, cell: [row, column] });
    } catch (e) {
      if (!noText(e)) throw e;
      return null;
    }
  };
  const rows: string[][] = [];
  // The engine has no count of rows and columns: each ends where there is no cell.
  for (let row = 0; ; row++) {
    const cells: string[] = [];
    for (let column = 0; ; column++) {
      const found = await cell(row, column);
      if (!found) break;
      cells.push(found.join(" ").trim());
    }
    if (cells.length === 0) break;
    rows.push(cells);
  }
  return rows.length > 0 ? rows : null;
}

/** The objects inside group `group`, at any depth, that are shown, in the slide's order. */
function inside(objects: readonly SlideObject[], group: number): SlideObject[] {
  const held = new Set([group]);
  return objects.filter((o) => {
    if (o.group === null || !held.has(o.group) || o.hidden) return false;
    if (o.kind === "group") held.add(o.shape);
    return true;
  });
}

async function memberOf(
  handle: SlidesHandle,
  slide: number,
  member: SlideObject
): Promise<Spoken[]> {
  const { shape, kind } = member;
  if (kind === "group") return [];
  if (kind === "shape") {
    const said = textOf(await paragraphsOf(handle, { slide, shape, cell: null }));
    if (said.length > 0) return said;
  }
  if (kind === "frame") {
    const rows = await tableOf(handle, slide, shape);
    if (rows) return [{ type: "table", rows }];
  }
  // Only the group's layer has a name and alt text, so a member's alt text is asked for.
  const { description } = await slidesObjectDetails(handle, slide, shape);
  return textOf(description ? [description] : []);
}

async function contentOf(
  handle: SlidesHandle,
  slide: number,
  layer: SlideLayer
): Promise<Spoken[]> {
  const shape = shapeOf(layer.id);
  switch (layer.kind) {
    case "shape":
      return textOf(await paragraphsOf(handle, { slide, shape, cell: null }));
    case "table": {
      const rows = await tableOf(handle, slide, shape);
      return rows ? [{ type: "table", rows }] : [];
    }
    case "chart": {
      const { cells } = await slidesChartData(handle, slide, shape);
      const rows = cells.map((row) => row.map((cell) => (cell === null ? "" : String(cell))));
      return rows.length > 0 ? [{ type: "table", rows }] : [];
    }
    case "diagram": {
      const { items } = await slidesDiagram(handle, slide, shape);
      return items.length > 0 ? [{ type: "list", items }] : [];
    }
    case "group": {
      const { objects } = await slidesObjects(handle, slide);
      const said: Spoken[] = [];
      for (const member of inside(objects, shape)) {
        said.push(...(await memberOf(handle, slide, member)));
      }
      return said;
    }
    default:
      return [];
  }
}

/** The kinds of layer that may hold words; the others are said by their name or alt text. */
export const hasWords = (layer: SlideLayer): boolean =>
  isOwnLayer(layer.id) && ["shape", "table", "chart", "diagram", "group"].includes(layer.kind);

/** What `layer` of slide `slide` holds to be said, or why it could not be read. */
export async function readLayer(
  handle: SlidesHandle,
  slide: number,
  layer: SlideLayer
): Promise<Spoken[]> {
  if (!hasWords(layer)) return [];
  try {
    return await contentOf(handle, slide, layer);
  } catch (e) {
    return [{ type: "failed", reason: errorText(toWireError(e)) }];
  }
}

/**
 * How a layer's element is named to a screen reader. A layer of the layout or master is
 * decoration and is passed over unless it has alt text.
 */
export function layerSpeech(layer: SlideLayer, spoken: readonly Spoken[]) {
  const decoration = !isOwnLayer(layer.id) && !layer.alt;
  const label = layer.alt || (layer.kind === "background" ? "" : layer.name);
  if (decoration || (!label && spoken.length === 0)) return { "aria-hidden": true };
  return { role: spoken.length > 0 ? "group" : "img", "aria-label": label || undefined };
}
